import path from "path";
import dotenv from "dotenv";

// Only the CLI's own .env (cli/.env, used during development; it isn't published). Never the
// .env of the folder the command runs in: that belongs to the user's project, and its
// variables aren't meant for us.
dotenv.config({ path: path.join(__dirname, "..", "..", ".env") });

export const DEFAULT_SERVER = "https://webanite.m3district.tech";

const SERVER = process.env.WEBANITE_SERVER?.trim() || DEFAULT_SERVER;

export const config = {
  SERVER,
};
