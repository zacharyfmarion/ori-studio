import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stepById } from '../../diagram/document/diagramDocument';
import {
  BOOK,
  BOOK_CREASE,
  diagramOf,
  foldedStep,
  patternStep,
} from '../../diagram/foldLines/foldLines.fixtures';
import { useLayoutStore } from '../../store/layoutStore';
import { useSettingsStore } from '../../store/settingsStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { byRole, queryByRole } from '../../test/roleQueries';
import { DiagramFoldLinesQuestion } from './DiagramFoldLinesQuestion';

const editor = vi.hoisted(() => ({ opening: null as object | null }));
vi.mock('../../cp-editor/cpEditorGateway', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../cp-editor/cpEditorGateway')>()),
  useCpEditorOpening: () => editor.opening,
}));
vi.mock('./DiagramPicturePreview', () => ({
  DiagramPicturePreview: ({ src }: { src: string }) => <img src={src} alt="" />,
}));

/** Whether to draw fold lines at all: when it is asked, and what each answer does. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLDivElement;

const state = () => useWorkspaceStore.getState();
const setting = () => useSettingsStore.getState().diagramAutoFoldLines;
const lines = () => stepById(state().diagram!, 'sheet')!.annotations;
const TITLE = 'Draw fold lines automatically?';
const dialog = () => queryByRole(document, 'dialog', TITLE);
const press = (name: string) =>
  act(async () => byRole(byRole(document, 'dialog', TITLE), 'button', name).click());

/** The sheet and its first fold, both waiting to hear, and the question an edit leaves about the sheet. */
function ask() {
  const document = diagramOf([patternStep('sheet', 'blank'), foldedStep('book', 'book', BOOK)], {
    blank: [],
    book: [BOOK_CREASE],
  });
  act(() => {
    state().installDiagram({
      document: { ...document, foldLines: { steps: { sheet: {}, book: {} } } },
      readOnly: false,
      raw: {},
    });
    useWorkspaceStore.setState({ diagramFoldLineQuestion: 'sheet' });
  });
}

beforeEach(() => {
  editor.opening = null;
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
  useSettingsStore.setState(useSettingsStore.getInitialState(), true);
  useLayoutStore.setState({ activeWorkspace: 'diagram' });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(<DiagramFoldLinesQuestion />));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  useLayoutStore.setState(useLayoutStore.getInitialState(), true);
});

describe('DiagramFoldLinesQuestion', () => {
  it('shows the author their own step with its lines, not drawn on it yet', () => {
    expect(dialog()).toBeNull();
    ask();
    expect(dialog()!.textContent).toContain('Step 1, with the folds that make step 2');
    const [, picture] = dialog()!.querySelector('img')!.src.split('base64,');
    expect(atob(picture!)).toContain('stroke-dasharray');
    expect(lines()).toEqual([]);
  });

  it('draws them and those of the steps to come, asked to', async () => {
    ask();
    await press('Draw Fold Lines');
    expect(dialog()).toBeNull();
    await act(() => vi.waitFor(() => expect(lines()).toHaveLength(1)));
    expect(setting()).toBe(true);
  });

  it('draws none, now or later, told not to', async () => {
    ask();
    await press('No Thanks');
    expect(dialog()).toBeNull();
    expect(lines()).toEqual([]);
    expect(setting()).toBe(false);
  });

  it('is only put off when it is closed, which takes its button or Escape', async () => {
    ask();
    act(() => dialog()!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));
    expect(dialog()).not.toBeNull();
    await act(async () =>
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    );
    expect(dialog()).toBeNull();
    expect(setting()).toBeNull();
    expect(useSettingsStore.getState().diagramAutoFoldLinesPutOff).toBe(true);
  });

  it('waits for the Diagram to be on screen, with the crease pattern editor closed', () => {
    act(() => useLayoutStore.setState({ activeWorkspace: 'edit' }));
    ask();
    expect(dialog()).toBeNull();
    act(() => useLayoutStore.setState({ activeWorkspace: 'diagram' }));
    expect(dialog()).not.toBeNull();
    editor.opening = {};
    act(() => root.render(<DiagramFoldLinesQuestion key="again" />));
    expect(dialog()).toBeNull();
  });

  it('is gone once there is nothing left to ask', () => {
    for (const answered of [
      () => state().deleteDiagramSteps(['book']),
      () => state().setDiagramAllFoldLines(false),
      () => useSettingsStore.getState().setDiagramAutoFoldLines(true),
    ]) {
      ask();
      expect(dialog()).not.toBeNull();
      act(() => void answered());
      expect(dialog()).toBeNull();
    }
  });

  it('gives focus back to what had it, else to the step just made, the one selected', async () => {
    const button = document.createElement('button');
    const card = document.createElement('div');
    card.setAttribute('role', 'option');
    card.dataset.stepId = 'book';
    card.tabIndex = -1;
    document.body.append(button, card);
    button.focus();
    ask();
    expect(dialog()!.contains(document.activeElement)).toBe(true);
    await press('No Thanks');
    expect(document.activeElement).toBe(button);

    // What had it is gone: the window the step was drawn in.
    act(() => useSettingsStore.setState({ diagramAutoFoldLines: null }));
    button.focus();
    ask();
    act(() => state().selectDiagramStep('book'));
    button.remove();
    await press('No Thanks');
    expect(document.activeElement).toBe(card);
  });
});
