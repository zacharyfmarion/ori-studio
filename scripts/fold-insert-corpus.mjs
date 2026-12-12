#!/usr/bin/env node
/**
 * Insert across a corpus (`implementation-plans/fold-insert-step.md`,
 * "Corpus check (lane F)"): in every Fold sequence a precrease X, a repeat
 * of precreases, or a valley or a mountain fold (D8) is put in part way
 * along the path on screen, every step under it is folded again by
 * Insert's walk (`rebaseFoldSteps`), the document is written twice
 * (`insertFoldStep`) — every step kept as the walk folded it, but one the
 * file would not keep so (`foldInsertKeptWrite`), and as Insert anyway
 * writes it, the first step that no longer folds deleted with every step
 * after it (D9) — and each written document is replayed from scratch by the
 * app's replayer,
 * as opening the file does. The walk says, before anything is written, what
 * the first replay will say of each step; a step where it was wrong is a
 * mismatch. In the second, a step that was OK before the insert and is
 * Changed or Broken now, one that was Changed and is Broken now, or a step
 * Insert anyway deletes that is still there, is a D9 violation. There must
 * be neither. By hand, locally, never
 * in CI, and it keeps no goldens: every run asks again.
 *
 * Where X goes, on the path the project saved (the reader's active children;
 * the newest children in a sequence the reader is not on):
 *
 * - `sheet`: after the flat sheet, along the four whole lines the witness
 *   spike drew — both diagonals of the sheet and its two middles (`diag`,
 *   `anti`, `midV`, `midH`);
 * - `third` and `two_thirds`: after the path's step a third and two thirds
 *   of the way along, along whole lines through the middle of the folded
 *   model as the pane draws it at 0°, 45°, 90° and 135° (`line_0` …
 *   `line_135`), and one segment of the 45° line, from where it meets the
 *   paper's edge to the middle of its stretch (`segment_45`); each of them
 *   twice, through every layer and on the top flap at the line, which is
 *   the Precrease tool's default (`FOLD_TOP_FLAP`; `line_0_top` …
 *   `segment_45_top`); and after each of them a repeat of precreases
 *   (`repeat`), which goes in part way as a precrease does (D7): the
 *   precrease on screen, or the last one before it, repeated across the
 *   first axis it prepares on, where there is one;
 * - at every position, after those, a real fold (D8): a valley and a
 *   mountain fold through every layer along each whole line the precreases
 *   run along there (`diag_valley` … `midH_mountain` on the sheet,
 *   `line_0_valley` … `line_135_mountain` after a folded step). They run
 *   last, and the summary reads them under a heading of their own, so the
 *   precreases' and the repeats' lines read as they did before.
 *
 * Each precrease X is built as the Precrease tool builds it, a repeat as the
 * Repeat tool does, a valley or a mountain as its tool does along the same
 * line (`fold/rebase/foldRebase.fixtures.ts`), and folded through the
 * walk's port before the walk runs. On the sheet the top flap is the whole sheet, its
 * one flap, so the sheet's lines are creased through every layer only. A
 * position is skipped, and counted by reason, where Insert is not offered
 * (`append` at the path's tip, `locked` above a newer build's step), where
 * the step on screen did not land (`parent_unlanded`), where it is 3D
 * (`placed_parent`: the tool picks on a 3D state through its camera, which
 * this does not drive), or where a third and two thirds name the same step
 * (`same_step`).
 *
 * Per insert it also runs Repeat's relative test (`verifySameStep`) in shadow
 * on every step that landed both before and after, beside the comparison the
 * walk used. The summary keeps apart the steps the walk itself judged by
 * that test, which the shadow agrees with by construction. And it checks
 * that releasing every state the walk and the replays landed takes the
 * engine's live states back to where they were, with every state the old
 * replay holds still held.
 *
 * The app's modules run as they are: the fixtures module composes the
 * engine's calls (`createFoldEngineCalls`, `createFoldEngineCompoundCalls`,
 * `withFlatScenes`), the walk's and the replays' port over them
 * (`createFoldRebaseInProcess`), the project reader (`parseNativeProjectFile`,
 * `readFoldSequences`), the Precrease tool's builder and the end-to-end
 * test's mismatch list; this script bundles it with the walk, the replayer
 * and the relative test (esbuild), and runs the Fold wasm in worker threads.
 *
 * One JSON line per question goes to `<out>/rows.jsonl`, naming steps by
 * their ids and files from the folder named, with no geometry but a broken
 * step's stored choices:
 *
 * - `node`: a step under X. `file`, `sequence` (its id), `after`, `position`,
 *   `variant`, `step`; `op`, its kind; the walk's `outcome`, `before` (its
 *   status before the insert), `by`, `code`, `rebuilt`, `unkept` (the file
 *   would not keep it as it folded) and `placed`;
 *   `relative`, the shadow's outcome, code and ms; `ms`, the walk's time on
 *   the step; `faces`, its state's face count (its old state's where it no
 *   longer lands); `reseat`, where the re-seat ran, the points it moved, the
 *   edges it cut, the orders it refined, the points it left and whether it
 *   chose a stored opening again (a Repeat's entries are re-seated inside
 *   its record, which tells none of this);
 *   `repeat`, what the walk did with a Repeat (`record` or `rebuild`, and a
 *   refusal's code); `nested`, a Repeat holding a Repeat; `firstLeg`, a pleat
 *   that stores its first leg's completion; for a step the walk folded and
 *   the engine refused, `choices`, the choices it stores (sheet points), and
 *   for `choice_broken` `broken`, the engine's sub-cause (`brokenFields`);
 *   `mismatch`, what the walk predicted and what the replay said, where they
 *   part.
 * - `insert`: one insert. `tool`, the kind of X (`precrease`, `repeat`,
 *   `valley`, `mountain`, as a `node` and an insert's `error` row also say);
 *   `status` (`walked`, `unbuilt`, `x_refused`, `walk_refused`) and `code`;
 *   `ends`, what the session would do once the refold ended
 *   (`foldInsertNext`: `clean`, `review`, `failed` — "Insertion failed",
 *   Insert anyway deleting steps — with its `cause` and `deleted`, how many
 *   steps Insert anyway deletes, or `blocked`); `segments`, the creases and
 *   marks X made; `nodes`; `report`, the review's (whether a path step
 *   newly broke and its code, how many path steps differ, a stop at an
 *   Import CP, the branches off the path that break or differ);
 *   `mismatches`, each with its step, kind, what parted and both words;
 *   `violations`, each with its step, kind, what (`not_ok`, a step that
 *   was OK before and is Changed or Broken now; `broken`, one that was
 *   Changed before and is Broken now; `kept`, a step Insert anyway deletes
 *   that is still there) and its status now; `leak`, how many more
 *   states the engine held after it than before (below 0 when it let go of
 *   more than it landed); `freed`, how many of the old replay's states it no
 *   longer holds; `ms`, the walk's time. A walk refused where X can still be
 *   the last step ends `failed` too (`refused`): Insert anyway's write then
 *   makes X the last step, and is replayed and held to D9 as any other, X
 *   landing as it did and every step it keeps folding as it did.
 * - `skip`: a position skipped, and why; `sequence`: one skipped whole
 *   (`read_only`, or `sheet` when its sheet did not land); `error`: what
 *   threw, its numbers blanked, and the `sequence` it ended when it ended
 *   only one (the file's other sequences still run).
 *
 * Summary lines on stdout hold counts only, and so does the progress on
 * stderr: neither names a file. Inputs are `.osf` files or folders searched
 * for them, read in place and never copied, and no case is named in a
 * committed file (`tests/corpus/README.md`).
 *
 *   PATH=$HOME/.nvm/versions/node/v22.14.0/bin:$PATH
 *   node scripts/fold-insert-corpus.mjs [--out dir] [--jobs n] [--only substring] [--sample k] <paths...>
 *
 * `--out` moves the output from `artifacts/fold-insert-corpus/` (gitignored):
 * the rows, `summary.txt`, the bundle and the Fold wasm, copied aside so a
 * rebuild during the run changes nothing. `--jobs` (the CPU count less two)
 * runs that many files at once, each worker thread with a wasm of its own.
 * `--only` keeps the files whose name holds the substring, and `--sample k`
 * every k-th file in sorted order, for a quick run. The exit code is 1 when
 * any insert mismatched, broke D9's promise, held on to a state or let go of
 * one it did not land, or anything threw.
 */

import { cpSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { appendFile, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const WASM = 'apps/web/src/generated/oristudio-fold-wasm';

/** The app modules a run calls. */
const ENTRY = `
export { rebaseFoldSteps } from './apps/web/src/fold/document/foldRebase';
export {
  foldInsertDeletes,
  foldInsertTarget,
  insertFoldStep,
} from './apps/web/src/fold/document/foldSequenceEdits';
export { foldInsertNext } from './apps/web/src/fold/session/foldSessionInsert';
export { createFoldReplayer } from './apps/web/src/fold/document/foldReplay';
export { foldReaderActivePath, withFoldCursor } from './apps/web/src/fold/document/foldReaderState';
export { canonicalJson } from './apps/web/src/fold/document/foldDigest';
export { isLockedStep } from './apps/web/src/fold/document/foldSequenceDocument';
export { isPlacedFoldState } from './apps/web/src/fold/engine/foldEngineWire';
export { rebaseReseatIn } from './apps/web/src/fold/rebase/foldRebaseCalls';
export { verifySameStep } from './apps/web/src/fold/repeat/repeatVerification';
export { posesRepeatState } from './apps/web/src/fold/repeat/repeatState';
export { RepeatFailure } from './apps/web/src/fold/repeat/repeatGeometry';
export {
  foldInsertBridge,
  foldInsertDeleted,
  foldInsertKeptWrite,
  foldInsertMismatches,
  foldInsertViolations,
  openedFoldSequences,
  repeatOfPrecreases,
  stepAcross,
  stepThrough,
} from './apps/web/src/fold/rebase/foldRebase.fixtures';
`;

/** X's id: one no sequence holds. */
const X = 'fstep-insert-corpus-x';

/** After a folded step: the whole lines through the model's middle, and the segment. */
const ACROSS = [
  { variant: 'line_0', degrees: 0, extent: 'whole' },
  { variant: 'line_45', degrees: 45, extent: 'whole' },
  { variant: 'line_90', degrees: 90, extent: 'whole' },
  { variant: 'line_135', degrees: 135, extent: 'whole' },
  { variant: 'segment_45', degrees: 45, extent: 'segment' },
];

/**
 * The Xs after a folded step: each line and the segment through every layer,
 * then on the top flap at the line, the Precrease tool's default
 * (`FOLD_TOP_FLAP` in `fold/tools/foldToolState.ts`), named with `_top`.
 */
export const FOLDED_VARIANTS = [
  ...ACROSS.map((across) => ({ ...across, seed: 'every-layer' })),
  ...ACROSS.map((across) => ({ ...across, variant: `${across.variant}_top`, seed: 'top-flap' })),
];

/**
 * The X after a folded step that is a repeat of precreases, as the Repeat
 * tool builds one there (`implementation-plans/fold-insert-step.md`, D7):
 * the precrease on screen, or the last one before it, repeated across the
 * first axis it prepares on (`repeatOfPrecreases`).
 */
export const REPEAT_VARIANT = 'repeat';

/**
 * The real folds X can be since every step that adds one goes in part way
 * (`implementation-plans/fold-insert-step.md`, D8): a valley and a mountain
 * fold through every layer, each along every whole line a precrease X runs
 * along — the sheet's four and the four across a folded model — named with
 * `_valley` and `_mountain`. A fold along a segment of a line is no step.
 */
export const FOLD_TOOLS = ['valley', 'mountain'];

/** The real-fold Xs after a folded step: each whole line, through every layer, as each tool. */
export const FOLDED_FOLD_VARIANTS = FOLD_TOOLS.flatMap((tool) =>
  ACROSS.filter(({ extent }) => extent === 'whole').map((across) => ({
    ...across,
    variant: `${across.variant}_${tool}`,
    seed: 'every-layer',
    tool,
  }))
);

/** What an insert does once its refold has ended, as the session decides it (`foldInsertNext`), by the summary's words. */
const ENDS = { write: 'clean', review: 'review', fail: 'failed', block: 'blocked' };

/**
 * The buckets the summary counts the steps a failed insert's Insert anyway
 * deletes in: those `fold insert ended` sends them in (`deleted_bucket`,
 * `COUNT_BUCKETS` in `apps/web/src/analytics/events.ts`).
 */
export const DELETED_BUCKETS = [1, 5, 10, 20, 50, 100, 200, 500];

/** How the summary names each seed the variants after a folded step crease with. */
const SEEDS = [
  { seed: 'every-layer', label: 'through every layer' },
  { seed: 'top-flap', label: "on the top flap (the tool's default)" },
];

/** The time past which a step counts as slow in the summary. */
const SLOW_MS = 200;
/** The face counts the time per step is read in, each bucket below its bound. */
const FACE_BUCKETS = [
  { label: 'under 50', below: 50 },
  { label: '50-200', below: 200 },
  { label: '200-1000', below: 1000 },
  { label: '1000 and over', below: Infinity },
];

// ---------------------------------------------------------------------------
// What is asked, where: pure, and tested (`fold-insert-corpus.test.mjs`)

/**
 * Every `.osf` under `input`, sorted, each named from the folder named: as
 * repeat-before-after names them, so the two scripts' rows name a file
 * alike. That script keeps its copy private and runs when imported, so the
 * rule is written again here rather than shared.
 */
export function inventory(input) {
  const root = path.resolve(input);
  if (!statSync(root).isDirectory())
    return root.endsWith('.osf') ? [{ path: root, name: path.basename(root) }] : [];
  const found = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name)
    )) {
      const child = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(child);
      else if (entry.name.endsWith('.osf'))
        found.push({
          path: child,
          name: path.join(path.basename(root), path.relative(root, child)),
        });
    }
  };
  walk(root);
  return found;
}

/** The files a run reads, sorted by name: those whose name holds `only`, then every `sample`-th of them. */
export function chosenFiles(files, { only, sample = 1 }) {
  return [...files]
    .sort((a, b) => a.name.localeCompare(b.name))
    .filter((file) => only === undefined || file.name.includes(only))
    .filter((_, index) => index % sample === 0);
}

/**
 * Where X goes on a path of steps: after the sheet, and after the steps a
 * third and two thirds of the way along (the step at that share of the path,
 * rounded). A position with no step there, or the same step as the one
 * before it, is skipped.
 */
export function insertPositions(steps) {
  const at = (share) =>
    steps.length === 0 ? null : steps[Math.max(0, Math.round(steps.length * share) - 1)].id;
  const third = at(1 / 3);
  const twoThirds = at(2 / 3);
  return [
    { position: 'sheet', after: null },
    { position: 'third', after: third, ...(third === null ? { skip: 'no_step' } : {}) },
    {
      position: 'two_thirds',
      after: twoThirds,
      ...(twoThirds === null
        ? { skip: 'no_step' }
        : twoThirds === third
          ? { skip: 'same_step' }
          : {}),
    },
  ];
}

/**
 * The witness spike's four lines on the sheet: the diagonals of the box
 * around its outline (corner to corner on a square or a rectangle) and its
 * two middles, each through two points on the paper either side of the
 * box's middle, where two clicks would locate it.
 */
export function sheetLines(outline) {
  const xs = outline.map(([x]) => x);
  const ys = outline.map(([, y]) => y);
  const [left, right] = [Math.min(...xs), Math.max(...xs)];
  const [bottom, top] = [Math.min(...ys), Math.max(...ys)];
  const [width, height] = [right - left, top - bottom];
  const middle = [(left + right) / 2, (bottom + top) / 2];
  const through = ([dx, dy]) => {
    const k = (0.25 * Math.min(width, height)) / Math.hypot(dx, dy);
    return [
      [middle[0] - k * dx, middle[1] - k * dy],
      [middle[0] + k * dx, middle[1] + k * dy],
    ];
  };
  return [
    { variant: 'diag', through: through([width, height]) },
    { variant: 'anti', through: through([width, -height]) },
    { variant: 'midV', through: through([0, height]) },
    { variant: 'midH', through: through([width, 0]) },
  ];
}

// ---------------------------------------------------------------------------
// One file, in a worker thread

/**
 * Every row of one file: each sequence's inserts, or what threw. A file that
 * cannot be read ends there; a sequence that throws ends only itself, and the
 * file's other sequences still run.
 */
export async function fileRows(app, wasm, file) {
  const rows = [];
  const emit = (row) => rows.push({ kind: row.kind, file: file.name, ...row });
  let sequences;
  try {
    const text = await readFile(file.path, 'utf8');
    let ids = 0;
    sequences = app.openedFoldSequences(text, {
      newId: (prefix) => `${prefix}-insert-corpus-${++ids}`,
    });
  } catch (error) {
    emit({ kind: 'error', ...failure(error) });
    return rows;
  }
  for (const opened of sequences) {
    try {
      await sequenceRows(app, wasm, opened, emit);
    } catch (error) {
      emit({ kind: 'error', sequence: opened.document.id, ...failure(error) });
    }
  }
  return rows;
}

/** One sequence: replayed once, then every insert at every position, against that replay. */
async function sequenceRows(app, wasm, { document, reader, readOnly }, emit) {
  const sequence = document.id;
  if (readOnly) return emit({ kind: 'sequence', sequence, skipped: 'read_only' });
  const raw = new wasm.FoldEngine();
  const bridge = app.foldInsertBridge(raw);
  const replayer = app.createFoldReplayer(bridge.port);
  try {
    const old = await replayer.run({
      loadId: 1,
      sequence: document,
      activeChild: reader.activeChild,
    });
    if (!old?.done || old.sheet.state === null)
      return emit({ kind: 'sequence', sequence, skipped: 'sheet' });
    const steps = new Map(document.steps.map((step) => [step.id, step]));
    const oldStates = [
      ...new Set([old.sheet.state, ...[...old.steps.values()].map((replay) => replay.state)]),
    ].filter((state) => state !== null);
    const positions = insertPositions(app.foldReaderActivePath(document, reader));
    for (const { position, after, skip } of positions) {
      const where = { sequence, after, position };
      const target = skip ? null : app.foldInsertTarget(document, reader.activeChild, after);
      const parent = after === null ? old.sheet : old.steps.get(after);
      const reason =
        skip ??
        (target.status !== 'insert'
          ? target.status
          : parent?.state == null
            ? 'parent_unlanded'
            : after !== null && app.isPlacedFoldState(bridge.calls.summary(parent.state))
              ? 'placed_parent'
              : null);
      if (reason !== null) {
        emit({ kind: 'skip', ...where, reason });
        continue;
      }
      const job = {
        document,
        reader,
        old,
        oldStates,
        steps,
        where,
        before: target.before,
        parent: parent.state,
      };
      for (const variant of variantsAt(app, bridge, job)) {
        try {
          await insertRows(app, bridge, { ...job, variant }, emit);
        } catch (error) {
          emit({
            kind: 'error',
            ...where,
            variant: variant.variant,
            tool: variant.tool,
            ...failure(error),
          });
        }
      }
    }
  } finally {
    replayer.clear();
    await settled();
    raw.free();
  }
}

/**
 * The Xs at a position, each built on its parent when asked, and the tool
 * that builds it: on the sheet, the precreases, then the real folds along
 * the same lines; after a folded step, the precreases, a repeat of
 * precreases, where Repeat builds one, then the real folds. The real folds
 * come last, so the others run as they did before there were any.
 */
function variantsAt(app, { calls, flat }, { document, reader, old, where, parent }) {
  if (where.position === 'sheet') {
    const lines = sheetLines(calls.summary(parent).sheet);
    const along = (tool, through) =>
      app.stepThrough(flat, parent, { after: null, through, seed: 'every-layer' }, tool);
    return [
      ...lines.map(({ variant, through }) => ({
        variant,
        tool: 'precrease',
        build: () => along('precrease', through),
      })),
      ...FOLD_TOOLS.flatMap((tool) =>
        lines.map(({ variant, through }) => ({
          variant: `${variant}_${tool}`,
          tool,
          build: () => along(tool, through),
        }))
      ),
    ];
  }
  const across = ({ variant, degrees, extent, seed }, tool) => ({
    variant,
    tool,
    build: () => app.stepAcross(flat, parent, { degrees, extent, seed }, tool),
  });
  return [
    ...FOLDED_VARIANTS.map((variant) => across(variant, 'precrease')),
    {
      variant: REPEAT_VARIANT,
      tool: 'repeat',
      build: () => app.repeatOfPrecreases(flat, { document, reader, old, after: where.after }),
    },
    ...FOLDED_FOLD_VARIANTS.map((variant) => across(variant, variant.tool)),
  ];
}

/**
 * One insert: X built and folded, the walk, and the session's end of it
 * (`foldInsertNext`); the document written with every step kept, replayed
 * afresh and held to the walk's word, and written as Insert anyway writes
 * it, replayed afresh and held to D9; the shadow; and every state let go
 * again. The insert's row first, then each step's.
 */
async function insertRows(app, { calls, flat, port }, job, emit) {
  const { document, reader, old, oldStates, steps, where, before, parent, variant } = job;
  const head = { ...where, variant: variant.variant, tool: variant.tool };
  const built = variant.build();
  if (built.status !== 'built')
    return emit({ kind: 'insert', ...head, status: 'unbuilt', code: built.code });
  const x = { op: built.op, ...(built.choices ? { choices: built.choices } : {}) };
  const live = calls.live();
  const landed = await port.step(parent, x);
  if (!landed.landed)
    return emit({ kind: 'insert', ...head, status: 'x_refused', code: landed.code });
  // The step the session writes, X's landing its expect: what Insert anyway writes from (D9).
  const draft = { after: where.after, before, ...x, expect: landed.fingerprint };
  // What the session does once the refold has ended, as the row says it: failed, how many steps Insert anyway deletes.
  const endOf = (next) => ({
    ends: ENDS[next.next],
    ...(next.next === 'fail'
      ? {
          cause: next.cause,
          deleted: app.foldInsertDeletes(
            document,
            reader.activeChild,
            before,
            next.write.later.deletes
          ).count,
        }
      : {}),
  });
  const replayer = app.createFoldReplayer(port);
  /** `written` replayed from scratch, as opening the file does, the reader on X: every earlier replay let go first. */
  const replay = async (written, loadId) => {
    replayer.clear();
    const now = await replayer.run({
      loadId,
      sequence: written,
      activeChild: app.withFoldCursor(reader, written, X).activeChild,
    });
    if (!now?.done) throw new Error('the replay of the written document did not finish');
    return now;
  };
  /** The step's op kind before the insert, as a row names it. */
  const kindOf = (id) => {
    const stored = steps.get(id);
    return stored && !app.isLockedStep(stored) ? stored.op.kind : 'locked';
  };
  const violationRow = ({ what, id, now }) => ({ what, step: id, op: kindOf(id), now });

  const probe = probed(app, port, flat);
  const started = performance.now();
  let result;
  try {
    result = await app.rebaseFoldSteps(probe.port, {
      document,
      activeChild: reader.activeChild,
      after: where.after,
      before,
      inserted: { id: X, ...x, state: landed.state, fingerprint: landed.fingerprint },
      old,
      current: () => true,
      onProgress: probe.onProgress,
    });
  } catch (error) {
    // The walk let go of what it landed before rethrowing; X is the caller's.
    port.release(landed.state);
    throw error;
  }
  const ms = round(performance.now() - started);
  if (result.status !== 'done') {
    // A refused walk let go of its states itself; a stopped one hands them over.
    if (result.status === 'stopped') for (const state of result.owned) port.release(state);
    const next =
      result.status === 'refused' ? app.foldInsertNext(document, draft, result, X) : null;
    let checked = {};
    try {
      // Failed, Insert anyway makes X the last step, the steps after it deleted: held to D9 too.
      if (next?.next === 'fail') {
        const written = next.write.document;
        const deleted = app.foldInsertDeleted(document, next.write.later.deletes);
        const now = await replay(written, 2);
        // X lands as it did, and every step it keeps folds as it did: none of them is under X.
        const keptOld = {
          ...old,
          steps: new Map([...old.steps].filter(([id]) => !deleted.has(id))),
        };
        const mismatches = app.foldInsertMismatches({
          engine: flat,
          old: keptOld,
          walk: { nodes: new Map(), repins: new Map() },
          written,
          now,
          x: { id: X, fingerprint: landed.fingerprint },
        });
        const violations = app.foldInsertViolations({ old, deleted, written, now });
        checked = {
          mismatches: mismatches.map(mismatchRow),
          violations: violations.map(violationRow),
        };
      }
    } finally {
      replayer.clear();
      port.release(landed.state);
    }
    await settled();
    return emit({
      kind: 'insert',
      ...head,
      status: 'walk_refused',
      code: result.status === 'refused' ? result.code : result.status,
      ...(next ? endOf(next) : {}),
      ...checked,
      segments: probe.segments(),
      ...stateCounts(calls, live, oldStates),
      ms,
    });
  }

  const next = app.foldInsertNext(document, draft, result, X);
  // Every step kept, as the walk folded it: its word on each, a break included, is held to the
  // replay — but for a step the file would not keep as it folded, which goes with its word.
  const kept = app.foldInsertKeptWrite(document, result, X);
  const keptDocument = kept?.written ?? next.write.document;
  // As Insert anyway writes it, whatever the session would ask first: as the session hands it to the store.
  const accepted = app.insertFoldStep(document, draft, next.write.later, () => X);
  const acceptedDocument = accepted?.document ?? next.write.document;
  let mismatches;
  let violations;
  let nodes;
  try {
    const now = await replay(keptDocument, 2);
    mismatches = app.foldInsertMismatches({
      engine: flat,
      old,
      walk: { nodes: kept?.nodes ?? result.nodes, repins: result.repins },
      written: keptDocument,
      now,
      x: { id: X, fingerprint: landed.fingerprint },
    });
    // Each write is the one the walk said it would be: as the end-to-end test holds it.
    if (
      !kept ||
      !accepted ||
      app.canonicalJson(accepted.document) !== app.canonicalJson(next.write.document)
    )
      mismatches.push({
        what: 'written',
        id: X,
        kind: x.op.kind,
        expected: null,
        replayed: null,
      });
    nodes = nodeRows(app, {
      calls,
      flat,
      old,
      result,
      written: keptDocument,
      steps,
      head,
      probe,
      mismatches,
      parents: { old: parent, now: landed.state },
    });
    // Where Insert anyway deletes nothing it writes the same document: that replay answers for both.
    const acceptedNow =
      app.canonicalJson(acceptedDocument) === app.canonicalJson(keptDocument)
        ? now
        : await replay(acceptedDocument, 3);
    violations = app.foldInsertViolations({
      old,
      deleted: app.foldInsertDeleted(document, next.write.later.deletes),
      written: acceptedDocument,
      now: acceptedNow,
    });
  } finally {
    replayer.clear();
    for (const state of result.owned) port.release(state);
    port.release(landed.state);
  }
  await settled();
  const { report } = result;
  emit({
    kind: 'insert',
    ...head,
    status: 'walked',
    ...endOf(next),
    segments: probe.segments(),
    nodes: result.nodes.size,
    report: {
      broken: report.path.broken !== null,
      ...(report.path.broken ? { brokenCode: report.path.broken.code } : {}),
      differs: report.path.differs.length,
      unchecked: report.path.unchecked.length,
      stops: report.path.stopsAt !== null,
      offPathBroken: report.offPath.brokenBranches,
      offPathDiffers: report.offPath.differsBranches,
      offPathUnchecked: report.offPath.uncheckedBranches,
    },
    mismatches: mismatches.map(mismatchRow),
    violations: violations.map(violationRow),
    ...stateCounts(calls, live, oldStates),
    ms,
  });
  for (const row of nodes) emit(row);
}

/**
 * What an insert left of the engine's states, once its releases have reached
 * it: how many more it holds than the `live` it started with (`leak`), and
 * how many of the old replay's states it no longer holds (`freed`) — which a
 * forgotten release elsewhere in the same insert would hide from `leak`.
 */
export function stateCounts(calls, live, oldStates) {
  let freed = 0;
  for (const state of oldStates) {
    try {
      calls.summary(state);
    } catch (error) {
      if (error?.code !== 'unknown_state') throw error;
      freed += 1;
    }
  }
  return { leak: calls.live() - live, freed };
}

/**
 * The walk's port with a listener on it, the walk itself unchanged: the
 * comparison each step was judged by, what the re-seat did, what became of a
 * Repeat, how many creases and marks X made, and the time on each step —
 * from the end of X's own placement check (the walk's first comparison, the
 * only one with no parents) to the step's progress, then step to step.
 *
 * The port's re-seat answers with the op alone; what it moved, cut, refined
 * and left is asked again of the call the port makes (`rebaseReseatIn`, as
 * `foldRebaseInProcess.ts` calls it), and that time is kept out of the
 * step's.
 */
function probed(app, port, engine) {
  const info = new Map();
  let pending = {};
  let mark = performance.now();
  let aside = 0;
  let segments = null;
  return {
    info,
    segments: () => segments,
    onProgress: ({ node }) => {
      const at = performance.now();
      info.set(node.id, { ...pending, ms: at - mark - aside });
      pending = {};
      aside = 0;
      mark = at;
    },
    port: {
      ...port,
      inserted: async (state, op) => {
        const made = await port.inserted(state, op);
        segments = made.length;
        return made;
      },
      reseat: async (input) => {
        const reseated = await port.reseat(input);
        const started = performance.now();
        const { op, choices, inserted, oldParent, oldResult, newParent } = input;
        const told = app.rebaseReseatIn(engine, {
          op,
          ...(choices ? { choices } : {}),
          inserted,
          oldParent,
          oldResult,
          newParent,
        });
        pending.reseat = {
          moved: told.moved,
          cut: told.cut,
          refined: told.refined,
          left: told.left,
          reopened: told.reopened,
        };
        aside += performance.now() - started;
        return reseated;
      },
      compare: async (input) => {
        const comparison = await port.compare(input);
        if (input.newParent === null) mark = performance.now();
        else pending.compare = comparison;
        return comparison;
      },
      recordRepeat: async (input) => {
        const recorded = await port.recordRepeat(input);
        pending.repeat = repeatWord('record', recorded);
        return recorded;
      },
      rebuildRepeat: async (input) => {
        const rebuilt = await port.rebuildRepeat(input);
        pending.repeat = repeatWord('rebuild', rebuilt);
        return rebuilt;
      },
    },
  };
}

const repeatWord = (walk, answer) => ({
  walk,
  ...(answer.status === 'refused' ? { code: answer.code } : {}),
});

/** Each step under X as a row, with the shadow run where it landed both before and after. */
function nodeRows(app, input) {
  const { calls, flat, old, result, written, steps, head, probe, mismatches, parents } = input;
  const reads = new Map();
  const read = (state) => {
    if (!reads.has(state)) reads.set(state, app.posesRepeatState(flat.poses(state)));
    return reads.get(state);
  };
  const parentOf = new Map(written.steps.map((step) => [step.id, step.parent]));
  const writtenSteps = new Map(written.steps.map((step) => [step.id, step]));
  const parted = new Map();
  for (const mismatch of mismatches)
    if (result.nodes.has(mismatch.id)) parted.set(mismatch.id, mismatchRow(mismatch));
  // A step's parents as the walk judged it: X's for the step X went in before.
  const oldStateOf = (id) =>
    id === X ? parents.old : id === null ? null : (old.steps.get(id)?.state ?? null);
  const newStateOf = (id) =>
    id === X ? parents.now : id === null ? null : (result.nodes.get(id)?.replay.state ?? null);
  const rows = [];
  for (const [id, node] of result.nodes) {
    const stored = steps.get(id);
    const op = stored && !app.isLockedStep(stored) ? stored.op : null;
    const told = probe.info.get(id) ?? {};
    const was = old.steps.get(id)?.state ?? null;
    const now = node.replay.state;
    const parentId = parentOf.get(id) ?? null;
    const oldParent = oldStateOf(parentId);
    const newParent = newStateOf(parentId);
    const relative =
      now !== null && was !== null && oldParent !== null && newParent !== null
        ? shadow(app, read, oldParent, was, newParent, now)
        : null;
    const faces = now ?? was;
    rows.push({
      kind: 'node',
      ...head,
      step: id,
      op: op?.kind ?? 'locked',
      outcome: node.outcome,
      before: node.before,
      ...(told.compare?.outcome === 'same' ? { by: told.compare.by } : {}),
      ...(node.code !== undefined ? { code: node.code } : {}),
      ...(node.rebuilt ? { rebuilt: true } : {}),
      ...(node.unkept ? { unkept: true } : {}),
      placed: node.placed,
      ...(relative ? { relative } : {}),
      ms: round(told.ms ?? 0),
      ...(faces !== null ? { faces: calls.summary(faces).faces } : {}),
      ...(told.reseat ? { reseat: told.reseat } : {}),
      ...(told.repeat ? { repeat: told.repeat } : {}),
      ...(op?.kind === 'repeat' && op.steps.some((entry) => entry.op.kind === 'repeat')
        ? { nested: true }
        : {}),
      ...(op?.kind === 'pleat' && op.resolved?.[0]?.completion ? { firstLeg: true } : {}),
      ...(node.outcome === 'broken'
        ? brokenFields(flat, newParent, writtenSteps.get(id), node.replay.refusal)
        : {}),
      ...(parted.has(id) ? { mismatch: parted.get(id) } : {}),
    });
  }
  return rows;
}

/**
 * What a broken step's row adds: the choices it stores, as the walk folded
 * it (`step`, the written document's), and for `choice_broken` the engine's
 * sub-cause beside the code (`FoldBrokenChoice`: `witness`, `completion`,
 * `not_unique`, `gate`, `opening`, ...), which replay keeps only the code
 * of. For that the engine is asked again, on the parent the walk folded the
 * step from, with what it folded, so it answers as it did; a state it lands
 * after all is let go, and adds nothing. Nothing for a locked step, or a
 * return, which a step does not fold.
 */
export function brokenFields(engine, parent, step, refusal) {
  if (!step || step.unknown !== undefined) return {};
  const fields = step.choices ? { choices: step.choices } : {};
  if (refusal?.code !== 'choice_broken' || parent === null || step.op.kind === 'unfold-to')
    return fields;
  const answer = engine.step(parent, step.op, step.choices);
  if (answer.status === 'ok') {
    engine.release([answer.state]);
    return fields;
  }
  const { code, ...broken } = answer.refusal;
  return code === 'choice_broken' ? { ...fields, broken } : fields;
}

/**
 * Repeat's relative test, run beside the walk: whether the step that landed
 * `now` from `newParent` moves the paper as the one that landed `old` from
 * `oldParent` did (`verifySameStep`), as the walk's comparison reads its
 * answer (`compareFoldSteps`) — the same; differs, by the failure's code; or
 * unchecked past Repeat's limit.
 */
function shadow(app, read, oldParent, old, newParent, now) {
  const started = performance.now();
  let answer;
  try {
    app.verifySameStep(read(oldParent), read(old), read(newParent), read(now));
    answer = { outcome: 'same' };
  } catch (error) {
    if (!(error instanceof app.RepeatFailure))
      answer = { outcome: 'error', code: failure(error).error };
    else if (error.code === 'repeat_limit') answer = { outcome: 'unchecked', code: error.code };
    else answer = { outcome: 'differs', code: error.code };
  }
  return { ...answer, ms: round(performance.now() - started) };
}

/** A mismatch as a row holds it: its step, kind and what parted, each word's status and code, and which parts differ. */
function mismatchRow({ what, id, kind, expected, replayed, pin }) {
  const word = (said) => (said ? { status: said.status, code: said.code } : null);
  const parts =
    expected && replayed
      ? ['status', 'path', 'fingerprint', 'code'].filter(
          (part) => expected[part] !== replayed[part]
        )
      : [];
  return {
    what,
    step: id === X ? 'X' : id,
    op: kind,
    expected: word(expected),
    replayed: word(replayed),
    ...(parts.length ? { parts } : {}),
    ...(pin ? { pin } : {}),
  };
}

/** Released states reach the engine in a batch a microtask later (`createFoldEnginePort`): wait for it. */
const settled = () => new Promise((resolve) => setImmediate(resolve));

const round = (ms) => Math.round(ms * 100) / 100;

/** What threw, in a line, its numbers blanked so no coordinate reaches a row; never a stack. */
function failure(error) {
  const text =
    error instanceof Error
      ? `${error.name}: ${error.message}`
      : error && typeof error === 'object' && 'code' in error
        ? `${error.code}: ${error.message ?? ''}`
        : String(error);
  return { error: text.replace(/-?\d+(\.\d+)?(e[-+]?\d+)?/gi, '#').slice(0, 300) };
}

async function runWorker({ bundle, wasmDir }) {
  const app = await import(pathToFileURL(bundle).href);
  const wasm = await import(pathToFileURL(path.join(wasmDir, 'oristudio_fold_wasm.js')).href);
  wasm.initSync({ module: await readFile(path.join(wasmDir, 'oristudio_fold_wasm_bg.wasm')) });
  parentPort.on('message', async (file) => {
    parentPort.postMessage({ index: file.index, rows: await fileRows(app, wasm, file) });
  });
  parentPort.postMessage({ ready: true });
}

// ---------------------------------------------------------------------------
// The run, on the main thread

/**
 * Every file through a pool of workers, one file at a time each; rows written
 * in file order as files finish. A worker that dies takes its file with it,
 * as an error row, and another takes its place; one that cannot start ends
 * the run.
 */
function runFiles(files, { bundle, wasmDir, jobs, rowsFile, started }) {
  return new Promise((resolve, reject) => {
    const results = new Array(files.length).fill(null);
    const all = [];
    let next = 0;
    let flushed = 0;
    let finished = 0;
    let writing = Promise.resolve();
    const tally = { inserts: 0, mismatches: 0, violations: 0, leaks: 0, errors: 0 };
    const flush = () => {
      while (flushed < files.length && results[flushed] !== null) {
        const rows = results[flushed];
        results[flushed] = [];
        flushed += 1;
        all.push(...rows);
        const text = rows.map((row) => JSON.stringify(row) + '\n').join('');
        writing = writing.then(() => appendFile(rowsFile, text));
      }
    };
    const done = (index, rows) => {
      results[index] = rows;
      finished += 1;
      for (const row of rows) {
        if (row.kind === 'insert' && row.status === 'walked') tally.inserts += 1;
        if (row.kind === 'insert') tally.mismatches += row.mismatches?.length ?? 0;
        if (row.kind === 'insert') tally.violations += row.violations?.length ?? 0;
        if (row.kind === 'insert' && leaked(row)) tally.leaks += 1;
        if (row.kind === 'error') tally.errors += 1;
      }
      flush();
      const seconds = ((performance.now() - started) / 1000).toFixed(0);
      process.stderr.write(
        `[${finished}/${files.length} files] ${tally.inserts} inserts, ${tally.mismatches} mismatches, ${tally.violations} D9 violations, ${tally.leaks} leaks, ${tally.errors} errors, ${seconds} s\n`
      );
      if (finished === files.length) writing.then(() => resolve(all), reject);
    };
    const spawn = () => {
      const worker = new Worker(fileURLToPath(import.meta.url), {
        workerData: { bundle, wasmDir },
      });
      let ready = false;
      let holding = null;
      const give = () => {
        if (next >= files.length) {
          holding = null;
          worker.terminate();
          return;
        }
        holding = next;
        next += 1;
        const file = files[holding];
        worker.postMessage({ index: holding, path: file.path, name: file.name });
      };
      worker.on('message', (message) => {
        if (message.ready) {
          ready = true;
          return give();
        }
        holding = null;
        done(message.index, message.rows);
        give();
      });
      const lost = (why) => {
        if (!ready) return reject(new Error(`a worker could not start: ${why}`));
        if (holding === null) return;
        const index = holding;
        holding = null;
        done(index, [{ kind: 'error', file: files[index].name, error: `worker ${why}` }]);
        if (next < files.length) spawn();
      };
      worker.on('error', (error) => lost(failure(error).error));
      worker.on('exit', (code) => lost(`exited with ${code}`));
    };
    if (files.length === 0) return resolve(all);
    for (let k = 0; k < jobs; k++) spawn();
  });
}

function positiveInteger(name, value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw new Error(`${name} takes a whole number from 1`);
  return n;
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: 'string', default: path.join(REPO, 'artifacts', 'fold-insert-corpus') },
      jobs: { type: 'string' },
      only: { type: 'string' },
      sample: { type: 'string' },
    },
  });
  if (positionals.length === 0)
    throw new Error(
      'Name the folders or .osf files to read: node scripts/fold-insert-corpus.mjs <paths...>'
    );
  if (!existsSync(path.join(REPO, WASM, 'oristudio_fold_wasm_bg.wasm')))
    throw new Error(
      'No built Fold wasm: run npm --workspace @treemaker/web run build:oristudio-fold-wasm'
    );
  const sample = values.sample === undefined ? 1 : positiveInteger('--sample', values.sample);
  const found = positionals.flatMap((input) => inventory(input));
  const files = chosenFiles(found, { only: values.only, sample });
  const wanted =
    values.jobs === undefined
      ? Math.max(1, os.availableParallelism() - 2)
      : positiveInteger('--jobs', values.jobs);
  const jobs = Math.min(wanted, Math.max(1, files.length));

  const out = path.resolve(values.out);
  mkdirSync(out, { recursive: true });
  const bundle = path.join(out, 'fold-insert-app.mjs');
  // Asked for here, so the tests of what is pure need no bundler.
  const { build } = await import('esbuild');
  await build({
    stdin: { contents: ENTRY, resolveDir: REPO, loader: 'ts' },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: bundle,
    logLevel: 'error',
  });
  const wasmDir = path.join(out, 'oristudio-fold-wasm');
  cpSync(path.join(REPO, WASM), wasmDir, { recursive: true });
  const rowsFile = path.join(out, 'rows.jsonl');
  await writeFile(rowsFile, '');

  const started = performance.now();
  const rows = await runFiles(files, { bundle, wasmDir, jobs, rowsFile, started });
  const lines = summaryLines(rows, {
    files: files.length,
    found: found.length,
    seconds: (performance.now() - started) / 1000,
    jobs,
  });
  for (const line of lines) console.log(line);
  await writeFile(path.join(out, 'summary.txt'), lines.join('\n') + '\n');
  process.exitCode = runFailed(rows) ? 1 : 0;
}

// ---------------------------------------------------------------------------
// The summary: counts only, from the rows (pure, and tested)

/** Whether the run found what must never happen: a mismatch, a D9 violation, a leak, or anything that threw. */
export function runFailed(rows) {
  return rows.some(
    (row) =>
      row.kind === 'error' ||
      (row.kind === 'insert' &&
        ((row.mismatches?.length ?? 0) > 0 || (row.violations?.length ?? 0) > 0 || leaked(row)))
  );
}

/**
 * The states an insert held on to after it, and those it let go of that it
 * did not land. Every state alive as an insert starts is the old replay's, so
 * one it let go of shows in `freed` and takes one off `leak`: what is left is
 * what it held on to, and a fall below that what it let go of besides.
 */
function stateBalance(row) {
  const freed = row.freed ?? 0;
  const kept = (row.leak ?? 0) + freed;
  return { held: Math.max(0, kept), released: freed + Math.max(0, -kept) };
}

/** Whether an insert left the engine's states otherwise than it found them. */
function leaked(row) {
  const { held, released } = stateBalance(row);
  return held > 0 || released > 0;
}

/** Counts of `key(item)` over the items, most first; an undefined key is not counted. */
function countBy(items, key) {
  const counts = new Map();
  for (const item of items) {
    const k = key(item);
    if (k === undefined || k === null) continue;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
}

/** `a 3, b 1`, or `none`. */
function listed(counts) {
  return counts.length ? counts.map(([k, n]) => `${k} ${n}`).join(', ') : 'none';
}

/** `n (a 3, b 1)`: a count and its parts. */
function counted(items, key) {
  return items.length ? `${items.length} (${listed(countBy(items, key))})` : '0';
}

/** The nearest-rank percentile of sorted values. */
function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const rank = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank))];
}

function spread(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (p) => percentile(sorted, p).toFixed(1);
  return `n ${sorted.length}, p50 ${at(50)}, p90 ${at(90)}, p99 ${at(99)}, max ${at(100)}`;
}

const OUTCOMES = ['same', 'differs', 'unchecked', 'broken', 'inherited'];

/** How a set of steps came out, by outcome. */
function outcomes(nodes) {
  const counts = OUTCOMES.map((outcome) => [
    outcome,
    nodes.filter((node) => node.outcome === outcome).length,
  ]);
  return listed(counts.filter(([, n]) => n > 0));
}

/** A step that folded before the insert and does not now: the walk's own test (`foldRebase.ts`). */
const newlyBroken = (node) =>
  node.outcome === 'broken' && (node.before === 'ok' || node.before === 'changed');

const afterFolded = (row) => row.position !== 'sheet';

/** How many creases and marks X made, in a bucket. */
const segmentBucket = (row) =>
  row.segments === 0 || row.segments === 1 || row.segments === 2
    ? String(row.segments)
    : row.segments <= 5
      ? '3-5'
      : '6+';

/** A disagreement between the walk and the relative check, named by both words. */
const pairOf = (node) =>
  `walk ${node.outcome}${node.by ? ` (${node.by})` : ''}, relative ${node.relative.outcome}`;

/** The codes the absolute test tells a step differs by: `samePlacement`'s aspects (`fold/rebase/foldSameStep.ts`). */
const ABSOLUTE_CODES = new Set(['placement', 'moved_whole', 'order', 'creases', 'view']);

/**
 * Whether the walk judged a step that landed before and after by the
 * absolute test (`compareFoldSteps`): the same by fingerprint or placement,
 * or different by an aspect of it. Every other judgement of such a step was
 * the relative test's own (the same by `relative`, or differs or unchecked
 * by a Repeat failure), on the very states the shadow reads again.
 */
const judgedAbsolute = (node) =>
  node.by === 'fingerprint' ||
  node.by === 'placement' ||
  (node.outcome === 'differs' && ABSOLUTE_CODES.has(node.code));

/** The seed a variant after a folded step creases with; undefined for the sheet's and the Repeat's. */
const seedOf = (variant) => FOLDED_VARIANTS.find((each) => each.variant === variant)?.seed;

/** The inserts after a folded step as the summary reads them apart: a precrease X by its seed, then a Repeat X. */
const FOLDED_GROUPS = [
  ...SEEDS.map(({ seed, label }) => ({ label, has: (variant) => seedOf(variant) === seed })),
  { label: 'a repeat of precreases', has: (variant) => variant === REPEAT_VARIANT },
];

/**
 * Every summary line, counts only: no file, path or step is named. The
 * files, the sequences and what threw, over every row; then the lines a
 * precrease X and a repeat X are read by, as before there were real folds
 * to put in; then the real folds' own; then how the session would end every
 * insert, and how many steps Insert anyway would delete, by X's kind (D3,
 * D9).
 */
export function summaryLines(rows, { files, found, seconds, jobs }) {
  const of = (kind) => rows.filter((row) => row.kind === kind);
  const sequences = new Set(
    rows.filter((row) => row.sequence !== undefined).map((row) => `${row.file}\0${row.sequence}`)
  );
  const realFold = (row) => FOLD_TOOLS.includes(row.tool);
  return [
    `files: ${files} run of ${found} found; sequences ${sequences.size}, skipped whole ${counted(of('sequence'), (row) => row.skipped)}; errors ${counted(of('error'), (row) => (row.variant ? 'insert' : row.sequence !== undefined ? 'sequence' : 'file'))}`,
    ...precreaseLines(rows.filter((row) => !realFold(row))),
    ...realFoldLines(rows.filter(realFold)),
    endsLine(of('insert')),
    deletedLine(of('insert')),
    `time: ${seconds.toFixed(0)} s wall, ${jobs} jobs`,
  ];
}

/**
 * The lines a precrease X and a repeat X are read by: the rows of every
 * other X left out, so a run reads as it did before there were real folds to
 * put in. Every position skipped is counted here, as no X was built there.
 */
function precreaseLines(rows) {
  const of = (kind) => rows.filter((row) => row.kind === kind);
  const nodes = of('node');
  const inserts = of('insert');
  const walked = inserts.filter((row) => row.status === 'walked');
  const shadowed = nodes.filter((node) => node.relative);
  /** The shadow beside the steps the walk judged one way: how many, how many it agrees with, and each disagreement by its two words and op kind. */
  const shadowOf = (judged) => {
    const disagreeing = judged.filter((node) => node.relative.outcome !== node.outcome);
    return {
      count: judged.length,
      tally: `agrees ${judged.length - disagreeing.length}, disagrees ${disagreeing.length}`,
      pairs: countBy(disagreeing, pairOf).map(
        ([pair]) =>
          `    ${pair}: ${counted(
            disagreeing.filter((node) => pairOf(node) === pair),
            (node) => node.op
          )}`
      ),
    };
  };
  const absolute = shadowOf(shadowed.filter(judgedAbsolute));
  const relative = shadowOf(shadowed.filter((node) => !judgedAbsolute(node)));
  const repeats = nodes.filter((node) => node.op === 'repeat');
  const folded = nodes.filter((node) => node.outcome !== 'inherited');
  const withStatus = (status) => inserts.filter((row) => row.status === status);
  const rebuilds = (steps) =>
    counted(
      steps.filter((node) => node.op === 'repeat' && node.repeat?.walk === 'rebuild'),
      (node) => node.repeat.code ?? 'ok'
    );
  const report = (test) => walked.filter((row) => test(row.report)).length;
  const reseated = (part) => nodes.filter((node) => (node.reseat?.[part] ?? 0) > 0).length;
  const nested = nodes.filter((node) => node.nested);
  const firstLeg = nodes.filter((node) => node.firstLeg);

  return [
    `inserts: ${walked.length} walked; positions skipped ${counted(of('skip'), (row) => row.reason)}; X not built ${counted(withStatus('unbuilt'), (row) => row.code)}; X refused ${counted(withStatus('x_refused'), (row) => row.code)}; walk refused ${counted(withStatus('walk_refused'), (row) => row.code)}`,
    `walked by position: ${listed(countBy(walked, (row) => row.position))}; by variant: ${listed(countBy(walked, (row) => row.variant))}`,
    `X's creases and marks, after the sheet: ${listed(
      countBy(
        walked.filter((row) => !afterFolded(row)),
        segmentBucket
      )
    )}`,
    `X's creases and marks, after a folded step, by variant (_top: on the top flap, else through every layer; ${REPEAT_VARIANT}: a repeat of precreases):`,
    ...[...FOLDED_VARIANTS.map(({ variant }) => variant), REPEAT_VARIANT]
      .map((variant) => walked.filter((row) => afterFolded(row) && row.variant === variant))
      .filter((made) => made.length > 0)
      .map((made) => `  ${made[0].variant}: ${listed(countBy(made, segmentBucket))}`),
    `steps under X: ${nodes.length}: ${outcomes(nodes)}; newly broken ${nodes.filter(newlyBroken).length}`,
    ...countBy(nodes, (node) => node.op).map(
      ([op, n]) => `  ${op} ${n}: ${outcomes(nodes.filter((node) => node.op === op))}`
    ),
    ...FOLDED_GROUPS.map(({ label, has }) => {
      const these = (row) => afterFolded(row) && has(row.variant);
      const under = nodes.filter(these);
      return `after a folded step, ${label}: ${walked.filter(these).length} inserts walked; steps under X ${under.length}: ${outcomes(under)}; newly broken ${under.filter(newlyBroken).length}; D4 rebuilds ${rebuilds(under)}`;
    }),
    `same by: ${listed(countBy(nodes, (node) => node.by))}`,
    `differs by: ${listed(
      countBy(
        nodes.filter((node) => node.outcome === 'differs'),
        (node) => node.code
      )
    )}`,
    `unchecked by: ${listed(
      countBy(
        nodes.filter((node) => node.outcome === 'unchecked'),
        (node) => node.code
      )
    )}`,
    `broken by: ${listed(
      countBy(
        nodes.filter((node) => node.outcome === 'broken'),
        (node) => node.code
      )
    )}`,
    `relative check in shadow: ${shadowed.length} steps landed before and after`,
    `  judged by the absolute check: ${absolute.count}; the relative check ${absolute.tally}`,
    ...absolute.pairs,
    `  judged by the relative check itself, so agreeing by construction: ${relative.count}; ${relative.tally}`,
    ...relative.pairs,
    `differs after a folded step that the relative check calls the same: ${counted(
      nodes.filter(
        (node) =>
          afterFolded(node) && node.outcome === 'differs' && node.relative?.outcome === 'same'
      ),
      (node) => node.op
    )}`,
    `reports of walked inserts (one can show several): clean ${report((r) => !r.broken && !r.differs && !r.unchecked && !r.stops && !r.offPathBroken && !r.offPathDiffers && !r.offPathUnchecked)}, differs ${report((r) => r.differs > 0)}, broken ${report((r) => r.broken)}, stops ${report((r) => r.stops)}, off-path changes ${report((r) => r.offPathBroken > 0 || r.offPathDiffers > 0)}, unchecked ${report((r) => r.unchecked > 0)}, off-path unchecked ${report((r) => r.offPathUnchecked > 0)}`,
    `repeats under X: ${repeats.length}: ${outcomes(repeats)}; recorded ${counted(
      repeats.filter((node) => node.repeat?.walk === 'record'),
      (node) => node.repeat.code ?? 'ok'
    )}; D4 rebuilds ${rebuilds(repeats)}; repeat_choice refusals ${repeats.filter((node) => node.repeat?.code === 'repeat_choice').length}; folded as stored ${repeats.filter((node) => !node.repeat && node.outcome !== 'inherited').length}`,
    `nested repeats met: ${nested.length}${nested.length ? `: ${outcomes(nested)}` : ''}`,
    `pleats under X storing a first-leg completion: ${firstLeg.length}${firstLeg.length ? `: ${outcomes(firstLeg)}` : ''}`,
    `re-seats: ${nodes.filter((node) => node.reseat).length} steps; moved points ${reseated('moved')}, cut edges ${reseated('cut')}, refined orders ${reseated('refined')}, left points ${reseated('left')}, reopened openings ${reseated('reopened')}`,
    `ms per step, inherited left out, by face count:`,
    ...FACE_BUCKETS.map(({ label, below }, k) => {
      const floor = k === 0 ? 0 : FACE_BUCKETS[k - 1].below;
      const inBucket = folded.filter(
        (node) => node.faces !== undefined && node.faces >= floor && node.faces < below
      );
      return `  ${label}: ${spread(inBucket.map((node) => node.ms))}`;
    }),
    `steps over ${SLOW_MS} ms: ${counted(
      folded.filter((node) => node.ms > SLOW_MS),
      (node) => node.op
    )}`,
    `relative check ms: ${spread(shadowed.map((node) => node.relative.ms))}`,
    leaksLine(inserts),
    mismatchesLine(inserts),
    violationsLine(inserts),
  ];
}

/**
 * The real folds' lines (D8): a valley and a mountain X through every layer
 * along the lines a precrease X runs along, indented under their heading.
 * Nothing where a run put none in.
 */
function realFoldLines(rows) {
  const inserts = rows.filter((row) => row.kind === 'insert');
  if (inserts.length === 0) return [];
  const nodes = rows.filter((row) => row.kind === 'node');
  const walked = inserts.filter((row) => row.status === 'walked');
  const withStatus = (status) => inserts.filter((row) => row.status === status);
  const folded = nodes.filter((node) => node.outcome !== 'inherited');
  return [
    `real folds, X a ${FOLD_TOOLS.join(' or a ')} fold through every layer along the same whole lines (_${FOLD_TOOLS.join(', _')}; every line above is the precreases' and the repeats' only):`,
    `  inserts: ${walked.length} walked; X not built ${counted(withStatus('unbuilt'), (row) => row.code)}; X refused ${counted(withStatus('x_refused'), (row) => row.code)}; walk refused ${counted(withStatus('walk_refused'), (row) => row.code)}`,
    `  walked by position: ${listed(countBy(walked, (row) => row.position))}; by variant: ${listed(countBy(walked, (row) => row.variant))}`,
    `  steps under X: ${nodes.length}: ${outcomes(nodes)}; newly broken ${nodes.filter(newlyBroken).length}`,
    ...countBy(nodes, (node) => node.op).map(
      ([op, n]) => `    ${op} ${n}: ${outcomes(nodes.filter((node) => node.op === op))}`
    ),
    `  broken by: ${listed(
      countBy(
        nodes.filter((node) => node.outcome === 'broken'),
        (node) => node.code
      )
    )}`,
    `  steps over ${SLOW_MS} ms: ${counted(
      folded.filter((node) => node.ms > SLOW_MS),
      (node) => node.op
    )}`,
    `  ms per step, inherited left out: ${spread(folded.map((node) => node.ms))}`,
    `  ${leaksLine(inserts)}`,
    `  ${mismatchesLine(inserts)}`,
    `  ${violationsLine(inserts)}`,
  ];
}

/**
 * How the session would end each insert once its refold had ended
 * (`foldInsertNext`, D3, D9), by X's kind: written at once (`clean`), after
 * its review (`review`), failed — "Insertion failed", as Insert anyway
 * deletes steps — by why (`failed`), or not let in there (`blocked`). An
 * insert whose X was not built or not landed has none.
 */
function endsLine(inserts) {
  const kinds = ['precrease', 'repeat', ...FOLD_TOOLS]
    .map((tool) => inserts.filter((row) => row.tool === tool && row.ends !== undefined))
    .filter((these) => these.length > 0)
    .map((these) => {
      const failed = these.filter((row) => row.ends === 'failed');
      const counts = Object.values(ENDS)
        .map((end) => [end, these.filter((row) => row.ends === end).length])
        .filter(([, n]) => n > 0)
        .map(([end, n]) =>
          end === 'failed'
            ? `${end} ${n} (${listed(countBy(failed, (row) => row.cause))})`
            : `${end} ${n}`
        );
      return `${these[0].tool} ${these.length}: ${counts.join(', ')}`;
    });
  return `inserts by X's kind, as the session would end them (D3, D9): ${kinds.length ? kinds.join('; ') : 'none'}`;
}

/** `<=5`: the bucket of {@link DELETED_BUCKETS} a count falls in, as `bucketCount` names it. */
function deletedBucket(count) {
  const bound = DELETED_BUCKETS.find((each) => count <= each);
  return bound === undefined ? `>${DELETED_BUCKETS[DELETED_BUCKETS.length - 1]}` : `<=${bound}`;
}

/**
 * How many steps Insert anyway would delete, by X's kind (D9): of every
 * failed insert, how many there are, the steps they would delete between
 * them, and how many deletes each bucket holds, smallest first.
 */
function deletedLine(inserts) {
  const labels = [...DELETED_BUCKETS.map(deletedBucket), deletedBucket(Infinity)];
  const kinds = ['precrease', 'repeat', ...FOLD_TOOLS]
    .map((tool) => inserts.filter((row) => row.tool === tool && row.ends === 'failed'))
    .filter((these) => these.length > 0)
    .map((these) => {
      const steps = these.reduce((sum, row) => sum + (row.deleted ?? 0), 0);
      const buckets = labels
        .map((label) => [label, these.filter((row) => deletedBucket(row.deleted ?? 0) === label)])
        .filter(([, held]) => held.length > 0)
        .map(([label, held]) => [label, held.length]);
      return `${these[0].tool} ${these.length} failed, ${steps} steps (${listed(buckets)})`;
    });
  return `steps Insert anyway would delete, by X's kind (D9; per failed insert, bucketed as deleted_bucket is): ${kinds.length ? kinds.join('; ') : 'none'}`;
}

/** Inserts that held on to states, and those that let go of states they did not land. */
function leaksLine(inserts) {
  const balances = inserts.map(stateBalance);
  const holding = balances.filter(({ held }) => held > 0);
  const releasing = balances.filter(({ released }) => released > 0);
  return `leaks: ${holding.length} inserts held ${holding.reduce((sum, { held }) => sum + held, 0)} states; ${releasing.length} inserts released ${releasing.reduce((sum, { released }) => sum + released, 0)} states they did not land`;
}

/** Every way the replay of a written document parted from the walk's word, counted. */
function mismatchesLine(inserts) {
  const mismatches = inserts.flatMap((row) =>
    (row.mismatches ?? []).map((mismatch) => ({ ...mismatch, position: row.position }))
  );
  return `mismatches: ${mismatches.length} in ${inserts.filter((row) => (row.mismatches?.length ?? 0) > 0).length} inserts; by op kind ${listed(countBy(mismatches, (m) => m.op))}; by position ${listed(countBy(mismatches, (m) => m.position))}; by what ${listed(countBy(mismatches, (m) => m.what))}`;
}

/**
 * Every way a replay of what Insert anyway wrote broke D9's promise, counted
 * beside how many inserts were written so and checked: a step that was OK
 * before and is Changed or Broken now (`not_ok`), one that was Changed
 * before and is Broken now (`broken`), or one it deletes still there
 * (`kept`).
 */
function violationsLine(inserts) {
  const checked = inserts.filter((row) => row.violations !== undefined);
  const violations = checked.flatMap((row) =>
    row.violations.map((violation) => ({ ...violation, position: row.position }))
  );
  return `D9 violations: ${violations.length} in ${checked.filter((row) => row.violations.length > 0).length} of ${checked.length} inserts written as Insert anyway writes them; by op kind ${listed(countBy(violations, (v) => v.op))}; by position ${listed(countBy(violations, (v) => v.position))}; by what ${listed(countBy(violations, (v) => v.what))}`;
}

if (!isMainThread) await runWorker(workerData);
else if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href)
  await main();
