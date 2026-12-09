import os from "os";
import fs from "fs";
import path from "path";
import { io, type Socket } from "socket.io-client";

import logger from "./utils/logger";

/** What the server sends for each request made to the key's public URL. */
export interface ProxyRequest {
  id: string;
  method: string;
  /** Path and query string, starting with "/". */
  path: string;
  headers: [string, string][];
  /** Base64, or null when there is no body. */
  body: string | null;
}

export interface ProxyResponse {
  status?: number;
  headers?: [string, string][];
  body?: string | null;
  error?: string;
}

interface ProxyReady {
  key_name: string;
  public_url: string;
  devices: number;
}

const HEARTBEAT_MS = 20_000;
// Below the server's PROXY_TIMEOUT_SECONDS (30s) so the caller gets our error, not a 504.
const LOCAL_TIMEOUT_MS = 25_000;
// fetch() decodes the body, so these no longer describe what we send back.
const DROP_RESPONSE_HEADERS = new Set(["connection", "keep-alive", "transfer-encoding", "content-encoding", "content-length"]);
const DROP_REQUEST_HEADERS = new Set(["connection", "keep-alive", "transfer-encoding", "host", "content-length"]);

export function clientVersion(): string {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "package.json"), "utf8"));
    return String(pkg.version);
  } catch {
    return "unknown";
  }
}

/**
 * A redirect to the local service (`http://localhost:3000/login`) would send the visitor to
 * their own machine. Point it at the public URL instead. Other locations are left alone.
 */
export function rewriteLocation(location: string, target: string, publicUrl: string | undefined): string {
  if (!publicUrl || !location.startsWith(target)) return location;
  const rest = location.slice(target.length);
  // "http://localhost:3000" must not match "http://localhost:30001".
  if (rest && !["/", "?", "#"].includes(rest[0])) return location;
  return publicUrl.replace(/\/+$/, "") + rest;
}

/** Replays one tunnelled request against the local service. */
export async function forwardToLocal(target: string, req: ProxyRequest, publicUrl?: string): Promise<ProxyResponse> {
  const headers = new Headers();
  for (const [name, value] of req.headers) {
    if (!DROP_REQUEST_HEADERS.has(name.toLowerCase())) headers.append(name, value);
  }
  const method = req.method.toUpperCase();
  const hasBody = Boolean(req.body) && !["GET", "HEAD"].includes(method);
  const response = await fetch(target + req.path, {
    method,
    headers,
    body: hasBody ? Buffer.from(req.body as string, "base64") : undefined,
    redirect: "manual",
    signal: AbortSignal.timeout(LOCAL_TIMEOUT_MS),
  });
  const body = Buffer.from(await response.arrayBuffer());
  const outHeaders: [string, string][] = [];
  response.headers.forEach((value, name) => {
    if (DROP_RESPONSE_HEADERS.has(name) || name === "set-cookie") return;
    outHeaders.push([name, name === "location" ? rewriteLocation(value, target, publicUrl) : value]);
  });
  // Each cookie stays its own header.
  for (const cookie of response.headers.getSetCookie()) outHeaders.push(["set-cookie", cookie]);
  return { status: response.status, headers: outHeaders, body: body.length ? body.toString("base64") : null };
}

function describeError(err: any): string {
  if (err?.name === "TimeoutError") return `timed out after ${LOCAL_TIMEOUT_MS / 1000}s`;
  return err?.cause?.code ?? err?.message ?? String(err);
}

export function startTunnel({ server, key, url }: { server: string; key: string; url: string }): Socket {
  const hostname = os.hostname();
  const socket = io(server, {
    // `target` lets Webanite show where this device forwards to.
    auth: { proxy_key: key, hostname, client_version: clientVersion(), target: url },
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelayMax: 30_000,
  });
  let heartbeat: NodeJS.Timeout | undefined;
  let publicUrl: string | undefined;
  // Set when a newer webanite-gate on this machine took over the key.
  let replacedBy: string | null | undefined;

  socket.on("connect", () => {
    clearInterval(heartbeat);
    heartbeat = setInterval(() => socket.emit("proxy:heartbeat"), HEARTBEAT_MS);
  });

  socket.on("proxy:ready", (ready: ProxyReady) => {
    publicUrl = ready.public_url;
    logger.success({ args: `connected to Webanite as ${hostname}` });
    logger.info({ args: `public URL  ${ready.public_url}` });
    logger.info({ args: `forwarding  ${ready.public_url} -> ${url}` });
    logger.info({ args: `key "${ready.key_name}" - ${ready.devices} device${ready.devices === 1 ? "" : "s"} online` });
  });

  socket.on("proxy:request", async (req: ProxyRequest, ack: (res: ProxyResponse) => void) => {
    const started = Date.now();
    try {
      const res = await forwardToLocal(url, req, publicUrl);
      ack(res);
      logger.request({ method: req.method, path: req.path, status: res.status ?? 0, ms: Date.now() - started });
    } catch (err) {
      const message = describeError(err);
      ack({ error: message });
      logger.error({ args: `${req.method} ${req.path} -> could not reach ${url}: ${message}` });
    }
  });

  socket.on("connect_error", (err: Error) => {
    if (!socket.active) {
      // The server refused the connection: the key is wrong, regenerated or revoked.
      logger.error({ args: `Webanite refused the connection (${err.message}). Check your proxy key.` });
      process.exit(1);
    }
    logger.warn({ args: `could not reach ${server} (${err.message}), retrying...` });
  });

  socket.on("proxy:replaced", (info: { target?: string | null }) => {
    replacedBy = info?.target ?? null;
  });

  socket.on("disconnect", (reason) => {
    clearInterval(heartbeat);
    if (reason === "io server disconnect" && replacedBy !== undefined) {
      const where = replacedBy ? ` (now forwarding to ${replacedBy})` : "";
      logger.warn({ args: `replaced by a newer webanite-gate on this machine${where}. Stopping.` });
      process.exit(0);
    }
    if (reason === "io server disconnect") {
      logger.error({ args: "disconnected by Webanite: the device was disconnected, or its key was regenerated or revoked" });
      process.exit(1);
    }
    if (reason !== "io client disconnect") logger.warn({ args: `connection lost (${reason}), reconnecting...` });
  });

  return socket;
}
