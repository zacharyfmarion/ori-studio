import { describe, expect, it, vi } from 'vitest';
import type { TFunction } from 'i18next';
import { DEFAULT_PAPER_STYLE } from '../../lib/paper/paperStyle';
import type {
  OristudioCpFoldedFigureEntry,
  OristudioCpFoldedFigureStatus,
} from '../../engine/oristudioCpTypes';
import type { ContextMenuItem } from '../../components/ui/contextMenuTypes';
import { buildFoldedFigureActions, type FoldedFigureActionDeps } from './foldedFigureActions';
import { foldedFigureMenuItems, styleMenuItems } from './foldedFigureMenuItems';

const t = ((_key: string, fallback: string) => fallback) as unknown as TFunction;

function makeFigure(
  overrides: Partial<OristudioCpFoldedFigureEntry> = {}
): OristudioCpFoldedFigureEntry {
  const status: OristudioCpFoldedFigureStatus = 'ready';
  return {
    id: 'folded-1',
    title: 'Folded model 1',
    handle: 3,
    sourceKind: 'generated-from-current-cp',
    sourceCpRevision: 1,
    startingFaceId: 1,
    displayStyle: 'Paper5',
    status,
    snapshot: {
      model: { state: 'Front0' },
      find_another_overlap_valid: true,
      discovered_fold_cases: 3,
      current_fold_case: 3,
    },
    renderSnapshot: {},
    placement: { offset: { x: 0, y: 0 }, scale: 1, rotation: 0 },
    error: null,
    ...overrides,
  } as unknown as OristudioCpFoldedFigureEntry;
}

function makeDeps(overrides: Partial<FoldedFigureActionDeps> = {}): FoldedFigureActionDeps {
  return {
    t,
    flip: vi.fn(),
    resetView: vi.fn(),
    setUpright: vi.fn(),
    setDisplayStyle: vi.fn(),
    updateModel: vi.fn(),
    endModelGesture: vi.fn(),
    paperStyle: () => DEFAULT_PAPER_STYLE,
    inheritedPaperStyle: DEFAULT_PAPER_STYLE,
    setAppearance: vi.fn(),
    foldAnother: vi.fn(),
    duplicate: vi.fn(),
    remove: vi.fn(),
    ...overrides,
  };
}

describe('foldedFigureMenuItems', () => {
  it('lists Hold still after Flip as a check row with the pin, checked while the pick waits', () => {
    const holdStill = vi.fn();
    const figure = makeFigure();
    const rowOf = (armed: boolean, canPick = true) => {
      const items = foldedFigureMenuItems(
        figure,
        makeDeps({
          holdStill,
          heldFace: () =>
            canPick
              ? { held: 'middle', canPick: true, spot: null }
              : { held: 'middle', canPick: false, reason: 'no-sheet', spot: null },
          holdingStill: () => armed,
        })
      );
      const ids = items.flatMap((item) =>
        item.kind === 'action' || item.kind === 'checkbox' ? [item.id] : []
      );
      expect(ids.slice(0, 2)).toEqual(['flip', 'hold-still']);
      const row = items.find((item) => item.kind === 'checkbox' && item.id === 'hold-still');
      if (row?.kind !== 'checkbox') throw new Error('no Hold still row');
      return row;
    };
    const idle = rowOf(false);
    expect(idle).toMatchObject({ label: 'Hold still', checked: false, disabled: false });
    expect(idle.icon).not.toBeNull();
    idle.onToggle();
    expect(holdStill).toHaveBeenCalledWith(figure);
    expect(rowOf(true).checked).toBe(true);
    expect(rowOf(false, false)).toMatchObject({
      disabled: true,
      hint: 'Fold one sheet to pick the face that holds still',
    });
  });

  it('lists Layer order… after Another solution as a row with no icon, saying why when it is held', () => {
    const solved = makeFigure({
      snapshot: {
        model: { state: 'Front0' },
        display_style: 'Paper5',
        outcome: 'Solved',
        find_another_overlap_valid: true,
        discovered_fold_cases: 3,
        current_fold_case: 2,
      },
    } as unknown as Partial<OristudioCpFoldedFigureEntry>);
    const openLayerOrder = vi.fn();
    const items = foldedFigureMenuItems(solved, makeDeps({ openLayerOrder }));
    const ids = items.flatMap((item) => (item.kind === 'action' ? [item.id] : []));
    expect(ids.slice(ids.indexOf('another'), ids.indexOf('another') + 2)).toEqual([
      'another',
      'layer-order',
    ]);
    const row = items.find((item) => item.kind === 'action' && item.id === 'layer-order');
    if (row?.kind !== 'action') throw new Error('no Layer order… row');
    expect(row).toMatchObject({ label: 'Layer order…', disabled: false, icon: null });
    expect(row.hint).toBeUndefined();
    row.onSelect();
    expect(openLayerOrder).toHaveBeenCalledWith(solved);

    // Held on a fold that found no layer order: the row's tooltip says why.
    const none = makeFigure({
      snapshot: {
        model: { state: 'Front0' },
        display_style: 'Transparent3',
        discovered_fold_cases: 0,
      },
    } as unknown as Partial<OristudioCpFoldedFigureEntry>);
    const held = foldedFigureMenuItems(none, makeDeps({ openLayerOrder })).find(
      (item) => item.kind === 'action' && item.id === 'layer-order'
    );
    expect(held).toMatchObject({
      disabled: true,
      hint: 'Layer order couldn’t be determined for this figure.',
    });

    // Paper is drawn from that order, so its row is held too, and only its.
    const style = buildFoldedFigureActions(none, makeDeps()).find((item) => item.id === 'style');
    if (style?.kind !== 'group') throw new Error('no Style group');
    const renderAs = styleMenuItems(style).find(
      (item) => item.kind === 'submenu' && item.id === 'display-style'
    );
    if (renderAs?.kind !== 'submenu') throw new Error('no Render as submenu');
    expect(
      renderAs.items.map((item) => item.kind === 'radio' && [item.label, item.disabled, item.hint])
    ).toEqual([
      ['Paper', true, 'This fold has no layer order, so it can’t be drawn as paper'],
      ['Wireframe', false, undefined],
      ['X-ray', false, undefined],
    ]);
  });

  it('renders commands as actions and choice groups as submenus', () => {
    const items = foldedFigureMenuItems(makeFigure(), makeDeps());
    const kinds = new Set(items.map((item) => item.kind));

    expect(kinds.has('action')).toBe(true);
    expect(kinds.has('submenu')).toBe(true);
  });

  function styleMenu(items: ContextMenuItem[]) {
    const found = items.find((item) => item.kind === 'submenu' && item.id === 'style');
    if (found?.kind !== 'submenu') throw new Error('no Style submenu');
    return found;
  }

  it('nests the Style group as one submenu: two picks, three colours, two switches', () => {
    // Re-pinned for Phase 5: the existing-crease switch follows the shadow.
    const items = styleMenu(foldedFigureMenuItems(makeFigure(), makeDeps())).items;
    expect(
      items.map((item) => (item.kind === 'separator' ? '—' : `${item.kind}:${item.id}`))
    ).toEqual([
      'submenu:display-style',
      'submenu:side',
      '—',
      'color:front-color',
      'color:back-color',
      'color:line-color',
      '—',
      'checkbox:shadow',
      '—',
      'checkbox:aux',
    ]);
  });

  it('gives an exclusive choice radio items, so the current mode is checked', () => {
    const items = styleMenu(
      foldedFigureMenuItems(makeFigure({ displayStyle: 'Wire2' }), makeDeps())
    ).items;
    const renderAs = items.find((item) => item.kind === 'submenu' && item.id === 'display-style');

    expect(renderAs?.kind).toBe('submenu');
    if (renderAs?.kind !== 'submenu') return;
    expect(renderAs.items.every((item) => item.kind === 'radio')).toBe(true);
    const checked = renderAs.items.filter((item) => item.kind === 'radio' && item.checked);
    expect(checked).toHaveLength(1);
  });

  // The context menu builds its rows once at open, so a row kept open would go
  // on showing the state it was built with. Its picks close it, as a context
  // menu's picks do everywhere; the toolbar asks for the opposite explicitly.
  it('closes on a pick in the context menu, and stays open only where asked', () => {
    const style = styleMenu(foldedFigureMenuItems(makeFigure(), makeDeps())).items;
    for (const item of style) {
      if (item.kind === 'submenu') {
        expect(item.items.every((row) => row.kind === 'radio' && !row.keepOpen)).toBe(true);
      }
      if (item.kind === 'checkbox') expect(item.keepOpen).toBeFalsy();
    }

    const group = buildFoldedFigureActions(makeFigure(), makeDeps()).find(
      (action) => action.kind === 'group'
    );
    if (group?.kind !== 'group') throw new Error('no Style group');
    const kept = styleMenuItems(group, { keepOpen: true });
    for (const item of kept) {
      if (item.kind === 'submenu') {
        expect(item.items.every((row) => row.kind === 'radio' && row.keepOpen === true)).toBe(true);
      }
      if (item.kind === 'checkbox') expect(item.keepOpen).toBe(true);
    }
  });

  it('routes a colour row to the paper-style pin and the shadow row to the model', () => {
    // Re-pinned for the paper style (Phase 1): a colour row pins the figure's
    // own style field under its gesture; the shadow stays a model field.
    const deps = makeDeps();
    const figure = makeFigure({
      snapshot: {
        model: { state: 'Front0', display_shadows: false },
        find_another_overlap_valid: true,
      },
    } as unknown as Partial<OristudioCpFoldedFigureEntry>);
    const style = styleMenu(foldedFigureMenuItems(figure, deps)).items;
    const front = style.find((item) => item.kind === 'color' && item.id === 'front-color');
    const shadow = style.find((item) => item.kind === 'checkbox');
    if (front?.kind !== 'color' || shadow?.kind !== 'checkbox') throw new Error('rows missing');

    front.onChange('#010203');
    front.onCommit();
    shadow.onToggle();

    expect(deps.setAppearance).toHaveBeenCalledWith(
      figure,
      { field: 'paper.front', value: '#010203' },
      { scope: 'folded-color:folded-1:front_color', label: 'Change folded model color' }
    );
    expect(deps.endModelGesture).toHaveBeenCalledWith('folded-color:folded-1:front_color');
    expect(deps.updateModel).toHaveBeenCalledWith(figure, { display_shadows: true });
  });

  it('offers export as one item, not a submenu of formats, that hands the figure to the dialog', () => {
    const exportFigure = vi.fn();
    const figure = makeFigure();
    const items = foldedFigureMenuItems(figure, makeDeps({ exportFigure }));
    expect(items.flatMap((item) => (item.kind === 'submenu' ? [item.id] : []))).toEqual(['style']);
    const exported = items.find((item) => item.kind === 'action' && item.id === 'export');
    if (exported?.kind !== 'action') throw new Error('no export item');
    expect(exported).toMatchObject({ label: 'Export…', disabled: false });

    exported.onSelect();
    expect(exportFigure).toHaveBeenCalledTimes(1);
    expect(exportFigure).toHaveBeenCalledWith(figure);
  });

  it('invokes the bound verb when an item is selected', () => {
    const remove = vi.fn();
    const figure = makeFigure();
    const items = foldedFigureMenuItems(figure, makeDeps({ remove }));
    const del = items.find((item) => item.kind === 'action' && item.id === 'delete');

    expect(del?.kind).toBe('action');
    if (del?.kind !== 'action') return;
    del.onSelect();
    expect(remove).toHaveBeenCalledWith(figure);
  });
});
