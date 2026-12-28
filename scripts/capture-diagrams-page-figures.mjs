#!/usr/bin/env node
/**
 * Capture the whole-window screenshots the origami diagrams page shows
 * (`apps/web/src/site/pages/DiagramFeatures.tsx`), in both themes.
 *
 * The page's Fold and Annotate sections show the app itself rather than a crop of it, so
 * a reader sees what they will be working in. Those pictures go stale every time the
 * chrome around the canvas changes, and a recipe is what makes retaking them one command
 * instead of an afternoon: this drives a running dev server through the same steps a
 * person would take and writes one master per figure and theme.
 *
 *   scripts/dev-server.sh start
 *   node scripts/capture-diagrams-page-figures.mjs            # http://localhost:5224
 *   node scripts/capture-diagrams-page-figures.mjs 5324       # another port
 *   apps/web/scripts/gen-landing-images.sh                    # the responsive variants
 *
 * Two documents, both in the repo: the bird base a Fold fixture folds
 * (`tests/fixtures/fold-examples/petal-fold.osf`), for the Fold section, and the example
 * crane the empty Diagram offers, for Annotate. Nothing here draws: every arrow in these
 * pictures is one the document already has.
 *
 * Needs `cwebp` (libwebp). The masters are 3456 px wide, which is what
 * `LandingFigure`'s `srcset` says they are.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(repoRoot, 'apps/web/public/landing');
const base = `http://localhost:${process.argv[2] ?? '5224'}`;

/** 1728 × 972 at 2× is the 3456 × 1944 the other landing masters are. */
const VIEWPORT = { width: 1728, height: 972 };

/** The crane's steps that each show a different kind of annotation, by step number. */
const ANNOTATE_STEPS = [
  { step: 1, name: 'diagrams-annotate-marks' },
  { step: 8, name: 'diagrams-annotate-arrows' },
  { step: 9, name: 'diagrams-annotate-hidden' },
  { step: 10, name: 'diagrams-annotate-callouts' },
  { step: 23, name: 'diagrams-annotate-enlarge' },
  { step: 24, name: 'diagrams-annotate-enlarged' },
];

const work = mkdtempSync(path.join(tmpdir(), 'diagrams-figures-'));

/**
 * A context per document, so each opens in an app that has never held another: no
 * unsaved-changes prompt, and nothing of the last one left in a pane. A first visit opens
 * in the system's theme, so the colour scheme is the theme.
 */
function newContext(browser, theme) {
  return browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 2, colorScheme: theme });
}

async function settle(page, ms = 1200) {
  await page.waitForTimeout(ms);
  // Off every control, so no button is caught hovered and no tooltip is open.
  await page.mouse.move(1000, 18);
  await page.waitForTimeout(250);
}

async function save(page, name, theme) {
  const png = path.join(work, `${name}-${theme}.png`);
  await page.screenshot({ path: png });
  execFileSync('cwebp', [
    '-quiet',
    '-q',
    '92',
    '-m',
    '6',
    '-sharp_yuv',
    png,
    '-o',
    path.join(outDir, `${name}-${theme}.webp`),
  ]);
  console.log(`  ${name}-${theme}`);
}

/** The Fold workspace on the bird base, then the Diagram's picker over that sequence. */
async function captureFold(browser, theme) {
  const context = await newContext(browser, theme);
  const page = await context.newPage();
  // Without the File System Access picker the app falls back to a file input, which is
  // the one a script can answer.
  await page.addInitScript(() => {
    delete window.showOpenFilePicker;
  });
  await page.goto(`${base}/fold`, { waitUntil: 'load' });
  await page.getByRole('banner').getByRole('button', { name: 'Fold' }).waitFor();
  await page.waitForTimeout(2500);

  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('banner').getByRole('button', { name: 'File' }).click();
  await page.getByRole('menuitem', { name: /^Open/ }).first().click();
  await (
    await chooser
  ).setFiles(path.join(repoRoot, 'tests/fixtures/fold-examples/petal-fold.osf'));
  await page.locator('button', { hasText: /^10Petal$/ }).waitFor();
  await page.waitForTimeout(2500);

  // Coloured paper, coloured side out: the fixture is drawn in the diagram's grey.
  await page.getByText('Paper', { exact: true }).last().click();
  await page.getByRole('combobox', { name: 'Style' }).click();
  await page.getByRole('option', { name: 'Default' }).click();
  await page.getByRole('button', { name: 'Back up' }).click();
  await page.waitForTimeout(800);

  // The first petal fold, with the tool's instructions folded away.
  await page.locator('button', { hasText: /^7Petal$/ }).click();
  await page.getByText('Step', { exact: true }).first().click();
  await page.getByRole('button', { name: /Valley fold · A/ }).click();
  await settle(page, 2500);
  await save(page, 'diagrams-fold-sequence', theme);

  await page.getByRole('button', { name: 'Diagram workspace' }).click();
  await page.getByRole('button', { name: 'Import' }).click();
  await page.getByRole('menuitem', { name: /From Fold/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText('Finished').waitFor();
  await page.waitForTimeout(3500);
  // The opening folds, picked: what the picker is for.
  for (const label of ['Step 1', 'Step 2', 'Step 3']) {
    await dialog.getByText(label, { exact: true }).click();
  }
  await settle(page);
  await save(page, 'diagrams-fold-import', theme);
  await context.close();
}

/** Annotate, on the steps of the example crane that show one kind of mark each. */
async function captureAnnotate(browser, theme) {
  const context = await newContext(browser, theme);
  const page = await context.newPage();
  await page.goto(`${base}/diagram`, { waitUntil: 'load' });
  const example = page.getByRole('button', { name: /example crane/i });
  await example.waitFor();
  // The button is there before the workspace behind it can open a project.
  await page.waitForTimeout(3000);
  await example.click();
  // The cards' own Annotate buttons show on hover; the click is what matters here.
  const annotate = page.locator('button[title="Annotate"], button[aria-label="Annotate"]').first();
  await annotate.waitFor({ state: 'attached', timeout: 60_000 });
  await page.waitForTimeout(4000);
  await annotate.dispatchEvent('click');
  await page.getByText('Step 1 of 28').waitFor();

  let current = 1;
  for (const { step, name } of ANNOTATE_STEPS) {
    while (current < step) {
      await page.getByRole('button', { name: 'Next Step' }).first().click();
      await page.waitForTimeout(300);
      current += 1;
    }
    await page.getByText(`Step ${step} of 28`).waitFor();
    await page.waitForTimeout(2500);
    // A picture this build draws a hair differently from the one the example was saved
    // with asks whether its marks still belong. They do; the notice is not the subject.
    const keep = page.getByRole('button', { name: 'Keep Them Here' });
    if ((await keep.count()) > 0) await keep.click();
    await settle(page);
    await save(page, name, theme);
  }
  await context.close();
}

const browser = await chromium.launch();
try {
  for (const theme of ['dark', 'light']) {
    console.log(theme);
    await captureFold(browser, theme);
    await captureAnnotate(browser, theme);
  }
} finally {
  await browser.close();
  rmSync(work, { recursive: true, force: true });
}
