import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { turnControls } from '../../paper3d/turn/turnFields';
import type { Turn3d } from '../../paper3d/turn/turnGimbal';
import { TooltipProvider } from '../ui/Tooltip';
import type { PaperGround } from './paperGround';
import { TurnFields } from './TurnFields';

/**
 * The turn's fields as any host shows them (`TurnFields`): a field per ring
 * beside its ring's swatch, in the rings' order, each setting its ring
 * through the host's verb, each swatch in its ring's ink on the ground the
 * rings are laid on. Fold's 3D Rotate window, which shows them, is pinned
 * beside Fold's code (`components/fold/FoldToolWindow.test.tsx`).
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const t = i18n.t.bind(i18n);

let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
});

function mount(turn: Turn3d, disabled = false, ground?: PaperGround) {
  const setRing = vi.fn();
  act(() =>
    root?.render(
      <TooltipProvider>
        <TurnFields controls={turnControls(t, turn, setRing, disabled)} ground={ground} />
      </TooltipProvider>
    )
  );
  const fields = host!.querySelector('[data-fold-rotate-3d]')!;
  const inputs = ['Tilt front/back', 'Tilt left/right', 'Spin'].map((label) =>
    fields.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!
  );
  return { setRing, fields, inputs };
}

describe('the turn’s fields', () => {
  it('show a field per ring with its angle, beside its swatch in the rings’ order', () => {
    const { fields, inputs } = mount({ frontBack: 20, leftRight: 0, spin: 35 });
    expect(inputs.map((input) => input.value)).toEqual(['20', '0', '35']);
    expect(
      Array.from(fields.querySelectorAll('[data-ring]')).map((swatch) =>
        swatch.getAttribute('data-ring')
      )
    ).toEqual(['frontBack', 'leftRight', 'spin']);
    expect(inputs.every((input) => !input.disabled)).toBe(true);
  });

  it('set their ring through the host’s verb when a typed angle is committed, and hold every field when disabled', () => {
    const { setRing, inputs } = mount({ frontBack: 0, leftRight: 0, spin: 0 });
    act(() => {
      inputs[1]!.focus();
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(inputs[1], '12');
      inputs[1]!.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => {
      inputs[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(setRing).toHaveBeenLastCalledWith('leftRight', 12);
    const held = mount({ frontBack: 0, leftRight: 0, spin: 0 }, true);
    expect(held.inputs.every((input) => input.disabled)).toBe(true);
  });

  it('wear each ring’s ink on the ground its rings are laid on: the pane’s unless told the stage’s', () => {
    const grounds = (fields: Element) =>
      Array.from(fields.querySelectorAll('[data-ring]')).map((swatch) =>
        swatch.getAttribute('data-ground')
      );
    const turn = { frontBack: 0, leftRight: 0, spin: 0 };
    expect(grounds(mount(turn).fields)).toEqual(['pane', 'pane', 'pane']);
    // Pose's Step pane: its fields sit in the pane, its rings on the stage.
    expect(grounds(mount(turn, false, 'stage').fields)).toEqual(['stage', 'stage', 'stage']);
  });
});
