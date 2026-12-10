/**
 * Insert end to end over the real bridge, as both its tests set it up — the
 * walk's (`foldRebase.wasm.test.ts`) and the session's
 * (`fold/session/foldSessionInsert.wasm.test.ts`): a fixture opened as the
 * app opens a project, where X goes in each, and X built as the Precrease
 * tool builds it on a flat state.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseNativeProjectFile } from '../../lib/nativeProjectFile';
import { lineThrough } from '../canvas/foldCanvasGeometry';
import { foldPickIndex, sheetToScene } from '../canvas/foldPicking';
import {
  initialFoldReaderState,
  readFoldReaderState,
  settleFoldReaderState,
  type FoldReaderState,
} from '../document/foldReaderState';
import {
  isLockedStep,
  type FoldChoices,
  type FoldOp,
  type FoldSequenceDocument,
  type SheetPoint,
} from '../document/foldSequenceDocument';
import { readFoldSequences } from '../document/foldSequenceFile';
import type { FlatFoldEngineCalls } from '../engine/foldFlatScenes.fixtures';
import { buildFoldStep, freePicksAlong, type FoldStepIntent } from '../tools/foldStepBuilder';
import { FOLD_EVERY_LAYER, type FoldResolvedSeed } from '../tools/foldToolState';
import { lineSectionProbe, topFlapSeed } from '../tools/topFlapSeed';

const FIXTURES = resolve(process.cwd(), '../../tests/fixtures');

/** A fixture's shown sequence, and the reader's place in it as the project saved it. */
export function openedFoldFixture(file: string): {
  document: FoldSequenceDocument;
  reader: FoldReaderState;
} {
  const text = readFileSync(resolve(FIXTURES, file), 'utf8');
  const project = parseNativeProjectFile(text);
  const [held] = readFoldSequences(project.workspace.foldSequences);
  if (!held) throw new Error(`${file}: no sequence`);
  const { document } = held;
  const saved = readFoldReaderState(
    (JSON.parse(text) as { workspace?: { viewState?: { fold?: unknown } } }).workspace?.viewState
      ?.fold
  );
  const reader = saved
    ? settleFoldReaderState(saved, document)
    : initialFoldReaderState(document.id);
  return { document, reader };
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

/** X as the Precrease tool builds it on a flat state: two clicks along the line, a whole-line precrease. */
export function flatPrecrease(
  engine: FlatFoldEngineCalls,
  state: number,
  { through, seed: wanted }: FoldInsertAt
): { op: FoldOp; choices?: FoldChoices } {
  const scene = engine.scene(state);
  const index = foldPickIndex(scene, engine.landmarks(state, []), []);
  const [p, q] = through.map((sheet) => sheetToScene(scene, sheet));
  const line = p && q && lineThrough(p, q);
  const picks = line && freePicksAlong(index, line);
  if (!picks) throw new Error('the line misses the paper');
  const intent = (seed: FoldResolvedSeed): FoldStepIntent => ({
    kind: 'precrease',
    precreaseDirection: 'valley',
    lineMode: 'free',
    picks,
    candidate: null,
    swapped: false,
    seed,
  });
  let seed = FOLD_EVERY_LAYER;
  if (wanted === 'top-flap') {
    // The top flap at the line, as the canvas resolves it (`useFoldLineSection`).
    const tools = {
      tool: 'precrease' as const,
      lineMode: 'free' as const,
      picks,
      swapped: false,
      override: null,
    };
    const probe = lineSectionProbe(tools, index, null);
    if (!probe) throw new Error('no line to section');
    const sectioned = engine.crossSection(state, probe.line, probe.side);
    if (sectioned.status !== 'ok') throw new Error(`no section: ${JSON.stringify(sectioned)}`);
    seed = topFlapSeed(sectioned.section);
  } else if (wanted !== 'every-layer') {
    const at = sheetToScene(scene, wanted.depth);
    if (!at) throw new Error(`${wanted.depth} is off the paper`);
    seed = { scope: 'depth', at: wanted.depth, scene: at, choice: wanted.layers };
  }
  const built = buildFoldStep(intent(seed), index);
  if (built.status !== 'built') throw new Error(`not built: ${JSON.stringify(built)}`);
  return { op: built.op, ...(built.choices ? { choices: built.choices } : {}) };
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

/**
 * What a replay said of a step, as the tests compare it — a replay's own
 * word, the walk's prediction of it, or a session node: how it came out, at
 * which path, at which state, and the code it was refused with.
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
) {
  return replay
    ? {
        status: replay.status,
        path: replay.path,
        fingerprint: replay.fingerprint,
        code: replay.refusal?.code ?? null,
      }
    : null;
}
