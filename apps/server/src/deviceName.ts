import Bowser from "bowser";
import type { Context } from "hono";

const MAX_USER_AGENT = 512;
const MAX_MODEL = 40;
const MAX_NAME = 60;

/**
 * Sent with the web page (as Accept-CH): asks the browser to name the device's
 * model on its next requests. Chrome (and most browsers built on it) on Android does,
 * and only over HTTPS. Firefox and Safari never do.
 */
export const DEVICE_HINTS = "Sec-CH-UA-Model";

/** The model in a Sec-CH-UA-Model header: a quoted string, empty on computers. */
function modelFrom(header: string | undefined): string | undefined {
  const quoted = /^"((?:[^"\\]|\\.)*)"$/.exec(header?.trim() ?? "")?.[1];
  return quoted?.replace(/\\(.)/g, "$1").trim().slice(0, MAX_MODEL) || undefined;
}

/**
 * A short name for the browser behind a request, so a device can be recognised
 * in Settings: "Chrome on Pixel 10 Pro" when it says its model, else "Chrome on
 * Android". Null when it says nothing useful. A browser can claim to be
 * anything: for display only.
 */
export function deviceName(userAgent: string | undefined, modelHint?: string): string | null {
  if (!userAgent) return null;
  const { browser, os } = Bowser.parse(userAgent.slice(0, MAX_USER_AGENT));
  const model = modelFrom(modelHint);
  const parts = model
    ? [browser.name?.replace(/ for Android$/, ""), model]
    : // "Samsung Internet for Android" already says the system.
      [browser.name, os.name && browser.name?.includes(os.name) ? undefined : os.name];
  return parts.filter(Boolean).join(" on ").slice(0, MAX_NAME) || null;
}

/** The name of the device that sent this request. */
export const requestDevice = (c: Context) => deviceName(c.req.header("user-agent"), c.req.header(DEVICE_HINTS));

/** Whether this request says its model (or that it has none). Without that, a name from an earlier one may know more. */
export const hasDeviceHints = (c: Context) => c.req.header(DEVICE_HINTS) !== undefined;
