/**
 * The generated Fold fixtures: each built here from a few folds chosen for
 * the check that uses it, landed through the real engine, and written as the
 * app saves a project. By default this checks that every committed file is
 * exactly what it builds; `FOLD_FIXTURES_WRITE=1` writes them instead:
 *
 * ```sh
 * FOLD_FIXTURES_WRITE=1 npx vitest run src/fold/document/foldTechniqueFixtures.wasm.test.ts
 * ```
 *
 * Every point is a sheet point. A line or a seed the folded paper picks is
 * found by asking the engine what lies at a model point, as a click would.
 *
 * Skipped when the bridge has not been built (a fresh worktree before
 * `build:wasm`); CI builds it before the web tests run.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyIsometry, invertIsometry } from '../canvas/foldCanvasGeometry';
import { createFoldEngineCalls, type FoldEngineCalls } from '../engine/foldEngineCalls';
import { isFoldCompoundOp } from '../engine/foldEngineCompoundWire';
import {
  createFoldEngineCompoundCalls,
  type FoldEngineCompoundCalls,
} from '../engine/foldEngineCompoundCalls';
import { createFoldEngineIoCalls, type FoldEngineIoCalls } from '../engine/foldEngineIoCalls';
import type { FoldEngineOutcome } from '../engine/foldEngineWire';
import { withFlatScenes, type FlatScenes } from '../engine/foldFlatScenes.fixtures';
import { foldStateFrame, sheetToScene } from '../sequence/foldStateFrame';
import { createNativeProjectFile, serializeNativeProjectFile } from '../../lib/nativeProjectFile';
import {
  FOLD_DEFAULT_PAPER_STYLE,
  FOLD_SEQUENCE_FORMAT_VERSION,
  SQUARE_PAPER,
  type FoldChoices,
  type FoldDirection,
  type FoldWorkingPlane,
  isLockedStep,
  type FoldOp,
  type FoldPaper,
  type FoldPlainOp,
  type FoldPleatOp,
  type FoldSquashOp,
  type FoldPrecreaseOp,
  type FoldReverseOp,
  type FoldSeed,
  type FoldSequenceDocument,
  type FoldStep,
  type SheetPoint,
} from './foldSequenceDocument';
import { readFoldSequence, writeFoldSequences } from './foldSequenceFile';

const ROOT = process.cwd();
const WASM = resolve(ROOT, 'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm');
const FIXTURES = resolve(ROOT, '../../tests/fixtures');
const WRITE = process.env.FOLD_FIXTURES_WRITE === '1';
const available = existsSync(WASM);

/** The app version and the time every generated file is stamped with, so a rebuild is the same bytes. */
const STAMP = { appVersion: '0.10.0', now: new Date('2026-11-27T00:00:00.000Z') };

type Point = readonly [number, number];
type Engine = {
  calls: FlatScenes<FoldEngineCalls>;
  compound: FoldEngineCompoundCalls;
  io: FoldEngineIoCalls;
};

async function engine(): Promise<Engine> {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  const raw = new wasm.FoldEngine();
  return {
    calls: withFlatScenes(createFoldEngineCalls(raw)),
    compound: createFoldEngineCompoundCalls(raw),
    io: createFoldEngineIoCalls(raw),
  };
}

function landed<T>(outcome: FoldEngineOutcome<T>, what: string): T {
  if (outcome.status !== 'ok') throw new Error(`${what}: ${JSON.stringify(outcome)}`);
  return outcome;
}

const T22 = Math.SQRT2 - 1;
const ALL: FoldSeed = { scope: 'all' };

const free = (a: Point, b: Point) => ({ via: 'free' as const, through: [a, b] as const });
const plain = (
  kind: 'valley' | 'mountain',
  a: Point,
  b: Point,
  moving: Point,
  seed: FoldSeed = ALL
): FoldPlainOp => ({
  kind,
  line: free(a, b),
  moving,
  seed,
  landing: { kind: 'outer' },
});
const precrease = (
  a: Point,
  b: Point,
  moving: Point,
  direction: FoldDirection = 'valley'
): FoldPrecreaseOp => ({
  kind: 'precrease',
  line: free(a, b),
  moving,
  seed: ALL,
  direction,
});

/** One sequence being built: each step landed on its parent as it is added. */
class Sequence {
  readonly steps: FoldStep[] = [];
  private readonly states = new Map<string, number>();
  private readonly sheet: number;
  private last: string | null = null;

  constructor(
    readonly e: Engine,
    readonly slug: string,
    paper: FoldPaper
  ) {
    this.sheet = landed(e.calls.sheet(paper), 'sheet').state;
  }

  /** The state a step landed, or the sheet for null. */
  state(id: string | null = this.last): number {
    if (id === null) return this.sheet;
    const state = this.states.get(id);
    if (state === undefined) throw new Error(`no step ${id}`);
    return state;
  }

  /** Lands `op` on `parent` (the last step by default) and records it. */
  add(
    note: string,
    op: FoldOp,
    options: { choices?: FoldChoices; parent?: string | null } = {}
  ): string {
    const parent = options.parent === undefined ? this.last : options.parent;
    const id = `fstep-${this.slug}-${this.steps.length + 1}`;
    const result = landed(
      this.e.calls.step(this.state(parent), op, options.choices),
      `${this.slug} ${id}`
    );
    this.states.set(id, result.state);
    this.steps.push({
      id,
      parent,
      op,
      ...(options.choices ? { choices: options.choices } : {}),
      expect: result.fingerprint,
      note,
    });
    this.last = id;
    return id;
  }

  /** The sheet point the viewer sees at a model point. */
  seen(at: Point, state = this.state()): SheetPoint {
    const top = this.e.calls.topVisibleAt(state, at);
    if (!top) throw new Error(`${this.slug}: nothing seen at ${at}`);
    return top.sheet;
  }

  /** Where a sheet point lies in the model (the scene, the view being the identity in every use here). */
  image(at: SheetPoint, state = this.state()): Point {
    const point = sheetToScene(foldStateFrame(this.e.calls.scene(state)), at);
    if (!point) throw new Error(`${this.slug}: ${at} is off the paper`);
    return point;
  }
}

interface Fixture {
  folder: 'fold-examples';
  slug: string;
  title: string;
  paper?: FoldPaper;
  build(sequence: Sequence): void;
}

/** A reverse fold through the layers at the model point `tip`, along the line through two model points, at its even opening. */
function reverse(
  seq: Sequence,
  kind: FoldReverseOp['kind'],
  a: Point,
  b: Point,
  tip: Point
): { op: FoldReverseOp; choices?: FoldChoices } {
  const at = seq.seen(tip);
  const op: FoldReverseOp = {
    kind,
    line: free(seq.seen(a), seq.seen(b)),
    moving: at,
    seed: { scope: 'depth', at, layers: 1 },
  };
  const answer = landed(
    seq.e.compound.compoundAnalysis(seq.state(), op),
    `${seq.slug} reverse analysis`
  );
  if (answer.family !== 'reverse') throw new Error('not a reverse');
  const openings = answer.analysis.flaps[0]?.openings ?? [];
  const even = openings.find((opening) => opening.upper.length === opening.lower.length);
  return even ? { op, choices: { opening: [even.stored] } } : { op };
}

/** The steps of the fish base: the diagonal and the four corner bisectors precreased, then the two rabbit ears they fold. */
function fishBase(seq: Sequence): void {
  const s = 2 - Math.SQRT2;
  seq.add(
    'Precrease the diagonal from the bottom left corner to the top right.',
    precrease([0, 0], [1, 1], [0.9, 0.1])
  );
  seq.add(
    'Precrease the bisector of the bottom left corner below the diagonal.',
    precrease([0, 0], [1, T22], [0.9, 0.05])
  );
  seq.add(
    'Precrease the bisector of the top right corner below the diagonal.',
    precrease([1, 1], [s, 0], [0.95, 0.1])
  );
  seq.add(
    'Precrease the bisector of the bottom left corner above the diagonal.',
    precrease([0, 0], [T22, 1], [0.05, 0.9])
  );
  seq.add(
    'Precrease the bisector of the top right corner above the diagonal.',
    precrease([1, 1], [0, s], [0.1, 0.95])
  );
  // Each ear's ray a whole direction off every crease, so the nearest the engine offers is never a tie.
  seq.add(
    'Rabbit-ear the triangle below the diagonal along its precreases, its ear toward the right edge.',
    {
      kind: 'rabbit-ear',
      corners: [
        [0, 0],
        [1, 0],
        [1, 1],
      ],
      emergent: [1, 0],
      seed: { scope: 'depth', at: [0.8, 0.12], layers: 1 },
      stayer: [0.2, 0.8],
      direction: 'valley',
    }
  );
  seq.add(
    'Rabbit-ear the triangle above the diagonal the same way, its ear toward the top edge: the fish base.',
    {
      kind: 'rabbit-ear',
      corners: [
        [0, 0],
        [0, 1],
        [1, 1],
      ],
      emergent: [0, 1],
      seed: { scope: 'depth', at: [0.12, 0.8], layers: 1 },
      stayer: [0.95, 0.5],
      direction: 'valley',
    }
  );
}

/** The tuck: two bottom corners folded in on steep lines, then the top folded down under both. */
function tuckUnderTwoFlaps(seq: Sequence): void {
  seq.add(
    'Valley fold the bottom left corner in, along the line from (0, 0.2) to (0.5, 0).',
    plain('valley', [0, 0.2], [0.5, 0], [0.02, 0.02])
  );
  seq.add(
    'Valley fold the bottom right corner in, along the line from (1, 0.2) to (0.5, 0).',
    plain('valley', [1, 0.2], [0.5, 0], [0.98, 0.02])
  );
  seq.add(
    'Valley fold the top down along y = 0.64 and tuck it under both corner flaps, above the sheet.',
    {
      kind: 'valley',
      line: free([0, 0.64], [1, 0.64]),
      seed: { scope: 'depth', at: [0.5, 0.95], layers: 1 },
      landing: {
        kind: 'against',
        targets: [
          [0.05, 0.05],
          [0.95, 0.05],
        ],
      },
    }
  );
}

/** A FOLD crease pattern of the unit square from its creases, sheet points, the border split at every end on it. */
function foldText(creases: readonly (readonly [Point, Point, 'M' | 'V'])[]): string {
  const vertices: Point[] = [];
  const id = (p: Point) => {
    let i = vertices.findIndex((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-9);
    if (i < 0) i = vertices.push(p) - 1;
    return i;
  };
  const edges: [number, number][] = [];
  const letters: string[] = [];
  const ends = creases.flatMap(([a, b]) => [a, b]);
  const sides: [Point, Point][] = [
    [
      [0, 0],
      [1, 0],
    ],
    [
      [1, 0],
      [1, 1],
    ],
    [
      [1, 1],
      [0, 1],
    ],
    [
      [0, 1],
      [0, 0],
    ],
  ];
  for (const [p, q] of sides) {
    const along = (v: Point) => (v[0] - p[0]) * (q[0] - p[0]) + (v[1] - p[1]) * (q[1] - p[1]);
    const on = [
      p,
      q,
      ...ends.filter(
        (v) => Math.abs((q[0] - p[0]) * (v[1] - p[1]) - (q[1] - p[1]) * (v[0] - p[0])) < 1e-9
      ),
    ];
    const sorted = [...new Map(on.map((v) => [along(v).toFixed(9), v])).values()].sort(
      (u, v) => along(u) - along(v)
    );
    for (let k = 0; k + 1 < sorted.length; k++) {
      edges.push([id(sorted[k]!), id(sorted[k + 1]!)]);
      letters.push('B');
    }
  }
  for (const [a, b, letter] of creases) {
    edges.push([id(a), id(b)]);
    letters.push(letter);
  }
  // FOLD's y runs up the sheet; the sheet's runs down.
  return JSON.stringify({
    vertices_coords: vertices.map(([x, y]) => [x, 1 - y]),
    edges_vertices: edges,
    edges_assignment: letters,
  });
}

/**
 * The Import CP of a crease pattern written by hand after the parent, as a
 * branch beside the step it checks: the layer order the one whose stack at
 * the model point `witness` holds the sheet regions `expected` names, top
 * first (`region` names a sheet point's).
 */
function control(
  seq: Sequence,
  parent: string,
  note: string,
  cp: string,
  witness: Point,
  region: (p: SheetPoint) => string,
  expected: readonly string[] | null
): void {
  const opened = landed(
    seq.e.io.importCp({ format: 'fold', text: cp }, { kind: 'after', state: seq.state(parent) }),
    `${seq.slug} import`
  );
  const sizes = opened.components.map((c) => c.orders);
  const choices =
    sizes.length === 0
      ? [[]]
      : Array.from({ length: sizes[0]! }, (_, k) => [k, ...sizes.slice(1).map(() => 0)]);
  if (sizes.length > 1) throw new Error(`${seq.slug}: more than one component`);
  const matches = choices.filter((choice) => {
    const picked = landed(seq.e.io.importPick(opened.import, choice), `${seq.slug} pick`);
    if (!expected) return true;
    const scene = seq.e.calls.scene(picked.state);
    const cell = scene.subfaces.find((c) =>
      inside(
        c.polygon.map((p) => [p.x, p.y] as const),
        witness
      )
    );
    const stack = (cell?.faces_top_to_bottom ?? []).map((f) => {
      const p = applyIsometry(invertIsometry(scene.face_transforms[f]!), {
        x: witness[0],
        y: witness[1],
      });
      return region([p.x, p.y]);
    });
    return JSON.stringify(stack) === JSON.stringify(expected);
  });
  if (matches.length !== 1)
    throw new Error(`${seq.slug}: ${matches.length} orders hold the expected stack`);
  const picked = landed(seq.e.io.importPick(opened.import, matches[0]!), `${seq.slug} pick`);
  seq.add(note, picked.op, { parent });
}

function inside(ring: readonly Point[], [x, y]: Point): boolean {
  let within = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) within = !within;
  }
  return within;
}

/** A saved partial turn names the material face its letter is read on.
 * Convert the worked example's viewer-relative letter to that face's front. */
function stand(seq: Sequence, parent: string | null, op: FoldPlainOp): FoldPlainOp {
  const poses = seq.e.calls.poses(seq.state(parent));
  const face = poses.faces[0]!;
  const on: [number, number] = [0, 0];
  for (const v of face.ring) {
    const point = poses.sheet_points[v]!;
    on[0] += point.x / face.ring.length;
    on[1] += point.y / face.ring.length;
  }
  const frontSeen = face.pose.r[2][2] > 0 !== poses.view.flipped;
  const kind = frontSeen ? op.kind : op.kind === 'valley' ? 'mountain' : 'valley';
  return { ...op, kind, angle: 90, on };
}

/** Exercise the same saved technique in both orientations, starting from the
 * worked example's actual layer choices. The two wall seeds raise opposite
 * sides of its short corner crease. All references are material points. */
interface StandingExample {
  example: string;
  step: number;
  letter: FoldDirection;
  edge: [Point, Point];
  corner: Point;
  panel: Point;
  on: Point;
  seen: FoldWorkingPlane['seen'];
}

const STANDING_EXAMPLES: StandingExample[] = [
  {
    example: 'inside-reverse-nested-pairs',
    step: 3,
    letter: 'valley',
    edge: [
      [1, 0.56],
      [0.946, 0.5],
    ],
    corner: [0.982, 0.52],
    panel: [0.775, 0.75],
    on: [0.8092, 0.712],
    seen: 'front',
  },
  {
    example: 'kite-outside-reverse',
    step: 5,
    letter: 'valley',
    edge: [
      [1, 0.049705627485],
      [0.88, 0],
    ],
    corner: [0.96, 0.016568542495],
    panel: [0.666666666667, 0.138071187458],
    on: [0.72, 0.115979797464],
    seen: 'front',
  },
  {
    example: 'crimp',
    step: 2,
    letter: 'valley',
    edge: [
      [0, 0.94],
      [0.12, 1],
    ],
    corner: [0.04, 0.98],
    panel: [0.5, 0.75],
    on: [0.424, 0.788],
    seen: 'front',
  },
  {
    example: 'crimp',
    step: 3,
    letter: 'valley',
    edge: [
      [0, 0.94],
      [0.12, 1],
    ],
    corner: [0.04, 0.98],
    panel: [0.5, 0.75],
    on: [0.424, 0.788],
    seen: 'front',
  },
  {
    example: 'petal-fold',
    step: 12,
    letter: 'mountain',
    edge: [
      [0, 0.94],
      [0.024852813742, 0.94],
    ],
    corner: [0.008284271247, 0.96],
    panel: [0.069035593729, 0.666666666667],
    on: [0.069035593729, 0.333333333333],
    seen: 'front',
  },
  {
    example: 'rabbit-ear-precreased',
    step: 6,
    letter: 'valley',
    edge: [
      [0, 0.950294372515],
      [0.049705627485, 1],
    ],
    corner: [0.016568542495, 0.983431457505],
    panel: [0.176776695297, 0.823223304703],
    on: [0.823223304703, 0.176776695297],
    seen: 'front',
  },
  {
    example: 'swivel-fold',
    step: 2,
    letter: 'valley',
    edge: [
      [0, 0.88],
      [0.12, 1],
    ],
    corner: [0.04, 0.96],
    panel: [0.333333333333, 0.666666666667],
    on: [0.666666666667, 0.333333333333],
    seen: 'front',
  },
  {
    example: 'swivel-on-edge',
    step: 7,
    letter: 'valley',
    edge: [
      [0.56, 0],
      [0.5, 0.06],
    ],
    corner: [0.52, 0.02],
    panel: [0.666666666667, 0.166666666667],
    on: [0.333333333333, 0.833333333333],
    seen: 'front',
  },
  {
    example: 'swivel-inside',
    step: 7,
    letter: 'valley',
    edge: [
      [0.56, 0],
      [0.5, 0.06],
    ],
    corner: [0.52, 0.02],
    panel: [0.666666666667, 0.166666666667],
    on: [0.333333333333, 0.833333333333],
    seen: 'front',
  },
];

function standingExamples(seq: Sequence): void {
  const copied = new Map<string, string>();
  for (const sample of STANDING_EXAMPLES) {
    const file = JSON.parse(
      readFileSync(resolve(FIXTURES, 'fold-examples', sample.example + '.osf'), 'utf8')
    );
    const steps = readFoldSequence(file.workspace.foldSequences[0])!.document.steps;
    const source = steps[sample.step - 1]!;
    if (isLockedStep(source)) throw new Error('locked technique');
    const copy = (id: string | null): string | null => {
      if (!id) return null;
      const key = sample.example + id;
      const known = copied.get(key);
      if (known) return known;
      const step = steps.find((s) => s.id === id)!;
      if (isLockedStep(step)) throw new Error('locked preparation');
      const made = seq.add(step.note ?? 'Prepare the paper.', step.op, {
        parent: copy(step.parent),
        choices: step.choices,
      });
      copied.set(key, made);
      return made;
    };
    const parent = copy(source.parent);
    if (!isFoldCompoundOp(source.op)) throw new Error('expected a compound tool');
    for (const [index, moving] of [sample.corner, sample.panel].entries()) {
      const where = index === 0 ? 'beside the standing corner' : 'on the upright panel';
      const raised = seq.add(
        index === 0 ? 'Raise the small corner to 90°.' : 'Raise the working panel to 90°.',
        stand(seq, parent, plain(sample.letter, ...sample.edge, moving)),
        { parent }
      );
      const op = { ...source.op, plane: { on: sample.on, seen: sample.seen } };
      seq.add(`Make the ${source.op.kind} fold ${where}.`, op, {
        parent: raised,
        choices: source.choices,
      });
    }
  }
}

/** The traditional square base has a closed point and two different
 * pockets. Sink and unsink the same material with its remote layers raised. */
function standingSinks(seq: Sequence): void {
  const text = readFileSync(resolve(FIXTURES, 'fold-samples/preliminary-base.fold'), 'utf8');
  const opened = landed(
    seq.e.io.importCp(
      { format: 'fold', text, sample: true },
      { kind: 'empty', startSide: 'front' }
    ),
    'square base'
  );
  const base = seq.add(
    'Import the traditional square base.',
    landed(seq.e.io.importPick(opened.import, []), 'square base order').op
  );
  const plane = { on: [0.28, 0.14], seen: 'front' } as const;
  const line = free([0.35, 0.35], [0.2, 0.5]);
  const seed = { scope: 'flaps', at: [[0.35, 0.45]] } as const;
  for (const moving of [
    [0.04, 0.02],
    [1 / 3, 1 / 6],
  ] as const) {
    const raised = seq.add(
      'Fold the corner or the working panel to 90°.',
      stand(seq, base, plain('valley', [0.06, 0], [0.06, 0.06], moving)),
      { parent: base }
    );
    const op = { kind: 'open-sink', plane, line, seed } as const;
    const sunk = seq.add('Open-sink the point while its base is standing.', op, { parent: raised });
    seq.add(
      'Pull the same tip back out along its folded ring.',
      {
        kind: 'unsink',
        plane,
        line: { via: 'crease', at: [0.275, 0.425] },
        seed,
      },
      { parent: sunk }
    );
    const closed = { ...op, kind: 'closed-sink' } as const;
    const asked = landed(
      seq.e.compound.compoundAnalysis(seq.state(raised), closed),
      'closed sink pockets'
    );
    if (asked.family !== 'sink') throw new Error('expected a sink');
    expect(asked.analysis.pockets).toHaveLength(2);
    for (const pocket of asked.analysis.pockets) {
      seq.add('Closed-sink the point into the marked pocket.', closed, {
        parent: raised,
        choices: { pocket: [pocket.stored.above, pocket.stored.below] },
      });
    }
  }
}

/** Drawn and multi-ply squash hinges, a two-ended swivel and a tuck
 * under two separate flaps, each on the same sheet as a standing corner. */
function standingPockets(seq: Sequence): void {
  const raise = (parent: string, a: Point, b: Point, moving: Point) =>
    seq.add('Raise the small corner to 90°.', stand(seq, parent, plain('valley', a, b, moving)), {
      parent,
    });
  const diag = seq.add(
    'Valley fold the square across its diagonal.',
    plain('valley', [0, 0], [1, 1], [0, 1])
  );
  const corner = seq.add(
    'Fold the tip over to form a flap.',
    plain('valley', [0.75, 0.75], [0.875, 0], [1, 0]),
    { parent: diag }
  );
  const drawn = raise(corner, [0.09, 0.86], [0, 0.89], [0.03, 0.875]);
  seq.add(
    'Squash the end of the flap along a drawn hinge.',
    {
      kind: 'squash',
      plane: { on: [0.368, 0.9], seen: 'front' },
      flap: [0.05, 0.1],
      direction: 'valley',
      hinge: { line: free([0.55, 0.05], [0.32, 0.28]) },
    },
    { parent: drawn }
  );

  const first = seq.add(
    'Fold the bottom left half across the other diagonal.',
    plain('valley', [1, 0], [0, 1], [0.2, 0.2]),
    { parent: null }
  );
  const across = (a: Point, b: Point, moving: Point, parent: string) =>
    plain(
      'valley',
      seq.seen(a, seq.state(parent)),
      seq.seen(b, seq.state(parent)),
      seq.seen(moving, seq.state(parent))
    );
  const second = seq.add(
    'Fold the upper left layers to the right along the diagonal.',
    across([0.56, 0.56], [0.9, 0.9], [0.6, 0.9], first),
    { parent: first }
  );
  const plies = seq.add(
    'Fold the stacked tip to make a four-ply flap.',
    across([0.85, 0.7], [0.94, 0.52], [0.97, 0.94], second),
    { parent: second }
  );
  const layered = raise(plies, [0, 0.952], [0.06, 0.94], [0.02, 0.964]);
  seq.add(
    'Squash the four-ply flap at its first opening from the back.',
    {
      kind: 'squash',
      plane: { on: [1 / 15, 4 / 15], seen: 'back' },
      flap: [0.89, 0.67],
      direction: 'valley',
      opening: 1,
    },
    { parent: layered }
  );

  const left = seq.add(
    'Fold the left quarter toward the middle.',
    plain('valley', [0.25, 0], [0.25, 1], [0.1, 0.5]),
    { parent: null }
  );
  const right = seq.add(
    'Fold the right quarter toward the middle.',
    plain('valley', [0.75, 0], [0.75, 1], [0.9, 0.5]),
    { parent: left }
  );
  const pair = raise(right, [0.22, 1], [0.25, 0.88], [0.24, 0.96]);
  const end = (x: number, sign: number) => ({
    valley: { line: free([x, 0.25], [x + sign * 0.1, 0.35]) },
    mountain: { line: free([x, 0.25], [x + sign * 0.1, 0.15]) },
  });
  const swivel = {
    kind: 'swivel',
    via: 'valley-mountain',
    plane: { on: [0.875, 0.5], seen: 'back' },
    ...end(0.25, -1),
  } as const;
  seq.add('Swivel the left flap along the drawn valley and mountain.', swivel, { parent: pair });
  seq.add(
    'Swivel both ends together along their two crease pairs.',
    { ...swivel, otherEnd: end(0.75, 1) },
    { parent: pair }
  );

  const flap = seq.add(
    'Fold in the bottom left corner.',
    plain('valley', [0, 0.2], [0.5, 0], [0.02, 0.02]),
    { parent: null }
  );
  const flaps = seq.add(
    'Fold in the bottom right corner.',
    plain('valley', [1, 0.2], [0.5, 0], [0.98, 0.02]),
    { parent: flap }
  );
  const tuck = raise(flaps, [0, 0.176], [0.06, 0.176], [0.02, 0.184]);
  seq.add(
    'Tuck the top flap under both lower flaps.',
    {
      kind: 'tuck',
      plane: { on: [5 / 6, 1 / 15], seen: 'front' },
      line: free([0, 0.64], [1, 0.64]),
      seed: { scope: 'depth', at: [0.5, 0.95], layers: 1 },
      direction: 'valley',
      target: [0.05, 0.05],
      additionalTargets: [[0.95, 0.05]],
    },
    { parent: tuck }
  );
}

/** The longer brim of an offset paper hat leaves room to stand one of
 * its corners. The closed pocket still has several independent layer orders. */
function standingHat(seq: Sequence): void {
  const width = 0.625;
  const middle = width / 2;
  const top = 0.55;
  const brim = top - middle;
  const fold = (
    note: string,
    kind: FoldDirection,
    a: Point,
    b: Point,
    at: Point,
    oneLayer = false
  ) => {
    const along = (t: number): Point =>
      seq.seen([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
    const moving = seq.seen(at);
    const seed = oneLayer ? { scope: 'depth' as const, at: moving, layers: 1 } : ALL;
    return seq.add(note, plain(kind, along(0.3), along(0.7), moving, seed));
  };
  seq.add('Precrease the centre of the hat.', precrease([middle, 0], [middle, 1], [0.05, 0.5]));
  fold(
    'Fold the top down, leaving a longer front brim.',
    'valley',
    [0, top],
    [width, top],
    [0.3, 0.95]
  );
  fold('Fold the upper left corner down.', 'valley', [middle, top], [0, brim], [0.02, top - 0.02]);
  fold(
    'Fold the upper right corner down.',
    'valley',
    [middle, top],
    [width, brim],
    [width - 0.02, top - 0.02]
  );
  fold('Fold the front brim up.', 'valley', [0, brim], [width, brim], [0.2, brim / 2], true);
  const hat = fold(
    'Fold the back brim up behind the hat.',
    'mountain',
    [0, brim],
    [width, brim],
    [0.2, brim / 2]
  );
  const corner: Point = [0.035 / 3, 0.01155 / 3];
  const raised = seq.add(
    'Raise the free corner of the long brim to 90°.',
    stand(
      seq,
      hat,
      plain('mountain', [0.035, 0], [0, 0.01155], corner, { scope: 'flaps', at: [corner] })
    )
  );
  const op: FoldSquashOp = {
    kind: 'squash',
    flap: [0.3925, 0.5225],
    direction: 'valley',
    opening: 3,
    plane: { on: [0.1, 0.1], seen: 'back' },
  };
  const asked = landed(seq.e.compound.compoundAnalysis(seq.state(raised), op), 'hat pocket');
  expect(asked).toMatchObject({ family: 'vertex', analysis: { closed: true, opening: 3 } });
  const order = (index: number) =>
    landed(seq.e.compound.orderSelection(seq.state(raised), op, undefined, { index }), 'hat order');
  const count = order(0).count.orders;
  expect(count).toBeGreaterThan(1);
  for (let index = 0; index < count; index++) {
    const completion = order(index).completion;
    if (!completion) throw new Error('closed pocket has no stored order');
    seq.add(`Squash the pocket between its walls and take brim order ${index + 1}.`, op, {
      parent: raised,
      choices: { completion },
    });
  }
}

const FIXTURES_BUILT: readonly Fixture[] = [
  {
    folder: 'fold-examples',
    slug: 'stacked-reverse-on-standing-paper',
    title: 'Reverse one of two stacked flaps',
    build(seq) {
      seq.add(
        'Fold the square in half along its diagonal.',
        plain('valley', [1, 0], [0, 1], [0, 0])
      );
      seq.add(
        'Fold the triangle in half to stack its two tips.',
        plain('valley', [0.5, 0.5], [1, 1], [0.4, 0.9])
      );
      const corner: Point = [1 / 32, 3 / 32];
      const raised = seq.add('Stand the opposite corner at 90°.', {
        ...plain('mountain', [0, 0.25], [0.125, 0.125], corner),
        angle: 90,
        on: corner,
      });
      const line = {
        via: 'axiom',
        axiom: 2,
        inputs: [
          { kind: 'point', at: [1, 0] },
          { kind: 'point', at: [0.5, 0.5] },
        ],
      } as const;
      const plane: FoldWorkingPlane = { on: [0.75, 0.19], seen: 'front' };
      const choices: FoldChoices = {
        root: { n: [Math.SQRT1_2, -Math.SQRT1_2], d: Math.SQRT1_2 / 2 },
      };
      const reverse = (note: string, seed: FoldSeed) =>
        seq.add(note, { kind: 'inside-reverse', line, plane, seed }, { parent: raised, choices });
      reverse('Inside-reverse the lower flap, leaving the top tip in place.', {
        scope: 'flaps',
        at: [[1 / 12, 0.75]],
      });
      reverse('Inside-reverse both stacked flaps together.', ALL);
      reverse('Inside-reverse the top flap, leaving the lower tip in place.', {
        scope: 'flaps',
        at: [[0.75, 1 / 12]],
      });
    },
  },
  {
    folder: 'fold-examples',
    slug: 'compound-folds-on-standing-paper',
    title: 'Compound folds on standing paper',
    build: standingExamples,
  },
  {
    folder: 'fold-examples',
    slug: 'closed-squash-on-standing-paper',
    title: 'A closed pocket with a standing brim corner',
    paper: { shape: { kind: 'rectangle', aspect: [5 / 8, 1] }, startSide: 'front' },
    build: standingHat,
  },
  {
    folder: 'fold-examples',
    slug: 'pockets-on-standing-paper',
    title: 'Pocket folds on standing paper',
    build: standingPockets,
  },
  {
    folder: 'fold-examples',
    slug: 'sinks-on-standing-paper',
    title: 'Sinks on standing paper',
    build: standingSinks,
  },
  {
    folder: 'fold-examples',
    slug: 'pleat-on-standing-paper',
    title: 'Pleat on the table and on a raised panel',
    build(seq) {
      for (const raised of [false, true]) {
        const moving: Point = [0.5, raised ? 0.4 : 0.1];
        seq.add(
          raised
            ? 'Stand the upper three quarters upright. Work on the raised panel.'
            : 'Stand the bottom quarter upright. Work on the paper on the table.',
          { ...plain('valley', [0, 0.25], [1, 0.25], moving), angle: 90, on: moving },
          { parent: null }
        );
        const pleat: FoldPleatOp = {
          kind: 'pleat',
          line: free([0, 0.65], [1, 0.65]),
          second: free([0, 0.85], [1, 0.85]),
          moving: [0.5, 0.75],
          seed: ALL,
          plane: { on: [0.5, 0.7], seen: 'front' },
        };
        const order = landed(
          seq.e.compound.orderSelection(seq.state(), pleat, undefined, { index: 0 }),
          'pleat placements'
        );
        expect(order.pleat).toHaveLength(2);
        seq.add(
          'Make a mountain at y = 0.65 and a valley at y = 0.85. Both folds belong to this one Pleat step.',
          { ...pleat, resolved: order.pleat }
        );
      }
    },
  },
  {
    folder: 'fold-examples',
    slug: 'squash-on-standing-paper',
    title: 'Squash a two-layer flap beside standing paper',
    build(seq) {
      seq.add(
        'Valley-fold the left strip onto the sheet along x = 0.2.',
        plain('valley', [0.2, 0], [0.2, 1], [0.1, 0.8])
      );
      const pocket = seq.add(
        'Mountain-fold the lower half behind the upper half to make the pocket.',
        plain('mountain', [0.21, 0.5], [0.99, 0.5], [0.5, 0.1])
      );
      const squash: FoldSquashOp = {
        kind: 'squash',
        flap: [0.1, 0.9],
        direction: 'valley',
        plane: { on: [0.1, 0.9], seen: 'back' },
      };
      for (const [x, lift, angle, reason, note] of [
        [
          0.65,
          true,
          90,
          'fold_paper_held',
          'Held flap. Try Squash near the upper left of the folded pocket. The narrow base still holds its moving wall.',
        ],
        [
          0.71,
          true,
          105,
          'squash_clearance',
          'Obstructed opening. At 105°, the base leans into the flap’s path. Try the same Squash.',
        ],
        [
          0.96,
          false,
          90,
          null,
          'Raise the far right strip. The pocket stays on the table with room to open.',
        ],
        [
          0.96,
          true,
          90,
          null,
          'Stand the pocket upright. Squash the exposed flap on its back near sheet point (0.1, 0.9).',
        ],
      ] as const) {
        seq.add(
          note,
          {
            ...plain('valley', [x, 0.6], [x, 0.9], [lift ? 0.43 : (1 + x) / 2, 0.77]),
            angle,
            on: [0.43, 0.77],
          },
          { parent: pocket }
        );
        if (reason) {
          expect(seq.e.calls.step(seq.state(), squash)).toMatchObject({
            status: 'refused',
            refusal: { code: reason },
          });
        } else {
          seq.add(
            'Squash the two walls flat in their plane. The adjacent base keeps its position and its right angle.',
            squash
          );
        }
      }
    },
  },
  {
    folder: 'fold-examples',
    slug: 'squash-beside-raised-corner',
    title: 'Squash a flap while the opposite corner stands',
    build(seq) {
      const bisect = (a: Point, b: Point) => ({
        via: 'axiom' as const,
        axiom: 2 as const,
        inputs: [
          { kind: 'point', at: a },
          { kind: 'point', at: b },
        ] as const,
      });
      const fold = (kind: 'valley' | 'mountain', a: Point, b: Point): FoldPlainOp => ({
        kind,
        line: bisect(a, b),
        seed: ALL,
        landing: { kind: 'outer' },
      });
      const add = (note: string, op: FoldPlainOp | FoldPrecreaseOp, parent?: string) => {
        if (op.line.via !== 'axiom') throw new Error('expected an axiom');
        const roots = landed(seq.e.calls.axiomCandidates(seq.state(parent), op.line), note);
        return seq.add(note, op, { parent, choices: { root: roots.candidates[0]!.line } });
      };
      add('Valley-fold the square in half along its diagonal.', fold('valley', [0, 1], [1, 0]));
      add('Precrease both halves at the midpoint.', {
        kind: 'precrease',
        line: bisect([1, 1], [0, 1]),
        direction: 'valley',
        seed: ALL,
      });
      const pocket = add(
        'Fold the upper tip down to form a two-layer pocket.',
        fold('valley', [1, 1], [0.5, 1])
      );
      const raise = { ...fold('mountain', [0, 0], [0, 1]), angle: 90, on: [1 / 6, 1 / 3] as const };
      const corner = add(
        'Raise the opposite corner to 90°. The upper-right pocket stays flat.',
        raise
      );
      const on: Point = [0.925, 0.833];
      const squash: FoldSquashOp = { kind: 'squash', flap: on, direction: 'valley' };
      const control = seq.add(
        'Squash the upper-right pocket before raising the opposite corner.',
        squash,
        { parent: pocket }
      );
      const squashFirst = add(
        'Raise the opposite corner after squashing the pocket.',
        raise,
        control
      );
      const result = seq.add(
        'Squash the same upper-right pocket with the opposite corner still standing.',
        { ...squash, plane: { on, seen: 'back' } },
        { parent: corner }
      );
      // Compare every material face and its world pose in both orders. Either
      // fold can allocate the first new face ID or start a ring at another corner.
      const facesAt = (id: string) => {
        const { faces, sheet_points } = seq.e.calls.poses(seq.state(id));
        const quantize = (n: number) => Math.round(n * 1e8);
        return faces
          .map(({ ring, pose }) => {
            const corners = ring
              .map((v) => {
                const { x, y } = sheet_points[v]!;
                return [quantize(x), quantize(y)].join(',');
              })
              .sort();
            return JSON.stringify([corners, [...pose.r.flat(), ...pose.t].map(quantize)]);
          })
          .sort();
      };
      expect(facesAt(result)).toEqual(facesAt(squashFirst));
      expect(seq.e.calls.summary(seq.state(result)).open).toEqual(
        seq.e.calls.summary(seq.state(corner)).open
      );
    },
  },
  {
    folder: 'fold-examples',
    slug: 'rabbit-ear-precreased',
    title: 'Rabbit ears along their precreases: the fish base',
    build: fishBase,
  },
  {
    folder: 'fold-examples',
    slug: 'squash-precreased-flap',
    title: 'A precreased flap squashed from either side of its precrease',
    build(seq) {
      seq.add(
        'Valley fold the square in half along the diagonal from the top left corner to the bottom right.',
        plain('valley', [1, 0], [0, 1], [1, 1])
      );
      seq.add(
        'Valley fold the triangle in half, its right corner onto its left: four layers.',
        plain('valley', [0, 0], [0.5, 0.5], [0.9, 0.1])
      );
      const prefix = seq.add(
        'Precrease every layer along the line from the top corner to the middle of the folded edge.',
        precrease([0.05, 0.85], [0.2, 0.4], [0.03, 0.5])
      );
      seq.add('Squash the top flap, picked left of the precrease.', {
        kind: 'squash',
        flap: seq.seen([0.1, 0.5]),
        direction: 'valley',
      });
      seq.add(
        'Squash the top flap again from the same parent, picked right of the precrease: the same squash.',
        { kind: 'squash', flap: seq.seen([0.3, 0.45], seq.state(prefix)), direction: 'valley' },
        { parent: prefix }
      );
    },
  },
  {
    folder: 'fold-examples',
    slug: 'kite-outside-reverse',
    title: 'A kite folded in half, its point outside-reversed twice',
    build(seq) {
      seq.add(
        'Precrease the diagonal from the bottom left corner to the top right.',
        precrease([0, 0], [1, 1], [0.9, 0.1])
      );
      seq.add(
        'Valley fold the bottom edge onto the diagonal.',
        plain('valley', [0, 0], [1, T22], [0.9, 0.05])
      );
      seq.add(
        'Valley fold the left edge onto the diagonal: the kite.',
        plain('valley', [0, 0], [T22, 1], [0.05, 0.9])
      );
      seq.add(
        'Mountain fold the kite in half along the diagonal, its flaps outside.',
        plain('mountain', [0, 0], [1, 1], [0.1, 0.9])
      );
      // A shallow line from the spine: only the outside reverse lands at the even opening.
      const d = [0.86, -0.51] as const;
      const n = Math.hypot(d[0], d[1]);
      const along = (s: number): Point => [0.3 + (d[0] / n) * s, 0.3 + (d[1] / n) * s];
      const first = reverse(seq, 'outside-reverse', along(0.02), along(0.17), [0.05, 0.03]);
      seq.add(
        'Outside reverse fold the point at the even opening, along a shallow line from the spine.',
        first.op,
        { choices: first.choices }
      );
      // Across the reversed point, near its tip.
      const tip = seq.image([0.001, 0.0005]);
      const root = seq.image([0.25, 0.2]);
      const length = Math.hypot(tip[0] - root[0], tip[1] - root[1]);
      const axis = [(tip[0] - root[0]) / length, (tip[1] - root[1]) / length] as const;
      const q: Point = [root[0] + axis[0] * 0.6 * length, root[1] + axis[1] * 0.6 * length];
      const turn = (-40 * Math.PI) / 180;
      const across = [
        -axis[1] * Math.cos(turn) + axis[0] * Math.sin(turn),
        -axis[1] * Math.sin(turn) - axis[0] * Math.cos(turn),
      ] as const;
      const end = (s: number): Point => [q[0] + across[0] * s, q[1] + across[1] * s];
      const second = reverse(
        seq,
        'outside-reverse',
        end(-0.012),
        end(0.012),
        seq.image([0.01, 0.006])
      );
      seq.add(
        'Outside reverse fold the end of the point again, along a line across it near its tip.',
        second.op,
        { choices: second.choices }
      );
    },
  },
  {
    folder: 'fold-examples',
    slug: 'tuck-under-two-flaps',
    title: 'A flap tucked under two separate flaps',
    build: tuckUnderTwoFlaps,
  },
  {
    folder: 'fold-examples',
    slug: 'inside-reverse-nested-pairs',
    title: 'An inside reverse of two nested pairs of layers',
    build(seq) {
      // The second fold a little right of the middle, so the pairs' layers do not all line up.
      const c = 0.55;
      seq.add(
        'Valley fold the square in half, the top edge onto the bottom.',
        plain('valley', [0, 0.5], [1, 0.5], [0.5, 0.9])
      );
      const prefix = seq.add(
        'Valley fold the right part over along x = 0.55: two pairs of layers, one inside the other, joined along the right edge.',
        plain('valley', [c, 0], [c, 0.4], [0.9, 0.25])
      );
      const tip = seq.seen([c - 0.02, 0.02]);
      seq.add(
        'Inside reverse fold the bottom right corner through both pairs, along the line from (0.55, 0.2) to (0.35, 0) as folded.',
        {
          kind: 'inside-reverse',
          line: free([c + 0.05, 0.15], [c + 0.15, 0.05]),
          moving: tip,
          seed: { scope: 'depth', at: tip, layers: 2 },
        }
      );
      // Each layer's tip and body by its sheet region: L/R the part, b/t the half folded down or not.
      const region = ([x, y]: SheetPoint) => {
        const half = `${x < c ? 'L' : 'R'}${y < 0.5 ? 'b' : 't'}`;
        const v = y < 0.5 ? y : 1 - y;
        return `${half} ${v < 0.2 - Math.abs(x - c) ? 'tip' : 'body'}`;
      };
      control(
        seq,
        prefix,
        'Control, beside the reverse: Import CP of the crease pattern the reverse makes, written by hand. Each pair reversed inside its own walls, so the pairs nest the other way round at the tip.',
        foldText([
          [[0, 0.5], [c, 0.5], 'V'],
          [[c, 0.5], [1, 0.5], 'V'],
          [[c, 0], [c, 0.2], 'M'],
          [[c, 0.2], [c, 0.5], 'V'],
          [[c, 0.5], [c, 0.8], 'M'],
          [[c, 0.8], [c, 1], 'V'],
          [[c - 0.2, 0], [c, 0.2], 'V'],
          [[c + 0.2, 0], [c, 0.2], 'V'],
          [[c - 0.2, 1], [c, 0.8], 'M'],
          [[c + 0.2, 1], [c, 0.8], 'M'],
        ]),
        [c - 0.1333, 0.1333],
        region,
        ['Rb body', 'Rt body', 'Rt tip', 'Rb tip', 'Lb tip', 'Lt tip', 'Lt body', 'Lb body']
      );
    },
  },
  {
    folder: 'fold-examples',
    slug: 'crimp-lines-meet-on-fold',
    title: 'A crimp whose two lines meet on the folded edge',
    build(seq) {
      const prefix = seq.add(
        'Valley fold the square in half, the top edge onto the bottom.',
        plain('valley', [0, 0.5], [1, 0.5], [0.5, 0.9])
      );
      seq.add(
        'Crimp inside along two lines that meet on the folded edge at x = 0.6: from it to (0.5, 0) and to (0.7, 0) as folded.',
        {
          kind: 'crimp',
          line: free([0.58, 0.6], [0.52, 0.9]),
          second: free([0.62, 0.6], [0.68, 0.9]),
          crimp: 'inside',
          moving: [0.9, 0.75],
          seed: ALL,
        }
      );
      control(
        seq,
        prefix,
        'Control, beside the crimp: Import CP of the crease pattern the crimp makes, written by hand. Its letters allow one order.',
        foldText([
          [[0, 0.5], [0.6, 0.5], 'V'],
          [[0.6, 0.5], [1, 0.5], 'V'],
          [[0.6, 0.5], [0.5, 0], 'V'],
          [[0.6, 0.5], [0.7, 0], 'M'],
          [[0.6, 0.5], [0.5, 1], 'V'],
          [[0.6, 0.5], [0.7, 1], 'M'],
        ]),
        [0.5, 0.25],
        () => '',
        null
      );
    },
  },
  {
    folder: 'fold-examples',
    slug: 'chain-fish-base-outside-reverse',
    title: 'Chained: the fish base, folded in half, a point outside-reversed',
    build(seq) {
      fishBase(seq);
      seq.add(
        'Mountain fold the fish base in half along the diagonal, the half below it going behind.',
        plain('mountain', [0, 0], [1, 1], [0.9, 0.3])
      );
      const r = reverse(seq, 'outside-reverse', [0.21, 0.23], [0.16, 0.36], [0.025, 0.03]);
      seq.add('Outside reverse fold the bottom left point at the even opening.', r.op, {
        choices: r.choices,
      });
    },
  },
  {
    folder: 'fold-examples',
    slug: 'raise-flap-3d',
    title:
      'In 3D: the right half raised to 90°, a corner raised beside it, and two ways back to flat',
    build(seq) {
      // The book fold's right half, standing: the pane turns 3D.
      const half = seq.add('Valley fold the right half up along x = 0.5, to stand at 90°.', {
        ...plain('valley', [0.5, 0], [0.5, 1], [0.75, 0.5]),
        angle: 90,
        on: [0.75, 0.5],
      });
      // The book's crease set again, turning the flap at `on` (a fold that stands).
      const crease = (on: SheetPoint, extra: Partial<FoldPlainOp> = {}): FoldPlainOp => ({
        kind: 'valley',
        line: { via: 'crease', at: [0.5, 0.5] },
        moving: on,
        seed: ALL,
        landing: { kind: 'outer' },
        angle: 180,
        on,
        ...extra,
      });
      // Back to flat with the paper that stayed off the table: re-based (D5).
      seq.add(
        'Fold the left half up flat against the standing right half: the model lies flat where the right half stood.',
        crease([0.25, 0.5], { up: 'front' }),
        { parent: half }
      );
      // Back to flat on the table: the book folded.
      seq.add(
        'Fold the standing right half down flat onto the left half: the book, folded.',
        crease([0.75, 0.5]),
        { parent: half }
      );
      // Last, so the file opens on it: a second fold standing, on the half that lies on the table.
      seq.add(
        'Valley fold the bottom left corner up along the line from (0, 0.25) to (0.25, 0), to stand at 90°.',
        { ...plain('valley', [0, 0.25], [0.25, 0], [0.05, 0.05]), angle: 90, on: [0.05, 0.05] },
        { parent: half }
      );
    },
  },
  {
    folder: 'fold-examples',
    slug: 'chain-tuck-turn-fold',
    title: 'Chained: a tuck under two flaps, turned over and folded in half',
    build(seq) {
      tuckUnderTwoFlaps(seq);
      seq.add('Turn the model over side to side.', { kind: 'turn', axis: 'vertical' });
      seq.add(
        'Valley fold it in half along the vertical centre line, every layer, the left half moving.',
        {
          kind: 'valley',
          line: free([0.5, 0.3], [0.5, 0.5]),
          moving: [0.25, 0.4],
          seed: ALL,
          landing: { kind: 'outer' },
        }
      );
    },
  },
];

async function built(fixture: Fixture): Promise<string> {
  const paper = fixture.paper ?? SQUARE_PAPER;
  const seq = new Sequence(await engine(), fixture.slug, paper);
  fixture.build(seq);
  const document: FoldSequenceDocument = {
    formatVersion: FOLD_SEQUENCE_FORMAT_VERSION,
    id: `fold-${fixture.slug}`,
    title: fixture.title,
    paper,
    style: FOLD_DEFAULT_PAPER_STYLE,
    steps: seq.steps,
  };
  const file = createNativeProjectFile({
    ...STAMP,
    workspaceTitle: fixture.title,
    filename: `${fixture.slug}.osf`,
    path: null,
    designs: [],
    creasePattern: null,
    foldSequences: writeFoldSequences([{ document, readOnlyRaw: null }]),
    workspaceViewState: {
      fold: { v: 1, sequenceId: document.id, cursor: seq.steps.at(-1)?.id ?? null },
    },
  });
  return serializeNativeProjectFile(file);
}

describe.skipIf(!available)('the generated Fold fixtures', () => {
  it.each(
    FIXTURES_BUILT.map((fixture) => [`${fixture.folder}/${fixture.slug}.osf`, fixture] as const)
  )('%s is what this file builds', async (path, fixture) => {
    const text = await built(fixture);
    const file = resolve(FIXTURES, path);
    if (WRITE) writeFileSync(file, text);
    expect(readFileSync(file, 'utf8')).toBe(text);
  });
});
