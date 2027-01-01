/**
 * The corpus's diagrams as the web pages they are exported as, before and after a change
 * (tests/corpus/README.md, "Diagram corpus").
 *
 * A built app exports each diagram, and Chromium opens the file and draws every step: before
 * it, after it, and with its layers apart. So a picture changes here with anything on its
 * way: how a step is recorded, the page's player, or the drawing that both share with the
 * video and with Fold. Nothing is drawn by a clock (`scripts/lib/diagram-web-page.mjs`), so
 * the same code gives the same pixels.
 */
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { pixelDiff } from '../lib/canvasShots.mjs';
import { faultsOf, openWebPageTab, readerOf, saveWebPage } from '../lib/diagram-web-page.mjs';
import { servePagesLike } from '../lib/serve-dist.mjs';

/** As many diagrams at once as leave a Mac usable. */
const TOGETHER = 4;
const SCREEN = { viewport: { width: 1040, height: 700 } };
const PICTURE = { width: 720, height: 440 };
const RESULTS = 'web-pages.json';

/** Exports and draws every diagram; `models` are `{ slug, file }`. Writes everything under `out`. */
export async function drawWebPages({ dist, models, out }) {
  mkdirSync(out, { recursive: true });
  const site = await servePagesLike(dist);
  const browser = await chromium.launch();
  const queue = [...models];
  const diagrams = [];
  const work = async () => {
    for (let model = queue.shift(); model; model = queue.shift()) {
      const diagram = await drawDiagram(browser, site.url, model, out);
      diagrams.push(diagram);
      const { slug, pictures, problems } = diagram;
      const said = problems.length === 0 ? '' : ` (${problems.length} problems)`;
      console.log(`    ${slug}: ${Object.keys(pictures).length} pictures${said}`);
    }
  };
  try {
    await Promise.all(Array.from({ length: TOGETHER }, work));
  } finally {
    await browser.close();
    await site.close();
  }
  writeFileSync(join(out, RESULTS), `${JSON.stringify(diagrams, null, 1)}\n`);
}

/** One diagram's pictures by what each shows, and what went wrong on the way. */
async function drawDiagram(browser, url, { slug, file }, out) {
  const folder = join(out, slug);
  mkdirSync(folder, { recursive: true });
  const problems = [];
  const pictures = {};
  let bytes = 0;
  const app = await browser.newContext({ acceptDownloads: true, serviceWorkers: 'block' });
  const reading = await browser.newContext(SCREEN);
  try {
    const page = await app.newPage();
    const faults = faultsOf(page, url);
    const dialog = await openWebPageTab(page, url, file);
    const saved = join(folder, 'page.html');
    const isSaved = (await saveWebPage(page, dialog, saved)) !== null;
    problems.push(...faults);
    if (!isSaved) return { slug, bytes, pictures, problems };
    bytes = statSync(saved).size;

    const reader = await readerOf(reading, pathToFileURL(saved).href, PICTURE);
    await drawSteps(reader, (name, picture) => {
      const at = `${slug}/${name.replaceAll(/[^\w]+/g, '-')}.png`;
      writeFileSync(join(out, at), Buffer.from(picture, 'base64'));
      pictures[name] = at;
    });
    problems.push(...reader.faults);
  } catch (error) {
    problems.push(error.message);
  } finally {
    await app.close();
    await reading.close();
  }
  return { slug, bytes, pictures, problems };
}

async function drawSteps(reader, keep) {
  const { page, button, press, arrive, unfold, resetLayers } = reader;
  const draw = async (name) => keep(name, await page.evaluate(() => window.__check.picture()));
  await arrive('cover');
  await draw('cover');
  const count = (await page.locator('nav li button').count()) - 1;
  const amount = page.getByRole('slider', { name: 'Amount' });
  const canOpen = () => amount.evaluate((slider) => !slider.closest('[inert]'));
  await button('Start folding').click();
  for (let k = 0; k < count; k += 1) {
    if (k > 0) await page.keyboard.press('ArrowRight');
    await arrive(k);
    await unfold();
    const name = `${String(k + 1).padStart(3, '0')} ${await page.locator('header p').textContent()}`;
    await draw(`${name}, before`);
    if (await canOpen()) {
      await amount.fill(await amount.getAttribute('max'));
      await reader.toRest();
      await draw(`${name}, layers apart`);
      await resetLayers();
    }
    const after = button('After');
    if (!(await after.isVisible())) continue;
    await press(after);
    await draw(`${name}, after`);
  }
}

/** Whether a folder holds the finished pictures of one side. */
export const hasWebPages = (folder) => read(folder) !== null;

function read(folder) {
  try {
    return JSON.parse(readFileSync(join(folder, RESULTS), 'utf8'));
  } catch {
    return null;
  }
}

/** Writes the pictures that changed to `report`; `before` is null where that commit has no such page. Gives a line on them. */
export async function compareWebPages({ before, after, report }) {
  const [then, now] = [before ? read(before) : [], read(after)];
  const rows = [];
  let compared = 0;
  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const { slug, pictures, problems } of now) {
    const was = then.find((diagram) => diagram.slug === slug);
    const isNew = (problem) => !was?.problems.includes(problem);
    rows.push(...problems.filter(isNew).map((problem) => ({ slug, name: problem, pair: [] })));
    if (!was) continue;
    for (const name of new Set([...Object.keys(was.pictures), ...Object.keys(pictures)])) {
      compared += 1;
      const [a, b] = [
        was.pictures[name] && readFileSync(join(before, was.pictures[name])),
        pictures[name] && readFileSync(join(after, pictures[name])),
      ];
      if (a && b && a.equals(b)) continue;
      const diff = a && b ? await pixelDiff(page, a, b) : null;
      if (diff?.sameSize && diff.differing === 0) continue;
      const share = diff?.sameSize ? diff.differing / diff.pixels : 1;
      rows.push({ slug, name, share, pair: [a, b, diff?.diff] });
    }
  }
  await browser.close();
  const changed = rows.filter(({ share }) => share !== undefined);
  const broken = rows.length - changed.length;
  const exported = now.filter(({ bytes }) => bytes > 0).length;
  const line = [
    `web pages: ${exported} of ${now.length} diagrams exported`,
    before ? `${changed.length} of ${compared} pictures changed` : 'none to compare them with',
    `${broken} new problems`,
  ].join(', ');
  mkdirSync(report, { recursive: true });
  writeFileSync(join(report, 'web-pages.html'), reportPage(line, rows));
  return line;
}

const text = (value) => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;');

function reportPage(line, rows) {
  const image = (picture) =>
    picture
      ? `<img alt="" src="data:image/png;base64,${Buffer.isBuffer(picture) ? picture.toString('base64') : picture}">`
      : '<i>None</i>';
  const shown = [...rows].sort((a, b) => (b.share ?? 2) - (a.share ?? 2));
  const sections = shown.map(({ slug, name, share, pair }) => {
    const by = share === undefined ? 'problem' : `${(100 * share).toFixed(2)}%`;
    const pictures = pair.length > 0 ? `<div>${pair.map(image).join('')}</div>` : '';
    return `<section><h2>${text(slug)} · ${text(name)} <small>${by}</small></h2>${pictures}</section>`;
  });
  return `<!doctype html>
<meta charset="utf-8">
<title>Web pages before and after</title>
<style>
  body { font: 14px/1.5 system-ui; margin: 24px; }
  h2 { font-size: 15px; }
  small { color: #777; font-weight: normal; }
  div { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
  img { width: 100%; border: 1px solid #ccc; }
</style>
<h1>${text(line)}</h1>
<p>Before, after, and where they differ. The most changed first.</p>
${sections.join('\n')}
`;
}
