import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DIAGRAM_LINE_MODES } from '../../diagram/annotate/lineMode';
import { storageKey, STORAGE_KEYS } from '../../lib/storage';
import { useSettingsStore } from '../../store/settingsStore';
import { FoldLineModeGlyph } from '../fold/FoldLineModeGlyph';
import { TooltipProvider } from '../ui/Tooltip';
import { DiagramAnnotateToolParameters } from './DiagramAnnotateToolParameters';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Radix Select scrolls the selected option into view as it opens.
if (!Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = () => {};
}

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  container?.remove();
  container = null;
  useSettingsStore.setState(useSettingsStore.getInitialState(), true);
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('DiagramAnnotateToolParameters', () => {
  it('offers star fill only for Star and keeps it for the next mark', () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }));
    useSettingsStore.setState({ diagramAnnotateStarFill: 'black' });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    const render = (tool: 'star' | 'circle' | null) =>
      act(() =>
        root!.render(
          <TooltipProvider>
            <DiagramAnnotateToolParameters tool={tool} />
          </TooltipProvider>
        )
      );
    const group = () => container!.querySelector('fieldset[aria-label="Star Fill"]');
    render(null);
    expect(group()).toBeNull();
    render('circle');
    expect(group()).toBeNull();
    render('star');
    const options = () => [
      ...group()!.querySelectorAll<HTMLButtonElement>(
        '[role="group"][aria-label="Star Fill"] button'
      ),
    ];
    // Filled, then Outline, each a small star; Filled until one is chosen.
    expect(options().map((each) => each.textContent)).toEqual(['Filled', 'Outline']);
    expect(
      options().map((each) =>
        each.querySelector('[data-glyph-fill]')!.getAttribute('data-glyph-fill')
      )
    ).toEqual(['black', 'white']);
    expect(options().map((each) => each.getAttribute('aria-pressed'))).toEqual(['true', 'false']);
    act(() => options()[1]!.click());
    expect(useSettingsStore.getState().diagramAnnotateStarFill).toBe('white');
  });

  it('offers the Push Arrow tool its Shape, each drawn as the push it lays, and keeps the choice for the next push', () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }));
    useSettingsStore.setState({ diagramAnnotatePushShape: 'fishtail' });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    act(() =>
      root!.render(
        <TooltipProvider>
          <DiagramAnnotateToolParameters tool="push-arrow" />
        </TooltipProvider>
      )
    );
    const options = () => [
      ...container!.querySelectorAll<HTMLButtonElement>(
        'fieldset[aria-label="Shape"] [role="group"][aria-label="Shape"] button'
      ),
    ];
    // Fishtail, the default, first and chosen, then Straight, as the Layers row offers them.
    expect(options().map((each) => each.textContent)).toEqual(['Fishtail', 'Straight']);
    expect(
      options().map((each) =>
        each.querySelector('[data-glyph-shape]')!.getAttribute('data-glyph-shape')
      )
    ).toEqual(['fishtail', 'straight']);
    expect(options().map((each) => each.getAttribute('aria-pressed'))).toEqual(['true', 'false']);
    act(() => options()[1]!.click());
    expect(useSettingsStore.getState().diagramAnnotatePushShape).toBe('straight');
    expect(localStorage.getItem(storageKey(STORAGE_KEYS.diagramAnnotatePushShape))).toBe(
      'straight'
    );
    expect(options().map((each) => each.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
    act(() => options()[0]!.click());
    expect(localStorage.getItem(storageKey(STORAGE_KEYS.diagramAnnotatePushShape))).toBeNull();
  });

  it('offers the Line tool Fold’s ways to locate a line, by Fold’s icons, and keeps the choice for the next line', () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }));
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    act(() =>
      root!.render(
        <TooltipProvider delayDuration={0}>
          <DiagramAnnotateToolParameters tool="line" />
        </TooltipProvider>
      )
    );
    const options = () => [
      ...container!.querySelectorAll<HTMLButtonElement>(
        'fieldset[aria-label="Locate line"] [role="group"][aria-label="Locate line"] button'
      ),
    ];
    const pressed = () => options().map((each) => each.getAttribute('aria-pressed'));
    // Side by side, each Fold's icon for it alone, named by Fold's name for it.
    expect(options().map((each) => each.getAttribute('aria-label'))).toEqual([
      'Free line',
      'Axiom 2: point onto point',
      'Axiom 3: edge onto edge',
      'Axiom 4: perpendicular through a point',
    ]);
    expect(options().map((each) => each.innerHTML)).toEqual(
      DIAGRAM_LINE_MODES.map((mode) => renderToStaticMarkup(<FoldLineModeGlyph mode={mode} />))
    );
    // A free line until another way is chosen.
    expect(pressed()).toEqual(['true', 'false', 'false', 'false']);
    // Its name is its tooltip, as an icon's is.
    act(() => options()[2]!.focus());
    expect(document.querySelector('[role="tooltip"]')?.textContent).toBe('Axiom 3: edge onto edge');
    act(() => options()[2]!.click());
    expect(useSettingsStore.getState().diagramAnnotateLineMode).toBe('axiom-3');
    expect(localStorage.getItem(storageKey(STORAGE_KEYS.diagramAnnotateLineMode))).toBe('axiom-3');
    expect(pressed()).toEqual(['false', 'false', 'true', 'false']);
  });

  it('offers Shade Color only for Shade: a well showing Auto, from the paper, or the colour picked in it', () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }));
    useSettingsStore.setState({ diagramAnnotateShadeColor: null });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    const render = (tool: 'shade' | 'rectangle') =>
      act(() =>
        root!.render(
          <TooltipProvider>
            <DiagramAnnotateToolParameters tool={tool} />
          </TooltipProvider>
        )
      );
    const well = () =>
      container!.querySelector<HTMLButtonElement>(
        'fieldset[aria-label="Shade Color"] button[aria-label^="Shade Color:"]'
      );
    const reset = () =>
      container!.querySelector<HTMLButtonElement>(
        'fieldset[aria-label="Shade Color"] button[aria-label="Reset Shade Color to default"]'
      );
    render('rectangle');
    expect(well()).toBeNull();
    render('shade');
    expect(well()!.getAttribute('aria-label')).toBe('Shade Color: Auto');
    expect(reset()).toBeNull();
    // A colour picked in the well is the next shade's, and the well shows it.
    const picker = container!.querySelector<HTMLInputElement>(
      'fieldset[aria-label="Shade Color"] input[type="color"]'
    )!;
    picker.showPicker = () => undefined;
    act(() => well()!.click());
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    act(() => {
      setter.call(picker, '#c0d8ff');
      picker.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(useSettingsStore.getState().diagramAnnotateShadeColor).toBe('#c0d8ff');
    expect(well()!.textContent).toBe('#c0d8ff');
    // Its reset, Auto again.
    act(() => reset()!.click());
    expect(useSettingsStore.getState().diagramAnnotateShadeColor).toBeNull();
    expect(well()!.textContent).toBe('Auto');
  });

  it('leaves line type to the permanent rail', () => {
    container = document.createElement('div');
    root = createRoot(container);
    act(() =>
      root!.render(
        <TooltipProvider>
          <DiagramAnnotateToolParameters tool="line" />
        </TooltipProvider>
      )
    );
    expect(container.querySelector('[aria-label="Line Type"]')).toBeNull();
  });

  it('offers text defaults only for Text and keeps them for the next label', () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }));
    Element.prototype.hasPointerCapture ??= () => false;
    Element.prototype.releasePointerCapture ??= () => undefined;
    Element.prototype.scrollIntoView ??= () => undefined;
    useSettingsStore.setState({
      diagramAnnotateTextStyle: { color: null, bold: false, halo: false, sizePt: null },
    });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    const render = (tool: 'label' | null) =>
      act(() =>
        root!.render(
          <TooltipProvider>
            <DiagramAnnotateToolParameters tool={tool} />
          </TooltipProvider>
        )
      );
    const group = () => container!.querySelector('fieldset[aria-label="Text Style"]');
    render(null);
    expect(group()).toBeNull();
    render('label');
    const color = () =>
      group()!.querySelector<HTMLButtonElement>('button[aria-label="Text Color"]')!;
    const size = () => group()!.querySelector<HTMLButtonElement>('button[aria-label="Size"]')!;
    const bold = () => group()!.querySelector<HTMLButtonElement>('[aria-label="Bold"]')!;
    const halo = () => group()!.querySelector<HTMLButtonElement>('[aria-label="Halo"]')!;
    // Today's look until one is chosen.
    expect([color().textContent, size().textContent]).toEqual(['Ink', 'With the picture']);
    expect([bold().getAttribute('aria-checked'), halo().getAttribute('aria-checked')]).toEqual([
      'false',
      'false',
    ]);
    const choose = (select: HTMLButtonElement, name: string) => {
      act(() =>
        select.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      );
      const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
        (each) => each.textContent === name
      )!;
      act(() =>
        option.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      );
    };
    choose(color(), 'Reference');
    act(() => bold().click());
    act(() => halo().click());
    choose(size(), '9 pt');
    expect(useSettingsStore.getState().diagramAnnotateTextStyle).toEqual({
      color: '#c91d87',
      bold: true,
      halo: true,
      sizePt: 9,
    });
    expect([bold().getAttribute('aria-checked'), halo().getAttribute('aria-checked')]).toEqual([
      'true',
      'true',
    ]);
    expect(size().textContent).toBe('9 pt');
  });

  it('shares a persisted circle mode across circular tools without changing existing marks', () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }));
    useSettingsStore.setState({ diagramAnnotateCircleMode: 'bounds' });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    const render = (tool: 'circle' | 'close-up' | 'enlarge' | 'x-ray' | 'enlarge-frame') =>
      act(() =>
        root!.render(
          <TooltipProvider>
            <DiagramAnnotateToolParameters tool={tool} />
          </TooltipProvider>
        )
      );
    render('circle');
    act(() => container!.querySelector<HTMLButtonElement>('button[title="Center"]')!.click());
    expect(useSettingsStore.getState().diagramAnnotateCircleMode).toBe('center');
    expect(localStorage.getItem(storageKey(STORAGE_KEYS.diagramAnnotateCircleMode))).toBe('center');
    for (const tool of ['close-up', 'enlarge', 'x-ray'] as const) {
      render(tool);
      expect(container!.querySelector('button[title="Center"]')!.getAttribute('aria-pressed')).toBe(
        'true'
      );
    }
    render('enlarge-frame');
    expect(container!.textContent).toBe('');
  });
});
