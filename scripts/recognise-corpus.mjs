#!/usr/bin/env node
/**
 * Which folds lead from one drawn step of a diagram to the next, across a corpus
 * (`implementation-plans/recognise-folds-between-patterns.md`). The engine is
 * asked about every step that is drawn from a crease pattern, told from the one
 * before it, as the Diagram's video export asks
 * (`diagram/video/diagramVideoRecognised.ts`). It counts what was done to the
 * paper and by which folds, how many of those move it and why the rest jump to
 * where they land, how often the model comes to be turned with nothing in the
 * diagram that says so, and how long an answer and a whole diagram take. By
 * hand, locally, never in CI, and it keeps no goldens: to see what a change to
 * the engine does, run it on both builds and name the first run's rows in
 * `--before`.
 *
 * One JSON line per step goes to `<out>/rows.jsonl`: `file`, from the folder
 * named, `diagram` and `step`, by their ids, and the step's `number`; and what
 * was `done` to the paper since the step before:
 *
 * - `folded`, `undone`, `creased` (folded and unfolded again), `nothing`, or
 *   `unknown`, where no folds were found. With it come `folds`, their kinds;
 *   `cut`, why the paper jumps, the first reason among them (`null` when all of
 *   it moves); `turns`, how many times the diagram says to turn the model in
 *   between; and `turned`, how it comes to be turned besides: `over`, or by how
 *   many degrees, below zero for clockwise (`null` when it does not).
 * - `anew`, where it is not told from the step before, and the `reason`: it is
 *   the `first`, that one has no paper, the two are of different designs, nothing
 *   says that they are not, or the engine's refusal.
 * - `alone`, where besides nothing is done to its paper before the next step: the
 *   export has no use for it then, and asks nothing.
 * - `unread`, where its own paper cannot be had, and the `reason`: `link stale`
 *   and the like for a picture that is not of its pattern as that is now, `no
 *   faces` for an older one that could not be given those of its paper, `no
 *   paper` for one that does not show how that lies, `misplaced` for one of
 *   other paper than its pattern folds to, or the engine's refusal.
 *
 * `ms` is how long it took to `recognise` the step and to `move` its paper, where
 * the engine was asked. A file, a diagram or a step that throws is a row with an
 * `error`.
 *
 * The export can read three things that this cannot: the paper of a step linked
 * to Fold (the one after it starts anew here), a picture uploaded as SVG (it is
 * passed over), and an older picture that keeps a layer order (`no faces`). Nor
 * is there a row for the creases a step makes where nothing is told from it.
 *
 * The summary holds counts only: it names no file, and only it goes into a PR
 * (`tests/corpus/README.md`). `--before` also writes `<out>/changes.jsonl`,
 * which names the steps whose answer changed.
 *
 *   PATH=$HOME/.nvm/versions/node/v22.14.0/bin:$PATH
 *   node scripts/recognise-corpus.mjs [--out dir] [--before rows.jsonl] [--jobs n] [--only substring] [--sample k] <paths...>
 *
 * `--out` moves the output from `artifacts/recognise-corpus/` (gitignored).
 * `--jobs` is how many files are read at once (the CPU count less two), `--only`
 * keeps the files whose name holds the substring, and `--sample k` every k-th.
 * The exit code is 1 when anything threw.
 */
import { performance } from 'node:perf_hooks';
import { changesBetween, counts, linesBy, runCorpus, share, spread, totals } from './corpusRun.mjs';

/** The app modules a run calls. */
const ENTRY = `
export { multiplyMat3, transposeMat3 } from '@treemaker/origami-simulator';
export { linkHeldSpots } from './apps/web/src/cp-workspace/held/heldFacesFile';
export { loadCpDocument } from './apps/web/src/diagram/capture/loadedCpDocument';
export { cardsOnTable } from './apps/web/src/diagram/capture/spatialPoseCarry';
export { cardOf } from './apps/web/src/diagram/capture/stepCards';
export { lacksPaperFaces, stepWithPaperFaces } from './apps/web/src/diagram/capture/stepPaperFaces';
export { isTurn } from './apps/web/src/diagram/document/diagramDocument';
export { readDiagram } from './apps/web/src/diagram/document/diagramFile';
export { stepPatternStatus } from './apps/web/src/diagram/capture/linkStatus';
export { stepPapers } from './apps/web/src/diagram/recognise/stepPapers';
export { createStepRecogniser } from './apps/web/src/diagram/recognise/stepRecogniser';
export { turnedView } from './apps/web/src/diagram/recognise/turnedView';
export { diagramVideoEngine } from './apps/web/src/diagram/video/diagramVideoEngine';
export { diagramVideoRecognised } from './apps/web/src/diagram/video/diagramVideoRecognised';
export { diagramVideoSteps } from './apps/web/src/diagram/video/diagramVideoSteps';
export { composeFrameMotion, foldFrameMotionOf } from './apps/web/src/fold/canvas/placed/foldPlacedViews';
export { createFoldEngineCalls } from './apps/web/src/fold/engine/foldEngineCalls';
export { createFoldEngineMotionCalls } from './apps/web/src/fold/engine/foldEngineMotionCalls';
export { createFoldEngineRecogniseCalls } from './apps/web/src/fold/engine/foldEngineRecogniseCalls';
export { inProcessFoldRuntime } from './apps/web/src/fold/session/foldSession.fixtures';
export { parseNativeProjectFile } from './apps/web/src/lib/nativeProjectFile';
export { oristudioCpWorkerApi } from './apps/web/src/workers/oristudioCpWorkerApi';
`;

/** What a step's `cut` reads as in the summary when nothing jumps. */
const MOVES = 'moves';

// ---------------------------------------------------------------------------
// The rows of a file, on a thread

async function readFile(text, { app, file, rows, tried }) {
  const { creasePattern, diagrams } = app.parseNativeProjectFile(text).workspace;
  const kernel = app.oristudioCpWorkerApi;
  const saved = creasePattern?.creasePattern.document;
  const loaded = saved ? await app.loadCpDocument(kernel, saved) : null;
  /** The pattern in Edit, for the steps that are linked to it. */
  const pattern = {
    document: loaded?.document ?? null,
    sheets: loaded?.sheets ?? null,
    heldSpots: app.linkHeldSpots(creasePattern?.extensions ?? {}).heldSpots,
  };
  // The same ids on every run, for what the file gives none.
  let ids = 0;
  const newId = (prefix) => `${prefix}-${(ids += 1)}`;
  for (const kept of diagrams) {
    const read = app.readDiagram(kept, { newId });
    if (!read) continue;
    const where = { file, diagram: read.document.id };
    await tried(where, async () => {
      const diagram = await withPaperFaces(app, read.document, pattern, loaded?.runtime);
      await tellSteps(diagram, pattern, { app, where, rows, tried });
    });
  }
  if (loaded) await kernel.freeDocument(loaded.handle);
}

/** A diagram as the export has it: its older pictures are given the faces of their paper first. */
async function withPaperFaces(app, diagram, pattern, runtime) {
  const { style } = diagram;
  const steps = [];
  for (const step of diagram.steps) {
    const faced =
      !app.isTurn(step) && app.lacksPaperFaces(step)
        ? await app.stepWithPaperFaces(runtime, { step, ...pattern, style, paperOnly: true })
        : null;
    steps.push(faced?.status === 'faces' ? faced.step : step);
  }
  return { ...diagram, steps };
}

/** Tells every step of a diagram that is drawn from a crease pattern from the one before it. */
async function tellSteps(diagram, cp, { app, where, rows, tried }) {
  const { assets } = diagram;
  const { status, paperOf } = app.stepPapers(diagram, cp);
  if (status.size === 0) return;
  const recogniser = watchedRecogniser(app, paperOf, assets);
  const { goesOn } = app.diagramVideoEngine({ sequence: null, recognised: recogniser.video });
  const steps = app.diagramVideoSteps(diagram, null, new Map(), status);
  /** The paper the step before left, or why there is none, and how the diagram turns the model since. */
  let before = { paper: null, none: 'first', turns: [] };
  for (const [k, { entry, number, paper: way }] of steps.entries()) {
    if (app.isTurn(entry)) {
      before.turns.push(app.cardOf(entry));
      continue;
    }
    const from = before;
    before = { paper: null, none: 'after one without paper', turns: [] };
    // Not drawn from a crease pattern, or in 3D.
    if (!status.has(entry)) continue;
    const at = { ...where, step: entry.id, number };
    if (status.get(entry) !== 'current') {
      const link = app.stepPatternStatus(entry.source, { cp, assets });
      const reason = link === 'current' ? 'no faces' : `link ${link}`;
      rows.push({ ...at, done: 'unread', reason });
      continue;
    }
    const isTurned = k + 1 < steps.length && app.isTurn(steps[k + 1].entry);
    await tried(at, async () => {
      const isUsed = isTurned || goesOn(way);
      const { paper, ...answer } = await tellStep(app, recogniser, entry, from, isUsed);
      before.paper = paper;
      if (answer.done === 'alone') before.none = 'another design';
      rows.push({ ...at, ...answer });
    });
    if (rows.at(-1).error) recogniser.restart();
  }
  recogniser.end();
}

/**
 * What is found of a step, and its paper. One that cannot be told from the step
 * before is read by itself, as the export goes on, if that has any use for it.
 */
async function tellStep(app, { video, asked }, step, { paper: last, none, turns }, isUsed) {
  asked.ms = { recognise: 0, move: 0 };
  asked.own = null;
  const isLedTo = last && video.leadsTo(last.at, step);
  const told =
    isLedTo &&
    (await video.folded(last.held, step, {
      last: last.at,
      lying: app.turnedView(last.picture.rotation, turns),
      folded: false,
    }));
  if (told) {
    video.keepOnly(told.state);
    const legs = told.folds.flatMap((fold) => fold.legs);
    return {
      paper: told.state,
      ...doneTo(asked),
      cut: legs.find(({ cut }) => cut)?.cut ?? null,
      turns: turns.length,
      turned: turnedBesides(app, { last, turns, legs }, told.state),
      ms: rounded(asked.ms),
    };
  }
  const reason = !last ? none : isLedTo ? whyNot(asked) : 'another design';
  if (!isUsed) return { paper: null, done: 'alone', reason };
  const still = await video.still(step);
  video.keepOnly(still && still.state);
  return {
    paper: still && still.state,
    ...(still ? { done: 'anew', reason } : { done: 'unread', reason: whyNot(asked) }),
    ms: rounded(asked.ms),
  };
}

/** What was done to the paper, and by which folds: of a step that moves none, the creases it tells to make too. */
function doneTo({ found: { done, folds }, own }) {
  const isStill = done === 'nothing' || done === 'creased';
  const creases = isStill && own ? own.folds : [];
  return {
    done: isStill && own ? 'creased' : done,
    folds: [...creases, ...folds].map(({ op }) => op.kind),
  };
}

/** Why the last question came to nothing. */
function whyNot({ answer, found }) {
  if (found) return 'no telling';
  if (!answer) return 'no paper';
  return answer.status === 'ok' ? 'misplaced' : answer.refusal.code;
}

/** How a picture has the model turned from where the folds and the diagram's own turns leave it. */
function turnedBesides(app, { last, turns, legs }, { picture }) {
  const folded = legs.reduce(
    (motion, { landing }) => app.composeFrameMotion(motion, app.foldFrameMotionOf(landing)),
    { r: app.transposeMat3(last.picture.rotation), t: [0, 0, 0] }
  );
  const left = app.multiplyMat3(app.cardsOnTable(turns), app.transposeMat3(folded.r));
  const besides = app.multiplyMat3(picture.rotation, app.transposeMat3(left));
  if (besides[8] < 0) return 'over';
  const degrees = Math.round((Math.atan2(besides[3], besides[0]) * 180) / Math.PI);
  // Half a turn is one either way.
  return (degrees === -180 ? 180 : degrees) || null;
}

const rounded = ({ recognise, move }) => ({
  recognise: Number(recognise.toFixed(2)),
  move: Number(move.toFixed(2)),
});

/**
 * What the export asks, of an engine of its own. `asked` tells what came of the
 * last question: the engine's `answer`, if it came to that, what was `found`
 * by it, the `own` creases of the step before that it was asked from, and the
 * `ms` it all took.
 */
function watchedRecogniser(app, paperOf, assets) {
  const asked = { answer: null, found: null, own: null, ms: null };
  const runtime = app.inProcessFoldRuntime(() => {
    const raw = new app.oristudio_fold_wasm.FoldEngine();
    const calls = app.createFoldEngineCalls(raw);
    const { recognise } = app.createFoldEngineRecogniseCalls(raw);
    return {
      ...calls,
      ...app.createFoldEngineMotionCalls(raw, calls.foldsMade),
      recognise: (...question) => (asked.answer = recognise(...question)),
    };
  });
  const recogniser = app.createStepRecogniser({ runtime, paperOf });
  const timed = async (part, work) => {
    const started = performance.now();
    const done = await work();
    asked.ms[part] += performance.now() - started;
    return done;
  };
  const watched = {
    ...recogniser,
    recognise: async (...question) => {
      asked.answer = null;
      asked.found = await timed('recognise', () => recogniser.recognise(...question));
      return asked.found;
    },
    creased: async (...question) =>
      (asked.own = await timed('recognise', () => recogniser.creased(...question))),
    ask: (...question) => timed('move', () => recogniser.ask(...question)),
  };
  return {
    asked,
    video: app.diagramVideoRecognised(watched, assets),
    // What threw may have left the engine unfit for more.
    restart: () => runtime.lose('released'),
    end: recogniser.end,
  };
}

const keyOf = ({ file, diagram = '', step = '' }) => `${file}\n${diagram}\n${step}`;
/** In the diagram's order. */
const sortKey = ({ file, diagram = '', number }) =>
  `${file}\n${diagram}\n${String(number ?? 0).padStart(5, '0')}`;

// ---------------------------------------------------------------------------
// The summary: counts only, from the rows (pure, and tested)

export function summaryLines(rows) {
  const steps = rows.filter((row) => !row.error);
  const [unread, anew, alone] = ['unread', 'anew', 'alone'].map((done) =>
    steps.filter((row) => row.done === done)
  );
  const told = steps.filter((row) => row.folds);
  const folding = told.filter((row) => row.done !== 'nothing');
  const moving = folding.filter((row) => row.cut === null);
  const turned = told.filter((row) => row.turned !== null);
  const asked = steps.filter((row) => row.ms);
  const reasonOf = (row) => row.reason;
  const doneOf = (row) => row.done;
  const turnOf = (row) =>
    `${row.turned === 'over' ? 'over' : 'turned'}${row.turns > 0 ? ' after a turn' : ''}`;
  const diagramOf = ({ file, diagram }) => keyOf({ file, diagram });
  return [
    `${steps.length} steps, ${rows.length - steps.length} errors`,
    withCounts(`${unread.length} unread`, unread, reasonOf),
    withCounts(`${anew.length} start anew`, anew, reasonOf),
    withCounts(`${alone.length} alone`, alone, reasonOf),
    `${told.length} told from the step before`,
    ...linesBy(told, doneOf, (of) => {
      const folds = of.flatMap((row) => row.folds);
      return withCounts(`${of.length}`, folds, (kind) => kind);
    }),
    share(moving.length, folding.length, 'that fold paper move'),
    ...linesBy(folding, doneOf, (of) => counts(of, (row) => row.cut ?? MOVES)),
    withCounts(`${turned.length} come to be turned on their own`, turned, turnOf),
    `ms to recognise a step: ${spread(asked.map(({ ms }) => ms.recognise))}`,
    `ms to move its paper: ${spread(folding.map(({ ms }) => ms.move))}`,
    `ms a diagram: ${spread(totals(asked, diagramOf, ({ ms }) => ms.recognise + ms.move))}`,
  ];
}

const withCounts = (what, items, kindOf) =>
  items.length > 0 ? `${what}: ${counts(items, kindOf)}` : what;

const answerOf = ({ error, done, reason, folds, cut, turned }) =>
  error ? { done: 'error' } : { done, reason, folds, cut, turned };

/** The steps both runs asked about whose answers differ, with what the first one said. */
export const changedRows = (before, after) => changesBetween(before, after, { keyOf, answerOf });

/** By what the first run said was done, what became of that. */
export function changeLines(changes) {
  return [
    `${changes.length} steps changed`,
    ...linesBy(
      changes,
      (row) => row.before.done,
      (of) => counts(of, changeOf)
    ),
  ];
}

function changeOf({ before, ...row }) {
  const now = answerOf(row);
  if (now.done !== before.done) return `now ${now.done}`;
  if (now.reason !== before.reason) return `${before.reason} -> ${now.reason}`;
  if (String(now.folds) !== String(before.folds)) return 'other folds';
  if (now.cut !== before.cut) return `${before.cut ?? MOVES} -> ${now.cut ?? MOVES}`;
  return 'turned otherwise';
}

await runCorpus(import.meta.url, {
  entry: ENTRY,
  wasm: ['oristudio_fold_wasm', 'oristudio_cp_wasm'],
  readFile,
  sortKey,
  summaryLines,
  changedRows,
  changeLines,
});
