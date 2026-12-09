import yargs from "yargs";
import { hideBin } from "yargs/helpers";

import { config } from "./config";

export interface CliArgs {
  url: string;
  key: string;
  server: string;
}

const parsed = yargs(hideBin(process.argv))
  .scriptName("webanite-gate")
  .usage("$0 --url <local service> --key <proxy key>")
  .option("url", {
    alias: "u",
    type: "string",
    description: "Local service to expose, e.g. http://localhost:3000",
    demandOption: true,
  })
  .option("key", {
    // --room is the old flag name; kept so existing commands keep working.
    alias: ["k", "room", "r"],
    type: "string",
    description: "Webanite proxy key (fdt_...)",
    demandOption: true,
  })
  .option("server", {
    alias: "s",
    type: "string",
    description: "Webanite server (or set WEBANITE_SERVER)",
    default: config.SERVER,
  })
  .check((args) => {
    try {
      const target = new URL(args.url as string);
      if (!["http:", "https:"].includes(target.protocol)) throw new Error();
    } catch {
      throw new Error("--url must be an http(s) URL, e.g. http://localhost:3000");
    }
    return true;
  })
  .strict()
  .help()
  .parseSync();

const argv: CliArgs = {
  url: (parsed.url as string).replace(/\/+$/, ""),
  key: parsed.key as string,
  server: parsed.server as string,
};

export default argv;
