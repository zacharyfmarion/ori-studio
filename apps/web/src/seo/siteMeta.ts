/**
 * One place that knows the site's public identity.
 *
 * The origin used to be written down in four files — `index.html`, `robots.txt`,
 * `sitemap.xml` and `scripts/seo-smoke.mjs` — with nothing making them agree. The smoke
 * test pinned all four at deploy time, which caught drift but caught it late, and only
 * once something had already shipped. The prerender now generates the first three from
 * here, so the smoke test confirms a single source instead of standing in for one.
 *
 * No browser dependencies: this is imported by React components, by the prerender entry
 * running under Node, by the build script, and by the share Worker. The sitemap's *paths*
 * are not here — they are the site page registry in `src/site/sitePages.ts`, which has
 * components behind it and so cannot be a leaf; only the origin they are joined to is.
 */

/** Scheme + host, no trailing slash. Everything absolute is built from this. */
export const SITE_ORIGIN = 'https://oristudio.dev';

export const SITE_NAME = 'Ori Studio';

/**
 * The `<title>`, and the `<h1>` the prerender puts above the landing.
 *
 * Names the category, deliberately. "Ori Studio" alone competes with two commercial design
 * studios of the same name that hold `oristudio.app` and `ori.studio`, so the bare brand
 * does not resolve to an entity; "Origami" is what separates this from them in a result
 * set containing all three.
 *
 * It stops there rather than listing the tools. This ran to 76 characters for a while
 * — "free online origami crease pattern editor and folding simulator" — which is past the
 * ~600px a result gives a title, so the tail was never displayed, and a title that long is
 * one Google is more likely to rewrite into something we did not choose. Those query terms
 * are still in {@link SITE_DESCRIPTION}, in `og:title`, and all through the landing copy,
 * where they are not competing for the one line a result gets. See
 * `implementation-plans/seo-discoverability.md`.
 */
export const SITE_TITLE = 'Ori Studio — Origami Design Workspace';

export const SITE_DESCRIPTION =
  'Ori Studio is a free, open-source workspace for origami design: draw and edit crease ' +
  'patterns, design from a tree structure or a box-pleating grid, and fold the result in ' +
  'the simulator. Runs in your browser, or as a desktop app for macOS, Windows and Linux.';

/**
 * The social card, drawn by `scripts/generate-og-card.mjs`. 1200×630 is what every platform
 * asks for. A new picture needs a new file name: they keep the one they have for a URL.
 */
export const SITE_OG_IMAGE = `${SITE_ORIGIN}/og-penguin.png`;

/** Absolute URL for a site-relative path. */
export function siteUrl(path: string): string {
  return `${SITE_ORIGIN}${path}`;
}

/**
 * The id of the node the prerender writes its markup into, and that `main.tsx` removes
 * before React mounts.
 *
 * It lives here, in the one module with no dependencies, because both ends need it: the
 * prerender entry pulls in `react-dom/server` and its own i18next instance, and importing
 * *that* from `main.tsx` would ship a server renderer to every browser. A drift between
 * the two ends fails silently in the worst way available — the app boots with the crawler
 * copy still on the page, underneath the real one.
 */
export const SEO_CONTENT_ID = 'seo-content';
