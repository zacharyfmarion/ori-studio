/**
 * A flat fold's stored picture, as it is painted: one an earlier build
 * captured a face at a time is drawn as a capture made now draws it, with no
 * Refresh (`paintedScene`). And what tells a simulated picture drawn now, and
 * one that shows what a capture draws.
 */
import {
  boundingRadius,
  cameraUniforms,
  centroid,
  meshToPaperScene,
  meshTopologyFor,
  prepareFoldModel,
  type MeshToPaperSceneOptions,
} from '@treemaker/origami-simulator';
import { makeBookFoldFixture } from '@treemaker/origami-simulator/testing';
import { describe, expect, it } from 'vitest';
import {
  plainBook,
  precreasedBook,
  precreasedFlap,
  threadedStrip,
} from '../../cp-workspace/folded/foldedPrecrease.fixtures';
import type { OristudioCpFoldedPaperScene } from '../../engine/oristudioCpTypes';
import type { PaperItem, PaperLineItem, PaperScene, ScenePoint } from '../../lib/paper/paperScene';
import { face, line, sceneOf, SQUARE } from '../../lib/paper/paperScene.fixtures';
import { withWholeCreases } from '../../lib/paper/wholeCreases';
import { flatScenePicture } from '../capture/captureFolded';
import { storableScene } from '../capture/captureGeometry';
import type { DiagramLayerSpread, DiagramScenePicture } from '../document/diagramDocument';
import { storedSceneJson } from '../document/diagramFile';
import { scenePicture } from '../document/diagramSteps.fixtures';
import { NEWER_PAPER_FACES, readPaperFaces } from '../document/paperFacesFile';
import { olderCapture } from './olderCapture.fixtures';
import {
  paintedAlike,
  paintedScene,
  paperAlike,
  showsScene,
  storedScene,
  surelyDrawnNow,
} from './storedScene';

function capture(
  kernel: OristudioCpFoldedPaperScene,
  rotationDeg = 0,
  spread?: Exclude<DiagramLayerSpread, { kind: 'connected' }>
): DiagramScenePicture {
  const captured = flatScenePicture(kernel, rotationDeg, spread);
  if (captured.kind !== 'picture' || captured.picture.kind !== 'scene') throw new Error('a scene');
  return captured.picture;
}

/** A folded picture as it is painted, and its stored scene painted with nothing mended. */
const painted = (picture: DiagramScenePicture) => paintedScene(picture, { pattern: false });
const asStored = (picture: DiagramScenePicture) => withWholeCreases(storedScene(picture)!);

const edges = (scene: PaperScene | null): PaperLineItem[] =>
  scene!.items.filter(
    (item): item is PaperLineItem => item.kind === 'line' && item.role === 'edge'
  );

describe('a flat fold an earlier build captured', () => {
  it.each([
    ['unspread', undefined],
    ['spread by depth', { kind: 'depth', amount: 0.1, toward: 'up-left' }],
    ['spread by an affine map', { kind: 'affine', amount: 0.1, keep: 'top', skew: 1, axisDeg: 81 }],
  ] as const)('is painted as a capture made now is: %s', (_label, spread) => {
    for (const kernel of [precreasedBook(), precreasedFlap()]) {
      for (const rotationDeg of [0, 30]) {
        const now = capture(kernel, rotationDeg, spread);
        const older = olderCapture(now);
        expect(storedScene(older)).not.toEqual(storedScene(now));
        expect(painted(older)).toEqual(asStored(now));
        expect(painted(now)).toEqual(asStored(now));
      }
    }
  });

  it('is painted as stored where nothing says which of its faces are one layer', () => {
    const older = olderCapture(capture(precreasedBook()));
    const { paperFaces: _faces, ...faceless } = older;
    expect(painted(faceless)).toBe(asStored(faceless));
    const newer = { ...older, paperFaces: '{"points":[],"rings":[],"levels":[],"later":1}' };
    expect(painted(newer)).toBe(asStored(newer));
  });

  it('keeps its lines’ own ends in a Default spread, whose capture joins only what it cuts', () => {
    const older = olderCapture(capture(precreasedBook()));
    const read = readPaperFaces(older.paperFaces);
    if (!read || read === NEWER_PAPER_FACES) throw new Error('faces');
    const { points, rings } = read.faces;
    // What a Default spread's faces are told by: where each is drawn, whole.
    const drawn = rings.map((ring) => ring.map((index) => points[index]!.slice(2)));
    const spread = { ...older, paperFaces: JSON.stringify({ ...read.faces, drawn }) };
    expect(edges(painted(spread)).every(({ joined }) => joined === undefined)).toBe(true);
    expect(painted(spread)!.items.map(({ kind }) => kind)).toEqual(
      painted(older)!.items.map(({ kind }) => kind)
    );
  });

  it('is read once, and leaves its stored scene as it was', () => {
    const older = olderCapture(capture(precreasedBook()));
    const stored = JSON.stringify(storedScene(older));
    expect(painted(older)).toBe(painted(older));
    expect(JSON.stringify(storedScene(older))).toBe(stored);
  });

  it('is not taken for a simulated capture, whose lines are drawn by their own rule', () => {
    const older = olderCapture(capture(precreasedBook()));
    const simulated = paintedScene(older, { pattern: false, simulated: true });
    expect(simulated).not.toBe(painted(older));
    expect(edges(simulated).every(({ joined }) => joined === undefined)).toBe(true);
  });
});

describe('two pictures of the same paper', () => {
  const flap: ScenePoint[] = [
    [0, 0],
    [100, 0],
    [100, 50],
    [0, 50],
  ];
  const sides = flap.map((from, k) => line('edge', from, flap[(k + 1) % 4]!, { face: 1 }));
  const crease = line('aux', [50, 0], [50, 50], { face: 1 });
  const below = face([SQUARE], { outline: 'edge' });
  const over = face([flap], { face: 1, side: 'back' });
  const picture = (key: string, items: PaperItem[]): DiagramScenePicture => ({
    ...scenePicture(key),
    sceneJson: storedSceneJson(storableScene(sceneOf(items)))!,
  });
  const now = picture('scene-now', [below, over, crease, ...sides]);

  it('have its faces in the same places and order, whatever lines are drawn on them', () => {
    const older = picture('scene-older', [below, { ...over, outline: 'edge' }, crease]);
    expect(paintedAlike(older, now)).toBe(false);
    expect(paperAlike(older, now)).toBe(true);
    expect(paperAlike(picture('scene-bare', [below, over]), now)).toBe(true);
  });

  it('have no face more, elsewhere, turned over or under another', () => {
    const moved = flap.map(([x, y]): ScenePoint => [x, y + 25]);
    for (const [key, items] of Object.entries({
      more: [below, over, { ...over, face: 2 }],
      elsewhere: [below, { ...over, rings: [moved] }],
      'turned over': [below, { ...over, side: 'front' as const }],
      under: [over, below],
    }))
      expect(paperAlike(picture(key, items), now), key).toBe(false);
    // One that does not read is alike only to itself.
    const unread = { ...now, sceneJson: '{', key: 'scene-unread' };
    expect(paperAlike(unread, now)).toBe(false);
    expect(paperAlike(unread, { ...unread })).toBe(true);
  });
});

describe('two pictures painted alike', () => {
  it('are one fold captured by an earlier build and by this one', () => {
    const now = capture(precreasedBook(), 30);
    const older = olderCapture(now);
    expect(older.key).not.toBe(now.key);
    expect(paintedAlike(older, now)).toBe(true);
    expect(paintedAlike(now, older)).toBe(true);
  });

  it('are one fold where only this build’s says how long a crease partly out of sight is', () => {
    // On a sheet 1000 across, a crease 6 long whose second half is on paper a flap covers.
    const flap: ScenePoint[] = [
      [13, 0],
      [200, 0],
      [200, 25],
      [13, 25],
    ];
    const { items, ...scene } = storableScene(
      sceneOf(
        [
          line('aux', [10, 10], [13, 10], { onBoundary: [true, false] }),
          line('aux', [13, 10], [16, 10], { onBoundary: [false, true], hidden: true }),
          face([flap]),
        ],
        1000
      )
    );
    const [crease, paper] = items as [PaperLineItem, PaperItem];
    expect(crease.whole).toEqual({ a: [10, 10], b: [16, 10], onBoundary: [true, true] });
    const { whole: _whole, ...unsaid } = crease;
    const picture = (key: string, line: PaperLineItem): DiagramScenePicture => ({
      ...scenePicture(key),
      sceneJson: storedSceneJson({ ...scene, items: [line, paper] })!,
    });
    const [older, now] = [picture('scene-older', unsaid), picture('scene-now', crease)];
    expect(painted(older)).not.toEqual(painted(now));
    expect(paintedAlike(older, now)).toBe(true);
    // A line that is somewhere else is another picture's.
    const moved = picture('scene-moved', { ...unsaid, a: [9, 10] });
    expect(paintedAlike(moved, now)).toBe(false);
  });

  it('are not two that show anything else', () => {
    const now = capture(precreasedBook(), 30);
    for (const other of [
      capture(precreasedBook(), 45),
      capture(plainBook(), 30),
      capture(precreasedFlap(), 30),
    ])
      expect(paintedAlike(olderCapture(now), other)).toBe(false);
    // One that does not read is alike only to itself.
    const unread = { ...now, sceneJson: '{', key: 'scene-unread' };
    expect(paintedAlike(unread, now)).toBe(false);
    expect(paintedAlike(unread, { ...unread })).toBe(true);
  });

  it('are not where a woven order parts a layer: the older build’s outline keeps its notches there', () => {
    const now = capture(threadedStrip());
    const { items, ...scene } = JSON.parse(now.sceneJson) as PaperScene;
    // The stretches that wait for the whole layer now: the older build drew each edge in one piece, with its face.
    const waiting = items.slice(-2) as PaperLineItem[];
    const inOnePiece = items.slice(0, -2).map((item) => {
      if (item.kind !== 'line' || item.role !== 'edge') return item;
      const before = waiting.find(({ b }) => `${b}` === `${item.a}`);
      const after = waiting.find(({ a }) => `${a}` === `${item.b}`);
      return { ...item, a: before?.a ?? item.a, b: after?.b ?? item.b };
    });
    const older = olderCapture({
      ...now,
      sceneJson: JSON.stringify({ ...scene, items: inOnePiece }),
    });
    expect(older.paperFaces).toBeDefined();
    expect(edges(painted(older))).toHaveLength(edges(storedScene(now)).length - 2);
    expect(paintedAlike(older, now)).toBe(false);
  });
});

const stored = (scene: PaperScene): DiagramScenePicture => ({
  ...scenePicture(),
  sceneJson: storedSceneJson(storableScene(scene))!,
});

describe('a picture that shows a scene already', () => {
  const crease = line('mountain', [0, 50], [100, 50]);
  const paper = (shade: number, ...lines: PaperLineItem[]) =>
    storableScene(sceneOf([face([SQUARE], { shade }), ...lines]));

  it('shows it item for item, but for the last digits of a shade', () => {
    const picture = stored(paper(0.7673468931177456, crease));
    expect(showsScene(picture, paper(0.7673468931177461, crease))).toBe(true);
    for (const other of [
      paper(0.7674, crease),
      paper(0.7673468931177456),
      paper(0.7673468931177456, line('mountain', [0, 50], [99, 50])),
    ])
      expect(showsScene(picture, other)).toBe(false);
  });
});

describe('a simulated picture surely drawn now', () => {
  /** Half of a crease across the sheet, the rest of it under paper. */
  const half = (role: 'mountain' | 'aux', joined?: [boolean, boolean]): PaperLineItem =>
    line(role, [0, 50], [50, 50], {
      whole: { a: [0, 50], b: [100, 50], onBoundary: [false, false] },
      ...(joined ? { joined } : {}),
    });

  it.each<[string, boolean, PaperLineItem]>([
    ['a line ends where paper covers it', true, half('mountain')],
    ['one does, its other end meeting a line', true, half('mountain', [true, false])],
    ['its line is said to go on there', false, half('mountain', [false, true])],
    ['no line is cut short', false, line('mountain', [0, 50], [100, 50])],
    ['only an aux line is, which states its crease however it was drawn', false, half('aux')],
  ])('where %s: %s', (_label, drawnNow, crease) => {
    expect(surelyDrawnNow(stored(sceneOf([face([SQUARE]), crease])))).toBe(drawnNow);
  });

  it('is what the simulator draws, except in painter’s order', () => {
    // A square half folded over its diagonal, the raised corner in front of the rim behind it.
    const positions = Float32Array.of(0, 0, 0, 1, 0, 0, 1, 0, -1, 0.9, 0.4, -0.1);
    const center = centroid(positions);
    const drawn = (options: Partial<MeshToPaperSceneOptions>) =>
      stored(
        meshToPaperScene(
          positions,
          meshTopologyFor(prepareFoldModel(makeBookFoldFixture())),
          cameraUniforms(
            { yaw: 0, pitch: -0.7, zoom: 1.4 },
            center,
            boundingRadius(positions, center),
            512,
            512
          ),
          { sheet: 1, ...options }
        )
      );
    expect(surelyDrawnNow(drawn({}))).toBe(true);
    const inPainterOrder = drawn({ order: [0, 1] });
    expect(edges(storedScene(inPainterOrder)).some(({ whole }) => whole)).toBe(true);
    expect(surelyDrawnNow(inPainterOrder)).toBe(false);
  });
});
