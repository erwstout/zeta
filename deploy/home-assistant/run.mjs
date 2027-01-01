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
await Promise.all([findBroker(), findOwnAddress()]);
// Home Assistant gives every app a key to its API. Only the two above use it: ZETA never sees it.
delete process.env.SUPERVISOR_TOKEN;
delete process.env.HASSIO_TOKEN;

/**
 * Asks Home Assistant for the Mosquitto app's address and login, for ZETA's
 * sensors. ZETA starts without them when there is no Mosquitto, or no answer.
 */
async function findBroker() {
  if (!process.env.SUPERVISOR_TOKEN) return;
  try {
    const res = await ask("/services/mqtt");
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
 * Asks Home Assistant for its name and the port it gave ZETA, for the link in
 * Settings that opens ZETA outside Home Assistant. No link without them, or
 * with the port turned off. A new port restarts ZETA, so this stays right.
 */
async function findOwnAddress() {
  if (!process.env.SUPERVISOR_TOKEN) return;
  try {
    const [app, system] = await Promise.all(
      ["/addons/self/info", "/info"].map(async (path) => {
        const res = await ask(path);
        if (!res.ok) throw new Error(`it answered ${res.status} to ${path}`);
        return /** @type {{ data?: { network?: Record<string, number | null> | null, hostname?: string } }} */ (await res.json()).data;
      }),
    );
    const port = app?.network?.["8080/tcp"];
    if (!port) return;
    const url = `http://${system?.hostname}.local:${port}`;
    if (!system?.hostname || !URL.canParse(url)) throw new Error("it gave no usable name");
    process.env.ZETA_HOME_ASSISTANT_ADDRESS = url;
  } catch (err) {
    console.warn(`Couldn't ask Home Assistant for ZETA's own address: ${err instanceof Error ? err.message : err}`);
  }
}

/**
 * Asks Home Assistant's Supervisor.
 * @param {string} path
 */
function ask(path) {
  return fetch(`http://supervisor${path}`, {
    headers: { Authorization: `Bearer ${process.env.SUPERVISOR_TOKEN}` },
    signal: AbortSignal.timeout(5000),
  });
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
