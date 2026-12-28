// The 3D bench in a browser: a production build of the app (served by `vite
// preview`), driven by Playwright in Chromium (headless, hardware WebGL through
// ANGLE Metal, as `scripts/large-osf-perf.mjs` launches it) or WebKit (the
// desktop app's engine). See README.md for the exact command lines.
//
//   node scripts/perf-3d/browser.mjs --url http://localhost:5310/ --osf <model.osf> --engine chromium|webkit
//     [--run 1] [--label <label>] [--dist apps/web/dist] [--repo <checkout>] [--only <phases>] [--control <group>]
//     [--control-draw <k>] [--step <card>] [--viewport 1440x900] [--dpr 2] [--headed] [--no-shim] [--max-load 4]
//     [--import] [--trace-rings]
//
// The label defaults to the commit stamped into the build in --dist (the one
// `vite preview` serves). --repo is the checkout that build was made from,
// which says what its orbit angles mean (lib.mjs, `orbitConvention`): by
// default the checkout --dist is in, so a build kept anywhere else names it.
// The model is opened through the app's own drop path,
// its text as it is on disk (lib.mjs, `readModel`); nothing on disk changes.
// With --import the file is a crease pattern in FOLD (a `.fold`, given to
// --osf) and is dropped on the Fold workspace's empty sequence instead, which
// is Import CP: a pattern with creases folded short of flat lands as a 3D step
// (`tests/fixtures/fold-angle-3d/box_90.fold`, say). Input is synthetic
// pointer and wheel events dispatched on the
// pane, paced by a worker timer at 120 Hz. The driver opens the Fold
// workspace and the 3D step (the strip's last card unless --step), fits the
// pane and resets the view, and measures, each interaction 3 times unless noted:
//
//   open      Fold workspace click -> the 3D step's first frame (once, fresh load;
//             from the drop when the document was saved in Fold and opens there,
//             or with --import is dropped on Fold)
//   orbit     3 s drags at 120 Hz: presented frames, the worker's frame
//             (getPerfStats, and per frame from the WebGL wrapper), draws and
//             clears per frame, the GPU timer, main-thread blocks, rAF cadence
//   zoom      3 s of ctrl+wheel at 120 Hz; pan: 3 s of middle-drag
//   gl        one orbit with every WebGL call counted; then the frame with the
//             draws made no-ops, and with a readback before the snapshot
//   trace     Chromium only: one 3 s orbit under a Chrome trace (trace.json),
//             and each thread's busy time from it (trace.mjs): the GPU
//             process's main thread, which runs every WebGL call again,
//             against the simulator worker that issues them
//   settle    a drag released off the paper: the main thread after release
//   pick      a drag released on the paper, then a hover there: the first pick
//   hover     3 s of hover over the paper with the tool in hand and no picks
//   switch    the card before the 3D step, then the 3D step: its first frame
//   rings     Rotate in hand (`r`), every row from one camera (rings.mjs,
//             `RINGS_CAMERA`): 3 s orbits pressed where no ring is, each
//             beside the same orbit with no tool in hand (the control); on a
//             build with the rings, a 3 s drag of one ring along the same
//             path beside each orbit, 3 s of hover on that ring (the 3D
//             view's frames, which should be none, and the rings' redraws),
//             and the far-half test's cost per pointer move (its 3D frames
//             counted too). Which build it is (the rings and the 3D window,
//             or the 2D window) is read from the page and checked against
//             --repo; a row that fails its checks is dropped with its reasons.
//             With --trace-rings (Chromium only), then one more orbit with no
//             tool, one with Rotate in hand and one ring drag, each under a
//             Chrome trace (rings-trace-<kind>.json), and where the page's
//             main thread spent each (trace.mjs, `traceMainThread`)
//   pixels    the 3D layer's bitmap at the 12 fixed cameras (cameras.mjs): a
//             table build (main's frame) dragged to each from Top view; a
//             facing build (Hold still's stages 1–4) set to each through its
//             set-orbit route (`foldOrbitBenchRoute.ts` there, armed by the
//             `oristudio:perf-3d` switch this driver sets)
//   diagram   From Fold... -> Finished -> Add step (3 times); Pose open; Pose
//             orbit (3 s); a drag that rests with the button down; release;
//             on a build with Turn Model (read from the page, checked against
//             --repo), Turn Model turned on from its toolbar button; the
//             stored picture and Pose's own canvas after a fixed Pose drag
//             that keeps the floor in view, pressed where no ring is, and the
//             floor's layer and the rings' two canvases there; Pose again
//             from that camera, Turn Model off: a roll (Shift-drag, 3 s)
//             beside the same drag's plain orbit, its control, three of each
//             in turn; on a build with Turn Model, it on again: a 3 s drag of
//             one ring beside the same drag pressed where no ring is, three of
//             each in turn from the starting pose, each checked by the Step
//             pane's angles after it; Pages zoom and scroll
//
// --control <group> skips the fill-mask draws of one group in every frame
// (the group after that many stencil-1 clears, `gl-shim.js`), so a pixel run
// shows the diff can see a change; --control-draw <k> skips each frame's
// (k+1)th draw instead, for a model with no fill masks (both also end the Pose
// drag a pixel further); --no-shim serves the simulator worker without the
// WebGL wrapper, to show what the wrapper costs. Results go to
// artifacts/perf/<label>/<engine>/<model>[-control<group>][-controldraw<k>][-noshim]/run-<n>/:
// results.json, pixels/*.png, and a screenshot per phase.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cameraAngles } from './cameras.mjs';
import {
  launchBrowser,
  load,
  machine,
  options,
  orbitConvention,
  perfDir,
  readModel,
  REPO_ROOT,
} from './lib.mjs';
import {
  checkoutHasPoseTurnOf,
  checkoutHasRingsOf,
  farTestSummary,
  frames3dOf,
  POSE_TURN_SOURCE,
  poseRingRowProblems,
  poseTurnBuildOf,
  RING_INK_PROPERTIES,
  RINGS_CAMERA,
  RINGS_SOURCES,
  ringsBuildOf,
  ringsLayout,
  ringsLayoutMoved,
  ringsRowProblems,
} from './rings.mjs';
import { RINGS_TRACE_CATEGORIES, traceBusy, traceMainThread, traceSummary } from './trace.mjs';

const here = dirname(fileURLToPath(import.meta.url));

const PHASES = [
  'open',
  'orbit',
  'zoom',
  'pan',
  'gl',
  'trace',
  'settle',
  'pick',
  'hover',
  'switch',
  'rings',
  'pixels',
  'diagram',
];
const opt = options();
if (!opt.get('url') || !opt.get('osf'))
  throw new Error(
    'usage: node scripts/perf-3d/browser.mjs --url <preview url> --osf <model.osf> --engine chromium|webkit [--run 1] [--label <label>]'
  );
const engine = opt.get('engine', 'chromium');
if (!['chromium', 'webkit'].includes(engine)) throw new Error('--engine is chromium or webkit');
const only = opt.get('only') ? String(opt.get('only')).split(',') : PHASES;
for (const phase of only)
  if (!PHASES.includes(phase))
    throw new Error(`unknown phase ${phase}; one of ${PHASES.join(', ')}`);
const runs = (phase) => only.includes(phase);
const [vw, vh] = String(opt.get('viewport', '1440x900')).split('x').map(Number);
const dpr = Number(opt.get('dpr', 2));
const control = opt.has('control') ? Number(opt.get('control')) : -1;
const controlDraw = opt.has('control-draw') ? Number(opt.get('control-draw')) : -1;
const controlled = control >= 0 || controlDraw >= 0;
const importing = opt.has('import');
const traceRings = opt.has('trace-rings') && engine === 'chromium';
const model = readModel(opt.get('osf'));
const modelName = basename(model.file, extname(model.file));
const dist = resolve(opt.get('dist', join(REPO_ROOT, 'apps/web/dist')));
const repo = checkoutOf(dist);
const convention = orbitConvention(repo);
const stamp = buildStamp(dist);
const label = opt.get('label') ?? stamp ?? 'unlabelled';
const variant = `${control >= 0 ? `-control${control}` : ''}${controlDraw >= 0 ? `-controldraw${controlDraw}` : ''}${opt.has('no-shim') ? '-noshim' : ''}`;
const out = perfDir(label, engine, `${modelName}${variant}`, `run-${opt.get('run', 1)}`);
mkdirSync(join(out, 'pixels'), { recursive: true });

/**
 * The checkout the build in --dist was made from: --repo, or the checkout
 * --dist sits in (`<checkout>/apps/web/dist`). A build kept anywhere else
 * must name it, since the orbit angles that reach the cameras are that
 * checkout's.
 */
function checkoutOf(dir) {
  if (opt.has('repo')) return resolve(opt.get('repo'));
  const checkout = resolve(dir, '..', '..', '..');
  if (join(checkout, 'apps', 'web', 'dist') === dir) return checkout;
  throw new Error(
    `--dist ${dir} is not a checkout's apps/web/dist: pass --repo <the checkout it was built from>`
  );
}

/** The commit `vite.config.ts` stamps into the bundle (`ori-studio@<version>+<sha>`), to say which build was measured. */
function buildStamp(dir) {
  const assets = join(dir, 'assets');
  if (!existsSync(assets)) return null;
  for (const name of readdirSync(assets)) {
    if (!name.startsWith('index-') || !name.endsWith('.js')) continue;
    const match = /ori-studio@[\d.]+\+([0-9a-f]+)/.exec(readFileSync(join(assets, name), 'utf8'));
    if (match) return match[1];
  }
  return null;
}

const log = (...parts) => console.log(new Date().toISOString().slice(11, 19), ...parts);
const results = {
  script: 'browser.mjs',
  engine,
  label,
  buildStamp: stamp,
  repo,
  orbitConvention: convention,
  url: opt.get('url'),
  machine: machine(),
  model: {
    name: modelName,
    bytes: model.bytes,
    ...(importing ? { opened: 'Import CP on Fold' } : {}),
  },
  viewport: { width: vw, height: vh, dpr },
  control,
  controlDraw,
  started: new Date().toISOString(),
  load: { start: load() },
  phases: {},
};
const save = () =>
  writeFileSync(join(out, 'results.json'), JSON.stringify(results, null, 1) + '\n');

const headed = opt.has('headed');
const browser = await launchBrowser(engine, { headed });
results.browserVersion = browser.version();
results.headless = !headed;
// No service worker: one could serve a previous build's files on the same port.
const context = await browser.newContext({
  viewport: { width: vw, height: vh },
  deviceScaleFactor: dpr,
  serviceWorkers: 'block',
});
await context.addInitScript({ path: join(here, 'browser', 'inject.js') });
// The switch that arms a facing build's set-orbit route (Hold still's stages
// 1–4, `foldOrbitBenchRoute.ts` there), before the app reads it; a table build
// has no route and ignores it.
await context.addInitScript(() => {
  try {
    localStorage.setItem('oristudio:perf-3d', '1');
  } catch {
    // No storage: the pixels phase finds no route and says so.
  }
});
// The simulator worker's script, served through a route with the WebGL wrapper
// in front of it: the worker starts from its own URL, as the app starts it (a
// blob wrapper that imports it is refused by WebKit under the page's COEP).
// --no-shim serves it unchanged (getPerfStats still answers), to show what the
// wrapper itself costs. Either way through the route: loaded straight from
// `vite preview`, WebKit 26.4 refused the worker ("Worker load was blocked by
// Cross-Origin-Embedder-Policy", though the response carries COEP and COOP),
// and the 3D view drew nothing.
const glShim = readFileSync(join(here, 'browser', 'gl-shim.js'), 'utf8');
const routed = { count: 0 };
results.shim = !opt.has('no-shim');
await context.route(/\/assets\/simulatorWorker-[^/]*\.js(\?.*)?$/, async (route) => {
  const response = await route.fetch();
  routed.count++;
  const body = await response.text();
  await route.fulfill({ response, body: results.shim ? `${glShim}\n${body}` : body });
});
const page = await context.newPage();
const pageErrors = [];
page.on('pageerror', (error) => pageErrors.push(error.message.slice(0, 300)));
page.on('console', (message) => {
  if (message.type() === 'error') pageErrors.push(`console: ${message.text().slice(0, 300)}`);
});

const FOLD_3D = 'canvas[data-fold-paper-bitmap]';
const FOLD_INPUT = 'canvas[data-testid="fold-folded-canvas"]';
/** The Fold panel, whose own drop target imports a crease pattern (`useFoldDrop`). */
const FOLD_DROP = 'section.file-drop-region';
const POSE = 'canvas[aria-label="Folded model in 3D: drag to turn it"]';
const PREVIEW = 'canvas[data-picture-preview]';
const STEP_CARD = '[role="option"][data-step-id]';
const CARD = (index) => `[data-fold-strip] [role="listitem"][data-index="${index}"] > button`;
/** The Rotate tool's window on a 3D state: the 3D one's fields (beside the rings), or the flat Rotate's amount. */
const ROTATE_3D = '[data-fold-rotate-3d-section]';
const ROTATE_2D = '[data-fold-rotate]';
/** The rings' two canvases (`TurnRings.tsx`, `FoldRotateRings.tsx` before it moved): near halves over the paper, far halves under it; and the pill. */
const RINGS_NEAR = 'canvas[data-fold-rings="near"]';
const RINGS_FAR = 'canvas[data-fold-rings="far"]';
const RING_PILL = '[data-fold-ring-pill]';
/**
 * Turn Model in Pose (`implementation-plans/pose-floor-rotation.md`, section
 * 6): its toolbar button, absent on a build without it; its rings, the same
 * two canvases on the 3D view's stage (`[data-under]`, the far halves under
 * the paper, the near halves over it); and the Step pane's three angles
 * (`TurnFields`, the same fields as Fold's 3D Rotate window, which is down by
 * then).
 */
const TURN_MODEL = 'button[aria-label="Turn Model"]';
const POSE_RINGS_NEAR = `[data-under] ${RINGS_NEAR}`;
const POSE_RINGS_FAR = `[data-under] ${RINGS_FAR}`;
const POSE_ANGLES = '[data-fold-rotate-3d]';
const measure = (name, run, opts) =>
  page.evaluate(
    ([n, r, o]) => window.__perf3d.measure(n, () => window.__perf3d[r.fn](r.args), o),
    [name, run, opts]
  );
/**
 * Pose's floor as its layer shows it (`PaperFloor` on the 3D view's stage,
 * `implementation-plans/pose-floor-rotation.md`): `shown` while it is drawn,
 * with its opacity. Null on a build with no floor in Pose.
 */
const poseFloor = () =>
  page.$eval(POSE, (canvas) => {
    const plane = canvas.closest('[data-under]')?.querySelector('[data-fold-floor-plane]');
    if (!plane) return null;
    const shown = plane.style.display === 'block';
    return { shown, opacity: shown ? Number(plane.style.opacity) : 0 };
  });
/** Whether Turn Model is on, as its button says; null on a build without it. */
const poseTurnModelOn = () =>
  page.evaluate((sel) => {
    const button = document.querySelector(sel);
    return button ? button.getAttribute('aria-pressed') === 'true' : null;
  }, TURN_MODEL);
/** Turn Model turned on or off through its toolbar button, as a user turns it, and the view quiet. */
const setPoseTurnModel = async (on) => {
  if ((await poseTurnModelOn()) === on) return;
  await page.locator(TURN_MODEL).click();
  await settle(900, 1500);
  if ((await poseTurnModelOn()) !== on)
    throw new Error(`Turn Model would not turn ${on ? 'on' : 'off'} from its button`);
};
/**
 * The model's turn as the Step pane's angles show it, degrees by ring (each
 * field's ring is its swatch's); null while they are not shown (Turn Model
 * off, or no Step pane), and a ring null while its field is empty (the view
 * not up yet).
 */
const poseAngles = () =>
  page.evaluate((sel) => {
    const shown = [...document.querySelectorAll(sel)].find((el) => el.getClientRects().length);
    if (!shown) return null;
    const angles = {};
    for (const swatch of shown.querySelectorAll('[data-ring]')) {
      let row = swatch.parentElement;
      while (row && row !== shown && !row.querySelector('input')) row = row.parentElement;
      const field = row && row !== shown ? row.querySelector('input') : null;
      if (field)
        angles[swatch.getAttribute('data-ring')] = field.value === '' ? null : Number(field.value);
    }
    return Object.keys(angles).length ? angles : null;
  }, POSE_ANGLES);
/**
 * Reset Pose from Pose's toolbar, as a user resets it, unless the step is in
 * its starting pose already; then until it is, and the view quiet. Its button
 * is held there, and also while a capture of the step runs (which its
 * tooltip, not the page, tells apart), as every verb that changes the picture
 * is. View From the Other Side is held only then on a 3D step, so it says
 * which.
 */
const resetPose = async () => {
  const reset = page.locator('button[aria-label="Reset Pose"]');
  const capturing = page.locator('button[aria-label="View From the Other Side"]');
  const held = async (button) => (await button.getAttribute('aria-disabled')) === 'true';
  let pressed = false;
  for (let i = 0; i < 240; i++) {
    if (!(await held(capturing))) {
      if (await held(reset)) break;
      if (!pressed) {
        await reset.click();
        pressed = true;
      }
    }
    await sleep(250);
  }
  if (!(await held(reset)) || (await held(capturing)))
    throw new Error(
      `Reset Pose did not bring the step to its starting pose (pressed: ${pressed}; Reset ${(await held(reset)) ? 'held' : 'offered'}, a capture ${(await held(capturing)) ? 'running' : 'not running'})`
    );
  await settle(900, 1500);
};
const sleep = (ms) => page.waitForTimeout(ms);
/**
 * With --max-load, a phase starts only once the 1-minute load is at or under
 * it (waiting up to 20 minutes, idle), so every phase of a run starts at a
 * comparable load; the wait is recorded.
 */
const maxLoad = opt.has('max-load') ? Number(opt.get('max-load')) : null;
const loadWait = async () => {
  const started = Date.now();
  while (maxLoad !== null && load()[0] > maxLoad && Date.now() - started < 20 * 60_000)
    await sleep(5000);
  return Math.round((Date.now() - started) / 1000);
};
/** A phase writes into `entry` as it goes, so a failure keeps what it measured before it. */
const phase = async (name, body) => {
  if (!runs(name)) return;
  const waitedS = await loadWait();
  const entry = { load: load(), ...(maxLoad !== null ? { waitedForLoadS: waitedS } : {}) };
  log(`${name}: load ${entry.load.join(' ')}${waitedS ? ` (waited ${waitedS} s for it)` : ''}`);
  try {
    Object.assign(entry, await body(entry));
  } catch (error) {
    entry.error = String(error?.stack ?? error).slice(0, 2000);
    log(`${name} failed: ${entry.error}`);
  }
  entry.loadEnd = load();
  results.phases[name] = entry;
  save();
  await page.screenshot({ path: join(out, `${name}.png`) }).catch(() => undefined);
};
/** The main thread and every watched canvas quiet for `quietMs`, at least `minMs` after now. */
const settle = (quietMs = 700, minMs = 1200) =>
  page.evaluate(
    async ([q, m]) => {
      const P = window.__perf3d;
      const t0 = performance.now();
      for (;;) {
        await P.sleep(100);
        const t = performance.now();
        const quiet = t - P.lastPresent() >= q && P.blocks(t - q, t).length === 0;
        if (t - t0 >= m && quiet) return Math.round(t - t0);
        if (t - t0 > 60_000) return -1;
      }
    },
    [quietMs, minMs]
  );
const repeat = async (n, name, makeRun, opts) => {
  const rows = [];
  for (let k = 1; k <= n; k++) {
    rows.push(await measure(`${name} ${k}`, makeRun(k), opts));
    await settle();
  }
  return rows;
};
/** The paper's box on the 3D layer, in client px (alpha over 20). */
const paperBox = () =>
  page.evaluate((sel) => {
    const c = document.querySelector(sel);
    const { width: W, height: H } = c;
    const data = c.getContext('2d').getImageData(0, 0, W, H).data;
    let minX = W;
    let minY = H;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < H; y += 2)
      for (let x = 0; x < W; x += 2)
        if (data[(y * W + x) * 4 + 3] > 20) {
          minX = Math.min(minX, x);
          maxX = Math.max(maxX, x);
          minY = Math.min(minY, y);
          maxY = Math.max(maxY, y);
        }
    const r = c.getBoundingClientRect();
    if (maxX < 0) return null;
    const sx = r.width / W;
    const sy = r.height / H;
    const box = [r.left + minX * sx, r.top + minY * sy, r.left + maxX * sx, r.top + maxY * sy].map(
      Math.round
    );
    return {
      box,
      centre: [Math.round((box[0] + box[2]) / 2), Math.round((box[1] + box[3]) / 2)],
      pane: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)],
    };
  }, FOLD_3D);
const pressKey = async (key) => {
  await page.evaluate(
    () => document.activeElement instanceof HTMLElement && document.activeElement.blur()
  );
  await page.keyboard.press(key);
};

// ---- Open the model through the drop path, then the Fold workspace -----------------
log(
  `${engine} ${results.browserVersion}${headed ? ' headed' : ' headless'}, ${label}, ${modelName}, viewport ${vw}x${vh}@${dpr}, out ${out}`
);
await page.goto(new URL('edit', opt.get('url')).href, { waitUntil: 'load' });
await page.waitForSelector('.file-drop-region', { timeout: 60_000 });
await page.evaluate(
  (selectors) => window.__perf3d.watch.push(...selectors),
  [FOLD_3D, POSE, PREVIEW]
);
await sleep(1500);
// With --import, Fold's empty sequence first: the drop on it is Import CP.
if (importing) {
  await page.click('button[aria-label^="Fold workspace"]');
  await page.waitForSelector(CARD(0), { timeout: 120_000 });
  await sleep(1000);
}
// The open is timed retroactively by the `open` phase: hold the drop itself for the load.
results.load.waitedBeforeOpenS = await loadWait();
results.load.atOpen = load();
const titleBefore = await page.title();
const openStarted = Date.now();
const dropped = await page.evaluate(
  ({ text, name, target }) => {
    const region = document.querySelector(target);
    const transfer = new DataTransfer();
    transfer.items.add(new File([text], name, { type: 'application/json' }));
    const t = performance.now();
    for (const type of ['dragenter', 'dragover', 'drop'])
      region.dispatchEvent(
        new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer })
      );
    return t;
  },
  importing
    ? { text: model.text, name: basename(model.file), target: FOLD_DROP }
    : { text: model.text, name: `${modelName}.osf`, target: '.file-drop-region' }
);
// A document opened names the page; an import adds its step after the sheet.
if (importing) await page.waitForSelector(CARD(1), { timeout: 120_000 });
else
  await page.waitForFunction((before) => document.title !== before, titleBefore, {
    timeout: 120_000,
  });
results.openDocumentMs = Date.now() - openStarted;
log(`document open in ${results.openDocumentMs} ms`);
await sleep(1000);

// A document saved in Fold opens in Fold, and an import is made there: then
// its first 3D frame is timed from the drop.
results.workspaceAfterOpen = new URL(page.url()).pathname;
const foldEntered = results.workspaceAfterOpen.startsWith('/fold')
  ? null
  : await page.evaluate(() => {
      const t = performance.now();
      document.querySelector('button[aria-label^="Fold workspace"]').click();
      return t;
    });
await page.waitForSelector(CARD(0), { timeout: 120_000 });
const cards = await page.$$eval(
  '[data-fold-strip] [role="listitem"][data-index] > button',
  (buttons) =>
    buttons.map((b) => ({
      index: Number(b.parentElement.dataset.index),
      state: b.dataset.state ?? null,
      current: b.getAttribute('aria-current') === 'step',
      text: b.textContent.trim().slice(0, 40),
    }))
);
const step3d = opt.has('step') ? Number(opt.get('step')) : cards.at(-1).index;
if (!cards.find((c) => c.index === step3d)?.current) await page.click(CARD(step3d));
await page.waitForSelector('[data-fold-3d-drawer]', { timeout: 180_000 });
results.drawer = await page.$eval('[data-fold-3d-drawer]', (el) =>
  el.getAttribute('data-fold-3d-drawer')
);
results.cards = cards;
await phase('open', async () => {
  const first = await page.evaluate(
    async ([t0, sel]) => {
      const P = window.__perf3d;
      for (let i = 0; i < 1200 && !P.presentsOn(sel, t0).length; i++) await P.sleep(50);
      const present = P.presentsOn(sel, t0)[0];
      await P.sleep(3000);
      return {
        firstFrameMs: present ? Math.round(present.t - t0) : null,
        blocks: P.blocks(t0, performance.now(), 50).map(([s, d]) => [
          Math.round(s - t0),
          Math.round(d),
        ]),
        longtasks: P.hasLongtask
          ? P.longtasks.filter((e) => e.s > t0).map((e) => [Math.round(e.s - t0), Math.round(e.d)])
          : null,
      };
    },
    [foldEntered ?? dropped, FOLD_3D]
  );
  const from = importing
    ? 'drop on Fold (Import CP)'
    : foldEntered === null
      ? 'drop (the document opens in Fold)'
      : 'Fold workspace click';
  return { from, ...first };
});
results.gl = await page.evaluate(() => window.__perf3d.winfo);
results.routedWorkers = routed.count;
if (!routed.count)
  log(
    'no simulator worker script matched the route: no per-frame counts, and no 3D view in WebKit (did the worker file name change?)'
  );
results.drawer = await page.$eval('[data-fold-3d-drawer]', (el) =>
  el.getAttribute('data-fold-3d-drawer')
);
if (results.drawer !== 'gpu')
  log(`the 3D state is drawn by "${results.drawer}", not the worker's GPU`);
await settle(1000, 2000);
/** The model fitted to the pane, in the state's default view. */
const fitView = async () => {
  await page.getByRole('button', { name: 'Fit', exact: true }).click();
  await pressKey('Shift+Home');
  await settle(1000, 2000);
};
await fitView();
let paper = await paperBox();
results.paper = paper;
log(`paper ${JSON.stringify(paper)}`);
const fold = { selector: FOLD_INPUT };

await phase('orbit', async () => ({
  rows: await repeat(3, 'fold orbit', () => ({ fn: 'drag', args: { ...fold, ms: 3000 } }), {
    canvas: FOLD_3D,
    tailMs: 1500,
  }),
}));
await phase('zoom', async () => ({
  rows: await repeat(
    3,
    'fold zoom',
    () => ({ fn: 'wheel', args: { ...fold, ms: 3000, delta: 4 } }),
    { canvas: FOLD_3D, tailMs: 1000 }
  ),
}));
await phase('pan', async () => ({
  rows: await repeat(
    3,
    'fold pan',
    () => ({ fn: 'drag', args: { ...fold, ms: 3000, button: 1, buttons: 4, ampX: 60, ampY: 30 } }),
    { canvas: FOLD_3D, tailMs: 1000 }
  ),
}));
await phase('gl', async (entry) => {
  entry.rows = [];
  for (const [name, value] of [
    ['every WebGL call counted', { all: true, byName: true }],
    ['GPU timer', { timer: true }],
    ['draws made no-ops', { skip: true }],
    ['readback before the snapshot', { sync: true }],
  ]) {
    await page.evaluate(
      (v) =>
        window.__perf3d.setShim({
          all: false,
          byName: false,
          timer: false,
          skip: false,
          sync: false,
          ...v,
        }),
      value
    );
    await sleep(200);
    entry.rows.push({
      ...(await measure(
        `orbit, ${name}`,
        { fn: 'drag', args: { ...fold, ms: 1500 } },
        { canvas: FOLD_3D, tailMs: 800 }
      )),
      shim: value,
    });
    // The calls of one whole frame with every method counted, by method.
    if (value.all)
      entry.callsByName = await page.evaluate(
        () => window.__perf3d.wframes.filter((f) => f.mode.all && f.byName).at(-1)?.byName ?? null
      );
    await settle();
  }
  await page.evaluate(() =>
    window.__perf3d.setShim({ all: false, byName: false, timer: false, skip: false, sync: false })
  );
  return {};
});
// One orbit under a Chrome trace of every process: whether a frame waits on
// the worker issuing its WebGL calls or on the GPU process running them.
await phase('trace', async () => {
  if (engine !== 'chromium') return { skipped: 'a Chrome trace is Chromium only' };
  const path = join(out, 'trace.json');
  await browser.startTracing(page, {
    path,
    categories: ['toplevel', 'gpu', 'disabled-by-default-devtools.timeline', '__metadata'],
  });
  const row = await measure(
    'orbit, traced',
    { fn: 'drag', args: { ...fold, ms: 3000 } },
    { canvas: FOLD_3D, tailMs: 300 }
  );
  await browser.stopTracing();
  const busy = traceBusy(JSON.parse(readFileSync(path, 'utf8')));
  await settle();
  return { row, busy: traceSummary(busy), busiest: busy.rows.slice(0, 12) };
});
// Zoom and pan leave the view moved, and not the same way every run: each pan
// ends about (-52, +25) px from where it began, and the wheel turns in and out
// by time, not by count, so the zoom it ends at varies. One run ended at 114%
// with the paper clear of the point the pick and hover phases aim at, and
// neither picked anything. So the settle, pick and hover start from the fitted
// default view, with the paper found again.
if (runs('settle') || runs('pick') || runs('hover')) {
  await fitView();
  paper = await paperBox();
  results.paperBeforePicks = paper;
  log(`paper before the picks ${JSON.stringify(paper)}`);
}
// A drag released away from the paper: the settle alone. One released on it,
// then a hover there: the first pick after the settle, which builds the
// plane's pick index.
const off = paper ? [paper.pane[0] + 12, paper.pane[1] + 12] : null;
await phase('settle', async () => ({
  rows: await repeat(
    3,
    'release off the paper',
    () => ({ fn: 'drag', args: { ...fold, ms: 1200, at: off, ampX: 6, ampY: 6 } }),
    { canvas: FOLD_3D, tailMs: 2500 }
  ),
}));
await phase('pick', async (entry) => {
  entry.rows = [];
  for (let k = 1; k <= 3; k++) {
    // The release itself is over the paper, and a hover there follows 300 ms
    // later (as late as the thread lets it): whichever picks first builds the index.
    const row = await page.evaluate(
      async (opts) => {
        const P = window.__perf3d;
        const drag = await P.drag(opts);
        await P.sleep(300);
        const tHover = P.hoverAt(opts.selector, drag.end, 2);
        await P.sleep(6000);
        const blocks = P.blocks(drag.tUp, performance.now(), 50).map(([s, d]) => [
          Math.round(s - drag.tUp),
          Math.round(d),
        ]);
        return {
          hoverAfterUpMs: Math.round(tHover - drag.tUp),
          blocksOver50: blocks,
          longestMs: Math.max(0, ...blocks.map((b) => b[1])),
        };
      },
      { ...fold, ms: 1200, at: paper?.centre ?? null, ampX: 30, ampY: 12 }
    );
    entry.rows.push(row);
    await settle();
  }
  return {};
});
await phase('hover', async (entry) => {
  // Untimed first: the first hover on each plane after a settle builds its pick index (the `pick` phase).
  const hover = { ...fold, hover: true, at: paper?.centre ?? null, ampX: 25, ampY: 12 };
  await page.evaluate((args) => window.__perf3d.drag(args), { ...hover, ms: 1500 });
  await settle();
  entry.rows = await repeat(
    3,
    'hover over the paper',
    () => ({ fn: 'drag', args: { ...hover, ms: 3000 } }),
    { canvas: FOLD_3D, tailMs: 300 }
  );
  return {};
});
await phase('switch', async () => {
  const before = cards.filter((c) => c.index < step3d).at(-1)?.index;
  if (before === undefined) return { skipped: 'no card before the 3D step' };
  const rows = [];
  for (let k = 0; k < 3; k++) {
    for (const [to, watch] of [
      [before, 4000],
      [step3d, 5000],
    ]) {
      const row = await page.evaluate(
        async ([sel, card, ms]) => {
          const P = window.__perf3d;
          const t0 = performance.now();
          document.querySelector(card).click();
          await P.sleep(ms);
          const present = P.presentsOn(sel, t0)[0];
          return {
            firstPresentMs: present ? Math.round(present.t - t0) : null,
            blocksOver50: P.blocks(t0, performance.now(), 50).map(([s, d]) => [
              Math.round(s - t0),
              Math.round(d),
            ]),
          };
        },
        [FOLD_3D, CARD(to), watch]
      );
      rows.push({ to: to === step3d ? '3D step' : `card ${to}`, ...row });
    }
  }
  await settle(1000, 2000);
  return { rows };
});

// ---- Rotate in hand on the 3D step: the rings, or the 2D window on a build without them ----
/** What the page shows of Rotate: its windows and the rings' canvases. */
const rotateShown = () =>
  page.evaluate(
    ([w3, w2, near, far]) => ({
      window3d: document.querySelector(w3) !== null,
      window2d: document.querySelector(w2) !== null,
      near: document.querySelector(near) !== null,
      far: document.querySelector(far) !== null,
    }),
    [ROTATE_3D, ROTATE_2D, RINGS_NEAR, RINGS_FAR]
  );
const rotateInHand = async () => {
  const shown = await rotateShown();
  return shown.window3d || shown.window2d;
};
/** Whether a turn is pending: the 3D window's Apply (its footer's last button) is enabled only then. */
const turnPending = () =>
  page.evaluate(() => {
    const buttons = document.querySelectorAll('[data-fold-window-dock] [data-footer] button');
    const apply = buttons[buttons.length - 1];
    return apply ? !apply.disabled : null;
  });
/** The ring the pill names: lit under the pointer or in hand; null when none is. */
const pillRing = () =>
  page.evaluate((sel) => document.querySelector(sel)?.getAttribute('data-ring') ?? null, RING_PILL);
/** Rotate taken in hand as a user takes it (`r`), its window up and the pane quiet. */
const takeRotate = async () => {
  await pressKey('r');
  await page.waitForSelector(`${ROTATE_3D}, ${ROTATE_2D}`, { timeout: 30_000 });
  await settle(1000, 2000);
};
/** Rotate put down: Esc puts back a pending turn first, then the tool. Whether it went down. */
const putRotateDown = async () => {
  for (let i = 0; i < 3 && (await rotateInHand()); i++) {
    await pressKey('Escape');
    await settle(800, 1200);
  }
  return !(await rotateInHand());
};
/**
 * The pointer leaves the pane, which lights no ring (the rings' over canvas
 * listens for it: `TurnRingsOver`, `FoldRotateRingsOver` before it moved).
 * Fold's pane unless `near` names Pose's rings.
 */
const leavePane = async (near = RINGS_NEAR) => {
  await page.evaluate((sel) => {
    const pane = document.querySelector(sel)?.parentElement;
    pane?.dispatchEvent(
      new PointerEvent('pointerleave', {
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        composed: true,
        view: window,
      })
    );
  }, near);
  await sleep(100);
};
/**
 * The rings as their canvases show them (rings.mjs, `ringsLayout`, says what
 * each part is): every `step`-th pixel painted on each half's canvas, each
 * ring's ink as the page draws it, and a grid of where the paper's bitmap
 * covers. Null while the rings are not drawn. Fold's pane's rings unless the
 * selectors say otherwise; with `paper` null no paper is read, and the grid
 * is empty (Pose's rows press where no ring is and on a ring's near half,
 * neither of which the paper decides).
 */
const ringsSnapshot = ({
  near: nearAt = RINGS_NEAR,
  far: farAt = RINGS_FAR,
  paper: paperAt = FOLD_3D,
} = {}) =>
  page.evaluate(
    ([nearSel, farSel, paperSel, inkProperties]) => {
      const near = document.querySelector(nearSel);
      const far = document.querySelector(farSel);
      const paper = paperSel === null ? null : document.querySelector(paperSel);
      if (!near || !far || (paperSel !== null && !paper)) return null;
      const { width, height } = near;
      const box = near.getBoundingClientRect();
      if (!width || !box.width || far.width !== width || far.height !== height) return null;
      const css = width / box.width;
      const step = Math.max(1, Math.round(css));
      // Read from a copy: a readback of the page's own canvas could change how it is drawn after.
      // (A canvas, not an ImageBitmap, is drawn: inject.js counts no present for it.)
      const pixels = (canvas) => {
        const copy = document.createElement('canvas');
        copy.width = canvas.width;
        copy.height = canvas.height;
        const context = copy.getContext('2d', { willReadFrequently: true });
        context.drawImage(canvas, 0, 0);
        return context.getImageData(0, 0, copy.width, copy.height).data;
      };
      const painted = (data) => {
        const out = [];
        for (let y = 0; y < height; y += step)
          for (let x = 0; x < width; x += step) {
            const i = (y * width + x) * 4;
            if (data[i + 3] > 0) out.push(x, y, data[i], data[i + 1], data[i + 2], data[i + 3]);
          }
        return out;
      };
      // Each ring's ink, drawn as the rings draw it (`inksOf`) and read back: whatever colour syntax the theme uses.
      const swatch = document.createElement('canvas');
      swatch.width = 1;
      swatch.height = 1;
      const context = swatch.getContext('2d', { willReadFrequently: true });
      const style = getComputedStyle(near);
      const inks = {};
      for (const [ring, property] of Object.entries(inkProperties)) {
        context.clearRect(0, 0, 1, 1);
        context.fillStyle = style.getPropertyValue(property).trim();
        context.fillRect(0, 0, 1, 1);
        const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
        inks[ring] = [r, g, b];
      }
      const result = {
        size: [width, height],
        box: [box.left, box.top, box.width, box.height],
        step,
        inks,
        near: painted(pixels(near)),
        far: painted(pixels(far)),
        paper: { cell: 1, cols: 0, rows: 0, flags: [] },
      };
      if (!paper) return result;
      // Where the paper is: its bitmap's alpha about each cell's middle, read through client px.
      const paperBox = paper.getBoundingClientRect();
      const paperData = pixels(paper);
      const alphaAt = (x, y) => {
        const px = Math.floor(
          ((box.left + x / css - paperBox.left) * paper.width) / paperBox.width
        );
        const py = Math.floor(
          ((box.top + y / css - paperBox.top) * paper.height) / paperBox.height
        );
        if (px < 0 || py < 0 || px >= paper.width || py >= paper.height) return 0;
        return paperData[(py * paper.width + px) * 4 + 3];
      };
      const cell = Math.max(1, Math.round(4 * css));
      const reach = 3 * css;
      const cols = Math.ceil(width / cell);
      const rows = Math.ceil(height / cell);
      const flags = new Array(cols * rows);
      for (let row = 0; row < rows; row++)
        for (let col = 0; col < cols; col++) {
          const x = (col + 0.5) * cell;
          const y = (row + 0.5) * cell;
          const alphas = [
            alphaAt(x, y),
            alphaAt(x - reach, y),
            alphaAt(x + reach, y),
            alphaAt(x, y - reach),
            alphaAt(x, y + reach),
          ];
          flags[row * cols + col] = alphas.every((a) => a > 200)
            ? 2
            : alphas.every((a) => a <= 20)
              ? 0
              : 1;
        }
      return { ...result, paper: { cell, cols, rows, flags } };
    },
    [nearAt, farAt, paperAt, RING_INK_PROPERTIES]
  );
await phase('rings', async (entry) => {
  // From the fitted default view, Rotate taken in hand as a user takes it.
  await fitView();
  await takeRotate();
  try {
    // Which build this is, as the page shows it, and its checkout must agree (rings.mjs, `ringsBuildOf`).
    const dom = await rotateShown();
    const checkoutHasRings = checkoutHasRingsOf((source) => existsSync(join(repo, source)));
    const build = ringsBuildOf(dom, checkoutHasRings);
    entry.build = {
      ...build,
      dom,
      checkoutHasRings,
      by: `the page with Rotate in hand on the 3D step (${ROTATE_3D} and ${RINGS_NEAR}, or ${ROTATE_2D}), checked against ${RINGS_SOURCES.join(' or ')} in ${repo}`,
    };
    log(`rings: ${build.rings ? 'the rings and the 3D window' : 'the 2D Rotate window, no rings'}`);
    // Every row starts from one camera, set through the set-orbit route; a build without it (the
    // table convention) starts each from the state's default view instead, which compares only with itself.
    const route = await page.evaluate(() => typeof window.__oriFoldOrbit === 'function');
    if (route !== (convention === 'facing'))
      throw new Error(
        `${repo} is in the ${convention} convention, but the build ${route ? 'has' : 'has no'} the set-orbit route: is --repo the checkout --dist was built from?`
      );
    entry.camera = route
      ? { angles: RINGS_CAMERA, by: 'set-orbit route' }
      : 'default view (Shift+Home)';
    const toCamera = async () => {
      if (route) {
        if (!(await page.evaluate((a) => window.__oriFoldOrbit(a), RINGS_CAMERA)))
          throw new Error(`the route refused ${JSON.stringify(RINGS_CAMERA)}`);
      } else await pressKey('Shift+Home');
      await settle(900, 1500);
    };
    await toCamera();

    // Where the rings are, from their own canvases (a frame painted with them up draws them).
    const findLayout = async () => {
      await leavePane();
      let snapshot = null;
      for (let i = 0; i < 20 && !(snapshot?.near.length > 0); i++) {
        if (i) await sleep(500);
        snapshot = await ringsSnapshot();
      }
      if (!(snapshot?.near.length > 0))
        throw new Error('the rings are up but nothing is drawn on them');
      return { layout: ringsLayout(snapshot), inks: snapshot.inks };
    };
    let layout = null;
    if (build.rings) {
      const found = await findLayout();
      layout = found.layout;
      entry.layout = { ...layout, inks: found.inks };
      if (!layout.pressAt) throw new Error('no point clear of every ring to orbit from');
      if (!layout.ring) throw new Error('no ring clear enough of the others to take in hand');
      log(`rings: orbit from ${layout.pressAt}, the ${layout.ring.name} ring at ${layout.ring.at}`);
    }
    const pressAt =
      layout?.pressAt ??
      (await page.$eval(FOLD_INPUT, (el) => {
        const r = el.getBoundingClientRect();
        return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)];
      }));
    entry.pressAt = pressAt;
    // The rings' redraws, and any other 2D canvas cleared (`other`: a hover on a ring should clear
    // none). Watched on a build without the rings too, where they count none, and over the no-tool
    // rows as well, so every row of both sides runs through the same wrapper.
    const overlays = { near: RINGS_NEAR, far: RINGS_FAR, other: 'canvas' };
    await page.evaluate((o) => window.__perf3d.watchOverlays(o), overlays);
    const opts = (tailMs) => ({ canvas: FOLD_3D, tailMs, overlays: Object.keys(overlays) });
    // The same drag for all: 3 s at 120 Hz on the orbit phase's path, pressed where no ring is
    // (it orbits) or on the ring (it turns the model).
    const drag = (at) => ({ fn: 'drag', args: { ...fold, ms: 3000, at } });

    // A row that did not do what its label says (rings.mjs, `ringsRowProblems`) is kept aside
    // with its reasons, out of the medians; compare.mjs counts them.
    entry.dropped = [];
    const keep = (list, kind, row, problems) => {
      if (!problems.length) {
        list.push(row);
        return;
      }
      entry.dropped.push({ kind, name: row.name, problems, row });
      log(`rings: ${row.name} dropped: ${problems.join('; ')}`);
    };
    // Every row with Rotate in hand starts with no ring lit and no turn pending, or is refused:
    // the end of a ring drag leaves its ring lit (`useTurnRings`), which neither Esc nor the
    // route's camera clears, and the pointer leaving the pane does.
    const startsClean = async (what) => {
      if (!build.rings) return;
      await leavePane();
      const pill = await pillRing();
      const pending = await turnPending();
      if (pill !== null || pending)
        throw new Error(
          `${what} would start with ${pill !== null ? `the ${pill} ring lit` : 'a turn pending'}: refused`
        );
    };
    /** Esc puts back the turn a row left pending, and leaves Rotate in hand with its rings. */
    const putTurnBack = async () => {
      await pressKey('Escape');
      await settle(800, 1200);
      if (await turnPending()) throw new Error('a turn is still pending after Esc');
      if (!(await rotateShown()).near) throw new Error('Esc put the rings down with the turn');
    };

    // Each round: the control (no tool in hand), then Rotate in hand from the same camera, press
    // and drag; on a build with the rings, a drag of the ring after. The control and the orbit in
    // hand are interleaved, so drift over the phase falls on both; their difference on a build
    // with the rings is what the rings cost an orbit. On a build without them, Rotate in hand
    // shows the model turned an eighth (its preview), another picture.
    entry.noTool = [];
    entry.orbit = [];
    entry.ringDrag = [];
    for (let k = 1; k <= 3; k++) {
      if (!(await putRotateDown())) throw new Error('Rotate would not go down for the control');
      await toCamera();
      const control = await measure(`orbit with no tool ${k}`, drag(pressAt), opts(1500));
      if (await rotateInHand()) throw new Error('the control orbit took a tool in hand');
      entry.noTool.push(control);
      await settle();

      await takeRotate();
      const shown = await rotateShown();
      if (JSON.stringify(shown) !== JSON.stringify(dom))
        throw new Error(
          `Rotate came back otherwise: ${JSON.stringify(dom)}, then ${JSON.stringify(shown)}`
        );
      await toCamera();
      if (layout) {
        const moved = ringsLayoutMoved(layout, (await findLayout()).layout);
        if (moved) throw new Error(moved);
        await settle();
      }
      await startsClean(`orbit with Rotate in hand ${k}`);
      const orbitRow = await measure(`orbit with Rotate in hand ${k}`, drag(pressAt), opts(1500));
      if (build.rings) {
        orbitRow.pill = await pillRing();
        orbitRow.turnPending = await turnPending();
      }
      await settle();
      if (build.rings) {
        keep(entry.orbit, 'orbit', orbitRow, ringsRowProblems('orbit', orbitRow));
        if (orbitRow.turnPending) await putTurnBack();
      } else entry.orbit.push(orbitRow);
      if (!layout) continue;

      await toCamera();
      await startsClean(`ring drag ${k}`);
      const row = await measure(`ring drag ${k}`, drag(layout.ring.at), opts(1500));
      row.ring = layout.ring.name;
      row.pill = await pillRing();
      row.turnPending = await turnPending();
      await settle();
      // Esc puts the turn back and leaves Rotate in hand; with no turn pending it would put Rotate down.
      if (row.turnPending) await putTurnBack();
      keep(entry.ringDrag, 'ringDrag', row, ringsRowProblems('ringDrag', row, layout.ring.name));
      if (!(await rotateShown()).near) throw new Error('the rings went down after a ring drag');
    }

    if (layout) {
      // Hover on the ring: a small circle about its point, every move lighting it at a new place.
      entry.hover = [];
      for (let k = 1; k <= 3; k++) {
        await toCamera();
        await startsClean(`hover on the ${layout.ring.name} ring ${k}`);
        const row = await measure(
          `hover on the ${layout.ring.name} ring ${k}`,
          {
            fn: 'drag',
            args: {
              ...fold,
              hover: true,
              at: layout.ring.at,
              ms: 3000,
              ampX: 3,
              ampY: 3,
              periodX: 97,
              periodY: 131,
            },
          },
          opts(500)
        );
        row.pill = await pillRing();
        // Should be none: a hover redraws the rings' canvases, and asks nothing of the 3D view.
        row.frames3d = frames3dOf(row);
        keep(entry.hover, 'hover', row, ringsRowProblems('hover', row, layout.ring.name));
        await settle();
      }

      // The far-half test: hover batches at points that take each path of the hit test (rings.mjs),
      // measured as a row is, so the 3D view's frames across them are counted too: the coverage
      // test and a far half lit should cost none, as a hover on a near half costs none.
      await toCamera();
      await startsClean('the far-half test');
      const run = await measure(
        'far-half test',
        {
          fn: 'hoverBatches',
          args: { selector: FOLD_INPUT, classes: layout.classes, rounds: 5, moves: 50 },
        },
        opts(500)
      );
      const batches = run.driver;
      const round3 = (x) => Math.round(x * 1000) / 1000;
      const firstFar = batches.first.find((f) => f.cls.startsWith('far'));
      entry.farTest = {
        ...farTestSummary(batches.rows),
        rounds: 5,
        moves: 50,
        points: Object.fromEntries(Object.entries(layout.classes).map(([k, v]) => [k, v.length])),
        timerResolutionMs: round3(batches.timerResolutionMs),
        // The first move on a far half asks the paper for the first time: its triangles are built then.
        firstFarMoveMs: firstFar ? round3(firstFar.ms) : null,
        firstMovesMs: batches.first.map((f) => [f.cls, round3(f.ms)]),
        activeMs: run.activeMs,
        frames3d: frames3dOf(run),
        overlays: run.overlays,
      };
      await leavePane();
    }

    // With --trace-rings (Chromium only): one more orbit with no tool, one with Rotate in hand and,
    // on a build with the rings, one ring drag, each from the same camera and press as the rows
    // above, under a Chrome trace of every process (`rings-trace-<kind>.json` beside the results).
    // Kept apart from the measured rows: a trace slows what it records.
    if (traceRings) {
      entry.traced = {};
      const traced = async (kind, name, at) => {
        const path = join(out, `rings-trace-${kind}.json`);
        await browser.startTracing(page, { path, categories: RINGS_TRACE_CATEGORIES });
        const row = await measure(name, drag(at), opts(300));
        await browser.stopTracing();
        const trace = JSON.parse(readFileSync(path, 'utf8'));
        entry.traced[kind] = {
          file: path,
          row,
          busy: traceSummary(traceBusy(trace)),
          main: traceMainThread(trace),
        };
        await settle();
        return row;
      };
      if (!(await putRotateDown()))
        throw new Error('Rotate would not go down for the traced control');
      await toCamera();
      await traced('control', 'traced orbit with no tool', pressAt);
      await takeRotate();
      await toCamera();
      await startsClean('the traced orbit with Rotate in hand');
      const inHand = await traced('inHand', 'traced orbit with Rotate in hand', pressAt);
      if (build.rings && (await turnPending())) {
        inHand.turnPending = true;
        await putTurnBack();
      }
      if (layout) {
        await toCamera();
        await startsClean('the traced ring drag');
        const row = await traced('ringDrag', 'traced ring drag', layout.ring.at);
        row.pill = await pillRing();
        row.turnPending = await turnPending();
        if (row.turnPending) await putTurnBack();
      }
    }
    return {};
  } finally {
    // Rotate down again: Esc puts back a pending turn first, then the tool.
    await page.evaluate(() => window.__perf3d.watchOverlays(null)).catch(() => undefined);
    entry.rotatePutDown = await putRotateDown();
    await fitView();
  }
});
await phase('pixels', async (entry) => {
  if (controlled)
    await page.evaluate((value) => window.__perf3d.setShim(value), {
      controlGroup: control,
      skipDraw: controlDraw,
    });
  const rows = (entry.rows = []);
  // The same 2D frame whatever ran before (zoom and pan move it): the held
  // face straight on (Home: Top view; a facing build's Front view, the same
  // camera), then Fit.
  await pressKey('Home');
  await settle(800, 1500);
  await page.getByRole('button', { name: 'Fit', exact: true }).click();
  await settle(800, 1500);
  const pane = await page.$eval(FOLD_INPUT, (el) => {
    const r = el.getBoundingClientRect();
    return [r.left, r.top, r.right, r.bottom];
  });
  // The cameras in this build's own angles. A build with the set-orbit
  // route is set to each; one from before it (the table convention) is
  // dragged there, which reaches only a camera that does not roll.
  const setOrbit = await page.evaluate(() => typeof window.__oriFoldOrbit === 'function');
  if (setOrbit !== (convention === 'facing')) {
    throw new Error(
      setOrbit
        ? `the build has the set-orbit route, but ${repo} is in the table convention: is --repo the checkout --dist was built from?`
        : `${repo} is in the facing convention, but the build has no set-orbit route: is --repo the checkout --dist was built from?`
    );
  }
  entry.convention = convention;
  entry.reachedBy = setOrbit ? 'set-orbit route' : 'drag from Top view';
  for (const [i, angles] of cameraAngles(convention).entries()) {
    await pressKey('Home');
    await settle(800, 1500);
    let drag = null;
    if (setOrbit) {
      if (!(await page.evaluate((a) => window.__oriFoldOrbit(a), angles)))
        throw new Error(`camera ${i}: the route refused ${JSON.stringify(angles)}`);
    } else {
      if (Math.abs(angles.roll) > 1e-12)
        throw new Error(`camera ${i} rolls, which a drag cannot reach`);
      // From Top view (yaw 0, pitch 0) a drag of dx, dy turns the eye by
      // -dx * 0.01 and dy * 0.01 radians (`nextTurntableOrbitView`); a yaw past
      // half a turn is reached the short way round.
      const yaw = angles.yaw > Math.PI ? angles.yaw - 2 * Math.PI : angles.yaw;
      const dx = -yaw / 0.01;
      const dy = angles.pitch / 0.01;
      const from = [Math.round((pane[0] + pane[2]) / 2), Math.round(pane[3] - 40)];
      const points = Array.from({ length: 17 }, (_, k) => [
        from[0] + (dx * k) / 16,
        from[1] + (dy * k) / 16,
      ]);
      await page.evaluate((args) => window.__perf3d.dragPath(args), {
        selector: FOLD_INPUT,
        points,
        stepMs: 16,
      });
      drag = [Math.round(dx), Math.round(dy)];
    }
    const quietMs = await settle(900, 1500);
    // The worker's last frame as the WebGL wrapper counted it: its draws and
    // clears, and the draws a control skipped (one per run of the group's
    // mask, or one for a mask drawn from the mesh's mask copy).
    const frame = await page.evaluate(() => {
      const f = window.__perf3d.wframes.at(-1);
      return f ? { draws: f.draws, clears: f.clears, skipped: f.skipped } : null;
    });
    const png = await page.evaluate((sel) => {
      const c = document.querySelector(sel);
      return { data: c.toDataURL('image/png').split(',')[1], width: c.width, height: c.height };
    }, FOLD_3D);
    writeFileSync(
      join(out, 'pixels', `fold-camera-${String(i).padStart(2, '0')}.png`),
      Buffer.from(png.data, 'base64')
    );
    rows.push({
      camera: i,
      angles,
      ...(drag ? { drag } : {}),
      size: [png.width, png.height],
      quietMs,
      frame,
    });
  }
  if (controlled)
    await page.evaluate(() => window.__perf3d.setShim({ controlGroup: -1, skipDraw: -1 }));
  return {};
});

// ---- Diagram: import the 3D step, Pose it, the stored picture, Pages --------------
/**
 * Where Pose's rings are, from their own canvases (rings.mjs, `ringsLayout`),
 * with no ring lit, the pointer off the pane. The paper is not read: Pose's
 * rows press where no ring is and on a ring's near half, neither of which it
 * decides, so the layout has no far-half test points.
 */
const findPoseLayout = async () => {
  await leavePane(POSE_RINGS_NEAR);
  let snapshot = null;
  for (let i = 0; i < 20 && !(snapshot?.near.length > 0); i++) {
    if (i) await sleep(500);
    snapshot = await ringsSnapshot({ near: POSE_RINGS_NEAR, far: POSE_RINGS_FAR, paper: null });
  }
  if (!(snapshot?.near.length > 0))
    throw new Error("Turn Model is on but nothing is drawn on Pose's rings");
  const { cssPx, samples, pressAt, ring } = ringsLayout(snapshot);
  return { cssPx, samples, pressAt, ring, inks: snapshot.inks };
};
/**
 * Turn Model's rows in Pose (`implementation-plans/pose-floor-rotation.md`,
 * Lane 6), Turn Model on: a 3 s drag pressed on a ring (`poseRingDrag`)
 * beside the same drag pressed where no ring is, an orbit (its control,
 * `poseRingDragControl`), three of each in turn, both with the rings up.
 * Every row starts from the step's starting pose (Reset Pose), with no ring
 * lit, the rings where they were first found and the Step pane's angles all
 * 0, or is refused; after it, those angles say whether it did what its label
 * says (rings.mjs, `poseRingRowProblems`), and a row that did not is kept
 * aside with its reasons (`poseRingDropped`), out of the medians. The rings'
 * redraws are counted over both (`overlays`), and only over these rows.
 */
const poseRingRows = async (entry, pose) => {
  await setPoseTurnModel(true);
  await resetPose();
  const layout = await findPoseLayout();
  entry.poseRingLayout = layout;
  if (!layout.pressAt) throw new Error("no point clear of Pose's rings to orbit from");
  if (!layout.ring) throw new Error("none of Pose's rings is clear enough of the others to take");
  log(
    `pose rings: orbit from ${layout.pressAt}, the ${layout.ring.name} ring at ${layout.ring.at}`
  );
  const overlays = { near: POSE_RINGS_NEAR, far: POSE_RINGS_FAR };
  const opts = { canvas: POSE, tailMs: 3500, overlays: Object.keys(overlays) };
  // The rings phase's drag, 3 s at 120 Hz about the press.
  const drag = (at) => ({ fn: 'drag', args: { ...pose, ms: 3000, at } });
  const startsAtRest = async (what) => {
    await resetPose();
    const moved = ringsLayoutMoved(layout, await findPoseLayout(), 'after Reset Pose');
    if (moved) throw new Error(`${what}: ${moved}`);
    const angles = await poseAngles();
    if (!angles || Object.values(angles).some((degrees) => degrees !== 0))
      throw new Error(
        `${what} would start from the model turned, the Step pane reading ${JSON.stringify(angles)}: refused`
      );
  };
  entry.poseRingDrag = [];
  entry.poseRingDragControl = [];
  entry.poseRingDropped = [];
  await page.evaluate((o) => window.__perf3d.watchOverlays(o), overlays);
  try {
    for (let k = 1; k <= 3; k++)
      for (const [kind, list, name, at] of [
        ['ringDrag', entry.poseRingDrag, `pose ring drag ${k}`, layout.ring.at],
        ['orbit', entry.poseRingDragControl, `pose ring drag control ${k}`, layout.pressAt],
      ]) {
        await startsAtRest(name);
        const row = await measure(name, drag(at), opts);
        await settle();
        row.pill = await pillRing();
        row.angles = await poseAngles();
        const ring = kind === 'ringDrag' ? layout.ring.name : null;
        if (ring) row.ring = ring;
        const problems = poseRingRowProblems(kind, row.angles, ring);
        if (problems.length) {
          entry.poseRingDropped.push({ kind, name, problems, row });
          log(`pose rings: ${name} dropped: ${problems.join('; ')}`);
        } else list.push(row);
      }
  } finally {
    await page.evaluate(() => window.__perf3d.watchOverlays(null)).catch(() => undefined);
  }
  // Turn Model down, as Done finds it on a build without it.
  await setPoseTurnModel(false);
};
await phase('diagram', async (entry) => {
  // Fold's view as every run leaves it, in case the import reads it: the state's default view.
  await pressKey('Shift+Home');
  await settle(800, 1500);
  await page.click('button[aria-label="Diagram workspace"]');
  await page.waitForSelector('[role="tab"]', { timeout: 60_000 });
  await settle(1000, 3000);
  // From Fold... -> Finished -> Add step: until the new step's picture is stored.
  entry.imports = [];
  for (let k = 1; k <= 3; k++) {
    const ids = await page.$$eval(STEP_CARD, (cards) => cards.map((c) => c.dataset.stepId));
    await page.getByRole('button', { name: 'More ways to add steps' }).click();
    await page.getByRole('menuitem', { name: /From Fold/ }).click();
    const finished = page.locator('[role="dialog"] [role="option"]', { hasText: 'Finished' });
    await finished.waitFor({ timeout: 120_000 });
    if ((await finished.getAttribute('aria-selected')) !== 'true') await finished.click();
    await sleep(300);
    const row = await page.evaluate(
      async ([before, card]) => {
        const P = window.__perf3d;
        const add = [...document.querySelectorAll('[role="dialog"] button')].find((b) =>
          /^Add step/.test(b.textContent.trim())
        );
        const t0 = performance.now();
        add.click();
        let fresh = null;
        for (let i = 0; i < 4800; i++) {
          const el = [...document.querySelectorAll(card)].find(
            (c) => !before.includes(c.dataset.stepId)
          );
          if (
            el &&
            el.querySelector('[data-picture]') &&
            el.querySelector('[data-tone="progress"]') === null
          ) {
            fresh = el.dataset.stepId;
            break;
          }
          await P.sleep(25);
        }
        const storedMs = Math.round(performance.now() - t0);
        await P.sleep(1500);
        return {
          storedMs: fresh ? storedMs : null,
          step: fresh,
          blocksOver50: P.blocks(t0, performance.now(), 50).map(([s, d]) => [
            Math.round(s - t0),
            Math.round(d),
          ]),
        };
      },
      [ids, STEP_CARD]
    );
    entry.imports.push(row);
    log(`import ${k}: stored in ${row.storedMs} ms`);
    await settle(1000, 1500);
  }
  const posed = entry.imports.at(-1).step;
  // Pose: open, three orbits (the rest after release re-captures), one drag that rests with the button down.
  entry.poseOpen = await page.evaluate(
    async ([card, pose]) => {
      const P = window.__perf3d;
      const t0 = performance.now();
      document.querySelector(card).querySelector('button[title="Adjust Pose"]').click();
      for (let i = 0; i < 1200 && !P.presentsOn(pose, t0).length; i++) await P.sleep(25);
      const present = P.presentsOn(pose, t0)[0];
      await P.sleep(3000);
      return {
        firstFrameMs: present ? Math.round(present.t - t0) : null,
        blocksOver50: P.blocks(t0, performance.now(), 50).map(([s, d]) => [
          Math.round(s - t0),
          Math.round(d),
        ]),
      };
    },
    [`${STEP_CARD}[data-step-id="${posed}"]`, POSE]
  );
  await settle(1000, 2000);
  const pose = { selector: POSE };
  // Pose's floor before and after each of these two rows, so a run shows they
  // were timed with it in view (`implementation-plans/pose-floor-rotation.md`,
  // Lane 6): `poseOrbitFloor` and `poseRestFloor`.
  const orbitFloor = await poseFloor();
  entry.poseOrbit = await repeat(
    3,
    'pose orbit',
    () => ({ fn: 'drag', args: { ...pose, ms: 3000, ampX: 150, ampY: 60 } }),
    { canvas: POSE, tailMs: 3500 }
  );
  entry.poseOrbitFloor = { before: orbitFloor, after: await poseFloor() };
  const restFloor = await poseFloor();
  entry.poseRest = await repeat(
    1,
    'pose drag resting 800 ms with the button down',
    () => ({
      fn: 'drag',
      args: { ...pose, ms: 2500, ampX: 150, ampY: 60, pauseAt: 1000, pauseMs: 800 },
    }),
    { canvas: POSE, tailMs: 3500 }
  );
  entry.poseRestFloor = { before: restFloor, after: await poseFloor() };
  // Turn Model (`implementation-plans/pose-floor-rotation.md`, section 6): on a
  // build with it, turned on through its toolbar button, as a user turns it,
  // for the fixed drag and the stored picture, which no ring touches (Lane 4),
  // and again for the ring rows after the rolls. Off for the rows above and
  // the rolls, which time what they always timed. Which build it is is read
  // from the page and checked against --repo (rings.mjs, `poseTurnBuildOf`).
  const turnBuild = poseTurnBuildOf(
    (await poseTurnModelOn()) !== null,
    checkoutHasPoseTurnOf((source) => existsSync(join(repo, source)))
  );
  entry.turnModel = {
    ...turnBuild,
    by: `Turn Model's button in Pose's toolbar (${TURN_MODEL}), checked against ${POSE_TURN_SOURCE} in ${repo}`,
  };
  log(`diagram: ${turnBuild.turnModel ? 'Turn Model in Pose' : 'no Turn Model in Pose'}`);
  if (turnBuild.turnModel) await setPoseTurnModel(true);
  // The stored picture after a fixed drag from the view cube's Front, as the
  // Steps view paints it. The control ends the drag a pixel further (0.01 rad),
  // to show the diff sees a change in the stored picture too.
  // A click on the face itself: the cube is turned, so another face's corner may cover its middle.
  await page
    .getByRole('group', { name: 'View cube' })
    .getByRole('button', { name: 'Front', exact: true })
    .dispatchEvent('click');
  await settle(1500, 3000);
  const box = await page.$eval(POSE, (el) => {
    const r = el.getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
  });
  // With Turn Model on, pressed where no ring is, nearest the middle: from
  // Front the spin ring lies edge-on across it, and a press there would take
  // the ring. The orbit turns by the drag's moves, not by where it was pressed
  // (`nextSimulatorOrbitView`), so the same moves from there pose the same
  // camera as a build without the rings pressed in the middle.
  const frontLayout = turnBuild.turnModel ? await findPoseLayout() : null;
  if (frontLayout && !frontLayout.pressAt)
    throw new Error("no point clear of Pose's rings to press the fixed drag from");
  entry.poseFixedDragAt = frontLayout?.pressAt ?? box;
  const [x0, y0] = entry.poseFixedDragAt;
  // Down the stage: from Front, level with the table, the eye rises 0.32 rad
  // above it, so Pose's floor is in view through the drag and at its end. (Up
  // the stage, as before pose-floor-rotation, the eye went under the table,
  // where no floor is drawn: a run from before it poses another picture.)
  const points = Array.from({ length: 17 }, (_, k) => [x0 + 5 * k, y0 + 2 * k]);
  if (controlled) points.push([points.at(-1)[0] + 1, points.at(-1)[1]]);
  await page.evaluate((args) => window.__perf3d.dragPath(args), {
    selector: POSE,
    points,
    stepMs: 16,
  });
  await settle(1500, 3000);
  // Pose's own canvas there, and the floor's layer under it. The floor is in
  // neither picture, so both compare with a build that has no floor. The
  // canvas shows the worker's bitmap (`bitmaprenderer`): its width and height
  // stay 300 by 150, so the size is the PNG's own (its header).
  const canvas = Buffer.from(
    await page.$eval(POSE, (c) => c.toDataURL('image/png').split(',')[1]),
    'base64'
  );
  writeFileSync(join(out, 'pixels', 'diagram-pose-canvas.png'), canvas);
  entry.poseCanvas = { size: [canvas.readUInt32BE(16), canvas.readUInt32BE(20)] };
  entry.poseFloor = await poseFloor();
  // Pose's rings there, with no ring lit: each half's canvas as a picture, a
  // layer on the page that neither Pose picture has (a build without Turn
  // Model writes none, and pixels.mjs compares the pictures both runs have).
  if (turnBuild.turnModel) {
    entry.poseRings = { layout: await findPoseLayout() };
    for (const [half, selector] of [
      ['near', POSE_RINGS_NEAR],
      ['far', POSE_RINGS_FAR],
    ]) {
      // From a copy: a readback of the page's own canvas could change how it is drawn after.
      const png = await page.$eval(selector, (c) => {
        const copy = document.createElement('canvas');
        copy.width = c.width;
        copy.height = c.height;
        copy.getContext('2d').drawImage(c, 0, 0);
        return { data: copy.toDataURL('image/png').split(',')[1], size: [c.width, c.height] };
      });
      writeFileSync(
        join(out, 'pixels', `diagram-pose-rings-${half}.png`),
        Buffer.from(png.data, 'base64')
      );
      entry.poseRings[half] = { size: png.size };
    }
  }
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  const picture = `${STEP_CARD}[data-step-id="${posed}"] ${PREVIEW}`;
  await page.waitForSelector(picture, { timeout: 60_000 });
  await settle(1000, 2000);
  const png = await page.$eval(picture, (c) => ({
    data: c.toDataURL('image/png').split(',')[1],
    width: c.width,
    height: c.height,
  }));
  writeFileSync(join(out, 'pixels', 'diagram-pose-picture.png'), Buffer.from(png.data, 'base64'));
  entry.posePicture = { size: [png.width, png.height] };
  // A roll, and the same drag's plain orbit as its control, in turn. A roll
  // turns the model on the floor, so the floor measures the paper again each
  // frame where an orbit reuses its height
  // (`implementation-plans/pose-floor-rotation.md`, section 4). In Pose again,
  // from the camera the fixed drag stored, which has the floor in view; after
  // the stored picture, so the orient a roll leaves never reaches it.
  await page.evaluate(
    async ([card, canvas]) => {
      const P = window.__perf3d;
      const t0 = performance.now();
      document.querySelector(card).querySelector('button[title="Adjust Pose"]').click();
      for (let i = 0; i < 1200 && !P.presentsOn(canvas, t0).length; i++) await P.sleep(25);
    },
    [`${STEP_CARD}[data-step-id="${posed}"]`, POSE]
  );
  await settle(1000, 2000);
  // Opening a step from the list puts Turn Model down: the rolls time what they always did.
  if (turnBuild.turnModel) await setPoseTurnModel(false);
  entry.poseRollFloor = await poseFloor();
  entry.poseRoll = [];
  entry.poseRollControl = [];
  const rollDrag = { ...pose, ms: 3000, ampX: 150, ampY: 60 };
  for (let k = 1; k <= 3; k++) {
    const roll = await measure(
      `pose roll ${k}`,
      { fn: 'drag', args: { ...rollDrag, shiftKey: true } },
      { canvas: POSE, tailMs: 3500 }
    );
    entry.poseRoll.push({ ...roll, floor: await poseFloor() });
    await settle();
    entry.poseRollControl.push(
      await measure(
        `pose roll control ${k}`,
        { fn: 'drag', args: rollDrag },
        { canvas: POSE, tailMs: 3500 }
      )
    );
    await settle();
  }
  if (turnBuild.turnModel) await poseRingRows(entry, pose);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await settle(1000, 2000);
  // Pages: open (the tab takes a real press), then zoom (ctrl+wheel) and scroll (wheel), 3 s each.
  const t0 = await page.evaluate(() => performance.now());
  await page.getByRole('tab', { name: 'Pages' }).click();
  const pages = { selector: '[role="listbox"][aria-label="Steps on the pages"]' };
  await page.waitForSelector(pages.selector, { timeout: 60_000 });
  entry.pagesOpen = await page.evaluate(async (since) => {
    const P = window.__perf3d;
    await P.sleep(5000);
    return {
      blocksOver50: P.blocks(since, performance.now(), 50).map(([s, d]) => [
        Math.round(s - since),
        Math.round(d),
      ]),
    };
  }, t0);
  entry.pagesZoom = await repeat(
    2,
    'pages zoom',
    () => ({ fn: 'wheel', args: { ...pages, ms: 3000, delta: 4 } }),
    { tailMs: 500 }
  );
  entry.pagesScroll = await repeat(
    2,
    'pages scroll',
    () => ({ fn: 'wheel', args: { ...pages, ms: 3000, delta: 20, ctrlKey: false } }),
    { tailMs: 500 }
  );
  return {};
});

results.pageErrors = pageErrors.slice(0, 50);
results.load.end = load();
results.finished = new Date().toISOString();
save();
log(`wrote ${join(out, 'results.json')}`);
await browser.close();
