// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openColorPicker } from './openColorPicker';

const prototype = HTMLInputElement.prototype as { showPicker?: () => void };
const own = prototype.showPicker;
let input: HTMLInputElement;
let opened: string[];

beforeEach(() => {
  opened = [];
  input = document.createElement('input');
  input.type = 'color';
  input.addEventListener('click', () => opened.push('click'));
  document.body.append(input);
  prototype.showPicker = () => opened.push('showPicker');
});

afterEach(() => {
  input.remove();
  if (own) prototype.showPicker = own;
  else delete prototype.showPicker;
  vi.unstubAllGlobals();
});

const focused = () => document.activeElement === input;

describe('openColorPicker', () => {
  it('focuses the input for a caller that listens for it to leave, and not for the others', () => {
    openColorPicker(input, { focusInput: false });
    expect([opened, focused()]).toEqual([['showPicker'], false]);
    openColorPicker(input);
    expect([opened, focused()]).toEqual([['showPicker', 'showPicker'], true]);
  });

  it('always focuses it on iOS, which opens the picker of nothing else', () => {
    // An iPad says it is a Mac, with fingers.
    vi.stubGlobal('navigator', { platform: 'MacIntel', userAgent: '', maxTouchPoints: 5 });
    openColorPicker(input, { focusInput: false });
    expect([opened, focused()]).toEqual([['showPicker'], true]);
  });

  it('clicks where the picker cannot be asked for, or refuses', () => {
    prototype.showPicker = () => {
      throw new DOMException('no', 'NotAllowedError');
    };
    openColorPicker(input);
    delete prototype.showPicker;
    openColorPicker(input);
    expect(opened).toEqual(['click', 'click']);
  });
});
