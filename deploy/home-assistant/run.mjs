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
await findBroker();
// Home Assistant gives every app a key to its API. Only findBroker uses it: ZETA never sees it.
delete process.env.SUPERVISOR_TOKEN;
delete process.env.HASSIO_TOKEN;

/**
 * Asks Home Assistant for the Mosquitto app's address and login, for ZETA's
 * sensors. ZETA starts without them when there is no Mosquitto, or no answer.
 */
async function findBroker() {
  if (!process.env.SUPERVISOR_TOKEN) return;
  try {
    const res = await fetch("http://supervisor/services/mqtt", {
      headers: { Authorization: `Bearer ${process.env.SUPERVISOR_TOKEN}` },
      signal: AbortSignal.timeout(5000),
    });
    // Refused when no app offers a broker. Settings in ZETA then says to install Mosquitto.
    if (!res.ok) return;
    const { data } = /** @type {{ data?: { host?: string, port?: number, ssl?: boolean, username?: string, password?: string } }} */ (await res.json());
    const url = `${data?.ssl ? "mqtts" : "mqtt"}://${data?.host}:${data?.port}`;
    // ZETA refuses to start with a bad address, and sensors aren't worth that.
    if (!data?.host || !data.port || !URL.canParse(url)) throw new Error("it gave no usable address");
    process.env.ZETA_MQTT_URL = url;
    if (data.username) process.env.ZETA_MQTT_USERNAME = data.username;
    if (data.username && data.password) process.env.ZETA_MQTT_PASSWORD = data.password;
  } catch (err) {
    console.warn(`Couldn't ask Home Assistant for its MQTT broker: ${err instanceof Error ? err.message : err}`);
  }
}

/**
 * Gives a folder and everything in it to the node user. Never follows links:
 * this runs as root, and a link could point outside the folder. The folder
 * itself goes last, so a stop halfway is redone.
 * @param {string} folder
 */
function giveToNode(folder) {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) giveToNode(path);
    else lchownSync(path, NODE, NODE);
  }
  lchownSync(folder, NODE, NODE);
}

const dir = process.env.ZETA_DATA_DIR ?? "/data/zeta";
mkdirSync(dir, { recursive: true });
// Root owns the folder on the first start, and everything in it after a
// restored backup.
if (lstatSync(dir).uid !== NODE) giveToNode(dir);

// Node's types mark these as missing on Windows.
const linux = /** @type {Required<NodeJS.Process>} */ (process);
linux.setgroups([NODE]);
linux.setgid(NODE);
linux.setuid(NODE);
// @ts-expect-error Only there in the image.
await import("./dist/index.js");
