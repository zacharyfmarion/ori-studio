// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { focusOwnsTextEditing, subscribeTextEditingFocus } from './textEditingFocus';

/** The subscription reports after focus settles, a microtask later. */
const settled = () => new Promise<void>((resolve) => queueMicrotask(resolve));

function field(type = 'text'): HTMLInputElement {
  const input = Object.assign(document.createElement('input'), { type });
  document.body.append(input);
  return input;
}

describe('text editing focus', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it('is a field that types: not a slider, a checkbox or a button', () => {
    const cases: [HTMLElement, boolean][] = [
      [field('text'), true],
      [field('number'), true],
      [document.body.appendChild(document.createElement('textarea')), true],
      [field('range'), false],
      [field('checkbox'), false],
      [document.body.appendChild(document.createElement('button')), false],
    ];
    for (const [element, owns] of cases) {
      element.focus();
      expect(document.activeElement).toBe(element);
      expect(focusOwnsTextEditing()).toBe(owns);
    }
  });

  it('reports focus entering and leaving a field, and never in between two fields', async () => {
    const seen: boolean[] = [];
    const unsubscribe = subscribeTextEditingFocus(() => seen.push(focusOwnsTextEditing()));
    const left = field();
    const right = field();
    const button = document.body.appendChild(document.createElement('button'));

    left.focus();
    await settled();
    expect(seen.at(-1)).toBe(true);

    seen.length = 0;
    right.focus();
    await settled();
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every(Boolean)).toBe(true);

    button.focus();
    await settled();
    expect(seen.at(-1)).toBe(false);
    unsubscribe();
  });

  it('reports a field removed with focus in it, which fires no focusout', async () => {
    const onChange = vi.fn(() => focusOwnsTextEditing());
    const input = field();
    input.focus();
    const unsubscribe = subscribeTextEditingFocus(onChange);
    const focusout = vi.fn();
    input.addEventListener('focusout', focusout);

    input.remove();
    await settled();
    expect(focusout).not.toHaveBeenCalled();
    expect(onChange).toHaveBeenCalled();
    expect(onChange.mock.results.at(-1)?.value).toBe(false);
    unsubscribe();
  });

  it('stops reporting once unsubscribed', async () => {
    const onChange = vi.fn();
    const unsubscribe = subscribeTextEditingFocus(onChange);
    const input = field();
    input.focus();
    unsubscribe();
    await settled();
    input.remove();
    await settled();
    expect(onChange).not.toHaveBeenCalled();
  });
});
