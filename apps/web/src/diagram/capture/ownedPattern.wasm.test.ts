import { beforeAll, describe, expect, it } from 'vitest';
import { NO_HELD_SPOTS } from '../../cp-workspace/held/heldSpots';
import { sheetRegions } from '../../cp-workspace/sheets/cpSheetRegions';
import { wasmAvailable } from '../../cp-workspace/sheets/sheetsWasmTestSupport';
import { decodeCpGeometryToSnapshot } from '../../engine/oristudioCpGeometry';
import { CpSheetIndex } from '../../engine/oristudioCpSheetIndex';
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpLineSegment,
} from '../../engine/oristudioCpTypes';
import { FOLD_RUN_NONE } from '../../lib/foldCancellation';
import { createStarterOristudioCpDocument } from '../../lib/oristudioCpStarterDocument';
import { createBoundCpCaptureRuntime } from '../../store/workspaceStore/cpFoldRuntimeBindings';
import type { OristudioCpWorkerApi } from '../../workers/oristudioCpWorkerApi';
import { CP_DOCUMENT_MAX_BYTES } from '../document/cpDocumentAsset';
import { DEFAULT_DIAGRAM_STYLE, type DiagramCpRender } from '../document/diagramDocument';
import { captureStep } from './captureFolded';
import { ownedPattern, type OwnedPattern, type PatternDraft } from './ownedPattern';
import { NEW_LINK_HOLD } from './stepHold';

/** The starter square, `lines` added to it as `[ax, ay, bx, by, color]`. */
function square(
  lines: [number, number, number, number, string][] = [],
  patch: Partial<OristudioCpLineSegment> = {}
): OristudioCpDocumentSnapshot {
  const document = createStarterOristudioCpDocument();
  const [edge] = document.crease_pattern.line_segments;
  document.crease_pattern.line_segments.push(
    ...lines.map(([ax, ay, bx, by, color]) => ({
      ...edge!,
      ...patch,
      a: { x: ax, y: ay },
      b: { x: bx, y: by },
      color,
    }))
  );
  return document;
}

/** Folds in half, corner to corner, with an aux line beside the fold. */
const HALF = () =>
  square([
    [-200, -200, 200, 200, 'Blue2'],
    [-100, 50, 0, 150, 'Cyan3'],
  ]);

/** Fails in the test, saying why, when the draft makes no asset. */
function ready(made: OwnedPattern): Extract<OwnedPattern, { status: 'ready' }> {
  if (made.status !== 'ready') throw new Error(made.status);
  return made;
}

describe.skipIf(!wasmAvailable)('a drawn pattern made into a step’s own', () => {
  let kernel: OristudioCpWorkerApi;
  let made = 0;
  const newId = () => `asset-${++made}`;

  beforeAll(async () => {
    const { cpKernel } = await import('../dataset/datasetKernel');
    kernel = cpKernel();
  });

  /** A pattern as an editor holds it: the kernel's snapshot and sheets of it. */
  async function draw(document: OristudioCpDocumentSnapshot) {
    const handle = await kernel.loadDocument(document);
    return {
      handle,
      document: decodeCpGeometryToSnapshot(await kernel.documentGeometry(handle)),
      sheets: new CpSheetIndex(await kernel.sheetIndex(handle)),
    };
  }

  // The step's status rests on it: `current` is the source's fingerprint matching the asset's.
  it.each<[string, DiagramCpRender, 'fingerprint' | 'drawnFingerprint']>([
    ['its crease pattern', { mode: 'crease-pattern', rotationDeg: 0 }, 'drawnFingerprint'],
    ['folded', { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 }, 'fingerprint'],
  ])(
    'gives an asset and a scope that capture as a step shown as %s, the fingerprints the asset’s',
    async (_label, render, field) => {
      const draft = await draw(HALF());
      const { asset, scope, document } = ready(ownedPattern(draft, {}, newId));
      const result = await captureStep(
        createBoundCpCaptureRuntime(kernel, draft.handle, FOLD_RUN_NONE),
        {
          document,
          pattern: asset.id,
          sheets: draft.sheets,
          scope,
          render,
          style: DEFAULT_DIAGRAM_STYLE,
          hold: NEW_LINK_HOLD,
          heldSpots: NO_HELD_SPOTS,
        }
      );
      if (result.status !== 'captured') throw new Error(result.status);
      expect(result.source).toMatchObject({ kind: 'cp', pattern: asset.id, scope });
      expect(asset.fingerprint).not.toBe(asset.drawnFingerprint);
      expect(result.source.fingerprint).toBe(asset[field]);
      expect(result.source.drawnFingerprint).toBe(
        field === 'fingerprint' ? asset.drawnFingerprint : undefined
      );
    }
  );

  it('takes a blank square', async () => {
    const draft = await draw(square());
    const { scope } = ready(ownedPattern(draft, {}, newId));
    expect(scope.region.boundary[0]).toHaveLength(
      sheetRegions(draft.sheets)[0]!.boundary[0]!.length
    );
  });

  it('shares the asset that already holds the pattern, and makes another for a changed one', async () => {
    const first = ready(ownedPattern(await draw(HALF()), {}, newId)).asset;
    const assets = { [first.id]: first };
    expect(ready(ownedPattern(await draw(HALF()), assets, newId)).asset).toBe(first);
    // Selected, it is the same pattern.
    const selected = await draw(HALF());
    selected.document.crease_pattern.line_segments[4]!.selected = 1;
    expect(ready(ownedPattern(selected, assets, newId)).asset).toBe(first);

    const edited = HALF();
    edited.crease_pattern.line_segments[4]!.color = 'Red1';
    const changed = ready(ownedPattern(await draw(edited), assets, newId)).asset;
    expect(changed.id).not.toBe(first.id);
    expect(changed.fingerprint).not.toBe(first.fingerprint);
    expect(assets[first.id]).toBe(first);
  });

  // An `.orh` file can leave a line active, which the text leaves out and a fingerprint reads.
  it('is fingerprinted as it is kept, not as it was drawn', async () => {
    const draft: PatternDraft = await draw(HALF());
    const active: PatternDraft = {
      ...draft,
      document: {
        ...draft.document,
        crease_pattern: {
          ...draft.document.crease_pattern,
          line_segments: draft.document.crease_pattern.line_segments.map((line) => ({
            ...line,
            active: 'ActiveBoth3',
          })),
        },
      },
    };
    const kept = ready(ownedPattern(draft, {}, newId)).asset;
    const made = ready(ownedPattern(active, {}, newId)).asset;
    expect([made.fingerprint, made.drawnFingerprint, made.document]).toEqual([
      kept.fingerprint,
      kept.drawnFingerprint,
      kept.document,
    ]);
  });

  it('says why not: no closed border, two sheets, or too large to keep', async () => {
    const open = square();
    open.crease_pattern.line_segments.pop();
    expect(ownedPattern(await draw(open), {}, newId)).toEqual({ status: 'no-sheet' });

    const two = square([
      [300, 0, 400, 0, 'Black0'],
      [400, 0, 400, 100, 'Black0'],
      [400, 100, 300, 100, 'Black0'],
      [300, 100, 300, 0, 'Black0'],
    ]);
    expect(ownedPattern(await draw(two), {}, newId)).toEqual({
      status: 'several-sheets',
      count: 2,
    });

    const draft = await draw(square());
    const [edge] = draft.document.crease_pattern.line_segments;
    const large: PatternDraft = {
      ...draft,
      document: {
        ...draft.document,
        crease_pattern: {
          ...draft.document.crease_pattern,
          line_segments: Array.from({ length: 80_000 }, () => edge!),
        },
      },
    };
    const refused = ownedPattern(large, {}, newId);
    expect(refused).toMatchObject({ status: 'too-large', limit: CP_DOCUMENT_MAX_BYTES });
    expect(refused.status === 'too-large' && refused.bytes).toBeGreaterThan(CP_DOCUMENT_MAX_BYTES);
  });

  it('refuses a draft its text cannot hold line for line, whose sheet index would name other lines', async () => {
    const draft = await draw(HALF());
    draft.document.crease_pattern.line_segments[2]!.a.x = NaN;
    expect(() => ownedPattern(draft, {}, newId)).toThrow(/does not read back/);
  });
});
