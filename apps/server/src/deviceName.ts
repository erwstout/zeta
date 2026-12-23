import Bowser from "bowser";

const MAX_USER_AGENT = 512;
const MAX_NAME = 60;

/**
 * A short name for the browser behind a User-Agent header, e.g. "Chrome on
 * Android", so a device can be recognised in Settings. Null when it says
 * nothing useful. A browser can claim to be anything: for display only.
 */
export function deviceName(userAgent: string | undefined): string | null {
  if (!userAgent) return null;
  const { browser, os } = Bowser.parse(userAgent.slice(0, MAX_USER_AGENT));
  // "Samsung Internet for Android" already says it.
  const system = os.name && browser.name?.includes(os.name) ? undefined : os.name;
  return [browser.name, system].filter(Boolean).join(" on ").slice(0, MAX_NAME) || null;
}
