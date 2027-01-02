import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  requestChoice,
  requestConfirmation,
  requestCreasePatternExportOptions,
  requestPositiveNumber,
  useCommandDialogStore,
} from '../store/commandDialogStore';
import {
  CREASE_EXPORT_PALETTES,
  DEFAULT_CREASE_EXPORT_FOLDED_FIGURE,
  DEFAULT_CREASE_EXPORT_OPTIONS,
} from '../lib/creaseExport';
import type { CreaseExportDialogResult } from '../store/commandDialogStore';
import { segmentFoldDocument } from '../lib/creasePatternSegmentation';
import type { FoldDocument } from '../engine/types';
import type {
  OristudioCpFoldedPaperScene,
  OristudioCpFoldedRenderSnapshot,
} from '../engine/oristudioCpTypes';
import { DEFAULT_PAPER_STYLE } from '../lib/paper/paperStyle';
import { builtInPaperPreset } from '../lib/paper/paperPresets';
import { IDENTITY_CP_MODEL_TO_FOLD } from '../lib/creaseExportFold';
import { useSettingsStore } from '../store/settingsStore';
import { CommandDialogModal } from './CommandDialogModal';
import { TooltipProvider } from './ui/Tooltip';

function exportFold(): FoldDocument {
  return {
    vertices_coords: [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
    edges_vertices: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 0],
      [0, 2],
    ],
    edges_assignment: ['B', 'B', 'B', 'B', 'M'],
    faces_vertices: [
      [0, 1, 2],
      [0, 2, 3],
    ],
  };
}

/** {@link exportFold} with its diagonal folded to 90 degrees rather than flat. */
function partialFoldExportFold(): FoldDocument {
  return { ...exportFold(), edges_foldAngle: [0, 0, 0, 0, -90] };
}

/** Two disjoint squares, so segmentation yields two crease patterns. */
function twoPatternExportFold(): FoldDocument {
  return {
    vertices_coords: [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
      [3, 0],
      [4, 0],
      [4, 1],
      [3, 1],
    ],
    edges_vertices: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 0],
      [0, 2],
      [4, 5],
      [5, 6],
      [6, 7],
      [7, 4],
      [4, 6],
    ],
    edges_assignment: ['B', 'B', 'B', 'B', 'M', 'B', 'B', 'B', 'B', 'V'],
    faces_vertices: [
      [0, 1, 2],
      [0, 2, 3],
      [4, 5, 6],
      [4, 6, 7],
    ],
  };
}

/** The kernel's paper scene of the same figure: one face, the sheet as it is. */
function foldedScene(): OristudioCpFoldedPaperScene {
  const outline = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
  ];
  return {
    schema_version: 2,
    sheet_points: [],
    flipped: false,
    sheet: 1,
    faces: [
      {
        outline,
        points: [0, 1, 2],
        front_up: true,
        edges: outline.map((from, index) => ({
          from,
          to: outline[(index + 1) % outline.length]!,
          kind: 'border' as const,
        })),
      },
    ],
    subfaces: [{ polygon: outline, faces_top_to_bottom: [0] }],
    aux_lines: [],
  };
}

/** A minimal folded figure: one white facet. */
function foldedSnapshot(): OristudioCpFoldedRenderSnapshot {
  return {
    schema_version: 1,
    fixture: null,
    pass: null,
    primitives: [
      {
        sequence: 0,
        kind: 'fill_polygon',
        style: {
          paint: { kind: 'color', color: { red: 255, green: 255, blue: 255, alpha: 255 } },
          stroke: { kind: 'none' },
          antialias: 'default',
        },
        geometry: {
          kind: 'polygon',
          points: [
            { x: 0, y: 0 },
            { x: 1, y: 0 },
            { x: 1, y: 1 },
          ],
        },
      },
    ],
  };
}

/** Expand a collapsed controls section by clicking its title. */
function openSection(container: HTMLElement, title: string) {
  const toggle = Array.from(
    container.querySelectorAll<HTMLButtonElement>('button[aria-expanded]')
  ).find((button) => button.textContent === title);
  expect(toggle).toBeDefined();
  if (toggle?.getAttribute('aria-expanded') === 'false') toggle.click();
}

/** The text field a row's label names. */
function labelledField(container: HTMLElement, label: string): HTMLTextAreaElement {
  const element = Array.from(container.querySelectorAll('label')).find(
    (candidate) => candidate.textContent === label
  );
  const field = document.getElementById(element?.htmlFor ?? '');
  expect(field).toBeInstanceOf(HTMLTextAreaElement);
  return field as HTMLTextAreaElement;
}

/** Set a controlled input's value the way React's onChange expects. */
function setFieldValue(field: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const prototype = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
  const setter = Object.getOwnPropertyDescriptor(prototype.prototype, 'value')?.set;
  setter?.call(field, value);
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}
// Radix Select scrolls the selected option into view as it opens.
if (!Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = () => {};
}

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function renderModalHost() {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <TooltipProvider>
        <CommandDialogModal />
      </TooltipProvider>
    );
  });
  return container;
}

function findButton(label: string): HTMLButtonElement {
  const button = Array.from(container?.querySelectorAll('button') ?? []).find(
    (element) => element.textContent === label
  );
  expect(button).toBeDefined();
  return button as HTMLButtonElement;
}

/**
 * Choice options carry a label and a description, so match on the label: an
 * option's first child. The dialog's other buttons (close, Cancel) have none
 * with text.
 */
function findOption(label: string): HTMLButtonElement {
  const option = Array.from(container?.querySelectorAll<HTMLButtonElement>('button') ?? []).find(
    (element) => element.firstElementChild?.textContent === label
  );
  expect(option).toBeDefined();
  return option as HTMLButtonElement;
}

beforeEach(() => {
  useCommandDialogStore.setState(useCommandDialogStore.getInitialState(), true);
});

afterEach(() => {
  if (root) {
    act(() => {
      root?.unmount();
    });
  }
  container?.remove();
  root = null;
  container = null;
  useCommandDialogStore.setState(useCommandDialogStore.getInitialState(), true);
});

describe('CommandDialogModal', () => {
  it('resolves confirmation requests from an in-app modal', async () => {
    const rendered = renderModalHost();
    let result = Promise.resolve(false);

    act(() => {
      result = requestConfirmation({
        title: 'Reset Layout',
        message: 'Restore the default panel layout?',
        confirmLabel: 'Reset',
      });
    });

    expect(rendered.textContent).toContain('Restore the default panel layout?');
    await act(async () => {
      findButton('Reset').click();
      await result;
    });

    await expect(result).resolves.toBe(true);
  });

  it('takes focus on its safe button, and gives it back when it closes', async () => {
    renderModalHost();
    const before = document.createElement('button');
    document.body.append(before);
    try {
      act(() => before.focus());
      let result = Promise.resolve(false);
      act(() => {
        result = requestConfirmation({
          title: 'Delete step 2?',
          message: 'You can undo this.',
          confirmLabel: 'Delete',
          tone: 'danger',
        });
      });
      // Destructive: Cancel, so Enter cannot delete by accident.
      expect(document.activeElement).toBe(findButton('Cancel'));
      expect(
        container?.querySelector('[role="dialog"]')?.hasAttribute('data-shortcut-barrier')
      ).toBe(true);
      await act(async () => {
        findButton('Cancel').click();
        await result;
      });
      expect(document.activeElement).toBe(before);

      act(() => {
        result = requestConfirmation({
          title: 'Reset Layout',
          message: '?',
          confirmLabel: 'Reset',
        });
      });
      expect(document.activeElement).toBe(findButton('Reset'));
    } finally {
      before.remove();
    }
  });

  it('keeps Tab inside, and takes it back from the page behind', () => {
    const rendered = renderModalHost();
    act(() => void requestConfirmation({ title: 'Discard?', message: '?', tone: 'danger' }));
    const [first, , last] = rendered.querySelectorAll<HTMLElement>('[role="dialog"] button');
    const tab = (from: HTMLElement, shiftKey: boolean) => {
      from.focus();
      from.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true })
      );
      return document.activeElement;
    };
    expect(tab(last!, false)).toBe(first);
    expect(tab(first!, true)).toBe(last);
    // A click on the message leaves focus on <body>.
    last!.blur();
    expect(tab(document.body, false)).toBe(first);
  });

  it('resolves numeric requests from an in-app modal', async () => {
    const rendered = renderModalHost();
    let result = Promise.resolve<number | null>(null);

    act(() => {
      result = requestPositiveNumber({
        title: 'Split Edge',
        label: 'Distance',
        initialValue: '0.5',
        confirmLabel: 'Split',
      });
    });

    expect(rendered.textContent).toContain('Split Edge');
    expect((rendered.querySelector('input') as HTMLInputElement | null)?.value).toBe('0.5');
    await act(async () => {
      findButton('Split').click();
      await result;
    });

    await expect(result).resolves.toBe(0.5);
  });

  it('resolves crease-pattern export options with a live preview', async () => {
    const rendered = renderModalHost();
    const fold = exportFold();
    const segments = segmentFoldDocument(fold);
    let result = Promise.resolve<CreaseExportDialogResult | null>(null);

    act(() => {
      result = requestCreasePatternExportOptions({
        title: 'Export SVG',
        format: 'svg',
        fold,
        segments,
        initialOptions: { ...DEFAULT_CREASE_EXPORT_OPTIONS },
        grid: null,
        foldSegment: null,
        confirmLabel: 'Export SVG',
      });
    });

    expect(rendered.querySelector('.export-modal__preview img')).not.toBeNull();
    await act(async () => {
      (
        rendered.querySelector(
          '[aria-label="Include flat / unassigned creases"]'
        ) as HTMLButtonElement
      ).click();
      (rendered.querySelector('[aria-label="Show background color"]') as HTMLButtonElement).click();
    });
    await act(async () => {
      findButton('Export SVG').click();
      await result;
    });

    // Re-pinned when the folded figure moved onto the shared painter: the
    // content now carries the scene slot and the paper it is painted with,
    // whether or not a figure was folded.
    await expect(result).resolves.toEqual({
      options: {
        ...DEFAULT_CREASE_EXPORT_OPTIONS,
        includeUnassigned: false,
        showBackgroundColor: false,
      },
      content: {
        foldedFigure: null,
        foldedFigureScene: null,
        paper: { style: DEFAULT_PAPER_STYLE },
        foldedFigureTransform: undefined,
        grid: null,
        foldedFigureLayerOrder: 'default',
      },
    });
  });

  it('lists rendered thumbnails for a multi-pattern document', async () => {
    const rendered = renderModalHost();
    const fold = twoPatternExportFold();
    const segments = segmentFoldDocument(fold);
    let result = Promise.resolve<CreaseExportDialogResult | null>(null);

    act(() => {
      result = requestCreasePatternExportOptions({
        title: 'Export SVG',
        format: 'svg',
        fold,
        segments,
        initialOptions: { ...DEFAULT_CREASE_EXPORT_OPTIONS },
        grid: null,
        foldSegment: null,
        confirmLabel: 'Export SVG',
      });
    });

    const cards = rendered.querySelectorAll('.export-modal__pattern-card');
    // "All patterns" plus one card per pattern, each with a rendered thumbnail.
    expect(cards).toHaveLength(segments.length + 1);
    expect(rendered.querySelectorAll('.export-modal__pattern-thumb svg')).toHaveLength(
      segments.length + 1
    );

    await act(async () => {
      (cards[1] as HTMLButtonElement).click();
    });
    await act(async () => {
      findButton('Export SVG').click();
      await result;
    });

    await expect(result).resolves.toMatchObject({ options: { segmentId: segments[0]!.id } });
  });

  it('hides the thumbnail column for a single-pattern document', () => {
    const rendered = renderModalHost();
    const fold = exportFold();
    const segments = segmentFoldDocument(fold);

    act(() => {
      void requestCreasePatternExportOptions({
        title: 'Export SVG',
        format: 'svg',
        fold,
        segments,
        initialOptions: { ...DEFAULT_CREASE_EXPORT_OPTIONS },
        grid: null,
        foldSegment: null,
        confirmLabel: 'Export SVG',
      });
    });

    expect(rendered.querySelector('.export-modal__patterns')).toBeNull();
  });

  it('resolves the export theme and caption', async () => {
    const rendered = renderModalHost();
    const fold = exportFold();
    const segments = segmentFoldDocument(fold);
    let result = Promise.resolve<CreaseExportDialogResult | null>(null);

    act(() => {
      result = requestCreasePatternExportOptions({
        title: 'Export PNG',
        format: 'png',
        fold,
        segments,
        initialOptions: { ...DEFAULT_CREASE_EXPORT_OPTIONS },
        grid: null,
        foldSegment: null,
        confirmLabel: 'Export PNG',
      });
    });

    act(() => {
      openSection(rendered, 'Appearance');
      openSection(rendered, 'Text');
    });
    await act(async () => {
      findButton('Dark').click();
    });
    await act(async () => {
      setFieldValue(labelledField(rendered, 'Title'), 'Crane');
      setFieldValue(labelledField(rendered, 'Subtitle'), 'Traditional');
      setFieldValue(labelledField(rendered, 'Description'), 'Folded from a square.');
      // Each field commits on the next tick after a keystroke, as text rows do.
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      findButton('Export PNG').click();
      await result;
    });

    await expect(result).resolves.toMatchObject({
      options: {
        theme: 'dark',
        caption: { title: 'Crane', subtitle: 'Traditional', description: 'Folded from a square.' },
      },
    });
  });

  function openPngExport(fold: FoldDocument = exportFold()) {
    let result = Promise.resolve<CreaseExportDialogResult | null>(null);
    act(() => {
      result = requestCreasePatternExportOptions({
        title: 'Export PNG',
        format: 'png',
        fold,
        segments: segmentFoldDocument(fold),
        initialOptions: { ...DEFAULT_CREASE_EXPORT_OPTIONS },
        grid: null,
        foldSegment: null,
        confirmLabel: 'Export PNG',
      });
    });
    return () => result;
  }

  function stepper(rendered: HTMLElement, label: string) {
    return {
      field: rendered.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement,
      down: rendered.querySelector(`button[aria-label="Decrease ${label}"]`) as HTMLButtonElement,
      up: rendered.querySelector(`button[aria-label="Increase ${label}"]`) as HTMLButtonElement,
    };
  }

  function press(button: HTMLButtonElement, field: HTMLInputElement, times: number): string[] {
    const shown: string[] = [];
    for (let count = 0; count < times; count += 1) {
      act(() => button.click());
      shown.push(field.value);
    }
    return shown;
  }

  it('steps the line width and the point size by quarters, and exports what they show', async () => {
    const rendered = renderModalHost();
    const result = openPngExport();
    act(() => openSection(rendered, 'Appearance'));

    const width = stepper(rendered, 'Line width');
    expect(width.field.value).toBe('1');
    expect(press(width.down, width.field, 3)).toEqual(['0.75', '0.5', '0.25']);
    expect(width.down.disabled).toBe(true);
    // Past 1 too: a quarter at a time, all the way up.
    expect(press(width.up, width.field, 6)).toEqual(['0.5', '0.75', '1', '1.25', '1.5', '1.75']);

    const points = stepper(rendered, 'Point size');
    expect(points.field.value).toBe('0');
    expect(points.down.disabled).toBe(true);
    expect(press(points.up, points.field, 5)).toEqual(['0.25', '0.5', '0.75', '1', '1.25']);
    expect(press(points.down, points.field, 1)).toEqual(['1']);

    await act(async () => {
      findButton('Export PNG').click();
      await result();
    });
    await expect(result()).resolves.toMatchObject({ options: { lineWidth: 1.75, pointSize: 1 } });
  });

  it('saves a PNG at twice the page’s size, or another size picked from Resolution', async () => {
    const rendered = renderModalHost();
    const result = openPngExport();
    act(() => openSection(rendered, 'Appearance'));

    const trigger = rendered.querySelector<HTMLElement>('[aria-label="Resolution"]');
    expect(trigger?.textContent).toBe('2048 × 2048 px');
    // Enter opens the Select without a pointer, which jsdom cannot aim.
    await act(async () => {
      trigger?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
      );
    });
    const options = Array.from(document.querySelectorAll<HTMLElement>('[role="option"]'));
    expect(options.map((option) => option.textContent?.trim())).toEqual([
      '1024 × 1024 px',
      '2048 × 2048 px',
      '3072 × 3072 px',
      '4096 × 4096 px',
    ]);
    // The page's own size, which the export used to make, is one pick away.
    await act(async () => {
      options[0]?.click();
    });
    expect(trigger?.textContent).toBe('1024 × 1024 px');

    await act(async () => {
      findButton('Export PNG').click();
      await result();
    });
    await expect(result()).resolves.toMatchObject({ options: { pngScale: 1 } });
  });

  it('offers no resolution for an SVG, which has no pixels', () => {
    const rendered = renderModalHost();
    const fold = exportFold();
    act(() => {
      void requestCreasePatternExportOptions({
        title: 'Export SVG',
        format: 'svg',
        fold,
        segments: segmentFoldDocument(fold),
        initialOptions: { ...DEFAULT_CREASE_EXPORT_OPTIONS },
        grid: null,
        foldSegment: null,
        confirmLabel: 'Export SVG',
      });
    });
    act(() => openSection(rendered, 'Appearance'));
    expect(rendered.querySelector('[aria-label="Line width"]')).not.toBeNull();
    expect(rendered.querySelector('[aria-label="Resolution"]')).toBeNull();
  });

  it('folds the selected pattern and resolves the previewed figure', async () => {
    const rendered = renderModalHost();
    const fold = exportFold();
    const segments = segmentFoldDocument(fold);
    const foldSegment = vi.fn(async () => ({
      snapshot: foldedSnapshot(),
      scene: foldedScene(),
      discoveredCases: 1,
      transform: IDENTITY_CP_MODEL_TO_FOLD,
    }));
    let result = Promise.resolve<CreaseExportDialogResult | null>(null);

    act(() => {
      result = requestCreasePatternExportOptions({
        title: 'Export SVG',
        format: 'svg',
        fold,
        segments,
        initialOptions: { ...DEFAULT_CREASE_EXPORT_OPTIONS },
        grid: null,
        foldSegment,
        confirmLabel: 'Export SVG',
      });
    });

    const toggle = rendered.querySelector(
      '[aria-label="Include folded figure"]'
    ) as HTMLButtonElement;
    expect(toggle.hasAttribute('disabled')).toBe(false);

    await act(async () => {
      toggle.click();
    });
    await act(async () => {
      findButton('Export SVG').click();
      await result;
    });

    expect(foldSegment).toHaveBeenCalledTimes(1);
    // The scene the export paints, and the style and page it paints it with,
    // travel with the snapshot: the file is what the preview showed.
    await expect(result).resolves.toMatchObject({
      options: { includeFoldedFigure: true },
      content: {
        foldedFigure: { primitives: expect.any(Array) },
        foldedFigureScene: { faces: expect.any(Array) },
        paper: { style: DEFAULT_PAPER_STYLE },
        foldedFigureTransform: IDENTITY_CP_MODEL_TO_FOLD,
      },
    });
  });

  it('offers only front and back for the folded side', async () => {
    const rendered = renderModalHost();
    const fold = exportFold();
    const segments = segmentFoldDocument(fold);
    const foldSegment = vi.fn(async () => ({
      snapshot: foldedSnapshot(),
      scene: null,
      discoveredCases: 1,
      transform: IDENTITY_CP_MODEL_TO_FOLD,
    }));

    act(() => {
      void requestCreasePatternExportOptions({
        title: 'Export SVG',
        format: 'svg',
        fold,
        segments,
        initialOptions: { ...DEFAULT_CREASE_EXPORT_OPTIONS },
        grid: null,
        foldSegment,
        confirmLabel: 'Export SVG',
      });
    });

    await act(async () => {
      (rendered.querySelector('[aria-label="Include folded figure"]') as HTMLButtonElement).click();
    });
    // The section opens with the switch.
    const sectionToggle = Array.from(rendered.querySelectorAll('button[aria-expanded]')).find(
      (button) => button.textContent?.includes('Folded figure')
    );
    expect(sectionToggle?.getAttribute('aria-expanded')).toBe('true');

    const sides = rendered.querySelector('[role="group"][aria-label="Side"]');
    expect(sides).not.toBeNull();
    // The overlay states the kernel also has — Both and Transparent — are not
    // views the product offers, here or on the canvas.
    expect(
      Array.from(sides?.querySelectorAll('button') ?? []).map((button) => button.textContent)
    ).toEqual(['Front', 'Back']);
  });

  it('draws the grid into the preview and carries it into the export', async () => {
    const rendered = renderModalHost();
    const fold = exportFold();
    const segments = segmentFoldDocument(fold);
    const grid = {
      metadata: {
        interval_grid_size: 4,
        grid_size: 8,
        grid_xa: 1,
        grid_xb: 0,
        grid_xc: 1,
        grid_ya: 1,
        grid_yb: 0,
        grid_yc: 1,
        grid_angle: 90,
        base_state: 'WithinPaper',
        vertical_scale_position: 0,
        horizontal_scale_position: 0,
        draw_diagonal_gridlines: false,
      },
      transform: { scale: 1 / 400, offsetX: 0.5, offsetY: 0.5 },
    };
    let result = Promise.resolve<CreaseExportDialogResult | null>(null);

    act(() => {
      result = requestCreasePatternExportOptions({
        title: 'Export SVG',
        format: 'svg',
        fold,
        segments,
        initialOptions: { ...DEFAULT_CREASE_EXPORT_OPTIONS },
        grid,
        foldSegment: null,
        confirmLabel: 'Export SVG',
      });
    });

    const toggle = rendered.querySelector('[aria-label="Show grid lines"]') as HTMLButtonElement;
    expect(toggle.hasAttribute('disabled')).toBe(false);

    const previewBefore = rendered.querySelector('.export-modal__preview img')?.getAttribute('src');
    await act(async () => {
      toggle.click();
    });
    // The preview is the contract: it has to change before the export can claim to.
    expect(rendered.querySelector('.export-modal__preview img')?.getAttribute('src')).not.toBe(
      previewBefore
    );

    await act(async () => {
      findButton('Export SVG').click();
      await result;
    });

    await expect(result).resolves.toMatchObject({
      options: { showGrid: true },
      content: { grid },
    });
  });

  it('disables the grid without a crease pattern to take one from', () => {
    const rendered = renderModalHost();
    const fold = exportFold();

    act(() => {
      void requestCreasePatternExportOptions({
        title: 'Export SVG',
        format: 'svg',
        fold,
        segments: segmentFoldDocument(fold),
        initialOptions: { ...DEFAULT_CREASE_EXPORT_OPTIONS },
        grid: null,
        foldSegment: null,
        confirmLabel: 'Export SVG',
      });
    });

    expect(rendered.querySelector('[aria-label="Show grid lines"]')?.hasAttribute('disabled')).toBe(
      true
    );
    expect(rendered.textContent).toContain('Open an editable crease pattern to draw its grid');
  });

  it('offers the fold-angle style only when there is an angle to encode', () => {
    const rendered = renderModalHost();
    const classic = exportFold();

    act(() => {
      void requestCreasePatternExportOptions({
        title: 'Export SVG',
        format: 'svg',
        fold: classic,
        segments: segmentFoldDocument(classic),
        initialOptions: { ...DEFAULT_CREASE_EXPORT_OPTIONS },
        grid: null,
        foldSegment: null,
        confirmLabel: 'Export SVG',
      });
    });
    // A pattern of full folds should not have to read past a control that would
    // change nothing — the View panel's permanent row is a different situation.
    expect(rendered.querySelector('[aria-label="Fold angle style"]')).toBeNull();

    act(() => {
      useCommandDialogStore.setState(useCommandDialogStore.getInitialState(), true);
    });
    const partial = partialFoldExportFold();
    act(() => {
      void requestCreasePatternExportOptions({
        title: 'Export SVG',
        format: 'svg',
        fold: partial,
        segments: segmentFoldDocument(partial),
        initialOptions: { ...DEFAULT_CREASE_EXPORT_OPTIONS },
        grid: null,
        foldSegment: null,
        confirmLabel: 'Export SVG',
      });
    });
    expect(rendered.querySelector('[aria-label="Fold angle style"]')).not.toBeNull();
  });

  it('draws the chosen fold-angle style into the preview and carries it into the export', async () => {
    const rendered = renderModalHost();
    const fold = partialFoldExportFold();
    let result = Promise.resolve<CreaseExportDialogResult | null>(null);

    act(() => {
      result = requestCreasePatternExportOptions({
        title: 'Export SVG',
        format: 'svg',
        fold,
        segments: segmentFoldDocument(fold),
        // Seeded from the editor's own View panel setting, the way line style is.
        initialOptions: { ...DEFAULT_CREASE_EXPORT_OPTIONS, foldAngleDisplay: 'opacity' },
        grid: null,
        foldSegment: null,
        confirmLabel: 'Export SVG',
      });
    });

    const preview = () =>
      decodeURIComponent(
        rendered.querySelector('.export-modal__preview img')?.getAttribute('src') ?? ''
      );
    // The preview is the contract: the mode has to reach the drawn artwork, not just
    // sit in the options the dialog is holding.
    expect(preview()).toContain('stroke-opacity');
    expect(preview()).toContain(`stroke="${CREASE_EXPORT_PALETTES.light.mountain}"`);

    await act(async () => {
      findButton('Export SVG').click();
      await result;
    });

    await expect(result).resolves.toMatchObject({
      options: { foldAngleDisplay: 'opacity' },
    });
  });

  it('spends hue rather than alpha in the color fold-angle style', async () => {
    const rendered = renderModalHost();
    const fold = partialFoldExportFold();

    act(() => {
      void requestCreasePatternExportOptions({
        title: 'Export SVG',
        format: 'svg',
        fold,
        segments: segmentFoldDocument(fold),
        initialOptions: { ...DEFAULT_CREASE_EXPORT_OPTIONS, foldAngleDisplay: 'color' },
        grid: null,
        foldSegment: null,
        confirmLabel: 'Export SVG',
      });
    });

    const preview = decodeURIComponent(
      rendered.querySelector('.export-modal__preview img')?.getAttribute('src') ?? ''
    );
    expect(preview).not.toContain('stroke-opacity');
    expect(preview).not.toContain(`stroke="${CREASE_EXPORT_PALETTES.light.mountain}"`);
  });

  it('disables the folded figure without an editable crease pattern', () => {
    const rendered = renderModalHost();
    const fold = exportFold();
    const segments = segmentFoldDocument(fold);

    act(() => {
      void requestCreasePatternExportOptions({
        title: 'Export SVG',
        format: 'svg',
        fold,
        segments,
        initialOptions: { ...DEFAULT_CREASE_EXPORT_OPTIONS },
        grid: null,
        foldSegment: null,
        confirmLabel: 'Export SVG',
      });
    });

    const toggle = rendered.querySelector('[aria-label="Include folded figure"]');
    expect(toggle?.hasAttribute('disabled')).toBe(true);
    expect(rendered.textContent).toContain('Open an editable crease pattern to fold it');
  });

  it('drops the folded figure when the fold fails, so preview and export agree', async () => {
    const rendered = renderModalHost();
    const fold = exportFold();
    const segments = segmentFoldDocument(fold);
    const foldSegment = vi.fn(async () => {
      throw new Error('This crease pattern has no foldable creases');
    });
    let result = Promise.resolve<CreaseExportDialogResult | null>(null);

    act(() => {
      result = requestCreasePatternExportOptions({
        title: 'Export SVG',
        format: 'svg',
        fold,
        segments,
        initialOptions: { ...DEFAULT_CREASE_EXPORT_OPTIONS },
        grid: null,
        foldSegment,
        confirmLabel: 'Export SVG',
      });
    });

    await act(async () => {
      (rendered.querySelector('[aria-label="Include folded figure"]') as HTMLButtonElement).click();
    });

    // Said as an alert, under the switch that asked for the figure.
    expect(rendered.querySelector('[role="alert"]')?.textContent).toContain('no foldable creases');
    await act(async () => {
      findButton('Export SVG').click();
      await result;
    });

    await expect(result).resolves.toMatchObject({
      options: { includeFoldedFigure: false },
      content: { foldedFigure: null },
    });
  });

  it('cancels requests on Escape', async () => {
    renderModalHost();
    let result = Promise.resolve(true);

    act(() => {
      result = requestConfirmation({
        title: 'Discard unsaved changes?',
        message: 'Continue and discard them?',
      });
    });
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await result;
    });

    await expect(result).resolves.toBe(false);
  });

  describe('folded figure style', () => {
    const diagram = builtInPaperPreset('diagram').style;

    const styleTrigger = () =>
      container?.querySelector<HTMLButtonElement>('button[aria-label="Style"]') ?? null;
    const colourField = (label: 'Front' | 'Back') =>
      container?.querySelector<HTMLInputElement>(
        `input[type="color"][aria-label="${label} color"]`
      ) ?? null;
    const preview = () =>
      decodeURIComponent(
        container?.querySelector('.export-modal__preview img')?.getAttribute('src') ?? ''
      );

    afterEach(() => {
      useSettingsStore.setState(useSettingsStore.getInitialState(), true);
    });

    /** Opens the dialog on a foldable pattern with the figure included and its section open. */
    async function openWithFigure(): Promise<{
      result: Promise<CreaseExportDialogResult | null>;
    }> {
      const rendered = renderModalHost();
      const fold = exportFold();
      let result = Promise.resolve<CreaseExportDialogResult | null>(null);
      act(() => {
        result = requestCreasePatternExportOptions({
          title: 'Export SVG',
          format: 'svg',
          fold,
          segments: segmentFoldDocument(fold),
          initialOptions: { ...DEFAULT_CREASE_EXPORT_OPTIONS },
          grid: null,
          foldSegment: vi.fn(async () => ({
            snapshot: foldedSnapshot(),
            scene: foldedScene(),
            discoveredCases: 1,
            transform: IDENTITY_CP_MODEL_TO_FOLD,
          })),
          confirmLabel: 'Export SVG',
        });
      });
      await act(async () => {
        (
          rendered.querySelector('[aria-label="Include folded figure"]') as HTMLButtonElement
        ).click();
      });
      return { result };
    }

    async function pickStyle(name: string) {
      // Enter opens the Select without a pointer, which jsdom cannot aim.
      await act(async () => {
        styleTrigger()?.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
        );
      });
      const option = Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find(
        (element) => element.textContent?.trim() === name
      );
      expect(option).toBeDefined();
      await act(async () => {
        option?.click();
      });
    }

    async function submit(result: Promise<CreaseExportDialogResult | null>) {
      await act(async () => {
        findButton('Export SVG').click();
        await result;
      });
      return result;
    }

    it('leaves Escape to the open style picker, and keys aimed inside it to the dialog', async () => {
      const { result } = await openWithFigure();
      const dialogRoot = styleTrigger()!.closest('[role="dialog"]');
      expect(dialogRoot?.hasAttribute('data-shortcut-barrier')).toBe(true);

      await act(async () => {
        styleTrigger()?.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
        );
      });
      const option = document.querySelector<HTMLElement>('[role="option"]')!;
      await act(async () => {
        option.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
        );
      });
      expect(document.querySelector('[role="option"]')).toBeNull();
      expect(styleTrigger()).not.toBeNull();

      await act(async () => {
        window.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
        );
        await result;
      });
      await expect(result).resolves.toBeNull();
    });

    it('opens on the export slot with default settings, and resolves as before', async () => {
      const { result } = await openWithFigure();

      expect(styleTrigger()?.textContent).toBe('Export style · Default, from display');
      expect(colourField('Front')?.value).toBe(DEFAULT_CREASE_EXPORT_FOLDED_FIGURE.frontColor);
      expect(colourField('Back')?.value).toBe(DEFAULT_CREASE_EXPORT_FOLDED_FIGURE.backColor);

      const resolved = await submit(result);
      expect(resolved?.options).toEqual({
        ...DEFAULT_CREASE_EXPORT_OPTIONS,
        includeFoldedFigure: true,
        foldedFigureStyle: 'export-style',
      });
      expect(resolved?.content.paper).toEqual({ style: DEFAULT_PAPER_STYLE });
    });

    it('opens on the remembered style, heading the Folded figure section, its colours from that paper', async () => {
      useSettingsStore.setState({ creasePatternFoldedFigureStyle: 'builtin:diagram' });
      const { result } = await openWithFigure();

      const section = styleTrigger()?.closest('[role="group"][aria-label="Folded figure"]');
      expect(section).not.toBeNull();
      expect(section?.querySelector('[data-field-label]')?.textContent).toBe('Style');
      expect(styleTrigger()?.textContent).toBe('Diagram');
      expect(colourField('Front')?.value).toBe(diagram.paper.front);
      expect(colourField('Back')?.value).toBe(diagram.paper.back);

      const resolved = await submit(result);
      expect(resolved?.options).toMatchObject({
        foldedFigureStyle: 'builtin:diagram',
        foldedFigure: { frontColor: diagram.paper.front, backColor: diagram.paper.back },
      });
      expect(resolved?.content.paper).toEqual({ style: diagram });
    });

    it('opens on the export slot when the remembered style names no preset', async () => {
      useSettingsStore.setState({ creasePatternFoldedFigureStyle: 'user:Deleted since' });
      const { result } = await openWithFigure();

      expect(styleTrigger()?.textContent).toBe('Export style · Default, from display');
      expect(colourField('Front')?.value).toBe(DEFAULT_CREASE_EXPORT_FOLDED_FIGURE.frontColor);

      const resolved = await submit(result);
      expect(resolved?.options.foldedFigureStyle).toBe('export-style');
      expect(resolved?.content.paper).toEqual({ style: DEFAULT_PAPER_STYLE });
    });

    it('re-seeds Front and Back from a picked style, and keeps an edit made after it', async () => {
      const { result } = await openWithFigure();
      expect(preview()).toContain(`fill="${DEFAULT_PAPER_STYLE.paper.front}"`);

      await pickStyle('Diagram');
      expect(styleTrigger()?.textContent).toBe('Diagram');
      expect(colourField('Front')?.value).toBe(diagram.paper.front);
      expect(colourField('Back')?.value).toBe(diagram.paper.back);
      expect(preview()).not.toContain(`fill="${DEFAULT_PAPER_STYLE.paper.front}"`);

      await act(async () => {
        setFieldValue(colourField('Front')!, '#123456');
      });
      expect(colourField('Front')?.value).toBe('#123456');
      expect(colourField('Back')?.value).toBe(diagram.paper.back);
      expect(styleTrigger()?.textContent).toBe('Diagram');
      expect(preview()).toContain('fill="#123456"');

      const resolved = await submit(result);
      expect(resolved?.options).toMatchObject({
        foldedFigureStyle: 'builtin:diagram',
        foldedFigure: { frontColor: '#123456', backColor: diagram.paper.back },
      });
      expect(resolved?.content.paper).toEqual({ style: diagram });
    });
  });

  describe('folded figure layer spread', () => {
    const DEPTH = { kind: 'depth', amount: 0.05, toward: 'down' } as const;
    const spreadSwitch = () =>
      container?.querySelector<HTMLButtonElement>('[aria-label="Spread layers"]') ?? null;
    const preview = () =>
      decodeURIComponent(
        container?.querySelector('.export-modal__preview img')?.getAttribute('src') ?? ''
      );
    const rowLabels = () =>
      Array.from(
        spreadSwitch()
          ?.closest('[role="group"][aria-label="Folded figure"]')
          ?.querySelectorAll('[data-field-label]') ?? []
      ).map((label) => label.textContent);

    afterEach(() => {
      useSettingsStore.setState(useSettingsStore.getInitialState(), true);
    });

    async function openWithFigure(scene: ReturnType<typeof foldedScene> | null = foldedScene()) {
      const rendered = renderModalHost();
      const fold = exportFold();
      let result = Promise.resolve<CreaseExportDialogResult | null>(null);
      act(() => {
        result = requestCreasePatternExportOptions({
          title: 'Export SVG',
          format: 'svg',
          fold,
          segments: segmentFoldDocument(fold),
          initialOptions: { ...DEFAULT_CREASE_EXPORT_OPTIONS },
          grid: null,
          foldSegment: vi.fn(async () => ({
            snapshot: foldedSnapshot(),
            scene,
            discoveredCases: 1,
            transform: IDENTITY_CP_MODEL_TO_FOLD,
          })),
          confirmLabel: 'Export SVG',
        });
      });
      await act(async () => {
        (
          rendered.querySelector('[aria-label="Include folded figure"]') as HTMLButtonElement
        ).click();
      });
      return { result };
    }

    async function submit(result: Promise<CreaseExportDialogResult | null>) {
      await act(async () => {
        findButton('Export SVG').click();
        await result;
      });
      return result;
    }

    it('puts Spread layers after Layer order, off the first time, and exports as before', async () => {
      const { result } = await openWithFigure();
      expect(rowLabels()).toEqual([
        'Style',
        'Side',
        'Front color',
        'Back color',
        'Layer order',
        'Spread layers',
      ]);
      expect(spreadSwitch()?.getAttribute('aria-checked')).toBe('false');
      // No Presentation row: the figure is head-on.
      expect(container?.textContent).not.toContain('Presentation');
      const resolved = await submit(result);
      expect(resolved?.content.foldedFigureSpread).toBeUndefined();
      expect(resolved?.options.foldedFigure.spread).toBeUndefined();
    });

    it('opens on the spread last saved, paints it, and exports the picture it shows', async () => {
      useSettingsStore.setState({ creasePatternFoldedFigureSpread: DEPTH });
      const { result } = await openWithFigure();
      expect(spreadSwitch()?.getAttribute('aria-checked')).toBe('true');
      expect(rowLabels()).toEqual([
        'Style',
        'Side',
        'Front color',
        'Back color',
        'Layer order',
        'Spread layers',
        'Spread by',
        'Amount',
        'Direction',
      ]);
      const shown = preview();
      const resolved = await submit(result);
      expect(resolved?.options.foldedFigure.spread).toEqual(DEPTH);
      expect(resolved?.content.foldedFigureSpread).toMatchObject({
        kind: 'scene',
        spread: 'depth',
      });
      // The file is the preview: the content painted is the content resolved.
      expect(shown).toContain('<path');
    });

    it('turns the spread off from its switch, and the figure is drawn as before', async () => {
      useSettingsStore.setState({ creasePatternFoldedFigureSpread: DEPTH });
      const { result } = await openWithFigure();
      await act(async () => spreadSwitch()!.click());
      expect(spreadSwitch()?.getAttribute('aria-checked')).toBe('false');
      const resolved = await submit(result);
      expect(resolved?.options.foldedFigure.spread).toBeNull();
      expect(resolved?.content.foldedFigureSpread).toBeUndefined();
    });

    it('holds Spread layers off, saying why, for a fold with no layer order', async () => {
      useSettingsStore.setState({ creasePatternFoldedFigureSpread: DEPTH });
      await openWithFigure(null);
      expect(spreadSwitch()?.getAttribute('aria-checked')).toBe('false');
      expect(spreadSwitch()?.hasAttribute('disabled')).toBe(true);
      expect(spreadSwitch()?.closest('[data-field-row]')?.textContent).toContain(
        'This fold has no layer order, so it has no layers to spread'
      );
    });
  });

  describe('choice dialog', () => {
    const dropChoice = {
      title: 'Open or import design.cp?',
      message: 'design.cp is a crease pattern.',
      options: [
        {
          id: 'import',
          label: 'Import beside the current pattern',
          description: 'Merged as one undoable edit.',
        },
        {
          id: 'open',
          label: 'Open as a new file',
          description: 'Discards unsaved changes.',
          tone: 'danger' as const,
        },
      ],
    };

    it('resolves the id of the option that was picked', async () => {
      const rendered = renderModalHost();
      let result = Promise.resolve<string | null>(null);

      act(() => {
        result = requestChoice(dropChoice);
      });

      expect(rendered.textContent).toContain('design.cp is a crease pattern.');
      expect(rendered.textContent).toContain('Merged as one undoable edit.');

      await act(async () => {
        findOption('Import beside the current pattern').click();
        await result;
      });

      await expect(result).resolves.toBe('import');
    });

    it('marks a destructive option so it reads as the risky one', () => {
      renderModalHost();
      act(() => {
        void requestChoice(dropChoice);
      });

      expect(findOption('Open as a new file').dataset.tone).toBe('danger');
      expect(findOption('Import beside the current pattern').dataset.tone).toBeUndefined();
    });

    it('resolves null when dismissed', async () => {
      renderModalHost();
      let result = Promise.resolve<string | null>('import');

      act(() => {
        result = requestChoice(dropChoice);
      });
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await result;
      });

      await expect(result).resolves.toBeNull();
    });

    it('resolves null with no modal host mounted', async () => {
      await expect(requestChoice(dropChoice)).resolves.toBeNull();
    });
  });
});
