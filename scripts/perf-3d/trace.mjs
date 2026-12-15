// What each thread of a Chrome trace was busy with: the time its top-level
// tasks covered (the `toplevel` category, which every Chromium thread's task
// runner emits), by process and thread. browser.mjs's `trace` phase records
// one orbit with it, to set the GPU process's busy time against the
// simulator worker's: in Chromium every WebGL call the worker issues is
// executed again by the GPU process's main thread, so a frame can be bound by
// either one.
//
// `traceMainThread` reads the `rings` phase's traces (`--trace-rings`) further:
// where the page's main thread spent a drag, by kind of work and by what ran
// each task.
//
//   node scripts/perf-3d/trace.mjs <trace.json>   # prints the busiest threads, and the main thread's drag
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
 *
 * `toplevel` misses what the page's main thread does after a task, in the
 * task observers: a 2D canvas's flush to the GPU process, and any wait on it.
 * `traceMainThread` counts those.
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

/**
 * The categories of the `rings` phase's traces (browser.mjs, `--trace-rings`):
 * besides `toplevel`, what DevTools' Performance panel records (script, style,
 * layout, paint, GC, with the stacks of forced layouts and a CPU profile), and
 * the compositor's, the GPU client's and IPC's own, which say what a task on
 * the page's main thread waited for.
 */
export const RINGS_TRACE_CATEGORIES = Object.freeze([
  'toplevel',
  '__metadata',
  'devtools.timeline',
  'disabled-by-default-devtools.timeline',
  'disabled-by-default-devtools.timeline.frame',
  'disabled-by-default-devtools.timeline.stack',
  'v8',
  'v8.execute',
  'disabled-by-default-v8.cpu_profiler',
  'blink',
  'blink.user_timing',
  'cc',
  'gpu',
  'viz',
  'ipc',
  'mojom',
  'renderer.scheduler',
]);

/**
 * The kind of work a trace event's name says it is, first match wins; any
 * other name is `other`. A wait on the GPU process comes first: it runs
 * inside a 2D canvas's flush (`canvas`), which runs at the end of a task,
 * after its script.
 */
export const TRACE_KINDS = Object.freeze([
  ['gpu wait', /^GpuChannel::WaitFor|^GPU backpressure|^CommandBufferHelper::Wait|::Finish$/],
  ['canvas', /Canvas|FinalizeFrame|SharedContextRateLimiter/],
  ['gc', /^(V8\.GC|MinorGC|MajorGC|BlinkGC|CppGC)/],
  ['style', /^UpdateLayoutTree$|[Rr]ecalcStyle|[Uu]pdateStyle|ParseAuthorStyleSheet/],
  ['layout', /^Layout$|performLayout|LocalFrameView::layout|UpdateLayout$/],
  ['image', /Decode|ImageUpload/],
  ['raster', /Raster/],
  [
    'compositing',
    /PaintArtifactCompositor|Composit|LayerTreeHost|^Commit$|UpdateLayers|BeginMainFrame/,
  ],
  ['paint', /^Paint$|PrePaint|^Blink\.Paint|^Paint::/],
  [
    'script',
    /^(FunctionCall|EventDispatch|RunMicrotasks|TimerFire|FireAnimationFrame|EvaluateScript|HandlePostMessage)$|^v8\.|^V8\.|SerializedScriptValue/,
  ],
  ['task', /RunTask|Scheduler|SimpleWatcher|[Mm]ojo|ThreadController/],
]);

export function traceKind(name) {
  for (const [kind, pattern] of TRACE_KINDS) if (pattern.test(name)) return kind;
  return 'other';
}

/** A thread's events as intervals ([s, e] in µs), `X` events and `B`/`E` pairs, sorted for nesting. */
function threadIntervals(events, pid, tid) {
  const intervals = [];
  const open = [];
  const mine = events
    .filter((e) => e.pid === pid && e.tid === tid && (e.ph === 'X' || e.ph === 'B' || e.ph === 'E'))
    .sort((a, b) => a.ts - b.ts);
  for (const e of mine) {
    if (e.ph === 'X') {
      if (typeof e.dur === 'number')
        intervals.push({ name: e.name, cat: e.cat ?? '', s: e.ts, e: e.ts + e.dur, args: e.args });
    } else if (e.ph === 'B') open.push(e);
    else
      for (let i = open.length - 1; i >= 0; i--)
        if (!e.name || open[i].name === e.name) {
          const b = open.splice(i, 1)[0];
          intervals.push({ name: b.name, cat: b.cat ?? '', s: b.ts, e: e.ts, args: b.args });
          break;
        }
  }
  // Outer first where two start together, so a child is always met after its parent.
  return intervals.sort((a, b) => a.s - b.s || b.e - a.e);
}

/**
 * Nest a thread's intervals: each one's `parent`, `depth` and outermost
 * ancestor (`task`, itself at depth 0), its time inside `[from, to]`
 * (`inside`) and its children's (`children`): its self time is the difference.
 */
function nest(intervals, from, to) {
  const clip = (s, e) => Math.max(0, Math.min(e, to) - Math.max(s, from));
  const stack = [];
  for (const iv of intervals) {
    while (stack.length && stack.at(-1).e <= iv.s) stack.pop();
    iv.parent = stack.at(-1) ?? null;
    iv.depth = stack.length;
    iv.task = iv.parent ? iv.parent.task : iv;
    iv.inside = clip(iv.s, iv.e);
    iv.children = 0;
    if (iv.parent)
      iv.parent.children += clip(Math.max(iv.s, iv.parent.s), Math.min(iv.e, iv.parent.e));
    stack.push(iv);
  }
  return intervals;
}

/**
 * The page's main thread: the `CrRendererMain` that dispatched the most
 * pointer moves (the drag's), with when its first move began and its last ended.
 */
function pageMainThread(events, threads) {
  const moves = new Map();
  for (const e of events)
    if (e.name === 'EventDispatch' && e.args?.data?.type === 'pointermove') {
      const key = `${e.pid}:${e.tid}`;
      if (!moves.has(key)) moves.set(key, []);
      moves.get(key).push([e.ts, e.ts + (e.dur ?? 0)]);
    }
  let best = null;
  for (const [key, list] of moves)
    if (/CrRendererMain/.test(threads.get(key) ?? '') && (!best || list.length > best[1].length))
      best = [key, list];
  if (!best) return null;
  const [pid, tid] = best[0].split(':').map(Number);
  const list = best[1].sort((a, b) => a[0] - b[0]);
  return {
    pid,
    tid,
    moves: list.length,
    firstMove: list[0][0],
    lastMoveEnd: Math.max(...list.map(([, end]) => end)),
  };
}

/** A call frame as `function file:line:column`, lines and columns from 1 (a CPU profile's count from 0). */
function frameName(frame, fromZero = false) {
  const script = frame?.url ? String(frame.url).split('/').pop() : '';
  const at = (n) => (typeof n === 'number' ? n + (fromZero ? 1 : 0) : '?');
  const where = script ? ` ${script}:${at(frame.lineNumber)}:${at(frame.columnNumber)}` : '';
  return `${frame?.functionName || '(anonymous)'}${where}`;
}

/**
 * The CPU profile of one thread (`disabled-by-default-v8.cpu_profiler`): its
 * samples' time inside `[from, to]`, by the function each sample was in, in
 * µs. A sample lasts until the next one.
 */
function profileSelfTimes(events, pid, tid, from, to) {
  const profiles = new Map();
  for (const e of events)
    if (e.name === 'Profile' && e.ph === 'P' && e.pid === pid && e.tid === tid)
      profiles.set(`${e.pid}:${e.id}`, {
        start: e.args?.data?.startTime ?? e.ts,
        nodes: new Map(),
        samples: [],
        deltas: [],
      });
  for (const e of events) {
    if (e.name !== 'ProfileChunk') continue;
    const profile = profiles.get(`${e.pid}:${e.id}`);
    if (!profile) continue;
    const data = e.args?.data ?? {};
    for (const node of data.cpuProfile?.nodes ?? []) profile.nodes.set(node.id, node);
    profile.samples.push(...(data.cpuProfile?.samples ?? []));
    profile.deltas.push(...(data.timeDeltas ?? []));
  }
  const self = new Map();
  for (const profile of profiles.values()) {
    let t = profile.start;
    for (let i = 0; i < profile.samples.length; i++) {
      t += profile.deltas[i] ?? 0;
      const next = t + (profile.deltas[i + 1] ?? 0);
      const inside = Math.max(0, Math.min(next, to) - Math.max(t, from));
      if (!inside) continue;
      const key = frameName(profile.nodes.get(profile.samples[i])?.callFrame, true);
      self.set(key, (self.get(key) ?? 0) + inside);
    }
  }
  return self;
}

/** Round µs to ms, one decimal. */
const ms1 = (us) => Math.round(us / 100) / 10;

/** Self time by key, as `[key, ms]` rows, longest first. */
const longestFirst = (map, top) =>
  [...map]
    .sort((a, b) => b[1] - a[1])
    .slice(0, top)
    .map(([key, us]) => [key, ms1(us)]);

const add = (map, key, us) => map.set(key, (map.get(key) ?? 0) + us);

/**
 * What ran a top-level task, from the events inside it: a DOM event (by its
 * type), a message (a worker's frame, the scheduler's), the page's frame, a
 * timer, other script, or none of these.
 */
function taskRunBy(inside) {
  const dispatch = inside.find((iv) => iv.name === 'EventDispatch');
  if (dispatch) return `event ${dispatch.args?.data?.type ?? '?'}`;
  if (inside.some((iv) => iv.name === 'HandlePostMessage')) return 'message';
  if (inside.some((iv) => /BeginMainFrame/.test(iv.name))) return 'frame';
  if (inside.some((iv) => iv.name === 'TimerFire')) return 'timer';
  if (inside.some((iv) => iv.name === 'FunctionCall')) return 'script';
  return 'other';
}

/**
 * Where the page's main thread spent a drag (`[from, to]`, by default from the
 * start of its first pointer move to the end of its last), every event's self
 * time counted once:
 *
 * - `kinds`: by the kind of work each event's name says ({@link TRACE_KINDS});
 * - `tasks`: by what ran each top-level task ({@link taskRunBy}), with the 2D
 *   canvas flushes in them (`flushes`), their waits on the GPU process, and
 *   what they spent longest on;
 * - `flushes`: 2D canvas flushes (`FinalizeFrame`), and the most between two
 *   of the page's frames (`BeginMainFrame`);
 * - `forced`: style and layout run inside script, by the script that forced
 *   them (the event's own stack, else the function it ran in);
 * - `gpuWaits`: every thread's time waiting on the GPU process, the page's
 *   main thread and the simulator's worker among them;
 * - `longTasks`: top-level tasks over `longMs`, with what each spent longest on;
 * - `events`: by event name; `functions`: script by function, from the CPU
 *   profile.
 */
export function traceMainThread(trace, { from = null, to = null, top = 30, longMs = 12 } = {}) {
  const events = Array.isArray(trace) ? trace : (trace.traceEvents ?? []);
  const { processes, threads } = names(events);
  const main = pageMainThread(events, threads);
  if (!main) return null;
  const start = from ?? main.firstMove;
  const end = to ?? main.lastMoveEnd;
  const intervals = nest(threadIntervals(events, main.pid, main.tid), start, end).filter(
    (iv) => iv.inside > 0
  );
  const kinds = new Map();
  const byName = new Map();
  const within = new Map();
  for (const iv of intervals) {
    const self = Math.max(0, iv.inside - iv.children);
    iv.kind = traceKind(iv.name);
    add(kinds, iv.kind, self);
    const key = `${iv.name} [${iv.cat}]`;
    const row = byName.get(key) ?? { name: iv.name, cat: iv.cat, selfUs: 0, totalUs: 0, count: 0 };
    row.selfUs += self;
    row.totalUs += iv.inside;
    row.count += 1;
    byName.set(key, row);
    if (iv.task !== iv) {
      if (!within.has(iv.task)) within.set(iv.task, []);
      within.get(iv.task).push(iv);
    }
  }
  const tasks = intervals.filter((iv) => iv.depth === 0);

  const byRun = new Map();
  for (const task of tasks) {
    const inside = within.get(task) ?? [];
    const run = taskRunBy(inside);
    const row = byRun.get(run) ?? { tasks: 0, us: 0, flushes: 0, waitUs: 0, spent: new Map() };
    row.tasks += 1;
    row.us += task.inside;
    for (const iv of [task, ...inside]) {
      const self = Math.max(0, iv.inside - iv.children);
      add(row.spent, iv.name, self);
      if (iv.kind === 'gpu wait') row.waitUs += self;
      if (/FinalizeFrame/.test(iv.name)) row.flushes += 1;
    }
    byRun.set(run, row);
  }

  const flushAt = intervals.filter((iv) => /FinalizeFrame/.test(iv.name)).map((iv) => iv.s);
  const isFrame = (iv) => Boolean(iv) && /BeginMainFrame/.test(iv.name);
  const frameAt = intervals.filter((iv) => isFrame(iv) && !isFrame(iv.parent));
  let mostBetween = 0;
  for (let i = 0, f = 0; i <= frameAt.length; i++) {
    const until = i < frameAt.length ? frameAt[i].s : Infinity;
    let n = 0;
    while (f < flushAt.length && flushAt[f] < until) {
      n++;
      f++;
    }
    mostBetween = Math.max(mostBetween, n);
  }

  const forcedBy = new Map();
  let forcedUs = 0;
  let forcedCount = 0;
  for (const iv of intervals) {
    if (iv.kind !== 'style' && iv.kind !== 'layout') continue;
    if (iv.parent && (iv.parent.kind === 'style' || iv.parent.kind === 'layout')) continue;
    let script = null;
    for (let up = iv.parent; up && !script; up = up.parent) if (up.kind === 'script') script = up;
    if (!script) continue;
    const stack = iv.args?.beginData?.stackTrace ?? iv.args?.data?.stackTrace ?? null;
    let caller = null;
    for (let up = iv.parent; up && !caller; up = up.parent)
      if (up.name === 'FunctionCall') caller = up.args?.data ?? null;
    const by = stack?.length
      ? frameName(stack[0])
      : caller
        ? frameName(caller)
        : script.name === 'EventDispatch'
          ? `event ${script.args?.data?.type ?? '?'}`
          : script.name;
    forcedCount += 1;
    forcedUs += iv.inside;
    add(forcedBy, by, iv.inside);
  }

  const waitsBy = new Map();
  for (const e of events)
    if (e.ph === 'X' && typeof e.dur === 'number' && traceKind(e.name) === 'gpu wait') {
      const s = Math.max(e.ts, start);
      const t = Math.min(e.ts + e.dur, end);
      if (t <= s) continue;
      const key = `${e.pid}:${e.tid}`;
      if (!waitsBy.has(key)) waitsBy.set(key, []);
      waitsBy.get(key).push([s, t]);
    }
  const gpuWaits = [...waitsBy]
    .map(([key, list]) => ({
      process: processes.get(Number(key.split(':')[0])) ?? key,
      thread: threads.get(key) ?? key,
      waits: list.length,
      ms: ms1(coveredLength(list)),
    }))
    .sort((a, b) => b.ms - a.ms);

  const longTasks = tasks
    .filter((task) => task.e - task.s > longMs * 1000)
    .map((task) => {
      const spent = new Map();
      for (const iv of [task, ...(within.get(task) ?? [])])
        add(spent, iv.name, Math.max(0, iv.e - iv.s - iv.children));
      return {
        atMs: ms1(task.s - start),
        ms: ms1(task.e - task.s),
        longest: longestFirst(spent, 4),
      };
    });

  return {
    process: processes.get(main.pid) ?? `pid ${main.pid}`,
    pid: main.pid,
    tid: main.tid,
    moves: main.moves,
    windowMs: ms1(end - start),
    busyMs: ms1(coveredLength(tasks.map((iv) => [Math.max(iv.s, start), Math.min(iv.e, end)]))),
    kinds: longestFirst(kinds, Infinity),
    tasks: [...byRun]
      .sort((a, b) => b[1].us - a[1].us)
      .map(([run, row]) => ({
        run,
        tasks: row.tasks,
        ms: ms1(row.us),
        flushes: row.flushes,
        gpuWaitMs: ms1(row.waitUs),
        longest: longestFirst(row.spent, 4),
      })),
    flushes: { count: flushAt.length, frames: frameAt.length, mostBetweenFrames: mostBetween },
    forced: { count: forcedCount, ms: ms1(forcedUs), by: longestFirst(forcedBy, 8) },
    gpuWaits,
    longTasks: {
      count: longTasks.length,
      longest: longTasks.sort((a, b) => b.ms - a.ms).slice(0, 8),
    },
    events: [...byName.values()]
      .sort((a, b) => b.selfUs - a.selfUs)
      .slice(0, top)
      .map(({ name, cat, selfUs, totalUs, count }) => ({
        name,
        cat,
        selfMs: ms1(selfUs),
        totalMs: ms1(totalUs),
        count,
      })),
    functions: longestFirst(profileSelfTimes(events, main.pid, main.tid, start, end), top),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { readFileSync } = await import('node:fs');
  const trace = JSON.parse(readFileSync(process.argv[2], 'utf8'));
  const busy = traceBusy(trace);
  console.log(`window ${busy.windowMs} ms`);
  for (const row of busy.rows.slice(0, 15))
    console.log(
      `${row.busyMs.toFixed(1).padStart(9)} ms  ${(row.busyShare * 100).toFixed(1).padStart(5)}%  ${row.process} / ${row.thread} (${row.tasks} tasks)`
    );
  console.log(JSON.stringify(traceSummary(busy), null, 1));
  const main = traceMainThread(trace);
  if (main) console.log(JSON.stringify(main, null, 1));
}
