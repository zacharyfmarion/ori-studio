import { describe, expect, it } from 'vitest';
import { foldedDisplayLayers } from '../../cp-workspace/folded/foldedDisplayLayers';
import {
  plainBook,
  precreasedBook,
  precreasedFlap,
} from '../../cp-workspace/folded/foldedPrecrease.fixtures';
import type { OristudioCpFoldedPaperScene } from '../../engine/oristudioCpTypes';
import { flatScenePicture } from '../capture/captureFolded';
import { NEWER_PAPER_FACES, readPaperFaces } from '../document/paperFacesFile';
import { joinedLayers, paperLayers } from './paperLayers';

describe('faces joined into layers', () => {
  it('joins two faces across the side they share when they lie the same way up, and parts them when one is turned over', () => {
    // Three squares in a row: 0 1 2 3 along the bottom, 4 5 6 7 along the top.
    const row = [
      [0, 1, 5, 4],
      [1, 2, 6, 5],
      [2, 3, 7, 6],
    ];
    expect(joinedLayers(row, [1, 1, 1])).toEqual([0, 0, 0]);
    expect(joinedLayers(row, [1, 1, -1])).toEqual([0, 0, 2]);
    expect(joinedLayers(row, [1, -1, 1])).toEqual([0, 1, 2]);
  });

  it('names a layer by its least face, however its faces are numbered', () => {
    // The middle square last: the ends meet only through it.
    const row = [
      [0, 1, 5, 4],
      [2, 3, 7, 6],
      [1, 2, 6, 5],
    ];
    expect(joinedLayers(row, [1, 1, 1])).toEqual([0, 0, 0]);
  });

  it('keeps a face with no corners a layer of its own', () => {
    expect(joinedLayers([[], [0, 1, 2], [1, 0, 3]], [0, 1, 1])).toEqual([0, 1, 1]);
  });
});

describe('the layers of a stored fold', () => {
  /** Per face, the least face of its layer: as its capture drew it, and as its picture's stored faces say. */
  const layersOf = (kernel: OristudioCpFoldedPaperScene, rotationDeg: number) => {
    const captured = flatScenePicture(kernel, rotationDeg);
    if (captured.kind !== 'picture' || captured.picture.kind !== 'scene') throw new Error('scene');
    const read = readPaperFaces(captured.picture.paperFaces);
    if (!read || read === NEWER_PAPER_FACES) throw new Error('faces');
    const { layers, layerOf } = foldedDisplayLayers(kernel);
    return {
      drawn: kernel.faces.map((_, face) => Math.min(...layers[layerOf[face]!]!)),
      read: paperLayers(read.faces),
    };
  };

  it.each([
    ['a fold with no precrease', plainBook(), [0, 1]],
    ['a precrease through both leaves', precreasedBook(), [0, 1, 0, 1]],
    ['a precrease in the sheet beneath a flap', precreasedFlap(), [0, 0, 2]],
  ])('are the ones its capture drew: %s', (_label, kernel, expected) => {
    for (const rotationDeg of [0, 30, 180]) {
      const { drawn, read } = layersOf(kernel, rotationDeg);
      expect(drawn).toEqual(expected);
      expect(read).toEqual(expected);
    }
  });
});
