import { Link, useParams } from "@tanstack/react-router";
import playnite from "../../../../docs/import-playnite.md";
import updating from "../../../../docs/updating.md";
import { Page } from "../components/Page.tsx";
import { NotFoundPage } from "./NotFoundPage.tsx";

/**
 * How-to guides from /docs, served by the app itself so they work offline and
 * match the running version. Rendered to HTML at build time.
 */
export const guides = {
  playnite: { doc: playnite, back: { to: "/import", label: "Back to Import" } },
  updating: { doc: updating, back: { to: "/settings", label: "Back to Settings" } },
} as const;

export type GuideSlug = keyof typeof guides;

const isGuideSlug = (slug: string): slug is GuideSlug => Object.hasOwn(guides, slug);

/** The /guides/$slug route. */
export function GuideRoute() {
  const { slug } = useParams({ from: "/guides/$slug" });
  return isGuideSlug(slug) ? <GuidePage slug={slug} /> : <NotFoundPage />;
}

export function GuidePage({ slug }: { slug: GuideSlug }) {
  const { doc, back } = guides[slug];
  return (
    <Page title={doc.title}>
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: our own /docs files, rendered at build time. */}
      <article className="zeta-prose" dangerouslySetInnerHTML={{ __html: doc.html }} />
      <Link to={back.to} className="font-semibold text-accent">
        {back.label}
      </Link>
    </Page>
  );
}
