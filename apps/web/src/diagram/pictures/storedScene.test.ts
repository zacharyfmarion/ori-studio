/**
 * A flat fold's stored picture, as it is painted: one an earlier build
 * captured a face at a time is drawn as a capture made now draws it, with no
 * Refresh (`paintedScene`).
 */
import { describe, expect, it } from 'vitest';
import {
  plainBook,
  precreasedBook,
  precreasedFlap,
  threadedStrip,
} from '../../cp-workspace/folded/foldedPrecrease.fixtures';
import type { OristudioCpFoldedPaperScene } from '../../engine/oristudioCpTypes';
import type { PaperLineItem, PaperScene } from '../../lib/paper/paperScene';
import { flatScenePicture } from '../capture/captureFolded';
import type { DiagramLayerSpread, DiagramScenePicture } from '../document/diagramDocument';
import { NEWER_PAPER_FACES, readPaperFaces } from '../document/paperFacesFile';
import { olderCapture } from './olderCapture.fixtures';
import { paintedAlike, paintedScene, storedScene } from './storedScene';

function capture(
  kernel: OristudioCpFoldedPaperScene,
  rotationDeg = 0,
  spread?: Exclude<DiagramLayerSpread, { kind: 'connected' }>
): DiagramScenePicture {
  const captured = flatScenePicture(kernel, rotationDeg, spread);
  if (captured.kind !== 'picture' || captured.picture.kind !== 'scene') throw new Error('a scene');
  return captured.picture;
}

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
        expect(paintedScene(older, false)).toEqual(storedScene(now));
        expect(paintedScene(now, false)).toEqual(storedScene(now));
      }
    }
  });

  it('is painted as stored where nothing says which of its faces are one layer', () => {
    const older = olderCapture(capture(precreasedBook()));
    const { paperFaces: _faces, ...faceless } = older;
    expect(paintedScene(faceless, false)).toBe(storedScene(faceless));
    const newer = { ...older, paperFaces: '{"points":[],"rings":[],"levels":[],"later":1}' };
    expect(paintedScene(newer, false)).toBe(storedScene(newer));
  });

  it('keeps its lines’ own ends in a Default spread, whose capture joins only what it cuts', () => {
    const older = olderCapture(capture(precreasedBook()));
    const read = readPaperFaces(older.paperFaces);
    if (!read || read === NEWER_PAPER_FACES) throw new Error('faces');
    const { points, rings } = read.faces;
    // What a Default spread's faces are told by: where each is drawn, whole.
    const drawn = rings.map((ring) => ring.map((index) => points[index]!.slice(2)));
    const spread = { ...older, paperFaces: JSON.stringify({ ...read.faces, drawn }) };
    const painted = paintedScene(spread, false);
    expect(edges(painted).every(({ joined }) => joined === undefined)).toBe(true);
    expect(painted!.items.map(({ kind }) => kind)).toEqual(
      paintedScene(older, false)!.items.map(({ kind }) => kind)
    );
  });

  it('is read once, and leaves its stored scene as it was', () => {
    const older = olderCapture(capture(precreasedBook()));
    const stored = JSON.stringify(storedScene(older));
    expect(paintedScene(older, false)).toBe(paintedScene(older, false));
    expect(JSON.stringify(storedScene(older))).toBe(stored);
  });

  it('is not taken for a simulated capture, whose lines are drawn by their own rule', () => {
    const older = olderCapture(capture(precreasedBook()));
    const simulated = paintedScene(older, true);
    expect(simulated).not.toBe(paintedScene(older, false));
    expect(edges(simulated).every(({ joined }) => joined === undefined)).toBe(true);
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
    expect(edges(paintedScene(older, false))).toHaveLength(edges(storedScene(now)).length - 2);
    expect(paintedAlike(older, now)).toBe(false);
  });
});
