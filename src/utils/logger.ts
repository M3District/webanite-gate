import colors from "colors/safe";

interface ITLogger {
  namespace?: string;
  args: string;
}

const timeStamp = (): string => new Date().toISOString();

const info = ({ namespace = "WEBANITE", args }: ITLogger) =>
  console.info(colors.blue(`[${timeStamp()}] [INFO] [${namespace}] ${args}`));

const success = ({ namespace = "WEBANITE", args }: ITLogger) =>
  console.info(colors.green(`[${timeStamp()}] [OK] [${namespace}] ${args}`));

const error = ({ namespace = "WEBANITE", args }: ITLogger) =>
  console.error(colors.red(`[${timeStamp()}] [ERROR] [${namespace}] ${args}`));

const warn = ({ namespace = "WEBANITE", args }: ITLogger) =>
  console.warn(colors.yellow(`[${timeStamp()}] [WARNING] [${namespace}] ${args}`));

/** One line per tunnelled request: METHOD path -> status  Nms */
const request = ({ method, path, status, ms }: { method: string; path: string; status: number; ms: number }) => {
  const tone = status >= 500 ? colors.red : status >= 400 ? colors.yellow : colors.green;
  console.info(`[${timeStamp()}] ${method.padEnd(7)} ${path} -> ${tone(String(status))}  ${ms}ms`);
};

const logger = { warn, error, info, success, request };
export default logger;
