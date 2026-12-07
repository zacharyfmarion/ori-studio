// The trace's busy time per thread (`trace.mjs`): arithmetic over a trace's
// events, so it is tested here rather than trusted from one real trace
// (`npm run test:scripts`).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coveredLength, traceBusy, traceSummary } from './trace.mjs';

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
