import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createDiagram,
  insertSteps,
  type DiagramStep,
  type KnownDiagramAnnotation,
} from '../../diagram/document/diagramDocument';
import { craneStep } from '../../diagram/zoom/zoom.fixtures';
import { xrayStepsIn } from '../../diagram/xray/xrayLayers';
import { cpDocument } from '../../diagram/capture/capture.fixtures';
import { requestFieldFocus } from '../../diagram/annotate/fieldFocus';
import type { OristudioCpDocumentState } from '../../engine/oristudioCpTypes';
import { cpStep, referencesStep, stepsIn } from '../../diagram/document/diagramSteps.fixtures';
import { ANNOTATE_TOOL_GROUPS, annotateToolHelp } from '../../diagram/annotate/annotateTools';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { SHORT_DIVIDERS_FROM_MM, angleMarkAt } from '../../diagram/annotate/annotationModel';
import i18n from '../../i18n';
import { PHONE_MEDIA_QUERY } from '../../platform/phoneLayout';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { TooltipProvider } from '../ui/Tooltip';
import { DiagramLayersPanel } from './DiagramLayersPanel';

const tracked = vi.hoisted(() => ({
  trackDiagramAnnotationBehind: vi.fn(),
  trackDiagramAnnotationRecolored: vi.fn(),
  trackDiagramTextStyled: vi.fn(),
  trackDiagramMarkStyled: vi.fn(),
  trackDiagramReferencesMarksLifted: vi.fn(),
}));
vi.mock('../../analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../analytics')>()),
  trackDiagramAnnotationBehind: tracked.trackDiagramAnnotationBehind,
  trackDiagramAnnotationRecolored: tracked.trackDiagramAnnotationRecolored,
  trackDiagramTextStyled: tracked.trackDiagramTextStyled,
  trackDiagramMarkStyled: tracked.trackDiagramMarkStyled,
  trackDiagramReferencesMarksLifted: tracked.trackDiagramReferencesMarksLifted,
}));

/**
 * The Layers pane through the store (Zach, 2026-10-05): what is drawn on the
 * step open in Annotate — a press on a row selects it — and the selected
 * one's controls, each one undo step; out of Annotate, one line.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const initialState = useWorkspaceStore.getInitialState();
let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeEach(() => {
  vi.useFakeTimers();
  useWorkspaceStore.setState(initialState, true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root?.render(
      <TooltipProvider>
        <DiagramLayersPanel />
      </TooltipProvider>
    )
  );
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  host = null;
  vi.useRealTimers();
});

const state = () => useWorkspaceStore.getState();
const button = (label: string) =>
  host?.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement | null;

function setField(field: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const prototype = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
  act(() => {
    Object.getOwnPropertyDescriptor(prototype.prototype, 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('DiagramLayersPanel', () => {
  /** A step with a picture, open in Annotate, carrying a label and an arrow. */
  function annotatedStep() {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30" viewBox="0 0 40 30"/>';
    act(() => {
      state().addDiagramPictures([
        { id: 'asset-1', kind: 'svg', svg, widthPx: 40, heightPx: 30, bytes: svg.length },
      ]);
    });
    const stepId = state().diagramSelectedStepId!;
    act(() => {
      state().editDiagramAnnotations(stepId, 'Add annotation', () => [
        { id: 'a-1', kind: 'valley-arrow', from: [0.1, 0.2], to: [0.5, 0.2], bend: 0.1 },
        { id: 'a-2', kind: 'label', from: [0.5, 0.5], to: [0.5, 0.5], text: 'B' },
        {
          id: 'a-3',
          kind: 'rotate',
          from: [0.8, 0.8],
          to: [0.8, 0.8],
          rotate: { amount: 'quarter', direction: 'cw' },
        },
      ]);
    });
    return stepId;
  }
  const annotations = () =>
    stepsIn(state().diagram!)[0]!.annotations as {
      id: string;
      bend?: number;
      text?: string;
      rotate?: unknown;
    }[];
  const row = (name: string) =>
    [...(host?.querySelectorAll<HTMLButtonElement>('ul button') ?? [])].find(
      (candidate) => candidate.textContent === name
    )!;
  const buttonNamed = (name: string) =>
    [...(host?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find(
      (candidate) => candidate.textContent?.trim() === name
    )!;

  it('says, out of Annotate, where its layers are; in Annotate with nothing drawn, so', () => {
    const stepId = annotatedStep();
    expect(host?.textContent).toBe('Open a step in Annotate to see its layers.');
    act(() => {
      state().editDiagramAnnotations(stepId, 'Delete annotations', () => []);
      state().openDiagramStep(stepId, 'annotate');
    });
    // Over the list, the step and how many marks it holds.
    expect(host?.textContent).toBe('Step 10 marksNothing drawn yet.');
    act(() => state().closeDiagramStep());
    expect(host?.textContent).toBe('Open a step in Annotate to see its layers.');
  });

  it('says over the list when a References step’s marks are part of its picture, and makes them editable on a press (17e)', () => {
    act(() => {
      useWorkspaceStore.setState({
        diagram: {
          ...createDiagram({ newId: () => 'diagram-1' }),
          steps: [referencesStep('step-r')],
        },
      });
      state().openDiagramStep('step-r', 'annotate');
    });
    // The list cannot show what the picture holds: the notice says it is there.
    expect(host?.textContent).toContain('This step’s marks are part of its picture.');
    expect(host?.textContent).toContain('Nothing drawn yet.');
    const past = state().diagramHistory.past.length;
    act(() => buttonNamed('Make Editable').click());
    expect(state().diagramHistory.past).toHaveLength(past + 1);
    expect(tracked.trackDiagramReferencesMarksLifted).toHaveBeenCalledExactlyOnceWith(
      'layers_notice',
      3
    );
    expect(host?.textContent).not.toContain('part of its picture');
    expect(host?.querySelectorAll('ul[aria-label="Layers"] li')).toHaveLength(3);
  });

  it('lists them, selects one with a press, and offers its own controls', () => {
    const stepId = annotatedStep();
    act(() => state().openDiagramStep(stepId, 'annotate'));
    // A row pressed with a drawing tool in hand puts Select back, to move what it selected.
    act(() => state().setDiagramAnnotateTool('line'));
    act(() => row('Valley Fold Arrow').click());
    expect(state().diagramSelectedAnnotationId).toBe('a-1');
    expect(state().diagramAnnotateTool).toBeNull();
    expect(row('Valley Fold Arrow').getAttribute('aria-pressed')).toBe('true');
    act(() => buttonNamed('Flip Arc').click());
    expect(annotations()[0]!.bend).toBe(-0.1);
    act(() => row('Rotate').click());
    act(() => buttonNamed('1/2').click());
    expect(annotations()[2]!.rotate).toEqual({ amount: 'half', direction: 'cw' });
    act(() => button('Delete')!.click());
    expect(annotations().map((annotation) => annotation.id)).toEqual(['a-1', 'a-2']);
    expect(state().diagramSelectedAnnotationId).toBeNull();
  });

  it('puts Delete beside a mark’s name, with no toolbar for a mark that has no other verb', () => {
    const stepId = annotatedStep();
    act(() => state().openDiagramStep(stepId, 'annotate'));
    act(() => row('B').click());
    const header = host!.querySelector('[data-inspector-header]')!;
    expect(header.textContent).toContain('B');
    expect(header.querySelector('button[aria-label="Delete"]')).not.toBeNull();
    expect(host!.querySelector('[data-annotation-toolbar]')).toBeNull();
    // An arrow's other verbs take a toolbar of their own; its Delete stays in the header.
    act(() => row('Valley Fold Arrow').click());
    const toolbar = host!.querySelector('[data-annotation-toolbar]')!;
    expect(toolbar.querySelector('button[aria-label="Delete"]')).toBeNull();
    expect(
      host!.querySelector('[data-inspector-header] button[aria-label="Delete"]')
    ).not.toBeNull();
  });

  it('deletes a mark from its row’s own Delete as one undo step, leaving another mark selected', () => {
    const stepId = annotatedStep();
    act(() => state().openDiagramStep(stepId, 'annotate'));
    act(() => row('B').click());
    const past = state().diagramHistory.past.length;
    const remove = button('Delete Valley Fold Arrow')!;
    // Beside its row, never inside it.
    expect(remove.closest('button[aria-pressed]')).toBeNull();
    act(() => remove.click());
    expect(annotations().map((annotation) => annotation.id)).toEqual(['a-2', 'a-3']);
    expect(state().diagramSelectedAnnotationId).toBe('a-2');
    expect(state().diagramHistory.past).toHaveLength(past + 1);
    // The selected mark's own: the selection goes with it.
    act(() => button('Delete B')!.click());
    expect(annotations().map((annotation) => annotation.id)).toEqual(['a-3']);
    expect(state().diagramSelectedAnnotationId).toBeNull();
  });

  it('makes a selected line another type with Type, the same line, as one undo step (15a)', () => {
    const stepId = annotatedStep();
    act(() => {
      state().editDiagramAnnotations(stepId, 'Add annotation', (list) => [
        ...list,
        { id: 'l-1', kind: 'valley-line', from: [0.1, 0.6], to: [0.7, 0.6] },
      ]);
      state().openDiagramStep(stepId, 'annotate');
    });
    act(() => row('Valley Line').click());
    const type = () => host!.querySelector('[role="group"][aria-label="Type"]')!;
    const option = (name: string) =>
      [...type().querySelectorAll<HTMLButtonElement>('button')].find(
        (button) => button.getAttribute('aria-label') === name
      )!;
    expect(option('Valley').getAttribute('aria-pressed')).toBe('true');
    const past = state().diagramHistory.past.length;
    act(() => option('Mountain').click());
    expect(annotations().find((annotation) => annotation.id === 'l-1')).toEqual({
      id: 'l-1',
      kind: 'mountain-line',
      from: [0.1, 0.6],
      to: [0.7, 0.6],
    });
    expect(state().diagramHistory.past).toHaveLength(past + 1);
    expect(state().diagramHistory.past.at(-1)?.label).toBe('Change line type');
    // Not a line: no Type.
    act(() => row('Valley Fold Arrow').click());
    expect(host!.querySelector('[role="group"][aria-label="Type"]')).toBeNull();
  });

  it('recolours a selected solid line with Color, one undo step and one count a pick, and a type change drops it (17a)', () => {
    // What Radix's select asks of the DOM, which jsdom does not have.
    Element.prototype.hasPointerCapture ??= () => false;
    Element.prototype.releasePointerCapture ??= () => undefined;
    Element.prototype.scrollIntoView ??= () => undefined;
    tracked.trackDiagramAnnotationRecolored.mockClear();
    const stepId = annotatedStep();
    act(() => {
      state().editDiagramAnnotations(stepId, 'Add annotation', (list) => [
        ...list,
        { id: 's-1', kind: 'solid-line', from: [0.1, 0.6], to: [0.7, 0.6], color: '#1971c2' },
      ]);
      state().openDiagramStep(stepId, 'annotate');
    });
    act(() => row('Solid Line').click());
    const color = () => host!.querySelector<HTMLButtonElement>('button[aria-label="Color"]')!;
    const solid = () =>
      stepsIn(state().diagram!)[0]!.annotations.find(
        (annotation) => annotation.id === 's-1'
      ) as KnownDiagramAnnotation;
    expect(color().textContent).toBe('Blue');
    const choose = (name: string) => {
      act(() =>
        color().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      );
      const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
        (each) => each.textContent === name
      )!;
      act(() =>
        option.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      );
    };
    const past = state().diagramHistory.past.length;
    choose('Red');
    expect(solid().color).toBe('#e03131');
    expect(state().diagramHistory.past).toHaveLength(past + 1);
    expect(state().diagramHistory.past.at(-1)?.label).toBe('Change color');
    expect(tracked.trackDiagramAnnotationRecolored.mock.calls).toEqual([['solid_line', 'red']]);
    // Custom…: the engine's picker, every colour it moves through one step and one count.
    const picker = host!.querySelector<HTMLInputElement>('input[type="color"]')!;
    picker.showPicker = () => undefined;
    choose('Custom…');
    act(() => vi.advanceTimersByTime(50));
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    for (const value of ['#102030', '#405060']) {
      act(() => {
        setter.call(picker, value);
        picker.dispatchEvent(new Event('input', { bubbles: true }));
      });
    }
    expect(solid().color).toBe('#405060');
    expect(state().diagramHistory.past).toHaveLength(past + 2);
    expect(tracked.trackDiagramAnnotationRecolored.mock.calls).toEqual([
      ['solid_line', 'red'],
      ['solid_line', 'custom'],
    ]);
    expect(color().textContent).toBe('#405060');
    choose('Ink');
    expect(solid()).not.toHaveProperty('color');
    choose('Purple');
    // Made a valley line, it loses its colour; and a valley line has no Color.
    const type = host!.querySelector('[role="group"][aria-label="Type"]')!;
    act(() =>
      [...type.querySelectorAll<HTMLButtonElement>('button')]
        .find((button) => button.getAttribute('aria-label') === 'Valley')!
        .click()
    );
    expect(solid()).toEqual({ id: 's-1', kind: 'valley-line', from: [0.1, 0.6], to: [0.7, 0.6] });
    expect(host!.querySelector('button[aria-label="Color"]')).toBeNull();
  });

  it('recolours a selected shade in its Color well: a colour picked by hand, changed where it is, or Auto from the reset, each pick one undo step and counted', () => {
    tracked.trackDiagramAnnotationRecolored.mockClear();
    const stepId = annotatedStep();
    act(() => {
      state().editDiagramAnnotations(stepId, 'Add annotation', (list) => [
        ...list,
        {
          id: 'sh-1',
          kind: 'shade',
          from: [0.1, 0.1],
          to: [0.1, 0.1],
          points: [
            [0.1, 0.1],
            [0.5, 0.15],
            [0.3, 0.5],
          ],
        },
      ]);
      state().openDiagramStep(stepId, 'annotate');
    });
    act(() => row('Shade').click());
    const well = () => host!.querySelector<HTMLButtonElement>('button[aria-label^="Color:"]')!;
    const reset = () =>
      host!.querySelector<HTMLButtonElement>('button[aria-label="Reset Color to default"]');
    const shade = () =>
      stepsIn(state().diagram!)[0]!.annotations.find(
        (annotation) => annotation.id === 'sh-1'
      ) as KnownDiagramAnnotation;
    expect(well().getAttribute('aria-label')).toBe('Color: Auto');
    expect(reset()).toBeNull();
    const picker = host!.querySelector<HTMLInputElement>('input[type="color"]')!;
    picker.showPicker = () => undefined;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    const move = (value: string) =>
      act(() => {
        setter.call(picker, value);
        picker.dispatchEvent(new Event('input', { bubbles: true }));
      });
    const past = state().diagramHistory.past.length;
    act(() => well().click());
    move('#c0d8ff');
    move('#a0b8ef');
    expect(shade().color).toBe('#a0b8ef');
    expect(state().diagramHistory.past).toHaveLength(past + 1);
    expect(state().diagramHistory.past.at(-1)?.label).toBe('Change color');
    expect(well().textContent).toBe('#a0b8ef');
    // Picked again: the picker opens on the colour it has, and changes it where it is.
    act(() => well().click());
    expect(picker.value).toBe('#a0b8ef');
    move('#405060');
    expect(shade().color).toBe('#405060');
    expect(state().diagramHistory.past).toHaveLength(past + 2);
    // The reset before the well: Auto again.
    act(() => reset()!.click());
    expect(shade()).not.toHaveProperty('color');
    expect(state().diagramHistory.past).toHaveLength(past + 3);
    expect(tracked.trackDiagramAnnotationRecolored.mock.calls).toEqual([
      ['shade', 'custom'],
      ['shade', 'custom'],
      ['shade', 'auto'],
    ]);
  });

  it('styles a selected label with Color, Bold, Halo and Size, each one undo step and counted; a callout has none of them (17b)', () => {
    Element.prototype.hasPointerCapture ??= () => false;
    Element.prototype.releasePointerCapture ??= () => undefined;
    Element.prototype.scrollIntoView ??= () => undefined;
    tracked.trackDiagramAnnotationRecolored.mockClear();
    tracked.trackDiagramTextStyled.mockClear();
    const stepId = annotatedStep();
    act(() => {
      state().editDiagramAnnotations(stepId, 'Add annotation', (list) => [
        ...list,
        { id: 'c-1', kind: 'callout', from: [0.1, 0.1], to: [0.3, 0.3], text: 'Repeat' },
      ]);
      state().openDiagramStep(stepId, 'annotate');
    });
    const label = () =>
      stepsIn(state().diagram!)[0]!.annotations.find(
        (annotation) => annotation.id === 'a-2'
      ) as KnownDiagramAnnotation;
    const field = (name: string) =>
      host!.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);
    // A callout keeps its look: Text, but no colour, weight, halo or size.
    act(() => row('Repeat').click());
    expect(host!.querySelector('textarea')).not.toBeNull();
    for (const name of ['Color', 'Bold', 'Halo', 'Size']) expect(field(name), name).toBeNull();
    act(() => row('B').click());
    // Under its Text row: Color, Bold, Halo and Size, in that order.
    const labels = [...host!.querySelectorAll('[aria-label]')].map((each) =>
      each.getAttribute('aria-label')
    );
    const order = ['Color', 'Bold', 'Halo', 'Size'].map((name) => labels.indexOf(name));
    expect(order.every((at, index) => at >= 0 && (index === 0 || at > order[index - 1]!))).toBe(
      true
    );
    expect(field('Color')!.textContent).toBe('Ink');
    expect(field('Size')!.textContent).toBe('With the picture');
    const choose = (select: string, name: string) => {
      act(() =>
        field(select)!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      );
      const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
        (each) => each.textContent === name
      )!;
      act(() =>
        option.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      );
    };
    const past = state().diagramHistory.past.length;
    choose('Color', 'Reference');
    act(() => field('Bold')!.click());
    act(() => field('Halo')!.click());
    choose('Size', '9 pt');
    expect(label()).toMatchObject({ color: '#c91d87', bold: true, halo: true, sizePt: 9 });
    expect(
      state()
        .diagramHistory.past.slice(past)
        .map((entry) => entry.label)
    ).toEqual(['Change color', 'Change bold', 'Change halo', 'Change text size']);
    expect(tracked.trackDiagramAnnotationRecolored.mock.calls).toEqual([['label', 'reference']]);
    expect(tracked.trackDiagramTextStyled.mock.calls).toEqual([
      ['bold', 'on'],
      ['halo', 'on'],
      ['size', '9'],
    ]);
    // With the picture again, and Bold off: written as today's label is.
    choose('Size', 'With the picture');
    act(() => field('Bold')!.click());
    expect(label()).not.toHaveProperty('sizePt');
    expect(label()).not.toHaveProperty('bold');
    expect(tracked.trackDiagramTextStyled.mock.calls.slice(3)).toEqual([
      ['size', 'picture'],
      ['bold', 'off'],
    ]);
    // A size a file brought that Size does not offer shows as its own.
    act(() => {
      state().editDiagramAnnotations(stepId, 'Edit', (list) =>
        list.map((annotation) =>
          annotation.id === 'a-2' ? { ...annotation, sizePt: 10.5 } : annotation
        )
      );
    });
    expect(field('Size')!.textContent).toBe('10.5 pt');
  });

  it('draws each solid line’s row in its colour, one with none in the icon’s ink (17a)', () => {
    const stepId = annotatedStep();
    act(() => {
      state().editDiagramAnnotations(stepId, 'Add annotation', (list) => [
        ...list,
        { id: 's-a', kind: 'solid-line', from: [0.1, 0.6], to: [0.7, 0.6], color: '#e8590c' },
        { id: 's-b', kind: 'solid-line', from: [0.1, 0.8], to: [0.7, 0.8] },
      ]);
      state().openDiagramStep(stepId, 'annotate');
    });
    // Two of a kind: numbered.
    const strokes = [...host!.querySelectorAll<HTMLButtonElement>('ul button')]
      .filter((each) => each.textContent?.startsWith('Solid Line '))
      .map((each) => each.querySelector('svg')!.getAttribute('stroke'));
    expect(strokes).toEqual(['#e8590c', 'currentColor']);
  });

  it('ends a pick with its line: a picker still up when another line is selected recolours neither it nor the undo step (17a)', () => {
    Element.prototype.hasPointerCapture ??= () => false;
    Element.prototype.releasePointerCapture ??= () => undefined;
    Element.prototype.scrollIntoView ??= () => undefined;
    const stepId = annotatedStep();
    act(() => {
      state().editDiagramAnnotations(stepId, 'Add annotation', (list) => [
        ...list,
        { id: 's-a', kind: 'solid-line', from: [0.1, 0.6], to: [0.7, 0.6], color: '#1971c2' },
        { id: 's-b', kind: 'solid-line', from: [0.1, 0.8], to: [0.7, 0.8], color: '#e03131' },
      ]);
      state().openDiagramStep(stepId, 'annotate');
      state().selectDiagramAnnotation('s-a');
    });
    const colorOf = (id: string) =>
      (
        stepsIn(state().diagram!)[0]!.annotations.find(
          (annotation) => annotation.id === id
        ) as KnownDiagramAnnotation
      ).color;
    const color = () => host!.querySelector<HTMLButtonElement>('button[aria-label="Color"]')!;
    act(() => color().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    const custom = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (each) => each.textContent === 'Custom…'
    )!;
    const picker = host!.querySelector<HTMLInputElement>('input[type="color"]')!;
    picker.showPicker = () => undefined;
    act(() => custom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    act(() => vi.advanceTimersByTime(50));
    const move = (value: string) =>
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
          picker,
          value
        );
        picker.dispatchEvent(new Event('input', { bubbles: true }));
      });
    const past = state().diagramHistory.past.length;
    move('#102030');
    expect(colorOf('s-a')).toBe('#102030');
    // Another line selected while the picker is up: the old select goes, and its picker with its input.
    act(() => state().selectDiagramAnnotation('s-b'));
    expect(picker.isConnected).toBe(false);
    move('#405060');
    expect(colorOf('s-b')).toBe('#e03131');
    expect(state().diagramHistory.past).toHaveLength(past + 1);
    act(() => state().undoDiagram());
    expect([colorOf('s-a'), colorOf('s-b')]).toEqual(['#1971c2', '#e03131']);
  });

  it('resizes and hides a manually selected equal-angle indicator, with undo and its line untouched', () => {
    const stepId = annotatedStep();
    const mark = angleMarkAt([0.5, 0.7], [0.4, 0.6], [0.5, 0.6])!;
    const line: KnownDiagramAnnotation = {
      id: 'bisector',
      kind: 'valley-line',
      from: [0.5, 0.7],
      to: [0.4, 0.4],
    };
    act(() => {
      state().editDiagramAnnotations(stepId, 'Bisect angle', () => [
        line,
        { id: 'indicator', kind: 'angle-mark', ...mark },
      ]);
      state().openDiagramStep(stepId, 'annotate');
      state().selectDiagramAnnotation('bisector');
    });
    expect(host!.querySelector('input[aria-label="Indicator radius"]')).toBeNull();
    act(() => row('Equal Angles').click());
    const radius = host!.querySelector<HTMLInputElement>('input[aria-label="Indicator radius"]')!;
    act(() => radius.focus());
    setField(radius, '2');
    act(() => radius.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    const markNow = () =>
      stepsIn(state().diagram!)[0]!.annotations.find(
        (each) => each.id === 'indicator'
      ) as KnownDiagramAnnotation;
    expect(markNow().radiusMm).toBe(2);
    const toggle = host!.querySelector<HTMLButtonElement>(
      '[role="switch"][aria-label="Show equal angles"]'
    )!;
    act(() => toggle.click());
    expect(markNow()).toMatchObject({ hidden: true, radiusMm: 2 });
    expect(row('Equal Angles')).toBeDefined();
    expect(radius.disabled).toBe(true);
    expect(stepsIn(state().diagram!)[0]!.annotations[0]).toEqual(line);
    expect(tracked.trackDiagramMarkStyled).toHaveBeenCalledWith('angle_mark', 'radius', 'field');
    expect(tracked.trackDiagramMarkStyled).toHaveBeenCalledWith('angle_mark', 'visibility', 'off');
    act(() => state().undoDiagram());
    expect(markNow().hidden).toBeUndefined();
    expect(markNow().radiusMm).toBe(2);
  });

  it('keeps text selected after drawing and returns to Select when Escape leaves its editor', () => {
    const stepId = annotatedStep();
    act(() => {
      state().openDiagramStep(stepId, 'annotate');
      state().setDiagramAnnotateTool('label');
      state().selectDiagramAnnotation('a-2');
    });
    const field = host!.querySelector<HTMLTextAreaElement>('textarea')!;
    act(() => field.focus());
    act(() => field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(state().diagramAnnotateTool).toBeNull();
    expect(state().diagramSelectedAnnotationId).toBe('a-2');
  });

  it('gives an equal-angle mark more ticks with Ticks, one when it says none, as one undo step (15b)', () => {
    const stepId = annotatedStep();
    const mark = angleMarkAt([0.5, 0.7], [0.4, 0.6], [0.5, 0.6])!;
    act(() => {
      state().editDiagramAnnotations(stepId, 'Add annotation', (list) => [
        ...list,
        { id: 'm-1', kind: 'angle-mark', ...mark },
      ]);
      state().openDiagramStep(stepId, 'annotate');
    });
    act(() => row('Equal Angles').click());
    const ticks = () => [
      ...host!.querySelectorAll<HTMLButtonElement>('[role="group"][aria-label="Ticks"] button'),
    ];
    const tick = (count: string) => ticks().find((option) => option.textContent?.trim() === count)!;
    expect(ticks().map((option) => option.textContent?.trim())).toEqual(['1', '2', '3']);
    expect(tick('1').getAttribute('aria-pressed')).toBe('true');
    const past = state().diagramHistory.past.length;
    act(() => tick('2').click());
    expect(annotations().find((annotation) => annotation.id === 'm-1')).toEqual({
      id: 'm-1',
      kind: 'angle-mark',
      ...mark,
      ticks: 2,
    });
    expect(state().diagramHistory.past).toHaveLength(past + 1);
    expect(state().diagramHistory.past.at(-1)?.label).toBe('Change angle mark');
    // Not an angle mark: no Ticks.
    act(() => row('Valley Fold Arrow').click());
    expect(ticks()).toEqual([]);
  });

  it('gives a pleat arrow more Zs with Kinks, one to five, and steps them to the other side with Flip, each one undo step (15c)', () => {
    const stepId = annotatedStep();
    act(() => {
      state().editDiagramAnnotations(stepId, 'Add annotation', (list) => [
        ...list,
        { id: 'p-1', kind: 'pleat-arrow', from: [0.6, 0.4], to: [0.2, 0.5] },
      ]);
      state().openDiagramStep(stepId, 'annotate');
    });
    act(() => row('Pleat Arrow').click());
    const pleat = () =>
      annotations().find((annotation) => annotation.id === 'p-1') as Record<string, unknown>;
    const kinks = host!.querySelector<HTMLInputElement>('input[aria-label="Kinks"]')!;
    // One when it says none.
    expect(kinks.value).toBe('1');
    const past = state().diagramHistory.past.length;
    act(() => button('Increase Kinks')!.click());
    expect(pleat().kinks).toBe(2);
    expect(state().diagramHistory.past).toHaveLength(past + 1);
    expect(state().diagramHistory.past.at(-1)?.label).toBe('Change pleat arrow');
    // No fewer than one, no more than five.
    act(() => kinks.focus());
    setField(kinks, '9');
    act(() => kinks.blur());
    expect(pleat().kinks).toBe(5);
    // Flip, as it is named on a pleat arrow: its Zs to the other side, and back.
    expect(buttonNamed('Flip Arc')).toBeUndefined();
    act(() => buttonNamed('Flip').click());
    expect(pleat().mirrored).toBe(true);
    act(() => buttonNamed('Flip').click());
    expect('mirrored' in pleat()).toBe(false);
  });

  it('says how many times a repeat arrow repeats with Repeats, one to ten, each change one undo step, counted by how many', () => {
    const stepId = annotatedStep();
    act(() => {
      state().editDiagramAnnotations(stepId, 'Add annotation', (list) => [
        ...list,
        { id: 'r-1', kind: 'repeat-arrow', from: [0.3, 0.6], to: [0.45, 0.52] },
      ]);
      state().openDiagramStep(stepId, 'annotate');
    });
    act(() => row('Repeat Arrow').click());
    const repeat = () =>
      annotations().find((annotation) => annotation.id === 'r-1') as Record<string, unknown>;
    const repeats = host!.querySelector<HTMLInputElement>('input[aria-label="Repeats"]')!;
    // Once when it says none.
    expect(repeats.value).toBe('1');
    tracked.trackDiagramMarkStyled.mockClear();
    const past = state().diagramHistory.past.length;
    act(() => button('Increase Repeats')!.click());
    expect(repeat().repeats).toBe(2);
    expect(state().diagramHistory.past).toHaveLength(past + 1);
    expect(state().diagramHistory.past.at(-1)?.label).toBe('Change repeat arrow');
    expect(tracked.trackDiagramMarkStyled).toHaveBeenLastCalledWith('repeat_arrow', 'repeats', '2');
    // No more than ten; the count past two bucketed.
    act(() => repeats.focus());
    setField(repeats, '12');
    act(() => repeats.blur());
    expect(repeat().repeats).toBe(10);
    expect(tracked.trackDiagramMarkStyled).toHaveBeenLastCalledWith(
      'repeat_arrow',
      'repeats',
      '3+'
    );
    // Back to once: written as none, as one a file leaves unsaid.
    act(() => repeats.focus());
    setField(repeats, '1');
    act(() => repeats.blur());
    expect('repeats' in repeat()).toBe(false);
    expect(tracked.trackDiagramMarkStyled).toHaveBeenCalledTimes(3);
    // Not a repeat arrow: no Repeats.
    act(() => row('Valley Fold Arrow').click());
    expect(host!.querySelector('input[aria-label="Repeats"]')).toBeNull();
  });

  it('keeps an arrow’s head full size however short it is with Constant Arrowhead Size — off on one saved before, on on one drawn now — each switch one undo step', () => {
    const stepId = annotatedStep();
    act(() => {
      state().editDiagramAnnotations(stepId, 'Add annotation', (list) => [
        ...list,
        { id: 'p-1', kind: 'pleat-arrow', from: [0.6, 0.4], to: [0.66, 0.42], constantHead: true },
        { id: 'w-1', kind: 'push-arrow', from: [0.1, 0.8], to: [0.4, 0.8] },
      ]);
      state().openDiagramStep(stepId, 'annotate');
    });
    const toggle = () =>
      host!.querySelector<HTMLButtonElement>(
        '[role="switch"][aria-label="Constant Arrowhead Size"]'
      );
    const arrow = (id: string) =>
      annotations().find((annotation) => annotation.id === id) as Record<string, unknown>;
    // Saved before the choice, with none: off, drawn as it always was.
    act(() => row('Valley Fold Arrow').click());
    expect(toggle()!.getAttribute('aria-checked')).toBe('false');
    tracked.trackDiagramMarkStyled.mockClear();
    const past = state().diagramHistory.past.length;
    act(() => toggle()!.click());
    expect(arrow('a-1').constantHead).toBe(true);
    expect(state().diagramHistory.past).toHaveLength(past + 1);
    expect(state().diagramHistory.past.at(-1)?.label).toBe('Change arrowhead');
    expect(tracked.trackDiagramMarkStyled).toHaveBeenLastCalledWith(
      'valley_arrow',
      'constant_head',
      'on'
    );
    // Switched off, it is unsaid again.
    act(() => row('Pleat Arrow').click());
    expect(toggle()!.getAttribute('aria-checked')).toBe('true');
    act(() => toggle()!.click());
    expect('constantHead' in arrow('p-1')).toBe(false);
    expect(tracked.trackDiagramMarkStyled).toHaveBeenLastCalledWith(
      'pleat_arrow',
      'constant_head',
      'off'
    );
    // A push arrow's head is its outline, sized with it: no such switch.
    act(() => row('Push Arrow').click());
    expect(toggle()).toBeNull();
  });

  it('draws a push arrow as Lang’s fishtail or the straight arrow with Shape — straight on one saved before, which draws as it did — each choice one undo step', () => {
    const stepId = annotatedStep();
    act(() => {
      state().editDiagramAnnotations(stepId, 'Add annotation', (list) => [
        ...list,
        { id: 'w-1', kind: 'push-arrow', from: [0.1, 0.8], to: [0.4, 0.8] },
      ]);
      state().openDiagramStep(stepId, 'annotate');
    });
    const shape = (name: string) =>
      [
        ...host!.querySelectorAll<HTMLButtonElement>('[role="group"][aria-label="Shape"] button'),
      ].find((option) => option.textContent?.trim() === name);
    const push = () =>
      annotations().find((annotation) => annotation.id === 'w-1') as Record<string, unknown>;
    act(() => row('Push Arrow').click());
    expect(shape('Straight')!.getAttribute('aria-pressed')).toBe('true');
    // No Solid: a sink is pushed with a Solid Arrow, which is no push arrow.
    expect(shape('Solid')).toBeUndefined();
    // Each option drawn as the push it lays, and the list's glyph the push's own shape.
    const glyphShape = (element: Element) =>
      element.querySelector('[data-glyph-shape]')!.getAttribute('data-glyph-shape');
    expect(glyphShape(shape('Straight')!)).toBe('straight');
    expect(glyphShape(shape('Fishtail')!)).toBe('fishtail');
    expect(glyphShape(row('Push Arrow'))).toBe('straight');
    tracked.trackDiagramMarkStyled.mockClear();
    const past = state().diagramHistory.past.length;
    act(() => shape('Fishtail')!.click());
    expect(push().look).toBe('fishtail');
    expect(glyphShape(row('Push Arrow'))).toBe('fishtail');
    // Its tip kept, its tail laid its own length behind it, the way it pointed.
    expect(push().to).toEqual([0.4, 0.8]);
    expect((push().from as number[])[1]).toBeCloseTo(0.8, 12);
    expect(state().diagramHistory.past).toHaveLength(past + 1);
    expect(state().diagramHistory.past.at(-1)?.label).toBe('Change push arrow');
    expect(tracked.trackDiagramMarkStyled).toHaveBeenLastCalledWith(
      'push_arrow',
      'shape',
      'fishtail'
    );
    act(() => shape('Straight')!.click());
    expect('look' in push()).toBe(false);
    expect(tracked.trackDiagramMarkStyled).toHaveBeenLastCalledWith(
      'push_arrow',
      'shape',
      'straight'
    );
    expect(state().diagramHistory.past).toHaveLength(past + 2);
    // Every other mark has no such choice.
    act(() => row('Valley Fold Arrow').click());
    expect(shape('Fishtail')).toBeUndefined();
  });

  it('hooks a valley, mountain or fold-and-unfold arrow with Shape, to the side it bulged, and makes it an arc again — each choice one undo step', () => {
    const stepId = annotatedStep();
    act(() => {
      state().editDiagramAnnotations(stepId, 'Add annotation', (list) => [
        ...list,
        { id: 'm-1', kind: 'mountain-arrow', from: [0.2, 0.6], to: [0.6, 0.6], bend: -0.2 },
        {
          id: 'u-1',
          kind: 'fold-unfold-arrow',
          from: [0.1, 0.9],
          to: [0.5, 0.9],
          bend: -0.15,
          fromTail: true,
        },
      ]);
      state().openDiagramStep(stepId, 'annotate');
    });
    const shapes = () => host!.querySelector<HTMLElement>('[role="group"][aria-label="Shape"]');
    const shape = (name: string) =>
      [...(shapes()?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find(
        (option) => option.textContent?.trim() === name
      );
    const arrow = (id: string) =>
      annotations().find((annotation) => annotation.id === id) as Record<string, unknown>;
    // Saved before the choice, with none: an arc, drawn as it always was.
    act(() => row('Valley Fold Arrow').click());
    expect(shape('Arc')!.getAttribute('aria-pressed')).toBe('true');
    expect(shape('Hook')!.getAttribute('aria-pressed')).toBe('false');
    tracked.trackDiagramMarkStyled.mockClear();
    const past = state().diagramHistory.past.length;
    act(() => shape('Hook')!.click());
    expect(arrow('a-1')).toMatchObject({ hook: true, bend: 0.1 });
    expect(shape('Hook')!.getAttribute('aria-pressed')).toBe('true');
    expect(state().diagramHistory.past).toHaveLength(past + 1);
    expect(state().diagramHistory.past.at(-1)?.label).toBe('Change fold arrow');
    expect(tracked.trackDiagramMarkStyled).toHaveBeenLastCalledWith(
      'valley_arrow',
      'shape',
      'hook'
    );
    // Pressed to what it already is, it changes nothing and counts nothing.
    act(() => shape('Hook')!.click());
    expect(state().diagramHistory.past).toHaveLength(past + 1);
    expect(tracked.trackDiagramMarkStyled).toHaveBeenCalledTimes(1);
    // An arc again, bulging the side it did.
    act(() => shape('Arc')!.click());
    expect('hook' in arrow('a-1')).toBe(false);
    expect(arrow('a-1').bend).toBe(0.1);
    expect(state().diagramHistory.past).toHaveLength(past + 2);
    expect(tracked.trackDiagramMarkStyled).toHaveBeenLastCalledWith('valley_arrow', 'shape', 'arc');
    // A mountain arrow's, hooked to the right of its travel, where it bulged: its ends 20 mm apart, farther than a U
    // is tall, a tip loop.
    act(() => row('Mountain Fold Arrow').click());
    act(() => shape('Hook')!.click());
    expect(arrow('m-1')).toMatchObject({ hook: 'tip', bend: -0.2 });
    expect(shape('Hook')!.getAttribute('aria-pressed')).toBe('true');
    expect(tracked.trackDiagramMarkStyled).toHaveBeenLastCalledWith(
      'mountain_arrow',
      'shape',
      'hook'
    );
    // Ends too close together have no hook between them: Hook says so, and does nothing.
    act(() => {
      state().editDiagramAnnotations(stepId, 'Move annotation', (list) =>
        list.map((each) => (each.id === 'a-1' ? { ...each, to: [0.105, 0.2] } : each))
      );
    });
    act(() => row('Valley Fold Arrow').click());
    expect(shape('Hook')!.getAttribute('aria-disabled')).toBe('true');
    const before = state().diagramHistory.past.length;
    act(() => shape('Hook')!.click());
    expect('hook' in arrow('a-1')).toBe(false);
    expect(state().diagramHistory.past).toHaveLength(before);
    // A fold-and-unfold arrow's, which the row's help names: hooked to the right of its travel, where it bulged, its
    // stroke still starting at its tail.
    act(() => row('Fold and Unfold Arrow').click());
    expect(shape('Arc')!.getAttribute('aria-pressed')).toBe('true');
    const help = shapes()!
      .closest('[data-field-value]')!
      .parentElement!.querySelector('[data-field-help]');
    expect(help!.getAttribute('aria-label')).toContain('fold-and-unfold arrow');
    tracked.trackDiagramMarkStyled.mockClear();
    const unfoldPast = state().diagramHistory.past.length;
    act(() => shape('Hook')!.click());
    expect(arrow('u-1')).toMatchObject({ hook: true, bend: -0.15, fromTail: true });
    expect(shape('Hook')!.getAttribute('aria-pressed')).toBe('true');
    expect(state().diagramHistory.past).toHaveLength(unfoldPast + 1);
    expect(state().diagramHistory.past.at(-1)?.label).toBe('Change fold arrow');
    expect(tracked.trackDiagramMarkStyled).toHaveBeenLastCalledWith(
      'fold_unfold_arrow',
      'shape',
      'hook'
    );
    // Pressed to what it already is, Hook changes nothing and counts nothing.
    act(() => shape('Hook')!.click());
    expect(state().diagramHistory.past).toHaveLength(unfoldPast + 1);
    expect(tracked.trackDiagramMarkStyled).toHaveBeenCalledTimes(1);
    // An arc again, bulging the side it did.
    act(() => shape('Arc')!.click());
    expect('hook' in arrow('u-1')).toBe(false);
    expect(arrow('u-1')).toMatchObject({ bend: -0.15, fromTail: true });
    expect(shape('Arc')!.getAttribute('aria-pressed')).toBe('true');
    expect(state().diagramHistory.past).toHaveLength(unfoldPast + 2);
    expect(state().diagramHistory.past.at(-1)?.label).toBe('Change fold arrow');
    expect(tracked.trackDiagramMarkStyled).toHaveBeenLastCalledWith(
      'fold_unfold_arrow',
      'shape',
      'arc'
    );
    // Pressed to what it already is, Arc changes nothing and counts nothing.
    act(() => shape('Arc')!.click());
    expect(state().diagramHistory.past).toHaveLength(unfoldPast + 2);
    expect(tracked.trackDiagramMarkStyled).toHaveBeenCalledTimes(2);
  });

  describe('equal divisions (Revision 2)', () => {
    function divided(more: Record<string, unknown> = {}) {
      const stepId = annotatedStep();
      act(() => {
        state().editDiagramAnnotations(stepId, 'Add annotation', (list) => [
          ...list,
          {
            id: 'd-1',
            kind: 'divisions',
            from: [0, 0],
            to: [1, 0],
            parts: 4,
            offset: 2.5,
            mirrored: true,
            ...more,
          },
        ]);
        state().openDiagramStep(stepId, 'annotate');
      });
      return stepId;
    }
    const divisions = () =>
      annotations().find((annotation) => annotation.id === 'd-1') as Record<string, unknown>;
    const input = (name: string) =>
      host!.querySelector<HTMLInputElement>(`input[aria-label="${name}"]`)!;
    const number = () =>
      host!.querySelector<HTMLButtonElement>('[role="switch"][aria-label="Number"]')!;
    const shortDividers = () =>
      host!.querySelector<HTMLButtonElement>('[role="switch"][aria-label="Short Dividers"]');
    const ticks = () => [
      ...host!.querySelectorAll<HTMLButtonElement>('[role="group"][aria-label="Ticks"] button'),
    ];
    const last = () => state().diagramHistory.past.at(-1)?.label;

    it('sets their Parts, Offset, Ticks and Number in that order, and puts their line over with Flip, each one undo step', () => {
      divided();
      act(() => row('Equal Divisions').click());
      const parts = input('Parts');
      const offset = input('Offset');
      // Parts, Offset, Ticks, Number.
      const order = [parts, offset, ticks()[0]!, number()];
      for (let i = 1; i < order.length; i += 1) {
        expect(
          order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING
        ).toBeTruthy();
      }
      expect([parts.value, offset.value]).toEqual(['4', '2.5']);
      const past = state().diagramHistory.past.length;
      act(() => button('Increase Parts')!.click());
      expect(divisions().parts).toBe(5);
      expect(last()).toBe('Change equal divisions');
      // Two to thirty-two.
      act(() => parts.focus());
      setField(parts, '40');
      act(() => parts.blur());
      expect(divisions().parts).toBe(32);
      act(() => button('Increase Offset')!.click());
      expect(divisions().offset).toBe(3);
      // Any tenth typed; no further than 15 mm.
      act(() => offset.focus());
      setField(offset, '2.34');
      act(() => offset.blur());
      expect(divisions().offset).toBe(2.3);
      act(() => offset.focus());
      setField(offset, '20');
      act(() => offset.blur());
      expect(divisions().offset).toBe(15);
      act(() =>
        ticks()
          .find((option) => option.textContent?.trim() === '2')!
          .click()
      );
      expect(divisions().ticks).toBe(2);
      expect(last()).toBe('Change equal divisions');
      expect(number().getAttribute('aria-checked')).toBe('false');
      act(() => number().click());
      expect(divisions().numbered).toBe(true);
      act(() => number().click());
      expect('numbered' in divisions()).toBe(false);
      expect(state().diagramHistory.past).toHaveLength(past + 8);
      // Flip, as on a pleat arrow: its line to the other side of the edge, and back.
      expect(buttonNamed('Flip Arc')).toBeUndefined();
      act(() => buttonNamed('Flip').click());
      expect('mirrored' in divisions()).toBe(false);
      act(() => buttonNamed('Flip').click());
      expect(divisions().mirrored).toBe(true);
    });

    it('sets Short Dividers under Number, one undo step each, counted when it changes them (Revision 3, R3-1 A)', () => {
      divided();
      act(() => row('Equal Divisions').click());
      tracked.trackDiagramMarkStyled.mockClear();
      const toggle = shortDividers()!;
      expect(toggle).not.toBeNull();
      expect(
        number().compareDocumentPosition(toggle) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
      expect(toggle.getAttribute('aria-checked')).toBe('false');
      expect(
        host!.querySelector(
          'button[data-field-help][aria-label="Draw the dividers between the ends as short strokes across the line."]'
        )
      ).not.toBeNull();
      const past = state().diagramHistory.past.length;
      act(() => toggle.click());
      expect(divisions().shortDividers).toBe(true);
      expect(last()).toBe('Change equal divisions');
      expect(shortDividers()!.getAttribute('aria-checked')).toBe('true');
      expect(tracked.trackDiagramMarkStyled).toHaveBeenLastCalledWith(
        'divisions',
        'short_dividers',
        'on'
      );
      act(() => shortDividers()!.click());
      expect('shortDividers' in divisions()).toBe(false);
      expect(tracked.trackDiagramMarkStyled).toHaveBeenLastCalledWith(
        'divisions',
        'short_dividers',
        'off'
      );
      expect(tracked.trackDiagramMarkStyled).toHaveBeenCalledTimes(2);
      expect(state().diagramHistory.past).toHaveLength(past + 2);
    });

    it('says, while Short Dividers is on and the line within 1.65 mm, that they show only further out (the 18a follow-up)', () => {
      divided({ offset: 1 });
      act(() => row('Equal Divisions').click());
      // The rule's own number, not one written into the words (18b review).
      expect(SHORT_DIVIDERS_FROM_MM).toBeCloseTo(1.654, 3);
      const inert = () =>
        [...host!.querySelectorAll('[role="status"]')].find((notice) =>
          notice.textContent?.includes(
            'Short dividers show once the line is more than 1.65 mm out. Closer than that, every divider already reaches across the line.'
          )
        ) ?? null;
      // Off: nothing to say.
      expect(inert()).toBeNull();
      act(() => shortDividers()!.click());
      expect(divisions().shortDividers).toBe(true);
      expect(inert()).not.toBeNull();
      // Under the switch.
      expect(
        shortDividers()!.compareDocumentPosition(inert()!) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
      // Out past 1.65 mm they show, and the note goes.
      const offset = input('Offset');
      act(() => offset.focus());
      setField(offset, '1.7');
      act(() => offset.blur());
      expect(divisions().offset).toBe(1.7);
      expect(inert()).toBeNull();
      act(() => offset.focus());
      setField(offset, '1.6');
      act(() => offset.blur());
      expect(inert()).not.toBeNull();
      // Every language has the number put in, as its own numbers are written, never a number of its own.
      const locales = resolve(__dirname, '../../../public/locales');
      for (const locale of readdirSync(locales).filter((name) => !name.startsWith('.'))) {
        const panels = JSON.parse(readFileSync(resolve(locales, locale, 'panels.json'), 'utf8'));
        const note: string = panels.diagram.annotations.shortDividersInert;
        expect(note, locale).toContain('{{mm}}');
        expect(note, locale).not.toMatch(/\d/);
      }
      act(() => shortDividers()!.click());
      expect(inert()).toBeNull();
    });

    it('gives new divisions’ Parts the focus, its count selected to be typed over, and Enter gives the canvas its keys back (ED5)', async () => {
      divided();
      const select = vi.spyOn(HTMLInputElement.prototype, 'select');
      const { requestFieldFocus, pendingFieldFocus } =
        await import('../../diagram/annotate/fieldFocus');
      act(() => {
        requestFieldFocus('d-1', 'parts');
        state().selectDiagramAnnotation('d-1');
      });
      const parts = input('Parts');
      expect(document.activeElement).toBe(parts);
      expect(select.mock.contexts).toContain(parts);
      expect(pendingFieldFocus()).toBeNull();
      // 5 typed over the 4, then Enter.
      setField(parts, '5');
      act(() => {
        parts.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
      expect(document.activeElement).not.toBe(parts);
      expect(divisions().parts).toBe(5);
      select.mockRestore();
    });

    it('gives a second mark laid in a row its own count to type over, not the one selected before it (ED5)', async () => {
      const stepId = divided({ parts: 5 });
      act(() => state().selectDiagramAnnotation('d-1'));
      expect(input('Parts').value).toBe('5');
      // The browser drops a field's selection when its value is written: no write may land after the select.
      const selected: { field: HTMLInputElement; value: string }[] = [];
      const writes: HTMLInputElement[] = [];
      const select = vi.spyOn(HTMLInputElement.prototype, 'select').mockImplementation(function (
        this: HTMLInputElement
      ) {
        selected.push({ field: this, value: this.value });
      });
      const valueSetter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value'
      )!.set!;
      const write = vi
        .spyOn(HTMLInputElement.prototype, 'value', 'set')
        .mockImplementation(function (this: HTMLInputElement, value: string) {
          if (selected.some(({ field }) => field === this)) writes.push(this);
          valueSetter.call(this, value);
        });
      const { requestFieldFocus } = await import('../../diagram/annotate/fieldFocus');
      // The next mark, along another edge, laid at four parts: the canvas asks for its count.
      act(() => {
        state().editDiagramAnnotations(stepId, 'Add annotation', (list) => [
          ...list,
          { id: 'd-2', kind: 'divisions', from: [0, 0], to: [0, 0.75], parts: 4, offset: 2.5 },
        ]);
        requestFieldFocus('d-2', 'parts');
        state().selectDiagramAnnotation('d-2');
      });
      const parts = input('Parts');
      expect(document.activeElement).toBe(parts);
      expect(parts.value).toBe('4');
      // What was selected is the 4 it shows, and stays selected: a 3 typed is 3, not 43.
      expect(selected.at(-1)).toEqual({ field: parts, value: '4' });
      expect(writes).toEqual([]);
      select.mockRestore();
      write.mockRestore();
    });

    it('warns when their parts are too short for their ticks to print clearly at the size the step prints (ED10)', () => {
      divided({ from: [0.4, 0.2], to: [0.6, 0.2], parts: 32, ticks: 3 });
      act(() => row('Equal Divisions').click());
      const warning = () => host!.querySelector('[role="status"]')?.textContent ?? null;
      // A fifth of a 50 mm picture (10 mm) in 32 parts, three ticks each: crowded.
      expect(warning()).toBe('Too many parts to print clearly at this size.');
      // In four parts there is room for them.
      const parts = input('Parts');
      act(() => parts.focus());
      setField(parts, '4');
      act(() => parts.blur());
      expect(warning()).toBeNull();
    });
  });

  it('flips the selected mark horizontally or vertically from its Flip row, each one undo step, and offers none on a label', () => {
    const stepId = annotatedStep();
    act(() => state().openDiagramStep(stepId, 'annotate'));
    act(() => row('Valley Fold Arrow').click());
    const arrow = () =>
      annotations().find((annotation) => annotation.id === 'a-1') as unknown as {
        from: number[];
        to: number[];
        bend?: number;
      };
    // Two mirrors in the Flip row, each named in full.
    const horizontal = button('Flip Horizontal')!;
    const vertical = button('Flip Vertical')!;
    expect(horizontal.querySelector('svg')).not.toBeNull();
    expect(vertical.textContent).toBe('');
    const past = state().diagramHistory.past.length;
    act(() => vertical.click());
    // About its middle: the same ends, bulging the other way.
    expect(arrow()).toMatchObject({ from: [0.1, 0.2], to: [0.5, 0.2], bend: -0.1 });
    expect(state().diagramHistory.past).toHaveLength(past + 1);
    expect(state().diagramHistory.past.at(-1)?.label).toBe('Flip vertical');
    act(() => horizontal.click());
    expect(arrow().from[0]).toBeCloseTo(0.5, 12);
    expect(arrow().to[0]).toBeCloseTo(0.1, 12);
    expect(arrow().bend).toBe(0.1);
    expect(state().diagramHistory.past).toHaveLength(past + 2);
    // A label is its point, the same either way over.
    act(() => row('B').click());
    expect(button('Flip Horizontal')).toBeNull();
  });

  it('scales a close-up with Scale, by halves or to a hundredth, within its range, each one undo step (15f)', () => {
    const stepId = annotatedStep();
    act(() => {
      state().editDiagramAnnotations(stepId, 'Add annotation', (list) => [
        ...list,
        { id: 'z-1', kind: 'close-up', from: [0.5, 0.4], to: [1.2, 0.4], radius: 0.1, scale: 2 },
      ]);
      state().openDiagramStep(stepId, 'annotate');
    });
    act(() => row('Close-Up').click());
    const closeUp = () =>
      annotations().find((annotation) => annotation.id === 'z-1') as Record<string, unknown>;
    const scale = host!.querySelector<HTMLInputElement>('input[aria-label="Scale"]')!;
    expect(scale.value).toBe('2');
    const past = state().diagramHistory.past.length;
    act(() => button('Increase Scale')!.click());
    expect(closeUp().scale).toBe(2.5);
    expect(state().diagramHistory.past).toHaveLength(past + 1);
    expect(state().diagramHistory.past.at(-1)?.label).toBe('Change close-up');
    act(() => scale.focus());
    setField(scale, '3.333');
    act(() => scale.blur());
    expect(closeUp().scale).toBe(3.33);
    act(() => scale.focus());
    setField(scale, '40');
    act(() => scale.blur());
    expect(closeUp().scale).toBe(6);
    // Nothing to flip, shape or put behind: its own controls are its scale and Delete.
    expect(buttonNamed('Flip')).toBeUndefined();
    expect(host!.querySelector('[role="group"][aria-label="Tail"]')).toBeNull();
  });

  it('puts an arrow’s tail and tip behind a flap and how deep, each one undo step, counted the first time (15e)', () => {
    tracked.trackDiagramAnnotationBehind.mockClear();
    const flat = {
      mode: 'folded-flat' as const,
      side: 'front' as const,
      rotationDeg: 0,
      foldCase: 1,
    };
    act(() => {
      useWorkspaceStore.setState({
        diagram: {
          ...createDiagram({ newId: () => 'diagram-1' }),
          steps: [cpStep('step-f', flat)],
        },
      });
      state().editDiagramAnnotations('step-f', 'Add annotation', () => [
        { id: 'a-1', kind: 'valley-arrow', from: [0.1, 0.2], to: [0.5, 0.2], bend: 0.1 },
      ]);
      state().openDiagramStep('step-f', 'annotate');
    });
    act(() => row('Valley Fold Arrow').click());
    const side = (end: string, name: string) =>
      [
        ...host!.querySelectorAll<HTMLButtonElement>(`[role="group"][aria-label="${end}"] button`),
      ].find((option) => option.textContent?.trim() === name)!;
    const arrow = () => stepsIn(state().diagram!)[0]!.annotations[0] as { behind?: unknown };
    expect(side('Tail', 'In Front').getAttribute('aria-pressed')).toBe('true');
    expect(host!.querySelector('input[aria-label="Under"]')).toBeNull();
    const past = state().diagramHistory.past.length;
    act(() => side('Tail', 'Behind').click());
    expect(arrow().behind).toEqual({ from: 1 });
    expect(state().diagramHistory.past).toHaveLength(past + 1);
    expect(state().diagramHistory.past.at(-1)?.label).toBe('Change behind');
    expect(tracked.trackDiagramAnnotationBehind.mock.calls).toEqual([
      ['valley_arrow', 'tail', '1'],
    ]);
    // How deep, for every end behind; the other end goes behind as deep.
    act(() => button('Increase Under')!.click());
    expect(arrow().behind).toEqual({ from: 2 });
    act(() => side('Tip', 'Behind').click());
    expect(arrow().behind).toEqual({ from: 2, to: 2 });
    act(() => side('Tail', 'In Front').click());
    expect(arrow().behind).toEqual({ to: 2 });
    // Counted once: when it first went behind.
    expect(tracked.trackDiagramAnnotationBehind).toHaveBeenCalledTimes(1);
    expect(host!.textContent).not.toContain('Only a folded picture knows its flaps.');
  });

  it('leaves a fold arrow’s stretches behind out with Behind: Hidden, one undo step, counted, gone with its last end behind', () => {
    tracked.trackDiagramMarkStyled.mockClear();
    const flat = {
      mode: 'folded-flat' as const,
      side: 'front' as const,
      rotationDeg: 0,
      foldCase: 1,
    };
    act(() => {
      useWorkspaceStore.setState({
        diagram: {
          ...createDiagram({ newId: () => 'diagram-1' }),
          steps: [cpStep('step-f', flat)],
        },
      });
      state().editDiagramAnnotations('step-f', 'Add annotation', () => [
        { id: 'a-1', kind: 'fold-unfold-arrow', from: [0.1, 0.2], to: [0.5, 0.2], bend: 0.1 },
      ]);
      state().openDiagramStep('step-f', 'annotate');
    });
    act(() => row('Fold and Unfold Arrow').click());
    const option = (group: string, name: string) =>
      [
        ...host!.querySelectorAll<HTMLButtonElement>(
          `[role="group"][aria-label="${group}"] button`
        ),
      ].find((button) => button.textContent?.trim() === name);
    const arrow = () =>
      stepsIn(state().diagram!)[0]!.annotations[0] as { behind?: unknown; behindLook?: unknown };
    // None until an end is behind.
    expect(option('Behind', 'Hidden')).toBeUndefined();
    act(() => option('Tail', 'Behind')!.click());
    expect(option('Behind', 'Dotted')!.getAttribute('aria-pressed')).toBe('true');
    const past = state().diagramHistory.past.length;
    act(() => option('Behind', 'Hidden')!.click());
    expect(arrow().behindLook).toBe('hidden');
    expect(state().diagramHistory.past).toHaveLength(past + 1);
    expect(state().diagramHistory.past.at(-1)?.label).toBe('Change behind');
    expect(tracked.trackDiagramMarkStyled).toHaveBeenLastCalledWith(
      'fold_unfold_arrow',
      'behind_look',
      'hidden'
    );
    // Pressed again, nothing changes and nothing is counted.
    act(() => option('Behind', 'Hidden')!.click());
    expect(state().diagramHistory.past).toHaveLength(past + 1);
    expect(tracked.trackDiagramMarkStyled).toHaveBeenCalledTimes(1);
    act(() => option('Behind', 'Dotted')!.click());
    expect(Object.hasOwn(arrow(), 'behindLook')).toBe(false);
    expect(tracked.trackDiagramMarkStyled).toHaveBeenLastCalledWith(
      'fold_unfold_arrow',
      'behind_look',
      'dotted'
    );
    // Hidden again, then its tail back in front: the look goes with it, uncounted.
    act(() => option('Behind', 'Hidden')!.click());
    act(() => option('Tail', 'In Front')!.click());
    expect(arrow()).not.toHaveProperty('behind');
    expect(arrow()).not.toHaveProperty('behindLook');
    expect(option('Behind', 'Hidden')).toBeUndefined();
    expect(tracked.trackDiagramMarkStyled).toHaveBeenCalledTimes(3);
  });

  it('says, in place of a mark’s place in the folds, why a picture that knows no flaps has none (15e)', () => {
    const stepId = annotatedStep();
    act(() => state().openDiagramStep(stepId, 'annotate'));
    act(() => row('Valley Fold Arrow').click());
    // No rows that would refuse: the section is the one line that says why (redesign, 2026-10-18).
    expect(host!.querySelector('[role="group"][aria-label="Tail"]')).toBeNull();
    const section = host!.querySelector<HTMLElement>('[role="group"][aria-label="In the folds"]')!;
    expect(section.textContent).toBe('Only a folded picture knows its flaps.');
  });

  it('turns a right angle a quarter clockwise with Turn 90°, as one undo step', () => {
    const stepId = annotatedStep();
    act(() => {
      state().editDiagramAnnotations(stepId, 'Add annotation', (list) => [
        ...list,
        { id: 'a-4', kind: 'right-angle', from: [0.3, 0.3], to: [0.32, 0.3] },
      ]);
      state().openDiagramStep(stepId, 'annotate');
    });
    act(() => row('Right Angle').click());
    expect(buttonNamed('Flip Arc')).toBeUndefined();
    const past = state().diagramHistory.past.length;
    act(() => buttonNamed('Turn 90°').click());
    const turned = annotations()[3] as unknown as { from: [number, number]; to: [number, number] };
    // Opening right, now down: clockwise on the page, about its corner.
    expect(turned.from).toEqual([0.3, 0.3]);
    expect(turned.to[0]).toBeCloseTo(0.3, 12);
    expect(turned.to[1]).toBeCloseTo(0.32, 12);
    expect(state().diagramHistory.past).toHaveLength(past + 1);
  });

  it('sets a white arrow’s width and tail, each one undo step, and shows the template’s for one that says none', () => {
    const stepId = annotatedStep();
    act(() => {
      state().editDiagramAnnotations(stepId, 'Add annotation', (list) => [
        ...list,
        {
          id: 'w-1',
          kind: 'white-arrow',
          from: [0.1, 0.6],
          to: [0.5, 0.6],
          path: [{ at: [0.1, 0.6] }, { at: [0.5, 0.6] }],
        },
      ]);
      state().openDiagramStep(stepId, 'annotate');
    });
    act(() => row('White Arrow').click());
    const options = (group: string) => [
      ...host!.querySelectorAll<HTMLButtonElement>(`[role="group"][aria-label="${group}"] button`),
    ];
    // Each option is a small arrow, named for a screen reader.
    const segment = (group: string, name: string) =>
      options(group).find((option) => option.getAttribute('aria-label') === name)!;
    const checked = (group: string) =>
      options(group)
        .filter((option) => option.getAttribute('aria-pressed') === 'true')
        .map((option) => option.getAttribute('aria-label'));
    expect(checked('Width')).toEqual(['Regular']);
    expect(checked('Tail')).toEqual(['Pointed']);
    const past = state().diagramHistory.past.length;
    act(() => segment('Width', 'Wide').click());
    act(() => segment('Tail', 'Cleft').click());
    const white = annotations().find((annotation) => annotation.id === 'w-1') as {
      width?: string;
      tail?: string;
    };
    expect(white).toMatchObject({ width: 'wide', tail: 'cleft' });
    expect(state().diagramHistory.past).toHaveLength(past + 2);
    expect(checked('Width')).toEqual(['Wide']);
    // Its verbs: Flip Arc, and no Reset while it is straight.
    expect(buttonNamed('Flip Arc')).toBeDefined();
    expect(buttonNamed('Reset Shape')).toBeUndefined();
  });

  it('fills a white arrow with ink with Fill and empties it again, each one undo step, a filled one listed as a Solid Arrow (15d)', () => {
    const stepId = annotatedStep();
    act(() => {
      state().editDiagramAnnotations(stepId, 'Add annotation', (list) => [
        ...list,
        {
          id: 'w-1',
          kind: 'white-arrow',
          from: [0.1, 0.6],
          to: [0.5, 0.6],
          path: [{ at: [0.1, 0.6] }, { at: [0.5, 0.6] }],
        },
      ]);
      state().openDiagramStep(stepId, 'annotate');
    });
    act(() => row('White Arrow').click());
    const fill = (name: string) =>
      [
        ...host!.querySelectorAll<HTMLButtonElement>('[role="group"][aria-label="Fill"] button'),
      ].find((option) => option.getAttribute('aria-label') === name)!;
    // White, for one that says none.
    expect(fill('White').getAttribute('aria-pressed')).toBe('true');
    const past = state().diagramHistory.past.length;
    act(() => fill('Black').click());
    const arrow = () =>
      annotations().find((annotation) => annotation.id === 'w-1') as Record<string, unknown>;
    expect(arrow().fill).toBe('black');
    expect(state().diagramHistory.past).toHaveLength(past + 1);
    expect(state().diagramHistory.past.at(-1)?.label).toBe('Change white arrow');
    // Named by its look in the list, and over its verbs.
    expect(row('Solid Arrow').getAttribute('aria-pressed')).toBe('true');
    expect(row('White Arrow')).toBeUndefined();
    act(() => fill('White').click());
    expect('fill' in arrow()).toBe(false);
    expect(row('White Arrow')).toBeDefined();
  });

  describe('a star (Revision 3)', () => {
    function starred(more: Partial<KnownDiagramAnnotation> = {}) {
      const stepId = annotatedStep();
      act(() => {
        state().editDiagramAnnotations(stepId, 'Add annotation', (list) => [
          ...list,
          { id: 's-1', kind: 'star', from: [0.4, 0.6], to: [0.4, 0.6], ...more },
        ]);
        state().openDiagramStep(stepId, 'annotate');
      });
      act(() => row('Star').click());
      return stepId;
    }
    const star = () =>
      annotations().find((annotation) => annotation.id === 's-1') as Record<string, unknown>;
    const fill = (name: string) =>
      [
        ...host!.querySelectorAll<HTMLButtonElement>('[role="group"][aria-label="Fill"] button'),
      ].find((option) => option.getAttribute('aria-label') === name)!;
    const last = () => state().diagramHistory.past.at(-1)?.label;

    it('lists it as a star in its own fill, and fills it or empties it with Fill, each one undo step, counted', () => {
      starred();
      tracked.trackDiagramMarkStyled.mockClear();
      // Its glyph in its own fill: an outline, for one that says none.
      const glyph = () =>
        row('Star').querySelector('[data-glyph-fill]')!.getAttribute('data-glyph-fill');
      expect(glyph()).toBe('white');
      expect(fill('Outline').getAttribute('aria-pressed')).toBe('true');
      expect(
        [...host!.querySelectorAll('[role="group"][aria-label="Fill"] button')].map((each) =>
          each.getAttribute('aria-label')
        )
      ).toEqual(['Filled', 'Outline']);
      const past = state().diagramHistory.past.length;
      act(() => fill('Filled').click());
      expect(star().fill).toBe('black');
      expect(last()).toBe('Change star');
      expect(glyph()).toBe('black');
      expect(tracked.trackDiagramMarkStyled).toHaveBeenLastCalledWith('star', 'fill', 'filled');
      act(() => fill('Outline').click());
      expect('fill' in star()).toBe(false);
      expect(tracked.trackDiagramMarkStyled).toHaveBeenLastCalledWith('star', 'fill', 'outline');
      expect(state().diagramHistory.past).toHaveLength(past + 2);
      // Pressed on what it is: nothing changes, nothing counted.
      act(() => fill('Outline').click());
      expect(tracked.trackDiagramMarkStyled).toHaveBeenCalledTimes(2);
      // No Flip row: its turn is its own (a circle has none either).
      expect(buttonNamed('Flip')).toBeUndefined();
    });

    it('sets its turn in its Rotation row, in degrees wrapped as an image’s, one undo step, counted as typed (R3-33 A)', () => {
      starred({ angle: 300 });
      tracked.trackDiagramMarkStyled.mockClear();
      const rotation = host!.querySelector<HTMLInputElement>('input[aria-label="Rotation"]')!;
      // 300° clockwise reads as −60°, as an image's Rotation reads.
      expect(rotation.value).toBe('-60');
      act(() => rotation.focus());
      setField(rotation, '45');
      act(() => rotation.blur());
      expect(star().angle).toBe(45);
      expect(last()).toBe('Rotate annotation');
      expect(tracked.trackDiagramMarkStyled.mock.calls).toEqual([['star', 'rotation', 'field']]);
      act(() => rotation.focus());
      setField(rotation, '-90');
      act(() => rotation.blur());
      expect(star().angle).toBe(270);
      // Back to upright: no turn written.
      act(() => rotation.focus());
      setField(rotation, '360');
      act(() => rotation.blur());
      expect('angle' in star()).toBe(false);
      // Kept to a hundredth, as a drag's is: not the wrap's 12.345000000000027 (18b review).
      act(() => rotation.focus());
      setField(rotation, '12.345');
      act(() => rotation.blur());
      expect(star().angle).toBe(12.35);
      act(() => rotation.focus());
      setField(rotation, '-12.345');
      act(() => rotation.blur());
      expect(star().angle).toBe(347.66);
    });
  });

  describe('an eye (Revision 3)', () => {
    function eyed(more: Partial<KnownDiagramAnnotation> = {}) {
      const stepId = annotatedStep();
      act(() => {
        state().editDiagramAnnotations(stepId, 'Add annotation', (list) => [
          ...list,
          { id: 'e-1', kind: 'eye', from: [0.4, 0.6], to: [0.4, 0.6], ...more },
        ]);
        state().openDiagramStep(stepId, 'annotate');
      });
      act(() => row('Eye').click());
      return stepId;
    }
    const eye = () =>
      annotations().find((annotation) => annotation.id === 'e-1') as Record<string, unknown>;
    const last = () => state().diagramHistory.past.at(-1)?.label;

    it('flips it about its centre from its Flip row — Horizontal to 180° less the way it looks, Vertical to its negative — Horizontal named as F’s (R3-9b A)', () => {
      eyed({ angle: 30 });
      // Listed as an eye, drawn as one.
      expect(row('Eye').querySelector('svg path')).not.toBeNull();
      const past = state().diagramHistory.past.length;
      // F is Flip Horizontal on an eye (amended 2026-10-08), which names it (`annotationActions.test.ts`): no Flip of its own repeats it.
      expect(buttonNamed('Flip')).toBeUndefined();
      act(() => button('Flip Horizontal')!.click());
      expect(eye()).toMatchObject({ from: [0.4, 0.6], angle: 150 });
      expect(last()).toBe('Flip horizontal');
      act(() => button('Flip Vertical')!.click());
      expect(eye().angle).toBe(210);
      expect(last()).toBe('Flip vertical');
      expect(state().diagramHistory.past).toHaveLength(past + 2);
    });

    it('sets the way it looks in its Rotation row, wrapped as an image’s, one undo step, counted as typed (R3-33 A)', () => {
      eyed({ angle: 180 });
      tracked.trackDiagramMarkStyled.mockClear();
      const rotation = host!.querySelector<HTMLInputElement>('input[aria-label="Rotation"]')!;
      expect(rotation.value).toBe('180');
      act(() => rotation.focus());
      setField(rotation, '-45');
      act(() => rotation.blur());
      expect(eye().angle).toBe(315);
      expect(last()).toBe('Rotate annotation');
      expect(tracked.trackDiagramMarkStyled.mock.calls).toEqual([['eye', 'rotation', 'field']]);
      // Looking right again: no angle written.
      act(() => rotation.focus());
      setField(rotation, '0');
      act(() => rotation.blur());
      expect('angle' in eye()).toBe(false);
    });
  });

  describe('an oval and a rectangle (Revision 3)', () => {
    function shaped(kind: 'oval' | 'rectangle', more: Partial<KnownDiagramAnnotation> = {}) {
      const stepId = annotatedStep();
      act(() => {
        state().editDiagramAnnotations(stepId, 'Add annotation', (list) => [
          ...list,
          { id: 's-1', kind, from: [0.4, 0.6], to: [0.4, 0.6], size: [0.3, 0.2], ...more },
        ]);
        state().openDiagramStep(stepId, 'annotate');
      });
      act(() => row(kind === 'oval' ? 'Oval' : 'Rectangle').click());
      return stepId;
    }
    const shape = () =>
      annotations().find((annotation) => annotation.id === 's-1') as Record<string, unknown>;
    const last = () => state().diagramHistory.past.at(-1)?.label;

    it('lists each by its kind, drawn as itself, and offers no Flip row: a flip of one is only a turn', () => {
      shaped('oval');
      expect(row('Oval').querySelector('svg ellipse')).not.toBeNull();
      expect(button('Flip Horizontal')).toBeNull();
      expect(button('Flip Vertical')).toBeNull();
      act(() => state().selectDiagramAnnotation(null));
    });

    it('sets its turn in its Rotation row within [0, 180), one undo step, counted as typed (R3-33 A)', () => {
      shaped('rectangle', { angle: 30 });
      expect(row('Rectangle').querySelector('svg rect')).not.toBeNull();
      tracked.trackDiagramMarkStyled.mockClear();
      const rotation = host!.querySelector<HTMLInputElement>('input[aria-label="Rotation"]')!;
      expect(rotation.value).toBe('30');
      act(() => rotation.focus());
      setField(rotation, '200');
      act(() => rotation.blur());
      // A half turn draws it the same: 200° is 20°.
      expect(shape().angle).toBe(20);
      expect(shape().size).toEqual([0.3, 0.2]);
      expect(last()).toBe('Rotate annotation');
      expect(tracked.trackDiagramMarkStyled.mock.calls).toEqual([
        ['rectangle', 'rotation', 'field'],
      ]);
      act(() => rotation.focus());
      setField(rotation, '180');
      act(() => rotation.blur());
      expect('angle' in shape()).toBe(false);
    });
  });

  it('edits a label’s text in one line, and focuses it for a label just put down', async () => {
    const stepId = annotatedStep();
    act(() => state().openDiagramStep(stepId, 'annotate'));
    const { requestFieldFocus } = await import('../../diagram/annotate/fieldFocus');
    act(() => {
      requestFieldFocus('a-2', 'text');
      state().selectDiagramAnnotation('a-2');
    });
    const field = host?.querySelector('textarea[maxlength="80"]') as HTMLTextAreaElement;
    expect(document.activeElement).toBe(field);
    setField(field, 'C\nD');
    act(() => field.blur());
    expect(annotations()[1]!.text).toBe('C D');
  });

  it('gives a label just put down its field once the pane is in the page: its tab comes forward after the press', async () => {
    // The dock keeps a tab behind another mounted, its content out of the page.
    const laidOut: (() => void)[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(report: () => void) {
          laidOut.push(report);
        }
        observe() {}
        disconnect() {}
      }
    );
    vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
      run(0);
      return 1;
    });
    const stepId = annotatedStep();
    act(() => state().openDiagramStep(stepId, 'annotate'));
    host!.remove();
    const { pendingFieldFocus, requestFieldFocus } =
      await import('../../diagram/annotate/fieldFocus');
    act(() => {
      state().selectDiagramAnnotation('a-2');
      requestFieldFocus('a-2', 'text');
    });
    const field = host!.querySelector('textarea[maxlength="80"]') as HTMLTextAreaElement;
    expect(document.activeElement).not.toBe(field);
    // Still asked for: a focus out of the page would have spent it.
    expect(pendingFieldFocus()?.annotationId).toBe('a-2');
    document.body.append(host!);
    act(() => laidOut.forEach((report) => report()));
    expect(document.activeElement).toBe(field);
    expect(pendingFieldFocus()).toBeNull();
    vi.unstubAllGlobals();
  });

  it('edits a callout’s words as a label’s, focused for one just put down, and lists it by them', async () => {
    const stepId = annotatedStep();
    act(() => {
      state().editDiagramAnnotations(stepId, 'Add annotation', (list) => [
        ...list,
        { id: 'a-4', kind: 'callout', from: [0.2, 0.7], to: [0.6, 0.3], text: 'Repeat behind' },
      ]);
      state().openDiagramStep(stepId, 'annotate');
    });
    expect(row('Repeat behind')).toBeDefined();
    const { requestFieldFocus } = await import('../../diagram/annotate/fieldFocus');
    act(() => {
      requestFieldFocus('a-4', 'text');
      state().selectDiagramAnnotation('a-4');
    });
    const field = host?.querySelector('textarea[maxlength="80"]') as HTMLTextAreaElement;
    expect(document.activeElement).toBe(field);
    expect(field.value).toBe('Repeat behind');
    setField(field, '裏側も\n同様に');
    act(() => field.blur());
    expect(annotations()[3]!.text).toBe('裏側も 同様に');
    expect(row('裏側も 同様に').getAttribute('aria-pressed')).toBe('true');
  });

  it('leaves what the tool in hand does to the tool window, and keeps the list and the verbs (decision 7)', () => {
    const stepId = annotatedStep();
    act(() => state().openDiagramStep(stepId, 'annotate'));
    const t = i18n.t.bind(i18n);
    for (const tool of ANNOTATE_TOOL_GROUPS.flatMap((group) => group.tools)) {
      act(() => state().setDiagramAnnotateTool(tool));
      expect(host?.textContent).not.toContain(annotateToolHelp(t, tool));
    }
    act(() => state().setDiagramAnnotateTool('edit-path'));
    expect(host?.textContent).not.toContain('Select a fold arrow or a white arrow to shape it.');
    // Its verbs on what is selected stay: the list, Delete.
    act(() => state().selectDiagramAnnotation('a-2'));
    expect(row('B').getAttribute('aria-pressed')).toBe('true');
    expect(button('Delete')!).toBeDefined();
  });

  describe('with Edit Path in hand', () => {
    const byLabel = (label: string) =>
      host?.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`) ?? null;
    const arrow = () =>
      annotations()[0] as { id: string; bend?: number; path?: { at: number[]; type?: string }[] };

    it('keeps Edit Path in hand to shape what a row selects, offering node verbs only on what it shapes', () => {
      const stepId = annotatedStep();
      act(() => state().openDiagramStep(stepId, 'annotate'));
      act(() => state().setDiagramAnnotateTool('edit-path'));
      // A row pressed keeps Edit Path in hand, to shape what it selected.
      act(() => row('B').click());
      expect(state().diagramAnnotateTool).toBe('edit-path');
      expect(host?.textContent).not.toContain('Node');
      act(() => row('Valley Fold Arrow').click());
      expect(host?.textContent).toContain('2 nodes');
    });

    it('steps through the nodes, and adds, turns and deletes them, each one undo step', () => {
      const stepId = annotatedStep();
      act(() => state().openDiagramStep(stepId, 'annotate'));
      act(() => {
        state().selectDiagramAnnotation('a-1');
        state().setDiagramAnnotateTool('edit-path');
      });
      // The arc's two nodes, none selected: only the steppers act.
      expect(host?.textContent).toContain('2 nodes');
      expect(buttonNamed('Add Node').disabled).toBe(true);
      // Refusing, keeping the focus a press puts on it (`aria-disabled`).
      expect(buttonNamed('Reset Shape').getAttribute('aria-disabled')).toBe('true');
      act(() => byLabel('Next Node')!.click());
      expect(host?.textContent).toContain('Node 1 of 2');
      expect(arrow().bend).toBe(0.1);
      const past = state().diagramHistory.past.length;
      act(() => buttonNamed('Add Node').click());
      expect(arrow().path).toHaveLength(3);
      expect(host?.textContent).toContain('Node 2 of 3');
      act(() => buttonNamed('Corner').click());
      expect(arrow().path![1]!.type).toBe('corner');
      expect(
        buttonNamed('Corner').getAttribute('aria-checked') ??
          buttonNamed('Corner').getAttribute('aria-pressed')
      ).toBe('true');
      act(() => byLabel('Next Node')!.click());
      expect(host?.textContent).toContain('Node 3 of 3');
      // An end has no type to have.
      expect(buttonNamed('Smooth').disabled).toBe(true);
      act(() => buttonNamed('Delete Node').click());
      expect(arrow().path).toHaveLength(2);
      expect(host?.textContent).toContain('Node 2 of 2');
      expect(state().diagramHistory.past).toHaveLength(past + 3);
      act(() => buttonNamed('Reset Shape').click());
      expect(arrow().path).toBeUndefined();
      expect(host?.textContent).toContain('2 nodes');
      // Back on the arc: the node selected is none, and Delete takes the arrow, not a node.
      act(() => button('Delete')!.click());
      expect(annotations().map((annotation) => annotation.id)).toEqual(['a-2', 'a-3']);
    });
  });
});

describe('an x-ray’s rows (Revision 3, 18e)', () => {
  const xray: KnownDiagramAnnotation = {
    id: 'xray',
    kind: 'x-ray',
    from: [0.45, 0.6],
    to: [0.45, 0.6],
    radius: 0.08,
    depth: 2,
  };

  /** Zach's crane, step 22 (`zoom.fixtures.ts`), open in Annotate with `marks`, the first selected. */
  function crane(
    marks: KnownDiagramAnnotation[] = [xray],
    step: DiagramStep = craneStep('S.none')
  ) {
    act(() => {
      useWorkspaceStore.setState({
        diagram: insertSteps(
          createDiagram({ title: 'Crane' }),
          [{ ...step, annotations: marks, annotatedPictureKey: step.picture!.key }],
          0
        ),
      });
      state().openDiagramStep(step.id, 'annotate');
      state().selectDiagramAnnotation(marks[0]!.id);
    });
    return step;
  }
  const depth = () => host!.querySelector<HTMLInputElement>('input[aria-label="Depth"]')!;
  const marks = () => stepsIn(state().diagram!)[0]!.annotations as KnownDiagramAnnotation[];

  it('sets its Depth, from one to the steps its window peels (18g), as one undo step “Change X-ray”, counted by bucket', () => {
    const step = crane();
    const steps = xrayStepsIn(step, xray)!;
    expect(steps).toBeGreaterThan(3);
    expect(depth().value).toBe('2');
    expect(depth().getAttribute('aria-valuemax') ?? depth().max).toBe(String(steps));
    const past = state().diagramHistory.past.length;
    act(() => button('Increase Depth')!.click());
    expect(marks()[0]!.depth).toBe(3);
    expect(state().diagramHistory.past).toHaveLength(past + 1);
    expect(state().diagramHistory.past.at(-1)?.label).toBe('Change X-ray');
    expect(tracked.trackDiagramMarkStyled).toHaveBeenLastCalledWith('x_ray', 'depth', '3+');
    act(() => depth().focus());
    setField(depth(), '1');
    act(() => depth().blur());
    expect(marks()[0]!.depth).toBe(1);
    expect(tracked.trackDiagramMarkStyled).toHaveBeenLastCalledWith('x_ray', 'depth', '1');
    expect(host!.querySelector('[data-x-ray-fewer]')).toBeNull();
  });

  it('says when its window has fewer steps than it asks for: a Refresh, a refold or a move left fewer, and it draws at the deepest', () => {
    const step = craneStep('S.none');
    const steps = xrayStepsIn(step, xray)!;
    crane([{ ...xray, depth: steps + 3 }], step);
    expect(host!.querySelector('[data-x-ray-fewer]')!.textContent).toBe(
      `Only ${steps} layers to take away here`
    );
    // Its Depth visited and left as it stands rewrites nothing: the depth asked for is kept, and its notice (review of 18e).
    const past = state().diagramHistory.past.length;
    tracked.trackDiagramMarkStyled.mockClear();
    act(() => depth().focus());
    act(() => depth().blur());
    expect(marks()[0]!.depth).toBe(steps + 3);
    expect(state().diagramHistory.past).toHaveLength(past);
    expect(host!.querySelector('[data-x-ray-fewer]')).not.toBeNull();
    expect(tracked.trackDiagramMarkStyled).not.toHaveBeenCalledWith(
      'x_ray',
      'depth',
      expect.anything()
    );
  });

  it('says when its window has nothing to take away: no layer in it lies over another (review of 18e, 18g)', () => {
    const off: KnownDiagramAnnotation = {
      ...xray,
      from: [0.02, 0.02],
      to: [0.02, 0.02],
      radius: 0.01,
    };
    expect(xrayStepsIn(craneStep('S.none'), off)).toBe(0);
    crane([off]);
    expect(host!.querySelector('[data-x-ray-empty]')!.textContent).toBe(
      'Nothing to take away in this window'
    );
    expect(host!.querySelector('[data-x-ray-fewer]')).toBeNull();
    crane();
    expect(host!.querySelector('[data-x-ray-empty]')).toBeNull();
  });

  it('offers its Point row in its own words: Auto, the window’s centre; Pick, the point its peeling starts at (18g)', () => {
    crane();
    const rule = [...host!.querySelectorAll<HTMLElement>('[title]')].find(
      (each) => each.textContent === 'Auto'
    )!;
    expect(rule.title).toBe('The window’s centre');
    // Its row is named for a point, not Enlarge's "Anchor" — in Japanese, Chinese and Korean "anchor face" (18f).
    expect(rule.closest('[data-field-row]')!.querySelector('[data-field-label]')!.textContent).toBe(
      'Point'
    );
    const pick = host!.querySelector<HTMLElement>('[data-zoom-action="pick-anchor"]')!;
    expect(pick.title).toBe('Choose the point on the canvas where peeling starts');
    // While picking, it asks for a point, not a face.
    act(() => pick.click());
    expect(host!.querySelector<HTMLElement>('[data-zoom-action="pick-anchor"]')!.title).toBe(
      'Click the point on the canvas where peeling starts; Escape to stop'
    );
    act(() => state().setDiagramAnchorPick(null));
    // Picked: Reset, back to the window's centre, one undo step, counted.
    act(() => {
      state().editDiagramAnnotations(state().diagramSelectedStepId!, 'Change X-ray', (list) =>
        list.map((each) =>
          each.id === 'xray' ? { ...each, anchor: [0, 0] as [number, number] } : each
        )
      );
    });
    const reset = host!.querySelector<HTMLElement>('[data-zoom-action="reset-anchor"]')!;
    expect(reset.title).toBe('Start peeling at the window’s centre again');
    act(() => reset.click());
    expect(marks()[0]!.anchor).toBeUndefined();
    expect(state().diagramHistory.past.at(-1)?.label).toBe('Change X-ray');
    expect(tracked.trackDiagramMarkStyled).toHaveBeenLastCalledWith('x_ray', 'anchor', 'auto');
  });

  it('offers no Pick on a phone, whose Annotate has no canvas to pick on, and still Reset (review of #436)', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === PHONE_MEDIA_QUERY,
      addEventListener() {},
      removeEventListener() {},
    }));
    try {
      crane();
      expect(host!.querySelector('[data-zoom-action="pick-anchor"]')).toBeNull();
      act(() => {
        state().editDiagramAnnotations(state().diagramSelectedStepId!, 'Change X-ray', (list) =>
          list.map((each) =>
            each.id === 'xray' ? { ...each, anchor: [0, 0] as [number, number] } : each
          )
        );
      });
      expect(host!.querySelector('[data-zoom-action="pick-anchor"]')).toBeNull();
      expect(host!.querySelector<HTMLElement>('[data-zoom-action="reset-anchor"]')!.title).toBe(
        'Start peeling at the window’s centre again'
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keeps an enlarge area’s Anchor row in its own words: the backmost face outside the frame', () => {
    crane([{ id: 'area', kind: 'zoom', from: [0.45, 0.6], to: [0.45, 0.6], radius: 0.1 }]);
    const rule = [...host!.querySelectorAll<HTMLElement>('[title]')].find(
      (each) => each.textContent === 'Auto'
    )!;
    expect(rule.title).toBe('The backmost face outside the frame');
    expect(rule.closest('[data-field-row]')!.querySelector('[data-field-label]')!.textContent).toBe(
      'Anchor'
    );
    const pick = host!.querySelector<HTMLElement>('[data-zoom-action="pick-anchor"]')!;
    expect(pick.title).toBe('Choose the face the frame is anchored to on the canvas');
    act(() => pick.click());
    expect(host!.querySelector<HTMLElement>('[data-zoom-action="pick-anchor"]')!.title).toBe(
      'Click a face on the canvas to anchor to it; Escape to stop'
    );
    act(() => state().setDiagramAnchorPick(null));
  });

  it('holds its rows on a picture with no layers to x-ray, or one that needs a Refresh first, saying why (R3-18b A)', () => {
    const step = craneStep('S.none');
    if (step.source?.kind !== 'cp') throw new Error('a linked step');
    crane([xray], {
      ...step,
      source: { ...step.source, render: { mode: 'crease-pattern', rotationDeg: 0 } },
    });
    expect(depth().disabled).toBe(true);
    expect(host!.querySelector('[data-x-ray-held]')!.textContent).toBe(
      'This picture has no layers to x-ray'
    );
    // Its faces never kept, and no pattern open to fold them from: a Refresh.
    crane([xray], craneStep('S.none', { faces: false }));
    expect(depth().disabled).toBe(true);
    expect(host!.querySelector('[data-x-ray-held]')!.textContent).toBe(
      'Refresh step 1 to x-ray it'
    );
    // Shown as its flat fold again, with its faces: as before.
    crane([xray]);
    expect(depth().disabled).toBe(false);
    expect(host!.querySelector('[data-x-ray-held]')).toBeNull();
  });

  it('says nothing while its step’s faces are fetched, its Depth held, and takes the focus asked for as they land (review of 18e)', async () => {
    // A pattern open, the link not known to be out of date: the faces of a step captured before they were kept can be
    // fetched (`fetch`), as an x-ray laid or pasted on it fetches them.
    act(() =>
      useWorkspaceStore.setState({
        oristudioCpDocument: {
          handle: 1,
          document: cpDocument(),
          geometry: null,
        } as unknown as OristudioCpDocumentState,
      })
    );
    const older = crane([xray], craneStep('S.none', { faces: false }));
    act(() => useWorkspaceStore.setState({ diagramPaperFacesFetching: { [older.id]: true } }));
    act(() => requestFieldFocus('xray', 'depth'));
    expect(depth().disabled).toBe(true);
    expect(host!.querySelector('[data-x-ray-held]')).toBeNull();
    expect(document.activeElement).not.toBe(depth());
    // The faces land, in the x-ray's own undo step: its Depth is free, and takes the focus the canvas asked for.
    await act(async () => {
      const faced = craneStep('S.none');
      useWorkspaceStore.setState({
        diagram: {
          ...state().diagram!,
          steps: stepsIn(state().diagram!).map((step) =>
            step.id === older.id ? { ...step, picture: faced.picture } : step
          ),
        },
        diagramPaperFacesFetching: {},
      });
    });
    expect(depth().disabled).toBe(false);
    expect(document.activeElement).toBe(depth());
    // A fetch that ended without them leaves a Refresh to say.
    crane([xray], craneStep('S.none', { faces: false }));
    expect(depth().disabled).toBe(true);
    expect(host!.querySelector('[data-x-ray-held]')!.textContent).toBe(
      'Refresh step 1 to x-ray it'
    );
  });
});
