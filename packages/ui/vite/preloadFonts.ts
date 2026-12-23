import type { Plugin } from "vite";

/** The Latin files of the two typefaces: the ones every page needs. The rest load when a page uses their characters. */
const LATIN = /(?:^|\/)(?:inter|bricolage-grotesque)-latin-wght-normal-[^/]+\.woff2$/;

/**
 * Asks for the main fonts straight from index.html. Otherwise the browser only
 * finds out about them once the page has text on it (in the app: after all of
 * its JavaScript), and that text visibly changes typeface when they arrive.
 */
export function preloadFonts(): Plugin {
  let base = "/";
  return {
    name: "zeta-preload-fonts",
    apply: "build",
    configResolved: (config) => {
      base = config.base;
    },
    transformIndexHtml: {
      order: "post",
      handler(_html, { bundle }) {
        const fonts = Object.keys(bundle ?? {}).filter((file) => LATIN.test(file));
        if (fonts.length !== 2) throw new Error(`Expected 2 Latin fonts in the build, found ${fonts.length}: ${fonts.join(", ")}`);
        return fonts.map((file) => ({
          tag: "link",
          // Fonts are always fetched in CORS mode; without crossorigin the browser would load them twice.
          attrs: { rel: "preload", href: base + file, as: "font", type: "font/woff2", crossorigin: true },
          injectTo: "head",
        }));
      },
    },
  };
}
