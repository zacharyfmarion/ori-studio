// What each thread of a Chrome trace was busy with: the time its top-level
// tasks covered (the `toplevel` category, which every Chromium thread's task
// runner emits), by process and thread. browser.mjs's `trace` phase records
// one orbit with it, to set the GPU process's busy time against the
// simulator worker's: in Chromium every WebGL call the worker issues is
// executed again by the GPU process's main thread, so a frame can be bound by
// either one.
//
//   node scripts/perf-3d/trace.mjs <trace.json>   # prints the busiest threads
import { pathToFileURL } from 'node:url';

/** Process and thread names from the trace's metadata events. */
function names(events) {
  const processes = new Map();
  const threads = new Map();
  for (const e of events) {
    if (e.ph !== 'M') continue;
    if (e.name === 'process_name') processes.set(e.pid, e.args?.name ?? null);
    if (e.name === 'thread_name') threads.set(`${e.pid}:${e.tid}`, e.args?.name ?? null);
  }
  return { processes, threads };
}

/** The total length of a set of [start, end] intervals, overlaps counted once. */
export function coveredLength(intervals) {
  const sorted = intervals.filter(([s, e]) => e > s).sort((a, b) => a[0] - b[0]);
  let total = 0;
  let start = -Infinity;
  let end = -Infinity;
  for (const [s, e] of sorted) {
    if (s > end) {
      if (end > start) total += end - start;
      start = s;
      end = e;
    } else if (e > end) end = e;
  }
  if (end > start) total += end - start;
  return total;
}

/**
 * Busy time per thread over the trace (or over `[from, to]`, in the trace's
 * microseconds): the union of its complete (`X`) top-level task events,
 * clipped to the window, so a nested task is not counted twice. Rows are
 * sorted busiest first, in milliseconds, with the window's length.
 */
export function traceBusy(trace, { from = null, to = null, category = 'toplevel' } = {}) {
  const events = Array.isArray(trace) ? trace : (trace.traceEvents ?? []);
  const { processes, threads } = names(events);
  const tasks = events.filter(
    (e) =>
      e.ph === 'X' &&
      typeof e.dur === 'number' &&
      String(e.cat ?? '')
        .split(',')
        .includes(category)
  );
  const start = from ?? Math.min(...tasks.map((e) => e.ts));
  const end = to ?? Math.max(...tasks.map((e) => e.ts + e.dur));
  const byThread = new Map();
  for (const e of tasks) {
    const s = Math.max(e.ts, start);
    const t = Math.min(e.ts + e.dur, end);
    if (t <= s) continue;
    const key = `${e.pid}:${e.tid}`;
    if (!byThread.has(key)) byThread.set(key, { pid: e.pid, tid: e.tid, intervals: [], tasks: 0 });
    const row = byThread.get(key);
    row.intervals.push([s, t]);
    row.tasks++;
  }
  const windowMs = tasks.length ? (end - start) / 1000 : 0;
  const rows = [...byThread.values()]
    .map(({ pid, tid, intervals, tasks: n }) => {
      const busyMs = coveredLength(intervals) / 1000;
      return {
        process: processes.get(pid) ?? `pid ${pid}`,
        thread: threads.get(`${pid}:${tid}`) ?? `tid ${tid}`,
        pid,
        tid,
        tasks: n,
        busyMs: Math.round(busyMs * 10) / 10,
        busyShare: windowMs ? Math.round((busyMs / windowMs) * 1000) / 1000 : 0,
      };
    })
    .sort((a, b) => b.busyMs - a.busyMs);
  return { windowMs: Math.round(windowMs * 10) / 10, rows };
}

/**
 * The rows a run reports: the GPU process's main thread (where the WebGL calls
 * run in Chromium), the simulator's dedicated worker, the page's main thread
 * and the compositor, each the busiest thread of its kind.
 */
export function traceSummary(busy) {
  const first = (test) => busy.rows.find(test) ?? null;
  const pick = (row) =>
    row
      ? {
          process: row.process,
          thread: row.thread,
          busyMs: row.busyMs,
          busyShare: row.busyShare,
          tasks: row.tasks,
        }
      : null;
  return {
    windowMs: busy.windowMs,
    gpuMain: pick(first((r) => /gpu/i.test(r.process) && /CrGpuMain/.test(r.thread))),
    worker: pick(first((r) => /renderer/i.test(r.process) && /DedicatedWorker/i.test(r.thread))),
    rendererMain: pick(
      first((r) => /renderer/i.test(r.process) && /CrRendererMain/.test(r.thread))
    ),
    compositor: pick(first((r) => /VizCompositor/i.test(r.thread))),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { readFileSync } = await import('node:fs');
  const busy = traceBusy(JSON.parse(readFileSync(process.argv[2], 'utf8')));
  console.log(`window ${busy.windowMs} ms`);
  for (const row of busy.rows.slice(0, 15))
    console.log(
      `${row.busyMs.toFixed(1).padStart(9)} ms  ${(row.busyShare * 100).toFixed(1).padStart(5)}%  ${row.process} / ${row.thread} (${row.tasks} tasks)`
    );
  console.log(JSON.stringify(traceSummary(busy), null, 1));
}
