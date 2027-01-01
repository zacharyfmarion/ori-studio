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
 *   with the model still turned by hand. What one step leaves behind in the next is the kind
 *   of fault that hides here.
 * - It shows its author's picture, which its card in the strip has too.
 * - A step that folds looks different after it, and so does one whose layers, side or color
 *   are changed; put back, each is as it was.
 * - The strip, the header, the words and the crease pattern are all those of the step that
 *   shows.
 * - Nothing is thrown or logged as an error, and nothing is asked of a network.
 * - Without scripts, as on an iPhone that opens the file from Files, every step is there as
 *   a picture with its words.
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
import { servePagesLike } from './lib/serve-dist.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(repoRoot, 'apps/web/dist');

/** Wide enough for the panel to be beside the steps, and half as sharp as a screen: CI has no graphics card. */
const SCREEN = { viewport: { width: 1040, height: 620 }, deviceScaleFactor: 0.5 };
/** How far on each frame is. The page takes a longer wait for a pause. */
const FRAME_MS = 100;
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
/** As many steps as are taken in a hurry after a jump. */
const HURRIED = 2;
/** As many steps as have their layers opened in every way. */
const OPENED = 4;

/** Runs before the page's own script: draws its frames one after another, and looks at each. */
function driveFrames({ frameMs, look: { width, height } }) {
  const asked = new Map();
  const { port1, port2 } = new MessageChannel();
  let count = 0;
  let time = 0;
  let isPosted = false;
  let pictures = 0;
  const post = () => {
    if (isPosted || asked.size === 0) return;
    isPosted = true;
    port2.postMessage(null);
  };
  port1.onmessage = () => {
    isPosted = false;
    time += frameMs;
    const due = [...asked.values()];
    asked.clear();
    for (const draw of due) draw(time);
    post();
  };
  window.requestAnimationFrame = (draw) => {
    count += 1;
    asked.set(count, draw);
    post();
    return count;
  };
  window.cancelAnimationFrame = (id) => void asked.delete(id);

  // Pictures are all else that the page waits for.
  const counted = (make) =>
    function (...given) {
      pictures += 1;
      const made = make.apply(this, given);
      const done = () => void (pictures -= 1);
      made.then(done, done);
      return made;
    };
  HTMLImageElement.prototype.decode = counted(HTMLImageElement.prototype.decode);
  window.createImageBitmap = counted(window.createImageBitmap);

  // A canvas that WebGL draws on is emptied once it has been shown, unless it is asked to keep it.
  let drawn = null;
  const { getContext } = HTMLCanvasElement.prototype;
  HTMLCanvasElement.prototype.getContext = function (kind, given) {
    if (!String(kind).startsWith('webgl')) return getContext.call(this, kind, given);
    const context = getContext.call(this, kind, { ...given, preserveDrawingBuffer: true });
    if (context) drawn ??= this;
    return context;
  };
  const look = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d', {
    willReadFrequently: true,
  });
  const pixels = () => {
    const shown = drawn ?? document.querySelector('main img:not([hidden])');
    const [across, down] = [shown.naturalWidth ?? width, shown.naturalHeight ?? height];
    const by = Math.min(width / across, height / down);
    look.fillStyle = '#fff';
    look.fillRect(0, 0, width, height);
    look.drawImage(shown, 0, 0, by * across, by * down);
    return look.getImageData(0, 0, width, height).data;
  };

  const apart = (a, b, k, j) =>
    Math.max(...[0, 1, 2].map((channel) => Math.abs(a[k + channel] - b[j + channel])));
  /** What share of two pictures is further apart than `most`, of 255. */
  const shareOf = (now, then, most) => {
    let others = 0;
    for (let k = 0; k < now.length; k += 4) if (apart(now, then, k, k) > most) others += 1;
    return (4 * others) / now.length;
  };
  /** Where a picture is anything but its first pixel's color: `x, y, width, height`. */
  const boxOf = (data, width, height) => {
    let [left, top, right, bottom] = [width, height, 0, 0];
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (apart(data, data, 4 * (y * width + x), 0) <= 24) continue;
        [left, right] = [Math.min(left, x), Math.max(right, x + 1)];
        [top, bottom] = [Math.min(top, y), Math.max(bottom, y + 1)];
      }
    }
    return [left, top, right - left, bottom - top];
  };

  const seen = new Map();
  window.__check = {
    isDrawn: () => drawn !== null,
    isAtRest: () => asked.size === 0 && !isPosted && pictures === 0,
    note: (name) => void seen.set(name, pixels()),
    /** What share of the model's picture is another than when it was noted. */
    differs(name) {
      return shareOf(pixels(), seen.get(name), 32);
    },
    /**
     * What share of the model's picture is another than its card in the strip, which is the
     * author's picture drawn by the browser: each at the size that makes them equal.
     */
    differsFromCard(card) {
      const now = pixels();
      const [ground, box] = [now.slice(0, 3), boxOf(now, width, height)];
      const image = document.querySelectorAll('nav li button')[card].querySelector('img');
      const sheet = Object.assign(document.createElement('canvas'), { width: 800, height: 800 });
      const context = sheet.getContext('2d', { willReadFrequently: true });
      const by = Math.min(800 / image.naturalWidth, 800 / image.naturalHeight);
      const fill = (to, { width, height }) => {
        to.fillStyle = `rgb(${ground.join(' ')})`;
        to.fillRect(0, 0, width, height);
      };
      fill(context, sheet);
      context.drawImage(image, 0, 0, by * image.naturalWidth, by * image.naturalHeight);
      const from = boxOf(context.getImageData(0, 0, 800, 800).data, 800, 800);
      const same = Object.assign(document.createElement('canvas'), { width, height });
      const other = same.getContext('2d', { willReadFrequently: true });
      fill(other, same);
      other.imageSmoothingQuality = 'high';
      other.drawImage(sheet, ...from, ...box);
      return shareOf(now, other.getImageData(0, 0, width, height).data, 96);
    },
    /** Whether anything is drawn on the crease pattern's canvas. */
    hasPattern() {
      const canvas = document.querySelector('figure canvas');
      if (canvas.width === 0 || canvas.height === 0) return false;
      const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
      return data.some((value, k) => k % 4 === 3 && value > 0);
    },
  };
}

/** What a page does that nobody should see; `site` leaves out what other sites answer it. */
function faultsOf(page, site = '') {
  const faults = [];
  page.on('pageerror', (error) => faults.push(error.message));
  page.on('console', (message) => {
    const isOwn = message.location().url.startsWith(site);
    if (message.type() === 'error' && isOwn) faults.push(message.text());
  });
  return faults;
}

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
  await page.goto(`${url}diagram`);
  const exports = page.getByRole('button', { name: 'Export…' });
  const example = page.getByRole('button', { name: 'Open the example crane' });
  // Before its engine is there the app says so, and the example is to be asked for again.
  const until = Date.now() + 60_000;
  while (!(await exports.isEnabled())) {
    if (Date.now() > until) throw new Error('The example never opened');
    await example.click({ timeout: 1000 }).catch(() => undefined);
    await page.waitForTimeout(200);
  }
  await exports.click();
  const dialog = page.getByRole('dialog', { name: 'Export diagram' });
  await dialog.getByRole('tab', { name: /^Web page/ }).click();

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

  const downloading = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Export web page' }).click();
  const download = await downloading;
  check('the tab saves the file', download.suggestedFilename() === 'Crane.html');
  check('nothing goes wrong in the app', ...listed(faults));
  const file = path.join(folder, `${browser.browserType().name()}.html`);
  await download.saveAs(file);
  await context.close();
  return file;
}

// ---------------------------------------------------------------------------
// The file

/** A reader of the file: a page that is at rest whenever it is asked for anything. */
async function readerOf(context, address) {
  const page = await context.newPage();
  const faults = faultsOf(page);
  const asked = [];
  page.on('request', (request) => asked.push(request.url()));
  await page.addInitScript(driveFrames, { frameMs: FRAME_MS, look: LOOK });
  await page.goto(address);
  const button = (name) => page.getByRole('button', { name, exact: true });
  const toRest = () => page.waitForFunction(() => window.__check.isAtRest(), null, { polling: 5 });
  const arrive = async (place) => {
    await page.locator(`[data-place="${place}"]`).waitFor();
    await toRest();
  };
  return {
    ...{ page, faults, asked, button, toRest, arrive },
    press: async (one) => {
      await one.click();
      await toRest();
    },
    jumpTo: async (place) => {
      await page
        .locator('nav li button')
        .nth(place + 1)
        .click();
      await arrive(place);
    },
    /** As it is before its step, a turn too, which is made of itself as it comes up. */
    unfold: async () => {
      const before = button('Before');
      if (!(await before.isVisible())) return;
      await before.click();
      await toRest();
    },
    note: (name) => page.evaluate((name) => window.__check.note(name), name),
    differs: (name) => page.evaluate((name) => window.__check.differs(name), name),
    differsFromCard: (place) =>
      page.evaluate((card) => window.__check.differsFromCard(card), place + 1),
  };
}

/** From the first step to the last, back, and by jumps, with the crease pattern beside the model. */
async function walk(reader, check) {
  const { page, button, arrive, unfold, note, differs } = reader;
  await arrive('cover');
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
  for (let k = steps.length - 2; k >= 0; k -= 1) {
    // Every other one is left while the model is turning.
    if (k % 2 === 0) await page.keyboard.press('f');
    await page.keyboard.press('ArrowLeft');
    await arrive(k);
    await isAsBefore(k, back);
  }
  check('going back shows each step as it was', ...listed(back));
  for (let jump = 1, k = 0; jump <= JUMPS; jump += 1) {
    k = (k + Math.round(steps.length * 0.38) + jump) % steps.length;
    await page.keyboard.press('f');
    await reader.jumpTo(k);
    await isAsBefore(k, jumped);
    const isNearEnd = k + HURRIED >= steps.length;
    for (let step = 0; step < HURRIED; step += 1) {
      await page.keyboard.press(isNearEnd ? 'ArrowLeft' : 'ArrowRight');
    }
    k += isNearEnd ? -HURRIED : HURRIED;
    await arrive(k);
    await isAsBefore(k, hurried);
  }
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
  const apart = page.getByRole('slider', { name: 'How far apart the layers are' });
  const slideApart = async () => {
    await apart.fill('900');
    await reader.toRest();
  };
  const ways = ['Affine', 'Depth', 'Default'].map((way) => () => press(button(way)));
  const canOpen = () => apart.evaluate((slider) => !slider.closest('[inert]'));
  const asDrawn = (section) => () => press(button('As drawn').nth(section));
  const choices = {
    'another color': { changes: [() => press(button('Blue'))], restore: asDrawn(0) },
    'layers apart': { changes: [slideApart, ...ways], restore: asDrawn(1) },
    'the other side': {
      changes: [() => press(button('Other side'))],
      restore: () => press(button('Reset view')),
    },
  };

  let opened = 0;
  for (let k = 0; k < count && opened < OPENED; k += 1) {
    await reader.jumpTo(k);
    if (!(await canOpen())) continue;
    opened += 1;
    await unfold();
    for (const [what, choice] of Object.entries(choices)) await putBack(what, k, choice);
  }
  check('what is put back is as it was', ...listed(unlike));
  return Object.keys(choices).filter((what) => !shown.has(what));
}

/** The pictures and the words that the file has for who runs no scripts. */
async function readPlain(browser, address, count, check) {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(address);
  const items = page.locator('article li');
  const withPictures = page.locator('article li:has(img)');
  const broken = await page
    .locator('article img')
    .evaluateAll((pictures) => pictures.filter(({ naturalWidth }) => naturalWidth === 0).length);
  const found = [await items.count(), await withPictures.count(), broken];
  check(
    'without scripts every step is a picture with its words',
    found[0] === count && found[1] > 0 && found[2] === 0,
    `${found[0]} of ${count} steps, ${found[1]} pictures, ${found[2]} of them broken`
  );
  await context.close();
}

/** Gives whether its model is drawn, and what there is to show of a diagram that it never showed. */
async function foldFile(browser, file, check) {
  const address = pathToFileURL(file).href;
  const context = await browser.newContext(SCREEN);
  const reader = await readerOf(context, address);
  const { count, numbers, patterns } = await walk(reader, check);
  const isDrawn = await reader.page.evaluate(() => window.__check.isDrawn());
  const unseen = isDrawn ? await choose(reader, count, check) : [];
  if (patterns === 0) unseen.push('a crease pattern');
  check('nothing goes wrong in the page', ...listed(reader.faults));
  const outside = reader.asked.filter((url) => !/^(file|data|blob):/.test(url));
  check('nothing is asked of a network', ...listed(outside));

  const number = numbers[Math.floor(numbers.length / 2)];
  const sent = await readerOf(context, `${address}#step-${number}`);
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
