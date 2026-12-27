// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CP_COARSE_POINTER_QUERY,
  CP_COARSE_POINTER_SNAP_RADIUS,
  CP_DEFAULT_SNAP_RADIUS,
  CP_MAX_SNAP_RADIUS,
  CP_MIN_SNAP_RADIUS,
} from '../lib/cpSnapRadiusSetting';
import { builtInPaperPreset } from '../lib/paper/paperPresets';
import { DEFAULT_PAPER_SIZE_MM, PAPER_SHEET_MM_RANGE } from '../lib/paper/paperPage';
import { PAPER_PNG_DPI_RANGE } from '../lib/paper/paperPng';
import { DEFAULT_PAPER_STYLE } from '../lib/paper/paperStyle';
import {
  DEFAULT_PAPER_EXPORT_SETTINGS,
  PAPER_EXPORT_STYLE_SLOT,
  paperExportMemoryOf,
} from '../lib/paperExportSettings';
import { readJson, STORAGE_KEYS, storageKey } from '../lib/storage';
import type { LayerSpreadOptions } from '../cp-workspace/folded/foldedLayerSpread';
import { useSettingsStore } from './settingsStore';
import type { WorkspaceState } from './workspaceStore/types';

const analytics = vi.hoisted(() => ({ track: vi.fn() }));

// The runtime rather than the barrel: the store imports `track` from it directly (see its
// imports), and the barrel re-exports it, so this reaches every caller.
vi.mock('../analytics/runtime', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../analytics/runtime')>();
  return { ...actual, track: analytics.track };
});

const initialSettingsState = useSettingsStore.getInitialState();

const CP_SNAP_RADIUS_KEY = 'oristudio:cp-snap-radius';
const CP_WHEEL_GESTURE_KEY = 'oristudio:cp-wheel-gesture';

/**
 * Stub `matchMedia` — jsdom has none — so {@link CP_COARSE_POINTER_QUERY} answers
 * as the given pointer would, and hand back a `set` that changes the answer and
 * fires the listener, the way attaching an iPad's Magic Keyboard does.
 */
function mockPointer(pointer: 'coarse' | 'fine') {
  const state = { pointer };
  const listeners = new Set<() => void>();
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: vi.fn((query: string) => ({
      matches: query === CP_COARSE_POINTER_QUERY && state.pointer === 'coarse',
      media: query,
      onchange: null,
      addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
  return {
    set(next: 'coarse' | 'fine') {
      state.pointer = next;
      for (const listener of listeners) listener();
    },
  };
}

/** Hydration runs once, at store creation, so a stored value needs a fresh one. */
async function freshSettingsStore(): Promise<typeof useSettingsStore> {
  vi.resetModules();
  const { useSettingsStore: freshStore } = await import('./settingsStore');
  return freshStore;
}

/** `null` stands for a snap-radius key nobody ever wrote. */
async function hydrateWith(
  stored: string | null,
  pointer: 'coarse' | 'fine' = 'fine'
): Promise<number> {
  if (stored === null) localStorage.removeItem(CP_SNAP_RADIUS_KEY);
  else localStorage.setItem(CP_SNAP_RADIUS_KEY, stored);
  mockPointer(pointer);
  return (await freshSettingsStore()).getState().cpSnapRadius;
}

/** Same, for the wheel preference; `null` stands for a key nobody ever wrote. */
async function hydrateWheelGestureWith(stored: string | null): Promise<string> {
  if (stored === null) localStorage.removeItem(CP_WHEEL_GESTURE_KEY);
  else localStorage.setItem(CP_WHEEL_GESTURE_KEY, stored);
  return (await freshSettingsStore()).getState().cpWheelGesture;
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  useSettingsStore.setState(initialSettingsState, true);
});

afterEach(() => {
  Reflect.deleteProperty(window, 'matchMedia');
});

describe('settingsStore', () => {
  it('opens and closes the settings modal', () => {
    useSettingsStore.getState().openSettings();

    expect(useSettingsStore.getState().isSettingsOpen).toBe(true);
    expect(useSettingsStore.getState().settingsInitialTab).toBeNull();

    useSettingsStore.getState().closeSettings();

    expect(useSettingsStore.getState().isSettingsOpen).toBe(false);
    expect(useSettingsStore.getState().settingsInitialTab).toBeNull();
  });

  it('tracks the requested initial tab', () => {
    useSettingsStore.getState().openSettings('workspace');

    expect(useSettingsStore.getState().isSettingsOpen).toBe(true);
    expect(useSettingsStore.getState().settingsInitialTab).toBe('workspace');
  });

  it('leaves folds unplayed on arrival by default, and remembers a reader turning auto-play on', async () => {
    const key = storageKey(STORAGE_KEYS.referencesAutoPlayFolds);
    localStorage.removeItem(key);
    expect((await freshSettingsStore()).getState().referencesAutoPlayFolds).toBe(false);
    useSettingsStore.getState().setReferencesAutoPlayFolds(true);
    expect(localStorage.getItem(key)).toBe('true');
    expect((await freshSettingsStore()).getState().referencesAutoPlayFolds).toBe(true);
  });

  it('leaves References aux creases to the paper style until set, and a reset forgets the choice', async () => {
    const key = storageKey(STORAGE_KEYS.referencesShowAuxCreases);
    localStorage.removeItem(key);
    expect((await freshSettingsStore()).getState().referencesShowAuxCreases).toBeNull();
    useSettingsStore.getState().setReferencesShowAuxCreases(false);
    expect(localStorage.getItem(key)).toBe('false');
    expect((await freshSettingsStore()).getState().referencesShowAuxCreases).toBe(false);
    useSettingsStore.getState().setReferencesShowAuxCreases(null);
    expect(localStorage.getItem(key)).toBeNull();
    expect((await freshSettingsStore()).getState().referencesShowAuxCreases).toBeNull();
  });

  it('draws a solid line in the style’s ink until a colour is chosen, and remembers one (17a)', async () => {
    const key = storageKey(STORAGE_KEYS.diagramAnnotateLineColor);
    localStorage.removeItem(key);
    expect((await freshSettingsStore()).getState().diagramAnnotateLineColor).toBeNull();
    useSettingsStore.getState().setDiagramAnnotateLineColor('#e8590c');
    expect(localStorage.getItem(key)).toBe('#e8590c');
    expect((await freshSettingsStore()).getState().diagramAnnotateLineColor).toBe('#e8590c');
    // Back to the ink forgets the choice; what is no colour is never taken.
    useSettingsStore.getState().setDiagramAnnotateLineColor('orange');
    expect(useSettingsStore.getState().diagramAnnotateLineColor).toBe('#e8590c');
    useSettingsStore.getState().setDiagramAnnotateLineColor(null);
    expect(localStorage.getItem(key)).toBeNull();
    // A hand-edited key reads as the ink.
    localStorage.setItem(key, 'orange');
    expect((await freshSettingsStore()).getState().diagramAnnotateLineColor).toBeNull();
  });

  it('pulls every mark of a References card until the Show menu hides one, and remembers the choice (17d)', async () => {
    const key = storageKey(STORAGE_KEYS.diagramReferencesMarks);
    localStorage.removeItem(key);
    expect((await freshSettingsStore()).getState().diagramReferencesMarks).toEqual({
      letters: true,
      highlights: true,
    });
    useSettingsStore.getState().setDiagramReferencesMarks({ letters: false, highlights: true });
    expect(useSettingsStore.getState().diagramReferencesMarks).toEqual({
      letters: false,
      highlights: true,
    });
    expect((await freshSettingsStore()).getState().diagramReferencesMarks).toEqual({
      letters: false,
      highlights: true,
    });
    // Both shown again forgets the key; a hand-edited one reads mark by mark, as export's do.
    useSettingsStore.getState().setDiagramReferencesMarks({ letters: true, highlights: true });
    expect(localStorage.getItem(key)).toBeNull();
    localStorage.setItem(key, JSON.stringify({ letters: 'no', highlights: false }));
    expect((await freshSettingsStore()).getState().diagramReferencesMarks).toEqual({
      letters: true,
      highlights: false,
    });
    localStorage.removeItem(key);
  });

  it('merges symmetric precreases pulled from Fold until it is turned off, and remembers that', async () => {
    const key = storageKey(STORAGE_KEYS.diagramFoldMergePrecreases);
    localStorage.removeItem(key);
    expect((await freshSettingsStore()).getState().diagramFoldMergePrecreases).toBe(true);
    useSettingsStore.getState().setDiagramFoldMergePrecreases(false);
    expect((await freshSettingsStore()).getState().diagramFoldMergePrecreases).toBe(false);
    // On again forgets the key: absent is on.
    useSettingsStore.getState().setDiagramFoldMergePrecreases(true);
    expect(localStorage.getItem(key)).toBeNull();
  });

  it('has nothing to say of fold lines until the author does, and remembers either word', async () => {
    const key = storageKey(STORAGE_KEYS.diagramAutoFoldLines);
    localStorage.removeItem(key);
    expect((await freshSettingsStore()).getState().diagramAutoFoldLines).toBeNull();
    for (const value of [false, true]) {
      useSettingsStore.getState().setDiagramAutoFoldLines(value);
      expect((await freshSettingsStore()).getState().diagramAutoFoldLines).toBe(value);
    }
    // Put off, the question waits for the app to be opened again.
    localStorage.removeItem(key);
    const asked = await freshSettingsStore();
    asked.getState().putOffDiagramAutoFoldLines();
    expect(asked.getState()).toMatchObject({
      diagramAutoFoldLines: null,
      diagramAutoFoldLinesPutOff: true,
    });
    expect((await freshSettingsStore()).getState().diagramAutoFoldLinesPutOff).toBe(false);
  });

  it('sets the next label in today’s look until a Text Style is chosen, and remembers one option by option (17b)', async () => {
    const key = storageKey(STORAGE_KEYS.diagramAnnotateTextStyle);
    localStorage.removeItem(key);
    const plain = { color: null, bold: false, halo: false, sizePt: null };
    expect((await freshSettingsStore()).getState().diagramAnnotateTextStyle).toEqual(plain);
    useSettingsStore.getState().setDiagramAnnotateTextStyle({ color: '#c91d87', bold: true });
    useSettingsStore.getState().setDiagramAnnotateTextStyle({ sizePt: 9 });
    const styled = { color: '#c91d87', bold: true, halo: false, sizePt: 9 };
    expect(useSettingsStore.getState().diagramAnnotateTextStyle).toEqual(styled);
    expect((await freshSettingsStore()).getState().diagramAnnotateTextStyle).toEqual(styled);
    // What no label stores is never taken.
    useSettingsStore.getState().setDiagramAnnotateTextStyle({ color: 'pink', sizePt: 300 });
    expect(useSettingsStore.getState().diagramAnnotateTextStyle).toEqual({
      ...styled,
      color: null,
      sizePt: null,
    });
    // Back to today's look forgets the key; a hand-edited one reads option by option.
    useSettingsStore.getState().setDiagramAnnotateTextStyle({ bold: false });
    expect(localStorage.getItem(key)).toBeNull();
    localStorage.setItem(key, JSON.stringify({ halo: true, sizePt: 'big' }));
    expect((await freshSettingsStore()).getState().diagramAnnotateTextStyle).toEqual({
      ...plain,
      halo: true,
    });
  });

  it('lays a filled star until Outline is chosen, remembers it, and reads anything else as filled (Revision 3, R3-4 C)', async () => {
    const key = storageKey(STORAGE_KEYS.diagramAnnotateStarFill);
    localStorage.removeItem(key);
    expect((await freshSettingsStore()).getState().diagramAnnotateStarFill).toBe('black');
    useSettingsStore.getState().setDiagramAnnotateStarFill('white');
    expect(localStorage.getItem(key)).toBe('white');
    expect((await freshSettingsStore()).getState().diagramAnnotateStarFill).toBe('white');
    // Back to Filled forgets the key; a hand-edited one is filled.
    useSettingsStore.getState().setDiagramAnnotateStarFill('black');
    expect(localStorage.getItem(key)).toBeNull();
    localStorage.setItem(key, 'grey');
    expect((await freshSettingsStore()).getState().diagramAnnotateStarFill).toBe('black');
    localStorage.removeItem(key);
  });

  it('lays a fishtail push until Straight is chosen, remembers it, and reads anything else as a fishtail', async () => {
    const key = storageKey(STORAGE_KEYS.diagramAnnotatePushShape);
    localStorage.removeItem(key);
    expect((await freshSettingsStore()).getState().diagramAnnotatePushShape).toBe('fishtail');
    useSettingsStore.getState().setDiagramAnnotatePushShape('straight');
    expect(localStorage.getItem(key)).toBe('straight');
    expect((await freshSettingsStore()).getState().diagramAnnotatePushShape).toBe('straight');
    // Back to Fishtail forgets the key; a hand-edited one is a fishtail.
    useSettingsStore.getState().setDiagramAnnotatePushShape('fishtail');
    expect(localStorage.getItem(key)).toBeNull();
    localStorage.setItem(key, 'solid');
    expect((await freshSettingsStore()).getState().diagramAnnotatePushShape).toBe('fishtail');
    localStorage.removeItem(key);
  });

  it('lays a shade in Auto until a colour is picked, remembers it, and reads anything else as Auto', async () => {
    const key = storageKey(STORAGE_KEYS.diagramAnnotateShadeColor);
    localStorage.removeItem(key);
    expect((await freshSettingsStore()).getState().diagramAnnotateShadeColor).toBeNull();
    useSettingsStore.getState().setDiagramAnnotateShadeColor('#c0d8ff');
    expect(localStorage.getItem(key)).toBe('#c0d8ff');
    expect((await freshSettingsStore()).getState().diagramAnnotateShadeColor).toBe('#c0d8ff');
    // Auto again forgets the key; a hand-edited one that is no colour is Auto.
    useSettingsStore.getState().setDiagramAnnotateShadeColor(null);
    expect(localStorage.getItem(key)).toBeNull();
    localStorage.setItem(key, 'grey');
    expect((await freshSettingsStore()).getState().diagramAnnotateShadeColor).toBeNull();
    localStorage.removeItem(key);
  });

  it('remembers Solid as the line type (17a)', async () => {
    useSettingsStore.getState().setDiagramAnnotateLineType('solid');
    expect((await freshSettingsStore()).getState().diagramAnnotateLineType).toBe('solid');
  });

  it('defaults the crease-pattern canvas to scroll-zooms and persists a change', () => {
    expect(useSettingsStore.getState().cpWheelGesture).toBe('zoom');

    useSettingsStore.getState().setCpWheelGesture('pan');
    expect(useSettingsStore.getState().cpWheelGesture).toBe('pan');
    expect(localStorage.getItem(CP_WHEEL_GESTURE_KEY)).toBe('pan');

    useSettingsStore.getState().setCpWheelGesture('zoom');
    expect(localStorage.getItem(CP_WHEEL_GESTURE_KEY)).toBe('zoom');
  });

  it('reports a wheel-gesture change as the chosen enum member', () => {
    useSettingsStore.getState().setCpWheelGesture('pan');

    expect(analytics.track).toHaveBeenCalledWith('cp wheel gesture changed', {
      wheel_gesture: 'pan',
    });
  });

  it('keeps an explicitly chosen scroll-pans across the default moving to zoom', async () => {
    // The key is only written by picking a radio, so a stored `pan` is somebody
    // who chose it and must not be flipped by the new default.
    expect(await hydrateWheelGestureWith('pan')).toBe('pan');
    expect(await hydrateWheelGestureWith('zoom')).toBe('zoom');
    // Never chosen, or unreadable, follows the default.
    expect(await hydrateWheelGestureWith(null)).toBe('zoom');
    expect(await hydrateWheelGestureWith('sideways')).toBe('zoom');
  });

  it('defaults the fold warning to enabled and toggles it', () => {
    expect(useSettingsStore.getState().foldWarningEnabled).toBe(true);

    useSettingsStore.getState().setFoldWarningEnabled(false);
    expect(useSettingsStore.getState().foldWarningEnabled).toBe(false);

    useSettingsStore.getState().setFoldWarningEnabled(true);
    expect(useSettingsStore.getState().foldWarningEnabled).toBe(true);
  });

  it('defaults the snap radius to upstream’s mouseRadius and persists a change', () => {
    expect(useSettingsStore.getState().cpSnapRadius).toBe(CP_DEFAULT_SNAP_RADIUS);

    useSettingsStore.getState().setCpSnapRadius(24);

    expect(useSettingsStore.getState().cpSnapRadius).toBe(24);
    expect(localStorage.getItem(CP_SNAP_RADIUS_KEY)).toBe('24');
  });

  it('clamps what the setter is handed, so state never leaves the slider', () => {
    useSettingsStore.getState().setCpSnapRadius(1000);
    expect(useSettingsStore.getState().cpSnapRadius).toBe(CP_MAX_SNAP_RADIUS);

    useSettingsStore.getState().setCpSnapRadius(0);
    expect(useSettingsStore.getState().cpSnapRadius).toBe(CP_MIN_SNAP_RADIUS);

    useSettingsStore.getState().setCpSnapRadius(12.6);
    expect(useSettingsStore.getState().cpSnapRadius).toBe(13);
  });

  it('reports a snap-radius change as a bucket, never as the number', () => {
    useSettingsStore.getState().setCpSnapRadius(40);

    expect(analytics.track).toHaveBeenCalledWith('cp snap radius changed', {
      snap_radius: '<=50',
    });
  });

  it('leaves the aux line width following Line width until it is set, and shows aux lines', () => {
    expect(useSettingsStore.getState().cpAuxLineWidth).toBeNull();
    expect(useSettingsStore.getState().cpAuxLinesVisible).toBe(true);
  });

  it('keeps a set aux line width app-wide, to the nearest quarter, and reports it bucketed', () => {
    useSettingsStore.getState().setCpAuxLineWidth(0.6);

    expect(useSettingsStore.getState().cpAuxLineWidth).toBe(0.5);
    expect(localStorage.getItem('oristudio:cp-aux-line-width')).toBe('0.5');
    expect(analytics.track).toHaveBeenCalledWith('cp aux line width changed', {
      aux_line_width: '<1',
    });
  });

  it('keeps the aux lines switch app-wide and reports it', () => {
    useSettingsStore.getState().setCpAuxLinesVisible(false);

    expect(useSettingsStore.getState().cpAuxLinesVisible).toBe(false);
    expect(localStorage.getItem('oristudio:cp-aux-lines-visible')).toBe('false');
    expect(analytics.track).toHaveBeenCalledWith('cp aux lines visibility changed', {
      visible: 'off',
    });
  });

  it('hydrates the aux settings, and reads a hand-edited width as unset', async () => {
    localStorage.setItem('oristudio:cp-aux-line-width', '1.5');
    localStorage.setItem('oristudio:cp-aux-lines-visible', 'false');
    let state = (await freshSettingsStore()).getState();
    expect(state.cpAuxLineWidth).toBe(1.5);
    expect(state.cpAuxLinesVisible).toBe(false);

    localStorage.setItem('oristudio:cp-aux-line-width', 'thin');
    state = (await freshSettingsStore()).getState();
    expect(state.cpAuxLineWidth).toBeNull();
  });

  it('hydrates a stored radius, and degrades a hand-edited one', async () => {
    expect(await hydrateWith('30')).toBe(30);
    // Out of range clamps in; unreadable falls back to the default.
    expect(await hydrateWith('9000')).toBe(CP_MAX_SNAP_RADIUS);
    expect(await hydrateWith('tiny')).toBe(CP_DEFAULT_SNAP_RADIUS);
    expect(await hydrateWith('')).toBe(CP_DEFAULT_SNAP_RADIUS);
  });

  it('starts a coarse pointer wider, and still lets a stored choice win', async () => {
    expect(await hydrateWith(null, 'coarse')).toBe(CP_COARSE_POINTER_SNAP_RADIUS);
    expect(await hydrateWith(null, 'fine')).toBe(CP_DEFAULT_SNAP_RADIUS);
    // Storing upstream's own number is the case a "is it still the default"
    // check would get wrong: this is a choice, and survives onto a touch screen.
    expect(await hydrateWith(String(CP_DEFAULT_SNAP_RADIUS), 'coarse')).toBe(
      CP_DEFAULT_SNAP_RADIUS
    );
    expect(await hydrateWith('9000', 'coarse')).toBe(CP_MAX_SNAP_RADIUS);
  });

  it('follows the pointer changing under a live session, until a choice is stored', async () => {
    const pointer = mockPointer('fine');
    const freshStore = await freshSettingsStore();
    expect(freshStore.getState().cpSnapRadius).toBe(CP_DEFAULT_SNAP_RADIUS);

    // Detaching an iPad's keyboard hands the session back to a fingertip.
    pointer.set('coarse');
    expect(freshStore.getState().cpSnapRadius).toBe(CP_COARSE_POINTER_SNAP_RADIUS);

    freshStore.getState().setCpSnapRadius(30);
    pointer.set('fine');
    expect(freshStore.getState().cpSnapRadius).toBe(30);
  });

  it('keeps how the Line tool locates its line, free until an axiom is chosen, and counts the change by name', async () => {
    const key = storageKey(STORAGE_KEYS.diagramAnnotateLineMode);
    expect(useSettingsStore.getState().diagramAnnotateLineMode).toBe('free');
    useSettingsStore.getState().setDiagramAnnotateLineMode('axiom-2');
    expect(useSettingsStore.getState().diagramAnnotateLineMode).toBe('axiom-2');
    expect(localStorage.getItem(key)).toBe('axiom-2');
    expect(analytics.track).toHaveBeenCalledWith('diagram line mode changed', { mode: 'axiom_2' });
    expect((await freshSettingsStore()).getState().diagramAnnotateLineMode).toBe('axiom-2');
    // The same choice again is no change; Free is the default again, stored as nothing.
    analytics.track.mockClear();
    useSettingsStore.getState().setDiagramAnnotateLineMode('axiom-2');
    expect(analytics.track).not.toHaveBeenCalled();
    useSettingsStore.getState().setDiagramAnnotateLineMode('free');
    expect(localStorage.getItem(key)).toBeNull();
    expect(analytics.track).toHaveBeenCalledWith('diagram line mode changed', { mode: 'free' });
    // Axioms 3 and 4 likewise, each by its own name.
    for (const [mode, name] of [
      ['axiom-3', 'axiom_3'],
      ['axiom-4', 'axiom_4'],
    ] as const) {
      useSettingsStore.getState().setDiagramAnnotateLineMode(mode);
      expect(localStorage.getItem(key)).toBe(mode);
      expect(analytics.track).toHaveBeenCalledWith('diagram line mode changed', { mode: name });
      expect((await freshSettingsStore()).getState().diagramAnnotateLineMode).toBe(mode);
    }
    // A stored value this build does not know reads as Free.
    localStorage.setItem(key, 'axiom-9');
    expect((await freshSettingsStore()).getState().diagramAnnotateLineMode).toBe('free');
  });
});

describe('cpDetectSuggestions', () => {
  afterEach(() => {
    localStorage.removeItem('oristudio:cp-detect-suggestions');
    useSettingsStore.setState(initialSettingsState);
  });

  it('defaults on and persists the switch', () => {
    expect(useSettingsStore.getState().cpDetectSuggestions).toBe(true);
    useSettingsStore.getState().setCpDetectSuggestions(false);
    expect(useSettingsStore.getState().cpDetectSuggestions).toBe(false);
    expect(localStorage.getItem('oristudio:cp-detect-suggestions')).toBe('false');
  });
});

describe('paperStyle', () => {
  const PAPER_STYLE_KEY = storageKey(STORAGE_KEYS.paperStyle);
  const SIMULATOR_SETTINGS_KEY = storageKey(STORAGE_KEYS.simulatorSettings);

  it('starts from the default style with export following display and no presets', async () => {
    const { paperStyle } = (await freshSettingsStore()).getState();
    expect(paperStyle).toEqual({
      display: DEFAULT_PAPER_STYLE,
      export: null,
      presets: [],
      appliedPreset: { display: null, export: null },
    });
    // With nothing to migrate, nothing is persisted until the user edits.
    expect(localStorage.getItem(PAPER_STYLE_KEY)).toBeNull();
  });

  it('seeds the display style from the simulator settings when there is no style yet', async () => {
    localStorage.setItem(
      SIMULATOR_SETTINGS_KEY,
      JSON.stringify({
        paperFront: '#ff8800',
        borderColor: '#112233',
        creaseStyle: 'mono',
        lighting: false,
      })
    );
    const { display, export: exported } = (await freshSettingsStore()).getState().paperStyle;
    expect(display.paper.front).toBe('#ff8800');
    expect(display.mountainFolds.color).toBe('#112233');
    expect(display.light.enabled).toBe(false);
    expect(exported).toBeNull();
  });

  it('keeps a seeded style once the simulator settings are rewritten without it', async () => {
    localStorage.setItem(SIMULATOR_SETTINGS_KEY, JSON.stringify({ paperFront: '#ff8800' }));
    expect((await freshSettingsStore()).getState().paperStyle.display.paper.front).toBe('#ff8800');
    // The simulator slice persists its normalised settings, which no longer
    // carry the retired style keys, on any edit.
    const { createSimulatorSlice } = await import('./workspaceStore/slices/simulatorSlice');
    const state = {} as WorkspaceState;
    Object.assign(
      state,
      createSimulatorSlice(
        (partial) => Object.assign(state, partial),
        () => state,
        {} as never
      )
    );
    state.setSimulatorSetting('showViewCube', false);
    expect(JSON.parse(localStorage.getItem(SIMULATOR_SETTINGS_KEY) ?? '{}')).not.toHaveProperty(
      'paperFront'
    );
    expect((await freshSettingsStore()).getState().paperStyle.display.paper.front).toBe('#ff8800');
  });

  it('writes nothing for a seed that amounts to the defaults', async () => {
    localStorage.setItem(SIMULATOR_SETTINGS_KEY, JSON.stringify({ showViewCube: false }));
    await freshSettingsStore();
    expect(localStorage.getItem(PAPER_STYLE_KEY)).toBeNull();
  });

  it('writes nothing for retired keys that only restate the defaults', async () => {
    // What every old build's persist wrote for a user who never touched the
    // look: all eight retired keys, at their defaults. Pinning that would stop
    // them following a later change to the defaults for no gain.
    localStorage.setItem(
      SIMULATOR_SETTINGS_KEY,
      JSON.stringify({
        paperFront: null,
        paperBack: null,
        mountainColor: null,
        valleyColor: null,
        borderColor: null,
        creaseWidth: 1.1,
        creaseStyle: 'color',
        lighting: true,
      })
    );
    expect((await freshSettingsStore()).getState().paperStyle.display).toEqual(DEFAULT_PAPER_STYLE);
    expect(localStorage.getItem(PAPER_STYLE_KEY)).toBeNull();
  });

  it('prefers a persisted style over the simulator settings beside it', async () => {
    localStorage.setItem(SIMULATOR_SETTINGS_KEY, JSON.stringify({ paperFront: '#ff8800' }));
    localStorage.setItem(
      PAPER_STYLE_KEY,
      JSON.stringify({
        version: 1,
        display: { paper: { front: '#123456' } },
        export: null,
        presets: [],
      })
    );
    expect((await freshSettingsStore()).getState().paperStyle.display.paper.front).toBe('#123456');
  });

  it('writes a field and reads it back on the next start', async () => {
    useSettingsStore.getState().setPaperStyleField('display', 'paper.back', '#abcdef');
    expect(useSettingsStore.getState().paperStyle.display.paper.back).toBe('#abcdef');
    const stored = JSON.parse(localStorage.getItem(PAPER_STYLE_KEY) ?? 'null');
    expect(stored.version).toBe(1);
    expect(stored.export).toBeNull();
    expect((await freshSettingsStore()).getState().paperStyle.display.paper.back).toBe('#abcdef');
  });

  it('writes several fields as one update, and persists once', () => {
    const updates = vi.fn();
    const unsubscribe = useSettingsStore.subscribe(updates);
    useSettingsStore
      .getState()
      .setPaperStyleFields('display', { 'paper.front': '#101010', erode: 0.1 });
    unsubscribe();
    expect(updates).toHaveBeenCalledTimes(1);
    const { display } = useSettingsStore.getState().paperStyle;
    expect(display).toEqual({
      ...DEFAULT_PAPER_STYLE,
      paper: { ...DEFAULT_PAPER_STYLE.paper, front: '#101010' },
      erode: 0.1,
    });
    const stored = JSON.parse(localStorage.getItem(PAPER_STYLE_KEY) ?? 'null');
    expect(stored.display.paper.front).toBe('#101010');
  });

  it('detaches the export style from display the moment it is edited', () => {
    useSettingsStore.getState().setPaperStyleField('display', 'paper.front', '#101010');
    useSettingsStore.getState().setPaperStyleField('export', 'erode', 0.1);
    const { display, export: exported } = useSettingsStore.getState().paperStyle;
    // Starts as a copy of display, so the one edit is the only difference.
    expect(exported).toEqual({ ...display, erode: 0.1 });
    // And display is no longer what export reads from.
    useSettingsStore.getState().setPaperStyleField('display', 'erode', 0.2);
    expect(useSettingsStore.getState().paperStyle.export?.erode).toBe(0.1);
  });

  it('makes export follow display again, and pins it as a copy when told not to', () => {
    const store = useSettingsStore.getState();
    store.setExportPaperStyleFollowsDisplay(false);
    expect(useSettingsStore.getState().paperStyle.export).toEqual(DEFAULT_PAPER_STYLE);
    useSettingsStore.getState().setExportPaperStyleFollowsDisplay(true);
    expect(useSettingsStore.getState().paperStyle.export).toBeNull();
    // Idempotent: asking for what is already the case writes nothing.
    localStorage.removeItem(PAPER_STYLE_KEY);
    useSettingsStore.getState().setExportPaperStyleFollowsDisplay(true);
    expect(localStorage.getItem(PAPER_STYLE_KEY)).toBeNull();
  });

  it('applies a preset to one slot only, and remembers which it was', () => {
    useSettingsStore.getState().applyPaperPreset('export', builtInPaperPreset('diagram'));
    const { display, export: exported, appliedPreset } = useSettingsStore.getState().paperStyle;
    expect(exported).toEqual(builtInPaperPreset('diagram').style);
    expect(display).toEqual(DEFAULT_PAPER_STYLE);
    expect(appliedPreset).toEqual({ display: null, export: 'builtin:diagram' });
  });

  it('carries the display slot’s preset over when the export slot is detached, and drops it when it follows again', () => {
    const store = useSettingsStore.getState();
    store.applyPaperPreset('display', builtInPaperPreset('diagram'));
    useSettingsStore.getState().setExportPaperStyleFollowsDisplay(false);
    expect(useSettingsStore.getState().paperStyle.appliedPreset).toEqual({
      display: 'builtin:diagram',
      export: 'builtin:diagram',
    });
    useSettingsStore.getState().setExportPaperStyleFollowsDisplay(true);
    expect(useSettingsStore.getState().paperStyle.appliedPreset.export).toBeNull();
  });

  it('forks the display slot’s preset when an edit is what detaches the export slot', () => {
    useSettingsStore.getState().applyPaperPreset('display', builtInPaperPreset('diagram'));
    useSettingsStore.getState().setPaperStyleField('export', 'erode', 0.1);
    expect(useSettingsStore.getState().paperStyle.appliedPreset).toEqual({
      display: 'builtin:diagram',
      export: 'builtin:diagram',
    });
  });

  it('remembers a saved preset as the slot’s own, and forgets it when it is deleted', () => {
    useSettingsStore.getState().savePaperPreset('Mine');
    expect(useSettingsStore.getState().paperStyle.appliedPreset.display).toBe('user:Mine');
    // An ordinary field edit is not a change of preset.
    useSettingsStore.getState().setPaperStyleField('display', 'erode', 0.02);
    expect(useSettingsStore.getState().paperStyle.appliedPreset.display).toBe('user:Mine');
    useSettingsStore.getState().removePaperPreset('Mine');
    expect(useSettingsStore.getState().paperStyle.appliedPreset.display).toBeNull();
    // The style the preset held is left where it is.
    expect(useSettingsStore.getState().paperStyle.display.erode).toBe(0.02);
  });

  it('saves, replaces, removes and imports presets by name', async () => {
    useSettingsStore.getState().setPaperStyleField('display', 'erode', 0.05);
    useSettingsStore.getState().savePaperPreset('  Mine ');
    expect(useSettingsStore.getState().paperStyle.presets).toEqual([
      { version: 1, name: 'Mine', style: { ...DEFAULT_PAPER_STYLE, erode: 0.05 } },
    ]);
    // A blank name is not a preset.
    useSettingsStore.getState().savePaperPreset('   ');
    expect(useSettingsStore.getState().paperStyle.presets).toHaveLength(1);

    // Same name replaces in place rather than adding a twin.
    useSettingsStore.getState().setPaperStyleField('display', 'erode', 0.1);
    useSettingsStore.getState().savePaperPreset('Mine');
    expect(useSettingsStore.getState().paperStyle.presets).toHaveLength(1);
    expect(useSettingsStore.getState().paperStyle.presets[0]?.style.erode).toBe(0.1);

    const imported = useSettingsStore
      .getState()
      .importPaperPreset(JSON.stringify({ name: 'Theirs', style: { erode: 0.2 } }));
    expect(imported.ok).toBe(true);
    expect(useSettingsStore.getState().importPaperPreset('{')).toEqual({
      ok: false,
      reason: 'invalid-json',
    });
    expect(useSettingsStore.getState().paperStyle.presets.map((preset) => preset.name)).toEqual([
      'Mine',
      'Theirs',
    ]);

    useSettingsStore.getState().removePaperPreset('Mine');
    expect(useSettingsStore.getState().paperStyle.presets.map((preset) => preset.name)).toEqual([
      'Theirs',
    ]);
    // Everything above survives a restart.
    expect((await freshSettingsStore()).getState().paperStyle.presets).toEqual([
      { version: 1, name: 'Theirs', style: { ...DEFAULT_PAPER_STYLE, erode: 0.2 } },
    ]);
  });
});

describe('paperExport', () => {
  const PAPER_EXPORT_KEY = storageKey(STORAGE_KEYS.paperExport);
  const SIMULATOR_SETTINGS_KEY = storageKey(STORAGE_KEYS.simulatorSettings);
  const WHITE_PAGE = { ...DEFAULT_PAPER_EXPORT_SETTINGS, background: '#ffffff' };

  it('starts every kind from its first-run options and writes nothing until the user exports', async () => {
    const { paperExport } = (await freshSettingsStore()).getState();
    expect(paperExport).toEqual(paperExportMemoryOf(DEFAULT_PAPER_EXPORT_SETTINGS));
    // Every kind opens at one size in mm: a step's sheet, a figure across its
    // longer side.
    for (const kind of ['folded-figure', 'step', 'simulation'] as const) {
      expect(paperExport[kind].sheet).toEqual({ mm: DEFAULT_PAPER_SIZE_MM });
    }
    expect(localStorage.getItem(PAPER_EXPORT_KEY)).toBeNull();
  });

  it('seeds every kind with a white page from the simulator settings’ retired export background, once', async () => {
    localStorage.setItem(SIMULATOR_SETTINGS_KEY, JSON.stringify({ exportBackground: 'white' }));
    expect((await freshSettingsStore()).getState().paperExport).toEqual(
      paperExportMemoryOf(WHITE_PAGE)
    );
    // Written at once: the simulator slice drops the retired key on its next
    // edit, so the seed would otherwise be lost to the second read.
    expect(readJson(PAPER_EXPORT_KEY, null)).toEqual({
      version: 2,
      kinds: paperExportMemoryOf(WHITE_PAGE),
    });
    localStorage.setItem(SIMULATOR_SETTINGS_KEY, JSON.stringify({ showViewCube: false }));
    expect((await freshSettingsStore()).getState().paperExport).toEqual(
      paperExportMemoryOf(WHITE_PAGE)
    );
  });

  it('reads a transparent or theme export background as a transparent page, and writes nothing', async () => {
    for (const exportBackground of ['transparent', 'theme']) {
      localStorage.setItem(SIMULATOR_SETTINGS_KEY, JSON.stringify({ exportBackground }));
      expect((await freshSettingsStore()).getState().paperExport).toEqual(
        paperExportMemoryOf(DEFAULT_PAPER_EXPORT_SETTINGS)
      );
      expect(localStorage.getItem(PAPER_EXPORT_KEY)).toBeNull();
    }
  });

  it('reads a page stored before the split as every kind’s, over the simulator settings beside it', async () => {
    localStorage.setItem(SIMULATOR_SETTINGS_KEY, JSON.stringify({ exportBackground: 'white' }));
    localStorage.setItem(
      PAPER_EXPORT_KEY,
      JSON.stringify({ background: null, pngDpi: 300, format: 'png', style: 'builtin:diagram' })
    );
    const { paperExport } = (await freshSettingsStore()).getState();
    expect(paperExport).toEqual(
      paperExportMemoryOf({ ...DEFAULT_PAPER_EXPORT_SETTINGS, background: null, pngDpi: 300 })
    );
  });

  it('remembers one kind’s options, held to their range, and leaves the other kinds as they were', async () => {
    const simulation = { ...WHITE_PAGE, pngDpi: 600, format: 'png' as const };
    const foldedFigure = { ...DEFAULT_PAPER_EXPORT_SETTINGS, style: 'builtin:diagram' };
    localStorage.setItem(
      PAPER_EXPORT_KEY,
      JSON.stringify({
        version: 2,
        kinds: { simulation, 'folded-figure': foldedFigure, step: DEFAULT_PAPER_EXPORT_SETTINGS },
      })
    );
    const store = await freshSettingsStore();
    store.getState().rememberPaperExportOptions('step', {
      ...DEFAULT_PAPER_EXPORT_SETTINGS,
      sheet: { mm: 5 },
      keepHiddenFaces: false,
      pngDpi: 5000,
      format: 'png',
      style: 'user:Mine',
      marks: { letters: false, highlights: true },
    });
    const step = {
      ...DEFAULT_PAPER_EXPORT_SETTINGS,
      sheet: { mm: PAPER_SHEET_MM_RANGE.min },
      keepHiddenFaces: false,
      pngDpi: PAPER_PNG_DPI_RANGE.max,
      format: 'png',
      style: 'user:Mine',
      marks: { letters: false, highlights: true },
    };
    const expected = { simulation, 'folded-figure': foldedFigure, step };
    expect(store.getState().paperExport).toEqual(expected);
    expect(readJson(PAPER_EXPORT_KEY, null)).toEqual({ version: 2, kinds: expected });
    expect((await freshSettingsStore()).getState().paperExport).toEqual(expected);
  });
});

describe('creasePatternFoldedFigureStyle', () => {
  const FOLDED_FIGURE_KEY = storageKey(STORAGE_KEYS.creasePatternFoldedFigure);

  it('starts on the export slot with nothing stored', async () => {
    expect((await freshSettingsStore()).getState().creasePatternFoldedFigureStyle).toBe(
      PAPER_EXPORT_STYLE_SLOT
    );
  });

  it('reads a stored pick back, even one naming no preset, for the pickers to resolve', async () => {
    localStorage.setItem(FOLDED_FIGURE_KEY, JSON.stringify({ style: 'builtin:diagram' }));
    expect((await freshSettingsStore()).getState().creasePatternFoldedFigureStyle).toBe(
      'builtin:diagram'
    );
    localStorage.setItem(FOLDED_FIGURE_KEY, JSON.stringify({ style: 'user:Gone' }));
    expect((await freshSettingsStore()).getState().creasePatternFoldedFigureStyle).toBe(
      'user:Gone'
    );
  });

  it('reads anything else stored as the export slot', async () => {
    for (const junk of [
      'not json',
      '"builtin:diagram"',
      'null',
      '{}',
      '{"style":3}',
      '{"style":""}',
    ]) {
      localStorage.setItem(FOLDED_FIGURE_KEY, junk);
      expect((await freshSettingsStore()).getState().creasePatternFoldedFigureStyle).toBe(
        PAPER_EXPORT_STYLE_SLOT
      );
    }
  });

  it('remembers a pick in the store and on disk, and reads it back on the next start', async () => {
    useSettingsStore
      .getState()
      .rememberCreasePatternFoldedFigure({ style: 'user:Mine', spread: null });
    expect(useSettingsStore.getState().creasePatternFoldedFigureStyle).toBe('user:Mine');
    expect(readJson(FOLDED_FIGURE_KEY, null)).toEqual({ style: 'user:Mine' });
    expect((await freshSettingsStore()).getState().creasePatternFoldedFigureStyle).toBe(
      'user:Mine'
    );
  });

  it('leaves every paper export kind’s own style alone', () => {
    useSettingsStore
      .getState()
      .rememberCreasePatternFoldedFigure({ style: 'builtin:diagram', spread: null });
    for (const options of Object.values(useSettingsStore.getState().paperExport)) {
      expect(options.style).toBe(PAPER_EXPORT_STYLE_SLOT);
    }
  });
});

describe('creasePatternFoldedFigureSpread', () => {
  const FOLDED_FIGURE_KEY = storageKey(STORAGE_KEYS.creasePatternFoldedFigure);
  const DEFAULT: LayerSpreadOptions = {
    kind: 'connected',
    version: 1,
    amount: 0.5,
    reveal: [0.8, 0.6],
  };

  it('starts off, with nothing stored, and with a style stored before there was a spread', async () => {
    expect((await freshSettingsStore()).getState().creasePatternFoldedFigureSpread).toBeNull();
    localStorage.setItem(FOLDED_FIGURE_KEY, JSON.stringify({ style: 'builtin:diagram' }));
    const store = (await freshSettingsStore()).getState();
    expect(store.creasePatternFoldedFigureSpread).toBeNull();
    expect(store.creasePatternFoldedFigureStyle).toBe('builtin:diagram');
  });

  it('reads back each kind a save wrote', async () => {
    for (const spread of [
      DEFAULT,
      { kind: 'depth', amount: 0.025, toward: 'down' },
      { kind: 'affine', amount: 0.03, keep: 'top', skew: 1, axisDeg: 81 },
    ]) {
      localStorage.setItem(FOLDED_FIGURE_KEY, JSON.stringify({ style: 'builtin:diagram', spread }));
      expect((await freshSettingsStore()).getState().creasePatternFoldedFigureSpread).toEqual(
        spread
      );
    }
  });

  it('reads a damaged spread, or a newer build’s, as off, and keeps the style beside it', async () => {
    for (const spread of [
      'connected',
      { kind: 'connected', version: 1, amount: 'half', reveal: [0.8, 0.6] },
      { kind: 'depth', amount: 0.025 },
      // Version 2 is equal opening (`equalOpening.ts`); a later one is a newer build's.
      { kind: 'connected', version: 4, amount: 0.5, reveal: [0.8, 0.6] },
      { kind: 'woven', amount: 0.5 },
      { ...DEFAULT, swirl: 1 },
    ]) {
      localStorage.setItem(FOLDED_FIGURE_KEY, JSON.stringify({ style: 'builtin:diagram', spread }));
      const store = (await freshSettingsStore()).getState();
      expect(store.creasePatternFoldedFigureSpread).toBeNull();
      expect(store.creasePatternFoldedFigureStyle).toBe('builtin:diagram');
    }
  });

  it('remembers a spread beside the style, in the store and on disk, as a file holds a spread', async () => {
    useSettingsStore
      .getState()
      .rememberCreasePatternFoldedFigure({ style: 'user:Mine', spread: DEFAULT });
    expect(useSettingsStore.getState().creasePatternFoldedFigureSpread).toEqual(DEFAULT);
    expect(readJson(FOLDED_FIGURE_KEY, null)).toEqual({ style: 'user:Mine', spread: DEFAULT });
    expect((await freshSettingsStore()).getState().creasePatternFoldedFigureSpread).toEqual(
      DEFAULT
    );
    // Off again: the bytes every build before a spread wrote.
    useSettingsStore
      .getState()
      .rememberCreasePatternFoldedFigure({ style: 'user:Mine', spread: null });
    expect(readJson(FOLDED_FIGURE_KEY, null)).toEqual({ style: 'user:Mine' });
    expect((await freshSettingsStore()).getState().creasePatternFoldedFigureSpread).toBeNull();
  });
});

describe('foldVideoExport', () => {
  const KEY = storageKey(STORAGE_KEYS.foldVideoExport);
  const DIAGRAM_KEY = storageKey(STORAGE_KEYS.diagramVideoExport);
  const MADE = {
    size: 'custom',
    resolution: '1440p',
    width: 1600,
    height: 1000,
    speed: 'custom',
    rate: 2.5,
    captions: false,
    background: '#102030',
    diagrams: false,
    diagramSeconds: 3.5,
    pattern: true,
  } as const;

  beforeEach(() => {
    localStorage.removeItem(KEY);
    localStorage.removeItem(DIAGRAM_KEY);
  });

  it('opens on a square video at normal speed with captions, until one has been saved', async () => {
    const { fold, diagram } = (await freshSettingsStore()).getState().foldVideoExport;
    expect(fold).toMatchObject({
      size: 'square',
      resolution: '1080p',
      speed: 'normal',
      captions: true,
      diagrams: false,
    });
    expect(diagram).toEqual({ ...fold, diagrams: true });
  });

  it('remembers how the last video was made, and nothing else about it', async () => {
    useSettingsStore
      .getState()
      .rememberFoldVideoExport('fold', { ...MADE, scope: 'this' } as typeof MADE);
    expect(useSettingsStore.getState().foldVideoExport.fold).toEqual(MADE);
    expect(readJson(KEY, null)).toEqual(MADE);
    expect((await freshSettingsStore()).getState().foldVideoExport.fold).toEqual(MADE);
  });

  it('remembers a diagram’s apart from a sequence’s', async () => {
    const { foldVideoExport, rememberFoldVideoExport } = useSettingsStore.getState();
    rememberFoldVideoExport('diagram', MADE);
    expect(readJson(DIAGRAM_KEY, null)).toEqual(MADE);
    expect(readJson(KEY, null)).toBeNull();
    const now = useSettingsStore.getState().foldVideoExport;
    expect(now).toEqual({ fold: foldVideoExport.fold, diagram: MADE });
    expect((await freshSettingsStore()).getState().foldVideoExport.diagram).toEqual(MADE);
  });

  it('opens the Diagram’s export on its video after one of a diagram, not of a sequence', async () => {
    const { rememberDiagramExport, rememberFoldVideoExport, diagramExport } =
      useSettingsStore.getState();
    rememberDiagramExport({ ...diagramExport, kind: 'svg', dpi: 600 });
    rememberFoldVideoExport('fold', MADE);
    expect(useSettingsStore.getState().diagramExport.kind).toBe('svg');
    rememberFoldVideoExport('diagram', MADE);
    const next = (await freshSettingsStore()).getState().diagramExport;
    expect(next).toMatchObject({ kind: 'video', dpi: 600 });
  });

  it('reads what an older build, a newer one or a damaged store left there field by field', async () => {
    localStorage.setItem(KEY, JSON.stringify({ size: 'round', speed: 'slow', captions: 'yes' }));
    expect((await freshSettingsStore()).getState().foldVideoExport.fold).toMatchObject({
      size: 'square',
      speed: 'slow',
      captions: true,
      pattern: false,
    });
    localStorage.setItem(KEY, '"reels"');
    expect((await freshSettingsStore()).getState().foldVideoExport.fold).toMatchObject({
      size: 'square',
      speed: 'normal',
    });
  });
});
