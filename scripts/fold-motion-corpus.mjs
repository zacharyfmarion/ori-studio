#!/usr/bin/env node
/**
 * How a video moves the paper, across a corpus
 * (`implementation-plans/fold-video-export.md`). Every Fold sequence is folded
 * as opening its file folds it, every branch of it, and the engine is asked how
 * each step's paper moves, as the video's window asks
 * (`fold/engine/foldEngineMotionCalls.ts`). It counts, by kind of step, how many
 * move and why the rest jump to where they land, and how long an answer and a
 * whole sequence take. By hand, locally, never in CI, and it keeps no goldens:
 * to see what a change to the engine does, run it on both builds and name the
 * first run's rows in `--before`.
 *
 * One JSON line per step goes to `<out>/rows.jsonl`: `file`, from the folder
 * named, `sequence` and `step`, by their ids; `op`, its kind; `cut`, why its
 * paper jumps, the first reason among its folds (`null` when all of them move);
 * `panels`, how many its largest paper has (0 when it only turns the model);
 * and `ms`. A file, a sequence or a step that throws is a row with an `error`.
 *
 * The summary holds counts only: it names no file, and only it goes into a PR
 * (`tests/corpus/README.md`). `--before` also writes `<out>/changes.jsonl`,
 * which names the steps whose answer changed.
 *
 *   PATH=$HOME/.nvm/versions/node/v22.14.0/bin:$PATH
 *   node scripts/fold-motion-corpus.mjs [--out dir] [--before rows.jsonl] [--jobs n] [--only substring] [--sample k] <paths...>
 *
 * `--out` moves the output from `artifacts/fold-motion-corpus/` (gitignored).
 * `--jobs` is how many files are read at once (the CPU count less two), `--only`
 * keeps the files whose name holds the substring, and `--sample k` every k-th.
 * The exit code is 1 when anything threw.
 */
import { performance } from 'node:perf_hooks';
import { changesBetween, counts, linesBy, runCorpus, share, spread, totals } from './corpusRun.mjs';

/** The app modules a run calls. */
const ENTRY = `
export { createFoldReplayer } from './apps/web/src/fold/document/foldReplay';
export { createFoldEngineMotionCalls } from './apps/web/src/fold/engine/foldEngineMotionCalls';
export { foldInsertBridge, openedFoldSequences } from './apps/web/src/fold/rebase/foldRebase.fixtures';
export { foldVideoPace } from './apps/web/src/fold/video/foldVideoPace';
`;

/** What a step's `cut` reads as in the summary when nothing jumps. */
const MOVES = 'moves';

// ---------------------------------------------------------------------------
// The rows of a file, on a thread

async function readFile(text, { app, file, rows, tried }) {
  for (const { document } of app.openedFoldSequences(text)) {
    const where = { file, sequence: document.id };
    await tried(where, async () => {
      const raw = new app.oristudio_fold_wasm.FoldEngine();
      const { calls, port } = app.foldInsertBridge(raw);
      const motion = app.createFoldEngineMotionCalls(raw, calls.foldsMade);
      const folded = await app
        .createFoldReplayer(port)
        .run({ loadId: 1, sequence: document, activeChild: {} });
      for (const { id, op } of document.steps) {
        const state = folded?.steps.get(id)?.state ?? null;
        if (state === null) continue;
        await tried({ ...where, step: id, op: op.kind }, () => {
          const started = performance.now();
          const legs = motion.motion(state);
          const paced = app.foldVideoPace(op).length;
          if (legs.length !== paced)
            throw new Error(`${legs.length} folds move, and the video has time for ${paced}`);
          rows.push({
            ...where,
            step: id,
            op: op.kind,
            cut: legs.find((leg) => leg.cut)?.cut ?? null,
            panels: Math.max(...legs.map(({ paper }) => (paper?.ring_start.length ?? 1) - 1)),
            ms: Number((performance.now() - started).toFixed(2)),
          });
        });
      }
      raw.free();
    });
  }
}

const keyOf = ({ file, sequence = '', step = '' }) => `${file}\n${sequence}\n${step}`;
const answerOf = ({ cut, error }) => (error ? 'error' : (cut ?? MOVES));

// ---------------------------------------------------------------------------
// The summary: counts only, from the rows (pure, and tested)

export function summaryLines(rows) {
  const asked = rows.filter((row) => !row.error);
  const folds = asked.filter((row) => row.panels > 0);
  const moving = folds.filter((row) => row.cut === null);
  const sequenceOf = ({ file, sequence }) => keyOf({ file, sequence });
  return [
    `${asked.length} steps, ${rows.length - asked.length} errors`,
    share(moving.length, folds.length, 'that fold paper move'),
    ...linesBy(
      asked,
      (row) => row.op,
      (of) => counts(of, answerOf)
    ),
    `ms a step: ${spread(asked.map((row) => row.ms))}`,
    `ms a sequence: ${spread(totals(asked, sequenceOf, (row) => row.ms))}`,
  ];
}

/** The steps both runs asked about whose answers differ, with what the first one said. */
export const changedRows = (before, after) => changesBetween(before, after, { keyOf, answerOf });

export function changeLines(changes) {
  const change = (row) => `${row.before} -> ${answerOf(row)}`;
  return [
    `${changes.length} steps changed`,
    ...linesBy(
      changes,
      (row) => row.op ?? 'file',
      (of) => counts(of, change)
    ),
  ];
}

await runCorpus(import.meta.url, {
  entry: ENTRY,
  wasm: ['oristudio_fold_wasm'],
  readFile,
  sortKey: keyOf,
  summaryLines,
  changedRows,
  changeLines,
});
