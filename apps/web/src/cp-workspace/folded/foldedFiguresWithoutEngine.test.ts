import { afterEach, describe, expect, it } from 'vitest';
import type {
  OristudioCpFoldedFigureEntry,
  OristudioCpFoldedFigureSnapshot,
  OristudioCpFoldedPaperScene,
} from '../../engine/oristudioCpTypes';
import { IDENTITY_FOLDED_PLACEMENT } from '../../engine/oristudioCpTypes';
import { DEFAULT_FOLDED_MODEL } from '../../lib/orieditaNativeMetadata';
import {
  holdFoldedFigureAtRest,
  holdFoldedPlaceholderAtRest,
  resetFoldedFiguresAtRestForTests,
} from './foldedFiguresAtRest';
import { foldedFiguresWithoutEngine } from './foldedFiguresWithoutEngine';
import { resetFoldedFlatScenes, setFoldedFlatScene } from './foldedFlatScenes';
import { DEFAULT_CONNECTED_SPREAD } from './layerSpreadSettings';

const SNAPSHOT: OristudioCpFoldedFigureSnapshot = {
  model: DEFAULT_FOLDED_MODEL,
  estimation_step: 'Step5',
  display_style: 'Paper5',
  discovered_fold_cases: 1,
  current_fold_case: 1,
  find_another_overlap_valid: false,
  text_result: '',
  wireframe: null,
  outcome: 'Solved',
};

const SCENE: OristudioCpFoldedPaperScene = {
  schema_version: 3,
  flipped: false,
  sheet: 1,
  faces: [],
  subfaces: [],
  aux_lines: [],
  sheet_points: [],
};

function figure(over: Partial<OristudioCpFoldedFigureEntry> = {}): OristudioCpFoldedFigureEntry {
  return {
    id: 'figure',
    title: 'Figure',
    handle: 0,
    sourceKind: 'generated-from-current-cp',
    sourceCpRevision: 1,
    startingFaceId: 1,
    displayStyle: 'Paper5',
    status: 'ready',
    snapshot: SNAPSHOT,
    renderSnapshot: null,
    placement: IDENTITY_FOLDED_PLACEMENT,
    error: null,
    ...over,
  };
}

afterEach(() => {
  resetFoldedFiguresAtRestForTests();
  resetFoldedFlatScenes();
});

describe('foldedFiguresWithoutEngine', () => {
  it('leaves a figure as it was, with no fold', () => {
    const live = figure();
    expect(foldedFiguresWithoutEngine()([live])).toEqual([{ ...live, handle: null }]);
  });

  it('keeps one object for a figure two lists hold', () => {
    const left = foldedFiguresWithoutEngine();
    const live = figure();
    expect(left([live])[0]).toBe(left([figure({ id: 'other' }), live])[1]);
  });

  it('keeps the very figure when it had no fold to lose', () => {
    const reopened = figure({ handle: null });
    expect(foldedFiguresWithoutEngine()([reopened])[0]).toBe(reopened);
  });

  it('gives a spread figure the scene it was drawn from', () => {
    const spread = figure({ spread: { kind: 'record', spread: DEFAULT_CONNECTED_SPREAD } });
    setFoldedFlatScene(0, SNAPSHOT, SCENE);
    expect(foldedFiguresWithoutEngine()([spread])[0]).toMatchObject({
      handle: null,
      spreadScene: SCENE,
    });
    expect(foldedFiguresWithoutEngine()([figure()])[0].spreadScene).toBeUndefined();
  });

  it('puts a figure back as it was before the press working on it', () => {
    const before = figure();
    const over = holdFoldedFigureAtRest(before);
    const [left] = foldedFiguresWithoutEngine()([{ ...before, status: 'loading' }]);
    expect(left).toEqual({ ...before, handle: null });
    over();
  });

  it('leaves the placeholder of a press to that press', () => {
    const placeholder = figure({ handle: null, status: 'loading', snapshot: null });
    holdFoldedPlaceholderAtRest(placeholder.id, null);
    expect(foldedFiguresWithoutEngine()([placeholder])[0]).toBe(placeholder);
  });
});
