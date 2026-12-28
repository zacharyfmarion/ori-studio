import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PAPER_STYLE } from '../../lib/paper/paperStyle';
import { paperPresetRows } from '../../lib/paperPresetRows';
import { withExportStyle, withStyleAdded, withStyleOnScreen } from '../../lib/paperStyleList';
import { useSettingsStore } from '../../store/settingsStore';
import type { PostHogClientLike } from '../bootstrap';
import { paperDisplayStyleName, paperExportStyleName } from '../paperStyleProperties';
import { AnalyticsRuntimeProvider } from '../runtime';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const initialSettings = useSettingsStore.getInitialState();
const store = () => useSettingsStore.getState();
const names = () => ({
  display: paperDisplayStyleName(store().paperStyle),
  export: paperExportStyleName(store().paperStyle),
});
const row = (key: string) =>
  paperPresetRows(store().paperStyle.presets).find((entry) => entry.key === key)!;
const onScreen = (key: string) => store().setPaperStyles(withStyleOnScreen(store(), row(key)));
const forExports = (key: string | null) =>
  store().setPaperStyles(withExportStyle(store(), key === null ? null : row(key)));
const save = (name: string) =>
  store().setPaperStyles(
    withStyleAdded(
      store(),
      { version: 1, name, style: { ...DEFAULT_PAPER_STYLE, erode: 0.02 } },
      { builtIn: [] }
    )
  );

beforeEach(() => {
  localStorage.clear();
  useSettingsStore.setState(initialSettings, true);
});

afterEach(() => {
  useSettingsStore.setState(initialSettings, true);
});

describe('the paper style a person runs', () => {
  it('reads a first run as Default, with exports following it', () => {
    expect(names()).toEqual({ display: 'default', export: 'linked' });
  });

  it('names a built-in by its id, and a style of the person’s own as custom, never by name', () => {
    onScreen('builtin:diagram');
    expect(names().display).toBe('diagram');
    save('My crane');
    expect(names().display).toBe('custom');
    // Changed from a pane, it is still theirs: the change is to the style.
    store().setPaperStyleField('paper.front', '#123456');
    expect(names().display).toBe('custom');
  });

  it('reads a built-in changed from a pane as unsaved', () => {
    store().setPaperStyleField('erode', 0.02);
    expect(names().display).toBe('unsaved');
  });

  it('names the style exports have of their own', () => {
    forExports('builtin:default');
    expect(names()).toEqual({ display: 'default', export: 'default' });
    forExports('builtin:diagram');
    expect(names()).toEqual({ display: 'default', export: 'diagram' });
    forExports(null);
    expect(names().export).toBe('linked');
  });
});

describe('AnalyticsRuntimeProvider paper style sync', () => {
  let container: HTMLElement;
  let root: Root;

  function makeFakeClient() {
    return {
      init: vi.fn(),
      register: vi.fn(),
      opt_in_capturing: vi.fn(),
      opt_out_capturing: vi.fn(),
      identify: vi.fn(),
      capture: vi.fn(),
      reset: vi.fn(),
    } satisfies PostHogClientLike;
  }

  /** Every paper style registration, in order. */
  function registered(client: ReturnType<typeof makeFakeClient>) {
    return client.register.mock.calls
      .map(([props]) => props as Record<string, unknown>)
      .filter((props) => 'paper_display_style' in props);
  }

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('registers both on mount, and again only when a name changes', () => {
    const client = makeFakeClient();
    act(() => root.render(createElement(AnalyticsRuntimeProvider, { client, children: null })));
    expect(registered(client)).toEqual([
      { paper_display_style: 'default', paper_export_style: 'linked' },
    ]);

    // A colour drag writes the store per move; while the name holds, nothing
    // is registered again.
    act(() => onScreen('builtin:diagram'));
    act(() => store().setPaperStyleField('paper.front', '#111111'));
    act(() => store().setPaperStyleField('paper.front', '#222222'));
    act(() => forExports('builtin:default'));
    expect(registered(client)).toEqual([
      { paper_display_style: 'default', paper_export_style: 'linked' },
      { paper_display_style: 'diagram', paper_export_style: 'linked' },
      { paper_display_style: 'unsaved', paper_export_style: 'linked' },
      { paper_display_style: 'unsaved', paper_export_style: 'default' },
    ]);
  });

  it('is inert when analytics never initialized', () => {
    act(() =>
      root.render(createElement(AnalyticsRuntimeProvider, { client: null, children: null }))
    );
    expect(() => act(() => onScreen('builtin:diagram'))).not.toThrow();
  });
});
