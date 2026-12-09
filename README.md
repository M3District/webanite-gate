# webanite-gate

`webanite-gate` puts a service running on your machine on a public URL. Requests sent to your Webanite **Gate** (a proxy key) are passed through a WebSocket connection to this CLI, which replays them against your local service and sends back the response.

```
visitor ──HTTPS──▶ https://p-<id>.webanite.m3district.tech ──WebSocket──▶ webanite-gate ──HTTP──▶ http://localhost:3000
```

You don't need to open a port, set up DNS or run a VPN. The CLI only makes an outgoing connection to Webanite.

Typical uses:

- Receiving webhooks (Stripe, GitHub, Paystack…) on a service under development.
- Showing a teammate or client a site that runs on your laptop.
- Testing a mobile app against your local API.

---

## Contents

- [Requirements](#requirements)
- [Quick start](#quick-start)
- [Installation](#installation)
- [Options](#options)
- [What you see in the terminal](#what-you-see-in-the-terminal)
- [How requests are forwarded](#how-requests-are-forwarded)
- [Running on more than one machine](#running-on-more-than-one-machine)
- [Limits](#limits)
- [Exit codes and stopping](#exit-codes-and-stopping)
- [Troubleshooting](#troubleshooting)
- [Security notes](#security-notes)
- [Development](#development)
- [License](#license)

---

## Requirements

- **Node.js 18.14 or newer.** The CLI uses the built-in `fetch` and `Headers.getSetCookie()`.
- A Webanite account and a **Gate** (proxy key). Create one in the dashboard under **Gates**. The key starts with `fdt_`.
- A local service reachable over `http://` or `https://` from the machine running the CLI.

## Quick start

1. Start your local service, for example on port 3000.
2. In the Webanite dashboard, open **Gates**, create a gate and copy its key.
3. Run:

   ```bash
   npx webanite-gate --url http://localhost:3000 --key fdt_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
   ```

4. Open the **public URL** printed in the terminal. Every request to it is answered by your local service.

The dashboard's Gates page also shows the exact command for each key, and lists the devices connected to it and the local URL each one forwards to.

## Installation

Run it without installing:

```bash
npx webanite-gate --url http://localhost:3000 --key fdt_...
```

Or install it globally:

```bash
npm install -g webanite-gate
webanite-gate --url http://localhost:3000 --key fdt_...
```

Or add it to a project as a dev dependency, so everyone on the team runs the same version:

```bash
npm install --save-dev webanite-gate
```

```json
{
  "scripts": {
    "tunnel": "webanite-gate --url http://localhost:3000 --key $WEBANITE_GATE_KEY"
  }
}
```

> On Windows `cmd.exe`, use `%WEBANITE_GATE_KEY%` instead of `$WEBANITE_GATE_KEY`.

## Options

| Option | Alias | Required | Description |
| --- | --- | --- | --- |
| `--url <url>` | `-u` | Yes | The local service to expose, for example `http://localhost:3000`. Must start with `http://` or `https://`. A trailing slash is ignored. It may include a path (`http://localhost:8080/api`); request paths are appended to it. |
| `--key <key>` | `-k` | Yes | Your Gate's proxy key (`fdt_...`). `--room` and `-r` are accepted as older names for this option. |
| `--server <url>` | `-s` | No | The Webanite server to connect to. Defaults to `https://webanite.m3district.tech`, or to the `WEBANITE_SERVER` environment variable when it's set. Only change this if you run your own Webanite server or are developing against a local one. |
| `--help` | | | Show the usage text. |
| `--version` | | | Show the CLI version. |

Unknown options are rejected, so a typo such as `--ulr` fails right away instead of being ignored.

Examples:

```bash
# A Vite dev server
npx webanite-gate -u http://localhost:5173 -k fdt_...

# A service on another machine on your network
npx webanite-gate -u http://192.168.1.20:8000 -k fdt_...

# A local HTTPS service
npx webanite-gate -u https://localhost:8443 -k fdt_...

# Against a local Webanite API (development)
npx webanite-gate -u http://localhost:3000 -k fdt_... -s http://localhost:5001
```

## What you see in the terminal

When the connection is accepted:

```
[2026-12-09T10:00:00.000Z] [INFO] [WEBANITE] connecting to https://webanite.m3district.tech...
[2026-12-09T10:00:00.420Z] [OK] [WEBANITE] connected to Webanite as my-laptop
[2026-12-09T10:00:00.421Z] [INFO] [WEBANITE] public URL  https://p-8cb4e251e982bddf.webanite.m3district.tech
[2026-12-09T10:00:00.421Z] [INFO] [WEBANITE] forwarding  https://p-8cb4e251e982bddf.webanite.m3district.tech -> http://localhost:3000
[2026-12-09T10:00:00.421Z] [INFO] [WEBANITE] key "Staging webhooks" - 1 device online
```

Then one line per request, with the status coloured green (2xx/3xx), yellow (4xx) or red (5xx):

```
[2026-12-09T10:00:05.112Z] GET     /             -> 200  14ms
[2026-12-09T10:00:07.873Z] POST    /webhooks/stripe -> 400  6ms
```

If your local service can't be reached, the request is logged as an error and the visitor gets an error response from Webanite:

```
[2026-12-09T10:00:09.002Z] [ERROR] [WEBANITE] GET / -> could not reach http://localhost:3000: ECONNREFUSED
```

## How requests are forwarded

For each request to the public URL:

1. Webanite sends the method, path with query string, headers and body to the CLI.
2. The CLI sends the same request to `--url` + path, and waits up to **25 seconds** for an answer.
3. The response status, headers and body are sent back to the visitor.

Details worth knowing:

- **Headers.** Request headers are passed on, except connection-level ones (`Connection`, `Keep-Alive`, `Transfer-Encoding`, `Host`, `Content-Length`). Your service receives `Host` for its own address, not the public one. Webanite adds `X-Forwarded-For`, `X-Forwarded-Host` and `X-Forwarded-Proto`, so use those to find the visitor's IP and the public host. Any `X-Forwarded-*` headers the visitor sent are replaced, not trusted.
- **Compression.** Compressed responses (`gzip`, `br`…) are decompressed by the CLI and sent on uncompressed, so `Content-Encoding` is removed. The body the visitor receives is correct; it just isn't compressed on the way.
- **Redirects** are not followed by the CLI; they are passed to the visitor. A `Location` header that points at your local service (for example `http://localhost:3000/login`) is rewritten to the public URL, so visitors aren't sent to their own `localhost`. Other locations are left alone.
- **Cookies.** Each `Set-Cookie` header is kept separate, so services that set several cookies work. A cookie set with `Domain=localhost` won't be stored by the visitor's browser, because they're on the public host.
- **Bodies** of any type (JSON, form data, file uploads, binary) are forwarded as bytes, up to your plan's size limit (see [Limits](#limits)).
- **Not supported:** WebSocket upgrades and server-sent streams. Each request is answered with one complete response, so features like Vite's hot module reload or long-polling won't work through the gate. Requests themselves work normally.

## Running on more than one machine

A Gate can have several devices connected at once (depending on your plan). Webanite spreads requests across them in turn (round-robin), which is useful to share load or keep the URL working while one machine restarts.

Devices are identified by the **machine's hostname**:

- **Running the CLI again on the same machine replaces the old run.** For example, if you start it with `--url http://localhost:5173` and later with `--url http://localhost:3000`, the new one takes over and the old one stops with:

  ```
  [WARNING] [WEBANITE] replaced by a newer webanite-gate on this machine (now forwarding to http://localhost:3000). Stopping.
  ```

  This means you never end up with two runs on one machine answering requests in turn with different services.
- **Running it on a different machine adds a device**, up to your plan's limit.
- Two machines with the **same hostname** (for example cloned VMs or containers with a fixed hostname) count as the same device and replace each other. Give them different hostnames if you want both connected.

The Gates page in the dashboard shows each connected device, its hostname, the CLI version and the local URL it forwards to.

## Limits

| Plan | Devices per gate | Largest request or response body |
| --- | --- | --- |
| Free | 1 | 1 MB |
| Private | 5 | 5 MB |
| Gladiator | Unlimited | 10 MB |
| Emperor | Unlimited | 25 MB |

Other limits:

- Your local service has **25 seconds** to respond. After that the CLI reports a timeout to the visitor. Webanite itself gives up after 30 seconds.
- If the device limit is reached, a new device is refused with `device limit reached` (a run on the same machine still replaces the old one, as above).

## Exit codes and stopping

Stop the CLI with **Ctrl+C**. It disconnects cleanly and the device is removed from the gate right away.

| Exit code | When |
| --- | --- |
| `0` | Stopped with Ctrl+C / `SIGTERM`, or replaced by a newer run on the same machine. |
| `1` | Webanite refused the connection (invalid, regenerated or revoked key, or the device limit was reached), or Webanite disconnected the device (for example it was disconnected from the dashboard, or its key was regenerated or revoked). |

**Network problems don't stop the CLI.** If the connection drops or Webanite can't be reached, it keeps retrying (waiting up to 30 seconds between attempts) and resumes on its own:

```
[WARNING] [WEBANITE] connection lost (transport close), reconnecting...
```

While connected, it sends a heartbeat every 20 seconds so Webanite knows the device is still online.

## Troubleshooting

**`npm error 404 Not Found - webanite-cli`**
The package was renamed. Use `webanite-gate`.

**`Webanite refused the connection (invalid key). Check your proxy key.`**
The key is wrong, or it was regenerated or revoked in the dashboard. Copy the current key from the Gates page.

**`Webanite refused the connection (device limit reached ...)`**
The gate already has as many devices as your plan allows. Stop the CLI on another machine, disconnect a device from the dashboard, or upgrade.

**`--url must be an http(s) URL`**
Include the scheme: `http://localhost:3000`, not `localhost:3000`.

**`could not reach http://localhost:3000: ECONNREFUSED`**
Nothing is listening on that address. Check the service is running and the port is right. If your service only listens on IPv6 or IPv4, try `http://127.0.0.1:3000` or `http://[::1]:3000` instead of `localhost`.

**`... timed out after 25s`**
Your service took too long to answer. Long-running work should be moved off the request (respond first, then process).

**`could not reach <server> (...), retrying...`** right after starting
The CLI can't reach the Webanite server. Check your internet connection, any proxy or firewall, and the `--server` value (or the `WEBANITE_SERVER` environment variable).

**The page loads but looks broken, or redirects to `localhost`**
Your app probably builds absolute links from its own `Host` (for example `http://localhost:3000/assets/...`). Use relative links, or build URLs from `X-Forwarded-Host` / `X-Forwarded-Proto`. Many frameworks have a "trust proxy" setting for this. Dev servers that check the `Host` header (such as Vite's `server.allowedHosts`) don't need changes, because the CLI sends your local host.

**The old run on my machine stopped by itself**
A newer run of `webanite-gate` with the same key on the same machine took over. See [Running on more than one machine](#running-on-more-than-one-machine).

**Hot reload doesn't work through the public URL**
WebSockets aren't tunnelled. Use the local URL for development with hot reload, and the public URL for sharing and webhooks.

## Security notes

- **Anyone with the public URL can reach your local service.** Don't expose admin panels, databases' web consoles or anything you wouldn't put on the internet. Add your own authentication if the service needs it.
- **Treat the key like a password.** Anyone with it can connect a device to your gate and receive its traffic. Don't commit it; pass it through an environment variable. If it leaks, regenerate it in the dashboard: connected devices are disconnected and the old key stops working.
- The CLI only makes an **outgoing** connection. It doesn't open a port on your machine.
- Only the service at `--url` is reachable. Visitors can't choose another host or port on your network.

## Development

The CLI is written in TypeScript and lives in this folder.

```bash
npm install          # or: yarn
npm run build        # compiles src/ to dist/ with tsc
npm start -- --url http://localhost:3000 --key fdt_...   # runs src/ with ts-node
npm run dev -- --url http://localhost:3000 --key fdt_... # same, restarting on changes (nodemon)
```

The CLI connects to `https://webanite.m3district.tech` unless `--server` or the `WEBANITE_SERVER` environment variable says otherwise. To develop against a local API, put the variable in this folder's `.env`:

```bash
# cli/.env — local Webanite API
WEBANITE_SERVER="http://localhost:5001"
```

Only this folder's `.env` is read, never the one in the directory the command is run from, so a `.env` in someone's project can't change where the CLI connects. It isn't published, so installed copies always use the default.

To try your build as an installed command, link it:

```bash
npm run build
npm link
webanite-gate --help
```

or install it into another project with `"webanite-gate": "file:../cli"`.

### Layout

```
src/
  index.ts         entry point: parses options, starts the tunnel, handles Ctrl+C
  websocket.ts     Socket.IO connection, request forwarding, redirect rewriting, reconnects
  utils/
    args.ts        command-line options (yargs) and validation
    config.ts      default server, WEBANITE_SERVER and the CLI's own .env
    logger.ts      coloured, timestamped log lines
```

### Protocol

The CLI connects to the Webanite server with Socket.IO and authenticates with:

```json
{ "proxy_key": "fdt_...", "hostname": "my-laptop", "client_version": "1.1.0", "target": "http://localhost:3000" }
```

| Event | Direction | Payload |
| --- | --- | --- |
| `proxy:ready` | server → CLI | `{ key_name, public_url, devices }` once the device is registered. |
| `proxy:request` | server → CLI, with ack | `{ id, method, path, headers: [name, value][], body: base64 \| null }`. The CLI acks with `{ status, headers, body }` or `{ error }`. |
| `proxy:heartbeat` | CLI → server | Every 20 seconds. |
| `proxy:replaced` | server → CLI | `{ target }`, sent just before the server disconnects a device that a newer run on the same machine replaced. |

A refused connection (bad key, device limit) arrives as a Socket.IO `connect_error`.

### Releasing

1. Bump `version` in `package.json` (the server and dashboard show it per device).
2. Check the package contents with `npm pack --dry-run`. Only `dist/`, `README.md`, `LICENSE` and `package.json` should be listed (set by `files` in `package.json`).
3. `npm publish`. It runs `npm run build` first (`prepublishOnly`), so `dist/` is always fresh.

## License

MIT © M3 District
