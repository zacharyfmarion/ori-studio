// The trace's busy time per thread (`trace.mjs`): arithmetic over a trace's
// events, so it is tested here rather than trusted from one real trace
// (`npm run test:scripts`).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coveredLength, traceBusy, traceKind, traceMainThread, traceSummary } from './trace.mjs';

test('covered length counts overlapping and nested intervals once', () => {
  assert.equal(coveredLength([]), 0);
  assert.equal(coveredLength([[0, 10]]), 10);
  assert.equal(
    coveredLength([
      [0, 10],
      [5, 15],
    ]),
    15
  );
  assert.equal(
    coveredLength([
      [0, 10],
      [2, 4],
    ]),
    10
  );
  assert.equal(
    coveredLength([
      [20, 30],
      [0, 10],
    ]),
    20
  );
  assert.equal(
    coveredLength([
      [0, 10],
      [10, 12],
    ]),
    12
  );
  assert.equal(
    coveredLength([
      [5, 5],
      [7, 6],
    ]),
    0
  );
});

const meta = (pid, tid, kind, name) => ({ ph: 'M', pid, tid, name: kind, args: { name } });
const task = (pid, tid, ts, dur, cat = 'toplevel') => ({
  ph: 'X',
  pid,
  tid,
  ts,
  dur,
  cat,
  name: 'ThreadControllerImpl::RunTask',
});

test('busy time is per thread, named from the metadata, clipped to the window', () => {
  const trace = {
    traceEvents: [
      meta(1, 0, 'process_name', 'GPU Process'),
      meta(1, 11, 'thread_name', 'CrGpuMain'),
      meta(2, 0, 'process_name', 'Renderer'),
      meta(2, 21, 'thread_name', 'DedicatedWorker thread'),
      meta(2, 22, 'thread_name', 'CrRendererMain'),
      // GPU main: 2 ms then 3 ms, with a nested task inside the first.
      task(1, 11, 1000, 2000),
      task(1, 11, 1500, 500),
      task(1, 11, 5000, 3000),
      // Worker: one 6 ms task, and one event of another category that does not count.
      task(2, 21, 1000, 6000),
      task(2, 21, 1000, 9000, 'gpu'),
      // Page main thread: 1 ms.
      task(2, 22, 7000, 1000),
    ],
  };
  const busy = traceBusy(trace);
  assert.equal(busy.windowMs, 7);
  assert.deepEqual(
    busy.rows.map((r) => [r.process, r.thread, r.busyMs]),
    [
      ['Renderer', 'DedicatedWorker thread', 6],
      ['GPU Process', 'CrGpuMain', 5],
      ['Renderer', 'CrRendererMain', 1],
    ]
  );
  const summary = traceSummary(busy);
  assert.equal(summary.gpuMain.busyMs, 5);
  assert.equal(summary.worker.busyMs, 6);
  assert.equal(summary.rendererMain.busyMs, 1);
  assert.equal(summary.compositor, null);
  // A window from 2 ms to 6 ms: the GPU main thread's 1 ms (2-3) and 1 ms (5-6), the worker's 4 ms.
  const windowed = traceBusy(trace, { from: 2000, to: 6000 });
  assert.equal(windowed.windowMs, 4);
  assert.equal(windowed.rows.find((r) => r.thread === 'CrGpuMain').busyMs, 2);
  assert.equal(windowed.rows.find((r) => r.thread === 'DedicatedWorker thread').busyMs, 4);
});

test('a trace event is given the kind of work its name says', () => {
  const kinds = {
    'GpuChannel::WaitForTokenInRange': 'gpu wait',
    'GPU backpressure via GL_COMMANDS_COMPLETED_CHROMIUM': 'gpu wait',
    'CanvasRenderingContext2D::FinalizeFrame': 'canvas',
    'SharedContextRateLimiter::Tick': 'canvas',
    'V8.GC_SCAVENGER_SCAVENGE': 'gc',
    UpdateLayoutTree: 'style',
    'Document::recalcStyle': 'style',
    Layout: 'layout',
    'LocalFrameView::performLayout': 'layout',
    'PaintArtifactCompositor::Update': 'compositing',
    'Blink.CompositingInputs.UpdateTime': 'compositing',
    'ProxyMain::BeginMainFrame': 'compositing',
    Paint: 'paint',
    'Blink.PrePaint.UpdateTime': 'paint',
    'RasterImplementation::RasterCHROMIUM': 'raster',
    'Decode Image': 'image',
    FunctionCall: 'script',
    'v8.callFunction': 'script',
    'ThreadControllerImpl::RunTask': 'task',
    ParseHTML: 'other',
  };
  for (const [name, kind] of Object.entries(kinds)) assert.equal(traceKind(name), kind, name);
});

/** An `X` event on a thread, µs. */
const span = (pid, tid, name, ts, dur, args, cat = 'devtools.timeline') => ({
  ph: 'X',
  pid,
  tid,
  ts,
  dur,
  cat,
  name,
  ...(args ? { args } : {}),
});
const move = (ts, dur) => span(2, 22, 'EventDispatch', ts, dur, { data: { type: 'pointermove' } });

/**
 * A drag on the page's main thread (2:22): a pointer move whose script forces a
 * style recalculation and whose canvas flush waits 3.8 ms on the GPU process; a
 * worker's frame whose message flushes a canvas; the page's frame; a last move.
 * The worker (2:21) waits 3 ms too.
 */
const DRAG = {
  traceEvents: [
    meta(1, 0, 'process_name', 'GPU Process'),
    meta(1, 11, 'thread_name', 'CrGpuMain'),
    meta(2, 0, 'process_name', 'Renderer'),
    meta(2, 21, 'thread_name', 'DedicatedWorker thread'),
    meta(2, 22, 'thread_name', 'CrRendererMain'),
    span(2, 22, 'RunTask', 1000, 5000),
    span(2, 22, 'ThreadControllerImpl::RunTask', 1000, 1000, null, 'toplevel'),
    move(1100, 800),
    span(2, 22, 'FunctionCall', 1200, 600, {
      data: { functionName: 'onMove', url: 'https://x/app.js', lineNumber: 10, columnNumber: 5 },
    }),
    span(2, 22, 'UpdateLayoutTree', 1300, 200),
    span(2, 22, 'CanvasRenderingContext2D::FinalizeFrame', 2000, 4000, null, 'blink'),
    span(2, 22, 'GpuChannel::WaitForGetOffsetInRange', 2100, 3800, null, 'gpu'),
    span(2, 22, 'RunTask', 7000, 1000),
    span(2, 22, 'HandlePostMessage', 7100, 800),
    span(2, 22, 'CanvasRenderingContext2D::FinalizeFrame', 7500, 100, null, 'blink'),
    span(2, 22, 'RunTask', 9000, 1000),
    span(2, 22, 'ProxyMain::BeginMainFrame', 9100, 800, null, 'cc'),
    span(2, 22, 'UpdateLayoutTree', 9200, 100),
    span(2, 22, 'PaintArtifactCompositor::Update', 9300, 500, null, 'blink'),
    span(2, 22, 'RunTask', 11000, 500),
    move(11100, 300),
    span(2, 21, 'GpuChannel::WaitForGetOffsetInRange', 1000, 3000, null, 'gpu'),
    // The GPU process's own task, not a wait.
    task(1, 11, 1000, 9000),
  ],
};

test('the main thread’s drag: every self time once, by kind and by what ran the task', () => {
  const main = traceMainThread(DRAG, { from: 0, to: 20000, longMs: 4 });
  assert.deepEqual(
    [main.process, main.pid, main.tid, main.moves, main.windowMs],
    ['Renderer', 2, 22, 2, 20]
  );
  assert.equal(main.busyMs, 7.5);
  assert.deepEqual(Object.fromEntries(main.kinds), {
    'gpu wait': 3.8,
    script: 1.6,
    task: 0.8,
    compositing: 0.7,
    canvas: 0.3,
    style: 0.3,
  });
  const sum = main.kinds.reduce((total, [, ms]) => total + ms, 0);
  assert.equal(Math.round(sum * 10) / 10, main.busyMs);
  assert.deepEqual(
    main.tasks.map((row) => [row.run, row.tasks, row.ms, row.flushes, row.gpuWaitMs]),
    [
      ['event pointermove', 2, 5.5, 1, 3.8],
      ['message', 1, 1, 1, 0],
      ['frame', 1, 1, 0, 0],
    ]
  );
  assert.deepEqual(main.tasks[0].longest[0], ['GpuChannel::WaitForGetOffsetInRange', 3.8]);
  // Both flushes before the page's one frame.
  assert.deepEqual(main.flushes, { count: 2, frames: 1, mostBetweenFrames: 2 });
  // The move's recalculation, inside its script; not the frame's own.
  assert.deepEqual(main.forced, { count: 1, ms: 0.2, by: [['onMove app.js:10:5', 0.2]] });
  assert.deepEqual(
    main.gpuWaits.map((row) => [row.thread, row.waits, row.ms]),
    [
      ['CrRendererMain', 1, 3.8],
      ['DedicatedWorker thread', 1, 3],
    ]
  );
  assert.equal(main.longTasks.count, 1);
  assert.equal(main.longTasks.longest[0].ms, 5);
  assert.deepEqual(main.events[0], {
    name: 'GpuChannel::WaitForGetOffsetInRange',
    cat: 'gpu',
    selfMs: 3.8,
    totalMs: 3.8,
    count: 1,
  });
  assert.deepEqual(main.functions, []);
});

test('the main thread’s drag runs from its first pointer move to the end of its last, by default', () => {
  const main = traceMainThread(DRAG);
  // 1.1 ms to 11.4 ms.
  assert.equal(main.windowMs, 10.3);
  // The first move's task from 1.1 ms (4.9 ms of it), the last one's to 11.4 ms (0.4 ms).
  assert.equal(main.tasks.find((row) => row.run === 'event pointermove').ms, 5.3);
  assert.equal(
    traceMainThread({ traceEvents: [meta(2, 22, 'thread_name', 'CrRendererMain')] }),
    null
  );
});
