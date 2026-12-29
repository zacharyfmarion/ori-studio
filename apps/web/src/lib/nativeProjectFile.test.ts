import { describe, expect, it } from 'vitest';
import type { PaperLineRole, PaperScene } from '@treemaker/origami-simulator';
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpFoldedFigureEntry,
  OristudioCpFoldedPaperScene,
} from '../engine/oristudioCpTypes';
import type { LayerSpreadOptions } from '../cp-workspace/folded/foldedLayerSpread';
import {
  FOLDED_FIGURE_SPREADS_KEY,
  foldedFigureSpreadFigureKey,
  linkFoldedFigureSpreads,
} from '../cp-workspace/folded/foldedFigureSpreads';
import {
  DEFAULT_AFFINE_SPREAD,
  DEFAULT_CONNECTED_SPREAD,
  DEFAULT_DEPTH_SPREAD,
  writeLayerSpread,
} from '../cp-workspace/folded/layerSpreadSettings';
import {
  activeNativeDesign,
  createNativeBoxPleatProjectFile,
  createNativeCreasePatternProjectFile,
  createNativeProjectFile,
  createNativeTreeProjectFile,
  isNativeProjectFilename,
  NATIVE_PROJECT_READER_VERSION,
  NATIVE_PROJECT_SCHEMA_VERSION,
  parseNativeProjectFile,
  serializeNativeProjectFile,
} from './nativeProjectFile';
import { ProjectFileFormatError } from './projectFileError';
import {
  DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
  emptyOristudioCpSelection,
} from './creasePatternViewport';
import { importedCpLineage } from './oristudioCpLineage';
import { DEFAULT_PAPER_STYLE } from './paper/paperStyle';
import {
  FOLDED_FIGURE_LAYER_ORDERS_KEY,
  detachedFoldedFigureLayerOrders,
  foldedFigureLayerOrderKey,
  foldedFigureRefoldKey,
  linkFoldedFigureLayerOrders,
} from '../cp-workspace/folded/foldedFigureLayerOrders';
import { HELD_FACES_KEY, linkHeldSpots } from '../cp-workspace/held/heldFacesFile';
import type { HeldSpotEntry } from '../cp-workspace/held/heldSpots';
import { foldedFigureLayerOrder } from './layerOrder/foldedFigureLayerOrder';
import { LAYER_ORDER_RECORD_MAX_BYTES, type LayerOrderRecord } from './layerOrder/layerOrderRecord';
import { layerOrderRecordOfSize } from './layerOrder/layerOrderRecord.fixtures';

const now = new Date('2026-05-26T12:00:00.000Z');

function cpDocument(): OristudioCpDocumentSnapshot {
  return {
    title: 'Square CP',
    crease_pattern: {
      line_segments: [
        {
          a: { x: 0, y: 0 },
          b: { x: 1, y: 0 },
          active: 'Inactive0',
          color: 'Black0',
          selected: 0,
          customized: 0,
          customized_color: { red: 0, green: 0, blue: 0 },
        },
      ],
      circles: [],
      points: [],
      aux_line_segments: [],
      texts: [],
      grid: {
        interval_grid_size: 4,
        grid_size: 8,
        grid_xa: 1,
        grid_xb: 0,
        grid_xc: 1,
        grid_ya: 1,
        grid_yb: 0,
        grid_yc: 1,
        grid_angle: 90,
        base_state: 'WithinPaper',
        vertical_scale_position: 0,
        horizontal_scale_position: 0,
        draw_diagonal_gridlines: false,
      },
    },
    operation_frame: {
      active: false,
      points: [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 1 },
        { x: 0, y: 1 },
      ],
    },
    metadata: {},
  };
}

function foldedFigure(): OristudioCpFoldedFigureEntry {
  return {
    id: 'generated-1',
    title: 'Folded model 1',
    handle: 12,
    sourceKind: 'generated-from-current-cp',
    sourceCpRevision: 2,
    startingFaceId: 3,
    displayStyle: 'Transparent3',
    status: 'ready',
    placement: { offset: { x: 12, y: -8 }, scale: 1.5, rotation: 0.25 },
    sourceBounds: { minX: 0, minY: 0, maxX: 1, maxY: 1 },
    sourceFingerprint: 'fingerprint-1',
    sourceLineIds: [1, 2, 3],
    sourceScopedLineIds: [1, 2, 3, 4],
    snapshot: {
      model: {
        front_color: { red: 255, green: 255, blue: 50 },
        back_color: { red: 233, green: 233, blue: 233 },
        line_color: { red: 0, green: 0, blue: 0 },
        scale: 1,
        rotation: 0,
        anti_alias: true,
        display_shadows: true,
        state: 'Back1',
        folded_cases: 1,
        transparent_transparency: 64,
        transparency_color: true,
      },
      estimation_step: 'Step5',
      display_style: 'Paper5',
      discovered_fold_cases: 2,
      find_another_overlap_valid: false,
      text_result: 'Number of found solutions = 2',
      wireframe: null,
    },
    renderSnapshot: {
      schema_version: 1,
      fixture: null,
      pass: 'transparent-color-back-full',
      primitives: [],
    },
    error: null,
  };
}

/**
 * A 3D figure's stored picture: one lit face with a hole, one crease on it.
 *
 * Small and hand-written, because the reader is what is under test — every
 * field of every item is validated, unlike the kernel stream beside it.
 */
function folded3dScene(): PaperScene {
  return {
    bounds: { minX: -4, minY: -4, maxX: 12, maxY: 9 },
    sheet: 16,
    items: [
      {
        kind: 'face',
        face: 2,
        side: 'back',
        rings: [
          [
            [0, 0],
            [10, 0],
            [10, 8],
          ],
          [
            [2, 2],
            [6, 2],
            [6, 5],
          ],
        ],
        shade: 0.82,
        hidden: false,
      },
      {
        kind: 'line',
        role: 'mountain',
        a: [0, 0],
        b: [10, 8],
        onBoundary: [true, false],
        whole: { a: [-1, -1], b: [11, 9], onBoundary: [true, true] },
        face: 2,
        hidden: true,
      },
    ],
  };
}

/**
 * A **3D** folded figure, which is a different shape: `snapshot` is null,
 * `folded3d` is the witness, it carries the viewpoint its stored picture was
 * built at, and its picture is a `PaperScene` rather than the kernel's stream.
 *
 * The `folded3d` payload is deliberately partial and cast — this file tests the
 * reader, and what the reader promises about that field is that it survives, not
 * that it is validated field by field.
 */
function folded3dFigure(): OristudioCpFoldedFigureEntry {
  const flat = foldedFigure();
  return {
    ...flat,
    id: 'generated-3d-1',
    sourceKind: 'generated-3d',
    snapshot: null,
    renderSnapshot: null,
    scene: folded3dScene(),
    folded3d: {
      schema_version: 1,
      discovered_fold_cases: 8,
      current_fold_case: 3,
      find_another_overlap_valid: true,
      has_next_solution: true,
      verdict: { verdict: 'local_crossing', vertices: 2 },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any,
    camera: { yaw: 0.5, pitch: -0.35, zoom: 1.25 },
  };
}

/** Loosely-typed file object, for fixtures that reshape raw JSON. */
type LegacyShaped = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/**
 * Rewrite a v8 file object into the v1–v7 shape, so a fixture that lowers
 * `schemaVersion` actually looks like a file that version wrote.
 *
 * Setting the version alone is not enough: v8 splits the old flat `documents`
 * array into `designs` + `creasePattern`, so a "v6" file still carrying the new
 * shape exercises the wrong reader.
 */
function asLegacyFile(v8: LegacyShaped, schemaVersion: number): LegacyShaped {
  const documents: Record<string, unknown>[] = [];
  for (const design of v8.workspace.designs ?? []) {
    if (design.payload.kind === 'box-pleat') {
      documents.push({
        id: design.id,
        kind: 'box-pleat',
        title: design.title,
        source: null,
        project: { engine: 'oristudio-bp', format: 'bps', text: design.payload.text },
        symmetry: design.viewState.symmetry,
        extensions: design.extensions ?? {},
      });
    } else {
      documents.push({
        id: design.id,
        kind: 'treemaker-tree',
        title: design.title,
        source: null,
        tree: { format: 'tmd5', text: design.payload.text },
        extensions: design.extensions ?? {},
      });
    }
  }
  if (v8.workspace.creasePattern) documents.push(v8.workspace.creasePattern);
  const activeMode =
    documents[0]?.kind === 'box-pleat'
      ? 'box-pleat'
      : documents[0]?.kind === 'treemaker-tree'
        ? 'tree'
        : 'crease-pattern';
  return {
    ...v8,
    schemaVersion,
    minimumReaderSchemaVersion: 1,
    workspace: {
      id: v8.workspace.id,
      title: v8.workspace.title,
      activeDocumentId: documents[0]?.id ?? 'crease-pattern',
      activeMode,
      documents,
      viewState: v8.workspace.viewState ?? {},
    },
  };
}

describe('native project file', () => {
  it('serializes and parses tree documents as an Ori Studio project', () => {
    const file = createNativeTreeProjectFile({
      title: 'Tree design',
      filename: 'tree.tmd5',
      path: '/tmp/tree.tmd5',
      tmd5Text: 'tm text',
      appVersion: '0.1.1',
      now,
    });

    const parsed = parseNativeProjectFile(serializeNativeProjectFile(file));
    const document = activeNativeDesign(parsed);

    expect(isNativeProjectFilename('design.osf')).toBe(true);
    expect(parsed.format).toBe('oristudio.project');
    expect(document).toMatchObject({
      title: 'Tree design',
      payload: { kind: 'treemaker', format: 'tmd5', text: 'tm text' },
    });
  });

  it('drops crease-pattern geometry whose coordinates were written as null', () => {
    // A four-point Copy with a coincident source pair once appended creases
    // with NaN endpoints; JSON.stringify writes those as null, and the kernel
    // rejects null for f64 — so the whole file refused to open. Those entries
    // carry no position and were never drawn, so the reader drops them and
    // hands the kernel the rest as it was.
    const documentSnapshot = cpDocument();
    const [crease] = documentSnapshot.crease_pattern.line_segments;
    const damagedPoint = { x: Number.NaN, y: Number.NaN };
    documentSnapshot.crease_pattern.line_segments = [
      crease,
      { ...crease, a: damagedPoint, b: damagedPoint, color: 'Red1' },
      { ...crease, a: { x: 0, y: 1 }, b: { x: Number.POSITIVE_INFINITY, y: 1 } },
      { ...crease, a: { x: 0, y: 2 }, b: { x: 1, y: 2 }, color: 'Blue2' },
    ];
    documentSnapshot.crease_pattern.aux_line_segments = [
      { ...crease, a: damagedPoint, b: { x: 1, y: 3 } },
    ];
    documentSnapshot.crease_pattern.points = [{ x: 0.5, y: 0.5 }, damagedPoint];
    documentSnapshot.crease_pattern.circles = [
      {
        x: 0.5,
        y: 0.5,
        r: 0.25,
        color: 'Cyan3',
        customized: 0,
        customized_color: crease.customized_color,
      },
      {
        x: Number.NaN,
        y: 0.5,
        r: 0.25,
        color: 'Cyan3',
        customized: 0,
        customized_color: crease.customized_color,
      },
    ];
    const file = createNativeCreasePatternProjectFile({
      title: 'Square CP',
      filename: 'square.cp',
      path: null,
      document: documentSnapshot,
      source: null,
      foldProjection: null,
      sourceFold: null,
      foldArtifacts: null,
      creaseColorMode: 'mvf',
      selection: emptyOristudioCpSelection(),
      viewport: DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
      foldedFigures: [],
      activeFoldedFigureId: null,
      lineage: importedCpLineage(),
      appVersion: '0.5.0',
      now,
    });
    const text = serializeNativeProjectFile(file);
    expect(text).toContain('"x": null');

    const parsed = parseNativeProjectFile(text);
    const model = parsed.workspace.creasePattern?.creasePattern.document.crease_pattern;
    if (!model) throw new Error('expected CP document');
    expect(model.line_segments.map((segment) => segment.color)).toEqual(['Black0', 'Blue2']);
    expect(model.line_segments[1]).toMatchObject({ a: { x: 0, y: 2 }, b: { x: 1, y: 2 } });
    expect(model.aux_line_segments).toEqual([]);
    expect(model.points).toEqual([{ x: 0.5, y: 0.5 }]);
    expect(model.circles).toHaveLength(1);
    expect(model.grid).toEqual(cpDocument().crease_pattern.grid);
  });

  it('preserves editable CP snapshots, fold projection, and view state', () => {
    const selection = { ...emptyOristudioCpSelection(), lines: [1] };
    const documentSnapshot = cpDocument();
    const persistedFoldedFigure = foldedFigure();
    documentSnapshot.crease_pattern.line_segments[0].color = 'Purple8';
    const file = createNativeCreasePatternProjectFile({
      title: 'Square CP',
      filename: 'square.cp',
      path: '/tmp/square.cp',
      document: documentSnapshot,
      source: { format: 'cp', filename: 'square.cp', path: '/tmp/square.cp' },
      foldProjection: {
        file_spec: 1.2,
        frame_classes: ['creasePattern'],
        vertices_coords: [
          [0, 0],
          [1, 0],
        ],
        edges_vertices: [[0, 1]],
        edges_assignment: ['B'],
        edges_foldAngle: [null],
        faces_vertices: [],
      },
      sourceFold: {
        file_spec: 1.2,
        file_title: 'imported multi-frame',
        frame_classes: ['creasePattern'],
        vertices_coords: [
          [0, 0],
          [1, 0],
        ],
        edges_vertices: [[0, 1]],
        edges_assignment: ['B'],
        faces_vertices: [],
        file_frames: [
          {
            frame_title: 'embedded folded',
            frame_classes: ['foldedForm'],
            frame_parent: 0,
            frame_inherit: true,
            vertices_coords: [
              [0, 0],
              [0.5, 0],
              [0, 0.5],
            ],
            edges_vertices: [
              [0, 1],
              [1, 2],
              [2, 0],
            ],
            faces_vertices: [[0, 1, 2]],
          },
        ],
      },
      foldArtifacts: null,
      creaseColorMode: 'agrh',
      selection,
      viewport: DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
      foldedFigures: [persistedFoldedFigure],
      activeFoldedFigureId: persistedFoldedFigure.id,
      lineage: importedCpLineage(),
      appVersion: '0.1.1',
      now,
    });

    const parsed = parseNativeProjectFile(serializeNativeProjectFile(file));

    // A crease pattern is not a design: v8 stores it in its own field, and the
    // file holds no design tabs at all.
    expect(activeNativeDesign(parsed)).toBeNull();
    expect(parsed.workspace.designs).toEqual([]);
    const document = parsed.workspace.creasePattern;
    if (!document) throw new Error('expected CP document');
    expect(document.creasePattern.document.crease_pattern.line_segments).toHaveLength(1);
    expect(document.creasePattern.document.crease_pattern.line_segments[0].color).toBe('Purple8');
    expect(document.creasePattern.foldProjection?.edges_vertices).toEqual([[0, 1]]);
    expect(document.creasePattern.sourceFold?.file_title).toBe('imported multi-frame');
    expect(document.creasePattern.sourceFold?.file_frames?.[0]?.frame_classes).toEqual([
      'foldedForm',
    ]);
    expect(document.viewState).toMatchObject({
      creaseColorMode: 'agrh',
      selection: { lines: [1] },
      foldedFigures: [
        expect.objectContaining({
          id: 'generated-1',
          handle: null,
          displayStyle: 'Transparent3',
          placement: { offset: { x: 12, y: -8 }, scale: 1.5, rotation: 0.25 },
          renderSnapshot: expect.objectContaining({ pass: 'transparent-color-back-full' }),
        }),
      ],
      activeFoldedFigureId: 'generated-1',
    });
  });

  it('reads a pre-placement folded figure by lifting displayOffset into an identity placement', () => {
    // Files written before folded figures gained a full placement carry only a
    // `displayOffset` point, which is exactly an unscaled, unrotated placement.
    const file = createNativeCreasePatternProjectFile({
      title: 'Legacy CP',
      filename: 'legacy.osf',
      path: null,
      document: cpDocument(),
      source: null,
      foldProjection: null,
      foldArtifacts: null,
      creaseColorMode: 'mvf',
      selection: emptyOristudioCpSelection(),
      viewport: DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
      foldedFigures: [foldedFigure()],
      activeFoldedFigureId: 'generated-1',
      lineage: importedCpLineage(),
      appVersion: '0.1.1',
      now,
    });
    const serialized = JSON.parse(serializeNativeProjectFile(file));
    const entry = serialized.workspace.creasePattern.viewState.foldedFigures[0];
    delete entry.placement;
    entry.displayOffset = { x: 12, y: -8 };

    const parsed = parseNativeProjectFile(JSON.stringify(serialized));
    const document = parsed.workspace.creasePattern;
    if (!document) throw new Error('expected CP document');
    expect(document.viewState.foldedFigures[0].placement).toEqual({
      offset: { x: 12, y: -8 },
      scale: 1,
      rotation: 0,
    });
  });

  it('round-trips a folded figure’s source region, so it can still be refolded', () => {
    const file = createNativeCreasePatternProjectFile({
      title: 'Provenance CP',
      filename: 'provenance.osf',
      path: null,
      document: cpDocument(),
      source: null,
      foldProjection: null,
      foldArtifacts: null,
      creaseColorMode: 'mvf',
      selection: emptyOristudioCpSelection(),
      viewport: DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
      foldedFigures: [foldedFigure()],
      activeFoldedFigureId: 'generated-1',
      lineage: importedCpLineage(),
      appVersion: '0.1.1',
      now,
    });

    const parsed = parseNativeProjectFile(serializeNativeProjectFile(file));
    const document = parsed.workspace.creasePattern;
    if (!document) throw new Error('expected CP document');
    expect(document.viewState.foldedFigures[0]).toMatchObject({
      sourceBounds: { minX: 0, minY: 0, maxX: 1, maxY: 1 },
      sourceFingerprint: 'fingerprint-1',
      sourceLineIds: [1, 2, 3],
      // The two lists are separately recorded because neither derives from the
      // other: the kernel indexes into the filtered one, and only the
      // unfiltered one matches a region for "simulate instead".
      sourceScopedLineIds: [1, 2, 3, 4],
    });
  });

  // Files written before provenance was tracked simply offer no refold; they
  // must not fail to load, and must not claim a region they do not have.
  it('loads a folded figure with no recorded source region', () => {
    const file = createNativeCreasePatternProjectFile({
      title: 'Legacy CP',
      filename: 'legacy.osf',
      path: null,
      document: cpDocument(),
      source: null,
      foldProjection: null,
      foldArtifacts: null,
      creaseColorMode: 'mvf',
      selection: emptyOristudioCpSelection(),
      viewport: DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
      foldedFigures: [foldedFigure()],
      activeFoldedFigureId: 'generated-1',
      lineage: importedCpLineage(),
      appVersion: '0.1.1',
      now,
    });
    const serialized = JSON.parse(serializeNativeProjectFile(file));
    const entry = serialized.workspace.creasePattern.viewState.foldedFigures[0];
    delete entry.sourceBounds;
    delete entry.sourceFingerprint;
    delete entry.sourceLineIds;
    delete entry.sourceScopedLineIds;

    const parsed = parseNativeProjectFile(JSON.stringify(serialized));
    const document = parsed.workspace.creasePattern;
    if (!document) throw new Error('expected CP document');
    expect(document.viewState.foldedFigures[0]).toMatchObject({
      sourceBounds: null,
      sourceFingerprint: null,
      sourceLineIds: [],
      sourceScopedLineIds: [],
    });
  });

  // A file written before the scoped list existed still has one honest answer
  // for which creases the fold covered, and reading it as empty would silently
  // disable "simulate instead" on every reopened 3D figure.
  it('falls back to the folded ids when a file records no scoped ids', () => {
    const file = createNativeCreasePatternProjectFile({
      title: 'Pre-scoping CP',
      filename: 'pre-scoping.osf',
      path: null,
      document: cpDocument(),
      source: null,
      foldProjection: null,
      foldArtifacts: null,
      creaseColorMode: 'mvf',
      selection: emptyOristudioCpSelection(),
      viewport: DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
      foldedFigures: [foldedFigure()],
      activeFoldedFigureId: 'generated-1',
      lineage: importedCpLineage(),
      appVersion: '0.1.1',
      now,
    });
    const serialized = JSON.parse(serializeNativeProjectFile(file));
    delete serialized.workspace.creasePattern.viewState.foldedFigures[0].sourceScopedLineIds;

    const parsed = parseNativeProjectFile(JSON.stringify(serialized));
    const document = parsed.workspace.creasePattern;
    if (!document) throw new Error('expected CP document');
    expect(document.viewState.foldedFigures[0].sourceScopedLineIds).toEqual([1, 2, 3]);
  });

  it('drops a malformed source region rather than trusting a partial box', () => {
    const file = createNativeCreasePatternProjectFile({
      title: 'Bad bounds CP',
      filename: 'bad-bounds.osf',
      path: null,
      document: cpDocument(),
      source: null,
      foldProjection: null,
      foldArtifacts: null,
      creaseColorMode: 'mvf',
      selection: emptyOristudioCpSelection(),
      viewport: DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
      foldedFigures: [foldedFigure()],
      activeFoldedFigureId: 'generated-1',
      lineage: importedCpLineage(),
      appVersion: '0.1.1',
      now,
    });
    const serialized = JSON.parse(serializeNativeProjectFile(file));
    serialized.workspace.creasePattern.viewState.foldedFigures[0].sourceBounds = { minX: 0 };

    const parsed = parseNativeProjectFile(JSON.stringify(serialized));
    const document = parsed.workspace.creasePattern;
    if (!document) throw new Error('expected CP document');
    expect(document.viewState.foldedFigures[0].sourceBounds).toBeNull();
  });

  /**
   * The writer spreads the whole entry and the reader rebuilds an explicit
   * literal, so a field the reader forgets to name is written out and silently
   * lost on the way back — with no type error anywhere. `contradiction` was lost
   * that way for months before this test existed.
   */
  function roundTripCp(figures: OristudioCpFoldedFigureEntry[]) {
    const file = createNativeCreasePatternProjectFile({
      title: '3D CP',
      filename: 'spatial.osf',
      path: null,
      document: cpDocument(),
      source: null,
      foldProjection: null,
      foldArtifacts: null,
      creaseColorMode: 'mvf',
      selection: emptyOristudioCpSelection(),
      viewport: DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
      foldedFigures: figures,
      activeFoldedFigureId: figures[0]?.id ?? null,
      lineage: importedCpLineage(),
      appVersion: '0.1.1',
      now,
    });
    return { file, serialized: JSON.parse(serializeNativeProjectFile(file)) as LegacyShaped };
  }

  function reparse(serialized: LegacyShaped): OristudioCpFoldedFigureEntry[] {
    const parsed = parseNativeProjectFile(JSON.stringify(serialized));
    const document = parsed.workspace.creasePattern;
    if (!document) throw new Error('expected CP document');
    return document.viewState.foldedFigures;
  }

  it('round-trips a 3D folded figure: its snapshot, its kind and its viewpoint', () => {
    const [entry] = reparse(roundTripCp([folded3dFigure()]).serialized);

    // The witness the whole UI branches on. Without it a reopened 3D figure is
    // a picture the app believes is flat.
    expect(entry.folded3d).toMatchObject({
      discovered_fold_cases: 8,
      current_fold_case: 3,
      verdict: { verdict: 'local_crossing', vertices: 2 },
    });
    expect(entry.snapshot).toBeNull();
    expect(entry.sourceKind).toBe('generated-3d');
    // Cannot be applied on load — re-projecting needs the render model, which is
    // deliberately not persisted — but it is what a refold restores, so losing
    // it would move the figure the first time it was refolded.
    expect(entry.camera).toEqual({ yaw: 0.5, pitch: -0.35, zoom: 1.25 });
    // Persisted, so a reopened figure draws immediately with `handle: null` —
    // a scene now, item by item, and no kernel stream.
    expect(entry.scene).toEqual(folded3dScene());
    expect(entry.renderSnapshot).toBeNull();
    expect(entry.handle).toBeNull();
  });

  it('drops the items of a stored picture it cannot read, and keeps the rest', () => {
    // The scene is drawn by our own code rather than parsed by a kernel, so a
    // malformed item would reach `earcut` and the GPU. Dropping one leaves a
    // picture, which is what a figure keeps until its first turn rebuilds it.
    const { serialized } = roundTripCp([folded3dFigure()]);
    const stored = serialized.workspace.creasePattern.viewState.foldedFigures[0];
    stored.scene.items.push(
      { kind: 'face', face: 3, side: 'sideways', rings: [], shade: 1, hidden: false },
      { kind: 'line', role: 'creased', a: [0, 0], b: [1, 1], onBoundary: [], hidden: false },
      { kind: 'line', role: 'edge', a: [0, Number.NaN], b: [1, 1], hidden: false },
      { kind: 'sticker', a: [0, 0] }
    );
    stored.scene.items[0].rings[0][0].push(99);
    stored.scene.items[1].face = 'two';

    const [entry] = reparse(serialized);
    expect(entry.scene?.items).toHaveLength(2);
    // Unknown keys go with them: a face whose ring lost a malformed point keeps
    // its other ring, and a line whose `face` did not read is a line without one.
    expect(entry.scene?.items[0]).toMatchObject({
      kind: 'face',
      rings: [
        [
          [2, 2],
          [6, 2],
          [6, 5],
        ],
      ],
    });
    expect(entry.scene?.items[1]).not.toHaveProperty('face');
  });

  it('never reads markup back into a stored picture', () => {
    // The painter writes markup into exports verbatim, so a file must not be able
    // to supply any. A folded figure's picture never holds markup legitimately.
    const { serialized } = roundTripCp([folded3dFigure()]);
    const stored = serialized.workspace.creasePattern.viewState.foldedFigures[0];
    const kept = stored.scene.items.length;
    stored.scene.items.push({
      kind: 'markup',
      svg: '<script>alert(1)</script>',
      bounds: { minX: 0, minY: 0, maxX: 1, maxY: 1 },
      hidden: false,
    });
    const [entry] = reparse(serialized);
    expect(entry.scene?.items).toHaveLength(kept);
    expect(entry.scene?.items.some((item) => item.kind === 'markup')).toBe(false);
  });

  it('reads every line role a scene can carry, a step’s instruction included', () => {
    // A role the reader does not list drops its line as malformed, silently.
    const roles: PaperLineRole[] = [
      'edge',
      'mountain',
      'valley',
      'diagram-mountain',
      'diagram-valley',
      'diagram-hidden',
      'diagram-mountain-hidden',
      'diagram-valley-hidden',
      'aux',
    ];
    const { serialized } = roundTripCp([folded3dFigure()]);
    const stored = serialized.workspace.creasePattern.viewState.foldedFigures[0];
    stored.scene.items = roles.map((role) => ({
      kind: 'line',
      role,
      a: [0, 0],
      b: [1, 1],
      onBoundary: [false, false],
      hidden: false,
    }));
    const [entry] = reparse(serialized);
    expect(
      entry.scene?.items.map((item) => (item.kind === 'line' ? item.role : item.kind))
    ).toEqual(roles);
  });

  it('keeps the outline a face draws itself, and drops one it cannot read', () => {
    const { serialized } = roundTripCp([folded3dFigure()]);
    const stored = serialized.workspace.creasePattern.viewState.foldedFigures[0];
    const [outlined] = stored.scene.items;
    stored.scene.items.push({ ...outlined, outline: 'creased' });
    outlined.outline = 'edge';

    const [entry] = reparse(serialized);
    expect(entry.scene?.items[0]).toMatchObject({ kind: 'face', outline: 'edge' });
    // Still a face, drawing no outline of its own, rather than dropped.
    expect(entry.scene?.items[2]).toMatchObject({ kind: 'face', face: 2 });
    expect(entry.scene?.items[2]).not.toHaveProperty('outline');
  });

  it('refuses a stored picture with no bounds rather than drawing at the origin', () => {
    const { serialized } = roundTripCp([folded3dFigure()]);
    delete serialized.workspace.creasePattern.viewState.foldedFigures[0].scene.bounds;
    expect(reparse(serialized)[0].scene).toBeNull();
  });

  it('still reads a 3D figure written before pictures were scenes', () => {
    // D1's additive rule: the schema version does not move, so a file carrying
    // the kernel stream on a 3D figure opens and draws exactly as it did.
    const { serialized } = roundTripCp([folded3dFigure()]);
    const stored = serialized.workspace.creasePattern.viewState.foldedFigures[0];
    delete stored.scene;
    stored.renderSnapshot = { schema_version: 1, pass: 'opaque', primitives: [] };

    const [entry] = reparse(serialized);
    expect(entry.scene).toBeNull();
    expect(entry.renderSnapshot).toMatchObject({ pass: 'opaque' });
  });

  it('keeps the schema version where it is, so a 3D file still opens in the build before this one', () => {
    const { serialized } = roundTripCp([folded3dFigure()]);
    // `schemaVersion` is written unconditionally and the reader's accept list is
    // a hardcoded enumeration, so a bump is not conditional on anything: it
    // would strand every file this build writes, 3D or not. The figure is what
    // gates, not the file.
    expect(serialized.schemaVersion).toBe(NATIVE_PROJECT_SCHEMA_VERSION);
    expect(serialized.minimumReaderSchemaVersion).toBe(1);
  });

  it('round-trips a model up, so a figure set upright reopens upright', () => {
    const orient = [0, 0, 1, 0, 1, 0, -1, 0, 0] as const;
    const [entry] = reparse(
      roundTripCp([{ ...folded3dFigure(), camera: { yaw: 0.5, pitch: -0.35, zoom: 1.25, orient } }])
        .serialized
    );
    expect(entry.camera?.orient).toEqual([...orient]);
  });

  it('reads a figure with no model up as having none, so old files open unmoved', () => {
    // The whole reason this needed no schema bump: absent means identity, and
    // identity is the turntable about the paper's normal that every figure
    // written before the verb existed was drawn with.
    const { serialized } = roundTripCp([folded3dFigure()]);
    const stored = serialized.workspace.creasePattern.viewState.foldedFigures[0];
    delete stored.camera.orient;

    const [entry] = reparse(serialized);
    expect(entry.camera).toEqual({ yaw: 0.5, pitch: -0.35, zoom: 1.25 });
    expect(entry.camera?.orient).toBeUndefined();
  });

  it('drops a malformed model up whole rather than reading half a basis', () => {
    // Half a rotation is not a rotation. Keeping the readable part would draw a
    // sheared figure, which reads as a kernel bug rather than a bad file.
    // Cast because these are deliberately not orientations — a short basis, a
    // string, and nine slots one of which is not a number.
    const malformed = [[1, 0, 0], 'nope', [1, 0, 0, 0, 1, 0, 0, 0, 'x']] as unknown[];
    for (const bad of malformed) {
      const [entry] = reparse(
        roundTripCp([
          {
            ...folded3dFigure(),
            camera: { yaw: 0.5, pitch: -0.35, zoom: 1.25, orient: bad as never },
          },
        ]).serialized
      );
      expect(entry.camera?.orient).toBeUndefined();
      // The rest of the camera survives — only the orientation was unreadable.
      expect(entry.camera?.yaw).toBe(0.5);
    }
  });

  it('carries a fold contradiction back, which the reader used to drop', () => {
    const contradiction = { upper_face: 3, lower_face: 7 };
    const [entry] = reparse(roundTripCp([{ ...foldedFigure(), contradiction }]).serialized);
    expect(entry.contradiction).toEqual(contradiction);
  });

  it('carries the pinned style fields back, reading each one on its own terms', () => {
    const appearance = {
      'paper.front': '#ff0000',
      edges: { width: 1, color: '#000000', dash: [2, 1], cap: 'round' as const },
      erode: 0.1,
    };
    const [entry] = reparse(roundTripCp([{ ...foldedFigure(), appearance }]).serialized);
    expect(entry.appearance).toEqual(appearance);

    // A malformed value goes, not the figure; an unknown key goes too.
    const { serialized } = roundTripCp([{ ...foldedFigure(), appearance }]);
    serialized.workspace.creasePattern.viewState.foldedFigures[0].appearance = {
      'paper.front': 'red',
      erode: 0.1,
      later: true,
    };
    expect(reparse(serialized)[0].appearance).toEqual({ erode: 0.1 });
  });

  it('writes the appearance key even when nothing is pinned, so a following figure keeps following', () => {
    // The model colours are a mirror of the effective style, so a figure with
    // nothing pinned under a non-default display style carries non-default
    // colours. Only the key's presence tells the reader not to migrate those
    // colours back into pins.
    const figure = foldedFigure();
    const recoloured = {
      ...figure,
      snapshot: {
        ...figure.snapshot!,
        model: { ...figure.snapshot!.model, front_color: { red: 255, green: 255, blue: 255 } },
      },
    };
    const { serialized } = roundTripCp([recoloured]);
    expect(serialized.workspace.creasePattern.viewState.foldedFigures[0].appearance).toEqual({});
    const [entry] = reparse(serialized);
    expect(entry.appearance).toBeUndefined();
  });

  it('reads a figure from before the style as pinned to whatever colours were not Oriedita’s', () => {
    const figure = foldedFigure();
    const { serialized } = roundTripCp([
      {
        ...figure,
        snapshot: {
          ...figure.snapshot!,
          model: {
            ...figure.snapshot!.model,
            back_color: { red: 0, green: 128, blue: 255 },
            line_color: { red: 255, green: 0, blue: 0 },
          },
        },
      },
    ]);
    delete serialized.workspace.creasePattern.viewState.foldedFigures[0].appearance;

    const [entry] = reparse(serialized);
    // Front is Oriedita's default and follows; the other two were recoloured
    // on purpose and stay put. A line colour pins the whole edge pen.
    expect(entry.appearance).toEqual({
      'paper.back': '#0080ff',
      edges: { ...DEFAULT_PAPER_STYLE.edges, color: '#ff0000' },
    });
  });

  it('migrates a 3D figure from before the style from the model under folded3d', () => {
    const figure = folded3dFigure();
    const { serialized } = roundTripCp([figure]);
    const stored = serialized.workspace.creasePattern.viewState.foldedFigures[0];
    delete stored.appearance;
    stored.folded3d.model = {
      ...foldedFigure().snapshot!.model,
      front_color: { red: 1, green: 2, blue: 3 },
    };
    expect(reparse(serialized)[0].appearance).toEqual({ 'paper.front': '#010203' });

    // Oriedita's own colours read as following, and so does a figure whose
    // model never made it to the file.
    stored.folded3d.model = foldedFigure().snapshot!.model;
    expect(reparse(serialized)[0].appearance).toBeUndefined();
    delete stored.folded3d.model;
    expect(reparse(serialized)[0].appearance).toBeUndefined();
  });

  it('loads a figure written before any of the 3D fields existed', () => {
    const { serialized } = roundTripCp([foldedFigure()]);
    const stored = serialized.workspace.creasePattern.viewState.foldedFigures[0];
    delete stored.folded3d;
    delete stored.camera;
    delete stored.contradiction;

    const [entry] = reparse(serialized);
    expect(entry.folded3d).toBeNull();
    expect(entry.camera).toBeNull();
    expect(entry.contradiction).toBeNull();
    expect(entry.sourceKind).toBe('generated-from-current-cp');
    expect(entry.snapshot).not.toBeNull();
  });

  it('does not read an unrecognised source kind as one folded from the current creases', () => {
    const { serialized } = roundTripCp([foldedFigure()]);
    serialized.workspace.creasePattern.viewState.foldedFigures[0].sourceKind =
      'generated-in-a-later-build';

    // The old fallback was `'generated-from-current-cp'` — the one value that
    // makes a figure look refoldable — so a figure from a newer build would be
    // handed to whichever folder this build has. `'unknown'` offers nothing.
    expect(reparse(serialized)[0].sourceKind).toBe('unknown');
  });

  it('trusts the 3D witness over the label beside it', () => {
    const { serialized } = roundTripCp([folded3dFigure()]);
    const stored = serialized.workspace.creasePattern.viewState.foldedFigures[0];
    // What a file written before `'generated-3d'` existed looks like, and what a
    // reader that dropped `folded3d` while keeping the entry would produce if
    // the two ever disagreed the other way.
    stored.sourceKind = 'generated-from-current-cp';
    stored.snapshot = foldedFigure().snapshot;

    const [entry] = reparse(serialized);
    expect(entry.sourceKind).toBe('generated-3d');
    // Both witnesses non-null is a state nothing branches on; the flat one loses.
    expect(entry.snapshot).toBeNull();
    expect(entry.folded3d).not.toBeNull();
  });

  it('falls back to an identity placement when a folded figure carries neither shape', () => {
    const file = createNativeCreasePatternProjectFile({
      title: 'Bare CP',
      filename: 'bare.osf',
      path: null,
      document: cpDocument(),
      source: null,
      foldProjection: null,
      foldArtifacts: null,
      creaseColorMode: 'mvf',
      selection: emptyOristudioCpSelection(),
      viewport: DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
      foldedFigures: [foldedFigure()],
      activeFoldedFigureId: 'generated-1',
      lineage: importedCpLineage(),
      appVersion: '0.1.1',
      now,
    });
    const serialized = JSON.parse(serializeNativeProjectFile(file));
    delete serialized.workspace.creasePattern.viewState.foldedFigures[0].placement;

    const parsed = parseNativeProjectFile(JSON.stringify(serialized));
    const document = parsed.workspace.creasePattern;
    if (!document) throw new Error('expected CP document');
    expect(document.viewState.foldedFigures[0].placement).toEqual({
      offset: { x: 0, y: 0 },
      scale: 1,
      rotation: 0,
    });
  });

  it('rejects a non-positive persisted scale rather than collapsing the figure', () => {
    const file = createNativeCreasePatternProjectFile({
      title: 'Bad scale CP',
      filename: 'bad.osf',
      path: null,
      document: cpDocument(),
      source: null,
      foldProjection: null,
      foldArtifacts: null,
      creaseColorMode: 'mvf',
      selection: emptyOristudioCpSelection(),
      viewport: DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
      foldedFigures: [foldedFigure()],
      activeFoldedFigureId: 'generated-1',
      lineage: importedCpLineage(),
      appVersion: '0.1.1',
      now,
    });
    const serialized = JSON.parse(serializeNativeProjectFile(file));
    serialized.workspace.creasePattern.viewState.foldedFigures[0].placement.scale = 0;

    const parsed = parseNativeProjectFile(JSON.stringify(serialized));
    const document = parsed.workspace.creasePattern;
    if (!document) throw new Error('expected CP document');
    expect(document.viewState.foldedFigures[0].placement.scale).toBe(1);
  });

  it('stores generated CP companions inside tree projects', () => {
    const file = createNativeTreeProjectFile({
      title: 'Tree with CP',
      filename: 'tree.osf',
      path: '/tmp/tree.osf',
      tmd5Text: 'tm text',
      creasePatternCompanion: {
        title: 'Generated CP',
        document: cpDocument(),
        source: null,
        foldProjection: null,
        foldArtifacts: null,
        creaseColorMode: 'mvf',
        selection: emptyOristudioCpSelection(),
        viewport: DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
        foldedFigures: [],
        activeFoldedFigureId: null,
        lineage: importedCpLineage(),
      },
      appVersion: '0.1.1',
      now,
    });

    const parsed = parseNativeProjectFile(serializeNativeProjectFile(file));

    expect(parsed.schemaVersion).toBe(NATIVE_PROJECT_SCHEMA_VERSION);
    expect(parsed.workspace.designs.map((design) => design.payload.kind)).toEqual(['treemaker']);
    expect(parsed.workspace.creasePattern).not.toBeNull();
    expect(parsed.workspace.activeDocumentId).toBe('tree');
  });

  it('round-trips a box-pleat design with its crease-pattern companion', () => {
    const file = createNativeBoxPleatProjectFile({
      title: 'Crane',
      filename: 'crane.osf',
      path: '/tmp/crane.osf',
      bps: '{"title":"Crane","tree":{}}',
      creasePatternCompanion: {
        title: 'Crane CP',
        document: cpDocument(),
        source: null,
        foldProjection: null,
        foldArtifacts: null,
        creaseColorMode: 'mvf',
        selection: emptyOristudioCpSelection(),
        viewport: DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
        foldedFigures: [],
        activeFoldedFigureId: null,
        lineage: importedCpLineage(),
      },
      appVersion: '0.1.1',
      now,
    });

    const parsed = parseNativeProjectFile(serializeNativeProjectFile(file));

    expect(parsed.workspace.activeDocumentId).toBe('box-pleat');
    expect(parsed.workspace.designs.map((design) => design.payload.kind)).toEqual(['box-pleat']);
    expect(parsed.workspace.creasePattern).not.toBeNull();
    const active = activeNativeDesign(parsed);
    if (!active) throw new Error('expected a box-pleat design');
    expect(active.payload).toEqual({
      kind: 'box-pleat',
      format: 'bps',
      text: '{"title":"Crane","tree":{}}',
    });
  });

  it('serializes a tree design, a box-pleat design, and a crease pattern together', () => {
    const file = createNativeProjectFile({
      workspaceTitle: 'Multi',
      filename: 'multi.osf',
      path: '/tmp/multi.osf',
      designs: [
        { id: 'tree', title: 'Multi tree', kind: 'treemaker', text: 'tmd5-body', format: 'tmd5' },
        {
          id: 'box-pleat',
          title: 'Multi bp',
          kind: 'box-pleat',
          text: '{"tree":{}}',
          format: 'bps',
        },
      ],
      activeDesignId: 'tree',
      creasePattern: {
        title: 'Multi CP',
        document: cpDocument(),
        source: null,
        foldProjection: null,
        foldArtifacts: null,
        creaseColorMode: 'mvf',
        selection: emptyOristudioCpSelection(),
        viewport: DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
        foldedFigures: [],
        activeFoldedFigureId: null,
        lineage: importedCpLineage(),
      },
      appVersion: '0.1.1',
      now,
    });

    const parsed = parseNativeProjectFile(serializeNativeProjectFile(file));

    // All three documents coexist in the one workspace container.
    // Two designs and one crease pattern: the designs are tabs, in order; the
    // crease pattern is not a tab and lives in its own field.
    expect(parsed.workspace.designs.map((design) => design.payload.kind)).toEqual([
      'treemaker',
      'box-pleat',
    ]);
    expect(parsed.workspace.creasePattern).not.toBeNull();
    expect(parsed.workspace.activeDocumentId).toBe('tree');
    expect(activeNativeDesign(parsed)?.payload.kind).toBe('treemaker');
    // More than one design is not expressible in v1–v7, so the file says so.
    expect(parsed.minimumReaderSchemaVersion).toBe(8);
  });

  it('round-trips many designs of mixed kinds, in tab order', () => {
    // The capability the whole schema change exists for. v1-v7 could hold at
    // most one design per kind, under a constant id, so this file was not
    // expressible at all.
    const file = createNativeProjectFile({
      workspaceTitle: 'Menagerie',
      filename: 'menagerie.osf',
      path: null,
      designs: [
        { id: 'd1', title: 'Crane', kind: 'treemaker', text: 'crane-tmd5', format: 'tmd5' },
        { id: 'd2', title: 'Beetle', kind: 'box-pleat', text: '{"beetle":1}', format: 'bps' },
        { id: 'd3', title: 'Crane II', kind: 'treemaker', text: 'crane2-tmd5', format: 'tmd5' },
      ],
      activeDesignId: 'd2',
      appVersion: '0.1.1',
      now,
    });

    const parsed = parseNativeProjectFile(serializeNativeProjectFile(file));

    expect(parsed.workspace.designs.map((design) => [design.id, design.title])).toEqual([
      ['d1', 'Crane'],
      ['d2', 'Beetle'],
      ['d3', 'Crane II'],
    ]);
    expect(parsed.workspace.designs.map((design) => design.payload.text)).toEqual([
      'crane-tmd5',
      '{"beetle":1}',
      'crane2-tmd5',
    ]);
    expect(parsed.workspace.activeDocumentId).toBe('d2');
  });

  it('keeps a design of an unrecognized kind rather than destroying it', () => {
    const file = JSON.parse(
      serializeNativeProjectFile(
        createNativeProjectFile({
          workspaceTitle: 'Future',
          filename: 'future.osf',
          path: null,
          designs: [{ id: 'd1', title: 'Crane', kind: 'treemaker', text: 'crane', format: 'tmd5' }],
          appVersion: '0.1.1',
          now,
        })
      )
    );
    file.workspace.designs.push({
      id: 'd2',
      title: 'Woven',
      payload: { kind: 'weave-o-matic', text: 'opaque', format: 'wv' },
      viewState: {},
      extensions: {},
    });

    const parsed = parseNativeProjectFile(JSON.stringify(file));

    // The tab this build understands opens; the one it does not is held aside
    // verbatim so the next save cannot silently delete someone else's work.
    expect(parsed.workspace.designs.map((design) => design.id)).toEqual(['d1']);
    expect(parsed.workspace.unknownDesigns).toHaveLength(1);
    expect(parsed.workspace.unknownDesigns[0]).toMatchObject({ id: 'd2' });
  });

  it('refuses a design that claims the reserved crease-pattern id', () => {
    const file = JSON.parse(
      serializeNativeProjectFile(
        createNativeProjectFile({
          workspaceTitle: 'Clash',
          filename: 'clash.osf',
          path: null,
          designs: [{ id: 'd1', title: 'Crane', kind: 'treemaker', text: 'c', format: 'tmd5' }],
          appVersion: '0.1.1',
          now,
        })
      )
    );
    file.workspace.designs[0].id = 'crease-pattern';

    expect(() => parseNativeProjectFile(JSON.stringify(file))).toThrow(/reserved id/i);
  });

  it('migrates a legacy tree-plus-box-pleat file to two tabs, ids intact', () => {
    const legacy = asLegacyFile(
      JSON.parse(
        serializeNativeProjectFile(
          createNativeProjectFile({
            workspaceTitle: 'Legacy',
            filename: 'legacy.osf',
            path: null,
            designs: [
              { id: 'tree', title: 'Legacy tree', kind: 'treemaker', text: 't', format: 'tmd5' },
              { id: 'box-pleat', title: 'Legacy bp', kind: 'box-pleat', text: '{}', format: 'bps' },
            ],
            appVersion: '0.1.1',
            now,
          })
        )
      ),
      6
    );

    const parsed = parseNativeProjectFile(JSON.stringify(legacy));

    // Ids migrate verbatim. Renumbering to `design-N` would look tidier and
    // would detach each design from the identity anything else recorded for it.
    expect(parsed.workspace.designs.map((design) => design.id)).toEqual(['tree', 'box-pleat']);
    expect(parsed.workspace.designs.map((design) => design.payload.kind)).toEqual([
      'treemaker',
      'box-pleat',
    ]);
    // A legacy file was always readable by the build that wrote it.
    expect(parsed.minimumReaderSchemaVersion).toBe(1);
  });

  it('names the active design by id, not by kind', () => {
    const file = createNativeProjectFile({
      workspaceTitle: 'Multi',
      filename: 'multi.osf',
      path: null,
      designs: [
        { id: 'a', title: 'First crane', kind: 'treemaker', text: 'a-body', format: 'tmd5' },
        { id: 'b', title: 'Second crane', kind: 'treemaker', text: 'b-body', format: 'tmd5' },
      ],
      // Two designs of the *same* kind: the question v1–v7's kind-based lookup
      // could not answer at all.
      activeDesignId: 'b',
      appVersion: '0.1.1',
      now,
    });

    const parsed = parseNativeProjectFile(serializeNativeProjectFile(file));
    expect(parsed.workspace.activeDocumentId).toBe('b');
    expect(activeNativeDesign(parsed)?.title).toBe('Second crane');
    expect(parsed.workspace.designs.map((design) => design.payload.text)).toEqual([
      'a-body',
      'b-body',
    ]);
  });

  it('round-trips a box-pleat design with no companion crease pattern', () => {
    const file = createNativeBoxPleatProjectFile({
      title: 'Untitled',
      filename: 'untitled.osf',
      path: null,
      bps: '{"tree":{}}',
      appVersion: '0.1.1',
      now,
    });

    const parsed = parseNativeProjectFile(serializeNativeProjectFile(file));
    expect(parsed.workspace.designs.map((design) => design.payload.kind)).toEqual(['box-pleat']);
  });

  describe('canvas camera (schema v7)', () => {
    const camera = { centerX: 12.5, centerY: -40, zoom: 3.25, rotation: Math.PI / 4 };

    /** A CP file, optionally carrying a saved camera. */

    const cpFileWith = (input: { camera?: typeof camera | null }) =>
      createNativeCreasePatternProjectFile({
        title: 'Rotated CP',
        filename: 'rotated.osf',
        path: null,
        document: cpDocument(),
        source: null,
        foldProjection: null,
        foldArtifacts: null,
        creaseColorMode: 'mvf',
        selection: emptyOristudioCpSelection(),
        viewport: DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
        foldedFigures: [],
        activeFoldedFigureId: null,
        lineage: importedCpLineage(),
        appVersion: '0.1.1',
        now,
        ...input,
      });

    const cameraOf = (raw: unknown) => {
      const parsed = parseNativeProjectFile(typeof raw === 'string' ? raw : JSON.stringify(raw));
      const document = parsed.workspace.creasePattern;
      if (!document) throw new Error('expected CP document');
      return document.viewState.camera;
    };

    it('round-trips the camera, so a rotated canvas reopens rotated', () => {
      expect(cameraOf(serializeNativeProjectFile(cpFileWith({ camera })))).toEqual(camera);
    });

    it('writes null when the document has no camera', () => {
      expect(cameraOf(serializeNativeProjectFile(cpFileWith({})))).toBeNull();
    });

    it('opens a v6 file, which predates the camera, with no camera', () => {
      // The migration case: every file written before this feature. It must open
      // and fall back to the auto-fit, not throw.
      const raw = asLegacyFile(JSON.parse(serializeNativeProjectFile(cpFileWith({ camera }))), 6);
      delete raw.workspace.documents[0].viewState.camera;
      expect(cameraOf(raw)).toBeNull();
    });

    it('drops a malformed camera rather than refusing the file', () => {
      // A camera is a *view*: a bad one must never cost the user their geometry.
      // Zero zoom would divide by zero; an out-of-range one blanks the canvas.
      for (const junk of [
        null,
        42,
        'square',
        [],
        { zoom: 2 },
        { ...camera, zoom: 0 },
        { ...camera, rotation: Number.NaN },
        { ...camera, zoom: 1e9 },
      ]) {
        const raw = JSON.parse(serializeNativeProjectFile(cpFileWith({ camera })));
        raw.workspace.creasePattern.viewState.camera = junk;
        expect(cameraOf(raw)).toBeNull();
      }
    });
  });

  describe('References state and plan cache', () => {
    const readerState = {
      v: 1 as const,
      settings: {
        candidateCount: 3,
        includeApproximate: true,
        precreaseGrid: false,
        gridWhereNeeded: true,
        allowDanglingFolds: false,
        mergeSymmetricSteps: false,
      },
      mode: 'sequence' as const,
      sheet: { bounds: { minX: -200, minY: -200, maxX: 200, maxY: 200 } },
      landmarksFirst: true,
      activeCard: { index: 4, line: { n: [1, 0] as [number, number], d: 0.25 } },
    };
    const planCache = {
      v: 1 as const,
      entries: [
        {
          key: {
            planner: 'oristudio-precrease@0.5.2+wire1',
            settings: {
              precreaseGrid: false,
              gridWhereNeeded: true,
              allowDanglingFolds: false,
              mergeSymmetricSteps: false,
            },
            sheet: {
              bounds: { minX: -200, minY: -200, maxX: 200, maxY: 200 },
              frame: {
                origin: [-200, 200] as [number, number],
                x_axis: [1, 0] as [number, number],
                y_axis: [0, -1] as [number, number],
                width: 400,
                height: 400,
              },
              fingerprint: 'ps1:000000000000001f',
            },
          },
          ways: { '17': 'O2:c0,p4:0' },
          payload: 'H4sIAAAAAAAAA6uuBQBDv6ajAgAAAA==',
        },
      ],
    };

    const cpInput = (extra: Record<string, unknown> = {}) => ({
      title: 'Crane',
      filename: 'crane.osf',
      path: null,
      document: cpDocument(),
      source: null,
      foldProjection: null,
      foldArtifacts: null,
      creaseColorMode: 'mvf' as const,
      selection: emptyOristudioCpSelection(),
      viewport: DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
      foldedFigures: [],
      activeFoldedFigureId: null,
      lineage: importedCpLineage(),
      ...extra,
    });

    const reopen = (file: unknown) =>
      parseNativeProjectFile(
        typeof file === 'string' ? file : serializeNativeProjectFile(file as never)
      );

    it('round-trips both through a crease-pattern save', () => {
      const parsed = reopen(
        createNativeCreasePatternProjectFile({
          ...cpInput({ referencesReaderState: readerState, referencesPlanCache: planCache }),
          appVersion: '0.5.2',
          now,
        })
      );
      expect(parsed.workspace.creasePattern?.viewState.references).toEqual(readerState);
      expect(parsed.artifacts.references).toEqual({
        documentId: 'crease-pattern',
        value: planCache,
      });
    });

    // The bundled writer used to write `artifacts: {}` whatever it was given:
    // a plan saved beside a design would have been lost on the first save.
    it('round-trips both through a save that bundles the crease pattern with a design', () => {
      const parsed = reopen(
        createNativeProjectFile({
          workspaceTitle: 'Crane',
          filename: 'crane.osf',
          path: null,
          designs: [{ id: 'tree', title: 'Tree', kind: 'treemaker', text: 'tmd5', format: 'tmd5' }],
          creasePattern: cpInput({
            referencesReaderState: readerState,
            referencesPlanCache: planCache,
          }),
          appVersion: '0.5.2',
          now,
        })
      );
      expect(parsed.workspace.creasePattern?.viewState.references).toEqual(readerState);
      expect(parsed.artifacts.references?.value).toEqual(planCache);
    });

    it('writes neither when there is nothing to say, and reads a file without them as none', () => {
      const raw = JSON.parse(
        serializeNativeProjectFile(
          createNativeCreasePatternProjectFile({ ...cpInput(), appVersion: '0.5.2', now })
        )
      );
      expect(raw.workspace.creasePattern.viewState.references).toBeNull();
      expect(raw.artifacts).toEqual({});
      delete raw.workspace.creasePattern.viewState.references;
      expect(reopen(JSON.stringify(raw)).workspace.creasePattern?.viewState.references).toBeNull();
    });

    it('drops what it cannot read rather than refusing the file', () => {
      const raw = JSON.parse(
        serializeNativeProjectFile(
          createNativeCreasePatternProjectFile({
            ...cpInput({ referencesReaderState: readerState, referencesPlanCache: planCache }),
            appVersion: '0.5.2',
            now,
          })
        )
      );
      raw.workspace.creasePattern.viewState.references.settings.precreaseGrid = 'yes';
      raw.workspace.creasePattern.viewState.references.sheet = { bounds: { minX: 'a' } };
      raw.artifacts.references.value.entries.push({ key: { planner: 3 }, payload: 'x' });
      // A key without the sheet's frame names no sheet this build can tell apart.
      const frameless = structuredClone(raw.artifacts.references.value.entries[0]);
      delete frameless.key.sheet.frame;
      raw.artifacts.references.value.entries.push(frameless);
      const parsed = reopen(JSON.stringify(raw));
      const references = parsed.workspace.creasePattern?.viewState.references;
      expect(references?.settings).not.toHaveProperty('precreaseGrid');
      expect(references?.settings.mergeSymmetricSteps).toBe(false);
      expect(references?.sheet).toBeNull();
      expect(parsed.artifacts.references?.value.entries).toEqual(planCache.entries);

      for (const junk of [null, 42, 'cache', { v: 2, entries: [] }, { v: 1, entries: 'no' }]) {
        raw.artifacts.references.value = junk;
        expect(reopen(JSON.stringify(raw)).artifacts.references).toBeUndefined();
      }
      for (const junk of [null, 42, 'state', [], { v: 2, mode: 'sequence' }]) {
        raw.workspace.creasePattern.viewState.references = junk;
        expect(
          reopen(JSON.stringify(raw)).workspace.creasePattern?.viewState.references
        ).toBeNull();
      }
    });
  });

  describe('box-pleat symmetry (schema v6)', () => {
    // These cases are about the *legacy* symmetry field, which lived at the top
    // of a v1–v7 box-pleat document; v8 carries it in the design's view state.
    const bpFile = (symmetry?: Parameters<typeof createNativeBoxPleatProjectFile>[0]['symmetry']) =>
      asLegacyFile(
        JSON.parse(
          serializeNativeProjectFile(
            createNativeBoxPleatProjectFile({
              title: 'Sym',
              filename: 'sym.osf',
              path: null,
              bps: '{"tree":{}}',
              symmetry,
              appVersion: '0.1.1',
              now,
            })
          )
        ),
        6
      );

    /** The box-pleat document of a parsed file, narrowed. */
    const bpDocumentOf = (raw: unknown) => {
      const parsed = parseNativeProjectFile(JSON.stringify(raw));
      const document = parsed.workspace.designs[0];
      if (document?.payload.kind !== 'box-pleat') {
        throw new Error('expected a box-pleat document');
      }
      // Mirror-draw state rides the design's own view state in v8; the legacy
      // migration lifts it out of the old top-level field.
      return { ...document, symmetry: document.viewState.symmetry };
    };

    it('round-trips what mirrors what, and where the mirror is', () => {
      const raw = bpFile({
        enabled: false,
        fold: 'diagonal',
        // Turned and swapped, so the case would still pass if the writer dropped
        // either field and the reader defaulted it.
        quarterTurn: true,
        sidesSwapped: true,
        pairs: [{ v1: 3, v2: 7 }],
      });
      expect(bpDocumentOf(raw).symmetry).toEqual({
        enabled: false,
        fold: 'diagonal',
        quarterTurn: true,
        sidesSwapped: true,
        pairs: [{ v1: 3, v2: 7 }],
      });
    });

    it('never writes the derived axis, which would go stale against the sheet', () => {
      // The *runtime* shape, which carries the axis. It is a subtype of the
      // persisted one, so this typechecks at every call site — which is exactly
      // why the serializer has to drop the extra fields itself.
      const runtimeState = {
        enabled: true,
        fold: 'book' as const,
        quarterTurn: false,
        sidesSwapped: false,
        pairs: [],
        angle: 90,
        loc: { x: 4, y: 4 },
      };
      const raw = bpFile(runtimeState);
      expect(Object.keys(raw.workspace.documents[0].symmetry).sort()).toEqual([
        'enabled',
        'fold',
        'pairs',
        'quarterTurn',
        'sidesSwapped',
      ]);
    });

    it('opens a v5 file, which predates symmetry, with mirror draw off', () => {
      // Off is the honest reading: nothing in a file written before symmetry
      // existed was ever mirrored, so opening it with the mirror on would put
      // a claim into the design that its author never made.
      const raw = bpFile({
        enabled: false,
        fold: 'diagonal',
        quarterTurn: false,
        sidesSwapped: false,
        pairs: [{ v1: 1, v2: 2 }],
      });
      raw.schemaVersion = 5;
      delete raw.workspace.documents[0].symmetry;
      expect(bpDocumentOf(raw).symmetry).toEqual({
        enabled: false,
        fold: 'book',
        quarterTurn: false,
        sidesSwapped: false,
        pairs: [],
      });
    });

    it('opens rather than refuses when the symmetry block is malformed', () => {
      for (const junk of [null, 42, 'book', [], { pairs: 'nope' }]) {
        const raw = bpFile();
        raw.workspace.documents[0].symmetry = junk;
        expect(bpDocumentOf(raw).symmetry).toEqual({
          enabled: false,
          fold: 'book',
          quarterTurn: false,
          sidesSwapped: false,
          pairs: [],
        });
      }
    });

    it('keeps the usable half of a partly malformed block', () => {
      const raw = bpFile();
      raw.workspace.documents[0].symmetry = { enabled: false, fold: 'sideways', pairs: null };
      expect(bpDocumentOf(raw).symmetry).toEqual({
        enabled: false,
        fold: 'book',
        quarterTurn: false,
        sidesSwapped: false,
        pairs: [],
      });
    });

    it('re-establishes one mirror per vertex, whatever the file claims', () => {
      const raw = bpFile();
      raw.workspace.documents[0].symmetry = {
        enabled: true,
        fold: 'book',
        pairs: [
          { v1: 2, v2: 1 }, // stored the wrong way round
          { v1: 1, v2: 5 }, // vertex 1 claimed twice — the later pair wins
          { v1: 8, v2: 8 }, // a vertex paired with itself
          { v1: -1, v2: 4 }, // not a vertex id
          { v1: 2.5, v2: 6 }, // nor is this
          'nope',
        ],
      };
      expect((bpDocumentOf(raw).symmetry as { pairs: unknown }).pairs).toEqual([{ v1: 1, v2: 5 }]);
    });
  });

  it('rejects a box-pleat document with an unknown engine', () => {
    const file = JSON.parse(
      serializeNativeProjectFile(
        createNativeBoxPleatProjectFile({
          title: 'Bad',
          filename: 'bad.osf',
          path: null,
          bps: '{}',
          appVersion: '0.1.1',
          now,
        })
      )
    );
    // The engine field only exists in the v1–v7 shape; v8 stores a kind id.
    const legacy = asLegacyFile(file, 6);
    legacy.workspace.documents[0].project.engine = 'somethingElse';
    expect(() => parseNativeProjectFile(JSON.stringify(legacy))).toThrow(
      /Unsupported box-pleat engine/i
    );
  });

  it('defaults missing schema-1 CP lineage during migration', () => {
    const file = createNativeCreasePatternProjectFile({
      title: 'Legacy CP',
      filename: 'legacy.osf',
      path: '/tmp/legacy.osf',
      document: cpDocument(),
      source: null,
      foldProjection: null,
      foldArtifacts: null,
      creaseColorMode: 'mvf',
      selection: emptyOristudioCpSelection(),
      viewport: DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
      foldedFigures: [],
      activeFoldedFigureId: null,
      lineage: importedCpLineage(),
      appVersion: '0.1.1',
      now,
    });
    const legacy = asLegacyFile(JSON.parse(serializeNativeProjectFile(file)), 1);
    delete legacy.workspace.documents[0].creasePattern.lineage;

    const parsed = parseNativeProjectFile(JSON.stringify(legacy));

    expect(parsed.schemaVersion).toBe(NATIVE_PROJECT_SCHEMA_VERSION);
    // A legacy crease-pattern-only file migrates to zero design tabs.
    expect(activeNativeDesign(parsed)).toBeNull();
    const document = parsed.workspace.creasePattern;
    if (!document) throw new Error('expected CP document');
    expect(document.creasePattern.lineage).toMatchObject({ kind: 'imported', stale: false });
  });

  it('rejects non-project and newer required schema files', () => {
    expect(() => parseNativeProjectFile('{"format":"fold"}')).toThrow(/not an Ori Studio project/i);
    expect(() =>
      parseNativeProjectFile(
        JSON.stringify({
          format: 'oristudio.project',
          schemaVersion: NATIVE_PROJECT_SCHEMA_VERSION + 1,
          minimumReaderSchemaVersion: NATIVE_PROJECT_READER_VERSION + 1,
        })
      )
    ).toThrow(/requires reader schema/i);
  });

  // Callers use the type to tell "we know exactly why this file is unopenable"
  // from an opaque failure they are free to speculate about, and the code to
  // decide which of the three things the user should be told.
  it('reports definitive rejections as project-format errors, coded by what the user can do', () => {
    const rejections: [string, string][] = [
      // Not ours at all.
      ['{"format":"fold"}', 'project_file_unrecognized'],
      ['[]', 'project_file_unrecognized'],
      // Ours, from the future — updating fixes it.
      ['{"format":"oristudio.project","schemaVersion":99}', 'project_file_too_new'],
      [
        `{"format":"oristudio.project","schemaVersion":1,"minimumReaderSchemaVersion":${NATIVE_PROJECT_READER_VERSION + 1}}`,
        'project_file_too_new',
      ],
      // Ours, but unreadable.
      ['{"format":"oristudio.project"}', 'project_file_damaged'],
      ['{"format":"oristudio.project","schemaVersion":0}', 'project_file_damaged'],
      ['{"format":"oristudio.project","schemaVersion":1}', 'project_file_damaged'],
      ['{ not json', 'project_file_damaged'],
    ];
    for (const [text, code] of rejections) {
      let thrown: unknown;
      expect(() => {
        try {
          parseNativeProjectFile(text);
        } catch (error) {
          thrown = error;
          throw error;
        }
      }).toThrow(ProjectFileFormatError);
      expect((thrown as ProjectFileFormatError).code, text).toBe(code);
    }
  });

  it('round-trips crease-pattern reference images (superset feature)', () => {
    const image = {
      kind: 'image' as const,
      id: 'image-1',
      src: 'data:image/png;base64,AAAA',
      naturalWidth: 800,
      naturalHeight: 600,
      center: { x: 0.5, y: 0.25 },
      width: 0.8,
      height: 0.6,
      rotation: Math.PI / 6,
      crop: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 },
      opacity: 0.5,
      locked: true,
      hidden: false,
      z: 2,
    };
    const file = createNativeCreasePatternProjectFile({
      title: 'CP with image',
      filename: 'img.osf',
      path: '/tmp/img.osf',
      document: cpDocument(),
      source: null,
      foldProjection: null,
      foldArtifacts: null,
      creaseColorMode: 'mvf',
      selection: emptyOristudioCpSelection(),
      viewport: DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
      foldedFigures: [],
      activeFoldedFigureId: null,
      lineage: importedCpLineage(),
      images: [image],
      appVersion: '0.1.1',
      now,
    });

    const parsed = parseNativeProjectFile(serializeNativeProjectFile(file));
    const document = parsed.workspace.creasePattern;
    if (!document) throw new Error('expected CP document');
    expect(document.creasePattern.images).toEqual([image]);
  });

  it('round-trips inline simulation windows (superset feature)', () => {
    const simulation = {
      id: 'inline-sim-3',
      box: { center: { x: 448, y: -102.5 }, width: 412.5, height: 412.5, rotation: Math.PI / 4 },
      z: 2,
      view: { yaw: Math.PI / 4, pitch: -0.955, zoom: 1.4 },
      sourceBoundary: [
        [
          { x: -200, y: -200 },
          { x: 200, y: -200 },
          { x: 200, y: 200 },
        ],
      ],
      sourceBounds: { minX: -200, minY: -200, maxX: 200, maxY: 200 },
      sourceFingerprint: 'cs1:0123456789abcdef',
      segmentIdHint: 7,
    };
    const file = createNativeCreasePatternProjectFile({
      title: 'CP with a simulation',
      filename: 'sim.osf',
      path: '/tmp/sim.osf',
      document: cpDocument(),
      source: null,
      foldProjection: null,
      foldArtifacts: null,
      creaseColorMode: 'mvf',
      selection: emptyOristudioCpSelection(),
      viewport: DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
      foldedFigures: [],
      activeFoldedFigureId: null,
      lineage: importedCpLineage(),
      inlineSimulations: [simulation],
      appVersion: '0.1.1',
      now,
    });

    const parsed = parseNativeProjectFile(serializeNativeProjectFile(file));
    const document = parsed.workspace.creasePattern;
    if (!document) throw new Error('expected CP document');
    expect(document.creasePattern.inlineSimulations).toEqual([simulation]);
  });

  it('keeps a window whose provenance says it is stale', () => {
    // The fingerprint is what the staleness check compares against, so it has to
    // survive the round-trip byte for byte. Losing it reads as "cannot tell",
    // which the check treats as *not* stale — the indicator would simply never
    // fire again for a window restored from a file.
    const simulation = {
      id: 'inline-sim-1',
      box: { center: { x: 0, y: 0 }, width: 100, height: 100, rotation: 0 },
      z: 1,
      view: { yaw: 0, pitch: 0, zoom: 1 },
      sourceBoundary: [
        [
          { x: -50, y: -50 },
          { x: 50, y: -50 },
          { x: 50, y: 50 },
        ],
      ],
      sourceBounds: { minX: -50, minY: -50, maxX: 50, maxY: 50 },
      sourceFingerprint: 'cs1:deadbeefdeadbeef',
      segmentIdHint: null,
    };
    const file = createNativeCreasePatternProjectFile({
      title: 'Stale window',
      filename: 'stale.osf',
      path: null,
      document: cpDocument(),
      source: null,
      foldProjection: null,
      foldArtifacts: null,
      creaseColorMode: 'mvf',
      selection: emptyOristudioCpSelection(),
      viewport: DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
      foldedFigures: [],
      activeFoldedFigureId: null,
      lineage: importedCpLineage(),
      inlineSimulations: [simulation],
      appVersion: '0.1.1',
      now,
    });

    const parsed = parseNativeProjectFile(serializeNativeProjectFile(file));
    const document = parsed.workspace.creasePattern;
    if (!document) throw new Error('expected CP document');
    expect(document.creasePattern.inlineSimulations[0]?.sourceFingerprint).toBe(
      'cs1:deadbeefdeadbeef'
    );
  });

  it('round-trips a non-default fold-angle display mode, with no schema change', () => {
    // The mode rides `viewState.viewport` like `lineStyle` does, so this needs
    // no version bump — but it does need saying, because the field is optional
    // and a dropped optional is invisible until someone reopens their file.
    const file = createNativeCreasePatternProjectFile({
      title: 'Angled CP',
      filename: 'angled.osf',
      path: null,
      document: cpDocument(),
      source: null,
      foldProjection: null,
      foldArtifacts: null,
      creaseColorMode: 'mvf',
      selection: emptyOristudioCpSelection(),
      viewport: { ...DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS, foldAngleDisplay: 'opacity' },
      foldedFigures: [],
      activeFoldedFigureId: null,
      lineage: importedCpLineage(),
      appVersion: '0.1.1',
      now,
    });

    const parsed = parseNativeProjectFile(serializeNativeProjectFile(file));
    const document = parsed.workspace.creasePattern;
    if (!document) throw new Error('expected CP document');
    expect(document.viewState.viewport.foldAngleDisplay).toBe('opacity');
  });

  it('leaves a file written before the fold-angle mode on the default', () => {
    // No migration: the reader's `?? DEFAULT` at each use site is what carries
    // an older file, so the absent field must stay absent rather than be filled
    // in on read.
    const file = createNativeCreasePatternProjectFile({
      title: 'Legacy CP',
      filename: 'legacy.osf',
      path: null,
      document: cpDocument(),
      source: null,
      foldProjection: null,
      foldArtifacts: null,
      creaseColorMode: 'mvf',
      selection: emptyOristudioCpSelection(),
      viewport: DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
      foldedFigures: [],
      activeFoldedFigureId: null,
      lineage: importedCpLineage(),
      appVersion: '0.1.1',
      now,
    });
    const raw = JSON.parse(serializeNativeProjectFile(file));
    delete raw.workspace.creasePattern?.viewState?.viewport?.foldAngleDisplay;

    const parsed = parseNativeProjectFile(JSON.stringify(raw));
    const document = parsed.workspace.creasePattern;
    if (!document) throw new Error('expected CP document');
    expect(document.viewState.viewport.foldAngleDisplay).toBeUndefined();
  });

  it('migrates files written before simulations to an empty list', () => {
    const file = createNativeCreasePatternProjectFile({
      title: 'Legacy CP',
      filename: 'legacy.osf',
      path: null,
      document: cpDocument(),
      source: null,
      foldProjection: null,
      foldArtifacts: null,
      creaseColorMode: 'mvf',
      selection: emptyOristudioCpSelection(),
      viewport: DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
      foldedFigures: [],
      activeFoldedFigureId: null,
      lineage: importedCpLineage(),
      appVersion: '0.1.1',
      now,
    });
    const raw = asLegacyFile(JSON.parse(serializeNativeProjectFile(file)), 4);
    delete raw.workspace.documents[0].creasePattern.inlineSimulations;

    const parsed = parseNativeProjectFile(JSON.stringify(raw));
    const document = parsed.workspace.creasePattern;
    if (!document) throw new Error('expected CP document');
    expect(document.creasePattern.inlineSimulations).toEqual([]);
  });

  it('migrates v2 files with no images to an empty image layer', () => {
    const file = createNativeCreasePatternProjectFile({
      title: 'Legacy CP',
      filename: 'legacy.osf',
      path: '/tmp/legacy.osf',
      document: cpDocument(),
      source: null,
      foldProjection: null,
      foldArtifacts: null,
      creaseColorMode: 'mvf',
      selection: emptyOristudioCpSelection(),
      viewport: DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
      foldedFigures: [],
      activeFoldedFigureId: null,
      lineage: importedCpLineage(),
      appVersion: '0.1.1',
      now,
    });
    const legacy = asLegacyFile(JSON.parse(serializeNativeProjectFile(file)), 2);
    delete legacy.workspace.documents[0].creasePattern.images;

    const parsed = parseNativeProjectFile(JSON.stringify(legacy));
    const document = parsed.workspace.creasePattern;
    if (!document) throw new Error('expected CP document');
    expect(document.creasePattern.images).toEqual([]);
  });

  it('drops malformed image entries without failing the load', () => {
    const file = createNativeCreasePatternProjectFile({
      title: 'CP',
      filename: 'img.osf',
      path: null,
      document: cpDocument(),
      source: null,
      foldProjection: null,
      foldArtifacts: null,
      creaseColorMode: 'mvf',
      selection: emptyOristudioCpSelection(),
      viewport: DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
      foldedFigures: [],
      activeFoldedFigureId: null,
      lineage: importedCpLineage(),
      appVersion: '0.1.1',
      now,
    });
    const raw = JSON.parse(serializeNativeProjectFile(file));
    raw.workspace.creasePattern.creasePattern.images = [
      { id: 'bad', src: '' }, // empty src → dropped
      {
        id: 'good',
        src: 'data:image/png;base64,AAAA',
        naturalWidth: 10,
        naturalHeight: 10,
        center: { x: 0, y: 0 },
        width: 1,
        height: 1,
      },
    ];

    const parsed = parseNativeProjectFile(JSON.stringify(raw));
    const document = parsed.workspace.creasePattern;
    if (!document) throw new Error('expected CP document');
    expect(document.creasePattern.images).toHaveLength(1);
    expect(document.creasePattern.images?.[0]?.id).toBe('good');
  });

  it('preserves file- and document-level extension bags on save (forward-compat)', () => {
    const file = createNativeProjectFile({
      workspaceTitle: 'CP',
      filename: 'ext.osf',
      path: null,
      designs: [],
      creasePattern: {
        title: 'CP',
        document: cpDocument(),
        source: null,
        foldProjection: null,
        foldArtifacts: null,
        creaseColorMode: 'mvf',
        selection: emptyOristudioCpSelection(),
        viewport: DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
        foldedFigures: [],
        activeFoldedFigureId: null,
        lineage: importedCpLineage(),
        images: [],
        extensions: { futureDocFeature: { a: 1 } },
      },
      extensions: { futureFileFeature: 'keep-me' },
      appVersion: '0.1.1',
      now,
    });

    const parsed = parseNativeProjectFile(serializeNativeProjectFile(file));
    expect(parsed.extensions).toEqual({ futureFileFeature: 'keep-me' });
    expect(parsed.workspace.creasePattern?.extensions).toEqual({ futureDocFeature: { a: 1 } });
  });
});

describe('a crease-pattern-only save', () => {
  const cpInput = (extra: Record<string, unknown> = {}) => ({
    title: 'CP',
    filename: 'cp.osf',
    path: null,
    document: { title: 'CP', lines: [], vertices: [] } as never,
    source: null,
    foldProjection: null,
    foldArtifacts: null,
    creaseColorMode: 'mvf' as const,
    selection: { lines: [], vertices: [] } as never,
    viewport: {} as never,
    foldedFigures: [],
    activeFoldedFigureId: null,
    lineage: { kind: 'blank' as const, manualEditCount: 0, stale: false },
    appVersion: '0.0.0',
    ...extra,
  });

  it('carries designs of a kind this build cannot read', () => {
    // "This file holds no designs" and "this file holds designs I cannot parse"
    // are different claims. Writing the second as the first deletes a user's
    // work on a round trip through an older build.
    const unknown = [{ id: 'design-9', title: 'From the future', payload: { kind: 'origamizer' } }];

    const file = createNativeCreasePatternProjectFile(cpInput({ unknownDesigns: unknown }));

    expect(file.workspace.designs).toEqual([]);
    expect(file.workspace.unknownDesigns).toEqual(unknown);
  });

  it('raises the reader bar when it carries one', () => {
    const file = createNativeCreasePatternProjectFile(
      cpInput({ unknownDesigns: [{ id: 'design-9' }] })
    );
    expect(file.minimumReaderSchemaVersion).toBe(8);
  });

  it('stays openable by older builds when it carries none', () => {
    expect(createNativeCreasePatternProjectFile(cpInput()).minimumReaderSchemaVersion).toBe(1);
  });

  it('carries the file-level extension bag forward', () => {
    const file = createNativeCreasePatternProjectFile(
      cpInput({ fileExtensions: { futureThing: { a: 1 } } })
    );
    expect(file.extensions).toEqual({ futureThing: { a: 1 } });
  });

  it('writes the diagrams and asks for reader 10 when there are any', () => {
    const diagram = { formatVersion: 1, id: 'diagram-1', steps: [] };
    const file = createNativeCreasePatternProjectFile(cpInput({ diagrams: [diagram] }));
    expect(file.workspace.diagrams).toEqual([diagram]);
    expect(file.schemaVersion).toBe(8);
    expect(file.minimumReaderSchemaVersion).toBe(10);
    // Absent rather than empty: a file without a diagram is written as before.
    expect('diagrams' in createNativeCreasePatternProjectFile(cpInput()).workspace).toBe(false);
    expect(
      'diagrams' in createNativeCreasePatternProjectFile(cpInput({ diagrams: [] })).workspace
    ).toBe(false);
  });

  it('writes the diagrams where the diagram always was, after the carried designs', () => {
    const file = createNativeCreasePatternProjectFile(
      cpInput({ diagrams: [{ formatVersion: 1 }] })
    );
    expect(Object.keys(JSON.parse(serializeNativeProjectFile(file)).workspace)).toEqual([
      'id',
      'title',
      'activeDocumentId',
      'designs',
      'creasePattern',
      'unknownDesigns',
      'diagrams',
      'viewState',
    ]);
  });
});

describe('a project holding a diagram', () => {
  const diagram = {
    formatVersion: 1,
    id: 'diagram-1',
    title: 'Crane',
    steps: [{ id: 'step-1', text: 'Fold in half' }],
    futureField: { kept: true },
  };
  const second = { formatVersion: 1, id: 'diagram-2', title: 'Frog', steps: [] };

  const designOnly = (extra: Record<string, unknown> = {}) =>
    createNativeProjectFile({
      workspaceTitle: 'Crane',
      filename: 'crane.osf',
      path: null,
      designs: [],
      appVersion: '0.0.0',
      now,
      ...extra,
    });

  it('round-trips the diagrams verbatim and in order through the design writer and the reader', () => {
    const parsed = parseNativeProjectFile(
      serializeNativeProjectFile(designOnly({ diagrams: [diagram, second] }))
    );
    expect(parsed.workspace.diagrams).toEqual([diagram, second]);
    expect(parsed.minimumReaderSchemaVersion).toBe(10);
  });

  it('writes the diagrams where the diagram always was, and reads them back to the same place', () => {
    const written = serializeNativeProjectFile(designOnly({ diagrams: [diagram] }));
    const order = [
      'id',
      'title',
      'activeDocumentId',
      'designs',
      'creasePattern',
      'unknownDesigns',
      'diagrams',
      'viewState',
    ];
    expect(Object.keys(JSON.parse(written).workspace)).toEqual(order);
    // So opening a file and saving it again writes the same bytes.
    expect(serializeNativeProjectFile(parseNativeProjectFile(written))).toBe(written);
  });

  it('writes a project without a diagram exactly as before diagrams existed', () => {
    expect(serializeNativeProjectFile(designOnly({}))).not.toMatch(/"diagram/);
    expect(serializeNativeProjectFile(designOnly({ diagrams: [] }))).not.toMatch(/"diagram/);
  });

  it('keeps reader 1 for a file without a diagram', () => {
    const parsed = parseNativeProjectFile(serializeNativeProjectFile(designOnly()));
    expect(parsed.workspace.diagrams).toEqual([]);
    expect(parsed.minimumReaderSchemaVersion).toBe(1);
  });

  it('reads an entry that is not an object as no diagram, and keeps the rest', () => {
    const file = JSON.parse(serializeNativeProjectFile(designOnly({ diagrams: [diagram] })));
    file.workspace.diagrams = [['not', 'a', 'diagram'], diagram, null, second];
    expect(parseNativeProjectFile(JSON.stringify(file)).workspace.diagrams).toEqual([
      diagram,
      second,
    ]);
    file.workspace.diagrams = { not: 'a list' };
    expect(parseNativeProjectFile(JSON.stringify(file)).workspace.diagrams).toEqual([]);
  });

  describe('saved before the list, with its one diagram under workspace.diagram (reader 9)', () => {
    const beforeTheList = () => {
      const file = JSON.parse(serializeNativeProjectFile(designOnly({ diagrams: [diagram] })));
      delete file.workspace.diagrams;
      file.workspace.diagram = diagram;
      file.minimumReaderSchemaVersion = 9;
      return file;
    };

    it('reads it as a list of one', () => {
      expect(parseNativeProjectFile(JSON.stringify(beforeTheList())).workspace.diagrams).toEqual([
        diagram,
      ]);
    });

    it('is written back as the list, asking for reader 10', () => {
      const parsed = parseNativeProjectFile(JSON.stringify(beforeTheList()));
      const written = JSON.parse(
        serializeNativeProjectFile(designOnly({ diagrams: parsed.workspace.diagrams }))
      );
      expect(written.workspace.diagrams).toEqual([diagram]);
      expect('diagram' in written.workspace).toBe(false);
      expect(written.minimumReaderSchemaVersion).toBe(10);
    });

    it('reads a diagram that is not an object as no diagram', () => {
      const file = beforeTheList();
      file.workspace.diagram = ['not', 'a', 'diagram'];
      expect(parseNativeProjectFile(JSON.stringify(file)).workspace.diagrams).toEqual([]);
    });

    it('takes the list when a file holds both', () => {
      const file = beforeTheList();
      file.workspace.diagrams = [second];
      expect(parseNativeProjectFile(JSON.stringify(file)).workspace.diagrams).toEqual([second]);
    });
  });

  it('is stamped past every reader that predates the list', () => {
    // Builds before diagrams read schema 8, and builds with one diagram reader
    // 9; each refuses a file whose bar is above its own. That check is theirs
    // and cannot run here, so this states the stamp it reads.
    const file = JSON.parse(serializeNativeProjectFile(designOnly({ diagrams: [diagram] })));
    expect(file.minimumReaderSchemaVersion).toBeGreaterThan(9);
  });

  it('is refused, with a reason the user can act on, by a reader below its bar', () => {
    // The same refusal an older build makes, run against this build's reader by
    // raising the bar past it.
    const file = JSON.parse(serializeNativeProjectFile(designOnly({ diagrams: [diagram] })));
    file.minimumReaderSchemaVersion = NATIVE_PROJECT_READER_VERSION + 1;
    let thrown: unknown;
    try {
      parseNativeProjectFile(JSON.stringify(file));
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(ProjectFileFormatError);
    expect((thrown as ProjectFileFormatError).code).toBe('project_file_too_new');
  });

  it('reads a legacy file as having no diagram', () => {
    const tree = createNativeTreeProjectFile({
      title: 'Tree',
      filename: 'tree.osf',
      path: null,
      tmd5Text: 'tmd5',
      appVersion: '0.0.0',
      now,
    });
    const legacy = asLegacyFile(JSON.parse(serializeNativeProjectFile(tree)), 7);
    expect(parseNativeProjectFile(JSON.stringify(legacy)).workspace.diagrams).toEqual([]);
  });
});

describe('a project holding fold sequences', () => {
  // Carried, not interpreted: what the Fold document module writes, a key it
  // does not know included.
  const foldSequences = [
    {
      formatVersion: 1,
      id: 'fold-1',
      title: 'Crane',
      paper: { shape: { kind: 'square' }, startSide: 'front' },
      steps: [{ id: 'fstep-1', parent: null, op: { kind: 'turn', axis: 'vertical' } }],
      futureField: { kept: true },
    },
  ];
  // Fold's reader state rides in `workspace.viewState`, outside the document (plan D6).
  const workspaceViewState = {
    fold: { v: 1, sequenceId: 'fold-1', cursor: 'fstep-1', activeChild: {} },
  };
  const diagrams = [{ formatVersion: 1, id: 'diagram-1', steps: [] }];

  /**
   * The reader of v0.6.0, the build that brought the list of diagrams: it
   * reads `workspace.diagrams` and knows no `foldSequences`.
   */
  const DIAGRAMS_BUILD_READER = 10;

  /** Whether a build whose reader is `reader` refuses a file, by the check `parseNativeProjectFile` runs. */
  const refusedBy = (reader: number, file: { minimumReaderSchemaVersion: number }) =>
    file.minimumReaderSchemaVersion > reader;

  const designOnly = (extra: Record<string, unknown> = {}) =>
    createNativeProjectFile({
      workspaceTitle: 'Crane',
      filename: 'crane.osf',
      path: null,
      designs: [],
      appVersion: '0.0.0',
      now,
      ...extra,
    });

  const cpOnly = (extra: Record<string, unknown> = {}) =>
    createNativeCreasePatternProjectFile({
      title: 'CP',
      filename: 'cp.osf',
      path: null,
      document: cpDocument(),
      source: null,
      foldProjection: null,
      foldArtifacts: null,
      creaseColorMode: 'mvf',
      selection: emptyOristudioCpSelection(),
      viewport: DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
      foldedFigures: [],
      activeFoldedFigureId: null,
      lineage: importedCpLineage(),
      appVersion: '0.0.0',
      now,
      ...extra,
    });

  it('round-trips the sequences and the reader state verbatim, and asks for reader 11', () => {
    const parsed = parseNativeProjectFile(
      serializeNativeProjectFile(designOnly({ foldSequences, workspaceViewState }))
    );
    expect(parsed.workspace.foldSequences).toEqual(foldSequences);
    expect(parsed.workspace.viewState).toEqual(workspaceViewState);
    expect(parsed.schemaVersion).toBe(8);
    expect(parsed.minimumReaderSchemaVersion).toBe(11);
  });

  it('writes them after the diagrams, and reads them back to the same place, byte for byte', () => {
    const written = serializeNativeProjectFile(
      designOnly({ diagrams, foldSequences, workspaceViewState })
    );
    const order = [
      'id',
      'title',
      'activeDocumentId',
      'designs',
      'creasePattern',
      'unknownDesigns',
      'diagrams',
      'foldSequences',
      'viewState',
    ];
    expect(Object.keys(JSON.parse(written).workspace)).toEqual(order);
    expect(serializeNativeProjectFile(parseNativeProjectFile(written))).toBe(written);
  });

  it('writes them, and asks for reader 11, from a crease-pattern save too', () => {
    const file = cpOnly({ foldSequences, workspaceViewState });
    expect(file.workspace.foldSequences).toEqual(foldSequences);
    expect(file.workspace.viewState).toEqual(workspaceViewState);
    expect(file.minimumReaderSchemaVersion).toBe(11);
  });

  it('writes a project without sequences exactly as before Fold existed', () => {
    for (const file of [
      designOnly(),
      designOnly({ foldSequences: null }),
      designOnly({ foldSequences: [] }),
      cpOnly(),
    ]) {
      const written = serializeNativeProjectFile(file);
      expect(written).not.toMatch(/"foldSequences"/);
      expect(JSON.parse(written).workspace.viewState).toEqual({});
    }
    // And a file read with none is written again without the key the reader set to none.
    const parsed = parseNativeProjectFile(serializeNativeProjectFile(designOnly({ diagrams })));
    expect(parsed.workspace.foldSequences).toBeNull();
    expect(serializeNativeProjectFile(parsed)).not.toMatch(/"foldSequences"/);
  });

  it('asks for the highest reader any document it holds needs', () => {
    expect(designOnly({ diagrams }).minimumReaderSchemaVersion).toBe(10);
    expect(designOnly({ diagrams, foldSequences }).minimumReaderSchemaVersion).toBe(11);
    expect(designOnly().minimumReaderSchemaVersion).toBe(1);
  });

  it('keeps reader 10 for a file holding diagrams only, read and written again', () => {
    const parsed = parseNativeProjectFile(serializeNativeProjectFile(designOnly({ diagrams })));
    expect(parsed.minimumReaderSchemaVersion).toBe(10);
    expect(JSON.parse(serializeNativeProjectFile(parsed)).minimumReaderSchemaVersion).toBe(10);
    // v0.6.0 opens it, as it opened every diagram file it wrote.
    expect(refusedBy(DIAGRAMS_BUILD_READER, parsed)).toBe(false);
  });

  it('asks for reader 11 for diagrams and fold sequences together, read and written again', () => {
    const parsed = parseNativeProjectFile(
      serializeNativeProjectFile(designOnly({ diagrams, foldSequences }))
    );
    expect(parsed.workspace.diagrams).toEqual(diagrams);
    expect(parsed.workspace.foldSequences).toEqual(foldSequences);
    expect(parsed.minimumReaderSchemaVersion).toBe(11);
    expect(JSON.parse(serializeNativeProjectFile(parsed)).minimumReaderSchemaVersion).toBe(11);
  });

  it('opens a development build’s file stamped 10 with its sequences, and stamps it 11 on its next save', () => {
    // Before fold sequences had a reader of their own, a development build
    // wrote them under reader 10, the diagrams' — which v0.6.0 would open,
    // and then drop the sequences on its next save.
    const file = JSON.parse(
      serializeNativeProjectFile(designOnly({ diagrams, foldSequences, workspaceViewState }))
    );
    file.minimumReaderSchemaVersion = 10;
    const parsed = parseNativeProjectFile(JSON.stringify(file));
    expect(parsed.workspace.foldSequences).toEqual(foldSequences);
    expect(parsed.workspace.diagrams).toEqual(diagrams);
    expect(parsed.workspace.viewState).toEqual(workspaceViewState);
    // Saved again, as a save writes it: from what was read.
    const resaved = designOnly({
      diagrams: parsed.workspace.diagrams,
      foldSequences: parsed.workspace.foldSequences,
      workspaceViewState: parsed.workspace.viewState,
    });
    expect(resaved.minimumReaderSchemaVersion).toBe(11);
    expect(JSON.parse(serializeNativeProjectFile(parsed)).minimumReaderSchemaVersion).toBe(11);
  });

  it('reads anything but a list of objects as no sequences', () => {
    for (const value of [{ id: 'fold-1' }, 'fold', [], ['not', 'a', 'sequence']]) {
      const file = JSON.parse(serializeNativeProjectFile(designOnly({ foldSequences })));
      file.workspace.foldSequences = value;
      expect(
        parseNativeProjectFile(JSON.stringify(file)).workspace.foldSequences,
        JSON.stringify(value)
      ).toBeNull();
    }
  });

  it('is refused by a reader that predates fold sequences, rather than opened and its sequences dropped', () => {
    // v0.6.0 refuses a file whose bar is above its own reader, 10: that check
    // is its own and cannot run here, so this runs the same comparison on the
    // stamp it reads. Opened, it would drop `foldSequences` — a key it does
    // not know — on its next save.
    const file = JSON.parse(serializeNativeProjectFile(designOnly({ diagrams, foldSequences })));
    expect(file.minimumReaderSchemaVersion).toBe(11);
    expect(refusedBy(DIAGRAMS_BUILD_READER, file)).toBe(true);
    // The same refusal, run against this build's reader by raising the bar past it.
    file.minimumReaderSchemaVersion = NATIVE_PROJECT_READER_VERSION + 1;
    let thrown: unknown;
    try {
      parseNativeProjectFile(JSON.stringify(file));
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(ProjectFileFormatError);
    expect((thrown as ProjectFileFormatError).code).toBe('project_file_too_new');
  });

  it('is read by this build, whose reader is at least every project document’s', () => {
    expect(NATIVE_PROJECT_READER_VERSION).toBeGreaterThanOrEqual(11);
    expect(() =>
      parseNativeProjectFile(serializeNativeProjectFile(designOnly({ foldSequences })))
    ).not.toThrow();
  });
});

describe('a crease pattern’s layer orders', () => {
  /** A flat figure, a 3D one, and a bag holding two keys of other builds' features. */
  function cpInput(
    foldedFigures: OristudioCpFoldedFigureEntry[] = [foldedFigure(), folded3dFigure()],
    extensions: Record<string, unknown> = { futureDocFeature: { a: 1 }, 'zeta.other': [1, 2] }
  ) {
    return {
      title: 'Layer orders',
      filename: 'layers.osf',
      path: null,
      document: cpDocument(),
      source: null,
      foldProjection: null,
      foldArtifacts: null,
      creaseColorMode: 'mvf' as const,
      selection: emptyOristudioCpSelection(),
      viewport: DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
      foldedFigures,
      activeFoldedFigureId: null,
      lineage: importedCpLineage(),
      extensions,
      fileExtensions: { futureFileFeature: 'keep-me' },
      appVersion: '0.1.1',
      now,
    };
  }

  interface OpenOptions {
    /** As a build that knows no layer orders or spreads opens it: the bag held as it came, nothing attached. */
    older?: boolean;
  }

  /**
   * What a build installs from a saved crease pattern: its figures and its
   * bag, as the store holds them — layer orders linked, then spreads
   * (`nativeCpEditorState`).
   */
  function opened(text: string, { older = false }: OpenOptions = {}) {
    const parsed = parseNativeProjectFile(text);
    const document = parsed.workspace.creasePattern;
    if (!document) throw new Error('expected CP document');
    const layerOrders = linkFoldedFigureLayerOrders(
      document.extensions,
      document.viewState.foldedFigures
    );
    const installed = older
      ? { figures: document.viewState.foldedFigures, extensions: document.extensions }
      : linkFoldedFigureSpreads(layerOrders.extensions, layerOrders.figures);
    return { parsed, document, ...installed };
  }

  /**
   * Open a saved crease pattern and save it again, as the store does: the
   * figures and the bag installed, then handed back to the writer — after
   * `edit`, what the user did to the figures in between.
   */
  function resaved(
    text: string,
    options: OpenOptions = {},
    edit: (figures: OristudioCpFoldedFigureEntry[]) => OristudioCpFoldedFigureEntry[] = (figures) =>
      figures
  ): string {
    const { parsed, document, figures, extensions } = opened(text, options);
    return serializeNativeProjectFile(
      createNativeCreasePatternProjectFile({
        ...cpInput(edit(figures), extensions),
        selection: document.viewState.selection,
        viewport: document.viewState.viewport,
        camera: document.viewState.camera,
        activeFoldedFigureId: document.viewState.activeFoldedFigureId,
        referencesReaderState: document.viewState.references,
        fileExtensions: parsed.extensions,
      })
    );
  }

  const RECORD: LayerOrderRecord = {
    faces: [
      { at: [0.25, 0.75], area: 0.125 },
      { at: [0.6, 0.4], area: 0.25 },
    ],
    constraints: [[0, 1, 1]],
    order: [[1, 0, -1]],
  };

  const RECORD_JSON =
    '{"v":1,"faces":[{"at":[0.25,0.75],"area":0.125},{"at":[0.6,0.4],"area":0.25}],"constraints":[[0,1,1]],"order":[[1,0,-1]]}';

  /** A flat figure shown in an order the dialog gave, holding the record it was given. */
  function constrained(
    entry: OristudioCpFoldedFigureEntry = foldedFigure()
  ): OristudioCpFoldedFigureEntry {
    const held = foldedFigureLayerOrder(RECORD);
    if (!held.ok) throw new Error(held.reason);
    return {
      ...entry,
      snapshot: { ...entry.snapshot!, shown_order: 'given' },
      layerOrder: held.layerOrder,
    };
  }

  /** The crease pattern's bag as written. */
  function bagOf(text: string): Record<string, unknown> {
    return JSON.parse(text).workspace.creasePattern.extensions;
  }

  /** The figures as written. */
  function figuresOf(text: string): Record<string, unknown>[] {
    return JSON.parse(text).workspace.creasePattern.viewState.foldedFigures;
  }

  // Both fixtures are this writer's output from before layer orders existed,
  // written by the commit that added these tests, ahead of the feature: a
  // project with no record keeps those bytes, saved fresh or reopened and
  // saved again. The second differs from the first only in the order the
  // reader names a figure's fields.
  const SAVED_BEFORE_LAYER_ORDERS = './__fixtures__/layerOrderZeroBytes.osf';
  const RESAVED_BEFORE_LAYER_ORDERS = './__fixtures__/layerOrderZeroBytesResaved.osf';

  it('writes a project with no record exactly as before layer orders existed', async () => {
    const text = serializeNativeProjectFile(createNativeCreasePatternProjectFile(cpInput()));
    await expect(text).toMatchFileSnapshot(SAVED_BEFORE_LAYER_ORDERS);
  });

  it('opens and saves a project with no record, foreign keys in its bag, to the same bytes as before', async () => {
    const text = resaved(
      serializeNativeProjectFile(createNativeCreasePatternProjectFile(cpInput()))
    );
    await expect(text).toMatchFileSnapshot(RESAVED_BEFORE_LAYER_ORDERS);
    expect(resaved(text)).toBe(text);
  });

  it('saves a record in the bag under its figure’s id, and attaches it back to the figure on open', () => {
    const figure = constrained();
    const text = serializeNativeProjectFile(
      createNativeCreasePatternProjectFile(cpInput([figure, folded3dFigure()]))
    );

    expect(bagOf(text)).toEqual({
      futureDocFeature: { a: 1 },
      'zeta.other': [1, 2],
      [FOLDED_FIGURE_LAYER_ORDERS_KEY]: {
        figures: {
          'generated-1': {
            figureKey: foldedFigureLayerOrderKey(figure),
            refoldKey: foldedFigureRefoldKey(figure),
            record: RECORD_JSON,
          },
        },
      },
    });
    expect(figuresOf(text)[0]!.snapshot).toMatchObject({ shown_order: 'given' });

    const { figures } = opened(text);
    expect(figures[0]!.layerOrder).toEqual(figure.layerOrder);
    expect(figures[1]!.layerOrder).toBeUndefined();
    // Opened and saved again, the bytes stay; the first save only settles the figure's field order.
    const again = resaved(text);
    expect(bagOf(again)).toEqual(bagOf(text));
    expect(resaved(again)).toBe(again);
  });

  it('writes a record at the budget as one string, about its own size, and reads it back', () => {
    const held = foldedFigureLayerOrder(layerOrderRecordOfSize(LAYER_ORDER_RECORD_MAX_BYTES));
    if (!held.ok) throw new Error(held.reason);
    const figure = { ...constrained(), layerOrder: held.layerOrder };
    const plain = serializeNativeProjectFile(
      createNativeCreasePatternProjectFile(cpInput([foldedFigure()]))
    );
    const text = serializeNativeProjectFile(
      createNativeCreasePatternProjectFile(cpInput([figure]))
    );
    // The record's bytes and a backslash before each of its quotes: never a line per number.
    expect(text.length - plain.length).toBeGreaterThan(LAYER_ORDER_RECORD_MAX_BYTES);
    expect(text.length - plain.length).toBeLessThan(LAYER_ORDER_RECORD_MAX_BYTES * 1.2);
    expect(opened(text).figures[0]!.layerOrder).toEqual(held.layerOrder);
  });

  // The four zero-bytes rules (layer-order plan, approach 6); the fourth is the Diagram's.
  describe('with no layer order, nothing is written', () => {
    it('1: never on a figure, whether its record is set or not', () => {
      const text = serializeNativeProjectFile(
        createNativeCreasePatternProjectFile(
          cpInput([
            constrained(),
            { ...foldedFigure(), id: 'generated-2', layerOrder: null },
            folded3dFigure(),
          ])
        )
      );
      expect(figuresOf(text).filter((entry) => 'layerOrder' in entry)).toEqual([]);
    });

    it('2: no key in the bag when no figure has a record', () => {
      const unset = { ...foldedFigure(), layerOrder: null };
      const text = serializeNativeProjectFile(
        createNativeCreasePatternProjectFile(cpInput([unset, folded3dFigure()]))
      );
      expect(Object.keys(bagOf(text))).toEqual(['futureDocFeature', 'zeta.other']);
      // Nor once the last record is removed from a project that had one.
      const removed = resaved(
        serializeNativeProjectFile(createNativeCreasePatternProjectFile(cpInput([constrained()]))),
        {},
        (figures) => figures.map((entry) => ({ ...entry, layerOrder: null }))
      );
      expect(Object.keys(bagOf(removed))).toEqual(['futureDocFeature', 'zeta.other']);
    });

    it('3: no `shown_order` on a figure whose order was searched', () => {
      const text = serializeNativeProjectFile(createNativeCreasePatternProjectFile(cpInput()));
      expect(figuresOf(text)[0]!.snapshot).not.toHaveProperty('shown_order');
      expect(opened(text).figures[0]!.snapshot).not.toHaveProperty('shown_order');
    });
  });

  describe('through a build that knows no layer orders', () => {
    const text = () =>
      serializeNativeProjectFile(
        createNativeCreasePatternProjectFile(cpInput([constrained(), folded3dFigure()]))
      );

    it('is carried in the bag as it came, and attaches again here', () => {
      const older = resaved(text(), { older: true });
      expect(JSON.stringify(bagOf(older))).toBe(JSON.stringify(bagOf(text())));
      // Its figure kept its snapshot, `shown_order` and all, as an older reader does.
      expect(opened(older).figures[0]!.layerOrder).toEqual(constrained().layerOrder);
    });

    it('is detached, never dropped, once that build edits the creases and folds the figure again', () => {
      // An older build refolds after an edit: the creases' fingerprint is another, and the
      // snapshot its own, with no `shown_order`; the id, title, placement and region stay.
      const refolded = resaved(text(), { older: true }, (figures) =>
        figures.map((entry) =>
          entry.snapshot
            ? { ...entry, snapshot: foldedFigure().snapshot, sourceFingerprint: 'cs1:edited' }
            : entry
        )
      );
      const here = opened(refolded);
      expect(here.figures[0]!.layerOrder).toBeUndefined();
      const detached = detachedFoldedFigureLayerOrders(here.extensions);
      const refoldKey = foldedFigureRefoldKey(constrained());
      expect(detached).toEqual([
        { figureId: 'generated-1', reason: 'order-not-given', refoldKey, record: RECORD_JSON },
      ]);
      // Shown on its figure for review, recognised by what its refold kept, never as its own.
      expect(here.figures[0]!.detachedLayerOrder).toEqual({ record: RECORD, json: RECORD_JSON });
      expect(figuresOf(resaved(refolded))[0]).not.toHaveProperty('detachedLayerOrder');
      // And saved here, it is still there.
      expect(detachedFoldedFigureLayerOrders(opened(resaved(refolded)).extensions)).toEqual(
        detached
      );
    });

    it('does not attach to a new figure that took its id', () => {
      // The figure deleted and the same creases folded again, on the reused id:
      // the same source and the same case, and only the snapshot to tell them apart.
      const reused = resaved(text(), { older: true }, () => [
        { ...foldedFigure(), title: 'Folded model 1 again' },
      ]);
      const here = opened(reused);
      expect(foldedFigureLayerOrderKey(here.figures[0]!)).toBe(
        foldedFigureLayerOrderKey(constrained())
      );
      expect(here.figures[0]!.layerOrder).toBeUndefined();
      // Nor is it shown on this one, titled apart, so another refold key. (One with the old
      // title, placement and region is, display only: the older build's blind spot.)
      expect(here.figures[0]!.detachedLayerOrder).toBeUndefined();
      expect(detachedFoldedFigureLayerOrders(here.extensions)).toMatchObject([
        { figureId: 'generated-1', reason: 'order-not-given' },
      ]);
    });
  });

  // Spreads are saved in the same bag, by the same rules
  // (`implementation-plans/spread-and-layer-order-in-edit-export-share.md`).
  describe('and its folded figures’ spreads', () => {
    /** A small paper scene of the kernel's shape: one square face. */
    function paperScene(): OristudioCpFoldedPaperScene {
      const square = [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 1 },
      ];
      return {
        schema_version: 3,
        flipped: false,
        sheet: 1,
        faces: [{ outline: square, points: [0, 1, 2], front_up: true, edges: [] }],
        subfaces: [{ polygon: square, faces_top_to_bottom: [0] }],
        aux_lines: [],
        sheet_points: square,
      };
    }

    /** A flat figure spread as `spread` says, holding the scene a reopened figure draws it from. */
    function spreadFigure(
      spread: LayerSpreadOptions = DEFAULT_CONNECTED_SPREAD
    ): OristudioCpFoldedFigureEntry {
      return { ...foldedFigure(), spread: { kind: 'record', spread }, spreadScene: paperScene() };
    }

    it('writes a project with no spread exactly as before spreads existed, fresh and reopened', async () => {
      const unset = [
        { ...foldedFigure(), spread: null, spreadScene: null },
        { ...folded3dFigure(), spread: null },
      ];
      const text = serializeNativeProjectFile(createNativeCreasePatternProjectFile(cpInput(unset)));
      await expect(text).toMatchFileSnapshot(SAVED_BEFORE_LAYER_ORDERS);
      await expect(resaved(text)).toMatchFileSnapshot(RESAVED_BEFORE_LAYER_ORDERS);
      expect(Object.keys(bagOf(text))).toEqual(['futureDocFeature', 'zeta.other']);
    });

    it('never writes a spread or its scene on a figure', () => {
      const text = serializeNativeProjectFile(
        createNativeCreasePatternProjectFile(cpInput([spreadFigure(), folded3dFigure()]))
      );
      expect(
        figuresOf(text).filter((entry) => 'spread' in entry || 'spreadScene' in entry)
      ).toEqual([]);
    });

    it.each<[string, LayerSpreadOptions]>([
      ['Default', DEFAULT_CONNECTED_SPREAD],
      ['Affine', DEFAULT_AFFINE_SPREAD],
      ['Depth', DEFAULT_DEPTH_SPREAD],
    ])(
      'saves a %s spread with its scene in the bag, and attaches both back on open',
      (_kind, spread) => {
        const figure = spreadFigure(spread);
        const text = serializeNativeProjectFile(
          createNativeCreasePatternProjectFile(cpInput([figure, folded3dFigure()]))
        );
        expect(bagOf(text)).toEqual({
          futureDocFeature: { a: 1 },
          'zeta.other': [1, 2],
          [FOLDED_FIGURE_SPREADS_KEY]: {
            figures: {
              'generated-1': {
                figureKey: foldedFigureSpreadFigureKey(figure),
                refoldKey: foldedFigureRefoldKey(figure),
                spread: writeLayerSpread(spread),
                scene: JSON.stringify(paperScene()),
              },
            },
          },
        });
        const { figures } = opened(text);
        expect(figures[0]!.spread).toEqual({ kind: 'record', spread });
        expect(figures[0]!.spreadScene).toEqual(paperScene());
        expect(figures[1]!.spread).toBeUndefined();
        const again = resaved(text);
        expect(bagOf(again)).toEqual(bagOf(text));
        expect(resaved(again)).toBe(again);
      }
    );

    it('carries a newer build’s spread back as it came', () => {
      const newer = {
        figureKey: foldedFigureSpreadFigureKey(foldedFigure()),
        refoldKey: foldedFigureRefoldKey(foldedFigure()),
        spread: { kind: 'radial', version: 2, amount: 0.4 },
      };
      const text = serializeNativeProjectFile(
        createNativeCreasePatternProjectFile(
          cpInput([foldedFigure()], {
            [FOLDED_FIGURE_SPREADS_KEY]: { figures: { 'generated-1': newer } },
          })
        )
      );
      const { figures } = opened(text);
      expect(figures[0]!.spread).toEqual({ kind: 'newer', saved: newer });
      expect(bagOf(resaved(text))[FOLDED_FIGURE_SPREADS_KEY]).toEqual({
        figures: { 'generated-1': newer },
      });
    });

    it('drops a damaged spread', () => {
      const damaged = {
        figureKey: 'fs1:x',
        refoldKey: foldedFigureRefoldKey(foldedFigure()),
        spread: { kind: 'depth' },
      };
      const text = serializeNativeProjectFile(
        createNativeCreasePatternProjectFile(
          cpInput([foldedFigure()], {
            [FOLDED_FIGURE_SPREADS_KEY]: { figures: { 'generated-1': damaged } },
          })
        )
      );
      expect(opened(text).figures[0]!.spread).toBeUndefined();
      expect(bagOf(resaved(text))).not.toHaveProperty(FOLDED_FIGURE_SPREADS_KEY);
    });

    describe('through a build that knows no spreads', () => {
      const text = () =>
        serializeNativeProjectFile(
          createNativeCreasePatternProjectFile(cpInput([spreadFigure(), folded3dFigure()]))
        );

      it('is carried in the bag as it came, and attaches again here, scene and all', () => {
        const older = resaved(text(), { older: true });
        expect(JSON.stringify(bagOf(older))).toBe(JSON.stringify(bagOf(text())));
        expect(opened(older).figures[0]!.spread).toEqual(spreadFigure().spread);
        expect(opened(older).figures[0]!.spreadScene).toEqual(paperScene());
      });

      it('keeps the spread once that build edits the creases and folds the figure again, but not the scene', () => {
        const refolded = resaved(text(), { older: true }, (figures) =>
          figures.map((entry) =>
            entry.snapshot ? { ...entry, sourceFingerprint: 'cs1:edited' } : entry
          )
        );
        const here = opened(refolded);
        expect(here.figures[0]!.spread).toEqual(spreadFigure().spread);
        expect(here.figures[0]!.spreadScene).toBeUndefined();
      });

      it('does not attach to a new figure that took its id', () => {
        const reused = resaved(text(), { older: true }, () => [
          { ...foldedFigure(), title: 'Folded model 1 again', sourceFingerprint: 'cs1:other' },
        ]);
        const here = opened(reused);
        expect(here.figures[0]!.spread).toBeUndefined();
        // Never dropped: written back as it came.
        expect(bagOf(resaved(reused))[FOLDED_FIGURE_SPREADS_KEY]).toEqual(
          bagOf(text())[FOLDED_FIGURE_SPREADS_KEY]
        );
      });
    });
  });
});

describe('a crease pattern’s held faces', () => {
  const SPOT: HeldSpotEntry = {
    kind: 'spot',
    spot: {
      region: {
        boundary: [
          [
            { x: 0, y: 0 },
            { x: 1, y: 0 },
            { x: 1, y: 1 },
            { x: 0, y: 1 },
          ],
        ],
        bounds: { minX: 0, minY: 0, maxX: 1, maxY: 1 },
        segmentIdHint: 0,
      },
      fingerprint: 'rc1:0123456789abcdef',
      at: { x: 0.25, y: 0.375 },
    },
  };

  function input(
    foldedFigures: OristudioCpFoldedFigureEntry[],
    heldSpots: readonly HeldSpotEntry[] | undefined,
    extensions: Record<string, unknown> = { futureDocFeature: { a: 1 }, 'zeta.other': [1, 2] }
  ) {
    return {
      title: 'Layer orders',
      filename: 'layers.osf',
      path: null,
      document: cpDocument(),
      source: null,
      foldProjection: null,
      foldArtifacts: null,
      creaseColorMode: 'mvf' as const,
      selection: emptyOristudioCpSelection(),
      viewport: DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
      foldedFigures,
      activeFoldedFigureId: null,
      lineage: importedCpLineage(),
      extensions,
      ...(heldSpots ? { heldSpots } : {}),
      fileExtensions: { futureFileFeature: 'keep-me' },
      appVersion: '0.1.1',
      now,
    };
  }

  const save = (...args: Parameters<typeof input>) =>
    serializeNativeProjectFile(createNativeCreasePatternProjectFile(input(...args)));

  /** What a build installs: the figures, and the spots taken out of the bag (`nativeCpEditorState`). */
  function opened(text: string) {
    const document = parseNativeProjectFile(text).workspace.creasePattern;
    if (!document) throw new Error('expected CP document');
    return { figures: document.viewState.foldedFigures, ...linkHeldSpots(document.extensions) };
  }

  it('writes a project with no spot exactly as before held faces', async () => {
    const figures = [foldedFigure(), folded3dFigure()];
    const text = save(figures, []);
    expect(text).toBe(save(figures, undefined));
    // The layer orders' fixture: this writer's bytes from before either existed.
    await expect(text).toMatchFileSnapshot('./__fixtures__/layerOrderZeroBytes.osf');
  });

  it('saves the spots in the bag, and takes them back out on open, the bag as it was', () => {
    const text = save([foldedFigure()], [SPOT]);
    const bag = JSON.parse(text).workspace.creasePattern.extensions;
    expect(bag[HELD_FACES_KEY]).toEqual({ sheets: [SPOT.spot] });
    expect(bag.futureDocFeature).toEqual({ a: 1 });
    const { heldSpots, extensions, figures } = opened(text);
    expect(heldSpots).toEqual([SPOT]);
    // Saved again from what was installed: the same bag, and then the same
    // bytes (the first save only settles the figure's field order).
    const again = save(figures, heldSpots, extensions);
    expect(JSON.parse(again).workspace.creasePattern.extensions).toEqual(bag);
    const reopened = opened(again);
    expect(save(reopened.figures, reopened.heldSpots, reopened.extensions)).toBe(again);
  });

  it('round-trips how a figure’s face was chosen, and writes nothing for one saved before', () => {
    const picked = {
      ...foldedFigure(),
      id: 'generated-2',
      startingFaceId: 4,
      heldAt: { x: 0.25, y: 0.375 },
    };
    const middle = { ...foldedFigure(), id: 'generated-3', startingFaceId: 2, heldAt: null };
    const before = foldedFigure();
    const text = save([picked, middle, before], []);
    const written = JSON.parse(text).workspace.creasePattern.viewState.foldedFigures as Record<
      string,
      unknown
    >[];
    expect(written[0]).toMatchObject({ startingFaceId: 4, heldAt: { x: 0.25, y: 0.375 } });
    expect(written[1]).toMatchObject({ startingFaceId: 2, heldAt: null });
    expect('heldAt' in written[2]!).toBe(false);
    const { figures } = opened(text);
    expect(figures[0]!.heldAt).toEqual({ x: 0.25, y: 0.375 });
    expect(figures[1]!.heldAt).toBeNull();
    expect('heldAt' in figures[2]!).toBe(false);
  });

  it('round-trips a style picked for a figure, and writes nothing for one its fold landed in', () => {
    const picked = { ...foldedFigure(), id: 'generated-2', displayStylePicked: true as const };
    const { figures } = opened(save([picked, foldedFigure()], []));
    expect(figures[0]!.displayStylePicked).toBe(true);
    expect('displayStylePicked' in figures[1]!).toBe(false);
  });

  it('reads a value that is neither a spot nor null as a figure saved before held faces', () => {
    const text = save([{ ...foldedFigure(), heldAt: null }], []).replace(
      '"heldAt": null',
      '"heldAt": "middle"'
    );
    expect('heldAt' in opened(text).figures[0]!).toBe(false);
  });
});
