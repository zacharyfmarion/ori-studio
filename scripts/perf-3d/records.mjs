// The 3D plan's campaign records in a browser: states no document opens, such
// as the face-cap states (`implementation-plans/fold-3d-folds.md`, the frames
// near 4,096 faces), drawn by one checkout's own renderer in Chromium or
// WebKit, so a renderer change is measured on them beside the models
// browser.mjs opens. The records are the measure tests' input
// (`crates/oristudio-fold/tests/spatial_measurements.rs` output, one JSON object
// a line, or a wasm run's `MEASURE` lines; `foldPlacedFrame.measure.test.ts`
// reads the same).
//
//   node scripts/perf-3d/records.mjs --repo <checkout> --records <file> --engine chromium|webkit
//     [--name facecap] [--label <label>] [--run 1] [--frames 10] [--control <group>] [--control-draw <k>]
//     [--headed] [--max-load 4]
//
// The checkout's app modules are bundled for the browser with its own esbuild
// (they import its packages' `dist`, as the app does: build them first), and
// served with `browser/records-page.js` and `browser/gl-shim.js` from a routed
// origin: no server. For each record the page loads the mesh as the simulator
// worker does (`FoldedMeshSource.create`) on a WebGL2 OffscreenCanvas, then:
//
//   pixels    each of the 12 fixed cameras (cameras.mjs, in the checkout's own
//             orbit angles: lib.mjs, `orbitConvention`) drawn through the
//             page's `capture` and saved as a PNG, with the frame's draws and
//             clears; under --control <group> or --control-draw <k>
//             (gl-shim.js) the picture changes on purpose
//   calls     one frame a camera with every WebGL call counted
//   gpu       Chromium only: `--frames` frames at cameras 0 and 8 under the GPU timer
//   frames    `--frames` frames a camera after 2 untimed, each waiting for the
//             GPU before its snapshot (a 1 px readback, as the 3D plan timed
//             the face-cap frames): the frame from the render to its pixels,
//             and the render call alone (the worker's share of it)
//
// The label defaults to the checkout's short HEAD. Results go to
// artifacts/perf/<label>/<engine>/<name>[-control<g>][-controldraw<k>]/run-<n>/:
// results.json and pixels/<record>-camera-<NN>.png, which pixels.mjs diffs
// against another run's. Records are drawn one after another, each with the
// load gate before it.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cameraAngles } from './cameras.mjs';
import {
  checkoutInfo,
  launchBrowser,
  load,
  machine,
  options,
  orbitConvention,
  perfDir,
  stats,
} from './lib.mjs';
import { decodePng } from './png.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const opt = options();
if (!opt.get('repo') || !opt.get('records')) {
  throw new Error(
    'usage: node scripts/perf-3d/records.mjs --repo <checkout> --records <file> --engine chromium|webkit [--name facecap] [--label <label>] [--run 1]'
  );
}
const repo = resolve(opt.get('repo'));
const engine = opt.get('engine', 'chromium');
const info = checkoutInfo(repo);
const convention = orbitConvention(repo);
/** The 12 cameras in the angles of the checkout whose modules the page draws with. */
const CAMERAS = cameraAngles(convention);
const label = opt.get('label') ?? info.short;
const name = opt.get('name', 'facecap');
const count = Number(opt.get('frames', 10));
const control = opt.has('control') ? Number(opt.get('control')) : -1;
const controlDraw = opt.has('control-draw') ? Number(opt.get('control-draw')) : -1;
const controlled = control >= 0 || controlDraw >= 0;
const variant = `${control >= 0 ? `-control${control}` : ''}${controlDraw >= 0 ? `-controldraw${controlDraw}` : ''}`;
const out = perfDir(label, engine, `${name}${variant}`, `run-${opt.get('run', 1)}`);
mkdirSync(join(out, 'pixels'), { recursive: true });
const log = (...parts) => console.log(new Date().toISOString().slice(11, 19), ...parts);

/** The records, as the measure tests read them: JSON lines, or a wasm run's `MEASURE {...}` lines. */
function readRecords(path) {
  return readFileSync(path, 'utf8')
    .split('\n')
    .flatMap((line) => {
      const at = line.indexOf('MEASURE {');
      const json =
        at >= 0 ? line.slice(at + 'MEASURE '.length) : line.startsWith('{') ? line : null;
      return json ? [JSON.parse(json)] : [];
    });
}
const records = readRecords(resolve(opt.get('records')));
if (!records.length) throw new Error(`no record in ${opt.get('records')}`);
const slug = (text) =>
  String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

// ---- The checkout's modules for the browser ----------------------------------
const bundle = perfDir(label, 'records-build', 'app.js');
mkdirSync(dirname(bundle), { recursive: true });
const optional = [['spatialMaskCopy', 'apps/web/src/paper3d/spatialMaskCopy']]
  .filter(([, path]) => existsSync(join(repo, `${path}.ts`)))
  .map(([exported, path]) => `export { ${exported} } from './${path}';\n`)
  .join('');
const entry = `
export { prepareSpatialMaterial, spatialRestMesh } from './apps/web/src/paper3d/folded3dMaterial';
export { folded3dMeshPayload, folded3dWindowRenderSettings } from './apps/web/src/paper3d/folded3dWindow';
export { FoldedMeshSource } from './apps/web/src/paper3d/foldedMeshSource';
export { modelCentroid } from './apps/web/src/paper3d/folded3dModelReader';
export { foldHomeOrient, foldHomeRotation, foldKernelFrame, foldOrbitView, foldPlacedCamera, foldPlacedCameraUniforms, foldPlacedPivot } from './apps/web/src/fold/canvas/placed/foldPlacedCamera';
export { DEFAULT_PAPER_STYLE } from './apps/web/src/lib/paper/paperStyle';
${optional}`;
const { build } = createRequire(join(repo, 'package.json'))('esbuild');
await build({
  stdin: { contents: entry, resolveDir: repo, loader: 'ts' },
  bundle: true,
  platform: 'browser',
  format: 'esm',
  target: 'es2022',
  outfile: bundle,
  logLevel: 'error',
  loader: { '.css': 'empty' },
  define: { 'process.env.NODE_ENV': '"production"' },
});

// ---- The page ---------------------------------------------------------------------
const ORIGIN = 'http://perf3d.test';
const files = {
  '/': {
    type: 'text/html',
    body: '<!doctype html><meta charset="utf-8"><title>records</title><script src="/gl-shim.js"></script><script type="module" src="/records-page.js"></script>',
  },
  '/gl-shim.js': {
    type: 'text/javascript',
    body: readFileSync(join(here, 'browser', 'gl-shim.js'), 'utf8'),
  },
  '/records-page.js': {
    type: 'text/javascript',
    body: readFileSync(join(here, 'browser', 'records-page.js'), 'utf8'),
  },
  '/app.js': { type: 'text/javascript', body: readFileSync(bundle, 'utf8') },
  '/records.json': { type: 'application/json', body: JSON.stringify(records) },
};
const headed = opt.has('headed');
const browser = await launchBrowser(engine, { headed });
const context = await browser.newContext({
  viewport: { width: 800, height: 600 },
  serviceWorkers: 'block',
});
await context.route(`${ORIGIN}/**`, (route) => {
  const file = files[new URL(route.request().url()).pathname];
  return file
    ? route.fulfill({ status: 200, contentType: file.type, body: file.body })
    : route.fulfill({ status: 404, body: '' });
});
const page = await context.newPage();
const pageErrors = [];
page.on('pageerror', (error) => pageErrors.push(error.message.slice(0, 300)));
page.on('console', (message) => {
  if (message.type() === 'error') pageErrors.push(`console: ${message.text().slice(0, 300)}`);
});
await page.goto(`${ORIGIN}/`);
await page.waitForFunction(() => window.__recordsReady === true, null, { timeout: 30_000 });

const maxLoad = opt.has('max-load') ? Number(opt.get('max-load')) : null;
const loadWait = async () => {
  const started = Date.now();
  while (maxLoad !== null && load()[0] > maxLoad && Date.now() - started < 20 * 60_000)
    await page.waitForTimeout(5000);
  return Math.round((Date.now() - started) / 1000);
};
const summary = (xs) => {
  const s = stats(xs);
  return { n: s.n, median: s.median, p95: s.p95, min: s.min, max: s.max };
};
const results = {
  script: 'records.mjs',
  engine,
  label,
  checkout: info,
  orbitConvention: convention,
  machine: machine(),
  browserVersion: browser.version(),
  headless: !headed,
  records: opt.get('records'),
  control,
  controlDraw,
  frames: count,
  started: new Date().toISOString(),
  load: { start: load() },
  rows: [],
};
const save = () =>
  writeFileSync(join(out, 'results.json'), JSON.stringify(results, null, 1) + '\n');
const shim = (value) =>
  page.evaluate(
    (v) =>
      window.__records.setShim({
        all: false,
        byName: false,
        timer: false,
        skip: false,
        sync: false,
        controlGroup: -1,
        skipDraw: -1,
        ...v,
      }),
    value
  );

log(
  `${engine} ${results.browserVersion}${headed ? ' headed' : ' headless'}, ${label}, ${records.length} records, out ${out}`
);
for (const [index, record] of records.entries()) {
  const waitedForLoadS = await loadWait();
  const row = {
    index,
    label: record.label,
    load: load(),
    ...(maxLoad !== null ? { waitedForLoadS } : {}),
  };
  results.rows.push(row);
  try {
    Object.assign(row, await page.evaluate((i) => window.__records.load(i), index));
    log(
      `record ${index} (${record.label}): load ${row.load.join(' ')}, mesh loaded in ${row.loadMs.toFixed(1)} ms`
    );
    // Pixels, under the control when one is asked for.
    await shim(controlled ? { controlGroup: control, skipDraw: controlDraw } : {});
    row.pixels = [];
    for (const [camera, angles] of CAMERAS.entries()) {
      const shot = await page.evaluate((a) => window.__records.capture(a), angles);
      const file = `${String(index).padStart(2, '0')}-${slug(record.label)}-camera-${String(camera).padStart(2, '0')}.png`;
      const png = Buffer.from(shot.png, 'base64');
      writeFileSync(join(out, 'pixels', file), png);
      // Pixels with any paint, so a frame that drew nothing cannot pass as a picture that did not change.
      const { data } = decodePng(png);
      let painted = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i] > 0) painted++;
      row.pixels.push({ camera, file, size: shot.size, painted, frame: shot.frame });
    }
    const blank = row.pixels.filter((p) => p.painted === 0).length;
    if (blank) log(`  ${blank} of ${row.pixels.length} captures drew nothing`);
    if (!controlled) {
      await shim({ all: true });
      const calls = await page.evaluate(
        (orbits) => window.__records.time(orbits, { count: 1, warm: 0 }),
        CAMERAS
      );
      row.callsPerFrame = calls.map((c) => c.calls[0]);
      if (engine === 'chromium') {
        await shim({ timer: true });
        const gpu = await page.evaluate(
          ([orbits, n]) => window.__records.time(orbits, { count: n, warm: 1 }),
          [[CAMERAS[0], CAMERAS[8]], count]
        );
        row.gpuMs = summary(gpu.flatMap((c) => c.gpuMs));
      }
      // Each timed frame waits for the GPU (a 1 px readback before its
      // snapshot), as the 3D plan's face-cap frames were timed: the frame
      // from its first call to its pixels. The render call alone is the
      // worker's share of it.
      await shim({ sync: true });
      row.loadAtFrames = load();
      const timed = await page.evaluate(
        ([orbits, n]) => window.__records.time(orbits, { count: n, warm: 2 }),
        [CAMERAS, count]
      );
      await shim({});
      row.frameMs = summary(timed.flatMap((c) => c.frameMs));
      row.issueMs = summary(timed.flatMap((c) => c.issueMs));
      row.syncMs = summary(timed.flatMap((c) => c.syncMs));
      row.cameras = timed.map((c) => ({
        frameMs: stats(c.frameMs).median,
        issueMs: stats(c.issueMs).median,
        draws: c.draws[0],
        clears: c.clears[0],
        tris: c.tris[0],
      }));
      log(
        `  frame ${row.frameMs.median} ms (p95 ${row.frameMs.p95}), render call ${row.issueMs.median} ms, readback wait ${row.syncMs.median} ms, ` +
          `WebGL calls ${Math.min(...row.callsPerFrame)}-${Math.max(...row.callsPerFrame)}${row.gpuMs ? `, GPU timer ${row.gpuMs.median} ms` : ''}`
      );
    }
  } catch (error) {
    row.error = String(error?.stack ?? error).slice(0, 2000);
    log(`record ${index} failed: ${row.error}`);
  }
  row.loadEnd = load();
  await page.evaluate(() => window.__records.unload());
  save();
}
results.pageErrors = pageErrors.slice(0, 50);
results.load.end = load();
results.finished = new Date().toISOString();
save();
log(`wrote ${join(out, 'results.json')}`);
await browser.close();
