import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { buildNativeMenu } = vi.hoisted(() => ({
  buildNativeMenu: vi.fn(async (..._args: unknown[]) => ({ setAsAppMenu: async () => {} })),
}));
vi.mock('./nativeMenu', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./nativeMenu')>()),
  buildNativeMenu,
}));
vi.mock('../platform/runtime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../platform/runtime')>()),
  usesNativeAppMenu: () => true,
}));

import { useTauriNativeMenu } from './useTauriNativeMenu';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function NativeMenu() {
  useTauriNativeMenu();
  return null;
}

/** Moves focus and lets the subscription, the render and the rebuild run. */
async function focusOn(element: HTMLElement) {
  await act(async () => {
    element.focus();
    await new Promise<void>((resolve) => queueMicrotask(resolve));
  });
}

/** Whether the last menu built gave the text rows to a field. */
const builtForField = () => buildNativeMenu.mock.calls.at(-1)?.[3];

describe('useTauriNativeMenu', () => {
  let root: Root;

  beforeEach(() => {
    buildNativeMenu.mockClear();
    root = createRoot(document.body.appendChild(document.createElement('div')));
  });

  afterEach(() => {
    act(() => root.unmount());
    document.body.replaceChildren();
  });

  it('rebuilds the menu when focus enters a field and when it leaves, not between fields', async () => {
    const first = document.body.appendChild(document.createElement('input'));
    const second = document.body.appendChild(document.createElement('textarea'));
    const button = document.body.appendChild(document.createElement('button'));
    await act(async () => root.render(<NativeMenu />));
    expect(buildNativeMenu).toHaveBeenCalledTimes(1);
    expect(builtForField()).toBe(false);

    await focusOn(first);
    expect(buildNativeMenu).toHaveBeenCalledTimes(2);
    expect(builtForField()).toBe(true);

    await focusOn(second);
    expect(buildNativeMenu).toHaveBeenCalledTimes(2);

    await focusOn(button);
    expect(buildNativeMenu).toHaveBeenCalledTimes(3);
    expect(builtForField()).toBe(false);
  });

  it('rebuilds the menu when a field is removed with focus in it', async () => {
    const field = document.body.appendChild(document.createElement('input'));
    await act(async () => root.render(<NativeMenu />));
    await focusOn(field);
    expect(builtForField()).toBe(true);

    await act(async () => {
      field.remove();
      await new Promise<void>((resolve) => queueMicrotask(resolve));
    });
    expect(builtForField()).toBe(false);
  });
});
