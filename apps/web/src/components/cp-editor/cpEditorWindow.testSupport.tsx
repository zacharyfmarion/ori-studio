import { act, StrictMode, useEffect, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { vi } from 'vitest';
import {
  openCpEditor,
  useCpEditorOpening,
  type CpEditorOutcome,
  type CpEditorRequest,
} from '../../cp-editor/cpEditorGateway';
import type { PrivateCpEditor } from '../../cp-editor/privateCpEditor';
import { resetTestEngines } from '../../cp-editor/privateCpEditor.testSupport';
import type { CpGatePolicy } from '../../cp-workspace/diagnostics/checkGate';
import { stubCanvas } from '../../cp-workspace/editing/canvasGestures.testSupport';
import { byRole, queryByRole } from '../../test/roleQueries';
import { TooltipProvider } from '../ui/Tooltip';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** What the canvas was last given, by the renderer's method. */
export const drawn = new Map<string, unknown>();
/** Stands in for `createReglRenderer`: jsdom has no WebGL. */
export const testRenderer = () =>
  new Proxy({}, { get: (_target, key: string) => (value: unknown) => drawn.set(key, value) });

/** As a Diagram step decides. */
export const STEP_CHECKS: CpGatePolicy = {
  numberOfFolds: 'block',
  maekawa: 'block',
  kawasaki: 'block',
  bigLittleBig: 'block',
  vertexClosure: 'block',
  interiorBorder: 'warn',
  checkFailed: 'warn',
  undecided: 'ignore',
  unexamined: 'ignore',
};

export function request(given: Partial<CpEditorRequest> = {}): CpEditorRequest {
  return {
    surface: 'diagram',
    title: 'Draw pattern',
    subject: 'Step 5',
    start: { kind: 'empty' },
    commitLabel: 'Add step',
    discardMessage: 'Your changes will be lost.',
    gate: { checks: STEP_CHECKS, blockedReason: 'Fix the foldability errors to add this step' },
    commit: async () => ({ status: 'committed' }),
    returnFocus: () => null,
    ...given,
  };
}

/** The editor on screen, for a change nothing in the window makes yet. */
export let editor: PrivateCpEditor | null = null;
export function EditorOnScreen() {
  const opening = useCpEditorOpening();
  useEffect(() => {
    editor = opening?.editor ?? null;
  }, [opening]);
  return null;
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;

/** Put `page` on screen, as the app does: its effects run twice, as in development. */
export function show(page: ReactNode): void {
  act(() => {
    root?.render(
      <StrictMode>
        <TooltipProvider>{page}</TooltipProvider>
      </StrictMode>
    );
  });
}

export function setUpWindow(): void {
  resetTestEngines();
  drawn.clear();
  stubCanvas(400);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
}

export function tearDownWindow(): void {
  act(() => root?.unmount());
  host?.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
}

/** Open the editor. `outcome` is null until it has answered. */
export function open(given: Partial<CpEditorRequest> = {}): { outcome: CpEditorOutcome | null } {
  const opened: { outcome: CpEditorOutcome | null } = { outcome: null };
  act(() => {
    void openCpEditor(request(given)).then((outcome) => {
      opened.outcome = outcome;
    });
  });
  return opened;
}

export const lines = () => editor!.getState().document?.document.crease_pattern.line_segments ?? [];
/** The rail's tool in hand: its line type is on besides. */
export const inHand = () =>
  document.querySelector('aside [aria-disabled][data-active]')?.getAttribute('aria-label');

/** Wait until `look` no longer throws. */
export async function until(look: () => void): Promise<void> {
  await act(() => vi.waitFor(look, { timeout: 5000 }));
}

export const editorWindow = () => queryByRole(document, 'dialog', 'Draw pattern');
export const button = (name: string | RegExp) => byRole(document, 'button', name);
export const press = (name: string | RegExp) => act(async () => button(name).click());
export const canvas = () =>
  document.querySelector<HTMLCanvasElement>('[data-cp-editor-stage] canvas');
export const key = (name: string, held: KeyboardEventInit = {}) =>
  act(async () => {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...held })
    );
  });
