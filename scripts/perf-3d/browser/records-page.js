// The page records.mjs drives: a campaign record's spatial mesh drawn by one
// checkout's own worker-side renderer, on a WebGL2 OffscreenCanvas of this
// page, at the bench's fixed cameras. The record is read and laid out as the
// folded pane does it (`prepareSpatialMaterial`, `spatialRestMesh`,
// `folded3dMeshPayload`), loaded as the simulator worker loads a mesh
// (`FoldedMeshSource.create`: the plans and, where the checkout has it, the
// mask copy), and each frame is drawn and snapshotted as the worker draws one
// (`render`, then `createImageBitmap` of the drawn rectangle). gl-shim.js,
// loaded before this module, counts and times each frame as it does in the
// worker, and carries the controls. The camera is the face-cap measurement's
// (`foldPlacedFrame.measure.test.ts`: a 1600 x 1000 device px pane, the
// state's home view, `foldPlacedCamera`), with the pane fitted to the model as
// Fit fits a 3D state: the pivot in the middle and the bounding sphere across
// the pane (zoom 1). The measurement's own pane, 600 px a sheet unit, suits a
// unit sheet; a record's 400-unit sheet lands off it, which a count of calls
// does not see and a picture does.
import * as app from './app.js';

const VIEWPORT = { width: 1600, height: 1000, dpr: 2 };

/** The pane's 2D frame with `pivot` in the middle at the scale whose orbit camera fits the model (zoom 1). */
function fittedFrame(pivot, orbit) {
  const at = (scale) => ({
    view: {
      origin: [
        VIEWPORT.width / 2 - scale * pivot.display[0],
        VIEWPORT.height / 2 + scale * pivot.display[1],
      ],
      ex: [scale, 0],
      ey: [0, -scale],
    },
    viewport: VIEWPORT,
  });
  // The camera's zoom is proportional to the pane's scale.
  return at(600 / app.foldPlacedCamera(at(600), pivot, orbit).view.zoom);
}

const channel = new BroadcastChannel('perf3d-gl');
const frames = [];
const gpuBySeq = new Map();
const info = [];
let setDone = null;
channel.onmessage = (event) => {
  const d = event.data;
  if (d?.kind === 'frame') frames.push(d);
  else if (d?.kind === 'gpu') gpuBySeq.set(d.seq, d.gpuMs);
  else if (d?.kind === 'set-done') setDone?.(d.value);
  else if (d?.kind === 'info') info.push(d);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const now = () => performance.now();

/** The shim's switches (`gl-shim.js`), applied once it has re-wrapped the context. */
async function setShim(value) {
  const done = new Promise((resolve) => (setDone = resolve));
  channel.postMessage({ kind: 'set', value });
  await Promise.race([done, sleep(2000)]);
  setDone = null;
}

/** The shim's records of the frames since `from`, once `count` have arrived (they post as each snapshot resolves). */
async function framesSince(from, count) {
  for (let i = 0; i < 100 && frames.length < from + count; i++) await sleep(20);
  return frames.slice(from, from + count);
}

let state = null;

/** Read, lay out and load record `index` of `/records.json`; the timings of each step. */
async function load(index) {
  unload();
  const records = await (await fetch('/records.json')).json();
  const record = records[index];
  const { render } = record;
  const t0 = now();
  const material = app.prepareSpatialMaterial(render);
  const t1 = now();
  const mesh = app.spatialRestMesh(render, material);
  const { payload } = app.folded3dMeshPayload(mesh);
  const t2 = now();
  const canvas = new OffscreenCanvas(VIEWPORT.width, VIEWPORT.height);
  const source = app.FoldedMeshSource.create(canvas, payload);
  const t3 = now();
  if (!source)
    throw new Error(`record ${index}: the mesh did not load (FoldedMeshSource.create refused it)`);
  const kernel = app.foldKernelFrame({
    model_to_kernel: [
      [1, 0, 0, 0],
      [0, -1, 0, 0],
      [0, 0, 1, 0],
    ],
  });
  const home = app.foldHomeRotation({ flipped: false, rotation: 0 });
  const orient = app.foldHomeOrient(home, kernel);
  const pivot = app.foldPlacedPivot(kernel, home, app.modelCentroid(render), mesh.radius);
  // Only the zoom is read off this orbit, and no orbit changes it (`foldPlacedCamera`): any angles do.
  const frame = fittedFrame(pivot, app.foldOrbitView({ yaw: 0, pitch: 0, roll: 0 }, orient));
  const settings = {
    ...app.folded3dWindowRenderSettings({
      style: app.DEFAULT_PAPER_STYLE,
      displayStyle: 'Paper5',
      devicePixelRatio: VIEWPORT.dpr,
    }),
    displacementScale: 0,
  };
  state = {
    canvas,
    source,
    settings,
    camera: (angles) =>
      app.foldPlacedCameraUniforms(
        app.foldPlacedCamera(frame, pivot, app.foldOrbitView(angles, orient)),
        mesh
      ),
  };
  return {
    campaign: record.campaign,
    label: record.label,
    faces: render.face_count,
    triangles: mesh.topology.faceIndices.length / 3,
    prepareMs: t1 - t0,
    meshMs: t2 - t1,
    loadMs: t3 - t2,
    maskCopy: typeof app.spatialMaskCopy === 'function',
    gl: info.filter((i) => i.renderer).at(-1) ?? null,
  };
}

function unload() {
  state?.source.dispose();
  state = null;
}

/** One frame as the worker draws it: the render, then the snapshot of the drawn rectangle. */
async function frame(camera) {
  const t0 = now();
  state.source.render(camera, state.settings, null);
  const t1 = now();
  const bitmap = await createImageBitmap(
    state.canvas,
    0,
    state.canvas.height - camera.height,
    camera.width,
    camera.height
  );
  return { bitmap, issueMs: t1 - t0, frameMs: now() - t0 };
}

/** The frame at `angles` as a PNG (base64), the bitmap drawn on a 2D canvas as the pane shows it; and the shim's record of it. */
async function capture(angles) {
  const from = frames.length;
  const { bitmap } = await frame(state.camera(angles));
  const out = new OffscreenCanvas(bitmap.width, bitmap.height);
  out.getContext('2d').drawImage(bitmap, 0, 0);
  const size = [bitmap.width, bitmap.height];
  bitmap.close();
  const bytes = new Uint8Array(
    await (await out.convertToBlob({ type: 'image/png' })).arrayBuffer()
  );
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const [record] = await framesSince(from, 1);
  return {
    png: btoa(text),
    size,
    frame: record ? { draws: record.draws, clears: record.clears, skipped: record.skipped } : null,
  };
}

/**
 * `count` frames at each camera after `warm` untimed ones: each frame's time
 * from the render to its snapshot (`frameMs`, what the worker's own counter
 * times; with the shim's `sync` on, the snapshot first waits for a 1 px
 * readback, so the frame includes the GPU's work) and the render call alone
 * (`issueMs`), with the shim's record of each frame (its draws, clears,
 * calls, the readback's wait, and the GPU timer when it is on).
 */
async function time(orbits, { count = 10, warm = 2 } = {}) {
  const rows = [];
  for (const angles of orbits) {
    const camera = state.camera(angles);
    for (let k = 0; k < warm; k++) (await frame(camera)).bitmap.close();
    const from = frames.length;
    const samples = [];
    for (let k = 0; k < count; k++) {
      const { bitmap, issueMs, frameMs } = await frame(camera);
      bitmap.close();
      samples.push({ issueMs, frameMs });
    }
    const records = await framesSince(from, count);
    await sleep(150); // late GPU timer answers
    rows.push({
      angles,
      frameMs: samples.map((s) => s.frameMs),
      issueMs: samples.map((s) => s.issueMs),
      draws: records.map((r) => r.draws),
      clears: records.map((r) => r.clears),
      calls: records.map((r) => r.calls),
      tris: records.map((r) => r.tris),
      syncMs: records.map((r) => r.syncMs).filter((v) => typeof v === 'number'),
      gpuMs: records.map((r) => gpuBySeq.get(r.seq)).filter((v) => typeof v === 'number'),
    });
  }
  return rows;
}

window.__records = { load, unload, capture, time, setShim, info };
window.__recordsReady = true;
