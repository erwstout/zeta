import { readFile } from "node:fs/promises";
import { Marked } from "marked";
import type { Plugin } from "vite";

/**
 * Lets the app import the guides in /docs: `import guide from "…/x.md"` gives
 * `{ title, html }`, rendered at build time, so the browser ships no Markdown
 * parser. The title is the first `# heading`, taken out of the HTML.
 *
 * Only for docs in this repo: the HTML is not sanitized.
 */
export function markdown(): Plugin {
  const marked = new Marked({
    gfm: true,
    renderer: {
      // Outside links open in a new tab, so the app stays open.
      link({ href, title, tokens }) {
        const text = this.parser.parseInline(tokens);
        const outside = /^https?:\/\//.test(href);
        const attrs = [
          `href="${escapeAttr(href)}"`,
          title ? `title="${escapeAttr(title)}"` : "",
          outside ? 'target="_blank" rel="noreferrer"' : "",
        ].filter(Boolean);
        return `<a ${attrs.join(" ")}>${text}</a>`;
      },
    },
  });

  return {
    name: "zeta-markdown",
    enforce: "pre",
    async load(id) {
      // Plain `x.md` only: `x.md?raw` and other queries keep Vite's own handling.
      if (!id.endsWith(".md")) return null;
      this.addWatchFile(id);
      const source = await readFile(id, "utf8");
      const match = /^# (.+)\n/m.exec(source);
      const title = match?.[1]?.trim() ?? "";
      const body = match ? source.replace(match[0], "") : source;
      const html = await marked.parse(body);
      return `export default ${JSON.stringify({ title, html })};`;
    },
  };
}

function escapeAttr(value: string) {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}
