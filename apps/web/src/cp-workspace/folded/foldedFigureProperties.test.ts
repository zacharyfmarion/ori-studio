import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TFunction } from 'i18next';
import type {
  OristudioCpFold3dVerdict,
  OristudioCpFoldedFigureEntry,
} from '../../engine/oristudioCpTypes';
import { DEFAULT_PAPER_STYLE, applyCreaseStyle } from '../../lib/paper/paperStyle';
import { PAPER_STYLE_POLICIES } from '../../lib/paper/paperStyleResolve';
import type {
  ActionField,
  PropertyField,
  PropertySheet,
  SegmentedField,
  SliderField,
  StepperField,
  ToggleField,
} from '../../lib/propertyDescriptors';
import type { HeldFaceRow } from '../held/heldFaceRow';
import type { LayerSpreadOptions } from './foldedLayerSpread';
import { FIGURE } from '../canvasObjects/canvasObjectKinds.fixtures';
import { DEFAULT_FOLDED_3D_CAMERA, type FoldedFigureCamera } from '../../paper3d/folded3dCamera';
import {
  buildFoldedFigureProperties,
  type FoldedFigurePropertyDeps,
} from './foldedFigureProperties';
import { noteSolutionFrontier, resetSolutionFrontiers } from './foldedSolutionFrontiers';
import { foldedFigureLayerOrder } from '../../lib/layerOrder/foldedFigureLayerOrder';
import { twoConstraintRecord } from '../../lib/layerOrder/layerOrderRecord.fixtures';
import { dropFoldedSolutionCursor } from './foldedSolutionCursor';
import {
  DEFAULT_AFFINE_SPREAD,
  DEFAULT_CONNECTED_SPREAD,
  DEFAULT_DEPTH_SPREAD,
  DEFAULT_SPREAD_STARTS,
} from './layerSpreadSettings';
import {
  landedAt,
  scriptedSolutionCursor,
  seatFoldedSolutionCursor,
} from './foldedSolutionCursor.fixtures';

/** The host engine's door: a constrained figure's cursor is the test's to script (H6). */
const gateway = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('../../layer-order/host/hostEngineGateway', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../layer-order/host/hostEngineGateway')>()),
  openLayerOrderSolutionCursor: (...args: unknown[]) => gateway.open(...args),
}));

afterEach(() => resetSolutionFrontiers());

// Identity `t`, with its interpolations (the readout's number and total) and
// its English plurals, given as `defaultValue_one` / `defaultValue_other`.
const t = ((
  _key: string,
  fallback: string | Record<string, unknown>,
  options?: Record<string, unknown>
) => {
  const values = typeof fallback === 'string' ? options : fallback;
  const text =
    typeof fallback === 'string'
      ? fallback
      : String((values?.count === 1 ? values.defaultValue_one : values?.defaultValue_other) ?? '');
  return text.replace(/\{\{(\w+)\}\}/gu, (_match, name: string) => String(values?.[name] ?? ''));
}) as unknown as TFunction;

const MODEL = {
  state: 'Front0',
  front_color: { red: 255, green: 255, blue: 50 },
  back_color: { red: 233, green: 233, blue: 233 },
  line_color: { red: 0, green: 0, blue: 0 },
  display_shadows: false,
  anti_alias: true,
} as unknown as NonNullable<OristudioCpFoldedFigureEntry['snapshot']>['model'];

const FLAT: OristudioCpFoldedFigureEntry = {
  ...FIGURE,
  title: 'Folded model 1',
  status: 'ready',
  handle: 3,
  sourceBounds: { minX: 0, minY: 0, maxX: 1, maxY: 1 },
  snapshot: {
    model: MODEL,
    display_style: 'Paper5',
    find_another_overlap_valid: true,
    discovered_fold_cases: 3,
    current_fold_case: 2,
  } as OristudioCpFoldedFigureEntry['snapshot'],
  placement: { offset: { x: 0, y: 0 }, scale: 1.5, rotation: Math.PI / 2 },
};

const SPATIAL: OristudioCpFoldedFigureEntry = {
  ...FIGURE,
  id: 'figure-3d',
  title: 'Folded model 2',
  status: 'ready',
  handle: 4,
  snapshot: null,
  folded3d: {
    model: MODEL,
    verdict: { verdict: 'folded' },
    current_fold_case: 1,
    discovered_fold_cases: 1,
  } as unknown as OristudioCpFoldedFigureEntry['folded3d'],
  camera: { yaw: Math.PI / 2, pitch: -0.5, zoom: 2, orient: [1, 0, 0, 0, 1, 0, 0, 0, 1] },
};

function deps(
  overrides: Partial<FoldedFigurePropertyDeps> = {},
  camera: FoldedFigureCamera = SPATIAL.camera as FoldedFigureCamera
): FoldedFigurePropertyDeps {
  return {
    t,
    stale: false,
    held: false,
    begin: vi.fn(() => true),
    end: vi.fn(),
    commitModel: vi.fn(),
    style: DEFAULT_PAPER_STYLE,
    inherited: DEFAULT_PAPER_STYLE,
    overrides: undefined,
    writeOverride: vi.fn(),
    commitOverrides: vi.fn(),
    setDisplayStyle: vi.fn(),
    setCamera: vi.fn(),
    liveCamera: { read: () => camera, subscribe: () => () => {} },
    setPlacement: vi.fn(),
    foldAnother: vi.fn(),
    foldPrevious: vi.fn(),
    exportFigure: vi.fn(),
    duplicate: vi.fn(),
    remove: vi.fn(),
    openLayerOrder: vi.fn(),
    reviewLayerOrder: vi.fn(),
    dismissDetachedLayerOrder: vi.fn(),
    locale: 'en',
    spreadStatus: null,
    spreadStarts: () => DEFAULT_SPREAD_STARTS,
    setSpread: vi.fn(),
    writeSpread: vi.fn(),
    ...overrides,
  };
}

function stepper(sheet: PropertySheet): StepperField {
  const found = field(sheet, 'layerOrder');
  if (found.kind !== 'stepper') throw new Error('stepper');
  return found;
}

function sheetFor(figure: OristudioCpFoldedFigureEntry, d = deps()): PropertySheet {
  return buildFoldedFigureProperties({ kind: 'folded-figure', id: figure.id, figure }, d);
}

function field(sheet: PropertySheet, id: string): PropertyField {
  const found = sheet.sections.flatMap((section) => section.fields).find((f) => f.id === id);
  if (!found) throw new Error(`no field ${id}`);
  return found;
}

/** A field's value; every kind but the stepper and the action row, which have readouts, has one. */
function valueOf(sheet: PropertySheet, id: string): unknown {
  const found = field(sheet, id);
  if (found.kind === 'stepper' || found.kind === 'action') throw new Error(`${id} has a readout`);
  return found.value;
}

const visibleIds = (sheet: PropertySheet) =>
  sheet.sections.flatMap((s) =>
    s.fields.filter((f) => f.support !== 'not-applicable').map((f) => f.id)
  );

describe('buildFoldedFigureProperties', () => {
  it('titles the sheet with the figure, and a state under it only when it has one', () => {
    const sheet = sheetFor(FLAT);
    expect(sheet).toMatchObject({
      kind: 'folded-figure',
      targetId: FLAT.id,
      title: 'Folded model 1',
      icon: 'folded-figure',
    });
    // Which solution it shows is the Layer order row's to say (D11).
    expect(sheet.subtitle).toBeUndefined();
    expect(sheetFor(FLAT, deps({ stale: true })).subtitle).toBe('Stale');
  });

  it('lays a flat figure out as the Step pane: Render as, Pose, Spread, Appearance, Placement', () => {
    const sheet = sheetFor(FLAT);
    expect(sheet.sections.map((s) => s.id)).toEqual([
      'render',
      'pose',
      'spread',
      'appearance',
      'placement',
    ]);
    // Render as heads the pane untitled, over a control across it.
    expect(sheet.sections[0]?.title).toBeUndefined();
    expect(field(sheet, 'displayStyle')).toMatchObject({ kind: 'segmented', layout: 'stacked' });
    expect(sheet.sections[1]).toMatchObject({ title: 'Pose', spaced: true });
    expect(sheet.sections[2]).toMatchObject({ title: 'Spread' });
    expect(visibleIds(sheet)).toEqual([
      'displayStyle',
      'rotation',
      'side',
      'layerOrder',
      'spreadLayers',
      'frontColor',
      'backColor',
      'lineColor',
      'shadows',
      'auxVisible',
      'auxColor',
      'auxWidth',
      'erode',
      'scale',
    ]);
    for (const f of sheet.sections.flatMap((s) => s.fields)) {
      expect(f.support, f.id).toBe('supported');
    }
  });

  it('puts the toolbar’s Export…, Duplicate and Delete in the header, calling what the toolbar calls', () => {
    const d = deps();
    const sheet = sheetFor(FLAT, d);
    expect(
      sheet.actions?.map(({ id, label, icon, disabled }) => ({ id, label, icon, disabled }))
    ).toEqual([
      { id: 'export', label: 'Export…', icon: 'export', disabled: true },
      { id: 'duplicate', label: 'Duplicate', icon: 'duplicate', disabled: false },
      { id: 'delete', label: 'Delete', icon: 'delete', disabled: false },
    ]);
    for (const action of sheet.actions ?? []) action.run();
    expect(d.exportFigure).toHaveBeenCalledWith(FLAT);
    expect(d.duplicate).toHaveBeenCalledWith(FLAT);
    expect(d.remove).toHaveBeenCalledWith(FLAT);
  });

  it('steps a flat figure through its layer orders with ‹ and ›, read out as the Diagram reads them', () => {
    const d = deps();
    const layerOrder = stepper(sheetFor(FLAT, d));
    expect(layerOrder).toMatchObject({
      label: 'Layer order',
      support: 'supported',
      readout: '2 of 3+',
    });
    expect(layerOrder.note).toBeUndefined();
    // Edit… after the pager: the toolbar's Layer order…, opening the dialog on the figure.
    expect(layerOrder.action).toMatchObject({ label: 'Edit…', disabled: false });
    layerOrder.action?.run();
    expect(d.openLayerOrder).toHaveBeenCalledWith(FLAT);
    expect(layerOrder.previous).toMatchObject({ label: 'Previous solution', disabled: false });
    expect(layerOrder.next).toMatchObject({ label: 'Another solution', disabled: false });
    layerOrder.previous?.run();
    expect(d.foldPrevious).toHaveBeenCalledWith(FLAT);
    layerOrder.next?.run();
    expect(d.foldAnother).toHaveBeenCalledWith(FLAT);

    // The first can go no further back, and says so.
    const first = { ...FLAT, snapshot: { ...FLAT.snapshot!, current_fold_case: 1 } };
    expect(stepper(sheetFor(first)).previous).toMatchObject({
      disabled: true,
      hint: 'This is its first solution',
    });
  });

  it('reads what its handle’s search has reached past a step back, not only its own snapshot', () => {
    // Back on the first after a restart, which forgot the five found before.
    const restarted = {
      ...FLAT,
      snapshot: {
        ...FLAT.snapshot!,
        discovered_fold_cases: 1,
        current_fold_case: 1,
        find_another_overlap_valid: true,
      },
    };
    noteSolutionFrontier(3, { discovered: 5, hasNext: false });
    expect(stepper(sheetFor(restarted)).readout).toBe('1 of 5');
    // Another handle, refolded since: what handle 3 found says nothing about it.
    expect(stepper(sheetFor({ ...restarted, handle: 9 })).readout).toBe('1 of 1+');
  });

  it('says why a figure whose fold found no layer order has none to step through', () => {
    const none = {
      ...FLAT,
      displayStyle: 'Transparent3',
      snapshot: {
        ...FLAT.snapshot!,
        discovered_fold_cases: 0,
        current_fold_case: 0,
        find_another_overlap_valid: false,
      },
    } as OristudioCpFoldedFigureEntry;
    const sheet = sheetFor(none);
    expect(stepper(sheet)).toMatchObject({
      support: 'unsupported',
      reason: 'Layer order couldn’t be determined for this figure.',
      note: { kind: 'reason', text: 'Layer order couldn’t be determined for this figure.' },
      readout: 'None',
    });
    // Drawn see-through, and Render as says so.
    expect(valueOf(sheet, 'displayStyle')).toBe('Transparent3');
  });

  describe('the Layer order row’s Edit… and its note (H3)', () => {
    const held = (record = twoConstraintRecord()) => {
      const made = foldedFigureLayerOrder(record);
      if (!made.ok) throw new Error('the fixture record encodes');
      return made.layerOrder;
    };
    const SOLVED = {
      ...FLAT,
      snapshot: { ...FLAT.snapshot!, outcome: 'Solved' },
    } as OristudioCpFoldedFigureEntry;

    it('says how many constraints hold a constrained figure, and steps ‹ › within them with no count at rest (D9, D11)', () => {
      const d = deps();
      const constrained = { ...SOLVED, layerOrder: held() };
      const layerOrder = stepper(sheetFor(constrained, d));
      expect(layerOrder).toMatchObject({
        support: 'supported',
        // No cursor before the first press, and the host never counts at rest (D11).
        readout: '',
        note: { kind: 'status', text: '2 constraints' },
        action: { label: 'Edit…', disabled: false },
        previous: { label: 'Previous solution', disabled: false },
        next: { label: 'Another solution', disabled: false },
      });
      layerOrder.next?.run();
      expect(d.foldAnother).toHaveBeenCalledWith(constrained);
      layerOrder.previous?.run();
      expect(d.foldPrevious).toHaveBeenCalledWith(constrained);
      layerOrder.action?.run();
      expect(d.openLayerOrder).toHaveBeenCalledWith(constrained);
      // One reads as one; the header keeps states only.
      const one = {
        ...SOLVED,
        layerOrder: held(twoConstraintRecord({ constraints: [[0, 1, 1]] })),
      };
      expect(stepper(sheetFor(one)).note).toEqual({ kind: 'status', text: '1 constraint' });
      expect(sheetFor(constrained).subtitle).toBe(sheetFor(SOLVED).subtitle);
    });

    it('flags constraints that need attention after an edit: the header in warning, a notice with Review…, ‹ › waiting (D10, D14)', () => {
      const d = deps({ stale: true });
      const flagged = {
        ...SOLVED,
        layerOrder: held(
          twoConstraintRecord({
            constraints: [
              [0, 1, 1],
              [2, 1, -1],
              [0, 2, 1],
            ],
            attention: { reason: 'conflict', count: 2 },
          })
        ),
      };
      const sheet = sheetFor(flagged, d);
      // The Properties board's state C: the state in the header, before Stale.
      expect(sheet).toMatchObject({
        subtitle: '2 layer constraints need attention',
        subtitleTone: 'warning',
      });
      const layerOrder = stepper(sheet);
      // The row keeps the total; the notice says which need a look.
      expect(layerOrder.note).toEqual({ kind: 'status', text: '3 constraints' });
      for (const verb of [layerOrder.previous, layerOrder.next]) {
        expect(verb).toMatchObject({
          disabled: true,
          hint: 'Review the layer constraints that need attention first',
        });
      }
      expect(layerOrder.action).toMatchObject({ label: 'Edit…', disabled: false });
      const pose = sheet.sections.find((section) => section.id === 'pose');
      expect(pose?.notice).toMatchObject({
        tone: 'warning',
        text: '2 layer constraints need attention since the creases changed.',
        actions: [{ id: 'review-layer-order', label: 'Review…', disabled: false }],
      });
      // Review…: the dialog, on the rows that need attention (D14); not the row's Edit….
      pose?.notice?.actions?.[0]?.run();
      expect(d.reviewLayerOrder).toHaveBeenCalledWith(flagged);
      expect(d.openLayerOrder).not.toHaveBeenCalled();

      // A check that ran out of time says so; one that needs nothing says nothing.
      const timedOut = {
        ...SOLVED,
        layerOrder: held(twoConstraintRecord({ attention: { reason: 'timeout', count: 2 } })),
      };
      expect(
        sheetFor(timedOut).sections.find((section) => section.id === 'pose')?.notice?.text
      ).toBe('2 layer constraints couldn’t be checked in time.');
      const settled = sheetFor({ ...SOLVED, layerOrder: held() }, deps({ stale: true }));
      expect(settled.sections.find((section) => section.id === 'pose')?.notice).toBeUndefined();
      expect(settled).toMatchObject({ subtitle: 'Stale' });
      expect(settled.subtitleTone).toBeUndefined();
    });

    it('reads an order chosen with no constraint as one, flagged or not (D16)', () => {
      const chosen = { ...SOLVED, layerOrder: held(twoConstraintRecord({ constraints: [] })) };
      expect(stepper(sheetFor(chosen)).note).toEqual({ kind: 'status', text: 'Chosen order' });
      const flagged = {
        ...SOLVED,
        layerOrder: held(
          twoConstraintRecord({ constraints: [], attention: { reason: 'timeout', count: 0 } })
        ),
      };
      const sheet = sheetFor(flagged);
      expect(sheet.subtitle).toBe('Chosen layer order needs attention');
      expect(sheet.sections.find((section) => section.id === 'pose')?.notice?.text).toBe(
        'This figure’s chosen layer order couldn’t be checked in time.'
      );
    });

    it('flags a record a reload detached as not applied, with Review… and Dismiss, and leaves the row as an unconstrained one', () => {
      const d = deps();
      const detached = {
        ...SOLVED,
        detachedLayerOrder: { record: twoConstraintRecord(), json: '{}' },
      };
      const sheet = sheetFor(detached, d);
      expect(sheet).toMatchObject({
        subtitle: '2 layer constraints aren’t applied',
        subtitleTone: 'warning',
      });
      const pose = sheet.sections.find((section) => section.id === 'pose');
      expect(pose?.notice).toMatchObject({
        tone: 'warning',
        text: 'An older Ori Studio refolded this figure, so its 2 layer constraints aren’t applied.',
        actions: [
          { id: 'review-layer-order', label: 'Review…', disabled: false },
          { id: 'dismiss-layer-order', label: 'Dismiss', disabled: false },
        ],
      });
      pose?.notice?.actions?.[0]?.run();
      expect(d.reviewLayerOrder).toHaveBeenCalledWith(detached);
      pose?.notice?.actions?.[1]?.run();
      expect(d.dismissDetachedLayerOrder).toHaveBeenCalledWith(detached);
      // Settled — taken up or dismissed — it is gone; and a figure's own flag has no Dismiss.
      for (const settled of ['reattached', 'dismissed'] as const) {
        const after = sheetFor(
          { ...detached, detachedLayerOrder: { ...detached.detachedLayerOrder, settled } },
          deps()
        );
        expect(after.sections.find((section) => section.id === 'pose')?.notice).toBeUndefined();
      }
      const own = sheetFor(
        {
          ...SOLVED,
          layerOrder: held(twoConstraintRecord({ attention: { reason: 'conflict', count: 2 } })),
        },
        deps()
      );
      expect(
        own.sections
          .find((section) => section.id === 'pose')
          ?.notice?.actions?.map((action) => action.id)
      ).toEqual(['review-layer-order']);
      // Not its own: the row steps Oriedita's search, and says nothing of constraints.
      const layerOrder = stepper(sheet);
      expect(layerOrder).toMatchObject({ readout: '2 of 3+', next: { disabled: false } });
      expect(layerOrder.note).toBeUndefined();
    });

    it('opens a 3D figure whose creases fold flat again, its record flagged, as a stale flat one', () => {
      const d = deps({ stale: true });
      const flagged = {
        ...SPATIAL,
        sourceBounds: { minX: 0, minY: 0, maxX: 1, maxY: 1 },
        layerOrder: held(twoConstraintRecord({ attention: { reason: 'conflict', count: 2 } })),
      };
      const sheet = sheetFor(flagged, d);
      expect(sheet).toMatchObject({
        subtitle: '2 layer constraints need attention',
        subtitleTone: 'warning',
      });
      const layerOrder = stepper(sheet);
      expect(layerOrder).toMatchObject({
        support: 'supported',
        readout: '',
        action: { label: 'Edit…', disabled: false },
      });
      expect(layerOrder.previous).toBeUndefined();
      expect(layerOrder.note).toEqual({ kind: 'status', text: '2 constraints' });
      expect(
        sheet.sections.find((section) => section.id === 'pose')?.notice?.actions?.[0]
      ).toMatchObject({ disabled: false });
    });

    it('keeps a 3D figure’s flag on its row alone: no warning header, no notice (D13)', () => {
      const waiting = {
        ...SPATIAL,
        layerOrder: held(twoConstraintRecord({ attention: { reason: 'route-3d', count: 2 } })),
      };
      const sheet = sheetFor(waiting);
      expect(sheet.subtitle).toBeUndefined();
      expect(sheet.subtitleTone).toBeUndefined();
      expect(sheet.sections.find((section) => section.id === 'pose')?.notice).toBeUndefined();
      expect(stepper(sheet).note?.text).toBe(
        'Layer order works on flat figures. Its 2 constraints are kept for when it folds flat again.'
      );
    });

    it('opens on a figure whose creases changed since the fold, as it is now (D12)', () => {
      const d = deps({ stale: true });
      const layerOrder = stepper(sheetFor({ ...SOLVED, layerOrder: held() }, d));
      expect(layerOrder.action).toMatchObject({ label: 'Edit…', disabled: false });
      // ‹ › wait: the solutions of its fold are not its creases' now (H6); Refold or Edit… first.
      expect(layerOrder.next).toMatchObject({
        disabled: true,
        hint: 'Its creases changed since it was folded',
      });
    });

    it('holds Edit… on a 3D figure with why, stepping on as before when no record waits on it', () => {
      const several = {
        ...SPATIAL,
        folded3d: {
          ...SPATIAL.folded3d!,
          find_another_overlap_valid: true,
          discovered_fold_cases: 2,
          current_fold_case: 2,
        },
      } as OristudioCpFoldedFigureEntry;
      const layerOrder = stepper(sheetFor(several));
      expect(layerOrder).toMatchObject({ support: 'supported', readout: '2 of 2+' });
      expect(layerOrder.next?.disabled).toBe(false);
      expect(layerOrder.action).toMatchObject({
        disabled: true,
        hint: 'Layer order works on flat figures',
      });
      expect(layerOrder.note).toBeUndefined();
    });

    it('keeps a 3D figure’s constraints for when it folds flat again, with no pager (D13)', () => {
      const kept = stepper(sheetFor({ ...SPATIAL, layerOrder: held() }));
      expect(kept).toMatchObject({
        readout: '',
        support: 'unsupported',
        reason: 'Layer order works on flat figures',
        note: {
          kind: 'reason',
          text: 'Layer order works on flat figures. Its 2 constraints are kept for when it folds flat again.',
        },
        // Short on the button: the row says the rest (the toolbar's tooltip says it all).
        action: { label: 'Edit…', disabled: true, hint: 'Layer order works on flat figures' },
      });
      expect(kept.previous).toBeUndefined();
      expect(kept.next).toBeUndefined();
    });

    it('holds Edit… with the row’s reason on a figure whose fold found no layer order (D3)', () => {
      const none = {
        ...FLAT,
        displayStyle: 'Transparent3',
        snapshot: {
          ...FLAT.snapshot!,
          discovered_fold_cases: 0,
          current_fold_case: 0,
          find_another_overlap_valid: false,
        },
      } as OristudioCpFoldedFigureEntry;
      expect(stepper(sheetFor(none))).toMatchObject({
        support: 'unsupported',
        reason: 'Layer order couldn’t be determined for this figure.',
        action: {
          label: 'Edit…',
          disabled: true,
          hint: 'Layer order couldn’t be determined for this figure.',
        },
      });
    });

    it('says a newer build’s order can’t be changed here, and holds everything', () => {
      const newer = {
        ...SOLVED,
        layerOrder: { kind: 'newer', saved: {} },
      } as OristudioCpFoldedFigureEntry;
      const layerOrder = stepper(sheetFor(newer));
      const why = 'Made with a newer Ori Studio: its layer constraints can’t be changed here.';
      expect(layerOrder).toMatchObject({
        note: { kind: 'reason', text: why },
        action: { disabled: true, hint: why },
        next: { disabled: true, hint: why },
        previous: { disabled: true, hint: why },
      });
    });

    it('keeps Edit… live on a figure reopened from a file, the pager waiting as before', () => {
      const d = deps();
      const reopened = { ...SOLVED, handle: null } as OristudioCpFoldedFigureEntry;
      const layerOrder = stepper(sheetFor(reopened, d));
      expect(layerOrder).toMatchObject({
        support: 'supported',
        readout: '2 of 3+',
        action: { disabled: false },
      });
      for (const verb of [layerOrder.previous, layerOrder.next]) {
        expect(verb).toMatchObject({
          disabled: true,
          hint: 'Refold to change how this figure looks',
        });
      }
      layerOrder.action?.run();
      expect(d.openLayerOrder).toHaveBeenCalledWith(reopened);
    });

    it('waits with the pager while the figure folds', () => {
      const layerOrder = stepper(
        sheetFor({ ...SOLVED, status: 'loading' } as OristudioCpFoldedFigureEntry)
      );
      expect(layerOrder.action).toMatchObject({
        disabled: true,
        hint: 'Its layer order is being found',
      });
    });
  });

  describe('the Layer order row on a constrained figure, from its solutions cursor (H6)', () => {
    afterEach(() => {
      dropFoldedSolutionCursor();
      gateway.open.mockReset();
    });
    const held = () => {
      const made = foldedFigureLayerOrder(twoConstraintRecord());
      if (!made.ok) throw new Error('the fixture record encodes');
      return made.layerOrder;
    };
    const CONSTRAINED = {
      ...FLAT,
      snapshot: { ...FLAT.snapshot!, outcome: 'Solved', shown_order: 'given' },
      layerOrder: held(),
    } as OristudioCpFoldedFigureEntry;

    /** A press landed the figure on `index` of `n`. */
    async function at(
      figure: OristudioCpFoldedFigureEntry,
      index: number,
      n: number,
      { exact = true, counted = true } = {}
    ) {
      gateway.open.mockReturnValueOnce(
        scriptedSolutionCursor([landedAt(twoConstraintRecord(), index, n, { exact, counted })])
      );
      await seatFoldedSolutionCursor(figure, twoConstraintRecord());
    }

    it('reads where the cursor stands in the frontier’s words, its note kept', async () => {
      // Until the count is final the index counts the solutions found so far, not their rank (E9): no total.
      await at(CONSTRAINED, 2, 3, { exact: false });
      expect(stepper(sheetFor(CONSTRAINED))).toMatchObject({
        readout: 'Solution 2',
        note: { kind: 'status', text: '2 constraints' },
        previous: { disabled: false },
        next: { disabled: false },
      });
      // And ‹ stays at the first found: the count may yet list one before it.
      await at(CONSTRAINED, 1, 3, { exact: false });
      expect(stepper(sheetFor(CONSTRAINED))).toMatchObject({
        readout: 'Solution 1',
        previous: { disabled: false },
      });
      await at(CONSTRAINED, 1, 3);
      expect(stepper(sheetFor(CONSTRAINED))).toMatchObject({
        readout: '1 of 3',
        previous: { disabled: true, hint: 'This is its first solution' },
      });
      await at(CONSTRAINED, 3, 3);
      expect(stepper(sheetFor(CONSTRAINED))).toMatchObject({
        readout: '3 of 3',
        next: { disabled: true, hint: 'This is its last solution' },
      });
      // Too large to count (D7): it steps on, with no total.
      await at(CONSTRAINED, 3, 1, { exact: false, counted: false });
      expect(stepper(sheetFor(CONSTRAINED))).toMatchObject({
        readout: 'Solution 3',
        next: { disabled: false },
      });
    });

    it('reads nothing once the figure holds another fold or record, or turned over', async () => {
      await at(CONSTRAINED, 2, 3);
      expect(stepper(sheetFor({ ...CONSTRAINED, handle: 9 })).readout).toBe('');
      const back = {
        ...CONSTRAINED,
        snapshot: { ...CONSTRAINED.snapshot!, model: { ...MODEL, state: 'Back1' } },
      };
      expect(stepper(sheetFor(back as OristudioCpFoldedFigureEntry)).readout).toBe('');
      dropFoldedSolutionCursor();
      expect(stepper(sheetFor(CONSTRAINED)).readout).toBe('');
    });

    it('steps a constrained figure reopened from a file: the press folds it as it goes', () => {
      const reopened = { ...CONSTRAINED, handle: null } as OristudioCpFoldedFigureEntry;
      const layerOrder = stepper(sheetFor(reopened));
      expect(layerOrder).toMatchObject({
        support: 'supported',
        readout: '',
        previous: { disabled: false },
        next: { disabled: false },
        action: { disabled: false },
      });
      expect(gateway.open).not.toHaveBeenCalled();
    });
  });

  it('pins every style field its surface policy applies, on both kinds', () => {
    // The Properties sheet shows exactly the policy's `applies` (§5 of the
    // paper style plan): what the user can pin and what the renderer honours
    // are one list. The kernel model's colours reach it through the same pins.
    for (const [figure, surface] of [
      [FLAT, 'folded-flat'],
      [SPATIAL, 'folded-3d'],
    ] as const) {
      const written = new Set<string>();
      const d = deps({
        writeOverride: vi.fn((f: string) => written.add(f)),
        commitOverrides: vi.fn((edits: readonly { field: string }[]) =>
          edits.forEach((edit) => written.add(edit.field))
        ),
      });
      for (const f of sheetFor(figure, d).sections.flatMap((s) => s.fields)) {
        if (f.undoLabel !== 'Change paper style') continue;
        if (f.kind === 'color') f.update('#123456');
        else if (f.kind === 'toggle') f.commit(false);
        else if (f.kind === 'number') f.commit(1);
      }
      expect([...written].sort(), surface).toEqual(
        [...PAPER_STYLE_POLICIES[surface].applies].sort()
      );
    }
  });

  it('disables side with its reason on a 3D figure, offers its light, and adds the camera', () => {
    const sheet = sheetFor(SPATIAL);
    expect(sheet.sections.map((s) => s.id)).toEqual([
      'render',
      'pose',
      'camera',
      'spread',
      'appearance',
      'placement',
    ]);
    // Its pose is its camera: its turn on the page stays with where it sits.
    expect(sheet.sections.find((s) => s.id === 'pose')?.fields.map((f) => f.id)).toEqual([
      'side',
      'layerOrder',
    ]);
    expect(sheet.sections.find((s) => s.id === 'placement')?.fields.map((f) => f.id)).toEqual([
      'scale',
      'rotation',
    ]);
    // Shown disabled, with the Style menu's own hint: a control that vanished
    // between figure kinds would read as a bug.
    expect(field(sheet, 'side')).toMatchObject({
      support: 'unsupported',
      reason: 'Turn a 3D model with Other side',
    });
    expect(visibleIds(sheet)).toContain('side');
    // Re-pinned for D7: the shadow is the flat figure's own option and is not
    // offered on a 3D figure at all (it used to be offered disabled); the 3D
    // figure has the paper style's light instead, as its policy applies it.
    expect(visibleIds(sheet)).not.toContain('shadows');
    expect(visibleIds(sheet)).toContain('lighting');
    // Not the fold pens: both folded figures draw every fold as an edge
    // (D6, Phase 9), so neither offers the simulator's fold controls.
    for (const id of ['foldsAsEdges', 'creaseStyle', 'mountainColor', 'valleyColor']) {
      expect(visibleIds(sheet)).not.toContain(id);
      expect(visibleIds(sheetFor(FLAT))).not.toContain(id);
    }
    expect(field(sheet, 'lighting')).toMatchObject({ support: 'supported', value: true });
    expect(field(sheet, 'frontColor').support).toBe('supported');
    expect(visibleIds(sheetFor(FLAT))).not.toContain('lighting');
  });

  it('steps an unconstrained 3D figure on as its toolbar does, and holds ‹, which has nowhere to go in 3D', () => {
    const d = deps();
    const several = {
      ...SPATIAL,
      folded3d: {
        ...SPATIAL.folded3d!,
        find_another_overlap_valid: true,
        discovered_fold_cases: 2,
        current_fold_case: 2,
      },
    } as OristudioCpFoldedFigureEntry;
    const layerOrder = stepper(sheetFor(several, d));
    expect(layerOrder).toMatchObject({ support: 'supported', readout: '2 of 2+' });
    expect(layerOrder.previous).toMatchObject({
      disabled: true,
      hint: 'Stepping back works on flat figures',
    });
    expect(layerOrder.next?.disabled).toBe(false);
    layerOrder.next?.run();
    expect(d.foldAnother).toHaveBeenCalledWith(several);
    // One solution: the toolbar's Another solution is held too, and says why here.
    expect(stepper(sheetFor(SPATIAL)).next).toMatchObject({
      disabled: true,
      hint: 'This figure has one solution',
    });
  });

  it('disables every appearance field with the Refold reason on a figure that is not ready', () => {
    const stale = { ...FLAT, status: 'stale', handle: null } as OristudioCpFoldedFigureEntry;
    const sheet = sheetFor(stale);
    const held = sheet.sections.filter((s) => ['render', 'pose', 'appearance'].includes(s.id));
    for (const f of held.flatMap((s) => s.fields)) {
      // A flat figure's turn is where it sits on the page, and stays editable.
      if (f.support === 'not-applicable' || f.id === 'rotation') continue;
      expect(f.support, f.id).toBe('unsupported');
      expect(f.reason, f.id).toBe('Refold to change how this figure looks');
    }
    // Placement is where the figure sits, and moving a reopened figure is fine.
    expect(field(sheet, 'scale').support).toBe('supported');
    expect(field(sheet, 'rotation').support).toBe('supported');
    // Reopened from a file: it reads what it was saved showing.
    expect(stepper(sheet).readout).toBe('2 of 3+');
    expect(sheet.subtitle).toBe('Stale');
  });

  it('waits while a step folds, as the Diagram’s pager waits for a capture', () => {
    // Mid-step: the figure keeps its picture and its place among its orders.
    const stepping = { ...FLAT, status: 'loading' } as OristudioCpFoldedFigureEntry;
    const layerOrder = stepper(sheetFor(stepping));
    expect(layerOrder).toMatchObject({ support: 'supported', readout: '2 of 3+' });
    expect(layerOrder.reason).toBeUndefined();
    for (const verb of [layerOrder.previous, layerOrder.next]) {
      expect(verb).toMatchObject({ disabled: true, hint: 'Its layer order is being found' });
    }
    // The first fold, with nothing folded yet: nothing to read out.
    expect(stepper(sheetFor(FIGURE)).readout).toBe('');
  });

  it('routes the discrete appearance fields through one-entry setters', () => {
    const d = deps();
    const sheet = sheetFor(FLAT, d);
    const style = field(sheet, 'displayStyle');
    if (style.kind !== 'segmented') throw new Error('segmented');
    // The kind's choices in the Style menu's order and words.
    expect(style.options.map((o) => o.label)).toEqual(['Paper', 'Wireframe', 'X-ray']);
    style.commit('Wire2');
    expect(d.setDisplayStyle).toHaveBeenCalledWith('Wire2');

    const side = field(sheet, 'side');
    if (side.kind !== 'segmented') throw new Error('segmented');
    expect(side.value).toBe('Front0');
    expect(side.options.map((o) => o.label)).toEqual(['Front', 'Back']);
    side.commit('Back1');
    expect(d.commitModel).toHaveBeenCalledWith({ state: 'Back1' });

    const shadows = field(sheet, 'shadows');
    if (shadows.kind !== 'toggle') throw new Error('toggle');
    shadows.commit(true);
    expect(d.commitModel).toHaveBeenCalledWith({ display_shadows: true });
  });

  it('holds Paper back from a fold with no layer order, saying why', () => {
    const optionsOf = (figure: OristudioCpFoldedFigureEntry) => {
      const style = field(sheetFor(figure), 'displayStyle');
      if (style.kind !== 'segmented') throw new Error('segmented');
      return style.options.map(({ id, reason }) => [id, reason]);
    };
    const unordered: OristudioCpFoldedFigureEntry = {
      ...FLAT,
      displayStyle: 'Transparent3',
      snapshot: {
        ...FLAT.snapshot!,
        display_style: 'Transparent3',
        outcome: 'Contradiction',
        discovered_fold_cases: 0,
      },
    };
    expect(optionsOf(unordered)).toEqual([
      ['Paper5', 'This fold has no layer order, so it can’t be drawn as paper'],
      ['Wire2', undefined],
      ['Transparent3', undefined],
    ]);
    expect(optionsOf(FLAT).every(([, reason]) => reason === undefined)).toBe(true);
  });

  it('moves no control off what it called: each moved row dispatches as it did, under the same label', () => {
    // What each did before the pane took the Step pane's layout, from the
    // catalog as it stood (Render as a select in Appearance, Side in
    // Appearance, Rotation in Placement): the same field id, the same undo
    // label, the same call with the same arguments.
    const BEFORE: Record<
      string,
      { undoLabel: string; drive: (f: PropertyField) => void; call: [string, unknown[]] }
    > = {
      displayStyle: {
        undoLabel: 'Change folded display style',
        drive: (f) => f.kind === 'segmented' && f.commit('Transparent3'),
        call: ['setDisplayStyle', ['Transparent3']],
      },
      side: {
        undoLabel: 'Change folded model',
        drive: (f) => f.kind === 'segmented' && f.commit('Back1'),
        call: ['commitModel', [{ state: 'Back1' }]],
      },
      rotation: {
        undoLabel: 'Rotate folded form',
        drive: (f) => f.kind === 'number' && f.commit(180),
        call: ['setPlacement', [{ rotation: Math.PI }, 'Rotate folded form']],
      },
    };
    for (const figure of [FLAT, SPATIAL]) {
      for (const [id, expected] of Object.entries(BEFORE)) {
        const d = deps();
        const found = field(sheetFor(figure, d), id);
        expect(found.undoLabel, id).toBe(expected.undoLabel);
        expected.drive(found);
        const [name, args] = expected.call;
        // Side is held on a 3D figure (its reason above); the call is the flat figure's.
        if (id === 'side' && figure === SPATIAL) continue;
        expect(
          d[name as keyof FoldedFigurePropertyDeps],
          `${figure.id} ${id}`
        ).toHaveBeenCalledWith(...args);
      }
    }
  });

  it('marks neither side current for a figure in an overlay state', () => {
    const overlay = {
      ...FLAT,
      snapshot: { ...FLAT.snapshot, model: { ...MODEL, state: 'Both2' } },
    } as OristudioCpFoldedFigureEntry;
    const side = field(sheetFor(overlay), 'side');
    expect(side.kind === 'segmented' && side.value).toBeNull();
  });

  it('runs a colour pick as begin once, pins per move, end once', () => {
    // Re-pinned for the paper style (Phase 1): a colour row edits the figure's
    // own pin on that style field, not the kernel model; the model follows
    // through the mirror.
    const d = deps();
    const front = field(sheetFor(FLAT, d), 'frontColor');
    if (front.kind !== 'color') throw new Error('color');
    expect(front.value).toBe('#ffff32');
    expect(front.held).toBe(false);
    expect(front.begin()).toBe(true);
    expect(d.begin).toHaveBeenCalledWith('frontColor');
    front.update('#ff0000');
    expect(d.writeOverride).toHaveBeenCalledWith('paper.front', '#ff0000');
    front.end();
    expect(d.end).toHaveBeenCalledWith('Change paper style');
    expect(d.commitModel).not.toHaveBeenCalled();
  });

  it('shows the effective style, and pins the edge pen whole for the line colour', () => {
    const d = deps({
      style: {
        ...DEFAULT_PAPER_STYLE,
        paper: { front: '#112233', back: '#445566' },
        edges: { ...DEFAULT_PAPER_STYLE.edges, width: 2, color: '#778899' },
      },
    });
    const sheet = sheetFor(FLAT, d);
    expect(['frontColor', 'backColor', 'lineColor'].map((id) => valueOf(sheet, id))).toEqual([
      '#112233',
      '#445566',
      '#778899',
    ]);
    const line = field(sheet, 'lineColor');
    if (line.kind !== 'color') throw new Error('color');
    line.update('#000000');
    expect(d.writeOverride).toHaveBeenCalledWith('edges', {
      ...DEFAULT_PAPER_STYLE.edges,
      width: 2,
      color: '#000000',
    });
  });

  it('pins the edge pen alone with a new line ink, on either figure', () => {
    // Re-pinned for Phase 9: the 3D figure used to draw M/V in the fold pens,
    // so under a mono style its line colour carried onto them. Both folded
    // figures now draw every fold as an edge and read no fold pen, so the
    // line colour is the edge pen and nothing else — under any crease style.
    const mono = applyCreaseStyle(DEFAULT_PAPER_STYLE, 'mono-dashed');
    for (const figure of [SPATIAL, FLAT]) {
      const d = deps({ style: mono });
      const line = field(sheetFor(figure, d), 'lineColor');
      if (line.kind !== 'color') throw new Error('color');
      line.update('#333333');
      expect(d.writeOverride).toHaveBeenCalledTimes(1);
      expect(d.writeOverride).toHaveBeenCalledWith('edges', { ...mono.edges, color: '#333333' });
    }
  });

  it('offers reset only while the row is pinned, and a reset clears the pin as one entry', () => {
    const d = deps({
      overrides: {
        'paper.front': '#ff0000',
        light: { ...DEFAULT_PAPER_STYLE.light, enabled: false },
      },
    });
    const sheet = sheetFor(SPATIAL, d);
    expect(field(sheet, 'frontColor').reset).toBeDefined();
    expect(field(sheet, 'backColor').reset).toBeUndefined();
    expect(field(sheet, 'lineColor').reset).toBeUndefined();
    field(sheet, 'frontColor').reset?.();
    expect(d.commitOverrides).toHaveBeenCalledWith([{ field: 'paper.front', value: undefined }]);
    field(sheet, 'lighting').reset?.();
    expect(d.commitOverrides).toHaveBeenLastCalledWith([{ field: 'light', value: undefined }]);
  });

  it('toggles the 3D figure’s light as a pin', () => {
    const d = deps();
    const light = field(sheetFor(SPATIAL, d), 'lighting');
    if (light.kind !== 'toggle') throw new Error('toggle');
    light.commit(false);
    expect(d.commitOverrides).toHaveBeenCalledWith([
      { field: 'light', value: { ...DEFAULT_PAPER_STYLE.light, enabled: false } },
    ]);
  });

  it('names the display style’s value as what each paper toggle inherits, not the pin’s', () => {
    const display = {
      ...DEFAULT_PAPER_STYLE,
      auxCreases: { ...DEFAULT_PAPER_STYLE.auxCreases, visible: false },
    };
    const sheet = sheetFor(
      SPATIAL,
      deps({
        style: { ...display, light: { ...display.light, enabled: false } },
        inherited: display,
        overrides: { light: { ...display.light, enabled: false } },
      })
    );
    const inheritedOf = (id: string) => {
      const found = field(sheet, id);
      if (found.kind !== 'toggle') throw new Error('toggle');
      return found.inherited;
    };
    expect(valueOf(sheet, 'lighting')).toBe(false);
    expect(inheritedOf('lighting')).toBe(true);
    expect(inheritedOf('auxVisible')).toBe(false);
  });

  it('reports the layer as held on every colour row', () => {
    const sheet = sheetFor(FLAT, deps({ held: true }));
    for (const id of ['frontColor', 'backColor', 'lineColor']) {
      const f = field(sheet, id);
      expect(f.kind === 'color' && f.held).toBe(true);
    }
  });

  it('edits the camera in degrees over the live camera, keeping orient', () => {
    const d = deps();
    const sheet = sheetFor(SPATIAL, d);
    const yaw = field(sheet, 'yaw');
    if (yaw.kind !== 'number') throw new Error('number');
    expect(yaw.value).toBe(90);
    expect(yaw.live?.read()).toBe(90);
    expect(yaw.suffix).toBe('°');
    yaw.commit(180);
    expect(d.setCamera).toHaveBeenCalledWith({
      yaw: Math.PI,
      pitch: -0.5,
      zoom: 2,
      orient: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    });

    const pitch = field(sheet, 'pitch');
    if (pitch.kind !== 'number') throw new Error('number');
    expect(pitch.value).toBeCloseTo(-28.65, 1);
  });

  it('resets one camera axis to the fold view and leaves the rest', () => {
    const d = deps();
    const yaw = field(sheetFor(SPATIAL, d), 'yaw');
    yaw.reset?.();
    expect(d.setCamera).toHaveBeenCalledWith({
      yaw: DEFAULT_FOLDED_3D_CAMERA.yaw,
      pitch: -0.5,
      zoom: 2,
      orient: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    });
  });

  it('clamps zoom to the simulator range', () => {
    const d = deps();
    const zoom = field(sheetFor(SPATIAL, d), 'zoom');
    if (zoom.kind !== 'number') throw new Error('number');
    expect(zoom).toMatchObject({ min: 0.45, max: 4, step: 0.05, value: 2 });
    expect(zoom.normalize?.(9)).toBe(4);
    zoom.commit(0.1);
    expect(d.setCamera).toHaveBeenCalledWith(expect.objectContaining({ zoom: 0.45 }));
    zoom.reset?.();
    expect(d.setCamera).toHaveBeenLastCalledWith(expect.objectContaining({ zoom: 1 }));
  });

  it('reads the camera live while a drag turns the figure', () => {
    let camera: FoldedFigureCamera = { yaw: 0, pitch: 0, zoom: 1 };
    const listeners = new Set<() => void>();
    const d = deps(
      {
        liveCamera: {
          read: () => camera,
          subscribe: (listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
          },
        },
      },
      camera
    );
    const yaw = field(sheetFor(SPATIAL, d), 'yaw');
    if (yaw.kind !== 'number') throw new Error('number');
    camera = { yaw: Math.PI / 4, pitch: 0, zoom: 1 };
    expect(yaw.live?.read()).toBe(45);
    // A commit mid-drag writes over the live frame, not the stored camera.
    yaw.commit(10);
    expect(d.setCamera).toHaveBeenCalledWith(expect.objectContaining({ pitch: 0, zoom: 1 }));
  });

  it('edits placement in the canvas gesture’s own terms', () => {
    const d = deps();
    const sheet = sheetFor(FLAT, d);
    const scale = field(sheet, 'scale');
    if (scale.kind !== 'number') throw new Error('number');
    expect(scale.value).toBe(1.5);
    scale.commit(0);
    expect(d.setPlacement).toHaveBeenCalledWith({ scale: 0.05 }, 'Resize folded form');

    const rotation = field(sheet, 'rotation');
    if (rotation.kind !== 'number') throw new Error('number');
    expect(rotation.value).toBe(90);
    rotation.commit(-45);
    const [patch, label] = (d.setPlacement as ReturnType<typeof vi.fn>).mock.calls.at(-1) as [
      { rotation: number },
      string,
    ];
    expect(patch.rotation).toBeCloseTo(-Math.PI / 4);
    expect(label).toBe('Rotate folded form');
  });
});

describe('the Spread section', () => {
  const record = (spread: LayerSpreadOptions = DEFAULT_CONNECTED_SPREAD) => ({
    kind: 'record' as const,
    spread,
  });
  const spreadOn = (spread?: LayerSpreadOptions, figure = FLAT): OristudioCpFoldedFigureEntry => ({
    ...figure,
    spread: record(spread),
  });
  const spreadIds = (sheet: PropertySheet) =>
    sheet.sections.find((s) => s.id === 'spread')?.fields.map((f) => f.id);
  function toggle(sheet: PropertySheet): ToggleField {
    const found = field(sheet, 'spreadLayers');
    if (found.kind !== 'toggle') throw new Error('toggle');
    return found;
  }
  function slider(sheet: PropertySheet, id: string): SliderField {
    const found = field(sheet, id);
    if (found.kind !== 'slider') throw new Error('slider');
    return found;
  }
  function segmented(sheet: PropertySheet, id: string): SegmentedField {
    const found = field(sheet, id);
    if (found.kind !== 'segmented') throw new Error('segmented');
    return found;
  }

  it('offers Spread layers alone while off, and turns it on from the most recent spread', () => {
    const wide = { ...DEFAULT_CONNECTED_SPREAD, amount: 1.2 };
    const d = deps({ spreadStarts: () => ({ ...DEFAULT_SPREAD_STARTS, any: wide }) });
    const sheet = sheetFor(FLAT, d);
    expect(spreadIds(sheet)).toEqual(['spreadLayers']);
    expect(toggle(sheet)).toMatchObject({
      label: 'Spread layers',
      support: 'supported',
      value: false,
    });
    expect(toggle(sheet).note).toBeUndefined();
    toggle(sheet).commit(true);
    expect(d.setSpread).toHaveBeenCalledWith(record(wide));
    toggle(sheetFor(spreadOn(), d)).commit(false);
    expect(d.setSpread).toHaveBeenLastCalledWith(null);
  });

  it('lays a Default spread out as the spread rows do: kind, Amount with its reset, and the reveal pad', () => {
    const d = deps();
    const sheet = sheetFor(spreadOn(), d);
    expect(spreadIds(sheet)).toEqual([
      'spreadLayers',
      'spreadKind',
      'spreadAmount',
      'spreadReveal',
    ]);
    expect(field(sheet, 'spreadKind')).toMatchObject({
      label: 'Spread by',
      value: 'connected',
      options: [
        { id: 'connected', label: 'Default' },
        { id: 'affine', label: 'Affine' },
        { id: 'depth', label: 'Depth' },
      ],
    });
    const amount = slider(sheet, 'spreadAmount');
    expect(amount).toMatchObject({
      label: 'Amount',
      ariaLabel: 'Spread amount',
      value: 7,
      min: 0,
      max: 100,
      step: 1,
    });
    expect(amount.valueText?.(7)).toBe('7%');
    // A drag is one gesture under the pane's own owner, one entry.
    expect(amount.begin()).toBe(true);
    expect(d.begin).toHaveBeenCalledWith('spread-amount');
    amount.update(30);
    expect(d.writeSpread).toHaveBeenCalledWith({
      verb: 'spread-amount',
      amount: 0.6,
      kind: 'connected',
    });
    amount.end();
    expect(d.end).toHaveBeenCalledWith('Change layer spread');
    amount.reset?.();
    expect(d.setSpread).toHaveBeenLastCalledWith(record(DEFAULT_CONNECTED_SPREAD));

    const reveal = field(sheet, 'spreadReveal');
    if (reveal.kind !== 'reveal') throw new Error('reveal');
    expect(reveal).toMatchObject({
      label: 'Layer reveal',
      value: [0.8, 0.6],
      support: 'supported',
    });
    reveal.begin();
    expect(d.begin).toHaveBeenLastCalledWith('spread-reveal');
    reveal.update([1, 0]);
    expect(d.writeSpread).toHaveBeenLastCalledWith({ verb: 'spread-reveal', reveal: [1, 0] });
    reveal.reset?.();
    expect(d.setSpread).toHaveBeenLastCalledWith(record(DEFAULT_CONNECTED_SPREAD));
  });

  it('hands each slider a value on its grid, so a drag’s release opens no second gesture', () => {
    // 1.13 × 50 and 0.57 × 100 are 56.49999999999999 and 56.99999999999999 in floats:
    // the amount, in whole percents, rounds its 56.5 up.
    expect(
      slider(sheetFor(spreadOn({ ...DEFAULT_CONNECTED_SPREAD, amount: 1.13 })), 'spreadAmount')
        .value
    ).toBe(57);
    const affine = sheetFor(spreadOn({ ...DEFAULT_AFFINE_SPREAD, skew: 0.57 }));
    expect(slider(affine, 'spreadSkew').value).toBe(57);
    expect(slider(affine, 'spreadAmount').value).toBe(3);
  });

  it('switches kind from what the starts say, and lays Depth out with its compass', () => {
    const d = deps();
    segmented(sheetFor(spreadOn(), d), 'spreadKind').commit('depth');
    expect(d.setSpread).toHaveBeenCalledWith(record(DEFAULT_DEPTH_SPREAD));

    const sheet = sheetFor(spreadOn(DEFAULT_DEPTH_SPREAD), d);
    expect(spreadIds(sheet)).toEqual([
      'spreadLayers',
      'spreadKind',
      'spreadAmount',
      'spreadDirection',
    ]);
    // No reset on a depth amount, as the spread rows have it. Whole percents:
    // Depth's 2.5% shows at 3%, and its 0.5% end rounds in to 1%.
    expect(slider(sheet, 'spreadAmount')).toMatchObject({ value: 3, min: 1, max: 20, step: 1 });
    expect(slider(sheet, 'spreadAmount').reset).toBeUndefined();
    expect(slider(sheet, 'spreadAmount').valueText?.(3)).toBe('3% of the model');
    const direction = field(sheet, 'spreadDirection');
    if (direction.kind !== 'direction') throw new Error('direction');
    expect(direction).toMatchObject({
      label: 'Direction',
      groupLabel: 'Spread direction',
      value: 'down',
    });
    expect(direction.options).toHaveLength(8);
    expect(direction.options[0]).toEqual({ id: 'up-left', label: 'Deeper layers up and left' });
    direction.commit('up');
    expect(d.setSpread).toHaveBeenLastCalledWith(record({ ...DEFAULT_DEPTH_SPREAD, toward: 'up' }));
  });

  it('credits affine spreading beside Spread by while Affine is chosen, and only then', () => {
    expect(segmented(sheetFor(spreadOn(DEFAULT_AFFINE_SPREAD)), 'spreadKind').credit).toBe(
      'affine-spread'
    );
    expect(segmented(sheetFor(spreadOn()), 'spreadKind').credit).toBeUndefined();
    expect(
      segmented(sheetFor(spreadOn(DEFAULT_DEPTH_SPREAD)), 'spreadKind').credit
    ).toBeUndefined();
  });

  it('lays Affine out with Keep still, Skew and Axis', () => {
    const d = deps();
    const sheet = sheetFor(spreadOn(DEFAULT_AFFINE_SPREAD), d);
    expect(spreadIds(sheet)).toEqual([
      'spreadLayers',
      'spreadKind',
      'spreadAmount',
      'spreadKeep',
      'spreadSkew',
      'spreadAxis',
    ]);
    expect(field(sheet, 'spreadKeep')).toMatchObject({ label: 'Keep still', value: 'top' });
    expect(field(sheet, 'spreadKeep').help).toContain('The layer that does not move');
    segmented(sheet, 'spreadKeep').commit('bottom');
    expect(d.setSpread).toHaveBeenLastCalledWith(
      record({ ...DEFAULT_AFFINE_SPREAD, keep: 'bottom' })
    );
    expect(slider(sheet, 'spreadSkew')).toMatchObject({ ariaLabel: 'Spread skew', value: 100 });
    slider(sheet, 'spreadSkew').begin();
    expect(d.begin).toHaveBeenLastCalledWith('spread-skew');
    slider(sheet, 'spreadSkew').update(40);
    expect(d.writeSpread).toHaveBeenLastCalledWith({ verb: 'spread-skew', skew: 0.4 });
    expect(slider(sheet, 'spreadAxis')).toMatchObject({
      ariaLabel: 'Spread axis',
      value: 81,
      min: 0,
      max: 179,
    });
    expect(slider(sheet, 'spreadAxis').valueText?.(81)).toBe('Axis at 81° on the sheet');
  });

  it.each<[string, OristudioCpFoldedFigureEntry, string]>([
    [
      'a fold with no layer order',
      { ...FLAT, snapshot: { ...FLAT.snapshot!, discovered_fold_cases: 0 } },
      'This fold has no layer order, so it has no layers to spread',
    ],
    [
      'the Wireframe look',
      { ...FLAT, displayStyle: 'Wire2' },
      'Only the Paper and X-ray looks can spread their layers',
    ],
    ['a figure reopened without its scene', { ...FLAT, handle: null }, 'Refold to show the spread'],
  ])(
    'holds every row on %s, the setting kept, and says why under Spread layers',
    (_case, figure, reason) => {
      for (const shown of [figure, spreadOn(DEFAULT_CONNECTED_SPREAD, figure)]) {
        const sheet = sheetFor(shown);
        expect(toggle(sheet)).toMatchObject({
          support: 'unsupported',
          reason,
          note: { kind: 'reason', text: reason },
          value: shown.spread != null,
        });
        for (const f of sheet.sections.find((s) => s.id === 'spread')!.fields) {
          expect(f.support, f.id).toBe('unsupported');
          expect(f.reason, f.id).toBe(reason);
        }
      }
      // Rows stay in place while held: the spread's own rows are all there.
      expect(spreadIds(sheetFor(spreadOn(DEFAULT_CONNECTED_SPREAD, figure)))).toEqual([
        'spreadLayers',
        'spreadKind',
        'spreadAmount',
        'spreadReveal',
      ]);
    }
  );

  it.each<[OristudioCpFold3dVerdict, string]>([
    [{ verdict: 'local_crossing', vertices: 1 }, 'supported'],
    [{ verdict: 'transversal_crossing', crossings: 1 }, 'supported'],
    [{ verdict: 'no_layer_order', reason: { code: 'search_failed', component: 0 } }, 'unsupported'],
  ])('holds Spread layers on a 3D figure only with no layer order: %o', (verdict, support) => {
    const folded3d = { ...SPATIAL.folded3d!, crossings: [], crossing_count: 0, verdict };
    expect(toggle(sheetFor({ ...SPATIAL, folded3d })).support).toBe(support);
  });

  it('spreads under X-ray, and a reopened figure that kept its scene', () => {
    const square = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
    ];
    const scene = {
      schema_version: 3,
      flipped: false,
      sheet: 1,
      faces: [{ outline: square, points: [0, 1, 2], front_up: true, edges: [] }],
      subfaces: [{ polygon: square, faces_top_to_bottom: [0] }],
      aux_lines: [],
      sheet_points: square,
    };
    for (const figure of [
      { ...spreadOn(), displayStyle: 'Transparent3' as const },
      { ...spreadOn(), handle: null, spreadScene: scene },
    ]) {
      const sheet = sheetFor(figure);
      for (const f of sheet.sections.find((s) => s.id === 'spread')!.fields)
        expect(f.support, f.id).toBe('supported');
      expect(toggle(sheet).note).toBeUndefined();
    }
  });

  it('keeps the switch and Spread by for a spread the canvas couldn’t draw, and holds Default’s own values', () => {
    const d = deps({ spreadStatus: 'unavailable' });
    const sheet = sheetFor(spreadOn(), d);
    const reason = 'These layers couldn’t be spread';
    expect(toggle(sheet)).toMatchObject({
      support: 'supported',
      value: true,
      note: { kind: 'reason', text: reason },
    });
    for (const id of ['spreadAmount', 'spreadReveal']) {
      expect(field(sheet, id)).toMatchObject({ support: 'unsupported', reason });
    }
    // Affine and Depth need no solve: another kind is the way on.
    expect(field(sheet, 'spreadKind').support).toBe('supported');
    segmented(sheet, 'spreadKind').commit('affine');
    expect(d.setSpread).toHaveBeenCalledWith(record(DEFAULT_AFFINE_SPREAD));
    toggle(sheet).commit(false);
    expect(d.setSpread).toHaveBeenLastCalledWith(null);
    // Preparing says nothing: the figure draws flat until its solve lands.
    expect(toggle(sheetFor(spreadOn(), deps({ spreadStatus: 'preparing' }))).note).toBeUndefined();
  });

  it('holds a newer build’s spread, on, with why', () => {
    const newer = {
      ...FLAT,
      spread: { kind: 'newer' as const, saved: { spread: { kind: 'radial' } } },
    };
    const sheet = sheetFor(newer);
    expect(spreadIds(sheet)).toEqual(['spreadLayers']);
    expect(toggle(sheet)).toMatchObject({
      support: 'unsupported',
      value: true,
      note: { text: 'Made with a newer Ori Studio: its layer spread can’t be changed here.' },
    });
  });

  it('holds Shadow while the layers are spread, and only then', () => {
    const shadow = 'Spread layers draw without shadows';
    expect(field(sheetFor(spreadOn()), 'shadows')).toMatchObject({
      support: 'unsupported',
      reason: shadow,
      note: { kind: 'reason', text: shadow },
    });
    // While a solve runs too: the spread is on its way, and Shadow must not flicker.
    expect(
      field(sheetFor(spreadOn(), deps({ spreadStatus: 'preparing' })), 'shadows').support
    ).toBe('unsupported');
    for (const [figure, status] of [
      [FLAT, null],
      [{ ...spreadOn(), displayStyle: 'Wire2' as const }, null],
      [spreadOn(), 'unavailable' as const],
    ] as const) {
      const shadows = field(sheetFor(figure, deps({ spreadStatus: status })), 'shadows');
      expect(shadows.support).toBe('supported');
      expect(shadows).not.toHaveProperty('note');
    }
  });
});

it('offers a 3D spread up to 100%, doubling the former maximum without changing saved amounts', () => {
  const d = deps();
  const before = sheetFor(SPATIAL, d);
  const toggle = field(before, 'spreadLayers') as ToggleField;
  expect(toggle.support).toBe('supported');
  toggle.commit(true);
  expect(d.setSpread).toHaveBeenCalledWith({ kind: 'spatial', version: 1, amount: 1 });
  const shown = sheetFor({ ...SPATIAL, spread: { kind: 'spatial', version: 1, amount: 2 } }, d);
  expect(shown.sections.find((s) => s.id === 'spread')!.fields.map((f) => f.id)).toEqual([
    'spreadLayers',
    'spreadAmount',
  ]);
  const amount = field(shown, 'spreadAmount') as SliderField;
  expect(amount).toMatchObject({ min: 0, max: 100, value: 50, protocol: 'continuous' });
  amount.begin();
  amount.update(75);
  amount.end();
  expect(d.begin).toHaveBeenCalledWith('spread-amount');
  expect(d.writeSpread).toHaveBeenCalledWith({ verb: 'spread-amount', amount: 3 });
  expect(d.end).toHaveBeenCalledWith('Change layer spread');
  expect(
    field(
      sheetFor({ ...SPATIAL, spread: { kind: 'spatial', version: 1, amount: 0.57 } }),
      'spreadAmount'
    )
  ).toMatchObject({ value: 14 });
  amount.begin();
  amount.update(100);
  amount.end();
  expect(d.writeSpread).toHaveBeenLastCalledWith({ verb: 'spread-amount', amount: 4 });
  expect(
    field(
      sheetFor({ ...SPATIAL, spread: { kind: 'spatial', version: 1, amount: 4 } }),
      'spreadAmount'
    )
  ).toMatchObject({ max: 100, value: 100 });
});

it('lets a spatial recipe be disabled after the figure is refolded flat', () => {
  const d = deps();
  const held = field(
    sheetFor({ ...FLAT, spread: { kind: 'spatial', version: 1, amount: 1 } }, d),
    'spreadLayers'
  ) as ToggleField;
  expect(held).toMatchObject({
    support: 'supported',
    value: true,
    note: { text: 'Turn spread off and on to use this figure’s spread' },
  });
  held.commit(false);
  expect(d.setSpread).toHaveBeenCalledWith(null);
});

/**
 * The Held face row (`implementation-plans/hold-still-face.md`, D9): in Pose
 * after Side, a flat figure's only; the value, Pick (the toolbar's Hold still)
 * and, while it holds anything but the middle, the reset on the left.
 */
describe('the Held face row', () => {
  const MIDDLE: HeldFaceRow = { held: 'middle', canPick: true, spot: null };

  function heldDeps(row: HeldFaceRow | null, more: Partial<FoldedFigurePropertyDeps> = {}) {
    return deps({
      heldFace: vi.fn(() => row),
      holdingStill: vi.fn(() => false),
      holdStill: vi.fn(),
      releaseHeldFace: vi.fn(),
      ...more,
    });
  }

  function heldFace(sheet: PropertySheet): ActionField {
    const found = field(sheet, 'heldFace');
    if (found.kind !== 'action') throw new Error('an action row');
    return found;
  }

  it('sits in Pose after Side, on a flat figure, and on no 3D one', () => {
    const flat = sheetFor(FLAT, heldDeps(MIDDLE));
    expect(flat.sections.find((s) => s.id === 'pose')?.fields.map((f) => f.id)).toEqual([
      'rotation',
      'side',
      'heldFace',
      'layerOrder',
    ]);
    // A 3D figure's pose is its camera.
    const spatial = sheetFor(SPATIAL, heldDeps(MIDDLE));
    expect(spatial.sections.find((s) => s.id === 'pose')?.fields.map((f) => f.id)).toEqual([
      'side',
      'layerOrder',
    ]);
    // Nor on a surface that offers no pick, or with no row to read.
    expect(visibleIds(sheetFor(FLAT))).not.toContain('heldFace');
    expect(visibleIds(sheetFor(FLAT, heldDeps(null)))).not.toContain('heldFace');
  });

  it('reads the middle of the paper, a picked face, or a figure as it was saved', () => {
    expect(heldFace(sheetFor(FLAT, heldDeps(MIDDLE)))).toMatchObject({
      label: 'Held face',
      support: 'supported',
      protocol: 'action',
      readout: 'Middle of the paper',
      action: { label: 'Pick', icon: 'hold-still', disabled: false, pressed: false },
    });
    const picked: HeldFaceRow = { held: 'picked', canPick: true, spot: { x: 1, y: 2 } };
    expect(heldFace(sheetFor(FLAT, heldDeps(picked))).readout).toBe('Picked');
    const saved: HeldFaceRow = { held: 'own-face', canPick: true, spot: null };
    expect(heldFace(sheetFor(FLAT, heldDeps(saved))).readout).toBe('As saved');
  });

  it('offers the reset only while it holds something other than the middle', () => {
    expect(heldFace(sheetFor(FLAT, heldDeps(MIDDLE))).resetVerb).toBeUndefined();
    for (const held of ['picked', 'own-face'] as const) {
      const d = heldDeps({ held, canPick: true, spot: null });
      const reset = heldFace(sheetFor(FLAT, d)).resetVerb;
      expect(reset, held).toMatchObject({
        label: 'Hold the middle of the paper again',
        disabled: false,
      });
      reset?.run();
      expect(d.releaseHeldFace, held).toHaveBeenCalledWith(FLAT);
    }
  });

  it('arms the pick with Pick, and is drawn pressed while it waits', () => {
    const d = heldDeps(MIDDLE);
    const row = heldFace(sheetFor(FLAT, d));
    row.action.run();
    expect(d.holdStill).toHaveBeenCalledWith(FLAT);
    expect(
      heldFace(sheetFor(FLAT, heldDeps(MIDDLE, { holdingStill: () => true }))).action.pressed
    ).toBe(true);
  });

  it('says why no face can be picked, on Pick and on the reset', () => {
    const cases: [HeldFaceRow, OristudioCpFoldedFigureEntry, string][] = [
      [
        { held: 'middle', canPick: false, reason: 'no-sheet', spot: null },
        FLAT,
        'Fold one sheet to pick the face that holds still',
      ],
      [
        { held: 'middle', canPick: false, reason: 'not-ready', spot: null },
        { ...FLAT, status: 'loading' },
        'Folding…',
      ],
      [
        { held: 'middle', canPick: false, reason: 'not-ready', spot: null },
        { ...FLAT, status: 'error', snapshot: null },
        'Refold to change how this figure looks',
      ],
      [
        { held: 'picked', canPick: false, reason: 'blocked', spot: { x: 1, y: 2 } },
        FLAT,
        'Made with a newer Ori Studio: its layer constraints can’t be changed here.',
      ],
      [
        { held: 'own-face', canPick: false, reason: 'no-index', spot: null },
        FLAT,
        'Finding its sheet…',
      ],
    ];
    for (const [row, figure, hint] of cases) {
      const d = heldDeps(row);
      const found = heldFace(sheetFor(figure, d));
      expect(found.action, hint).toMatchObject({ disabled: true, hint });
      if (row.held !== 'middle')
        expect(found.resetVerb, hint).toMatchObject({ disabled: true, hint });
    }
  });
});
