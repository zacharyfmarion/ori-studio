#!/usr/bin/env node
/**
 * Export the example crane as a web page from the built app, and fold it from that file.
 *
 * The page is an app of its own, which goes out in files that nobody can update afterwards
 * (`implementation-plans/diagram-web-page-export.md`). Its unit tests run in jsdom, where
 * nothing is laid out or drawn. This is what runs all of it, in Chromium and WebKit: the
 * tab as a person uses it, its preview under the app's own headers, and the saved file,
 * opened from disk as its reader opens it.
 *
 * It holds the page to rules that need no picture to compare with, so a change to how
 * things look never fails it:
 *
 * - A step looks the same however its reader got there: on, back, by a jump, or in a hurry
 *   with the model still turned by hand, and with the layers of another step open. What one
 *   step leaves behind in the next is the kind of fault that hides here.
 * - It shows its author's picture, which its card in the strip has too.
 * - A step that folds looks different after it, and so does one whose layers, side or color
 *   are changed; put back, each is as it was.
 * - The strip, the header, the words and the crease pattern are all those of the step that
 *   shows.
 * - Nothing is thrown or logged as an error, and nothing is asked of a network.
 * - Without scripts, as on an iPhone that opens the file from Files, every step is there as
 *   a picture with its words. Nobody else gets to see that list.
 *
 * A browser with no WebGL shows its reader the steps as still pictures, and is held to the
 * rest of it. One of the two has to draw.
 *
 * The page's time is this script's: each frame comes as soon as the one before it is drawn,
 * a tenth of a second on. So every fold is drawn on its way, as it is for a reader, and
 * nothing here waits for a length of time, which would be wrong on a slow machine.
 *
 *   node scripts/diagram-web-page-check.mjs             # needs apps/web/dist to be built
 *   node scripts/diagram-web-page-check.mjs page.html   # only folds a file that is there
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium, webkit } from 'playwright';
import { faultsOf, openWebPageTab, readerOf, saveWebPage } from './lib/diagram-web-page.mjs';
import { servePagesLike } from './lib/serve-dist.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(repoRoot, 'apps/web/dist');

/** Wide enough for the panel to be beside the steps, and half as sharp as a screen: CI has no graphics card. */
const SCREEN = { viewport: { width: 1040, height: 620 }, deviceScaleFactor: 0.5 };
/** The model is looked at this small. */
const LOOK = { width: 176, height: 112 };
/** Two pictures of one thing: no more than this share of them differs, where a line is from a sharper copy. */
const SAME = 0.01;
/** A step and its card, whose lines are as thick as each was drawn at: no more than this. */
const SAME_AS_CARD = 0.05;
/** Two pictures of different things: more than this does. */
const OTHER = 0.0005;
/** As many jumps as take in near and far, on and back. */
const JUMPS = 6;
/** As many times as the next step is asked for in a hurry after a jump, while one folds too. */
const HURRIED = 2;
/** As many steps as have their layers opened in every way. */
const OPENED = 4;

const listed = (faults) => [faults.length === 0, faults.join(' | ')];

// ---------------------------------------------------------------------------
// The app

/** Opens the example as a visitor does, and saves it from the Web page tab. */
async function exportExample(browser, url, folder, check) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 820 },
    acceptDownloads: true,
    serviceWorkers: 'block',
  });
  const page = await context.newPage();
  const faults = faultsOf(page, url);
  const dialog = await openWebPageTab(page, url);

  // The preview is the page itself. Made again in another paper style, it opens where it was.
  const shown = dialog.frameLocator('iframe:not([data-coming])');
  await shown.getByRole('button', { name: 'Start folding' }).click({ timeout: 60_000 });
  await shown.getByRole('button', { name: 'Next' }).click();
  await shown.locator('[data-place="1"]').waitFor();
  await dialog.locator('iframe').evaluate((frame) => frame.setAttribute('data-old', ''));
  await dialog.getByRole('combobox', { name: 'Paper style' }).click();
  await page.getByRole('option').nth(1).click();
  await dialog.locator('iframe[data-old]').waitFor({ state: 'detached' });
  const place = await shown.locator('[data-place]').getAttribute('data-place');
  check('the preview opens where the last one was', place === '1', place);

  const file = path.join(folder, `${browser.browserType().name()}.html`);
  const name = await saveWebPage(page, dialog, file);
  check('the tab saves the file', name === 'Crane.html', name);
  check('nothing goes wrong in the app', ...listed(faults));
  await context.close();
  return file;
}

// ---------------------------------------------------------------------------
// The file

/** From the first step to the last, back, and by jumps, with the crease pattern beside the model. */
async function walk(reader, check) {
  const { page, button, arrive, unfold, note, differs } = reader;
  await arrive('cover');
  // The strip opens a picture once its card comes into view. Here they are all wanted at once.
  await page.evaluate(() => {
    for (const image of document.images) image.loading = 'eager';
  });
  await page.waitForFunction(() => [...document.images].every(({ complete }) => complete));
  const [, ...steps] = await page.locator('nav li button').evaluateAll((cards) =>
    cards.map((card) => ({
      isTurn: card.dataset.kind === 'turn',
      label: card.getAttribute('aria-label'),
      number: Number(card.textContent),
      hasPicture: card.querySelector('img')?.naturalWidth > 0,
    }))
  );
  const names = steps.map(({ isTurn, number }, k) => (isTurn ? `turn at ${k}` : `${number}`));
  const bare = names.filter((_, k) => !steps[k].hasPicture);
  check('every step has a picture in the strip', ...listed(bare));

  const total = Math.max(...steps.map(({ number }) => number));
  const [misnamed, undrawn, begun, unlike, still] = [[], [], [], [], []];
  let near = 1;
  let patterns = 0;
  await button('Start folding').click();
  // As fast as it goes, so that fewer pictures are to be drawn.
  await button('Custom').click();
  await page.getByRole('slider', { name: 'Custom speed' }).fill('1000');
  // Only a diagram with crease patterns has the switch.
  const creasePatterns = page.getByRole('switch', { name: 'Crease pattern' });
  const hasPatterns = (await creasePatterns.count()) > 0;
  if (hasPatterns) await creasePatterns.click();
  for (const [k, { label, number, isTurn }] of steps.entries()) {
    if (k > 0) await page.keyboard.press('ArrowRight');
    await arrive(k);
    near = number || near;
    const says = await page.evaluate(() => [
      document.querySelector('nav [aria-current]').getAttribute('aria-label'),
      document.querySelector('main canvas').getAttribute('aria-label'),
      document.querySelector('header p').textContent,
      document.querySelector('footer [aria-live] span').textContent,
    ]);
    const words = isTurn ? label : label.replace(/^Step \d+(: )?/, '');
    const expected = [label, label, `Step ${near} of ${total}`, words];
    if (says.join('\n') !== expected.join('\n')) misnamed.push(`${names[k]}: ${says.join(', ')}`);
    if (hasPatterns) {
      const caption = await page.locator('figcaption').textContent();
      const isDue = !/^No crease pattern/.test(caption);
      // It is drawn once the browser has laid it out, which no frame of the page's tells.
      const isRight = await page
        .waitForFunction((isDue) => window.__check.hasPattern() === isDue, isDue, { timeout: 5000 })
        .then(() => true)
        .catch(() => false);
      if (!isRight) undrawn.push(`${names[k]}: ${caption}`);
      if (isDue) patterns += 1;
    }
    const after = button('After');
    const folds = await after.isVisible();
    // A turn has nothing to read, and is made as it comes up.
    if (folds && ((await after.getAttribute('aria-pressed')) === 'true') !== isTurn) {
      begun.push(names[k]);
    }
    await unfold();
    await note(k);
    if (!isTurn && (await reader.differsFromCard(k)) > SAME_AS_CARD) unlike.push(names[k]);
    if (!folds) continue;
    await reader.press(after);
    if ((await differs(k)) < OTHER) still.push(names[k]);
  }
  check('each step says which it is', ...listed(misnamed));
  check('each crease pattern is drawn', ...listed(undrawn));
  check('each step comes up before its fold', ...listed(begun));
  check('each step is the picture that its card has', ...listed(unlike));
  check('each step that folds looks different after it', ...listed(still));

  const isAsBefore = async (k, others) => {
    await unfold();
    const share = await differs(k);
    if (share > SAME) others.push(`${names[k]} by ${(100 * share).toFixed(1)}%`);
  };
  const [back, jumped, hurried] = [[], [], []];
  // Nothing comes after the last one: who asks for more is still there, and goes back from it.
  for (let more = 0; more < 3; more += 1) await page.keyboard.press('ArrowRight');
  for (let k = steps.length - 2; k >= 0; k -= 1) {
    // Every other one is left while the model is turning.
    if (k % 2 === 0) await page.keyboard.press('f');
    await page.keyboard.press('ArrowLeft');
    await arrive(k);
    await isAsBefore(k, back);
  }
  check('going back shows each step as it was', ...listed(back));
  const animations = page.getByRole('switch', { name: 'Animations' });
  for (let jump = 1, k = 0; jump <= JUMPS; jump += 1) {
    // Half of them with nothing that moves by itself.
    if (2 * jump === JUMPS + 2) await animations.click();
    k = (k + Math.round(steps.length * 0.38) + jump) % steps.length;
    await page.keyboard.press('f');
    await reader.jumpTo(k);
    await isAsBefore(k, jumped);
    const isNearEnd = k + HURRIED >= steps.length;
    const by = isNearEnd ? Math.min(HURRIED, k) : HURRIED;
    for (let step = 0; step < by; step += 1) {
      await page.keyboard.press(isNearEnd ? 'ArrowLeft' : 'ArrowRight');
    }
    await reader.toRest();
    const from = k;
    k = Number(await page.locator('[data-place]').getAttribute('data-place'));
    if (isNearEnd ? k >= from : k <= from) hurried.push(`${names[from]} leads to ${names[k]}`);
    await isAsBefore(k, hurried);
  }
  await animations.click();
  check('a jump shows a step as it was', ...listed(jumped));
  check('so do several steps in a hurry', ...listed(hurried));
  if (hasPatterns) await creasePatterns.click();
  const numbers = steps.map(({ number }) => number).filter(Boolean);
  return { count: steps.length, numbers, patterns };
}

/** What can be chosen of the view, and put back, on the model alone. Gives what never showed. */
async function choose(reader, count, check) {
  const { page, button, press, unfold, note, differs } = reader;
  const unlike = [];
  const shown = new Set();
  const putBack = async (what, k, { changes, restore }) => {
    await note(what);
    for (const change of changes) {
      await change();
      if ((await differs(what)) > OTHER) shown.add(what);
    }
    await restore();
    const left = await differs(what);
    if (left > SAME) unlike.push(`${what} at ${k} by ${(100 * left).toFixed(1)}%`);
  };
  const slider = (name) => page.getByRole('slider', { name });
  const slideToEnd = async (name) => {
    await slider(name).fill(await slider(name).getAttribute('max'));
    await reader.toRest();
  };
  const slideApart = () => slideToEnd('Amount');
  const ways = [
    ...['Affine', 'Top', 'Bottom'].map((name) => () => press(button(name))),
    ...['Skew', 'Axis'].map((name) => () => slideToEnd(name)),
    ...['Depth', 'Default'].map((name) => () => press(button(name))),
  ];
  const canOpen = () => slider('Amount').evaluate((one) => !one.closest('[inert]'));
  const asDrawn = () => press(button('As drawn'));
  const choices = {
    'another color': { changes: [() => press(button('Blue'))], restore: asDrawn },
    'layers apart': { changes: [slideApart, ...ways], restore: reader.resetLayers },
    'the other side': {
      changes: [() => press(button('Other side'))],
      restore: () => press(button('Reset view')),
    },
  };

  let opened = 0;
  const touched = [];
  for (let k = 0; k < count && opened < OPENED; k += 1) {
    await reader.jumpTo(k);
    if (!(await canOpen())) continue;
    opened += 1;
    await unfold();
    for (const [what, choice] of Object.entries(choices)) await putBack(what, k, choice);
    // Left open, they are this step's and not the next one's.
    if (k + 1 === count) continue;
    const next = async () => {
      await reader.jumpTo(k + 1);
      await unfold();
    };
    await next();
    await note('next');
    await reader.jumpTo(k);
    await slideApart();
    await next();
    const share = await differs('next');
    if (share > SAME) touched.push(`${k + 1} by ${(100 * share).toFixed(1)}%`);
  }
  check('layers that are left open change no other step', ...listed(touched));
  const inStrip = 'another color in the strip';
  const cards = () =>
    page.locator('nav li img').evaluateAll((all) => all.map(({ src }) => src).join());
  const drawn = await cards();
  await press(button('Blue'));
  if ((await cards()) !== drawn) shown.add(inStrip);
  await asDrawn();
  if ((await cards()) !== drawn) unlike.push('the strip');
  check('what is put back is as it was', ...listed(unlike));
  return [...Object.keys(choices), inStrip].filter((what) => !shown.has(what));
}

/** The pictures and the words that the file has for who runs no scripts. */
async function readPlain(browser, address, count, check) {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(address);
  const items = page.locator('article li');
  const isLaidOut = await items
    .first()
    .evaluate((item) => getComputedStyle(item.parentElement).display === 'grid');
  const withPictures = page.locator('article li:has(img)');
  const broken = await page
    .locator('article img')
    .evaluateAll((pictures) => pictures.filter(({ naturalWidth }) => naturalWidth === 0).length);
  const found = [await items.count(), await withPictures.count(), broken];
  check(
    'without scripts every step is a picture with its words',
    isLaidOut && found[0] === count && found[1] > 0 && found[2] === 0,
    `${found[0]} of ${count} steps, ${found[1]} pictures, ${found[2]} of them broken${isLaidOut ? '' : ', without their styles'}`
  );
  await context.close();
}

/** Gives whether its model is drawn, and what there is to show of a diagram that it never showed. */
async function foldFile(browser, file, check) {
  const address = pathToFileURL(file).href;
  const context = await browser.newContext(SCREEN);
  const reader = await readerOf(context, address, LOOK);
  const isListSeen = await reader.page.evaluate(() => window.__check.isListSeen());
  check('who can run the page is not shown its list first', !isListSeen);
  const { count, numbers, patterns } = await walk(reader, check);
  const isDrawn = await reader.page.evaluate(() => window.__check.isDrawn());
  const unseen = isDrawn ? await choose(reader, count, check) : [];
  if (patterns === 0) unseen.push('a crease pattern');
  check('nothing goes wrong in the page', ...listed(reader.faults));
  const outside = reader.asked.filter((url) => !/^(file|data|blob):/.test(url));
  check('nothing is asked of a network', ...listed(outside));

  const number = numbers[Math.floor(numbers.length / 2)];
  const sent = await readerOf(context, `${address}#step-${number}`, LOOK);
  const says = await sent.page.locator('header p').textContent();
  check('an address opens at its step', says.startsWith(`Step ${number} of`), says);
  await context.close();
  await readPlain(browser, address, count, check);
  return { isDrawn, unseen };
}

// ---------------------------------------------------------------------------

const given = process.argv[2];
const folder = mkdtempSync(path.join(tmpdir(), 'diagram-web-page-'));
const site = given ? null : await servePagesLike(distDir);

/** One browser's results, printed together once all are done. */
const lanes = await Promise.all(
  [chromium, webkit].map(async (kind) => {
    const results = [];
    const check = (what, ok, detail = '') => results.push({ what, ok, detail });
    const browser = await kind.launch();
    const from = Date.now();
    let isDrawn = false;
    try {
      const file = given ?? (await exportExample(browser, site.url, folder, check));
      const folded = await foldFile(browser, path.resolve(file), check);
      ({ isDrawn } = folded);
      // What another diagram has to show is its own affair.
      if (!given) check('the crane shows all that can be chosen', ...listed(folded.unseen));
    } catch (error) {
      check('it gets to the end', false, error.stack);
    } finally {
      await browser.close();
    }
    return { name: kind.name(), results, isDrawn, seconds: (Date.now() - from) / 1000 };
  })
);
await site?.close();
rmSync(folder, { recursive: true });

for (const { name, results, isDrawn, seconds } of lanes) {
  console.log(`\n${name}, ${isDrawn ? 'drawing' : 'still pictures'}, ${seconds.toFixed(0)} s`);
  for (const { what, ok, detail } of results) {
    console.log(`  ${ok ? '✓' : '✗'} ${what}${!ok && detail ? `: ${detail}` : ''}`);
  }
}
const isDrawn = lanes.some((one) => one.isDrawn);
if (!isDrawn) console.log('\n✗ no browser here draws the model');
process.exit(isDrawn && lanes.every(({ results }) => results.every(({ ok }) => ok)) ? 0 : 1);
