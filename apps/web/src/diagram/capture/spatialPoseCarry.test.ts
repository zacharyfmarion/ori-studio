import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  IDENTITY_MAT3,
  multiplyMat3,
  transposeMat3,
  viewRotation,
  viewRotationFor,
  type Mat3,
} from '@treemaker/origami-simulator';
import { describe, expect, it } from 'vitest';
import type { OristudioCpFolded3dRenderModel } from '../../engine/oristudioCpTypes';
import {
  foldHomeOrient,
  foldHomeRotation,
  foldKernelFrame,
  foldUntiltedHomeRotation,
} from '../../fold/canvas/placed/foldPlacedCamera';
import { foldTurnKind, type FoldModelTurnOp } from '../../fold/document/foldSequenceDocument';
import type { FoldTilt, FoldView } from '../../fold/engine/foldEngineWire';
import { turnRotationDegrees, type TurnKind } from '../../lib/steps/turn';
import {
  FOLDED_FIGURE_CAMERA_KEYS,
  antipodalCamera,
  readFoldedFigureCamera,
  type FoldedFigureCamera,
} from '../../paper3d/folded3dCamera';
import { toSimBasis } from '../../paper3d/folded3dMesh';
import { FACE_ON, applyMat3, normalize, rotationAbout, type Vec3 } from '../../paper3d/roomCamera';
import { det3, nearestRotation, rotationApart } from '../../paper3d/rotationFit';
import { turnMatrix, type Turn3d } from '../../paper3d/turn/turnGimbal';
import { apart, random } from '../../paper3d/turn/turnGimbal.testSupport';
import { pagePoseWithCards } from './poseCarry';
import { poseTurnOrient } from './poseTurn';
import {
  cardOnTable,
  cardsOnTable,
  carriedSpatialCamera,
  sameSpatialView,
  spatialPaperMapOf,
  spatialPaperRotation,
} from './spatialPoseCarry';
import { drawn, offSimilar } from './spatialScreen.testSupport';
import { undoneCards } from './stepCards';

type Model = OristudioCpFolded3dRenderModel;

const FIXTURES = [
  'box_90',
  'hinge_90',
  'pinwheel',
  'pinwheel_cyclic',
  'spikes_small',
  'strip_coupled',
] as const;

/** A material fixture (`paper3d/__fixtures__/material`), as the kernel emitted it. */
function fixture(name: (typeof FIXTURES)[number]): Model {
  const path = resolve(process.cwd(), `src/paper3d/__fixtures__/material/${name}.rendermodel.json`);
  return JSON.parse(readFileSync(path, 'utf8')) as Model;
}

/** A point turned by `turn`, then shifted by `shift`. */
function place(turn: Mat3, shift: Vec3, point: Vec3): [number, number, number] {
  const [x, y, z] = applyMat3(turn, point);
  return [x + shift[0], y + shift[1], z + shift[2]];
}

/** Flat `[x, y, z, …]` points, each moved by `move`. */
function movedPoints(points: readonly number[], move: (point: Vec3) => Vec3): number[] {
  const out = [...points];
  for (let i = 0; i + 2 < out.length; i += 3) {
    [out[i], out[i + 1], out[i + 2]] = move([out[i], out[i + 1], out[i + 2]]);
  }
  return out;
}

/** `model` moved rigidly in the kernel's frame: its paper and every point its frame is read from. */
function moved(model: Model, turn: Mat3, shift: Vec3): Model {
  const move = (point: Vec3) => place(turn, shift, point);
  const material = model.material!;
  return {
    ...model,
    material: { ...material, positions: material.positions.map(move) },
    cell_points: movedPoints(model.cell_points, move),
    ring_points: movedPoints(model.ring_points, move),
    edge_points: movedPoints(model.edge_points, move),
  };
}

/**
 * strip_coupled with its hanging end face (sheet x 300–400, in the plane
 * x = 100 below the table) turned `radians` further about its hinge, the
 * line x = 100 on the table: its free corners and its cell's free edge, so
 * the model's centre and radius move with it.
 */
function flapTurned(radians: number): Model {
  const model = fixture('strip_coupled');
  const material = model.material!;
  const hinge = material.positions[8];
  const turn = rotationAbout([0, 1, 0], radians);
  const about = (point: Vec3): [number, number, number] =>
    place(turn, hinge, [point[0] - hinge[0], point[1] - hinge[1], point[2] - hinge[2]]);
  const onFlap = (point: Vec3) => Math.abs(point[0] - 100) < 1e-6 && point[2] < -1e-9;
  return {
    ...model,
    material: {
      ...material,
      positions: material.positions.map((point) => (onFlap(point) ? about(point) : point)),
    },
    cell_points: movedPoints(model.cell_points, (point) => (onFlap(point) ? about(point) : point)),
  };
}

/**
 * A strip of four 100-unit squares cut apart (no creases between): flat on
 * the table, or each square turned its own way about its centre by `turns`.
 */
function looseStrip(turns: readonly Mat3[] = []): Model {
  const sheet: [number, number][] = [];
  const positions: [number, number, number][] = [];
  const faces: number[][] = [];
  for (let i = 0; i < 4; i += 1) {
    const corners: [number, number][] = [
      [100 * i, 0],
      [100 * i + 100, 0],
      [100 * i + 100, 100],
      [100 * i, 100],
    ];
    const centre: Vec3 = [100 * i + 50, 50, 0];
    faces.push(
      corners.map(([x, y]) => {
        sheet.push([x, y]);
        positions.push(place(turns[i] ?? IDENTITY_MAT3, centre, [x - centre[0], y - centre[1], 0]));
        return sheet.length - 1;
      })
    );
  }
  return {
    ...fixture('strip_coupled'),
    material: { version: 1, sheet, positions, faces, edges: [], fold_degrees: [] },
  };
}

function randomAxis(next: () => number): Vec3 {
  return normalize([next() * 2 - 1, next() * 2 - 1, next() * 2 - 1]) ?? [0, 0, 1];
}

function randomRotation(next: () => number): Mat3 {
  return rotationAbout(randomAxis(next), (next() * 2 - 1) * Math.PI);
}

/** A stored camera anywhere: yaw past a half turn, pitch past the poles, with or without an orient. */
function randomCamera(next: () => number, withOrient = next() < 0.5): FoldedFigureCamera {
  const camera = {
    yaw: (next() * 2 - 1) * 9,
    pitch: (next() * 2 - 1) * 3.5,
    zoom: 0.5 + next() * 2,
  };
  return withOrient ? { ...camera, orient: randomRotation(next) } : camera;
}

const SIM: Mat3 = [1, 0, 0, 0, 0, 1, 0, -1, 0];
/** A rotation of the kernel's frame in the sim basis a camera turns: `Q_sim = SIM · Q · SIMᵀ`. */
const inSim = (rotation: Mat3): Mat3 =>
  multiplyMat3(SIM, multiplyMat3(rotation, transposeMat3(SIM)));
const FACE_ON_T = transposeMat3(FACE_ON);
/** The orient a turn of the table's axes gives from `orient` (`poseTurnOrient`'s frame). */
const onTable = (turn: Mat3, orient: Mat3 = IDENTITY_MAT3): Mat3 =>
  multiplyMat3(FACE_ON_T, multiplyMat3(turn, multiplyMat3(FACE_ON, orient)));

/** The tilt a camera's pitch gives the table, about the screen's x axis: `viewRotation(yaw, pitch) = P · viewRotation(yaw, 0)`. */
const tiltOf = (pitch: number): Mat3 => multiplyMat3(viewRotation(0, pitch), FACE_ON_T);

/** The mirror that runs a turn about z the other way, and leaves a half turn about x or y as it is. */
const MIRROR_X: Mat3 = [-1, 0, 0, 0, 1, 0, 0, 0, 1];

/** The cards' turn of the table as the eye of a camera at `pitch` sees it: from below, each rotation the other way. */
function seenOnTable(cards: readonly TurnKind[], pitch: number): Mat3 {
  const turn = cardsOnTable(cards);
  return Math.cos(pitch) < 0 ? multiplyMat3(MIRROR_X, multiplyMat3(turn, MIRROR_X)) : turn;
}

/**
 * What a carry does to the picture: the turn in view space (x right, y up
 * the screen, z toward the eye) from where `source` draws each point of the
 * paper the two share to where `carried` draws it, the paper turned by
 * `rotation` between them.
 */
function pictureTurn(
  source: FoldedFigureCamera,
  carried: FoldedFigureCamera,
  rotation: Mat3 = IDENTITY_MAT3
): Mat3 {
  return multiplyMat3(
    multiplyMat3(viewRotationFor(carried), inSim(rotation)),
    transposeMat3(viewRotationFor(source))
  );
}

/** The turn the cards give the picture a camera at `pitch` shows: `P · C · Pᵀ`, `C` as the eye sees it. */
const cardsOnPicture = (cards: readonly TurnKind[], pitch: number): Mat3 =>
  multiplyMat3(
    tiltOf(pitch),
    multiplyMat3(seenOnTable(cards, pitch), transposeMat3(tiltOf(pitch)))
  );

const VERTICAL: TurnKind = { kind: 'turn-over', axis: 'vertical' };
const HORIZONTAL: TurnKind = { kind: 'turn-over', axis: 'horizontal' };
const QUARTER_CW: TurnKind = { kind: 'rotate', rotate: { amount: 'quarter', direction: 'cw' } };
const EIGHTH_CCW: TurnKind = { kind: 'rotate', rotate: { amount: 'eighth', direction: 'ccw' } };
const EXACT_CCW: TurnKind = {
  kind: 'rotate',
  rotate: { amount: 'degrees', degrees: 33.333, direction: 'ccw' },
};
const CARDS: readonly TurnKind[] = [VERTICAL, HORIZONTAL, QUARTER_CW, EIGHTH_CCW, EXACT_CCW];

function randomCards(next: () => number): TurnKind[] {
  return Array.from({ length: Math.floor(next() * 4) }, () => CARDS[Math.floor(next() * 5)]);
}

/** Where a camera draws a kernel point, orthographic, about the frame's centre: x right, y down. */
function onScreen(camera: FoldedFigureCamera, [px, py, pz]: Vec3): [number, number] {
  const [x, y] = applyMat3(viewRotationFor(camera), toSimBasis([px, py, pz]));
  return [x, -y];
}

/** A Fold view's tilt as the wire sends it, row by row. */
function tiltRows(m: Mat3): FoldTilt {
  return [
    [m[0], m[1], m[2]],
    [m[3], m[4], m[5]],
    [m[6], m[7], m[8]],
  ];
}

describe('spatialPaperMapOf', () => {
  it('reads each face’s ring on the paper, centred on its box, and its frame in the model', () => {
    const map = spatialPaperMapOf(fixture('strip_coupled'))!;
    expect(map.width).toBe(400);
    expect(map.height).toBe(100);
    expect(map.faces).toHaveLength(4);
    expect(map.faces[0].ring).toEqual([
      [-100, -50],
      [-100, 50],
      [-200, 50],
      [-200, -50],
    ]);
    // The first face lies as the paper does; the end face hangs a quarter turn down.
    expect(apart(map.faces[0].frame!, IDENTITY_MAT3)).toBeLessThan(1e-12);
    expect(rotationApart(map.faces[1].frame!, IDENTITY_MAT3)).toBeCloseTo(Math.PI / 2, 12);
    for (const face of map.faces) expect(det3(face.frame!)).toBeCloseTo(1, 12);
    const hinge = spatialPaperMapOf(fixture('hinge_90'))!;
    expect([hinge.width, hinge.height]).toEqual([400, 400]);
  });

  it('is null for a model kept without its material, and keeps no ring for a face it cannot name', () => {
    const model = fixture('hinge_90');
    expect(spatialPaperMapOf({ ...model, material: undefined })).toBeNull();
    const broken: Model = {
      ...model,
      material: {
        ...model.material!,
        faces: [
          [2, 1, 0],
          [3, 2, 99],
        ],
      },
    };
    const map = spatialPaperMapOf(broken)!;
    expect(map.faces[1]).toEqual({ ring: [], frame: null });
    expect(map.faces[0].frame).not.toBeNull();
  });
});

describe('spatialPaperRotation', () => {
  it.each(FIXTURES)('finds the rigid move of %s, a half turn included', (name) => {
    const next = random(name.length * 101);
    const source = fixture(name);
    const halfTurn = rotationAbout(randomAxis(next), Math.PI);
    for (const turn of [randomRotation(next), randomRotation(next), halfTurn]) {
      const target = moved(source, turn, [next() * 500, next() * 500, next() * 500]);
      const carried = spatialPaperRotation(spatialPaperMapOf(source)!, spatialPaperMapOf(target)!);
      expect(carried.status).toBe('carried');
      if (carried.status !== 'carried') continue;
      expect(apart(carried.rotation, turn)).toBeLessThan(1e-12);
      expect(carried.kept).toBe(1);
    }
  });

  it('finds no turn, exactly, where the paper did not move', () => {
    const source = fixture('box_90');
    const target = moved(source, IDENTITY_MAT3, [40, -7, 3]);
    const carried = spatialPaperRotation(spatialPaperMapOf(source)!, spatialPaperMapOf(target)!);
    expect(carried).toEqual({ status: 'carried', rotation: IDENTITY_MAT3, kept: 1 });
  });

  it('keeps the paper that did not move when one flap turns about its hinge', () => {
    const next = random(5);
    const turn = randomRotation(next);
    const target = moved(flapTurned(1.1), turn, [30, 60, -90]);
    const carried = spatialPaperRotation(
      spatialPaperMapOf(fixture('strip_coupled'))!,
      spatialPaperMapOf(target)!
    );
    expect(carried.status).toBe('carried');
    if (carried.status !== 'carried') return;
    expect(apart(carried.rotation, turn)).toBeLessThan(1e-12);
    // The flap is a quarter of the paper: 12 of the samples' 48 columns.
    expect(carried.kept).toBe(0.75);
  });

  it('says nothing between papers of two sizes, or when no rotation keeps enough paper', () => {
    const source = looseStrip();
    const grown: Model = {
      ...source,
      material: {
        ...source.material!,
        sheet: source.material!.sheet.map(([x, y]): [number, number] => [x * 1.02, y]),
      },
    };
    expect(spatialPaperRotation(spatialPaperMapOf(source)!, spatialPaperMapOf(grown)!)).toEqual({
      status: 'not-carried',
      why: 'paper-size',
      kept: 0,
    });
    // Each quarter of the paper turned its own way: none keeps more than a quarter.
    const axis = normalize([1, 1, 0])!;
    const scattered = looseStrip([0, 1, 2, 3].map((i) => rotationAbout(axis, i * 0.5)));
    expect(spatialPaperRotation(spatialPaperMapOf(source)!, spatialPaperMapOf(scattered)!)).toEqual(
      { status: 'not-carried', why: 'too-little-kept', kept: 0.25 }
    );
  });
});

/**
 * Each card, and the gimbal's angles for the same turn, which
 * `foldTurn3dKind` reads back as it: an exact angle Fold says to a
 * hundredth (`foldTurn3dAsSaid`), so 33.25 here, not 33.333.
 */
const GIMBAL: readonly [TurnKind, Turn3d][] = [
  [VERTICAL, { frontBack: 0, leftRight: 180, spin: 0 }],
  [HORIZONTAL, { frontBack: 180, leftRight: 0, spin: 0 }],
  [QUARTER_CW, { frontBack: 0, leftRight: 0, spin: -90 }],
  [EIGHTH_CCW, { frontBack: 0, leftRight: 0, spin: 45 }],
  [
    { kind: 'rotate', rotate: { amount: 'degrees', degrees: 33.25, direction: 'ccw' } },
    { frontBack: 0, leftRight: 0, spin: 33.25 },
  ],
];

describe('cardOnTable', () => {
  it('turns the model as Pose’s Turn Model and Fold’s 3D turn of the same angles do', () => {
    const zero = rotationAbout(normalize([0.3, -1, 2])!, 0.9);
    for (const [card, turn] of GIMBAL) {
      expect(apart(cardOnTable(card), turnMatrix(turn))).toBeLessThan(1e-15);
      expect(foldTurnKind({ kind: 'rotate-3d', turn })).toEqual(card);
      expect(apart(onTable(cardOnTable(card), zero), poseTurnOrient(turn, zero)!)).toBeLessThan(
        1e-15
      );
    }
    const exact = { frontBack: 0, leftRight: 0, spin: 33.333 };
    expect(apart(cardOnTable(EXACT_CCW), turnMatrix(exact))).toBeLessThan(1e-15);
  });

  it('turns over exactly, so two turn-overs are none', () => {
    expect(apart(cardsOnTable([VERTICAL, VERTICAL]), IDENTITY_MAT3)).toBe(0);
    expect(apart(cardsOnTable([HORIZONTAL, HORIZONTAL]), IDENTITY_MAT3)).toBe(0);
    expect(cardsOnTable([])).toEqual(IDENTITY_MAT3);
  });

  it('applies the cards in order, each after the one before', () => {
    const both = multiplyMat3(cardOnTable(QUARTER_CW), cardOnTable(VERTICAL));
    expect(apart(cardsOnTable([VERTICAL, QUARTER_CW]), both)).toBe(0);
    expect(apart(cardsOnTable([QUARTER_CW, VERTICAL]), both)).toBeGreaterThan(1);
  });

  it('at the top view, does to the picture what each card does to a flat page', () => {
    // A flat sheet at the top view: the kernel's paper as it lies, y down the screen.
    const top: FoldedFigureCamera = { yaw: 0, pitch: 0, zoom: 1 };
    const paper: Vec3[] = [
      [0, 0, 0],
      [37, -12, 0],
      [-5, 81, 0],
    ];
    expect(onScreen(top, [37, -12, 0])).toEqual([37, -12]);
    /** The page matrix of `cards` (`pagePoseWithCards`): R(degrees) clockwise, after the mirror x ↦ −x. */
    const flatPage = (cards: readonly TurnKind[]): [number, number, number, number] => {
      const { mirrored, degrees } = pagePoseWithCards({ mirrored: false, degrees: 0 }, cards);
      const [c, s] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
      return mirrored ? [-c, -s, -s, c] : [c, -s, s, c];
    };
    const rounded = (m: readonly number[]) => m.map((value) => Math.round(value) + 0);
    // Over side to side mirrors x, over top to bottom mirrors y, a clockwise quarter takes x to y.
    expect(rounded(flatPage([VERTICAL]))).toEqual([-1, 0, 0, 1]);
    expect(rounded(flatPage([HORIZONTAL]))).toEqual([1, 0, 0, -1]);
    expect(rounded(flatPage([QUARTER_CW]))).toEqual([0, -1, 1, 0]);
    for (const cards of [
      [VERTICAL],
      [HORIZONTAL],
      [QUARTER_CW],
      [EIGHTH_CCW],
      [EXACT_CCW],
      [VERTICAL, QUARTER_CW, EXACT_CCW, HORIZONTAL],
      [QUARTER_CW, VERTICAL],
    ]) {
      const carried = carriedSpatialCamera(top, top, IDENTITY_MAT3, cards);
      const [a, b, c, d] = flatPage(cards);
      for (const point of paper) {
        const [x, y] = onScreen(top, point);
        const [u, v] = onScreen(carried, point);
        expect(u).toBeCloseTo(a * x + b * y, 9);
        expect(v).toBeCloseTo(c * x + d * y, 9);
      }
    }
  });

  it('turns a Fold state’s home camera as Fold’s own turns do: H′ = G·H', () => {
    // Fold's view steps (`oristudio-fold`, `View` and `spatial/view.rs`): Turn
    // over runs the turn back and flips, top to bottom with a half turn after;
    // Rotate adds its angle, counterclockwise positive; a 3D turn tilts the
    // home camera so that H′ = G·H.
    const tiltOf = (view: FoldView): Mat3 =>
      view.tilt ? [...view.tilt[0], ...view.tilt[1], ...view.tilt[2]] : IDENTITY_MAT3;
    const after = (view: FoldView, op: FoldModelTurnOp): FoldView => {
      if (op.kind === 'turn') {
        const back = -view.rotation + (op.axis === 'horizontal' ? Math.PI : 0);
        return { ...view, flipped: !view.flipped, rotation: back };
      }
      if (op.kind === 'rotate') {
        const degrees = turnRotationDegrees(op.rotate);
        const signed = op.rotate.direction === 'ccw' ? degrees : -degrees;
        return { ...view, rotation: view.rotation + (signed * Math.PI) / 180 };
      }
      const turn = foldUntiltedHomeRotation(view);
      const tilted = multiplyMat3(
        transposeMat3(turn),
        multiplyMat3(turnMatrix(op.turn), multiplyMat3(turn, tiltOf(view)))
      );
      return { ...view, tilt: tiltRows(tilted) };
    };
    const ops: FoldModelTurnOp[] = [
      { kind: 'turn', axis: 'vertical' },
      { kind: 'turn', axis: 'horizontal' },
      { kind: 'rotate', rotate: { amount: 'quarter', direction: 'cw' } },
      { kind: 'rotate', rotate: { amount: 'degrees', degrees: 30, direction: 'ccw' } },
      { kind: 'rotate-3d', turn: { frontBack: 0, leftRight: 180, spin: 0 } },
      { kind: 'rotate-3d', turn: { frontBack: 180, leftRight: 0, spin: 0 } },
      { kind: 'rotate-3d', turn: { frontBack: 0, leftRight: 0, spin: 45 } },
    ];
    const tilt = rotationAbout(normalize([1, -2, 0.5])!, 0.8);
    // Fold's model frame (y up) in the kernel's (y down), at 2.5 kernel units a unit.
    const kernel = foldKernelFrame({
      model_to_kernel: [
        [2.5, 0, 0, 10],
        [0, -2.5, 0, 20],
        [0, 0, -2.5, 0],
      ],
    });
    for (const rotation of [0, 0.7, -2.1, Math.PI]) {
      for (const flipped of [false, true]) {
        for (const tilted of [false, true]) {
          const view: FoldView = { flipped, rotation, ...(tilted ? { tilt: tiltRows(tilt) } : {}) };
          const camera: FoldedFigureCamera = {
            yaw: 0,
            pitch: 0,
            zoom: 1,
            orient: foldHomeOrient(foldHomeRotation(view), kernel),
          };
          for (const op of ops) {
            const carried = carriedSpatialCamera(camera, camera, IDENTITY_MAT3, [
              foldTurnKind(op)!,
            ]);
            const expected = foldHomeOrient(foldHomeRotation(after(view, op)), kernel);
            expect(apart(carried.orient!, expected)).toBeLessThan(1e-12);
          }
        }
      }
    }
  });
});

describe('carriedSpatialCamera', () => {
  it('shows the shared paper as the source does: viewRotation(T) · Q_sim = viewRotation(S)', () => {
    const next = random(41);
    for (let i = 0; i < 200; i += 1) {
      const source = i % 4 === 0 ? antipodalCamera(randomCamera(next)) : randomCamera(next);
      const turn = randomRotation(next);
      const carried = carriedSpatialCamera(source, randomCamera(next), turn, []);
      const shown = multiplyMat3(viewRotationFor(carried), inSim(turn));
      expect(apart(shown, viewRotationFor(source))).toBeLessThan(1e-12);
    }
  });

  it('turns the picture the source shows by the cards between, as its eye sees the table', () => {
    const next = random(42);
    for (let i = 0; i < 100; i += 1) {
      const source = randomCamera(next);
      const turn = randomRotation(next);
      const cards = randomCards(next);
      const carried = carriedSpatialCamera(source, randomCamera(next), turn, cards);
      expect(
        apart(pictureTurn(source, carried, turn), cardsOnPicture(cards, source.pitch))
      ).toBeLessThan(1e-12);
    }
  });

  it('keeps the source’s yaw and pitch and the target’s zoom, and stores a rotation a file reads back', () => {
    const next = random(43);
    for (let i = 0; i < 50; i += 1) {
      const source = randomCamera(next);
      const target = randomCamera(next);
      const carried = carriedSpatialCamera(source, target, randomRotation(next), randomCards(next));
      expect(carried.yaw).toBe(source.yaw);
      expect(carried.pitch).toBe(source.pitch);
      expect(carried.zoom).toBe(target.zoom);
      const orient = carried.orient!;
      expect(apart(multiplyMat3(orient, transposeMat3(orient)), IDENTITY_MAT3)).toBeLessThan(1e-12);
      expect(det3(orient)).toBeCloseTo(1, 12);
      for (const key of Object.keys(carried)) expect(FOLDED_FIGURE_CAMERA_KEYS.has(key)).toBe(true);
      expect(readFoldedFigureCamera(JSON.parse(JSON.stringify(carried)))).toEqual(carried);
    }
  });

  it('stays a rotation over ten carries in a row', () => {
    const next = random(44);
    let camera = randomCamera(next, true);
    for (let i = 0; i < 10; i += 1) {
      const turn = randomRotation(next);
      const cards = randomCards(next);
      const carried = carriedSpatialCamera(camera, randomCamera(next), turn, cards);
      const orient = carried.orient!;
      expect(apart(multiplyMat3(orient, transposeMat3(orient)), IDENTITY_MAT3)).toBeLessThan(1e-12);
      expect(
        apart(pictureTurn(camera, carried, turn), cardsOnPicture(cards, camera.pitch))
      ).toBeLessThan(1e-12);
      camera = carried;
    }
  });

  it('is the source’s camera, bit for bit, when nothing turns the model', () => {
    const next = random(45);
    const withOrient = randomCamera(next, true);
    const without = randomCamera(next, false);
    const target = randomCamera(next);
    for (const rotation of [IDENTITY_MAT3, rotationAbout([0, 0, 1], 1e-10)]) {
      for (const cards of [[], [VERTICAL, VERTICAL]]) {
        const carried = carriedSpatialCamera(withOrient, target, rotation, cards);
        expect(carried).toEqual({ ...withOrient, zoom: target.zoom });
        expect(carried.orient!.every((value, k) => Object.is(value, withOrient.orient![k]))).toBe(
          true
        );
        const plain = carriedSpatialCamera(without, target, rotation, cards);
        expect(plain).toEqual({ yaw: without.yaw, pitch: without.pitch, zoom: target.zoom });
        expect('orient' in plain).toBe(false);
      }
    }
  });

  it('carries there and back to the view it started from', () => {
    const next = random(46);
    for (let i = 0; i < 50; i += 1) {
      const source = randomCamera(next);
      const target = randomCamera(next);
      const turn = randomRotation(next);
      const cards = randomCards(next);
      const there = carriedSpatialCamera(source, target, turn, cards);
      const back = carriedSpatialCamera(there, source, transposeMat3(turn), undoneCards(cards));
      expect(apart(viewRotationFor(back), viewRotationFor(source))).toBeLessThan(1e-12);
      expect(sameSpatialView(back, source)).toBe(true);
    }
  });
});

/** A rotation's angle, 0 to π, and its axis the right-handed way; for a half turn, either way. */
function axisAngle(m: Mat3): { angle: number; axis: Vec3 } {
  const angle = rotationApart(m, IDENTITY_MAT3);
  if (angle < Math.PI - 1e-6) {
    return { angle, axis: normalize([m[7] - m[5], m[2] - m[6], m[3] - m[1]])! };
  }
  // A half turn is 2·a·aᵀ − 1: any column of it plus 1 lies along the axis; the longest is surest.
  const columns: Vec3[] = [
    [m[0] + 1, m[3], m[6]],
    [m[1], m[4] + 1, m[7]],
    [m[2], m[5], m[8] + 1],
  ];
  const longest = columns.reduce((a, b) => (Math.hypot(...a) >= Math.hypot(...b) ? a : b));
  return { angle, axis: normalize(longest)! };
}

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

describe('the cards as the reader of the source step sees them', () => {
  const DEGREE = Math.PI / 180;
  const QUARTER_CCW: TurnKind = { kind: 'rotate', rotate: { amount: 'quarter', direction: 'ccw' } };
  /** A camera at `pitch` at each yaw, with no orient and with one: the cards turn the picture, whatever it shows. */
  const camerasAt = (pitch: number): FoldedFigureCamera[] =>
    [0, 30 * DEGREE, 90 * DEGREE, -28 * DEGREE].flatMap((yaw) => [
      { yaw, pitch, zoom: 1 },
      { yaw, pitch, zoom: 1.4, orient: rotationAbout(normalize([0.4, -1, 0.7])!, 0.9) },
    ]);
  /** The turn `cards` give the picture `source` shows, the paper unmoved between. */
  const turnOf = (source: FoldedFigureCamera, cards: readonly TurnKind[]) =>
    pictureTurn(source, carriedSpatialCamera(source, source, IDENTITY_MAT3, cards));

  it('from straight above or below, turns over left to right and top to bottom, and rotates the card’s way on screen', () => {
    /** A turn's map of a y-down screen, `after = M · before`, row by row, to a millionth. */
    const screenMap = (turn: Mat3) =>
      [turn[0], -turn[1], -turn[3], turn[4]].map((value) => Math.round(value * 1e6) / 1e6 + 0);
    for (const pitch of [0, Math.PI]) {
      for (const source of camerasAt(pitch)) {
        for (const [card, map] of [
          // Left ↔ right, top ↔ bottom, and right → down (clockwise) or right → up.
          [VERTICAL, [-1, 0, 0, 1]],
          [HORIZONTAL, [1, 0, 0, -1]],
          [QUARTER_CW, [0, -1, 1, 0]],
          [QUARTER_CCW, [0, 1, -1, 0]],
        ] as const) {
          const turn = turnOf(source, [card]);
          const where = `${JSON.stringify(card)} at yaw ${source.yaw}, pitch ${pitch}`;
          expect(screenMap(turn), where).toEqual(map);
          // Nothing of the screen's plane goes into depth, or out of it.
          for (const k of [2, 5, 6, 7]) expect(Math.abs(turn[k]), where).toBeLessThan(1e-12);
        }
      }
    }
  });

  it('from an eye above or below the table at a slant, turns over about its lines and rotates about its normal the card’s way', () => {
    for (const pitch of [-2.06, 0.6]) {
      // The table's normal in view space, toward the eye above it: away from it below.
      const normal: Vec3 = [0, -Math.sin(pitch), Math.cos(pitch)];
      for (const source of camerasAt(pitch)) {
        const where = `yaw ${source.yaw}, pitch ${pitch}`;
        const vertical = axisAngle(turnOf(source, [VERTICAL]));
        expect(vertical.angle, where).toBeCloseTo(Math.PI, 9);
        // Up the screen, with nothing across it, and on the table: left ↔ right.
        expect(vertical.axis[0], where).toBeCloseTo(0, 9);
        expect(dot(vertical.axis, normal), where).toBeCloseTo(0, 9);
        const horizontal = axisAngle(turnOf(source, [HORIZONTAL]));
        expect(horizontal.angle, where).toBeCloseTo(Math.PI, 9);
        // Across the screen: top ↔ bottom.
        expect(Math.abs(horizontal.axis[0]), where).toBeCloseTo(1, 9);
        for (const [card, degrees] of [
          [QUARTER_CW, -90],
          [QUARTER_CCW, 90],
          [EIGHTH_CCW, 45],
          [EXACT_CCW, 33.333],
        ] as const) {
          const { angle, axis } = axisAngle(turnOf(source, [card]));
          expect(Math.abs(dot(axis, normal)), where).toBeCloseTo(1, 9);
          // As the eye sees it, looking down view z: counterclockwise positive, the card's way.
          expect((angle * Math.sign(axis[2])) / DEGREE, where).toBeCloseTo(degrees, 6);
        }
      }
    }
  });

  it('keeps a yaw-0 camera above the table as it was, bit for bit: Pose’s and Fold’s turn of the model', () => {
    const next = random(48);
    for (const cards of [[QUARTER_CW], [VERTICAL, EIGHTH_CCW], [HORIZONTAL, EXACT_CCW]]) {
      for (const pitch of [0, 0.6, -1.2]) {
        const source: FoldedFigureCamera = { yaw: 0, pitch, zoom: 1, orient: randomRotation(next) };
        const turn = randomRotation(next);
        // The orientation as it was worked out before the cards were read from the eye.
        const before = multiplyMat3(
          FACE_ON_T,
          multiplyMat3(
            cardsOnTable(cards),
            multiplyMat3(FACE_ON, multiplyMat3(source.orient!, transposeMat3(inSim(turn))))
          )
        );
        expect(carriedSpatialCamera(source, source, turn, cards).orient).toEqual(
          nearestRotation(before)
        );
      }
    }
  });
});

describe('sameSpatialView', () => {
  const camera: FoldedFigureCamera = { yaw: 0.4, pitch: -0.9, zoom: 1 };
  const DEGREE = Math.PI / 180;

  it('is one view to a hundredth of a degree, whatever the zoom', () => {
    expect(sameSpatialView(camera, camera)).toBe(true);
    expect(sameSpatialView(camera, { ...camera, zoom: 3 })).toBe(true);
    expect(sameSpatialView(camera, { ...camera, yaw: camera.yaw + 0.005 * DEGREE })).toBe(true);
    expect(sameSpatialView(camera, { ...camera, yaw: camera.yaw + 0.02 * DEGREE })).toBe(false);
    expect(sameSpatialView(camera, antipodalCamera(camera))).toBe(false);
  });

  it('reads the whole view, however its yaw, pitch and orient spell it', () => {
    // The same view as an orient alone, from the top view's yaw and pitch.
    const spelled: FoldedFigureCamera = {
      yaw: 0,
      pitch: 0,
      zoom: 1,
      orient: multiplyMat3(FACE_ON_T, viewRotation(camera.yaw, camera.pitch)),
    };
    expect(sameSpatialView(camera, spelled)).toBe(true);
  });
});

describe('the shared paper on screen', () => {
  it.each(FIXTURES)(
    'draws %s’s paper where the source draws it, moved rigidly, in perspective and orthographic',
    (name) => {
      const next = random(name.length * 7 + 1);
      const source = fixture(name);
      const points = source.material!.positions;
      for (const turn of [randomRotation(next), rotationAbout(randomAxis(next), Math.PI)]) {
        const target = moved(source, turn, [next() * 300, next() * 300, next() * 300]);
        const carried = spatialPaperRotation(
          spatialPaperMapOf(source)!,
          spatialPaperMapOf(target)!
        );
        if (carried.status !== 'carried') throw new Error('expected a carry');
        const shared = target.material!.positions;
        for (const sourceCamera of [randomCamera(next, false), randomCamera(next, true)]) {
          // At the source's zoom: the same picture, point for point.
          const sameZoom = carriedSpatialCamera(sourceCamera, sourceCamera, carried.rotation, []);
          for (const perspective of [true, false]) {
            const before = drawn(source, sourceCamera, points, perspective);
            const after = drawn(target, sameZoom, shared, perspective);
            before.forEach(([x, y], i) => {
              expect(after[i][0]).toBeCloseTo(x, 8);
              expect(after[i][1]).toBeCloseTo(y, 8);
            });
          }
          // At the target's own zoom: the same picture, scaled about the frame's centre.
          const ownZoom = carriedSpatialCamera(
            sourceCamera,
            { ...sourceCamera, zoom: 1.7 },
            carried.rotation,
            []
          );
          const before = drawn(source, sourceCamera, points, false);
          expect(offSimilar(before, drawn(target, ownZoom, shared, false))).toBeLessThan(1e-8);
        }
      }
    }
  );

  it('keeps the paper that did not move where it was when a flap turns, orthographic', () => {
    const next = random(77);
    const source = fixture('strip_coupled');
    const target = moved(flapTurned(1.1), randomRotation(next), [30, 60, -90]);
    const carried = spatialPaperRotation(spatialPaperMapOf(source)!, spatialPaperMapOf(target)!);
    if (carried.status !== 'carried') throw new Error('expected a carry');
    const sourceCamera = randomCamera(next, true);
    const camera = carriedSpatialCamera(sourceCamera, sourceCamera, carried.rotation, []);
    const at = (model: Model, vertices: readonly number[]) =>
      vertices.map((vertex) => model.material!.positions[vertex]);
    // The flap's free corners are 2 and 3; the rest of the paper stayed put.
    const still = [0, 1, 4, 5, 6, 7, 8, 9];
    expect(
      offSimilar(
        drawn(source, sourceCamera, at(source, still), false),
        drawn(target, camera, at(target, still), false)
      )
    ).toBeLessThan(1e-8);
    const all = [...still, 2, 3];
    expect(
      offSimilar(
        drawn(source, sourceCamera, at(source, all), false),
        drawn(target, camera, at(target, all), false)
      )
    ).toBeGreaterThan(1);
  });
});
