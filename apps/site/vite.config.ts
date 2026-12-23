import { preloadFonts } from "@zeta/ui/vite";
import { defineConfig, type Plugin } from "vite";
import { art, artHtml } from "./src/art.ts";

/** Where the site lives, for the few tags that need a full URL. The deploy workflow sets it from the Pages settings. */
const siteUrl = `${(process.env.SITE_URL || "https://erwstout.github.io/zeta").replace(/\/+$/, "")}/`;

/** Fills in the art buttons, credits and site URL at build time, so the page works without JavaScript. */
function page(): Plugin {
  return {
    name: "zeta-site-page",
    transformIndexHtml: {
      order: "pre",
      handler: (html) =>
        html
          .replaceAll("%SITE_URL%", siteUrl)
          .replace("<!-- art:buttons -->", artHtml.buttons(art))
          .replace("<!-- art:credits -->", artHtml.credits(art)),
    },
  };
}

// Relative asset paths: the same build works at erwstout.github.io/zeta and at the root of a custom domain.
export default defineConfig({ base: "./", plugins: [page(), preloadFonts()] });
