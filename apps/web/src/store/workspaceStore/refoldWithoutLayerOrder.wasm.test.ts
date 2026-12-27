import type { TFunction } from 'i18next';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { foldedFigureBox } from '../../cp-workspace/adapters/cpFoldedToScene';
import { foldConflictOutlines } from '../../cp-workspace/folded/foldConflictFaces';
import * as verbs from '../../cp-workspace/folded/foldedFigureVerbs';
import { wasmAvailable } from '../../cp-workspace/sheets/sheetsWasmTestSupport';
import type {
  OristudioCpFoldedFigureDisplayStyle,
  OristudioCpFoldedFigureEntry,
  OristudioCpLineSegment,
} from '../../engine/oristudioCpTypes';
import { useSettingsStore } from '../settingsStore';
import { loadOristudioCpDocumentFromText } from './oristudioCpRuntime';
import { useWorkspaceStore } from './store';

/**
 * A folded model refolded after an edit that leaves its layers no order, with
 * the real kernel. The fold still has a picture, see-through, and where the
 * kernel proved two faces at fault it names them; a new fold of the same
 * creases has always shown both, and a refold has to as well.
 *
 * Skipped when the bridge has not been built; CI builds it first.
 */
const edit = vi.hoisted(() => ({ kernel: null as unknown }));
vi.mock('../../engines/engineHost', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../engines/engineHost')>()),
  connectEngine: async () => edit.kernel,
  isEngineConnected: () => edit.kernel !== null,
}));

/** A square with a mountain down its diagonal, which folds in half. */
const HALVED = [
  '1 -200 -200 200 -200',
  '1 200 -200 200 200',
  '1 200 200 -200 200',
  '1 -200 200 -200 -200',
  '2 -200 -200 200 200',
].join('\n');
/** A second mountain beside the diagonal: the strip between them is narrower than the flaps it folds between. */
const CROSSED = [
  { x: -200, y: -150 },
  { x: 150, y: 200 },
];

type Pleat = [at: number, fold: 'mountain' | 'valley'];
/** A strip `length` long, pleated across at each of `pleats`. */
function strip(length: number, pleats: Pleat[]): string {
  const ends = [0, ...pleats.map(([at]) => at), length];
  return [
    ...ends
      .slice(1)
      .flatMap((to, index) => [0, 100].map((y) => `1 ${ends[index]! * 50} ${y} ${to * 50} ${y}`)),
    `1 0 0 0 100`,
    `1 ${length * 50} 0 ${length * 50} 100`,
    ...pleats.map(([at, fold]) => `${fold === 'mountain' ? 2 : 3} ${at * 50} 0 ${at * 50} 100`),
  ].join('\n');
}
/** Folds with its pleat at 3 a valley; with that one a mountain, no order of its layers works. */
const pleated = (at3: Pleat[1]) =>
  strip(9, [
    [2, 'valley'],
    [3, at3],
    [4, 'mountain'],
    [5, 'mountain'],
    [6, 'valley'],
    [7, 'mountain'],
  ]);

const t = ((_key: string, fallback: string) => fallback) as unknown as TFunction;
const state = () => useWorkspaceStore.getState();
const figureOf = (id: string) => state().oristudioCpFoldedFigures.find((it) => it.id === id)!;
const primitives = (figure: OristudioCpFoldedFigureEntry) =>
  figure.renderSnapshot?.primitives.length ?? 0;

describe.skipIf(!wasmAvailable)('refolding creases whose layers have no order', () => {
  const initialState = useWorkspaceStore.getInitialState();

  beforeAll(async () => {
    edit.kernel = (await import('../../diagram/dataset/datasetKernel')).cpKernel();
    useSettingsStore.getState().setFoldWarningEnabled(false);
  });

  beforeEach(() => useWorkspaceStore.setState(initialState, true));

  async function open(cp: string): Promise<void> {
    useWorkspaceStore.setState({
      oristudioCpDocument: await loadOristudioCpDocumentFromText(cp, {
        format: 'cp',
        filename: 'sheet.cp',
      }),
      activePanelId: 'crease-pattern',
    });
  }

  /** Every crease folded into a new figure, as Fold makes one. */
  async function fold(): Promise<OristudioCpFoldedFigureEntry> {
    const lines = state().oristudioCpDocument!.document.crease_pattern.line_segments;
    await verbs.foldCreases(
      lines.map((_line, index) => index + 1),
      t
    );
    return state().oristudioCpFoldedFigures.at(-1)!;
  }

  const lineIds = (matches: (line: OristudioCpLineSegment) => boolean) =>
    state().oristudioCpDocument!.document.crease_pattern.line_segments.flatMap((line, index) =>
      matches(line) ? [index + 1] : []
    );
  const drawCrossing = () =>
    state().executeOristudioCpCommand('DrawCreaseFree', { points: CROSSED, line_color: 'Red1' });
  const refold = (id: string) => verbs.refoldFoldedFigure(id, t);

  /** The square folded in half, then refolded with the second mountain. */
  async function refoldedCrossed(style: OristudioCpFoldedFigureDisplayStyle = 'Paper5') {
    await open(HALVED);
    const { id } = await fold();
    if (style !== 'Paper5') await verbs.setFoldedFigureDisplayStyle(id, style, t);
    await drawCrossing();
    await refold(id);
    return figureOf(id);
  }

  it('shows them as a new fold of the same creases does, the faces at fault marked', async () => {
    await open(HALVED);
    const before = await fold();
    expect(before).toMatchObject({ status: 'ready', displayStyle: 'Paper5' });
    await drawCrossing();

    const done = await refold(before.id);

    expect(state().error).toBeNull();
    expect(done).toBe(true);
    const refolded = figureOf(before.id);
    const folded = await fold();
    expect(refolded.snapshot?.outcome).toBe('Contradiction');
    expect(refolded.status).toBe('ready');
    expect(refolded.displayStyle).toBe(folded.displayStyle);
    expect(primitives(refolded)).toBe(primitives(folded));
    expect(primitives(refolded)).toBeGreaterThan(0);
    expect(foldConflictOutlines(refolded)).toHaveLength(2);
    expect(foldConflictOutlines(refolded)).toEqual(foldConflictOutlines(folded));
  });

  it('gives the folded model back on one undo, and takes it again on a redo', async () => {
    const { id, snapshot } = await refoldedCrossed();
    expect(snapshot?.outcome).toBe('Contradiction');
    await state().undo();
    const back = figureOf(id);
    expect(back).toMatchObject({ status: 'ready', displayStyle: 'Paper5' });
    expect(back.snapshot?.outcome).toBe('Solved');
    expect(primitives(back)).toBeGreaterThan(0);
    expect(foldConflictOutlines(back)).toEqual([]);
    await state().redo();
    expect(figureOf(id)).toMatchObject({ status: 'ready', displayStyle: 'Transparent3' });
    expect(foldConflictOutlines(figureOf(id))).toHaveLength(2);
  });

  /** Take the second mountain out again, and refold. */
  async function mend(id: string): Promise<OristudioCpFoldedFigureEntry> {
    const [from, to] = CROSSED;
    const crossing = lineIds(
      ({ color, a, b }) =>
        color === 'Red1' &&
        [from!, to!].every((end) => [a, b].some(({ x, y }) => x === end.x && y === end.y))
    );
    expect(crossing).toHaveLength(1);
    await state().executeOristudioCpCommand('LineSegmentDelete', { line_ids: crossing });
    await expect(refold(id)).resolves.toBe(true);
    return figureOf(id);
  }

  it('is Paper again once the creases fold', async () => {
    const { id, displayStyle } = await refoldedCrossed();
    expect(displayStyle).toBe('Transparent3');
    const mended = await mend(id);
    expect(mended.snapshot?.outcome).toBe('Solved');
    expect(mended.displayStyle).toBe('Paper5');
    expect(foldConflictOutlines(mended)).toEqual([]);
  });

  it('keeps a style picked for the model', async () => {
    const wireframe = await refoldedCrossed('Wire2');
    expect(wireframe.displayStyle).toBe('Wire2');
    expect(primitives(wireframe)).toBeGreaterThan(0);
    expect(foldConflictOutlines(wireframe)).toHaveLength(2);

    const xray = await refoldedCrossed('Transparent3');
    expect(xray.snapshot?.outcome).toBe('Contradiction');
    const mended = await mend(xray.id);
    expect(mended.snapshot?.outcome).toBe('Solved');
    expect(mended.displayStyle).toBe('Transparent3');
  });

  it('draws the flat fold of a model that was 3D, where the 3D one stood', async () => {
    await open(HALVED);
    await drawCrossing();
    const angle = (fold_magnitude_degrees: number) =>
      state().executeOristudioCpCommand('CreaseSetFoldAngle', {
        line_ids: lineIds(({ color }) => color === 'Red1'),
        fold_magnitude_degrees,
      });
    await angle(90);
    const spatial = await fold();
    expect(spatial.scene?.items.length).toBeGreaterThan(0);

    await angle(180);
    await expect(refold(spatial.id)).resolves.toBe(true);
    const flat = figureOf(spatial.id);
    expect(flat.snapshot?.outcome).toBe('Contradiction');
    expect(flat.scene ?? null).toBeNull();
    const [was, is] = [foldedFigureBox(spatial)!.center, foldedFigureBox(flat)!.center];
    expect(is.x).toBeCloseTo(was.x, 6);
    expect(is.y).toBeCloseTo(was.y, 6);
  });

  it('shows creases no order works for, where no two faces are to blame', async () => {
    await open(pleated('valley'));
    const { id } = await fold();
    expect(figureOf(id).displayStyle).toBe('Paper5');
    await state().executeOristudioCpCommand('CreaseSetLineColor', {
      line_ids: lineIds(({ color, a, b }) => color === 'Blue2' && a.x === 150 && b.x === 150),
      line_color: 'Red1',
    });

    await expect(refold(id)).resolves.toBe(true);
    const refolded = figureOf(id);
    expect(refolded.snapshot?.outcome).toBe('NoSolutions');
    expect(primitives(refolded)).toBeGreaterThan(0);
    expect(refolded).toMatchObject({ status: 'ready', displayStyle: 'Transparent3' });
    expect(foldConflictOutlines(refolded)).toEqual([]);
  });

  it('leaves a model with no order as it is when Paper is asked for', async () => {
    await open(HALVED);
    await drawCrossing();
    const contradicted = await fold();
    await verbs.setFoldedFigureDisplayStyle(contradicted.id, 'Paper5', t);
    expect(figureOf(contradicted.id)).toEqual(contradicted);
    expect(state().error?.message).toBe(
      'This fold has no layer order, so it can’t be drawn as paper'
    );

    await open(pleated('mountain'));
    const unordered = await fold();
    await verbs.setFoldedFigureDisplayStyle(unordered.id, 'Paper5', t);
    expect(figureOf(unordered.id)).toEqual(unordered);
  });

  it('keeps the model when the creases have no fold, with the engine’s own code', async () => {
    await open(HALVED);
    const before = await fold();
    // It stops in the middle of the paper, so there are no faces to fold.
    await state().executeOristudioCpCommand('DrawCreaseFree', {
      points: [
        { x: -200, y: -150 },
        { x: -100, y: 100 },
      ],
      line_color: 'Red1',
    });

    await expect(refold(before.id)).resolves.toBe(false);
    expect(figureOf(before.id)).toEqual(before);
    expect(state().error?.code).toBe('fold_faces_unresolved');
  });
});
