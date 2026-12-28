# Search Console indexing report

## Goal

Act on the first Google Search Console page-indexing export for `oristudio.dev`
(2026-12-13: 49 indexed, 9 not indexed). Fix the causes that are ours. Write down
the ones that are working as intended, so nobody starts "fixing" a redirect that
is supposed to be there.

### What the report says, and what each line is

Search Console lists every reason a known URL is not indexed as "Critical issues".
The export only gives counts, so each cause below was found by checking the live
deploy: all 45 sitemap URLs, the redirect variants, the app routes, and every
internal link on every page.

All 45 sitemap URLs answer 200, are canonical to themselves, carry the full hreflang
set (9 locales plus `x-default`) and have localized titles. None of the reasons
below is a broken page.

| Reason | Pages | Cause | Action |
| --- | --- | --- | --- |
| Page with redirect | 6 | `http://` → `https://` (301), `www` → apex (301), slashless → slash (308, e.g. `/download`), `/index.html` → `/` (308), and `/welcome` → `/welcome/` (308) | The first four are correct and stay. **`/welcome` is ours**: see below |
| Alternate page with proper canonical tag | 1 | An app route or `/welcome/`. Each serves the landing copy with `canonical → /`, the outcome `seo-discoverability.md` chose on purpose | None. This is the intended state |
| Duplicate, Google chose different canonical than user | 1 | The export doesn't name the URL. The strongest candidate on the live site: `/es/origami-diagrams/` and `/pt-BR/origami-diagrams/` have the same `<title>`, word for word | Give pt-BR its own title. Add a test so no two pages share a title or description |
| Crawled – currently not indexed | 1 | Google's own quality call. The thinnest pages are the localized download pages (about 1 KB of text, mostly build names) | Nothing to fix in code. Recheck once the URL is known |

### `/welcome` is the only redirect the site creates itself

On the web, `/` client-redirects to `/welcome` (`startupRedirect` in
`routing/appRouter.tsx`). So the address bar of every visitor to the homepage reads
`oristudio.dev/welcome`, and that is the URL people copy into a post, a Discord or
a bookmark. Pages then 308s it to `/welcome/` (the prerender writes
`dist/welcome/index.html`), which is canonical to `/`. Each shared link therefore
reaches the page through a redirect and then a canonical, and Search Console files
`/welcome` under "Page with redirect".

The eight localized landings already work the other way. `/zh-CN/` renders the start
screen at `/zh-CN/` and never moves. English is the only one that leaves its own
canonical URL.

## Approach

- **Render the start screen at `/`.** The index route gets the `WelcomeRoute`
  element. Its loader redirects only when the "Show welcome on startup" preference
  is off, and then it sends the visitor to Edit, as it does today. Unknown paths go
  to `/` rather than `/welcome`. `/welcome` stays a real route: it is the
  always-shown start screen (File › New) and old links must keep working. The
  prerender keeps writing `dist/welcome/index.html` for the same reason.
- **Guard `/` like any other start screen.** `useWelcomeDiscardGuard` skipped `/`
  because its loader always redirected. Now `/` renders the start screen when the
  preference is on, so leaving a dirty project for `/` (the site logo, say) has to
  prompt. The guard also misread `/welcome/` with its trailing slash. Both are
  answered through `sitePageForPath`, which already normalises the slash.
- **pt-BR title.** "Programa gratuito para diagramas de origami | Ori Studio":
  natural Brazilian usage, and no longer identical to the Spanish one.
- **Guard.** The prerender suite asserts that no two indexable pages, across all
  locales, share a `<title>` or a meta description.

Not done here, and why:

- **`oristudio.pages.dev` → `oristudio.dev` 301.** Deferred on purpose in
  `seo-discoverability.md` because share links live on that host. It is also outside
  this property's report.
- **A real 404 for unknown paths.** Every unmatched URL serves the landing copy at
  200 with `canonical → /`. A true 404 needs a 404 page or a Function on every
  request, and both conflict with the SPA fallback that share links depend on (see
  `public/_headers`). The canonical already folds these URLs into `/`, and the report
  shows one such URL.

## Affected Areas

- `apps/web/src/routing/appRouter.tsx`: index route and catch-all
- `apps/web/src/routing/useWelcomeDiscardGuard.ts`: which paths render the start
  screen
- `apps/web/src/routing/WelcomeRoute.tsx`, `apps/web/index.html`: comments that
  describe the old redirect
- `apps/web/public/locales/pt-BR/site.json`: the diagrams page title
- Tests: `routing/appRouter.test.ts`, a new guard test, and
  `seo/__tests__/prerenderEntry.test.tsx`

## Checklist

- [x] Map each reason in the export to a cause on the live deploy
- [x] Index route renders the start screen in place; catch-all lands on `/`
- [x] Discard guard covers `/` (preference on) and `/welcome/`. The predicate moved
      to `routing/startupHome.ts` with `startupHomePath`, so it can be tested without
      the workspace store
- [x] Router and guard tests
- [x] pt-BR diagrams title (kept under the 60-character title limit that
      `sitePageLabels.test.ts` enforces); uniqueness test over every page × locale
- [x] Update the comments that describe the `/` → `/welcome` redirect
- [x] `npm run lint:web`, `npm run typecheck:web`, `npm run test:web`, `i18n:check`
- [x] `npm run build:web`; check `dist/` and load `/` locally to confirm the URL stays.
      `dist/welcome/index.html` is still written, the sitemap still lists 45 URLs. In
      the browser: `/` stays `/` with the start screen, an unknown path lands on `/`,
      `/welcome` stays put, and with the preference off `/` goes to `/edit`
- [ ] After deploy *(needs Zach)*: in Search Console, open the "Duplicate, Google
      chose different canonical" and "Crawled – currently not indexed" rows and
      check their URLs against the candidates above. Use URL Inspection → Request
      indexing on `/pt-BR/origami-diagrams/`
