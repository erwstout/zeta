/** Guides in /docs, rendered at build time (see plugins/markdown.ts). */
declare module "*.md" {
  const guide: { title: string; html: string };
  export default guide;
}
