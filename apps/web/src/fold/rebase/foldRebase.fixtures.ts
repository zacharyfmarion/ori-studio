/**
 * Insert end to end over the real bridge, as its checks set it up — the
 * walk's (`foldRebase.wasm.test.ts`), the session's
 * (`fold/session/foldSessionInsert.wasm.test.ts`) and the corpus check's
 * (`scripts/fold-insert-corpus.mjs`, which bundles this module): a project
 * opened as the app opens it, the engine and the port the walk and a replay
 * drive over it, where X goes, X built as the Precrease tool builds it on a
 * flat state — or as the Valley and Mountain tools fold along the same line,
 * or as Repeat builds a repeat of precreases part way — and every way the
 * replay of the written document parts from the walk's word.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Point } from '../../lib/geometry';
import { parseNativeProjectFile } from '../../lib/nativeProjectFile';
import { foldAlongLine, resolveAlongPick } from '../canvas/foldAlongLine';
import { lineThrough } from '../canvas/foldCanvasGeometry';
import { foldPickIndex, sheetToScene, type FoldPickIndex } from '../canvas/foldPicking';
import { canonicalJson } from '../document/foldDigest';
import type { FoldRebaseNode } from '../document/foldRebase';
import {
  foldReaderActivePath,
  initialFoldReaderState,
  readFoldReaderState,
  settleFoldReaderState,
  type FoldReaderState,
} from '../document/foldReaderState';
import type { FoldNodeReplay, FoldReplayProgress } from '../document/foldReplay';
import {
  foldStepLandsAtTurnView,
  isLockedStep,
  type FoldChoices,
  type FoldModelLine,
  type FoldOp,
  type FoldPrecreaseExtent,
  type FoldRepeatOp,
  type FoldSequenceDocument,
  type FoldStep,
  type SheetPoint,
} from '../document/foldSequenceDocument';
import {
  insertFoldStep,
  type FoldInsertDraft,
  type FoldStepRepin,
} from '../document/foldSequenceEdits';
import { readFoldSequences, type ReadFoldSequenceOptions } from '../document/foldSequenceFile';
import { foldStepTree, subtreeIds } from '../document/foldStepTree';
import {
  createFoldEngineCalls,
  type FoldEngineCalls,
  type FoldWasmEngine,
} from '../engine/foldEngineCalls';
import {
  createFoldEngineCompoundCalls,
  type FoldEngineCompoundCalls,
  type FoldWasmCompoundEngine,
} from '../engine/foldEngineCompoundCalls';
import { withFlatScenes, type FlatFoldEngineCalls } from '../engine/foldFlatScenes.fixtures';
import { prepareRepeat, repeatAxesAt, type RepeatSourceStep } from '../repeat/repeatPreparation';
import { repeatRange } from '../repeat/repeatRange';
import { foldDefaultEye } from '../sequence/foldSeenSides';
import { foldPathEntries, type FoldPathEntry } from '../sequence/foldSequencePath';
import { FOLD_PENDING_NODE, type FoldSessionNode } from '../session/foldSessionState';
import { buildFoldStep, freePicksAlong, type FoldStepIntent } from '../tools/foldStepBuilder';
import { FOLD_EVERY_LAYER, type FoldResolvedSeed } from '../tools/foldToolState';
import { foldExtentState } from '../tools/precrease/precreaseExtent';
import { lineSectionProbe, topFlapSeed } from '../tools/topFlapSeed';
import { createFoldRebaseInProcess } from './foldRebaseInProcess';

const FIXTURES = resolve(process.cwd(), '../../tests/fixtures');

/** A sequence a project holds: the reader's place in it, and whether a newer build wrote it (shown, never changed). */
export interface FoldOpenedSequence {
  document: FoldSequenceDocument;
  reader: FoldReaderState;
  readOnly: boolean;
}

/**
 * Every sequence a project file holds, as the app opens it, with the
 * reader's place in each: as the project saved it in the one its reader
 * state is of, at the sheet in the rest.
 */
export function openedFoldSequences(
  text: string,
  options: ReadFoldSequenceOptions = {}
): FoldOpenedSequence[] {
  const project = parseNativeProjectFile(text);
  const saved = readFoldReaderState(
    (JSON.parse(text) as { workspace?: { viewState?: { fold?: unknown } } }).workspace?.viewState
      ?.fold
  );
  return readFoldSequences(project.workspace.foldSequences, options).map(
    ({ document, readOnlyRaw }) => ({
      document,
      reader: saved ? settleFoldReaderState(saved, document) : initialFoldReaderState(document.id),
      readOnly: readOnlyRaw !== null,
    })
  );
}

/** A fixture's shown sequence, and the reader's place in it as the project saved it. */
export function openedFoldFixture(file: string): {
  document: FoldSequenceDocument;
  reader: FoldReaderState;
} {
  const [held] = openedFoldSequences(readFileSync(resolve(FIXTURES, file), 'utf8'));
  if (!held) throw new Error(`${file}: no sequence`);
  return { document: held.document, reader: held.reader };
}

/**
 * The engine as Insert's checks drive it, over one bridge instance: its
 * calls; the same calls with every scene read flat, as checks of flat paper
 * read them; and the walk's and a replay's port over those, a Repeat rebuilt
 * onto a 3D parent reading its eye from the parent's card camera, as the
 * session does.
 */
export function foldInsertBridge(raw: FoldWasmEngine & FoldWasmCompoundEngine) {
  const calls = { ...createFoldEngineCalls(raw), ...createFoldEngineCompoundCalls(raw) };
  const flat = withFlatScenes(calls);
  const port = createFoldRebaseInProcess(flat, {
    eyeOf: (parent, node) =>
      foldDefaultEye(calls.scene(parent), foldStepLandsAtTurnView(node)) ?? undefined,
  });
  return { calls, flat, port };
}

/** Where X goes: after the sheet, or after a step, along a line through the paper. */
export interface FoldInsertAt {
  after: string | null;
  /** Two sheet points the line runs through where the folded pane shows them. */
  through: readonly [SheetPoint, SheetPoint];
  /**
   * Every layer; the tool's default, the top flap at the line; or a depth
   * clicked on the folded paper, the top layers at a sheet point.
   */
  seed: 'every-layer' | 'top-flap' | { depth: SheetPoint; layers: number };
}

/**
 * X's line on a folded model, as the corpus check draws it: through the
 * middle of the model as the folded pane draws it (the middle of the box
 * around its paper), at an angle in that frame; the whole line, or a segment
 * of it from where it first meets the paper's edge to the middle of its
 * stretch across the paper.
 */
export interface FoldInsertAcross {
  degrees: number;
  extent: 'whole' | 'segment';
  seed: FoldInsertAt['seed'];
}

/**
 * The tool X is built with (`implementation-plans/fold-insert-step.md`, D8):
 * the Precrease tool's valley precrease, or a valley or a mountain fold —
 * every one of them goes in part way.
 */
export type FoldInsertTool = 'precrease' | 'valley' | 'mountain';

/**
 * A step as its tool builds it, or what stopped the tool: a line that misses
 * the paper, a section or a segment it could not take, or the step builder's
 * own answer.
 */
export type FoldInsertBuild =
  { status: 'built'; op: FoldOp; choices?: FoldChoices } | { status: 'unbuilt'; code: string };

/** X as the Precrease tool builds it on a flat state: two clicks along the line, a whole-line precrease. */
export function flatPrecrease(
  engine: FlatFoldEngineCalls,
  state: number,
  at: FoldInsertAt
): { op: FoldOp; choices?: FoldChoices } {
  return flatStep(engine, state, at, 'precrease');
}

/** X as `tool` builds it on a flat state, two clicks along the line: a whole-line precrease, or a fold along it. */
export function flatStep(
  engine: FlatFoldEngineCalls,
  state: number,
  at: FoldInsertAt,
  tool: FoldInsertTool
): { op: FoldOp; choices?: FoldChoices } {
  const built = stepThrough(engine, state, at, tool);
  if (built.status !== 'built') throw new Error(`not built: ${built.code}`);
  return { op: built.op, ...(built.choices ? { choices: built.choices } : {}) };
}

/** {@link flatPrecrease}, with what stopped the tool where it builds none. */
export function precreaseThrough(
  engine: FlatFoldEngineCalls,
  state: number,
  at: FoldInsertAt
): FoldInsertBuild {
  return stepThrough(engine, state, at, 'precrease');
}

/** {@link flatStep}, with what stopped the tool where it builds none. */
export function stepThrough(
  engine: FlatFoldEngineCalls,
  state: number,
  { through, seed }: FoldInsertAt,
  tool: FoldInsertTool
): FoldInsertBuild {
  const scene = engine.scene(state);
  const index = foldPickIndex(scene, engine.landmarks(state, []), []);
  const [p, q] = through.map((sheet) => sheetToScene(scene, sheet));
  const line = p && q && lineThrough(p, q);
  if (!line) return unbuilt('line_misses_paper');
  return stepAlong(engine, state, index, line, seed, 'whole', tool);
}

/** X along a line across a folded model ({@link FoldInsertAcross}), as the Precrease tool builds it on a flat state. */
export function precreaseAcross(
  engine: FlatFoldEngineCalls,
  state: number,
  across: FoldInsertAcross
): FoldInsertBuild {
  return stepAcross(engine, state, across, 'precrease');
}

/**
 * X along a line across a folded model, as `tool` builds it on a flat state.
 * Only a precrease takes a segment of the line: a fold along a segment is
 * not built (`no_segment`).
 */
export function stepAcross(
  engine: FlatFoldEngineCalls,
  state: number,
  { degrees, extent, seed }: FoldInsertAcross,
  tool: FoldInsertTool
): FoldInsertBuild {
  if (extent === 'segment' && tool !== 'precrease') return unbuilt('no_segment');
  const index = foldPickIndex(engine.scene(state), engine.landmarks(state, []), []);
  const middle = paperMiddle(index);
  const radians = (degrees * Math.PI) / 180;
  const line =
    middle &&
    lineThrough(middle, { x: middle.x + Math.cos(radians), y: middle.y + Math.sin(radians) });
  if (!line) return unbuilt('line_misses_paper');
  return stepAlong(engine, state, index, line, seed, extent, tool);
}

const unbuilt = (code: string): FoldInsertBuild => ({ status: 'unbuilt', code });

/**
 * A step along the scene line `line`, as its tool builds one: the line
 * located by two clicks where it meets the paper, the seed resolved as the
 * canvas resolves it, and for a precrease's segment two clicks along the line
 * as located (`useFoldToolPreview`'s `sceneLine`).
 */
function stepAlong(
  engine: FlatFoldEngineCalls,
  state: number,
  index: FoldPickIndex,
  line: FoldModelLine,
  wanted: FoldInsertAt['seed'],
  extent: FoldInsertAcross['extent'],
  tool: FoldInsertTool
): FoldInsertBuild {
  const picks = freePicksAlong(index, line);
  if (!picks) return unbuilt('line_misses_paper');
  let seed: FoldResolvedSeed = FOLD_EVERY_LAYER;
  if (wanted === 'top-flap') {
    // The top flap at the line, as the canvas resolves it (`useFoldLineSection`).
    const tools = {
      tool,
      lineMode: 'free' as const,
      picks,
      swapped: false,
      override: null,
    };
    const probe = lineSectionProbe(tools, index, null);
    if (!probe) return unbuilt('no_line_to_section');
    const sectioned = engine.crossSection(state, probe.line, probe.side);
    if (sectioned.status !== 'ok') return unbuilt(`no_section_${sectioned.refusal.code}`);
    seed = topFlapSeed(sectioned.section);
  } else if (wanted !== 'every-layer') {
    const at = sheetToScene(index.scene, wanted.depth);
    if (!at) return unbuilt('depth_off_paper');
    seed = { scope: 'depth', at: wanted.depth, scene: at, choice: wanted.layers };
  }
  const intent: FoldStepIntent = {
    kind: tool,
    precreaseDirection: 'valley',
    lineMode: 'free',
    picks,
    candidate: null,
    swapped: false,
    seed,
  };
  const whole = buildFoldStep(intent, index);
  if (extent === 'whole' || whole.status !== 'built') return stepBuilt(whole);
  const segment = edgeToMiddle(index, whole.sceneLine);
  if (!segment) return unbuilt('no_segment');
  return stepBuilt(buildFoldStep({ ...intent, extent: segment }, index));
}

/** The step builder's answer as the corpus check counts it. */
function stepBuilt(built: ReturnType<typeof buildFoldStep>): FoldInsertBuild {
  if (built.status === 'unlocated') return unbuilt('unlocated');
  if (built.status === 'refused') return unbuilt(built.refused.refusal.code);
  return { status: 'built', op: built.op, ...(built.choices ? { choices: built.choices } : {}) };
}

/** A click exactly on the point it means, which it snaps to and nothing near. */
const ON_TARGET = { point: 1e-6, line: 1e-6 };

/**
 * A segment of the located line as the Precrease tool takes one: two clicks
 * along it on the folded pane, each taking the point the pane snaps to there
 * (`foldAlongLine`) — where the line first meets the paper's edge, and the
 * middle of its stretch across the paper. Null where the pane offers no
 * point at either.
 */
function edgeToMiddle(index: FoldPickIndex, line: FoldModelLine): FoldPrecreaseExtent | null {
  const along = foldAlongLine(index, line, 'folded');
  const first = along.pieces[0];
  const last = along.pieces[along.pieces.length - 1];
  if (!first || !last) return null;
  const middle = { x: (first[0].x + last[1].x) / 2, y: (first[0].y + last[1].y) / 2 };
  const from = resolveAlongPick(index, along, first[0], ON_TARGET, false);
  const to = resolveAlongPick(index, along, middle, ON_TARGET, false);
  if (!from || !to) return null;
  const extent = foldExtentState('segment', [from, to], null);
  return extent.status === 'ready' ? extent.extent : null;
}

/** The middle of the box around the paper as the folded pane draws it; null for none. */
function paperMiddle(index: FoldPickIndex): Point | null {
  let left = Infinity,
    bottom = Infinity,
    right = -Infinity,
    top = -Infinity;
  for (const { polygon } of index.subfaces) {
    for (const { x, y } of polygon) {
      left = Math.min(left, x);
      right = Math.max(right, x);
      bottom = Math.min(bottom, y);
      top = Math.max(top, y);
    }
  }
  return left <= right && bottom <= top ? { x: (left + right) / 2, y: (bottom + top) / 2 } : null;
}

/** What `repeatOfPrecreases` gives: X as a Repeat of precreases, or what stopped Repeat. */
export type FoldRepeatBuild =
  { status: 'built'; op: FoldRepeatOp } | { status: 'unbuilt'; code: string };

/** A step of the old replay as the session holds it, which Repeat's range reads; pending where it did not land. */
function sessionNodeOf(replay: FoldNodeReplay<number> | undefined): FoldSessionNode {
  if (replay?.state == null) return FOLD_PENDING_NODE;
  return {
    ...FOLD_PENDING_NODE,
    status: 'ok',
    state: { generation: 0, id: replay.state },
    fingerprint: replay.fingerprint,
    path: replay.path,
  };
}

/**
 * The range of precreases a Repeat put in part way repeats here, as the
 * Repeat tool offered it there before any step could go in
 * (`implementation-plans/fold-insert-step.md`, D7): the range the Repeat on
 * screen repeated, where that was precreases; else the step on screen where
 * it is a precrease, else the last precrease before it. Null where no
 * precrease that landed, after a step that landed, comes at or before it.
 * Kept so the corpus's repeat variant asks the same questions it always has.
 */
function precreaseRange(
  entries: readonly FoldPathEntry[],
  cursor: number
): { first: string; last: string } | null {
  const isPrecrease = (entry: FoldPathEntry) => entry.node?.op?.kind === 'precrease';
  const landed = (at: number) => entries[at]?.session.state != null;
  const starts = entries
    .slice(1, cursor + 1)
    .filter((entry, k) => landed(k + 1) && landed(k) && isPrecrease(entry));
  /** The precreases from `start` on, one after another, each landed, through the step on screen. */
  const endsFrom = (start: number) => {
    const ends: FoldPathEntry[] = [];
    for (let at = start; at <= cursor && landed(at) && isPrecrease(entries[at]!); at++)
      ends.push(entries[at]!);
    return ends;
  };
  const here = entries[cursor];
  const op = here?.node?.op;
  if (op?.kind === 'repeat') {
    const first = starts.find((entry) => entry.id === op.source.first);
    const last = first
      ? endsFrom(entries.indexOf(first)).find((entry) => entry.id === op.source.last)
      : undefined;
    if (first?.id && last?.id) return { first: first.id, last: last.id };
  }
  const first = here && starts.includes(here) ? here : starts.at(-1);
  if (!first?.id) return null;
  const ends = endsFrom(entries.indexOf(first));
  const last = here && ends.includes(here) ? here : ends.at(-1);
  return last?.id ? { first: first.id, last: last.id } : null;
}

/**
 * X as the Repeat tool builds it, on screen `after`, from a range of
 * precreases ({@link precreaseRange}), repeated on `after`'s state across the
 * first axis of the state before the range that it prepares on
 * (`repeatAxesAt`, `prepareRepeat`). Unbuilt where no precrease comes at or
 * before `after` (`no_precrease`), or no axis repeats it (`no_axis`, or the
 * last axis's refusal; `repeat_choice` where the mirror asks which order to
 * take).
 */
export function repeatOfPrecreases(
  engine: FoldEngineCalls & FoldEngineCompoundCalls,
  {
    document,
    reader,
    old,
    after,
  }: {
    document: FoldSequenceDocument;
    /** The reader, whose active children choose the path on screen. */
    reader: FoldReaderState;
    old: FoldReplayProgress<number>;
    after: string;
  }
): FoldRepeatBuild {
  const path = foldReaderActivePath(document, reader).map((node) => node.id);
  const shown = path.slice(0, path.indexOf(after) + 1);
  const nodes = new Map(shown.map((id) => [id, sessionNodeOf(old.steps.get(id))]));
  const entries = foldPathEntries(
    document,
    shown,
    sessionNodeOf(old.sheet),
    nodes,
    FOLD_PENDING_NODE
  );
  const cursor = entries.length - 1;
  const chosen = precreaseRange(entries, cursor);
  const range = chosen ? repeatRange(entries, cursor, chosen.first, chosen.last) : null;
  const parent = entries.at(-1)?.session.state;
  const baseline = range?.baseline.session.state;
  const revision = range?.last.session.path;
  if (!range || !parent || !baseline || !revision)
    return { status: 'unbuilt', code: 'no_precrease' };
  const steps: RepeatSourceStep[] = [];
  for (let at = range.start; at <= range.end; at++) {
    const entry = entries[at];
    const before = entries[at - 1]?.session.state;
    const op = entry?.node?.op;
    if (!entry?.id || !op || !before || !entry.session.state)
      return { status: 'unbuilt', code: 'no_precrease' };
    steps.push({
      id: entry.id,
      op,
      ...(entry.node?.choices ? { choices: entry.node.choices } : {}),
      before: before.id,
      after: entry.session.state.id,
    });
  }
  let code = 'no_axis';
  for (const axis of repeatAxesAt(engine, baseline.id)) {
    const prepared = prepareRepeat(engine, {
      parent: parent.id,
      axis: axis.sheet,
      steps,
      source: { first: range.first.id!, last: range.last.id!, revision },
      baseline: range.baseline.id,
    });
    if (prepared.status === 'ready') return { status: 'built', op: prepared.op };
    code = prepared.status === 'choice' ? 'repeat_choice' : prepared.code;
  }
  return { status: 'unbuilt', code };
}

/** A whole-line precrease after the sheet, across the paper at three eighths. */
export const FOLD_INSERT_AFTER_SHEET: FoldInsertAt = {
  after: null,
  through: [
    [0, 0.375],
    [1, 0.375],
  ],
  seed: 'every-layer',
};

/** A petal fold's hinge, the line its two `ends` name: a precrease along it is the classic step before it. */
function petalEnds(document: FoldSequenceDocument, id: string): readonly [SheetPoint, SheetPoint] {
  const step = document.steps.find((each) => each.id === id);
  if (!step || isLockedStep(step) || step.op.kind !== 'petal' || !('ends' in step.op))
    throw new Error(`${id} is no petal fold through two ends`);
  return step.op.ends;
}

export interface FoldInsertCase {
  file: string;
  /** The step part way along the path X goes in after, and the line it folds along there. */
  partWay: (document: FoldSequenceDocument) => FoldInsertAt;
}

/** The fixtures Insert is proved on end to end, each with where X goes part way along its path. */
export const FOLD_INSERT_CASES: readonly FoldInsertCase[] = [
  {
    // After the fold in half, before the import: X's crease stops at the import.
    file: 'fold-regressions/unfold-to-after-import.osf',
    partWay: () => ({
      after: 'fstep-unfold-after-import-2',
      through: [
        [0.25, 0.5],
        [0.25, 1],
      ],
      seed: 'top-flap',
    }),
  },
  {
    // Both diagonals precreased: a crease through the corner the Repeat's source folds.
    file: 'fold-regressions/repeat-after-repeat.osf',
    partWay: () => ({
      after: 'fstep-6111e1f1-a0f4-402e-acb1-4d1efb525794',
      through: [
        [0, 0.25],
        [1, 0.25],
      ],
      seed: 'top-flap',
    }),
  },
  {
    // Its path is one step, so X can go in after the sheet only: a second line there.
    file: 'fold-regressions/repeat-diagonal-precrease.osf',
    partWay: () => ({
      after: null,
      through: [
        [0.5, 0],
        [0.5, 1],
      ],
      seed: 'top-flap',
    }),
  },
  {
    file: 'fold-regressions/collapse-person-step-28.osf',
    partWay: () => ({
      after: 'fstep-person-14',
      through: [
        [0.3, 0.4],
        [0.7, 0.45],
      ],
      seed: 'top-flap',
    }),
  },
  {
    // The preliminary base: the first petal fold's hinge precreased on the front flap.
    file: 'fold-examples/petal-fold.osf',
    partWay: (document) => ({
      after: 'fstep-d46193ff-f93d-409b-91ad-3b86d0387a0e',
      through: petalEnds(document, 'fstep-028e5e48-b9d2-405d-84ba-45ce2411f470'),
      seed: 'top-flap',
    }),
  },
];

/** The case for `file`. */
export function foldInsertCase(file: string): FoldInsertCase {
  const found = FOLD_INSERT_CASES.find((each) => each.file === file);
  if (!found) throw new Error(`no insert case for ${file}`);
  return found;
}

/** What a replay said of a step: how it came out, at which path, at which state, and the code it was refused with. */
export interface FoldReplaySaid {
  status: string;
  path: string | null;
  fingerprint: string | null;
  code: string | null;
}

/**
 * What a replay said of a step, as the checks compare it — a replay's own
 * word, the walk's prediction of it, or a session node.
 */
export function foldReplaySaid(
  replay:
    | {
        status: string;
        path: string | null;
        fingerprint: string | null;
        refusal: { code: string } | null;
      }
    | undefined
): FoldReplaySaid | null {
  return replay
    ? {
        status: replay.status,
        path: replay.path,
        fingerprint: replay.fingerprint,
        code: replay.refusal?.code ?? null,
      }
    : null;
}

/** What a replay refuses an Unfold to step with when the walk recorded its source wrong. */
const RETURN_PIN_REFUSAL = 'return_source_changed';

/**
 * What the engine refuses a Repeat with when the walk recorded its pins
 * wrong: its parent's state, or an entry's. The replay keeps only the
 * refusal's code, `repeat_failed`, for every way a Repeat fails; which one it
 * was is the refusal's `reason` (`repeatExecution.ts`), so it is asked of the
 * engine.
 */
const REPEAT_PIN_REASONS = new Set(['repeat_parent_changed', 'repeat_step_changed']);

/** The pin the engine refuses Repeat `step` on, folded from `parent`: null when it lands, or fails some other way. */
function refusedRepeatPin(
  engine: Pick<FoldEngineCalls, 'step' | 'release'>,
  parent: number,
  step: FoldStep
): string | null {
  const answer = engine.step(parent, step.op, step.choices);
  if (answer.status === 'ok') {
    engine.release([answer.state]);
    return null;
  }
  if (answer.refusal.code !== 'repeat_failed') return null;
  const { reason } = answer.refusal;
  return typeof reason === 'string' && REPEAT_PIN_REASONS.has(reason) ? reason : null;
}

/** Step `id` of `document` as a Repeat, and the state its parent landed in `replay`; null for any other step. */
function repeatAt(
  document: FoldSequenceDocument,
  replay: FoldReplayProgress<number>,
  id: string
): { step: FoldStep; parent: number } | null {
  const step = document.steps.find((each) => each.id === id);
  if (!step || isLockedStep(step) || step.op.kind !== 'repeat') return null;
  const parent = step.parent === null ? replay.sheet.state : replay.steps.get(step.parent)?.state;
  return parent == null ? null : { step, parent };
}

/** Whether `replay` says step `id` broke itself as a Repeat breaks, not from a break above it. */
const brokeAsRepeat = (replay: FoldNodeReplay<number> | undefined, id: string) =>
  replay?.status === 'broken' &&
  replay.refusal?.at === id &&
  replay.refusal.code === 'repeat_failed';

/**
 * An insert written with every step kept, and replayed afresh: what
 * {@link foldInsertMismatches} holds against what. Every step the walk
 * folded is still there, the ones Insert anyway deletes (D9) too — as they
 * were, re-pinned as the walk re-pinned them — so its word on each, a break
 * included, is checked against what the replay says; but for a step the file
 * would not keep as it folded ({@link foldInsertKeptWrite}).
 */
export interface FoldInsertReplayed {
  /** Asked again of a Repeat the replay names only `repeat_failed`. */
  engine: Pick<FoldEngineCalls, 'step' | 'release'>;
  /** The settled replay of the document before the insert. */
  old: FoldReplayProgress<number>;
  /** The walk's word on each step `written` holds under X, and the re-pins it wrote. */
  walk: {
    nodes: ReadonlyMap<string, FoldRebaseNode<number>>;
    repins: ReadonlyMap<string, unknown>;
  };
  /** The document with X in, every step kept as the walk folded it ({@link foldInsertKeptWrite}). */
  written: FoldSequenceDocument;
  /** The replay of `written` from scratch. */
  now: FoldReplayProgress<number>;
  /** X's id, and the state it landed. */
  x: { id: string; fingerprint: string };
}

/** The steps an insert deletes (D9): each the walk names, with every step under it before the insert. */
export function foldInsertDeleted(
  document: FoldSequenceDocument,
  deletes: readonly string[]
): Set<string> {
  const tree = foldStepTree(document.steps);
  return new Set(deletes.flatMap((id) => [...subtreeIds(tree, id)]));
}

/**
 * The write {@link foldInsertMismatches} holds the walk's word to, as
 * `written`, and the word it holds: X in, X's id `id`, and every step the
 * walk folded as it folded it, the ones Insert anyway deletes (D9) too. A
 * step the file would not keep as it folded (`unkept`) no write holds so: it
 * goes, with every step under it, and the walk's word on them with it. Null
 * where the file does not take that write.
 */
export function foldInsertKeptWrite<S>(
  document: FoldSequenceDocument,
  walk: {
    draft: FoldInsertDraft;
    repins: ReadonlyMap<string, FoldStepRepin>;
    nodes: ReadonlyMap<string, FoldRebaseNode<S>>;
  },
  id: string
): { written: FoldSequenceDocument; nodes: ReadonlyMap<string, FoldRebaseNode<S>> } | null {
  const unkept = [...walk.nodes.values()].filter((node) => node.unkept).map((node) => node.id);
  const kept = insertFoldStep(
    document,
    walk.draft,
    { repins: walk.repins, deletes: unkept },
    () => id
  );
  if (!kept) return null;
  const gone = foldInsertDeleted(document, unkept);
  return {
    written: kept.document,
    nodes: new Map([...walk.nodes].filter(([step]) => !gone.has(step))),
  };
}

/**
 * One way the replay of the written document parts from the walk's word, or
 * from the steps the insert leaves alone:
 *
 * - `inserted`: X itself does not replay as it landed;
 * - `predicted`: a step under X replays otherwise than the walk said;
 * - `not_under`: a step the insert does not reach replays otherwise than it
 *   did;
 * - `return_pin`: an Unfold to step refuses the source recorded for it;
 * - `repeat_pin`: a Repeat the walk wrote pins for refuses one (`pin`).
 */
export interface FoldInsertMismatch {
  what: 'inserted' | 'predicted' | 'not_under' | 'return_pin' | 'repeat_pin';
  /** The step: X's id for X itself. */
  id: string;
  /** Its op's kind in the written document; `locked` for one this build cannot read. */
  kind: string;
  /** What the walk predicted, what the old replay said, or for X its landing. */
  expected: FoldReplaySaid | null;
  replayed: FoldReplaySaid | null;
  pin?: string;
  /** The sentence the end-to-end test reports it in. */
  text: string;
}

/** Every way the replay of the written document parts from the walk's word, or from the steps the insert leaves alone. */
export function foldInsertMismatches({
  engine,
  old,
  walk,
  written,
  now,
  x,
}: FoldInsertReplayed): FoldInsertMismatch[] {
  const said = foldReplaySaid;
  const mismatches: FoldInsertMismatch[] = [];
  const kindOf = (id: string) => {
    const step = written.steps.find((each) => each.id === id);
    return step && !isLockedStep(step) ? step.op.kind : 'locked';
  };
  const xNow = now.steps.get(x.id);
  if (xNow?.status !== 'ok' || xNow.fingerprint !== x.fingerprint) {
    const replayed = said(xNow);
    mismatches.push({
      what: 'inserted',
      id: x.id,
      kind: kindOf(x.id),
      expected: {
        status: 'ok',
        path: replayed?.path ?? null,
        fingerprint: x.fingerprint,
        code: null,
      },
      replayed,
      text: `X replays ${JSON.stringify(replayed)}`,
    });
  }
  for (const [id, node] of walk.nodes) {
    const predicted = said(node.replay);
    const replayed = said(now.steps.get(id));
    if (canonicalJson(predicted) === canonicalJson(replayed)) continue;
    mismatches.push({
      what: 'predicted',
      id,
      kind: kindOf(id),
      expected: predicted,
      replayed,
      text: `${id} (${kindOf(id)}, ${node.outcome}${node.code ? ` ${node.code}` : ''}): predicted ${JSON.stringify(predicted)}, replayed ${JSON.stringify(replayed)}`,
    });
  }
  // Steps the insert does not reach fold as they did: X goes in under `after` alone.
  const under = subtreeIds(foldStepTree(written.steps), x.id);
  for (const [id, before] of old.steps) {
    if (under.has(id)) continue;
    const was = said(before);
    const is = said(now.steps.get(id));
    if (canonicalJson(was) === canonicalJson(is)) continue;
    mismatches.push({
      what: 'not_under',
      id,
      kind: kindOf(id),
      expected: was,
      replayed: is,
      text: `${id} (${kindOf(id)}), not under X: was ${JSON.stringify(was)}, replayed ${JSON.stringify(is)}`,
    });
  }
  for (const [id, replay] of now.steps) {
    if (replay.refusal?.code !== RETURN_PIN_REFUSAL) continue;
    mismatches.push({
      what: 'return_pin',
      id,
      kind: kindOf(id),
      expected: said(walk.nodes.get(id)?.replay),
      replayed: said(replay),
      pin: RETURN_PIN_REFUSAL,
      text: `${id} (${kindOf(id)}) refuses its pins: ${RETURN_PIN_REFUSAL}`,
    });
  }
  // A Repeat under X that refuses a pin the walk wrote for it. Where the walk kept the
  // stored op instead (its record or rebuild was refused), that op refusing its old pins on
  // the new parent is the break the walk predicted, which the comparison above checks.
  for (const [id, node] of walk.nodes) {
    if (!walk.repins.has(id) || !brokeAsRepeat(now.steps.get(id), id)) continue;
    const repeat = repeatAt(written, now, id);
    const pin = repeat && refusedRepeatPin(engine, repeat.parent, repeat.step);
    if (!pin) continue;
    mismatches.push({
      what: 'repeat_pin',
      id,
      kind: 'repeat',
      expected: said(node.replay),
      replayed: said(now.steps.get(id)),
      pin,
      text: `${id} (repeat, ${node.outcome}${node.code ? ` ${node.code}` : ''}) refuses its pins: ${pin}`,
    });
  }
  return mismatches;
}

/** An insert written as Insert anyway writes it, and replayed afresh: what {@link foldInsertViolations} holds against what. */
export interface FoldInsertAccepted {
  /** The settled replay of the document before the insert. */
  old: FoldReplayProgress<number>;
  /** The steps the write was to delete, each with every step under it ({@link foldInsertDeleted}). */
  deleted: ReadonlySet<string>;
  written: FoldSequenceDocument;
  /** The replay of `written` from scratch. */
  now: FoldReplayProgress<number>;
}

/**
 * One way an insert written as Insert anyway writes it leaves the sequence
 * other than D9 promises: a step that was OK before, and is still there, no
 * longer replays OK — Changed, or Broken (`not_ok`); a step that was
 * Changed before, and is still there, is Broken now (`broken`): an insert
 * never leaves a step that no longer folds; or a step it deletes is still
 * there (`kept`).
 */
export interface FoldInsertViolation {
  what: 'not_ok' | 'broken' | 'kept';
  id: string;
  /** Its status now; null for none. */
  now: string | null;
  /** The sentence a check reports it in. */
  text: string;
}

/** Every way an insert written as Insert anyway writes it breaks D9's promise, over a fresh replay. */
export function foldInsertViolations({
  old,
  deleted,
  written,
  now,
}: FoldInsertAccepted): FoldInsertViolation[] {
  const violations: FoldInsertViolation[] = [];
  const writtenIds = new Set(written.steps.map((step) => step.id));
  for (const [id, before] of old.steps) {
    const status = now.steps.get(id)?.status ?? null;
    if (deleted.has(id)) {
      if (!writtenIds.has(id) && status === null) continue;
      violations.push({ what: 'kept', id, now: status, text: `${id}, deleted, is still there` });
    } else if (before.status === 'ok' && status !== 'ok') {
      violations.push({ what: 'not_ok', id, now: status, text: `${id} was OK, now ${status}` });
    } else if (before.status === 'changed' && status === 'broken') {
      violations.push({ what: 'broken', id, now: status, text: `${id} was Changed, now broken` });
    }
  }
  return violations;
}
