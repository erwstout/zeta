// Starts ZETA inside Home Assistant: turns the app's options into ZETA's env
// vars, gives ZETA its data folder, then drops from root to the node user.
import { lchownSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/** The node user in the image. */
const NODE = 1000;

const options = JSON.parse(readFileSync("/data/options.json", "utf8"));
process.env.ZETA_LOG_LEVEL = options.log_level;
if (options.reset_login) process.env.ZETA_RESET_LOGIN = "1";

const dir = process.env.ZETA_DATA_DIR;
mkdirSync(dir, { recursive: true });
// Root owns the folder on the first start, and everything in it after a
// restored backup. The folder itself goes last, so a stop halfway is redone.
if (statSync(dir).uid !== NODE) {
  for (const name of readdirSync(dir, { recursive: true })) lchownSync(join(dir, name), NODE, NODE);
  lchownSync(dir, NODE, NODE);
}

process.setgroups([NODE]);
process.setgid(NODE);
process.setuid(NODE);
await import("./dist/index.js");
