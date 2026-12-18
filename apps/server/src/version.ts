/** Set at build time by tsup; falls back to "dev" when run from source. */
declare const __ZETA_VERSION__: string | undefined;

export const version: string = typeof __ZETA_VERSION__ === "string" ? __ZETA_VERSION__ : "dev";
