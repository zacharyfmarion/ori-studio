// Page instrumentation for the 3D bench's browser driver (`browser.mjs`),
// installed with `page.addInitScript` before any app code runs. It reads what
// the app does and drives input; it changes nothing the app draws (the one
// exception, the control, lives in `gl-shim.js` and runs only when asked).
//
// What it records, on `window.__perf3d`:
// - presents: every ImageBitmap reaching a canvas on this thread (`drawImage`
//   into a 2D canvas, `transferFromImageBitmap` into a bitmaprenderer): when a
//   worker's 3D frame reaches the screen;
// - main-thread blocks, from a worker ticker every 4 ms: a gap between two of
//   its messages is the main thread busy. It works in WebKit, which has no
//   Long Tasks API; `longtask` entries are kept too where the browser has them;
// - the rAF cadence while a measurement runs;
// - the simulator worker's frames, from the WebGL wrapper `gl-shim.js`
//   installs in that worker (on the `perf3d-gl` BroadcastChannel);
// - the simulator's own `getPerfStats()`, asked over comlink's wire protocol
//   on the worker's port. It reads and resets, so this must be its only
//   reader: the `oristudio:sim-perf` flag stays off;
// - while the driver asks (`watchOverlays`, the rings phase), each redraw of
//   the 2D overlay canvases it names, seen as the clear each redraw of the
//   Rotate tool's rings starts with. Off unless asked, so no other phase runs
//   through the wrapper.
(() => {
  if (window.__perf3d) return;
  const now = () => performance.now();
  const raf0 = window.requestAnimationFrame.bind(window);
  const P = (window.__perf3d = {
    presents: [],
    longtasks: [],
    ticks: [],
    wframes: [],
    winfo: [],
    gpuBySeq: new Map(),
    workers: [],
    // Selectors the driver watches: a present is tagged with the first its
    // canvas matches at that moment, so a canvas the app replaces still counts.
    watch: [],
  });

  // ---- presents
  const kindOf = (canvas) =>
    canvas ? (P.watch.find((selector) => canvas.matches(selector)) ?? null) : null;
  const drawImage0 = CanvasRenderingContext2D.prototype.drawImage;
  CanvasRenderingContext2D.prototype.drawImage = function (image) {
    if (typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap) {
      const t = now();
      const w = image.width;
      const h = image.height;
      const result = drawImage0.apply(this, arguments);
      P.presents.push({ t, d: now() - t, w, h, k: kindOf(this.canvas) });
      return result;
    }
    return drawImage0.apply(this, arguments);
  };
  if (typeof ImageBitmapRenderingContext !== 'undefined') {
    const transfer0 = ImageBitmapRenderingContext.prototype.transferFromImageBitmap;
    ImageBitmapRenderingContext.prototype.transferFromImageBitmap = function (bitmap) {
      const t = now();
      const w = bitmap?.width;
      const h = bitmap?.height;
      const result = transfer0.call(this, bitmap);
      P.presents.push({ t, d: now() - t, w, h, k: kindOf(this.canvas) });
      return result;
    };
  }
  /** Presents on canvases matching `selector` (one of `P.watch`), after `since`. */
  P.presentsOn = (selector, since = 0) => P.presents.filter((p) => p.k === selector && p.t > since);
  /** When a watched canvas was last presented to (0 for never). */
  P.lastPresent = () => {
    for (let i = P.presents.length - 1; i >= 0; i--)
      if (P.presents[i].k !== null) return P.presents[i].t;
    return 0;
  };

  // ---- redraws of 2D overlays: a clear of a canvas the driver names, while it watches
  P.overlayDraws = [];
  const clearRect0 = CanvasRenderingContext2D.prototype.clearRect;
  /**
   * Count each clear of the 2D canvases matching the named selectors (`{ near:
   * 'canvas[…]' }`), on `overlayDraws` as `{ t, k: name }`: every redraw of the
   * Rotate tool's rings clears its canvas first (`TurnRings.tsx`,
   * `FoldRotateRings.tsx` before it moved). Null
   * takes the wrapper off again.
   */
  P.watchOverlays = (named) => {
    const entries = named ? Object.entries(named) : [];
    if (!entries.length) {
      CanvasRenderingContext2D.prototype.clearRect = clearRect0;
      return;
    }
    CanvasRenderingContext2D.prototype.clearRect = function () {
      const canvas = this.canvas;
      if (canvas instanceof HTMLCanvasElement)
        for (const [name, selector] of entries)
          if (canvas.matches(selector)) {
            P.overlayDraws.push({ t: now(), k: name });
            break;
          }
      return clearRect0.apply(this, arguments);
    };
  };

  // ---- timers a busy main thread cannot hold up: a dedicated worker's
  const Worker0 = window.Worker;
  const blobWorker = (source) =>
    new Worker0(URL.createObjectURL(new Blob([source], { type: 'text/javascript' })));
  P.ticker = (intervalMs) =>
    blobWorker(
      `let id = null; onmessage = (e) => { if (e.data === 'stop') { clearInterval(id); close(); return; } id = setInterval(() => postMessage(0), ${intervalMs}); };`
    );
  const sleeper = blobWorker(
    'onmessage = (e) => setTimeout(() => postMessage(e.data.id), e.data.ms);'
  );
  let sleepId = 0;
  const sleeps = new Map();
  sleeper.onmessage = (e) => {
    sleeps.get(e.data)?.();
    sleeps.delete(e.data);
  };
  P.sleep = (ms) =>
    new Promise((resolve) => {
      const id = ++sleepId;
      sleeps.set(id, resolve);
      sleeper.postMessage({ id, ms });
    });

  // ---- main-thread blocks: arrivals of a 4 ms ticker; a gap is the thread busy
  const TICK_MS = 4;
  const lag = P.ticker(TICK_MS);
  lag.onmessage = () => P.ticks.push(now());
  lag.postMessage('start');
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) P.longtasks.push({ s: e.startTime, d: e.duration });
    }).observe({ type: 'longtask', buffered: true });
    P.hasLongtask = true;
  } catch {
    P.hasLongtask = false;
  }
  /** Gaps between ticks in [t0, t1] longer than `over` ms past the tick, as [start, ms]: when the thread was busy, and for how long. */
  P.blocks = (t0, t1, over = 3 * TICK_MS) => {
    const out = [];
    // The first tick at or after t0, by bisection: the list grows by 250 a second.
    let lo = 0;
    let hi = P.ticks.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (P.ticks[mid] < t0) lo = mid + 1;
      else hi = mid;
    }
    let i = lo;
    let last = i > 0 ? Math.max(P.ticks[i - 1], t0) : t0;
    for (; i < P.ticks.length && P.ticks[i] <= t1; i++) {
      const gap = P.ticks[i] - last - TICK_MS;
      if (gap > over) out.push([last, gap]);
      last = P.ticks[i];
    }
    return out;
  };

  // ---- the simulator worker: its frames come from gl-shim.js on the channel
  const channel = new BroadcastChannel('perf3d-gl');
  channel.onmessage = (e) => {
    const d = e.data;
    // `t` is the frame's end on the worker's clock, `rt` its arrival on this one (see `measure`).
    if (d?.kind === 'frame') P.wframes.push({ ...d, t: d.at - performance.timeOrigin, rt: now() });
    else if (d?.kind === 'gpu') P.gpuBySeq.set(d.seq, d.gpuMs);
    else if (d?.kind === 'info') P.winfo.push(d);
    else if (d?.kind === 'set-done') P.shimMode = d.value;
  };
  /** Set the shim's switches in every simulator worker: { all, byName, timer, skip, sync, controlGroup }. */
  P.setShim = (value) => channel.postMessage({ kind: 'set', value });
  // Started as the app starts it; only kept, so `getPerfStats` can be asked on its port.
  function KeptWorker(url, options) {
    const worker = new Worker0(url, options);
    const href = url instanceof URL ? url.href : String(url);
    if (/simulatorWorker/.test(href)) P.workers.push({ worker, href, at: now() });
    return worker;
  }
  KeptWorker.prototype = Worker0.prototype;
  window.Worker = KeptWorker;

  /** The simulator's `getPerfStats()` (read and reset), on the newest simulator worker. */
  let callId = 0;
  P.workerStats = () => {
    const entry = P.workers.at(-1);
    if (!entry) return Promise.resolve(null);
    const id = `perf3d-${++callId}`;
    return new Promise((resolve) => {
      const timeout = setTimeout(() => {
        entry.worker.removeEventListener('message', onMessage);
        resolve(null);
      }, 10_000);
      function onMessage(e) {
        if (e.data?.id !== id) return;
        clearTimeout(timeout);
        entry.worker.removeEventListener('message', onMessage);
        resolve(e.data.type === 'RAW' ? e.data.value : null);
      }
      entry.worker.addEventListener('message', onMessage);
      entry.worker.postMessage({ id, type: 'APPLY', path: ['getPerfStats'], argumentList: [] });
    });
  };

  // ---- statistics
  const r1 = (x) => (x === null || x === undefined ? null : Math.round(x * 10) / 10);
  const pct = (sorted, p) =>
    sorted.length
      ? sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))]
      : null;
  P.stat = (xs) => {
    const v = xs.filter((x) => typeof x === 'number' && Number.isFinite(x));
    if (!v.length) return { n: 0 };
    const s = [...v].sort((a, b) => a - b);
    return {
      n: v.length,
      p50: r1(pct(s, 0.5)),
      p95: r1(pct(s, 0.95)),
      max: r1(s.at(-1)),
      mean: r1(v.reduce((a, b) => a + b, 0) / v.length),
    };
  };
  const gaps = (ts) => ts.slice(1).map((t, i) => t - ts[i]);

  // ---- input, paced by a worker ticker
  const pointer = {
    pointerId: 1,
    pointerType: 'mouse',
    isPrimary: true,
    bubbles: true,
    cancelable: true,
    composed: true,
    view: window,
  };
  const fire = (el, type, x, y, extra) => {
    const t = now();
    el.dispatchEvent(new PointerEvent(type, { ...pointer, clientX: x, clientY: y, ...extra }));
    return now() - t;
  };
  P.element = (selector) => {
    const el = document.querySelector(selector);
    if (!el) throw new Error(`no element ${selector}`);
    return el;
  };
  /**
   * A drag at `hz` along a Lissajous path about `at` (default the element's
   * centre) for `ms`: button 0 orbits a 3D step, button 1 with buttons 4 pans;
   * `hover` moves with no button. `pauseAt`/`pauseMs` hold the pointer still,
   * button down, partway through. `shiftKey` holds Shift through it, which
   * makes a drag in Pose's 3D view a roll.
   */
  P.drag = async ({
    selector,
    ms = 3000,
    hz = 120,
    ampX = 120,
    ampY = 40,
    periodX = 1800,
    periodY = 2600,
    button = 0,
    buttons = 1,
    hover = false,
    at = null,
    pauseAt = null,
    pauseMs = 0,
    shiftKey = false,
  }) => {
    const el = P.element(selector);
    const r = el.getBoundingClientRect();
    const cx = at ? at[0] : r.left + r.width / 2;
    const cy = at ? at[1] : r.top + r.height / 2;
    const costs = [];
    const tDown = now();
    if (!hover) fire(el, 'pointerdown', cx, cy, { button, buttons, shiftKey });
    const t0 = now();
    let x = cx;
    let y = cy;
    let paused = 0;
    const ticker = P.ticker(1000 / hz);
    await new Promise((resolve) => {
      ticker.onmessage = () => {
        const elapsed = now() - t0;
        if (elapsed >= ms + pauseMs) {
          ticker.postMessage('stop');
          resolve();
          return;
        }
        if (pauseAt !== null && elapsed >= pauseAt && elapsed < pauseAt + pauseMs) {
          paused++;
          return;
        }
        const t = pauseAt !== null && elapsed >= pauseAt + pauseMs ? elapsed - pauseMs : elapsed;
        x = cx + ampX * Math.sin((2 * Math.PI * t) / periodX);
        y = cy + ampY * Math.sin((2 * Math.PI * t) / periodY);
        costs.push(
          fire(el, 'pointermove', x, y, { button: -1, buttons: hover ? 0 : buttons, shiftKey })
        );
      };
      ticker.postMessage('start');
    });
    const tUp = now();
    if (!hover) fire(el, 'pointerup', x, y, { button, buttons: 0, shiftKey });
    return { tDown, tUp, end: [x, y], moves: costs.length, paused, moveCost: P.stat(costs) };
  };
  /** A drag along exact points, one move every `stepMs`: the same camera every time. */
  P.dragPath = async ({ selector, points, stepMs = 8, button = 0, buttons = 1 }) => {
    const el = P.element(selector);
    const [x0, y0] = points[0];
    fire(el, 'pointerdown', x0, y0, { button, buttons });
    for (const [x, y] of points.slice(1)) {
      fire(el, 'pointermove', x, y, { button: -1, buttons });
      if (stepMs > 0) await P.sleep(stepMs);
    }
    const [x1, y1] = points.at(-1);
    fire(el, 'pointerup', x1, y1, { button, buttons: 0 });
    return { tUp: now() };
  };
  /** Wheel events at `hz` about the element's centre for `ms`, in and out every `periodMs` (ctrlKey: a pinch zoom). */
  P.wheel = async ({
    selector,
    ms = 3000,
    hz = 120,
    delta = 4,
    periodMs = 1000,
    ctrlKey = true,
  }) => {
    const el = P.element(selector);
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const costs = [];
    const t0 = now();
    const ticker = P.ticker(1000 / hz);
    await new Promise((resolve) => {
      ticker.onmessage = () => {
        const elapsed = now() - t0;
        if (elapsed >= ms) {
          ticker.postMessage('stop');
          resolve();
          return;
        }
        const dir = Math.sin((2 * Math.PI * elapsed) / periodMs) >= 0 ? 1 : -1;
        const t = now();
        el.dispatchEvent(
          new WheelEvent('wheel', {
            deltaY: dir * delta,
            deltaMode: 0,
            ctrlKey,
            clientX: cx,
            clientY: cy,
            bubbles: true,
            cancelable: true,
            composed: true,
            view: window,
          })
        );
        costs.push(now() - t);
      };
      ticker.postMessage('start');
    });
    return { tUp: now(), events: costs.length, eventCost: P.stat(costs) };
  };
  /** Hover moves (no button) at one point, nudged by a pixel each time. */
  P.hoverAt = (selector, [x, y], count = 1) => {
    const el = P.element(selector);
    for (let i = 0; i < count; i++)
      fire(el, 'pointermove', x + (i % 2), y, { button: -1, buttons: 0 });
    return now();
  };
  /** The smallest step `performance.now()` takes on this page, over up to 20 ms of reading it. */
  P.timerResolution = () => {
    let smallest = Infinity;
    const start = now();
    let last = start;
    while (last - start < 20) {
      const t = now();
      if (t > last) {
        smallest = Math.min(smallest, t - last);
        last = t;
      }
    }
    return smallest;
  };
  /**
   * Hover moves (no button) at fixed points, timed in batches. `classes` names
   * lists of client points. Each point first gets one move on its own, timed
   * alone (`first`): it lights what it lights, and whatever that costs once is
   * paid there. Then `rounds` times over, each point gets one untimed move, a
   * pause for anything it set going, and `moves` more back to back, timed
   * together (`rows`). A move where the last one was changes nothing on
   * screen, so a batch is the cost of a move itself: the app's hit test, and
   * whatever else a move does there.
   */
  P.hoverBatches = async ({ selector, classes, rounds = 5, moves = 50, pauseMs = 10 }) => {
    const el = P.element(selector);
    const move = (x, y) =>
      el.dispatchEvent(
        new PointerEvent('pointermove', {
          ...pointer,
          clientX: x,
          clientY: y,
          button: -1,
          buttons: 0,
        })
      );
    const first = [];
    for (const [cls, points] of Object.entries(classes))
      for (const [point, [x, y]] of points.entries()) {
        const t = now();
        move(x, y);
        first.push({ cls, point, ms: now() - t });
        await P.sleep(pauseMs);
      }
    const rows = [];
    for (let round = 0; round < rounds; round++)
      for (const [cls, points] of Object.entries(classes))
        for (const [point, [x, y]] of points.entries()) {
          move(x, y);
          await P.sleep(pauseMs);
          const t0 = now();
          for (let k = 0; k < moves; k++) move(x, y);
          rows.push({ cls, point, round, moves, ms: now() - t0 });
        }
    return { first, rows, timerResolutionMs: P.timerResolution() };
  };

  /**
   * One measured interaction: `run` (an async function returning `{ tUp }`,
   * when input stopped) then `tailMs` more. Returns the window's presents on
   * `canvas`, the worker's frames, the simulator's own stats, main-thread
   * blocks and long tasks, and the rAF cadence, during the input and after it;
   * with `overlays` (names given to `watchOverlays`), each one's redraws.
   */
  P.measure = async (name, run, { canvas = null, tailMs = 1500, overlays = null } = {}) => {
    await P.workerStats(); // read and reset
    const i0 = {
      presents: P.presents.length,
      longtasks: P.longtasks.length,
      wframes: P.wframes.length,
      overlays: P.overlayDraws.length,
    };
    const rafs = [];
    let recording = true;
    const loop = (ts) => {
      rafs.push(ts);
      if (recording) raf0(loop);
    };
    raf0(loop);
    await P.sleep(40);
    const t0 = now();
    const driven = (await run()) ?? {};
    const tUp = driven.tUp ?? now();
    await P.sleep(tailMs);
    const tStop = now();
    recording = false;
    await P.sleep(300); // late GPU timer answers and frame records
    const stats = await P.workerStats();
    const presents = P.presents.slice(i0.presents).filter((p) => canvas === null || p.k === canvas);
    const during = presents.filter((p) => p.t >= t0 && p.t <= tUp);
    const after = presents.filter((p) => p.t > tUp && p.t <= tStop);
    // The worker's frames on this page's clock. Its own clock (its time origin
    // plus its now) was at least 4.5 s off this page's in one Chromium run (its
    // page had waited 20 minutes before the drop): the records arrived and
    // every one fell outside the window. A record posts as its snapshot
    // resolves, so its arrival less its end and `snapMs` is that offset plus
    // the channel's latency; the median over the measurement is the shift.
    const arrived = P.wframes.slice(i0.wframes);
    const offsets = arrived.map((f) => f.rt - f.t - (f.snapMs ?? 0)).sort((a, b) => a - b);
    const skewMs = offsets.length ? offsets[offsets.length >> 1] : 0;
    const frames = arrived
      .map((f) => ({ ...f, t: f.t + skewMs }))
      .filter((f) => f.t >= t0 - 50 && f.t <= tStop);
    const rafDuring = rafs.filter((ts) => ts >= t0 && ts <= tUp);
    const blocksDuring = P.blocks(t0, tUp);
    const blocksAfter = P.blocks(tUp, tStop);
    const span = (tUp - t0) / 1000;
    const sum = (xs) => xs.reduce((a, b) => a + b, 0);
    const gpu = frames.map((f) => P.gpuBySeq.get(f.seq)).filter((v) => typeof v === 'number');
    const redraws = overlays
      ? Object.fromEntries(
          overlays.map((k) => {
            const ts = P.overlayDraws
              .slice(i0.overlays)
              .filter((o) => o.k === k)
              .map((o) => o.t);
            return [
              k,
              {
                during: ts.filter((t) => t >= t0 && t <= tUp).length,
                after: ts.filter((t) => t > tUp && t <= tStop).length,
              },
            ];
          })
        )
      : null;
    return {
      name,
      activeMs: Math.round(tUp - t0),
      ...(redraws ? { overlays: redraws } : {}),
      driver: Object.fromEntries(
        Object.entries(driven).filter(([k]) => !['tUp', 'tDown'].includes(k))
      ),
      present: {
        count: during.length,
        fps: r1(during.length / span),
        gapMs: P.stat(gaps(during.map((p) => p.t))),
        size: during[0] ? [during[0].w, during[0].h] : null,
        after: after.length,
        lastAfterUpMs: after.length ? r1(after.at(-1).t - tUp) : null,
      },
      worker: stats
        ? {
            renders: stats.renders,
            renderAvgMs: r1(stats.renderAvgMs),
            renderMaxMs: r1(stats.renderMaxMs),
            drawAvgMs: r1(stats.drawAvgMs),
            snapshotAvgMs: r1(stats.snapshotAvgMs),
            cameraCalls: stats.cameraCalls,
            canvas: stats.canvas,
            crop: stats.crop,
            windowMs: Math.round(stats.windowMs),
          }
        : null,
      frames: frames.length
        ? {
            n: frames.length,
            skewMs: r1(skewMs),
            during: frames.filter((f) => f.t <= tUp).length,
            issueMs: P.stat(frames.map((f) => f.issueMs)),
            draws: P.stat(frames.map((f) => f.draws)),
            clears: P.stat(frames.map((f) => f.clears)),
            calls: P.stat(frames.map((f) => f.calls)),
            tris: P.stat(frames.map((f) => f.tris)),
            skipped: P.stat(frames.map((f) => f.skipped)),
            syncMs: frames[0].syncMs === null ? null : P.stat(frames.map((f) => f.syncMs)),
            gpuMs: gpu.length ? P.stat(gpu) : null,
            mode: frames[0].mode,
          }
        : null,
      main: {
        rafGapMs: P.stat(gaps(rafDuring)),
        rafOver16_7: gaps(rafDuring).filter((g) => g > 16.7).length,
        blocksDuring: {
          n: blocksDuring.length,
          busyMs: Math.round(sum(blocksDuring.map((b) => b[1]))),
          longestMs: r1(Math.max(0, ...blocksDuring.map((b) => b[1]))),
          over50: blocksDuring.filter((b) => b[1] > 50).length,
        },
        blocksAfter: {
          n: blocksAfter.length,
          busyMs: Math.round(sum(blocksAfter.map((b) => b[1]))),
          longestMs: r1(Math.max(0, ...blocksAfter.map((b) => b[1]))),
          over50: blocksAfter
            .filter((b) => b[1] > 50)
            .map(([s, d]) => [Math.round(s - tUp), Math.round(d)]),
        },
        longtasks: P.hasLongtask
          ? P.longtasks
              .slice(i0.longtasks)
              .filter((e) => e.s + e.d >= t0 && e.s <= tStop)
              .map((e) => [Math.round(e.s - tUp), Math.round(e.d)])
          : null,
      },
    };
  };
})();
