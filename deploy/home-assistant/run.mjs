// Starts ZETA inside Home Assistant: turns the app's options into ZETA's env
// vars, gives ZETA its data folder, then drops from root to the node user.
import { lchownSync, lstatSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** The node user in the image. */
const NODE = 1000;

const options = JSON.parse(readFileSync("/data/options.json", "utf8"));
process.env.ZETA_LOG_LEVEL = options.log_level;
if (options.reset_login) process.env.ZETA_RESET_LOGIN = "1";
if (options.allowed_hosts?.length) process.env.ZETA_ALLOWED_HOSTS = options.allowed_hosts.join(",");
// Home Assistant gives every app a key to its API. ZETA doesn't use it.
delete process.env.SUPERVISOR_TOKEN;
delete process.env.HASSIO_TOKEN;

/**
 * Gives a folder and everything in it to the node user. Never follows links:
 * this runs as root, and a link could point outside the folder. The folder
 * itself goes last, so a stop halfway is redone.
 */
function giveToNode(folder) {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) giveToNode(path);
    else lchownSync(path, NODE, NODE);
  }
  lchownSync(folder, NODE, NODE);
}

const dir = process.env.ZETA_DATA_DIR;
mkdirSync(dir, { recursive: true });
// Root owns the folder on the first start, and everything in it after a
// restored backup.
if (lstatSync(dir).uid !== NODE) giveToNode(dir);

process.setgroups([NODE]);
process.setgid(NODE);
process.setuid(NODE);
await import("./dist/index.js");
