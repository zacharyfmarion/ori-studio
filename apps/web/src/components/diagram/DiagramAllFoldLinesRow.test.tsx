import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DiagramStep } from '../../diagram/document/diagramDocument';
import { stepsWithFoldLines } from '../../diagram/foldLines/foldLineCounts';
import {
  BOOK,
  BOOK_CREASE,
  diagramOf,
  foldedStep,
  patternStep,
} from '../../diagram/foldLines/foldLines.fixtures';
import { useSettingsStore } from '../../store/settingsStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { TooltipProvider } from '../ui/Tooltip';
import { DiagramAllFoldLinesRow } from './DiagramAllFoldLinesRow';

/** The Step pane's switch for every step at once: what it shows, and what a press does. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLDivElement;

const state = () => useWorkspaceStore.getState();
const install = (steps: readonly DiagramStep[], readOnly = false) =>
  act(() =>
    state().installDiagram({
      document: diagramOf(steps, { blank: [], book: [BOOK_CREASE] }),
      readOnly,
      raw: {},
    })
  );
const steps = () => [patternStep('sheet', 'blank'), foldedStep('book', 'book', BOOK)];
/** A switch, but for halfway: a checkbox (`Toggle`). */
const toggle = () =>
  host.querySelector<HTMLButtonElement>('[aria-label="Automatic Fold Lines"][aria-checked]')!;
const checked = () => toggle().getAttribute('aria-checked');
const note = () => host.querySelector('[data-field-note]')!.textContent;
/** A press, once what it does has landed: lines are worked out a slice at a time. */
const press = () => {
  const before = state().diagram;
  act(() => toggle().click());
  return act(() => vi.waitFor(() => expect(state().diagram).not.toBe(before)));
};

beforeEach(() => {
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  useSettingsStore.setState(useSettingsStore.getInitialState(), true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root.render(
      <TooltipProvider>
        <DiagramAllFoldLinesRow />
      </TooltipProvider>
    )
  );
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('DiagramAllFoldLinesRow', () => {
  it('draws every step’s lines, and takes them away', async () => {
    install(steps());
    expect([checked(), note()]).toEqual(['false', '']);
    await press();
    expect([checked(), note()]).toEqual(['true', '']);
    expect(stepsWithFoldLines(state().diagram)).toBe(1);
    await press();
    expect([checked(), note()]).toEqual(['false', '']);
    expect(stepsWithFoldLines(state().diagram)).toBe(0);
    // It is this diagram's: the app's setting is as it was.
    expect(useSettingsStore.getState().diagramAutoFoldLines).toBeNull();
  });

  it('stands halfway, saying which are on, and a press turns on the rest', async () => {
    install(steps());
    act(() => useSettingsStore.getState().setDiagramAutoFoldLines(true));
    expect([checked(), note()]).toEqual(['mixed', 'New steps only']);
    act(() => void state().setDiagramFoldLines(['sheet'], true));
    expect([checked(), note()]).toEqual(['mixed', 'On for 1 of 2 steps']);
    await press();
    expect([checked(), note()]).toEqual(['true', '']);
    // One turned off by hand is the author's word on that step, and the switch stays on for the others.
    act(() => void state().setDiagramFoldLines(['book'], false));
    expect([checked(), note()]).toEqual(['true', 'On for 1 of 2 steps']);
  });

  it('follows the setting in a diagram with no steps yet, until it is used', async () => {
    expect(checked()).toBe('false');
    act(() => useSettingsStore.getState().setDiagramAutoFoldLines(true));
    expect([checked(), note()]).toEqual(['true', '']);
    await press();
    expect(checked()).toBe('false');
    expect(state().diagram!.foldLines).toEqual({ on: false, steps: {} });
    expect(useSettingsStore.getState().diagramAutoFoldLines).toBe(true);
  });

  it('changes nothing on a read-only diagram', () => {
    install(steps(), true);
    expect(toggle().disabled).toBe(true);
  });
});
