// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cpEditorInset } from './cpEditorInset';

const at = (left: number, top: number, right: number, bottom: number) =>
  `data-at="${[left, top, right, bottom].join()}"`;

/** A window on a phone, its pane 390 by 730 under a bar of 50, with `over` on it. */
function paneWith(over: string): HTMLElement {
  document.body.innerHTML = `<div role="dialog">
    <div data-pane ${at(0, 50, 390, 780)}></div>${over}
  </div>
  <div data-viewport-toolbar ${at(0, 50, 390, 780)}></div>`;
  for (const element of document.querySelectorAll<HTMLElement>('[data-at]')) {
    const [left, top, right, bottom] = element.dataset.at!.split(',').map(Number);
    element.getBoundingClientRect = () => new DOMRect(left, top, right - left, bottom - top);
  }
  return document.querySelector<HTMLElement>('[data-pane]')!;
}

afterEach(() => document.body.replaceChildren());

describe('what the window has over its pattern', () => {
  it('is nothing with nothing on it, whatever is behind the window', () => {
    expect(cpEditorInset(paneWith(''))).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
  });

  it('is the foldability panel with the pills above it, the bar and a tool’s window', () => {
    const panel = `<aside data-diagnostic-hud ${at(20, 117, 374, 300)}></aside>`;
    const bar = `<div data-viewport-toolbar ${at(40, 720, 350, 772)}></div>`;
    const tool = `<section data-tool-hint-window ${at(90, 500, 378, 710)}></section>`;
    expect(cpEditorInset(paneWith(panel + bar))).toEqual({
      top: 250,
      right: 0,
      bottom: 60,
      left: 0,
    });
    expect(cpEditorInset(paneWith(panel + bar + tool))).toEqual({
      top: 250,
      right: 0,
      bottom: 280,
      left: 0,
    });
  });
});
