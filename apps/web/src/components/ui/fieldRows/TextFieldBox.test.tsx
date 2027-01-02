import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TextFieldBox, type TextFieldMark } from './TextFieldBox';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const show = (value: string, marks?: readonly TextFieldMark[]) =>
  act(() => root.render(<TextFieldBox label="Text" lines="many" value={value} marks={marks} />));
const field = () => host.querySelector('textarea')!;
/** The same words behind the field, for its tints. */
const behind = () => host.querySelector('[aria-hidden="true"]');

describe('TextFieldBox', () => {
  it('tints stretches of its text, under the same words', () => {
    const text = 'Repeat steps 6-9,\nthen step ?\n';
    show(text, [
      { start: 13, end: 16, tone: 'accent' },
      { start: 28, end: 29, tone: 'warning' },
    ]);
    expect(field().value).toBe(text);
    // The character past the end holds open the empty line the text ends on.
    expect(behind()!.textContent).toBe(`${text}\u200b`);
    expect(
      [...behind()!.children].map((tint) => [tint.textContent, tint.getAttribute('data-text-mark')])
    ).toEqual([
      ['6-9', 'accent'],
      ['?', 'warning'],
    ]);
  });

  it('scrolls the words behind it along with its own', () => {
    show('A long text', []);
    field().scrollTop = 40;
    act(() => void field().dispatchEvent(new Event('scroll')));
    expect(behind()!.scrollTop).toBe(40);
  });

  it('stays the same field, with its focus, as its marks come and go', () => {
    show('Step 3', []);
    const before = field();
    act(() => before.focus());
    show('Step 3', [{ start: 5, end: 6, tone: 'accent' }]);
    show('Step', []);
    expect(field()).toBe(before);
    expect(document.activeElement).toBe(before);
  });

  it('is a plain field where it never has any', () => {
    show('Step 3');
    expect(behind()).toBeNull();
  });

  it('lets its text say which way it reads, and the same words behind it', () => {
    show('اطوِ إلى الخطوة 3', [{ start: 16, end: 17, tone: 'accent' }]);
    expect(field().getAttribute('dir')).toBe('auto');
    expect(behind()!.getAttribute('dir')).toBe('auto');
    act(() => root.render(<TextFieldBox label="Title" lines="one" value="كوب" />));
    expect(host.querySelector('input')!.getAttribute('dir')).toBe('auto');
  });
});
