#!/usr/bin/env node
/**
 * Hold the landing page's static first paint to the page React renders: zero differing pixels.
 *
 * A first visit to `/` paints the prerendered copy of the welcome page before the app has
 * loaded, and the app then swaps it for its own render in one frame
 * (`apps/web/src/seo/staticPaint.ts`, `staticCopy.ts`). That only works if the two look
 * exactly alike. The copy this replaced did not — no start screen, another palette — and it
 * flashed and then snapped into the real page. So this lane is the gate, not a smoke test:
 *
 * - The first paint, taken with the app's entry chunk blocked so only the HTML, the CSS and
 *   the two inline scripts run, against the live page once React has taken over. Compared
 *   at the top and scrolled into the landing, in Chromium and WebKit, on a desktop and a
 *   phone, in both default themes. The start figure is masked: its canvas and credit stay
 *   empty until its GL module loads at idle, which only the live page ever does.
 * - With the holiday decorations up, and without: the page is built with them out of sight,
 *   and both renders then go by the reader's date. So each combination has a date of its
 *   own, and the lane checks the same thing whatever day it runs.
 * - Every frame on the way there, which a screenshot of the settled page cannot see. The
 *   parser paints what it has so far, and it once painted the desktop copy on a phone
 *   before the script after it could swap in the phone one. So: no frame shows the copy
 *   before it is finished, or the wrong variant of it, and from the first frame with the
 *   copy to the live page there is always exactly one of them — no blank frame, no double.
 * - The visitors the copy cannot be guaranteed to match, each of whom must never see it:
 *   another language, the desktop app, "Show welcome on startup" off, a non-default theme,
 *   and the editor's URL (which Pages answers with this same file).
 *
 *   node scripts/static-paint-check.mjs        # needs apps/web/dist built *and* prerendered
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, errors, webkit } from 'playwright';
import { servePagesLike } from './lib/serve-dist.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(repoRoot, 'apps/web/dist');

/**
 * The document arrives in pieces, so the browser renders frames of a half-parsed page —
 * which a local server otherwise never shows it, and which is where a copy shown before it
 * is finished would be seen.
 */
const TRICKLE = { chunkBytes: 8 * 1024, delayMs: 40 };

/** The app's entry chunk. Blocking it leaves exactly what paints before the app arrives. */
const ENTRY = /\/assets\/index-[^/]+\.js$/;

const PROFILES = {
  desktop: { viewport: { width: 1350, height: 940 } },
  phone: {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  },
};

/** The themes, and the day each is looked at on: one with the decorations up, one without. */
const SCHEMES = {
  dark: { day: '2026-12-24T12:00:00', trimmed: true },
  light: { day: '2027-06-15T12:00:00', trimmed: false },
};

/**
 * Moves the page's calendar to `day`, and nothing else. Playwright's own clock would take
 * over the animation frames that the probe below counts.
 */
function setCalendar(day) {
  const RealDate = Date;
  const shift = new RealDate(day).getTime() - RealDate.now();
  window.Date = class extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(RealDate.now() + shift);
      else super(...args);
    }
    static now() {
      return RealDate.now() + shift;
    }
  };
}

/**
 * The lanes run side by side — the engines are independent, and this is CI's longest job
 * — so each keeps its own results, and they are printed together, in order, once all of
 * them have finished.
 */
function lane() {
  const results = [];
  const check = (name, ok, detail = '') => results.push({ name, ok, detail });
  return { results, check };
}

/** A new page of `context`, loaded. One that never gets there says which files it waits for. */
async function loadPage(context, url) {
  const page = await context.newPage();
  const open = new Set();
  page.on('request', (request) => open.add(request));
  page.on('requestfinished', (request) => open.delete(request));
  page.on('requestfailed', (request) => open.delete(request));
  try {
    await page.goto(url, { waitUntil: 'load' });
  } catch (error) {
    if (!(error instanceof errors.TimeoutError)) throw error;
    const files = [...open].map((request) => new URL(request.url()).pathname);
    throw new errors.TimeoutError(
      `${url} never finished loading. Still waiting for: ${files.join(', ') || 'no file'}`
    );
  }
  return page;
}

/**
 * Runs `look`, and once more if a page in it stalled.
 *
 * A load on CI's machine can stall for good (one of this lane's first forty-odd runs did,
 * on code that had passed). That says nothing about how the page looks, which is what is
 * checked here, so it gets a second try and the run says so. A page that is really stuck
 * stalls both times, and fails the lane.
 */
async function withSecondTry(name, look) {
  try {
    return await look();
  } catch (error) {
    if (!(error instanceof errors.TimeoutError)) throw error;
    const annotate = process.env.GITHUB_ACTIONS === 'true' ? '::warning::' : '';
    console.log(`${annotate}Looking again at ${name}: ${error.message}`);
    return look();
  }
}

const TOOK_OVER = () =>
  !document.getElementById('seo-content') && !!document.querySelector('#root .welcome-page');

/**
 * Installed before the page's own scripts: records what every rendered frame shows. An
 * animation-frame callback runs just before its frame renders, so each sample is that frame.
 */
function frameProbe() {
  const frames = [];
  Object.defineProperty(window, '__paintFrames', { value: frames });
  let live = 0;
  const sample = () => {
    const copy = document.getElementById('seo-content');
    const shown = !!copy && getComputedStyle(copy).display !== 'none';
    const frame = {
      copy: shown,
      finished: document.documentElement.getAttribute('data-static-paint') === 'shown',
      surface: shown
        ? (copy.querySelector('.app-layout')?.getAttribute('data-surface') ?? 'desktop')
        : null,
      live: !!document.querySelector('#root .welcome-page'),
    };
    frames.push(frame);
    if (frame.live) live += 1;
    if (frames.length < 1500 && live < 30) requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
}

const readFrames = (page) => page.evaluate(() => window.__paintFrames.slice());

/**
 * Let a render finish before it is photographed: fonts, the images in view loaded and
 * decoded, and two frames for React to act on the scroll. Network idle alone is not enough —
 * a scroll that needs no new image settles at once, before the page has answered it.
 */
async function settle(page) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(async () => {
    await document.fonts.ready;
    // Both axes: a phone's swipe carousel holds its other slides beside the visible one,
    // and WebKit rightly leaves them unloaded until swiped to — waiting on them cost the
    // phone half of this lane 10 s a settle.
    const inView = [...document.images].filter((image) => {
      const box = image.getBoundingClientRect();
      return (
        box.width > 0 &&
        box.bottom > 0 &&
        box.top < innerHeight &&
        box.right > 0 &&
        box.left < innerWidth
      );
    });
    const loaded = (image) =>
      image.complete
        ? Promise.resolve()
        : new Promise((resolve) => {
            image.addEventListener('load', resolve, { once: true });
            image.addEventListener('error', resolve, { once: true });
          });
    const ready = Promise.all(
      inView.map((image) => loaded(image).then(() => image.decode().catch(() => {})))
    );
    await Promise.race([ready, new Promise((resolve) => setTimeout(resolve, 10_000))]);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
}

async function shoot(page) {
  return page.screenshot({
    animations: 'disabled',
    caret: 'hide',
    // The figure moves, and the first paint leaves its frame empty.
    mask: [page.locator('.start-screen__preview-frame')],
  });
}

/** Scroll the welcome page's scroller the same distance in both renders, without easing. */
async function scrollLanding(page, viewports) {
  await page.evaluate((by) => {
    const scroller = document.querySelector('.welcome-page');
    scroller?.scrollTo({ top: Math.round(scroller.clientHeight * by), behavior: 'instant' });
  }, viewports);
}

/** Whether the holiday decorations are on screen. */
const TRIMMED = () => {
  const trim = document.querySelector('[data-festive-trim]');
  return !!trim && getComputedStyle(trim).display !== 'none';
};

/** The first paint and the live page, at the top and scrolled, for one combination. */
async function pair(browser, profile, colorScheme, url) {
  const { day } = SCHEMES[colorScheme];
  const first = await browser.newContext({ ...profile, colorScheme });
  await first.route(ENTRY, (route) => route.abort());
  await first.addInitScript(setCalendar, day);
  await first.addInitScript(frameProbe);
  const firstPage = await loadPage(first, url);
  await settle(firstPage);
  const kept = await firstPage.evaluate(() => {
    const copy = document.getElementById('seo-content');
    return !!copy && getComputedStyle(copy).display !== 'none';
  });
  const firstTrimmed = await firstPage.evaluate(TRIMMED);
  const firstFrames = await readFrames(firstPage);
  const firstTop = await shoot(firstPage);
  await scrollLanding(firstPage, 1.6);
  await settle(firstPage);
  const firstScrolled = await shoot(firstPage);
  await first.close();

  const live = await browser.newContext({ ...profile, colorScheme });
  await live.addInitScript(setCalendar, day);
  await live.addInitScript(frameProbe);
  const livePage = await loadPage(live, url);
  await livePage.waitForFunction(TOOK_OVER, null, { timeout: 30_000 });
  await settle(livePage);
  const liveTrimmed = await livePage.evaluate(TRIMMED);
  const liveFrames = await readFrames(livePage);
  const liveTop = await shoot(livePage);
  await scrollLanding(livePage, 1.6);
  await settle(livePage);
  const liveScrolled = await shoot(livePage);
  await live.close();

  return {
    kept,
    trimmed: [firstTrimmed, liveTrimmed],
    frames: { first: firstFrames, live: liveFrames },
    top: [firstTop, liveTop],
    scrolled: [firstScrolled, liveScrolled],
  };
}

/** What the frame samples say about one combination, as named checks. */
function frameChecks(check, name, device, frames) {
  const all = [...frames.first, ...frames.live];
  const withCopy = all.filter((frame) => frame.copy);
  const unfinished = withCopy.filter((frame) => !frame.finished).length;
  check(
    `${name}: no frame shows the copy unfinished`,
    unfinished === 0,
    unfinished ? `${unfinished} frame(s)` : ''
  );
  const expected = device === 'phone' ? 'phone' : 'desktop';
  const wrong = withCopy.filter((frame) => frame.surface !== expected).length;
  check(
    `${name}: every frame with the copy shows the ${expected} copy`,
    wrong === 0,
    wrong ? `${wrong} frame(s)` : ''
  );
  const start = frames.live.findIndex((frame) => frame.copy || frame.live);
  const handover = start === -1 ? [] : frames.live.slice(start);
  const gaps = handover.filter((frame) => frame.copy === frame.live).length;
  check(
    `${name}: the copy is the first frame with content, and hands over to the live page with no blank or doubled frame`,
    start !== -1 && frames.live[start].copy && handover.some((frame) => frame.live) && gaps === 0,
    start === -1 ? 'no frame with content was sampled' : gaps ? `${gaps} frame(s)` : ''
  );
}

/** Differing pixels between two PNGs, counted in a browser so this needs no image library. */
async function differingPixels(page, a, b) {
  if (a.equals(b)) return 0;
  return page.evaluate(
    async ([first, second]) => {
      const load = (src) =>
        new Promise((resolve, reject) => {
          const image = new Image();
          image.onload = () => resolve(image);
          image.onerror = reject;
          image.src = src;
        });
      const [x, y] = await Promise.all([load(first), load(second)]);
      if (x.width !== y.width || x.height !== y.height) return Number.POSITIVE_INFINITY;
      const read = (image) => {
        const canvas = new OffscreenCanvas(image.width, image.height);
        const context = canvas.getContext('2d');
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, image.width, image.height).data;
      };
      const [p, q] = [read(x), read(y)];
      let count = 0;
      for (let i = 0; i < p.length; i += 4) {
        if (p[i] !== q[i] || p[i + 1] !== q[i + 1] || p[i + 2] !== q[i + 2]) count += 1;
      }
      return count;
    },
    [
      `data:image/png;base64,${a.toString('base64')}`,
      `data:image/png;base64,${b.toString('base64')}`,
    ]
  );
}

/** Loads `url` with the app blocked and reports whether the copy survived the inline scripts. */
async function copySurvives(browser, url, setup = {}) {
  const context = await browser.newContext({
    ...PROFILES.desktop,
    colorScheme: 'dark',
    ...setup.context,
  });
  await context.route(ENTRY, (route) => route.abort());
  if (setup.init) await context.addInitScript(setup.init);
  const page = await loadPage(context, url);
  const survives = await page.evaluate(() => !!document.getElementById('seo-content'));
  await context.close();
  return survives;
}

/** Every device and theme in one engine: the first paint against the live page, and every frame. */
async function engineLane(engine, browser, url, comparer, failures) {
  const { results, check } = lane();
  for (const [device, profile] of Object.entries(PROFILES)) {
    for (const [scheme, { trimmed }] of Object.entries(SCHEMES)) {
      const name = `${engine} ${device} ${scheme}`;
      const shots = await withSecondTry(name, () => pair(browser, profile, scheme, url));
      check(`${name}: the copy is the first paint`, shots.kept);
      check(
        `${name}: the holiday decorations are ${trimmed ? 'up' : 'down'} in both`,
        shots.trimmed.every((up) => up === trimmed)
      );
      frameChecks(check, name, device, shots.frames);
      for (const [where, [first, live]] of Object.entries({
        top: shots.top,
        scrolled: shots.scrolled,
      })) {
        const diff = await differingPixels(comparer, first, live);
        if (diff !== 0) {
          const stem = path.join(failures, `${name.replaceAll(' ', '-')}-${where}`);
          writeFileSync(`${stem}-first.png`, first);
          writeFileSync(`${stem}-live.png`, live);
        }
        check(
          `${name}: identical to the live page ${where === 'top' ? 'at the top' : 'scrolled'}`,
          diff === 0,
          diff ? `${diff} px differ` : ''
        );
      }
    }
  }
  return results;
}

/** Who gets the copy at all: `/welcome` does, and nobody the copy could not match. */
async function visitorsLane(browser, url) {
  const { results, check } = lane();
  const survives = (page, setup) =>
    withSecondTry(`/${page}`, () => copySurvives(browser, `${url}${page}`, setup));
  check('/welcome paints its copy too', await survives('welcome'));
  const removed = {
    'a reader whose language is not English': { context: { locale: 'ja-JP' } },
    'the desktop app': {
      init: () => {
        window.__TAURI_INTERNALS__ = {};
      },
    },
    '"Show welcome on startup" turned off': {
      init: () => localStorage.setItem('oristudio:show-welcome-on-startup', 'false'),
    },
    'a saved theme the copy was not painted in': {
      init: () => localStorage.setItem('oristudio:theme', 'Dracula'),
    },
  };
  for (const [who, setup] of Object.entries(removed)) {
    check(`never shows the copy to ${who}`, !(await survives('', setup)));
  }
  check('never shows the copy on the editor’s URL', !(await survives('edit')));
  return results;
}

async function main() {
  const server = await servePagesLike(distDir, { trickleHtml: TRICKLE });
  const failures = mkdtempSync(path.join(tmpdir(), 'ori-static-paint-'));
  const browsers = { chromium: await chromium.launch(), webkit: await webkit.launch() };
  const comparer = await (await browsers.chromium.newContext()).newPage();
  let results;
  try {
    const lanes = await Promise.all([
      ...Object.entries(browsers).map(([engine, browser]) =>
        engineLane(engine, browser, server.url, comparer, failures)
      ),
      visitorsLane(browsers.chromium, server.url),
    ]);
    results = lanes.flat();
  } finally {
    await Promise.all(Object.values(browsers).map((browser) => browser.close()));
    await server.close();
  }

  for (const { name, ok, detail } of results) {
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
  }
  const failed = results.filter((result) => !result.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) {
    console.log(`Screenshots of every difference: ${failures}`);
    process.exit(1);
  }
}

await main().catch((error) => {
  console.error(`\nThe lane threw before it finished: ${error?.stack ?? error}`);
  process.exit(1);
});
