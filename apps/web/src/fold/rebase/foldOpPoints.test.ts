import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseNativeProjectFile } from '../../lib/nativeProjectFile';
import {
  isLockedStep,
  type FoldChoices,
  type FoldLineInput,
  type FoldOp,
  type FoldStep,
  type SheetPoint,
} from '../document/foldSequenceDocument';
import { readFoldSequences } from '../document/foldSequenceFile';
import { mapFoldOpEdges, mapFoldOpPoints, readWitnessOrder } from './foldOpPoints';

const FIXTURES = ['fold-examples', 'fold-regressions'].map((folder) =>
  resolve(process.cwd(), '../../tests/fixtures', folder)
);

const free = (a: SheetPoint, b: SheetPoint): Extract<FoldLineInput, { via: 'free' }> => ({
  via: 'free',
  through: [a, b],
});
const plane = { on: [0.45, 0.55] as SheetPoint, seen: 'front' as const };
const order = (faces: SheetPoint[]) =>
  JSON.stringify({ faces, orders: faces.slice(1).map((_, i) => [i, i + 1, 1]) });

/** Every point a walk visits, as `path role`, in the order visited. */
function visits(op: FoldOp, choices?: FoldChoices, descendRepeat?: boolean): string[] {
  const seen: string[] = [];
  mapFoldOpPoints(
    op,
    choices,
    (_point, path, role) => {
      seen.push(`${path} ${role}`);
      return undefined;
    },
    descendRepeat === undefined ? undefined : { descendRepeat }
  );
  return seen;
}

/** A copy of `value` frozen all the way down: writing to any part of it throws. */
function frozen<T>(value: T): T {
  const copy = structuredClone(value);
  const freeze = (v: unknown) => {
    if (typeof v !== 'object' || v === null) return;
    Object.values(v).forEach(freeze);
    Object.freeze(v);
  };
  freeze(copy);
  return copy;
}

describe('mapFoldOpPoints: every stored point by its role', () => {
  it.each<[string, FoldOp, string[]]>([
    [
      'a valley: an axiom line, moving, a depth seed, its face, a landing',
      {
        kind: 'valley',
        line: {
          via: 'axiom',
          axiom: 2,
          inputs: [
            { kind: 'point', at: [0, 0] },
            { kind: 'mark', at: [1, 1], mark: 'fmark-1' },
          ],
        },
        moving: [0.9, 0.1],
        seed: { scope: 'depth', at: [0.8, 0.2], layers: 1 },
        on: [0.7, 0.3],
        landing: { kind: 'against', targets: [[0.2, 0.8]] },
      },
      [
        'op.line.inputs[0].at line',
        'op.line.inputs[1].at line',
        'op.moving paper',
        'op.seed.at paper',
        'op.on paper',
        'op.landing.targets[0] paper',
      ],
    ],
    [
      'a mountain along a crease, a flaps seed, an outer landing',
      {
        kind: 'mountain',
        line: { via: 'crease', at: [0.5, 0.5] },
        seed: {
          scope: 'flaps',
          at: [
            [0.1, 0.1],
            [0.2, 0.2],
          ],
        },
        landing: { kind: 'outer' },
      },
      ['op.line.at crease', 'op.seed.at[0] paper', 'op.seed.at[1] paper'],
    ],
    [
      'a precrease: an axiom with an edge, a segment extent',
      {
        kind: 'precrease',
        direction: 'valley',
        line: {
          via: 'axiom',
          axiom: 4,
          inputs: [
            { kind: 'point', at: [0.2, 0.2] },
            { kind: 'edge', a: [0, 0], b: [1, 0] },
          ],
        },
        seed: { scope: 'all' },
        extent: {
          kind: 'segment',
          from: { kind: 'point', at: [0.2, 0.4] },
          to: { kind: 'mark', at: [0.6, 0.4], mark: 'fmark-2' },
        },
      },
      [
        'op.line.inputs[0].at line',
        'op.line.inputs[1].a line',
        'op.line.inputs[1].b line',
        'op.extent.from.at line',
        'op.extent.to.at line',
      ],
    ],
    [
      'a pinch',
      {
        kind: 'precrease',
        direction: 'mountain',
        line: free([0, 0.5], [1, 0.5]),
        moving: [0.5, 0.9],
        seed: { scope: 'all' },
        on: [0.5, 0.25],
        extent: { kind: 'pinch', at: { kind: 'point', at: [0.5, 0.5] }, length: 0.0625 },
      },
      [
        'op.line.through[0] line',
        'op.line.through[1] line',
        'op.moving paper',
        'op.on paper',
        'op.extent.at.at line',
      ],
    ],
    [
      'an unfold',
      {
        kind: 'unfold',
        crease: [0.5, 0.25],
        direction: 'valley',
        moving: [0.6, 0.1],
        seed: { scope: 'all' },
      },
      ['op.crease crease', 'op.moving paper'],
    ],
    [
      'a refold',
      {
        kind: 'refold',
        crease: [0.25, 0.5],
        direction: 'mountain',
        seed: { scope: 'depth', at: [0.1, 0.6], layers: 2 },
      },
      ['op.crease crease', 'op.seed.at paper'],
    ],
    ...(['inside-reverse', 'outside-reverse', 'open-sink', 'closed-sink', 'unsink'] as const).map(
      (kind): [string, FoldOp, string[]] => [
        `an ${kind}`,
        { kind, line: free([0, 0.5], [1, 0.5]), moving: [0.5, 0.9], seed: { scope: 'all' }, plane },
        [
          'op.line.through[0] line',
          'op.line.through[1] line',
          'op.moving paper',
          'op.plane.on paper',
        ],
      ]
    ),
    [
      'a pleat, its legs placed',
      {
        kind: 'pleat',
        line: free([0, 0.25], [1, 0.25]),
        second: { via: 'crease', at: [0.5, 0.5] },
        moving: [0.5, 0.9],
        seed: { scope: 'depth', at: [0.5, 0.8], layers: 1 },
        plane,
        resolved: [
          {
            landing: { kind: 'against', targets: [[0.1, 0.1]] },
            completion: {
              faces: [
                [0.2, 0.2],
                [0.3, 0.3],
              ],
              orders: [[0, 1, 1]],
            },
          },
          { landing: { kind: 'outer' } },
        ],
      },
      [
        'op.line.through[0] line',
        'op.line.through[1] line',
        'op.second.at crease',
        'op.moving paper',
        'op.seed.at paper',
        'op.plane.on paper',
        'op.resolved[0].landing.targets[0] paper',
        'op.resolved[0].completion.faces[0] witness',
        'op.resolved[0].completion.faces[1] witness',
      ],
    ],
    [
      'a crimp',
      {
        kind: 'crimp',
        line: free([0, 0.25], [1, 0.25]),
        second: free([0, 0.75], [1, 0.75]),
        seed: { scope: 'all' },
        crimp: 'inside',
      },
      [
        'op.line.through[0] line',
        'op.line.through[1] line',
        'op.second.through[0] line',
        'op.second.through[1] line',
      ],
    ],
    [
      'a tuck',
      {
        kind: 'tuck',
        line: { via: 'crease', at: [0.5, 0.5] },
        moving: [0.9, 0.9],
        seed: { scope: 'all' },
        direction: 'valley',
        target: [0.2, 0.3],
        additionalTargets: [[0.3, 0.2]],
        plane,
      },
      [
        'op.line.at crease',
        'op.moving paper',
        'op.target paper',
        'op.additionalTargets[0] paper',
        'op.plane.on paper',
      ],
    ],
    [
      'a squash with a drawn hinge',
      {
        kind: 'squash',
        flap: [0.4, 0.6],
        target: [1, 0],
        direction: 'valley',
        plane,
        hinge: {
          line: { via: 'axiom', axiom: 1, inputs: [{ kind: 'edge', a: [0, 1], b: [1, 1] }] },
          root: { n: [0, 1], d: 0.5 },
        },
      },
      [
        'op.flap paper',
        'op.plane.on paper',
        'op.hinge.line.inputs[0].a line',
        'op.hinge.line.inputs[0].b line',
      ],
    ],
    [
      'a petal over its precrease',
      { kind: 'petal', crease: [0.5, 0.3], petal: [0.5, 0.1], direction: 'valley', plane },
      ['op.crease crease', 'op.petal paper', 'op.plane.on paper'],
    ],
    [
      'a petal by its ends',
      {
        kind: 'petal',
        ends: [
          [0.3, 0.3],
          [0.7, 0.3],
        ],
        petal: [0.5, 0.1],
        direction: 'mountain',
      },
      ['op.ends[0] line', 'op.ends[1] line', 'op.petal paper'],
    ],
    [
      'a rabbit ear',
      {
        kind: 'rabbit-ear',
        corners: [
          [0, 0],
          [1, 0],
          [0, 1],
        ],
        emergent: [1, 1],
        seed: { scope: 'flaps', at: [[0.2, 0.2]] },
        stayer: [0.9, 0.9],
        direction: 'valley',
        ridge: [0, 1],
        plane,
      },
      [
        'op.corners[0] line',
        'op.corners[1] line',
        'op.corners[2] line',
        'op.seed.at[0] paper',
        'op.stayer paper',
        'op.plane.on paper',
      ],
    ],
    [
      'a swivel by its rays',
      {
        kind: 'swivel',
        vertex: [0.5, 0.5],
        toward: [
          [1, 0.5],
          [0.5, 1],
          [0, 0.5],
        ],
        emergent: [0, -1],
        seed: { scope: 'depth', at: [0.6, 0.4], layers: 1 },
        stayer: [0.1, 0.1],
        direction: 'valley',
      },
      [
        'op.vertex line',
        'op.toward[0] line',
        'op.toward[1] line',
        'op.toward[2] line',
        'op.seed.at paper',
        'op.stayer paper',
      ],
    ],
    [
      'a swivel by its edge, pivoting',
      {
        kind: 'swivel',
        via: 'edge',
        pivot: [0.5, 0],
        edge: [0.75, 0],
        target: free([0.5, 0], [1, 0.5]),
        seed: { scope: 'depth', at: [0.7, 0.1], layers: 1 },
        direction: 'valley',
        ridge: [1, 0],
      },
      [
        'op.pivot line',
        'op.seed.at paper',
        'op.edge crease',
        'op.target.through[0] line',
        'op.target.through[1] line',
      ],
    ],
    [
      'a swivel on a folded edge',
      {
        kind: 'swivel',
        via: 'edge',
        fold: [0.5, 0.5],
        edge: [0.75, 0],
        target: { via: 'crease', at: [0.6, 0.2] },
        direction: 'mountain',
        swivel: 'inside',
        plane,
      },
      ['op.fold crease', 'op.edge crease', 'op.target.at crease', 'op.plane.on paper'],
    ],
    [
      'a swivel by its valley and mountain, with its other end',
      {
        kind: 'swivel',
        via: 'valley-mountain',
        valley: { line: free([0, 0], [0.5, 0.5]) },
        mountain: { line: { via: 'crease', at: [0.5, 0.25] } },
        otherEnd: {
          valley: {
            line: { via: 'axiom', axiom: 1, inputs: [{ kind: 'point', at: [1, 0] }] },
            root: { n: [1, 0], d: 1 },
          },
          mountain: { line: free([1, 1], [0.5, 0.5]) },
          valleyOn: 'behind',
        },
      },
      [
        'op.valley.line.through[0] line',
        'op.valley.line.through[1] line',
        'op.mountain.line.at crease',
        'op.otherEnd.valley.line.inputs[0].at line',
        'op.otherEnd.mountain.line.through[0] line',
        'op.otherEnd.mountain.line.through[1] line',
      ],
    ],
    [
      'an Import CP: where it holds still, and its own pattern’s witnesses',
      {
        kind: 'cp-jump',
        cpJson: '{}',
        orderJson: order([
          [0.1, 0.1],
          [0.9, 0.9],
        ]),
        origin: 'cp',
        heldAt: [0.5, 0.5],
      },
      [
        'op.heldAt paper',
        'op.orderJson.faces[0] import-order',
        'op.orderJson.faces[1] import-order',
      ],
    ],
    [
      'an Adjust order',
      {
        kind: 'adjust-order',
        orderJson: order([
          [0.25, 0.25],
          [0.75, 0.75],
        ]),
      },
      ['op.orderJson.faces[0] order', 'op.orderJson.faces[1] order'],
    ],
    [
      'a Collapse: its crease ends, and its order',
      {
        kind: 'collapse',
        creases: [{ a: [0, 0.5], b: [1, 0.5], to: 'valley' }],
        orderJson: order([
          [0.5, 0.25],
          [0.5, 0.75],
        ]),
      },
      [
        'op.creases[0].a line',
        'op.creases[0].b line',
        'op.orderJson.faces[0] order',
        'op.orderJson.faces[1] order',
      ],
    ],
    [
      'a Collapse that adds lines and holds paper still: every stretch’s ends, where it holds still, and its order',
      {
        kind: 'collapse',
        creases: [{ a: [0.5, 0], b: [0.5, 0.5], to: 'mountain' }],
        newCreases: [{ a: [0, 0.5], b: [1, 0.5], to: 'valley' }],
        newMarks: [{ a: [0.5, 0.5], b: [0.5, 0.75], letter: 'mountain' }],
        heldAt: [0.25, 0.25],
        orderJson: order([
          [0.25, 0.25],
          [0.25, 0.75],
        ]),
      },
      [
        'op.creases[0].a line',
        'op.creases[0].b line',
        'op.newCreases[0].a line',
        'op.newCreases[0].b line',
        'op.newMarks[0].a line',
        'op.newMarks[0].b line',
        'op.heldAt paper',
        'op.orderJson.faces[0] order',
        'op.orderJson.faces[1] order',
      ],
    ],
    ['a turn', { kind: 'turn', axis: 'vertical' }, []],
    ['a rotate', { kind: 'rotate', rotate: { amount: 'quarter', direction: 'cw' } }, []],
    ['a 3D turn', { kind: 'rotate-3d', turn: { frontBack: 30, leftRight: 0, spin: 0 } }, []],
    [
      'an Unfold to',
      {
        kind: 'unfold-to',
        target: null,
        source: { path: 'fh1:a', state: 'fs1:b', targetState: 'fs1:c' },
      },
      [],
    ],
  ])('visits %s', (_, op, expected) => {
    expect(visits(op)).toEqual(expected);
  });

  it('visits the choices: a completion and an opening by witnesses, a pocket as paper', () => {
    const choices: FoldChoices = {
      root: { n: [1, 0], d: 0.5 },
      completion: {
        faces: [
          [0.1, 0.2],
          [0.3, 0.4],
        ],
        orders: [[0, 1, -1]],
      },
      opening: [{ upper: [[0.5, 0.6]] }],
      pocket: [
        [0.7, 0.8],
        [0.9, 0.1],
      ],
    };
    expect(visits({ kind: 'turn', axis: 'horizontal' }, choices)).toEqual([
      'choices.completion.faces[0] witness',
      'choices.completion.faces[1] witness',
      'choices.opening[0].upper[0] witness',
      'choices.pocket[0] paper',
      'choices.pocket[1] paper',
    ]);
  });

  const REPEAT: FoldOp = {
    kind: 'repeat',
    source: { first: 'fstep-1', last: 'fstep-1', revision: 'fh1:r' },
    parentState: 'fs1:p',
    axis: { n: [1, 0], d: 0.5 },
    steps: [
      {
        op: { kind: 'unfold', crease: [0.5, 0.25], direction: 'valley', seed: { scope: 'all' } },
        choices: {
          pocket: [
            [0.1, 0.1],
            [0.2, 0.2],
          ],
        },
        expect: 'fs1:e',
        sourceStep: 'fstep-1',
      },
    ],
  };

  it('visits a Repeat’s entries only when asked', () => {
    expect(visits(REPEAT)).toEqual([]);
    expect(visits(REPEAT, undefined, true)).toEqual([
      'op.steps[0].op.crease crease',
      'op.steps[0].choices.pocket[0] paper',
      'op.steps[0].choices.pocket[1] paper',
    ]);
  });

  it('writes replacements into copies, sharing what did not change, and never the input', () => {
    const op = frozen<FoldOp>({
      kind: 'valley',
      line: free([0, 0.5], [1, 0.5]),
      moving: [0.5, 0.9],
      seed: { scope: 'all' },
      landing: { kind: 'against', targets: [[0.2, 0.3]] },
    });
    const choices = frozen<FoldChoices>({
      completion: { faces: [[0.1, 0.1]], orders: [] },
      pocket: [
        [0.4, 0.4],
        [0.6, 0.6],
      ],
    });
    const before = JSON.stringify([op, choices]);
    const moved = mapFoldOpPoints(op, choices, (point, _path, role) =>
      role === 'paper' ? [point[0] + 1, point[1]] : undefined
    );
    expect(JSON.stringify([op, choices])).toBe(before);
    expect(moved.changed).toBe(true);
    expect(moved.op).toMatchObject({
      moving: [1.5, 0.9],
      landing: { kind: 'against', targets: [[1.2, 0.3]] },
    });
    expect(moved.choices?.pocket).toEqual([
      [1.4, 0.4],
      [1.6, 0.6],
    ]);
    // What no replacement reached is the input's own.
    expect(moved.op.kind === 'valley' && moved.op.line).toBe(op.kind === 'valley' && op.line);
    expect(moved.choices?.completion).toBe(choices.completion);
    // No key is added that the input lacks.
    expect(Object.keys(moved.op).sort()).toEqual(Object.keys(op).sort());
  });

  it('visits every pair a Collapse stores, and moves where it holds still into a copy that shares its stretches', () => {
    const op = frozen<FoldOp>({
      kind: 'collapse',
      creases: [{ a: [0.5, 0], b: [0.5, 0.5], to: 'mountain' }],
      newCreases: [{ a: [0, 0.5], b: [1, 0.5], to: 'valley' }],
      newMarks: [{ a: [0.5, 0.5], b: [0.5, 0.75], letter: 'mountain' }],
      heldAt: [0.25, 0.5],
      orderJson: order([
        [0.25, 0.25],
        [0.25, 0.75],
      ]),
    });
    const paths = visits(op).map((visit) => visit.split(' ')[0]!);
    expect(paths.sort()).toEqual(pairsIn(op, 'op').sort());

    const moved = mapFoldOpPoints(op, undefined, (point, _path, role) =>
      role === 'paper' ? [point[0], 0.25] : undefined
    ).op;
    if (moved.kind !== 'collapse' || op.kind !== 'collapse') throw new Error('not a Collapse');
    expect(moved.heldAt).toEqual([0.25, 0.25]);
    expect(moved.creases).toBe(op.creases);
    expect(moved.newCreases).toBe(op.newCreases);
    expect(moved.newMarks).toBe(op.newMarks);
    expect(moved.orderJson).toBe(op.orderJson);
    // A Collapse from before new lines and Hold still keeps its keys: none is added.
    const plain = frozen<FoldOp>({ kind: 'collapse', creases: [], orderJson: op.orderJson });
    const everyMoved = mapFoldOpPoints(plain, undefined, () => [0, 0]).op;
    expect(Object.keys(everyMoved).sort()).toEqual(Object.keys(plain).sort());
  });

  it('gives back the very op and choices when nothing changes, even where a point comes back alike', () => {
    const op: FoldOp = {
      kind: 'squash',
      flap: [0.4, 0.6],
      direction: 'valley',
      plane,
    };
    const choices: FoldChoices = { opening: [{ upper: [[0.5, 0.5]] }] };
    const same = mapFoldOpPoints(op, choices, (point) => [point[0], point[1]]);
    expect(same.op).toBe(op);
    expect(same.choices).toBe(choices);
    expect(same.changed).toBe(false);
    expect(mapFoldOpPoints(op, undefined, () => undefined).choices).toBeUndefined();
  });

  it('writes a stored order again only when one of its witnesses moved, keeping its other keys', () => {
    const orderJson = JSON.stringify({
      faces: [
        [0.25, 0.25],
        [0.75, 0.75],
      ],
      orders: [[0, 1, 1]],
      note: 'kept',
    });
    const op: FoldOp = { kind: 'adjust-order', orderJson };
    expect(mapFoldOpPoints(op, undefined, () => undefined).op).toBe(op);
    const moved = mapFoldOpPoints(op, undefined, (point, path) =>
      path === 'op.orderJson.faces[1]' ? [point[0], 0.7] : undefined
    ).op;
    expect(moved.kind === 'adjust-order' && JSON.parse(moved.orderJson)).toEqual({
      faces: [
        [0.25, 0.25],
        [0.75, 0.7],
      ],
      orders: [[0, 1, 1]],
      note: 'kept',
    });
    // One that is not a witness order is left, unvisited.
    const broken: FoldOp = { kind: 'adjust-order', orderJson: '{"faces": [[0, 0]]' };
    expect(visits(broken)).toEqual([]);
  });
});

/** Every step of every fold fixture, locked steps left out. */
function fixtureSteps(): { name: string; step: FoldStep }[] {
  return FIXTURES.flatMap((folder) =>
    readdirSync(folder)
      .filter((file) => file.endsWith('.osf'))
      .flatMap((file) => {
        const project = parseNativeProjectFile(readFileSync(resolve(folder, file), 'utf8'));
        return readFoldSequences(project.workspace.foldSequences).flatMap(({ document }) =>
          document.steps
            .filter((step): step is FoldStep => !isLockedStep(step))
            .map((step) => ({ name: `${file} ${step.id}`, step }))
        );
      })
  );
}

/**
 * Every pair of numbers an op and its choices hold, by its path, read
 * blindly: what is a sheet point and what is not is the walk's to say, so
 * only what is plainly not one is left out — a direction (`emergent`,
 * `ridge`, a squash's `target`) and a model line's normal (`n`). A stored
 * order's witnesses are read inside its JSON.
 */
function pairsIn(value: unknown, path: string, out: string[] = []): string[] {
  if (Array.isArray(value)) {
    if (value.length === 2 && value.every((x) => typeof x === 'number')) out.push(path);
    else value.forEach((item, i) => pairsIn(item, `${path}[${i}]`, out));
  } else if (typeof value === 'object' && value !== null) {
    const record = value as Record<string, unknown>;
    for (const [key, item] of Object.entries(record)) {
      if (key === 'emergent' || key === 'ridge' || key === 'n') continue;
      if (key === 'target' && record.kind === 'squash') continue;
      if (key === 'orderJson' && typeof item === 'string') {
        const order = readWitnessOrder(item);
        order?.order.faces.forEach((_, i) => out.push(`${path}.orderJson.faces[${i}]`));
      } else if (key !== 'cpJson') pairsIn(item, `${path}.${key}`, out);
    }
  }
  return out;
}

describe('mapFoldOpPoints over the fold fixtures', () => {
  const steps = fixtureSteps();

  it('has steps to read', () => {
    expect(steps.length).toBeGreaterThan(50);
  });

  it('visits every stored point of every step, each once, Repeat entries included', () => {
    for (const { name, step } of steps) {
      const visited = visits(step.op, step.choices, true);
      const paths = visited.map((v) => v.split(' ')[0]!);
      expect(new Set(paths).size, name).toBe(paths.length);
      expect(paths.sort(), name).toEqual(
        [...pairsIn(step.op, 'op'), ...pairsIn(step.choices, 'choices')].sort()
      );
    }
  });

  it('gives back every step as it was when nothing moves', () => {
    for (const { name, step } of steps) {
      const same = mapFoldOpPoints(step.op, step.choices, () => undefined, {
        descendRepeat: true,
      });
      expect(same.op, name).toBe(step.op);
      expect(same.choices, name).toBe(step.choices);
    }
  });
});

describe('mapFoldOpEdges', () => {
  const op: FoldOp = {
    kind: 'pleat',
    line: {
      via: 'axiom',
      axiom: 3,
      inputs: [
        { kind: 'edge', a: [0, 0], b: [1, 0] },
        { kind: 'edge', a: [0, 1], b: [1, 1] },
      ],
    },
    second: {
      via: 'axiom',
      axiom: 4,
      inputs: [
        { kind: 'point', at: [0.5, 0.5] },
        { kind: 'edge', a: [0, 0], b: [0, 1] },
      ],
    },
    seed: { scope: 'all' },
  };

  it('offers each axiom edge whole, by its path, and writes its replacement into a copy', () => {
    const seen: string[] = [];
    const given = frozen(op);
    const cut = mapFoldOpEdges(given, (edge, path) => {
      seen.push(path);
      return path === 'op.line.inputs[1]' ? { ...edge, b: [0.5, 1] } : undefined;
    });
    expect(seen).toEqual(['op.line.inputs[0]', 'op.line.inputs[1]', 'op.second.inputs[1]']);
    expect(cut.changed).toBe(true);
    expect(cut.op.kind === 'pleat' && cut.op.line).toEqual({
      via: 'axiom',
      axiom: 3,
      inputs: [
        { kind: 'edge', a: [0, 0], b: [1, 0] },
        { kind: 'edge', a: [0, 1], b: [0.5, 1] },
      ],
    });
    expect(cut.op.kind === 'pleat' && cut.op.second).toBe(given.kind === 'pleat' && given.second);
  });

  it('never walks into a Repeat', () => {
    const repeat: FoldOp = {
      kind: 'repeat',
      source: { first: 'a', last: 'a', revision: 'fh1:r' },
      parentState: 'fs1:p',
      axis: { n: [1, 0], d: 0.5 },
      steps: [{ op, expect: 'fs1:e', sourceStep: 'a' }],
    };
    const seen: string[] = [];
    expect(
      mapFoldOpEdges(repeat, (_edge, path) => {
        seen.push(path);
        return undefined;
      }).op
    ).toBe(repeat);
    expect(seen).toEqual([]);
  });
});

describe('readWitnessOrder', () => {
  it('reads an order of points and sign triples, and refuses anything else', () => {
    expect(readWitnessOrder('{"faces":[[0.1,0.2]],"orders":[[0,0,-1]]}')?.order).toEqual({
      faces: [[0.1, 0.2]],
      orders: [[0, 0, -1]],
    });
    for (const json of [
      'not json',
      '[]',
      '{"faces":[[0.1]],"orders":[]}',
      '{"faces":[[0.1,0.2]],"orders":[[0,1,0]]}',
      '{"faces":[[0.1,0.2]],"orders":[[0.5,1,1]]}',
      '{"faces":[[0.1,0.2]]}',
    ])
      expect(readWitnessOrder(json), json).toBeNull();
  });
});
