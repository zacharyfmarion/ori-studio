import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { focusOwnsArrowKeys } from '../../keyboard/arrowKeyOwners';
import type { DiagramStepAction } from '../../diagram/actions/diagramActions';
import type { DiagramPatternSheets } from '../../diagram/capture/useDiagramPatternSheets';
import { cpStep } from '../../diagram/document/diagramSteps.fixtures';
import { sheetRegions } from '../../cp-workspace/sheets/cpSheetRegions';
import { fitSheetThumbnail } from '../../cp-workspace/sheets/sheetThumbnail';
import { DIAGRAM_STEPS_OVERLAY_ATTRIBUTE } from '../../diagram/stepsView';
import { twoSquaresIndex } from '../../diagram/capture/capture.fixtures';
import { DiagramPatternPicker } from './DiagramPatternPicker';
import { DiagramStepPicture } from './DiagramStepPicture';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  host = null;
});

function mount(node: React.ReactNode) {
  if (!host) {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  }
  act(() => root!.render(node));
}

const index = twoSquaresIndex();
const regions = sheetRegions(index);
const SHEETS: DiagramPatternSheets = {
  status: 'ready',
  sheets: [...regions, ...regions].map((sheet, position) => ({
    sheet: { ...sheet, id: position },
    thumbnail: null,
  })),
  index,
};

const options = () => [...host!.querySelectorAll<HTMLButtonElement>('[role="option"]')];

function press(key: string) {
  act(() => {
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  });
}

describe('DiagramPatternPicker', () => {
  it('is one tab stop that the arrows, Home and End move along, and keeps them from the Diagram', () => {
    mount(
      <DiagramPatternPicker
        sheets={SHEETS}
        selectedId={1}
        busy={false}
        showAs="crease-pattern"
        onShowAs={vi.fn()}
        onPick={vi.fn()}
        onCancel={vi.fn()}
      />
    );
    // The tab stop starts on the pattern the step shows.
    expect(options().map((option) => option.tabIndex)).toEqual([-1, 0, -1, -1]);
    options()[1]!.focus();
    // The Diagram's step keys stand down here: a listbox of its own.
    expect(focusOwnsArrowKeys(document.activeElement)).toBe(true);
    press('ArrowRight');
    expect(document.activeElement).toBe(options()[2]);
    press('End');
    expect(document.activeElement).toBe(options()[3]);
    press('ArrowDown');
    expect(document.activeElement).toBe(options()[3]);
    press('Home');
    expect(document.activeElement).toBe(options()[0]);
    press('ArrowLeft');
    expect(document.activeElement).toBe(options()[0]);
    expect(options().map((option) => option.tabIndex)).toEqual([0, -1, -1, -1]);
  });

  it('says how the step will show the pattern it links, and changes it', () => {
    const onShowAs = vi.fn();
    mount(
      <DiagramPatternPicker
        sheets={SHEETS}
        selectedId={null}
        busy={false}
        showAs="folded"
        onShowAs={onShowAs}
        onPick={vi.fn()}
        onCancel={vi.fn()}
      />
    );
    const ways = [
      ...host!.querySelectorAll<HTMLElement>('[role="group"][aria-label="Show as"] button'),
    ];
    expect(ways.map((way) => [way.textContent, way.getAttribute('aria-pressed')])).toEqual([
      ['Crease Pattern', 'false'],
      ['Folded', 'true'],
      ['Simulated', 'false'],
    ]);
    act(() => ways[0]!.click());
    expect(onShowAs).toHaveBeenCalledWith('crease-pattern');
  });

  it('refuses a pick while a link is captured, keeping the focus where it is', () => {
    const onPick = vi.fn();
    mount(
      <DiagramPatternPicker
        sheets={SHEETS}
        selectedId={null}
        busy
        showAs="crease-pattern"
        onShowAs={vi.fn()}
        onPick={onPick}
        onCancel={vi.fn()}
      />
    );
    const first = options()[0]!;
    first.focus();
    act(() => first.click());
    expect(onPick).not.toHaveBeenCalled();
    expect(first.disabled).toBe(false);
    expect(first.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(first);
  });

  it('shows a pattern large from its eye, and a press on the eye never links it', () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      }
    );
    const thumbnail = fitSheetThumbnail([{ x1: 0, y1: 0, x2: 10, y2: 10, role: 'mountain' }]);
    const onPick = vi.fn();
    mount(
      <DiagramPatternPicker
        sheets={{
          ...SHEETS,
          sheets: SHEETS.sheets.map((sheet, position) => ({
            ...sheet,
            thumbnail: position === 0 ? thumbnail : null,
          })),
        }}
        selectedId={null}
        busy={false}
        showAs="crease-pattern"
        onShowAs={vi.fn()}
        onPick={onPick}
        onCancel={vi.fn()}
      />
    );
    // An eye only where there is a drawing to enlarge.
    const eyes = host!.querySelectorAll<HTMLElement>('[data-pattern-preview]');
    expect(eyes).toHaveLength(1);
    const eye = eyes[0]!;
    const panel = () => document.querySelector('[data-pattern-preview-panel]');
    expect(panel()).toBeNull();

    // A tap, which has no hover, toggles the preview; neither tap links.
    const tap = () =>
      act(() => {
        const down = new MouseEvent('pointerdown', { bubbles: true, cancelable: true });
        Object.defineProperty(down, 'pointerType', { value: 'touch' });
        eye.dispatchEvent(down);
        eye.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      });
    tap();
    expect(panel()?.textContent).toBe('Pattern 1');
    expect(panel()?.querySelector('[data-sheet-thumbnail]')).not.toBeNull();
    tap();
    expect(panel()).toBeNull();
    expect(onPick).not.toHaveBeenCalled();

    // With the Diagram's steps on screen, it renders into the overlay over them.
    const overlay = document.createElement('div');
    overlay.setAttribute(DIAGRAM_STEPS_OVERLAY_ATTRIBUTE, '');
    document.body.append(overlay);
    tap();
    expect(overlay.contains(panel())).toBe(true);
    tap();
    expect(panel()).toBeNull();
    overlay.remove();

    // The option itself still links.
    act(() => options()[0]!.click());
    expect(onPick).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});

describe('the picker in the Picture section', () => {
  const link = vi.fn();
  const actions: DiagramStepAction[] = [
    { kind: 'command', id: 'upload-picture', label: 'Upload…', disabled: false, run: vi.fn() },
    { kind: 'command', id: 'link-pattern', label: 'Relink Pattern…', disabled: false, run: link },
  ];

  // Its pattern's thumbnail sizes itself to its box.
  beforeEach(() =>
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    )
  );
  afterEach(() => vi.unstubAllGlobals());

  // A linked step, whose picker Relink Pattern… opened: an empty step's stands open, with no verb to return to.
  function section(open: boolean) {
    return (
      <DiagramStepPicture
        step={cpStep('step-a')}
        asset={null}
        notices={[]}
        actions={actions}
        link={null}
        detailOpen={false}
        annotating={false}
        patternOpen
        capture={null}
        picker={
          open && (
            <DiagramPatternPicker
              sheets={SHEETS}
              selectedId={null}
              busy={false}
              showAs="crease-pattern"
              onShowAs={vi.fn()}
              onPick={vi.fn()}
              onCancel={vi.fn()}
            />
          )
        }
      />
    );
  }

  // A pick or Cancel unmounted the focused control, and the page took the
  // focus: the next Tab started from the top of the document.
  it('hands the focus back to Relink Pattern… when the picker closes under it', () => {
    mount(section(true));
    options()[2]!.focus();
    mount(section(false));
    expect(document.activeElement?.textContent).toContain('Relink Pattern…');
  });

  it('leaves the focus where the user moved it', () => {
    mount(section(true));
    const elsewhere = document.createElement('input');
    document.body.append(elsewhere);
    elsewhere.focus();
    mount(section(false));
    expect(document.activeElement).toBe(elsewhere);
    elsewhere.remove();
  });
});
