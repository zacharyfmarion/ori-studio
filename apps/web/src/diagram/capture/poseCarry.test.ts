import { describe, expect, it } from 'vitest';
import type { TurnKind } from '../../lib/steps/turn';
import { halfFoldOnSheetKernelScene } from './capture.fixtures';
import {
  createDiagram,
  createTurn,
  type DiagramCpRender,
  type DiagramEntry,
  type DiagramPaperFaces,
} from '../document/diagramDocument';
import { cpStep, scenePicture } from '../document/diagramSteps.fixtures';
import {
  carriedFlatPose,
  foldOfScene,
  pageOfPaperFaces,
  pageShownAt,
  poseCarryFor,
  type PaperMap,
} from './poseCarry';

type Point = [number, number];
type Place = (point: Point) => Point;

/** A clockwise turn on the page (y down), about the origin. */
const turned =
  (degrees: number): Place =>
  ([x, y]) => {
    const r = (degrees * Math.PI) / 180;
    return [x * Math.cos(r) - y * Math.sin(r), x * Math.sin(r) + y * Math.cos(r)];
  };
const mirrored: Place = ([x, y]) => [-x, y];
const then =
  (...places: Place[]): Place =>
  (point) =>
    places.reduce((at, place) => place(at), point);

/** A face: its corners on the paper, and where its fold lays each. */
interface Face {
  paper: Point[];
  place: Place;
}

const LEFT: Point[] = [
  [-50, -50],
  [0, -50],
  [0, 50],
  [-50, 50],
];
const RIGHT: Point[] = [
  [0, -50],
  [50, -50],
  [50, 50],
  [0, 50],
];

/**
 * A 100-unit square folded in half along x = 0, as the kernel holds it from
 * one half: that half where it lies, the other laid over it, mirrored.
 */
function bookFold(held: 'left' | 'right'): Face[] {
  return held === 'left'
    ? [
        { paper: LEFT, place: (p) => p },
        { paper: RIGHT, place: mirrored },
      ]
    : [
        { paper: LEFT, place: mirrored },
        { paper: RIGHT, place: (p) => p },
      ];
}

/** Faces as a flat capture keeps them on its picture: the paper, then the posed, unspread picture. */
function storedFaces(faces: Face[], pose: Place = (p) => p): DiagramPaperFaces {
  const points: [number, number, number, number][] = [];
  const rings = faces.map(({ paper, place }) =>
    paper.map((corner) => {
      const [u, v] = pose(place(corner));
      points.push([corner[0], corner[1], u * 4, v * 4]);
      return points.length - 1;
    })
  );
  return { points, rings, levels: faces.map(() => 0) };
}

/** A page: faces posed on a picture, read back as a capture keeps them. */
function page(faces: Face[], pose?: Place): PaperMap {
  return pageOfPaperFaces(storedFaces(faces, pose))!;
}

/** A fold before any turn: faces as the kernel's paper scene names them, shifted on its sheet as a pattern's are. */
function fold(faces: Face[]): PaperMap {
  const sheet: { x: number; y: number }[] = [];
  const shift = 300;
  const scene = {
    sheet_points: sheet,
    faces: faces.map(({ paper, place }) => ({
      points: paper.map(([x, y]) => {
        sheet.push({ x: x + shift, y: y - shift });
        return sheet.length - 1;
      }),
      outline: paper.map((corner) => {
        const [x, y] = place(corner);
        return { x: x * 2, y: y * 2 };
      }),
    })),
  };
  return foldOfScene(scene)!;
}

const carry = (
  from: PaperMap,
  into: PaperMap,
  turns: TurnKind[] = [],
  held: 'front' | 'back' = 'front'
) => carriedFlatPose({ page: from, turns }, into, held);

describe('carriedFlatPose', () => {
  it('keeps the pose the step before had, when the same paper is held', () => {
    expect(carry(page(bookFold('left'), turned(30)), fold(bookFold('left')))).toEqual({
      status: 'carried',
      side: 'front',
      rotationDeg: 30,
      kept: 1,
    });
  });

  it('turns the step over when face 1 is the other half: the same model, seen as before', () => {
    // Held from the right half, the front pass shows the other side of the folded model.
    expect(carry(page(bookFold('left'), turned(30)), fold(bookFold('right')))).toEqual({
      status: 'carried',
      side: 'back',
      rotationDeg: 30,
      kept: 1,
    });
    // Read on the rear pass, the same pose is the front.
    expect(
      carry(page(bookFold('left'), turned(30)), fold(bookFold('right')), [], 'back')
    ).toMatchObject({
      side: 'front',
      rotationDeg: 30,
    });
  });

  it('applies the cards between the steps, in order', () => {
    const before = page(bookFold('left'));
    const now = fold(bookFold('left'));
    expect(carry(before, now, [{ kind: 'turn-over', axis: 'vertical' }])).toMatchObject({
      side: 'back',
      rotationDeg: 0,
    });
    expect(carry(before, now, [{ kind: 'turn-over', axis: 'horizontal' }])).toMatchObject({
      side: 'back',
      rotationDeg: 180,
    });
    expect(
      carry(before, now, [{ kind: 'rotate', rotate: { amount: 'quarter', direction: 'cw' } }])
    ).toMatchObject({
      side: 'front',
      rotationDeg: 90,
    });
    expect(
      carry(before, now, [{ kind: 'rotate', rotate: { amount: 'eighth', direction: 'ccw' } }])
    ).toMatchObject({
      side: 'front',
      rotationDeg: 315,
    });
    expect(
      carry(before, now, [
        { kind: 'rotate', rotate: { amount: 'degrees', degrees: 20, direction: 'cw' } },
        { kind: 'rotate', rotate: { amount: 'degrees', degrees: 2.5, direction: 'cw' } },
      ])
    ).toMatchObject({ side: 'front', rotationDeg: 22.5 });
  });

  it('keeps the paper that did not move still when a flap moves, at any angle', () => {
    // Step two: the left half's lower corner folded up along a 53.13° line (3-4-5), the rest as it was.
    const corner: Point[] = [
      [-50, -50],
      [-20, -50],
      [-50, -10],
    ];
    const angle = Math.atan2(40, -30);
    const reflect: Place = ([x, y]) => {
      // About the line through (-20, -50) at `angle`.
      const [dx, dy] = [x + 20, y + 50];
      const [c, s] = [Math.cos(2 * angle), Math.sin(2 * angle)];
      return [-20 + dx * c + dy * s, -50 + dx * s - dy * c];
    };
    const rest: Point[] = [
      [-20, -50],
      [0, -50],
      [0, 50],
      [-50, 50],
      [-50, -10],
    ];
    const flapped: Face[] = [
      { paper: corner, place: reflect },
      { paper: rest, place: (p) => p },
      { paper: RIGHT, place: mirrored },
    ];
    const pose = then(turned(53.1301));
    const carried = carry(page(bookFold('left'), pose), fold(flapped));
    expect(carried).toMatchObject({ status: 'carried', side: 'front' });
    if (carried.status !== 'carried') return;
    expect(carried.rotationDeg).toBe(53.13);
    // Only the corner moved: about 6% of the paper.
    expect(carried.kept).toBeGreaterThan(0.9);
  });

  it('takes the half the vote finds first when a fold in half leaves half where it was', () => {
    // A flat square, then folded in half: either half could be the one that stayed.
    const square: Face[] = [
      { paper: [...LEFT.slice(0, 1), [50, -50], [50, 50], LEFT[3]!], place: (p) => p },
    ];
    const carried = carry(page(square), fold(bookFold('left')));
    expect(carried.status).toBe('carried');
    expect(carried.kept).toBeCloseTo(0.5, 1);
  });

  it('carries nothing between papers of another size, or when too little stays where it was', () => {
    const wider: Face[] = [
      {
        paper: [
          [-60, -50],
          [60, -50],
          [60, 50],
          [-60, 50],
        ],
        place: (p) => p,
      },
    ];
    expect(carry(page(bookFold('left')), fold(wider))).toEqual({
      status: 'not-carried',
      why: 'paper-size',
      kept: 0,
    });
    // Each quarter turned its own way: no pose keeps more than a quarter of the paper.
    const quarters = (turn: (index: number) => number): Face[] =>
      [
        [
          [-50, -50],
          [0, -50],
          [0, 0],
          [-50, 0],
        ],
        [
          [0, -50],
          [50, -50],
          [50, 0],
          [0, 0],
        ],
        [
          [0, 0],
          [50, 0],
          [50, 50],
          [0, 50],
        ],
        [
          [-50, 0],
          [0, 0],
          [0, 50],
          [-50, 50],
        ],
      ].map((paper, index) => ({ paper: paper as Point[], place: turned(turn(index)) }));
    expect(carry(page(quarters((index) => index * 90)), fold(quarters(() => 0)))).toMatchObject({
      status: 'not-carried',
      why: 'too-little-kept',
    });
  });
});

describe('pageShownAt', () => {
  const posed = (side: 'front' | 'back', degrees: number): Place =>
    then(side === 'back' ? mirrored : (point) => point, turned(degrees));
  /** Where a page lays the corners of its faces, one number after another. */
  const laid = ({ faces }: PaperMap) =>
    faces.flatMap(({ ring, map }) =>
      ring.flatMap((corner) => map!.map(([x, y]) => x * corner[0]! + y * corner[1]!))
    );

  it('is the page the same fold is kept on when it is posed so', () => {
    const poses = [
      ['front', 0],
      ['front', 127.5],
      ['back', 0],
      ['back', 300],
    ] as const;
    for (const [side, rotationDeg] of poses) {
      const was = page(bookFold('left'), posed(side, rotationDeg));
      for (const [to, degrees] of poses) {
        const shown = laid(
          pageShownAt(was, { side, rotationDeg }, { side: to, rotationDeg: degrees })
        );
        const kept = laid(page(bookFold('left'), posed(to, degrees)));
        expect(shown).toHaveLength(16);
        shown.forEach((value, index) => {
          expect(value, `${side} ${rotationDeg} to ${to} ${degrees}`).toBeCloseTo(kept[index]!, 9);
        });
      }
    }
  });
});

describe('foldOfScene', () => {
  it('reads each face’s map from the kernel’s scene, the paper centred on its box', () => {
    const map = foldOfScene(halfFoldOnSheetKernelScene())!;
    expect(map.width).toBe(100);
    expect(map.height).toBe(100);
    // The near half lies where it is; the far half is laid over it, mirrored top to bottom.
    const near = map.faces[0]!.map!;
    expect([near[0][0], near[0][1], near[1][0], near[1][1]].map((value) => value + 0)).toEqual([
      1, 0, 0, 1,
    ]);
    const far = map.faces[1]!.map!;
    expect(
      [far[0][0], far[0][1], far[1][0], far[1][1]].map((value) => Math.round(value * 1e9) / 1e9 + 0)
    ).toEqual([1, 0, 0, -1]);
    expect(map.faces[1]!.ring).toEqual([
      [-50, 50],
      [50, 50],
      [50, 0],
      [-50, 0],
    ]);
  });
});

describe('poseCarryFor', () => {
  const FLAT: DiagramCpRender = {
    mode: 'folded-flat',
    side: 'front',
    rotationDeg: 30,
    foldCase: 1,
  };
  const withFaces = (id: string) =>
    cpStep(id, FLAT, {
      ...scenePicture(`scene-${id}`),
      paperFaces: JSON.stringify(storedFaces(bookFold('left'), turned(30))),
    });
  const diagramOf = (steps: DiagramEntry[]) => ({
    ...createDiagram({ newId: () => 'diagram-1' }),
    steps,
  });

  it('carries from the step right before, through the cards between, in order', () => {
    const document = diagramOf([
      withFaces('a'),
      createTurn({ kind: 'turn-over', axis: 'vertical' }, () => 'turn-1'),
      createTurn(
        { kind: 'rotate', rotate: { amount: 'quarter', direction: 'cw' } },
        () => 'turn-2'
      ),
      cpStep('b'),
    ]);
    const found = poseCarryFor(document, 'b');
    expect(found.status).toBe('source');
    if (found.status !== 'source') return;
    expect(found.source.turns).toEqual([
      { kind: 'turn-over', axis: 'vertical' },
      { kind: 'rotate', rotate: { amount: 'quarter', direction: 'cw' } },
    ]);
    expect(carriedFlatPose(found.source, fold(bookFold('left')), 'front')).toMatchObject({
      side: 'back',
      rotationDeg: 60,
    });
  });

  it('has nothing to carry from for the first step, after a step drawn another way, or past a newer build’s card', () => {
    expect(poseCarryFor(diagramOf([cpStep('a')]), 'a')).toEqual({ status: 'none', why: 'first' });
    expect(poseCarryFor(diagramOf([cpStep('a'), cpStep('b')]), 'b')).toEqual({
      status: 'none',
      why: 'not-flat',
    });
    expect(poseCarryFor(diagramOf([cpStep('a', FLAT), cpStep('b')]), 'b')).toEqual({
      status: 'none',
      why: 'no-faces',
    });
    const unknown = {
      ...createTurn({ kind: 'turn-over', axis: 'vertical' }, () => 'turn-1'),
      unknown: { kind: 'spin' },
    };
    expect(poseCarryFor(diagramOf([withFaces('a'), unknown, cpStep('b')]), 'b')).toEqual({
      status: 'none',
      why: 'unknown-turn',
    });
    const perspective: DiagramCpRender = {
      ...FLAT,
      spread: { kind: 'connected', version: 1, amount: 0.3 },
      presentation: { kind: 'perspective' },
    } as never;
    expect(
      poseCarryFor(
        diagramOf([
          {
            ...withFaces('a'),
            source: { ...withFaces('a').source!, render: perspective },
          } as never,
          cpStep('b'),
        ]),
        'b'
      )
    ).toEqual({ status: 'none', why: 'not-flat' });
  });

  it('carries from a step a Perspective presentation was left on, unspread: it draws as the flat fold it is', () => {
    const stale = { ...FLAT, presentation: { kind: 'perspective' } } as never;
    const found = poseCarryFor(
      diagramOf([
        { ...withFaces('a'), source: { ...withFaces('a').source!, render: stale } } as never,
        cpStep('b'),
      ]),
      'b'
    );
    expect(found.status).toBe('source');
  });
});
