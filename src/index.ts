#!/usr/bin/env node
import argv from "./utils/args";
import logger from "./utils/logger";
import { startTunnel } from "./websocket";

logger.info({ args: `connecting to ${argv.server}...` });

const socket = startTunnel(argv);

const shutdown = () => {
  socket.disconnect();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
