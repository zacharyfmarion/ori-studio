import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  OristudioCpDocumentState,
  OristudioCpFold3dGivenOrder,
  OristudioCpFoldedFigureEntry,
} from '../../engine/oristudioCpTypes';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { sequenceOf, step } from '../document/foldSequence.fixtures';
import { projectCpImport } from './projectCpImport';
import { linkedCpRevision, projectCpRevision } from './projectCpRevision';
import type { FoldCpJumpOp } from '../document/foldSequenceDocument';
import type { FoldImportFingerprinted } from '../engine/foldEngineIoWire';

const { exportCp, exportRegion, sheetIndex } = vi.hoisted(() => ({
  exportCp: vi.fn(async () => '{}'),
  exportRegion: vi.fn(async () => '{"region":true}'),
  sheetIndex: vi.fn(),
}));
vi.mock('../../store/workspaceStore/oristudioCpRuntime', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  exportOristudioCpDocumentAsFold: exportCp,
  exportOristudioCpCreasesAsFold: exportRegion,
}));
import { regionReferenceFor } from '../../cp-workspace/regions/regionReference';
import { cpLinesByIds } from '../../cp-workspace/folded/foldedFigureStaleness';
import { heldSpotFor } from '../../cp-workspace/held/heldSpots';
import { foldedSheetCreases } from '../../cp-workspace/regions/layerOrderRegion';
import { sheetRegions } from '../../cp-workspace/sheets/cpSheetRegions';
import {
  cpDocument,
  LEFT_FOLD_LINE_IDS,
  LEFT_LINE_IDS,
  movedLines,
  TWO_SQUARES,
  twoSquaresIndex,
} from '../../diagram/capture/capture.fixtures';
// The sheet index a link is found in, as the kernel would build it.
vi.mock('../../cp-workspace/sheets/cpSheetIndex', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../cp-workspace/sheets/cpSheetIndex')>()),
  ensureCpSheetIndex: sheetIndex,
}));
const initial = useWorkspaceStore.getState();
afterEach(() => {
  useWorkspaceStore.setState(initial, true);
  vi.clearAllMocks();
});
function source() {
  return {
    loadSerial: 1,
    document: {
      crease_pattern: {
        line_segments: [{ a: { x: 0, y: 0 }, b: { x: 1, y: 1 }, color: 'Red1', selected: 0 }],
        aux_line_segments: [],
      },
    },
  } as unknown as OristudioCpDocumentState;
}
describe('project CP snapshots', () => {
  it('ignores selection and line order, but notices geometry, assignment and guide edits', () => {
    const cp = source().document;
    const revision = projectCpRevision(cp);
    const selected = structuredClone(cp);
    selected.crease_pattern.line_segments[0]!.selected = 2;
    expect(projectCpRevision(selected)).toBe(revision);
    selected.crease_pattern.line_segments[0]!.color = 'Blue2';
    expect(projectCpRevision(selected)).not.toBe(revision);
    selected.crease_pattern.line_segments[0]!.color = 'Red1';
    selected.crease_pattern.line_segments[0]!.a.x = 0.1;
    expect(projectCpRevision(selected)).not.toBe(revision);
    selected.crease_pattern.aux_line_segments.push(selected.crease_pattern.line_segments[0]!);
    expect(projectCpRevision(selected)).not.toBe(projectCpRevision(cp));
  });
  it('accepts an unchanged update without an undo edit, and rejects an outlived capture', async () => {
    const cp = source();
    const op: FoldCpJumpOp = {
      kind: 'cp-jump',
      origin: 'project_cp',
      cpJson: '{}',
      orderJson: '[]',
      up: 'back',
      source: { documentId: 'crease-pattern', revision: projectCpRevision(cp.document) },
    };
    const document = sequenceOf([step('collapse', null, op, { expect: 'fs1:1111111111111111' })]);
    useWorkspaceStore.setState({
      oristudioCpDocument: cp,
      foldSequences: [{ document, readOnlyRaw: null }],
    });
    const capture = await projectCpImport('collapse');
    expect(capture?.up).toBe('back');
    expect(capture?.source).toEqual({ format: 'fold', text: '{}' });
    const landed = {
      op,
      fingerprint: 'fs1:1111111111111111',
    } as unknown as FoldImportFingerprinted;
    expect(capture?.replace?.(landed)).toBe(true);
    expect(useWorkspaceStore.getState().foldSequences[0]!.document).toBe(document);
    useWorkspaceStore.setState({ projectLoadId: initial.projectLoadId + 1 });
    expect(capture?.replace?.(landed)).toBe(false);
  });
  it('refuses a CP that changed while its snapshot was being exported', async () => {
    const cp = source();
    useWorkspaceStore.setState({ oristudioCpDocument: cp });
    exportCp.mockImplementationOnce(async () => {
      const changed = structuredClone(cp);
      changed.document.crease_pattern.line_segments[0]!.color = 'Blue2';
      useWorkspaceStore.setState({ oristudioCpDocument: changed });
      return '{}';
    });
    expect(await projectCpImport()).toBeNull();
  });
});

function regionSource() {
  const cp = { loadSerial: 1, document: cpDocument() } as OristudioCpDocumentState;
  sheetIndex.mockResolvedValue(twoSquaresIndex());
  useWorkspaceStore.setState({ oristudioCpDocument: cp });
  return { cp, region: regionReferenceFor(sheetRegions(twoSquaresIndex())[0]!) };
}

describe('one linked Edit pattern', () => {
  it('exports the selected region including auxiliary precreases and remembers it for later updates', async () => {
    const { cp, region } = regionSource();
    const capture = await projectCpImport(undefined, region);
    expect(exportRegion).toHaveBeenCalledExactlyOnceWith(
      cp.document.crease_pattern,
      cpLinesByIds(cp.document, LEFT_LINE_IDS)
    );
    expect(exportCp).not.toHaveBeenCalled();
    expect(capture?.link.region).toEqual(region);
    expect(capture?.link.revision).toMatch(/^rc2:/);
    expect(capture?.source).toEqual({ format: 'fold', text: '{"region":true}' });
  });

  it('updates the same sheet after it moves and never substitutes the whole document for a missing sheet', async () => {
    const { region } = regionSource();
    const capture = (await projectCpImport(undefined, region))!;
    const op: FoldCpJumpOp = {
      kind: 'cp-jump',
      origin: 'project_cp',
      cpJson: '{}',
      orderJson: '[]',
      source: capture.link,
    };
    useWorkspaceStore.setState({
      foldSequences: [{ document: sequenceOf([step('collapse', null, op)]), readOnlyRaw: null }],
    });
    const moved = {
      loadSerial: 1,
      document: cpDocument(movedLines(TWO_SQUARES, 300, 40)),
    } as OristudioCpDocumentState;
    useWorkspaceStore.setState({ oristudioCpDocument: moved });
    sheetIndex.mockResolvedValue(twoSquaresIndex({ dx: 300, dy: 40 }));
    const updated = (await projectCpImport('collapse'))!;
    expect(updated.link.revision).toBe(capture.link.revision);
    expect(updated.link.region?.bounds.minX).toBe(region.bounds.minX + 300);
    expect(updated.replace).toBeTypeOf('function');
    // The left square no longer closed by its border: its sheet is gone.
    sheetIndex.mockResolvedValue(twoSquaresIndex({ left: false }));
    expect(await projectCpImport('collapse')).toBeNull();
    expect(exportCp).not.toHaveBeenCalled();
  });

  it('brings the sheet’s picked spot, as fractions of its outline box, and follows the sheet when it moves', async () => {
    const { cp, region } = regionSource();
    expect((await projectCpImport(undefined, region))?.held).toBeUndefined();
    // The left square (0..100 both ways) picked at (25, 75), nearer its lower-left corner.
    const creases = foldedSheetCreases(cp.document, twoSquaresIndex(), LEFT_FOLD_LINE_IDS)!;
    useWorkspaceStore.setState({
      oristudioCpHeldSpots: [{ kind: 'spot', spot: heldSpotFor(creases, { x: 25, y: 75 }) }],
    });
    const capture = (await projectCpImport(undefined, region))!;
    expect(capture.held).toEqual([0.25, 0.75]);
    // The right square holds the middle: no spot goes with it.
    const right = regionReferenceFor(sheetRegions(twoSquaresIndex())[1]!);
    expect((await projectCpImport(undefined, right))?.held).toBeUndefined();

    // Its step updated after the sheet moved: the same spot of the paper.
    const op: FoldCpJumpOp = {
      kind: 'cp-jump',
      origin: 'project_cp',
      cpJson: '{}',
      orderJson: '[]',
      source: capture.link,
      heldAt: [0.2, 0.8],
    };
    useWorkspaceStore.setState({
      foldSequences: [{ document: sequenceOf([step('collapse', null, op)]), readOnlyRaw: null }],
    });
    useWorkspaceStore.setState({
      oristudioCpDocument: {
        loadSerial: 1,
        document: cpDocument(movedLines(TWO_SQUARES, 300, 40)),
      } as OristudioCpDocumentState,
    });
    sheetIndex.mockResolvedValue(twoSquaresIndex({ dx: 300, dy: 40 }));
    expect((await projectCpImport('collapse'))?.held).toEqual([0.25, 0.75]);
  });

  it('cancels when the document changes during region export', async () => {
    const { cp, region } = regionSource();
    exportRegion.mockImplementationOnce(async () => {
      const changed = structuredClone(cp);
      changed.document.crease_pattern.line_segments[7]!.color = 'Blue2';
      useWorkspaceStore.setState({ oristudioCpDocument: changed });
      return '{}';
    });
    expect(await projectCpImport(undefined, region)).toBeNull();
  });
});

// implementation-plans/drawing-fingerprint.md: whether the sheet an import
// came from changed since, as the Collapse card asks.
describe('a linked import’s revision now', () => {
  /** The left diagonal cut in two where the aux line meets it: nothing drawn changed. */
  const cutDiagonal = TWO_SQUARES.flatMap((line, i): (typeof TWO_SQUARES)[number][] =>
    i === 7
      ? [
          [0, 0, 50, 50, 'Red1'],
          [50, 50, 100, 100, 'Red1'],
        ]
      : [line]
  );
  const cutSheets = twoSquaresIndex({ lines: cutDiagonal });

  it('is the saved one with the sheet’s lines cut since, and not once a crease changed', async () => {
    const { cp, region } = regionSource();
    const { link } = (await projectCpImport(undefined, region))!;
    expect(linkedCpRevision(cp.document, link, twoSquaresIndex())).toBe(link.revision);
    expect(linkedCpRevision(cpDocument(cutDiagonal), link, cutSheets)).toBe(link.revision);
    const recoloured = cpDocument(TWO_SQUARES, (line, id) =>
      id === 8 ? { ...line, color: 'Blue2' } : line
    );
    expect(linkedCpRevision(recoloured, link, twoSquaresIndex())).not.toBe(link.revision);
  });

  it('reads an import kept piece by piece (`rc1:`, from before) by that rule', () => {
    const { cp, region } = regionSource();
    const creases = foldedSheetCreases(cp.document, twoSquaresIndex(), LEFT_FOLD_LINE_IDS)!;
    const link = {
      documentId: 'crease-pattern',
      revision: creases.pieces.drawnFingerprint,
      region,
    };
    expect(link.revision).toMatch(/^rc1:/);
    expect(linkedCpRevision(cp.document, link, twoSquaresIndex())).toBe(link.revision);
    // Its pieces are what it remembers: a cut reads as a change until it is updated.
    expect(linkedCpRevision(cpDocument(cutDiagonal), link, cutSheets)).not.toBe(link.revision);
  });
});

describe('the layer orders Edit’s 3D figures carry', () => {
  // What a 3D Send to Edit gives Edit's figure, and the figure keeps: Fold's order, so a pattern
  // with creases folded part way comes back as the state Fold sent, not as Edit's search finds it.
  const order: OristudioCpFold3dGivenOrder = {
    faces: [
      [-100, 0],
      [100, 0],
    ],
    orders: [[0, 1, 1]],
  };
  const figures = [
    { id: 'flat', folded3d: null },
    { id: 'sent', folded3d: { given_order: JSON.stringify(order) } },
  ] as unknown as OristudioCpFoldedFigureEntry[];

  it('go with the whole pattern, with a region of it, and with an update of a saved step', async () => {
    useWorkspaceStore.setState({
      oristudioCpDocument: source(),
      oristudioCpFoldedFigures: figures,
      oristudioCpActiveFoldedFigureId: 'flat',
    });
    expect((await projectCpImport())?.source).toEqual({
      format: 'fold',
      text: '{}',
      orders: [order],
    });

    const { region } = regionSource();
    useWorkspaceStore.setState({ oristudioCpFoldedFigures: figures });
    const capture = await projectCpImport(undefined, region);
    expect(capture?.source).toEqual({ format: 'fold', text: '{"region":true}', orders: [order] });

    const op: FoldCpJumpOp = {
      kind: 'cp-jump',
      origin: 'project_cp',
      cpJson: '{}',
      orderJson: '[]',
      source: capture!.link,
    };
    useWorkspaceStore.setState({
      foldSequences: [{ document: sequenceOf([step('collapse', null, op)]), readOnlyRaw: null }],
    });
    expect((await projectCpImport('collapse'))?.source.orders).toEqual([order]);
  });

  it('are left out when no figure was given one', async () => {
    useWorkspaceStore.setState({
      oristudioCpDocument: source(),
      oristudioCpFoldedFigures: [figures[0]!],
      oristudioCpActiveFoldedFigureId: null,
    });
    expect((await projectCpImport())?.source).toEqual({ format: 'fold', text: '{}' });
  });
});
