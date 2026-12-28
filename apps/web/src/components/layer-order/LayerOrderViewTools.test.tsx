/**
 * The title row's Side control reads from the front of the face held still
 * (the Hold still pin, D5): with a face from the other side of the paper
 * held, the session's back reads Front, and a press names the session's side.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LayerPanesView } from '../../layer-order/panes/layerPaneMarks';
import { byRole } from '../../test/roleQueries';
import { TooltipProvider } from '../ui/Tooltip';
import { LayerOrderViewTools } from './LayerOrderViewTools';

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
  document.body.replaceChildren();
});

function render(view: LayerPanesView, onChange: (view: LayerPanesView) => void = () => {}) {
  act(() =>
    root.render(
      <TooltipProvider>
        <LayerOrderViewTools view={view} onChange={onChange} disabled={false} />
      </TooltipProvider>
    )
  );
}

const pressed = (label: string) => byRole(host, 'button', label).getAttribute('aria-pressed');

describe('the Side control', () => {
  const VIEW: LayerPanesView = { side: 'back', xray: false, undecided: false, turnDeg: 0 };

  it('reads the session’s side as it is when the face held shows its front from the front', () => {
    render(VIEW);
    expect([pressed('Front'), pressed('Back')]).toEqual(['false', 'true']);
  });

  it('reads Front for the session’s back once a face from the other side is held, and a press names the session’s side', () => {
    const onChange = vi.fn();
    render({ ...VIEW, turnedOver: true }, onChange);
    expect([pressed('Front'), pressed('Back')]).toEqual(['true', 'false']);
    act(() => byRole(host, 'button', 'Back').click());
    expect(onChange).toHaveBeenLastCalledWith({ ...VIEW, turnedOver: true, side: 'front' });
  });
});
