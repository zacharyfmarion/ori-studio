import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { stepById, type DiagramStep } from '../../diagram/document/diagramDocument';
import {
  BOOK,
  BOOK_CREASE,
  diagramOf,
  foldedStep,
  patternStep,
} from '../../diagram/foldLines/foldLines.fixtures';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { DiagramFoldLinesRow } from './DiagramFoldLinesRow';

/** The Step pane's Automatic Fold Lines: what it switches, and what it says came of it. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement | null = null;

const state = () => useWorkspaceStore.getState();
const step = (id: string) => stepById(state().diagram!, id)!;

function Row({ id }: { id: string }) {
  const shown = useWorkspaceStore((now) => now.diagram && stepById(now.diagram, id));
  return shown ? <DiagramFoldLinesRow step={shown} /> : null;
}

function show(id: string, steps: DiagramStep[], readOnly = false) {
  act(() => {
    state().installDiagram({
      document: diagramOf(steps, { blank: [], book: [BOOK_CREASE] }),
      readOnly,
      raw: {},
    });
    root!.render(<Row id={id} />);
  });
}
const steps = () => [patternStep('sheet', 'blank'), foldedStep('book', 'book', BOOK)];
const toggle = () =>
  host!.querySelector<HTMLButtonElement>('[role="switch"][aria-label="Automatic Fold Lines"]');
const note = () => host!.querySelector<HTMLElement>('[data-field-note]');

beforeEach(() => {
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
});

describe('DiagramFoldLinesRow', () => {
  it('draws the lines and says how many, and takes them away with its line of text kept', () => {
    show('sheet', steps());
    expect(toggle()!.getAttribute('aria-checked')).toBe('false');
    // Its line is there while it is off, so nothing under the row moves with the switch.
    expect(note()!.textContent).toBe('');
    act(() => toggle()!.click());
    expect(toggle()!.getAttribute('aria-checked')).toBe('true');
    expect(step('sheet').annotations).toHaveLength(1);
    expect(note()!.textContent).toBe('1 line from step 2');
    expect(note()!.dataset.fieldNote).toBe('status');
    act(() => toggle()!.click());
    expect(step('sheet').annotations).toEqual([]);
    expect(note()!.textContent).toBe('');
  });

  it('says why there are none, read with the switch', () => {
    show('book', steps());
    act(() => toggle()!.click());
    expect(note()!.textContent).toBe('Drawn once a step follows');
    expect(note()!.dataset.fieldNote).toBe('reason');
    expect(toggle()!.getAttribute('aria-describedby')).toBe(note()!.id);
  });

  it('is not there for a step that can have none, and changes nothing on a read-only diagram', () => {
    show('sheet', [{ ...patternStep('sheet', 'blank'), source: null }]);
    expect(host!.textContent).toBe('');
    show('sheet', steps(), true);
    expect(toggle()!.disabled).toBe(true);
  });
});
