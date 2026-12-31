/** The path ZETA is served under, from index.html: "" at its own address, "/api/hassio_ingress/<token>" through Home Assistant. */
export const BASE = (document.querySelector<HTMLMetaElement>('meta[name="zeta-base"]')?.content ?? "/").replace(/\/$/, "");

/** An address from the browser as the app's routes know it, without BASE. */
export const withoutBase = (path: string) => (path === BASE || path.startsWith(`${BASE}/`) ? path.slice(BASE.length) || "/" : path);

/**
 * A JSON.parse reviver for the server's answers: it sends pictures as
 * "/api/images/…", whatever path it is opened under. Only fields named as a
 * URL, so text I typed is never touched.
 */
export const withBase = (key: string, value: unknown) => (/url$/i.test(key) && typeof value === "string" && value.startsWith("/api/") ? BASE + value : value);
