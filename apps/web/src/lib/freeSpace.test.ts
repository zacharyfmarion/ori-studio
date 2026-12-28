import { describe, expect, it } from 'vitest';
import { freeSpace } from './freeSpace';

const box = (left: number, top: number, right: number, bottom: number) => ({
  left,
  top,
  right,
  bottom,
});

describe('the free part of a pane', () => {
  it('is all of it with nothing over it', () => {
    const pane = box(0, 50, 390, 780);
    expect(freeSpace(pane, [])).toEqual(pane);
    expect(freeSpace(pane, [box(0, 0, 390, 50)])).toEqual(pane);
  });

  it('is below a panel and above a bar on a phone', () => {
    const covers = [box(60, 50, 374, 400), box(40, 720, 350, 772)];
    expect(freeSpace(box(0, 50, 390, 780), covers)).toEqual(box(0, 400, 390, 720));
  });

  it('is beside the panel on a phone on its side', () => {
    const covers = [box(500, 50, 830, 250), box(270, 265, 575, 320)];
    expect(freeSpace(box(0, 50, 844, 330), covers)).toEqual(box(0, 50, 500, 265));
  });

  it('is between what is over it, reaching the pane’s edges where nothing is', () => {
    const covers = [box(100, 0, 400, 100), box(100, 300, 400, 400)];
    expect(freeSpace(box(0, 0, 400, 400), covers)).toEqual(box(0, 100, 400, 300));
  });

  it('is the pane when it is covered whole', () => {
    const pane = box(0, 0, 100, 100);
    expect(freeSpace(pane, [box(-5, -5, 105, 105)])).toEqual(pane);
  });
});
