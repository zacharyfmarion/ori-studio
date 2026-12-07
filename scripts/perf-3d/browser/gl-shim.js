// The simulator worker's WebGL wrapper for the 3D bench's browser driver.
// `browser.mjs` serves the worker's script with this prepended (a Playwright
// route), so it runs inside the worker as the app starts it, in Chromium and
// WebKit alike. It wraps `WebGL2RenderingContext`'s methods and reports each
// frame (from the first draw or clear to the session's `createImageBitmap`
// snapshot) on the `perf3d-gl` BroadcastChannel, which `inject.js` listens to.
//
// Only what a run asks for is wrapped (switches arrive on the same channel):
// - by default, draws and clears: counts, triangles, the issue time;
// - `all`: every WebGL call counted (and `byName`, by method);
// - `timer`: `EXT_disjoint_timer_query_webgl2` around each frame, where it exists;
// - `skip`: draw calls become no-ops (the frame's CPU without its draws);
// - `sync`: a 1 px readback before the snapshot (waits for the GPU);
// - `controlGroup` N >= 0: the control, which changes the picture on purpose:
//   the fill-mask draws of one group (colour off, stencil mask 1: `mark` in
//   `apps/web/src/paper3d/spatialMeshRenderer.ts`) after the (N+1)th
//   stencil-1 clear of the frame are skipped, so the group paints through its
//   blockers;
// - `skipDraw` K >= 0: the control for a frame with no fill masks to skip
//   (`raise-flap-3d` has none): the frame's (K+1)th draw is skipped.
(() => {
  if (self.__perf3dGlShim) return;
  self.__perf3dGlShim = true;
  const channel = new BroadcastChannel('perf3d-gl');
  const now = () => performance.now();
  const S = {
    all: false,
    byName: false,
    timer: false,
    skip: false,
    sync: false,
    controlGroup: -1,
    skipDraw: -1,
  };
  const fresh = () => ({
    draws: 0,
    clears: 0,
    calls: 0,
    tris: 0,
    first: 0,
    byName: S.byName ? {} : null,
    skipped: 0,
  });
  let cur = fresh();
  let seq = 0;
  const control = { colorOff: false, stencilMask: 0xff, clears1: 0 };
  const DRAWS = {
    drawElements: 1,
    drawArrays: 2,
    drawRangeElements: 3,
    drawElementsInstanced: 1,
    drawArraysInstanced: 2,
  };
  const protos = [
    self.WebGL2RenderingContext?.prototype,
    self.WebGLRenderingContext?.prototype,
  ].filter(Boolean);
  const originals = new Map(protos.map((proto) => [proto, new Map()]));
  for (const proto of protos)
    for (const name of Object.getOwnPropertyNames(proto)) {
      const d = Object.getOwnPropertyDescriptor(proto, name);
      if (name !== 'constructor' && d && typeof d.value === 'function')
        originals.get(proto).set(name, d.value);
    }
  // GPU timer queries, one per frame per context, begun at the frame's first draw or clear.
  const queries = new Map();
  const queryState = (gl) => {
    let s = queries.get(gl);
    if (!s) {
      s = { ext: gl.getExtension('EXT_disjoint_timer_query_webgl2'), active: null, pending: [] };
      queries.set(gl, s);
    }
    return s;
  };
  const firstCall = (gl) => {
    if (!cur.first) cur.first = now();
    if (!S.timer) return;
    const s = queryState(gl);
    if (!s.ext || s.active) return;
    const q = gl.createQuery();
    gl.beginQuery(s.ext.TIME_ELAPSED_EXT, q);
    s.active = { q, seq: seq + 1 };
  };
  const poll = (gl, s) => {
    while (s.pending.length) {
      const p = s.pending[0];
      if (!gl.getQueryParameter(p.q, gl.QUERY_RESULT_AVAILABLE)) break;
      const disjoint = gl.getParameter(s.ext.GPU_DISJOINT_EXT);
      const ns = gl.getQueryParameter(p.q, gl.QUERY_RESULT);
      gl.deleteQuery(p.q);
      s.pending.shift();
      channel.postMessage({ kind: 'gpu', seq: p.seq, gpuMs: disjoint ? null : ns / 1e6 });
    }
  };
  setInterval(() => {
    for (const [gl, s] of queries) if (s.pending.length) poll(gl, s);
  }, 50);
  const wrap = () => {
    for (const proto of protos) {
      for (const [name, original] of originals.get(proto)) {
        let f = original;
        if (name in DRAWS) {
          const countAt = DRAWS[name];
          f = function () {
            firstCall(this);
            cur.calls++;
            cur.draws++;
            if (arguments[0] === 4) cur.tris += arguments[countAt] / 3;
            if (cur.byName) cur.byName[name] = (cur.byName[name] || 0) + 1;
            if (S.skip) return undefined;
            if (S.skipDraw >= 0 && cur.draws === S.skipDraw + 1) {
              cur.skipped++;
              return undefined;
            }
            if (
              S.controlGroup >= 0 &&
              control.colorOff &&
              control.stencilMask === 1 &&
              control.clears1 === S.controlGroup + 1
            ) {
              cur.skipped++;
              return undefined;
            }
            return original.apply(this, arguments);
          };
        } else if (name === 'clear') {
          f = function () {
            firstCall(this);
            cur.calls++;
            cur.clears++;
            if (control.stencilMask === 1) control.clears1++;
            if (cur.byName) cur.byName[name] = (cur.byName[name] || 0) + 1;
            return original.apply(this, arguments);
          };
        } else if (S.controlGroup >= 0 && name === 'colorMask') {
          f = function (r, g, b, a) {
            control.colorOff = !r && !g && !b && !a;
            cur.calls++;
            return original.apply(this, arguments);
          };
        } else if (S.controlGroup >= 0 && name === 'stencilMask') {
          f = function (bits) {
            control.stencilMask = bits;
            cur.calls++;
            return original.apply(this, arguments);
          };
        } else if (S.all) {
          f = function () {
            cur.calls++;
            if (cur.byName) cur.byName[name] = (cur.byName[name] || 0) + 1;
            return original.apply(this, arguments);
          };
        }
        proto[name] = f;
      }
    }
  };
  wrap();
  channel.onmessage = (e) => {
    if (e.data?.kind !== 'set') return;
    Object.assign(S, e.data.value);
    wrap();
    channel.postMessage({ kind: 'set-done', value: { ...S } });
  };
  const contexts = [];
  const getContext0 = OffscreenCanvas.prototype.getContext;
  OffscreenCanvas.prototype.getContext = function (type) {
    const ctx = getContext0.apply(this, arguments);
    if (ctx && /webgl/.test(String(type)) && !contexts.includes(ctx)) {
      contexts.push(ctx);
      try {
        const debug = ctx.getExtension('WEBGL_debug_renderer_info');
        channel.postMessage({
          kind: 'info',
          type: String(type),
          renderer: String(ctx.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : ctx.RENDERER)),
          vendor: String(ctx.getParameter(debug ? debug.UNMASKED_VENDOR_WEBGL : ctx.VENDOR)),
          version: String(ctx.getParameter(ctx.VERSION)),
          attributes: ctx.getContextAttributes(),
          timerQuery: !!ctx.getExtension('EXT_disjoint_timer_query_webgl2'),
          multiDraw: !!ctx.getExtension('WEBGL_multi_draw'),
        });
      } catch (error) {
        channel.postMessage({ kind: 'info', error: String(error) });
      }
    }
    return ctx;
  };
  // A frame ends where the session snapshots the canvas.
  const snapshot0 = self.createImageBitmap;
  self.createImageBitmap = function (source) {
    if (!(source instanceof OffscreenCanvas)) return snapshot0.apply(self, arguments);
    const t = now();
    for (const [gl, s] of queries) {
      if (s.active) {
        gl.endQuery(s.ext.TIME_ELAPSED_EXT);
        s.pending.push(s.active);
        s.active = null;
      }
      poll(gl, s);
    }
    let syncMs = null;
    if (S.sync && contexts.length) {
      const gl = contexts.at(-1);
      const t1 = now();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      syncMs = now() - t1;
    }
    const f = cur;
    cur = fresh();
    control.clears1 = 0;
    const record = {
      kind: 'frame',
      seq: ++seq,
      at: performance.timeOrigin + t,
      draws: f.draws,
      clears: f.clears,
      calls: f.calls,
      tris: Math.round(f.tris),
      issueMs: f.first ? t - f.first : 0,
      syncMs,
      skipped: f.skipped,
      byName: f.byName,
      mode: { all: S.all, skip: S.skip, control: S.controlGroup, skipDraw: S.skipDraw },
    };
    const promise = snapshot0.apply(self, arguments);
    promise.then(
      () => channel.postMessage({ ...record, snapMs: now() - t }),
      (error) => channel.postMessage({ ...record, error: String(error) })
    );
    return promise;
  };
  channel.postMessage({ kind: 'info', shim: 'installed' });
})();
