import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  FOLD_EDIT_3D_REFUSAL_CODES,
  FOLD_SCENE_ERROR_CODES,
  FOLD_SPATIAL_REFUSAL_CODES,
  FOLD_SPATIAL_SHARED_CODES,
} from './foldEngineSpatialWire';
import {
  FOLD_BRIDGE_REFUSAL_CODES,
  FOLD_ENGINE_REFUSAL_CODES,
  FOLD_LINE_REFUSAL_CODES,
  FOLD_REFUSAL_CODES,
  flatSceneOf,
  isPlacedFoldScene,
  isPlacedFoldState,
  type FoldStateScene,
} from './foldEngineWire';

/** Vitest runs in the web workspace, two levels under the repository. */
const crate = (path: string) => readFileSync(resolve(process.cwd(), '../../crates', path), 'utf8');

/** The codes a Rust `code()` match spells, in its order, between two markers of its source. */
function codesBetween(source: string, from: string, to: string): string[] {
  const start = source.indexOf(from);
  const end = source.indexOf(to, start);
  // Guard against passing vacuously on a moved file or a renamed item.
  expect(start, from).toBeGreaterThanOrEqual(0);
  expect(end, to).toBeGreaterThan(start);
  return [...source.slice(start, end).matchAll(/=> "([a-z_]+)"/g)].map((match) => match[1] ?? '');
}

describe('the refusal codes', () => {
  it('list exactly the engine’s, in FoldRefusal::code’s order', () => {
    const codes = codesBetween(
      crate('oristudio-fold/src/refusal.rs'),
      'pub fn code(&self)',
      'pub fn faces(&self)'
    );
    expect(codes.length).toBeGreaterThan(30);
    expect(FOLD_ENGINE_REFUSAL_CODES).toEqual(codes);
  });

  it('list exactly an anchored line’s, in LineRefusal::code’s order', () => {
    const codes = codesBetween(
      crate('oristudio-fold/src/anchored.rs'),
      'impl LineRefusal',
      'pub enum AnchoredRefused'
    );
    expect(codes.length).toBeGreaterThan(5);
    expect(FOLD_LINE_REFUSAL_CODES).toEqual(codes);
  });

  it('list exactly the bridge’s, in BridgeRefusal::code’s order', () => {
    const codes = codesBetween(
      crate('oristudio-fold-wasm/src/wire.rs'),
      'impl BridgeRefusal',
      'pub struct SheetMade'
    );
    expect(codes.length).toBeGreaterThan(3);
    expect(FOLD_BRIDGE_REFUSAL_CODES).toEqual(codes);
  });

  it('list exactly a 3D state’s and a 3D fold’s, in SpatialRefusal::code’s order, the two it shares held once', () => {
    const source = crate('oristudio-fold/src/spatial/refusal.rs');
    const codes = codesBetween(source, 'pub fn code(&self)', 'pub fn faces(&self)');
    expect(codes.length).toBeGreaterThan(25);
    const shared: readonly string[] = FOLD_SPATIAL_SHARED_CODES;
    expect(FOLD_SPATIAL_REFUSAL_CODES).toEqual(codes.filter((code) => !shared.includes(code)));
    // Each shared code is held by the list whose meaning it has: the bridge's crease that no longer resolves,
    // and the flat engine's defect.
    expect(codes.filter((code) => shared.includes(code))).toEqual([...FOLD_SPATIAL_SHARED_CODES]);
    expect(FOLD_BRIDGE_REFUSAL_CODES).toContain('crease_not_found');
    expect(FOLD_ENGINE_REFUSAL_CODES).toContain('internal');
  });

  it('list exactly Edit’s 3D fold’s, in edit_code’s order, its near-coplanar alarm held with the 3D state’s', () => {
    const codes = codesBetween(
      crate('oristudio-fold/src/spatial/refusal.rs'),
      'fn edit_code',
      '#[cfg(test)]'
    );
    expect(codes).toContain('tolerance_window_closed');
    expect(FOLD_EDIT_3D_REFUSAL_CODES).toEqual(
      codes.filter((code) => code !== 'tolerance_window_closed')
    );
    expect(FOLD_SPATIAL_REFUSAL_CODES).toContain('tolerance_window_closed');
  });

  it('list exactly a 3D scene’s errors, in SceneError::code’s order, thrown rather than refused', () => {
    const codes = codesBetween(
      crate('oristudio-fold/src/spatial/scene.rs'),
      'pub fn code(&self)',
      'impl SpatialState'
    );
    expect(codes.length).toBeGreaterThan(3);
    expect(FOLD_SCENE_ERROR_CODES).toEqual(codes);
    const refusals: readonly string[] = FOLD_REFUSAL_CODES;
    expect(codes.filter((code) => refusals.includes(code))).toEqual([]);
  });

  it('never collide, so a code alone says which refusal it is', () => {
    expect(new Set(FOLD_REFUSAL_CODES).size).toBe(FOLD_REFUSAL_CODES.length);
  });
});

describe('a state’s scene', () => {
  const common = {
    schema_version: 3,
    flipped: false,
    sheet: 1,
    sheet_points: [],
    fold_schema: 1,
    view: { flipped: false, rotation: 0 },
    view_transform: [1, 0, 0, 0, 1, 0] as const,
    creases: [],
    lineage: [],
  };
  const flat: FoldStateScene = {
    ...common,
    faces: [],
    subfaces: [],
    aux_lines: [],
    face_transforms: [],
  };
  // Only its tag is read: the block's own fields are the CP 3D render types'.
  const placed = { ...common, spatial: {} } as unknown as FoldStateScene;

  it('is 3D exactly when it carries a spatial block, and a flat consumer reads none of a 3D one', () => {
    expect(isPlacedFoldScene(flat)).toBe(false);
    expect(isPlacedFoldScene(placed)).toBe(true);
    expect(flatSceneOf(flat)).toBe(flat);
    expect(flatSceneOf(placed)).toBeNull();
    expect(flatSceneOf(null)).toBeNull();
  });

  it('is said 3D by a summary that says so, and flat by one that says nothing', () => {
    expect(isPlacedFoldState({ spatial: true })).toBe(true);
    expect(isPlacedFoldState({})).toBe(false);
  });
});
