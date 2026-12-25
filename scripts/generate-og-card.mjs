#!/usr/bin/env node
/**
 * Draw the picture a link to the site shows (`SITE_OG_IMAGE` in
 * `apps/web/src/seo/siteMeta.ts`): a crease pattern, drawn by the app's own share card code.
 *
 * Not the picture for a shared crease pattern with no preview of its own. That is
 * `og-default.png` (`generate-og-default.mjs`), and it must not be anybody's design: it
 * appears under the title and author of another one.
 *
 * Give a new picture a new file name. Chat apps and social sites keep the image they have
 * for a URL, so one replaced under its own name goes on showing the old picture.
 *
 * The pattern is somebody's design. Its file is not in this repository, only this picture
 * of it is.
 *
 * ```sh
 * # The penguin, designed by Brandon Wong. CORPUS is $ORISTUDIO_NON_FLAT_CORPUS_DIR.
 * node scripts/generate-og-card.mjs \
 *   --source "$CORPUS/plant/penguin_other_angles_upright.osf" --component 0 \
 *   --out apps/web/public/og-penguin.png
 * ```
 *
 * `--source` is an `.osf` project or a `.fold` document, and `--component` which of the
 * separate patterns on its canvas to draw, the one with the most vertices first.
 */

import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { readFoldDocument } from './osf-fold-projection.mjs';

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), '../apps/web');

const CARD_SIZE = { width: 1200, height: 630 };
/** The app draws at 1. Chats show the picture at a third of its size, where that is too faint. */
const LINE_WIDTH = 2.5;

/** What the card draws of a pattern, its border last, over the ends of the creases that meet it. */
function borderLast(fold) {
  const isBorder = (edge) => fold.edges_assignment[edge] === 'B';
  const order = fold.edges_vertices.map((_, edge) => edge);
  order.sort((a, b) => isBorder(a) - isBorder(b));
  const inOrder = (values) => values && order.map((edge) => values[edge]);
  return {
    vertices_coords: fold.vertices_coords,
    faces_vertices: fold.faces_vertices,
    edges_vertices: inOrder(fold.edges_vertices),
    edges_assignment: inOrder(fold.edges_assignment),
    edges_foldAngle: inOrder(fold.edges_foldAngle),
  };
}

/** Runs in the browser, on the app's own modules. */
async function drawInPage([fold, lineWidth, size]) {
  const app = await import('/src/lib/creaseExport.ts');
  const artwork = app.buildCreaseExportArtwork(fold, [], {
    ...app.DEFAULT_CREASE_EXPORT_OPTIONS,
    lineWidth,
  });
  const page = app.composeCreaseExportSvg(artwork, app.EMPTY_CREASE_EXPORT_CAPTION);
  const png = await app.svgToPngCard(page.svg, page.width, page.height, {
    background: artwork.palette.canvas,
    ...size,
  });
  return Array.from(png);
}

async function drawCard(fold) {
  // Without the app's config, for the reasons `prerender-landing.mjs` gives.
  const vite = await createServer({
    root: WEB,
    configFile: false,
    appType: 'custom',
    logLevel: 'warn',
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  const browser = await chromium.launch();
  try {
    await vite.listen();
    const [origin] = vite.resolvedUrls.local;
    const page = await browser.newPage();
    // An empty page on the server's origin, to import the app's modules from.
    await page.route(origin, (route) => route.fulfill({ contentType: 'text/html', body: '' }));
    await page.goto(origin);
    return Buffer.from(await page.evaluate(drawInPage, [fold, LINE_WIDTH, CARD_SIZE]));
  } finally {
    await browser.close();
    await vite.close();
  }
}

const { values } = parseArgs({
  options: {
    source: { type: 'string' },
    component: { type: 'string', default: '0' },
    out: { type: 'string' },
  },
});
if (!values.source || !values.out) {
  console.error('usage: generate-og-card.mjs --source <input.osf|input.fold> --out <card.png>');
  console.error('  [--component N]');
  process.exit(2);
}

const fold = readFoldDocument(values.source, { component: Number(values.component) });
const png = await drawCard(borderLast(fold));
writeFileSync(values.out, png);
console.log(`Wrote ${values.out} (${CARD_SIZE.width}x${CARD_SIZE.height}, ${png.length} bytes)`);
