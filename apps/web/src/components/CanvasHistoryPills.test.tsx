import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { byRole } from '../test/roleQueries';
import { CanvasHistoryPills, type CanvasHistoryVerb } from './CanvasHistoryPills';
import { TooltipProvider } from './ui/Tooltip';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const verb = (label: string, enabled = true): CanvasHistoryVerb => ({
  label,
  enabled,
  run: vi.fn(),
});

function render(undo: CanvasHistoryVerb, redo: CanvasHistoryVerb) {
  act(() =>
    root.render(
      <TooltipProvider>
        <CanvasHistoryPills undo={undo} redo={redo} />
      </TooltipProvider>
    )
  );
}

const pill = (name: string) => byRole(host, 'button', name) as HTMLButtonElement;

describe('the canvas history pills', () => {
  it('runs the history it is given, each side its own', () => {
    const undo = verb('Undo');
    const redo = verb('Redo');
    render(undo, redo);

    act(() => pill('Undo').click());
    expect(undo.run).toHaveBeenCalledOnce();
    expect(redo.run).not.toHaveBeenCalled();

    act(() => pill('Redo').click());
    expect(undo.run).toHaveBeenCalledOnce();
    expect(redo.run).toHaveBeenCalledOnce();
  });

  it('disables a side with no step to take, and only that side', () => {
    render(verb('Undo', false), verb('Redo'));
    expect(pill('Undo').disabled).toBe(true);
    expect(pill('Redo').disabled).toBe(false);

    render(verb('Undo'), verb('Redo', false));
    expect(pill('Undo').disabled).toBe(false);
    expect(pill('Redo').disabled).toBe(true);
  });
});
