import { act, useEffect, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CpToolRail } from '../../components/panels/CpToolRail';
import type { ViewportToolbarGroupSpec } from '../../components/panels/viewportToolbarLayout';
import { TooltipProvider } from '../../components/ui/Tooltip';
import { FOLD_WITH_LAYER_ORDER_SHORTCUT_ID, SHORTCUT_DEFINITIONS } from '../../keyboard/shortcuts';
import {
  ORISTUDIO_CP_ACTIONS,
  cpActionById,
  type OristudioCpActionId,
} from '../../lib/oristudioCpActions';
import { storageKey, STORAGE_KEYS } from '../../lib/storage';
import { cpRailGroups, type CpToolFilter } from './cpRailActions';
import {
  cpToolFavoriteIds,
  moveShownCpToolFavorite,
  resetCpToolFavorites,
  toggleCpToolFavorite,
} from './cpToolFavorites';
import { CpToolPickerSheet } from './CpToolPickerSheet';
import { offersInPatternEditor } from './patternEditorTools';
import { useCpFavoriteToolbarGroup } from './useCpFavoriteToolbarGroup';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TEXT: OristudioCpActionId = 'cp.action.text';
const PIN: OristudioCpActionId = 'cp.action.vertex-pin';
const REGION: OristudioCpActionId = 'cp.action.check-suppression-region-create';
const label = (id: OristudioCpActionId) => cpActionById(id)?.label ?? `no tool ${id}`;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  localStorage.clear();
  resetCpToolFavorites();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  resetCpToolFavorites();
  localStorage.clear();
});

function render(children: ReactNode) {
  act(() => root.render(<TooltipProvider delayDuration={0}>{children}</TooltipProvider>));
}

const picked = {
  activeActionId: null,
  activeOperationId: null,
  activeLineColor: 'Red1',
  onSelectAction: () => {},
} as const;

const rail = (offers?: CpToolFilter) => render(<CpToolRail {...picked} editable offers={offers} />);

const sheet = (offers?: CpToolFilter) =>
  render(<CpToolPickerSheet {...picked} pickerId="tools" close={() => {}} offers={offers} />);

const named = (name: string) => container.querySelector(`button[aria-label="${name}"]`);

describe('what the crease pattern editor offers', () => {
  it('is every tool but the ones that need Edit', () => {
    const ids: OristudioCpActionId[] = ORISTUDIO_CP_ACTIONS.map((action) => action.id);
    // No tool of the catalogue, but a key of the crease pattern all the same.
    ids.push(FOLD_WITH_LAYER_ORDER_SHORTCUT_ID);
    expect(ids.filter((id) => !offersInPatternEditor(id)).sort()).toEqual(
      [
        TEXT,
        REGION,
        PIN,
        'cp.action.fold',
        'cp.action.folding-estimate',
        'cp.action.fold-with-layer-order',
        'cp.action.change-standard-face',
      ].sort()
    );
  });

  it('is 59 of the 62 tools with a button', () => {
    const count = (offers?: CpToolFilter) =>
      cpRailGroups(offers).flatMap(({ actions }) => actions).length;
    expect([count(), count(offersInPatternEditor)]).toEqual([62, 59]);
  });

  it('has a tool with a key and no button', () => {
    expect(SHORTCUT_DEFINITIONS.some(({ id }) => id === 'cp.action.crease-advance-type')).toBe(
      true
    );
    expect(offersInPatternEditor('cp.action.crease-advance-type')).toBe(true);
  });
});

describe('the rail of a screen without every tool', () => {
  const groupOf = (id: OristudioCpActionId) =>
    cpRailGroups().find(({ actions }) => actions.some((action) => action.id === id))!.group;
  const toggle = (id: string) =>
    container.querySelector<HTMLElement>(`[aria-controls="cp-tool-rail-group-${id}"]`);
  const stored = () =>
    JSON.parse(localStorage.getItem(storageKey(STORAGE_KEYS.cpToolRailGroups)) ?? '{}');

  it('leaves out the tools it lacks', () => {
    // Every group open, whichever start closed.
    localStorage.setItem(
      storageKey(STORAGE_KEYS.cpToolRailGroups),
      JSON.stringify(Object.fromEntries(cpRailGroups().map(({ group }) => [group.id, true])))
    );
    rail();
    for (const id of [TEXT, REGION, PIN]) expect(named(label(id)), id).not.toBeNull();
    const all = container.querySelectorAll('button').length;
    rail(offersInPatternEditor);
    for (const id of [TEXT, REGION, PIN]) expect(named(label(id)), id).toBeNull();
    expect(container.querySelectorAll('button')).toHaveLength(all - 3);
  });

  it('shows no empty group, and keeps which groups were closed on either screen', () => {
    const emptied = groupOf(PIN);
    const other = cpRailGroups().find(({ group }) => group.id !== emptied.id)!.group;
    const inEmptied = new Set(
      cpRailGroups()
        .find(({ group }) => group === emptied)!
        .actions.map((action) => action.id)
    );
    const without: CpToolFilter = (id) => !inEmptied.has(id);

    rail();
    const open = toggle(emptied.id)!.getAttribute('aria-expanded') === 'true';
    act(() => toggle(emptied.id)!.click());

    rail(without);
    expect(toggle(emptied.id)).toBeNull();
    act(() => toggle(other.id)!.click());
    expect(stored()).toMatchObject({ [emptied.id]: !open, [other.id]: false });

    rail();
    expect(toggle(emptied.id)!.getAttribute('aria-expanded')).toBe(String(!open));
    expect(toggle(other.id)!.getAttribute('aria-expanded')).toBe('false');
  });
});

describe('the favorites of a screen without every tool', () => {
  const [first, second, third] = cpToolFavoriteIds();
  const favoriteRows = () =>
    [...container.querySelectorAll('[data-cp-favorite]')].map((row) =>
      row.getAttribute('data-cp-favorite')
    );

  /** Text first, then the defaults, then Pin Vertex. */
  function starEditsOwn() {
    toggleCpToolFavorite(TEXT);
    moveShownCpToolFavorite(TEXT, 0);
    toggleCpToolFavorite(PIN);
  }

  it('leaves out of the Tools sheet the tools it lacks, starred or not', () => {
    starEditsOwn();
    sheet();
    expect(favoriteRows()).toEqual(cpToolFavoriteIds());
    expect(container.textContent).toContain(label(REGION));
    sheet(offersInPatternEditor);
    expect(favoriteRows()).toEqual(cpToolFavoriteIds().filter((id) => id !== TEXT && id !== PIN));
    for (const id of [TEXT, REGION, PIN]) expect(container.textContent).not.toContain(label(id));
  });

  it('fills the bar with the first five of those it has', () => {
    let spec: ViewportToolbarGroupSpec | null = null;
    function Bar() {
      const value = useCpFavoriteToolbarGroup({
        enabled: true,
        activeActionId: null,
        activeOperationId: null,
        onSelectAction: picked.onSelectAction,
        offers: offersInPatternEditor,
      });
      useEffect(() => {
        spec = value;
      });
      return null;
    }
    const defaults = [...cpToolFavoriteIds()];
    starEditsOwn();
    render(<Bar />);
    const shown = (spec as ViewportToolbarGroupSpec | null)?.items.map((item) => item && item.id);
    expect(shown).toEqual(defaults.map((id) => `favorite-${id}`));
  });

  it('puts a dragged one beside the one it was dropped on, and leaves the hidden ones where they are', () => {
    starEditsOwn();
    const rest = cpToolFavoriteIds().slice(4);
    moveShownCpToolFavorite(first, 2, offersInPatternEditor);
    expect(cpToolFavoriteIds()).toEqual([TEXT, second, third, first, ...rest]);
    moveShownCpToolFavorite(first, 0, offersInPatternEditor);
    expect(cpToolFavoriteIds()).toEqual([TEXT, first, second, third, ...rest]);
    // Past the end is the last one shown, with the hidden Pin Vertex still after it.
    moveShownCpToolFavorite(first, 99, offersInPatternEditor);
    expect(cpToolFavoriteIds().slice(-2)).toEqual([first, PIN]);
  });
});
