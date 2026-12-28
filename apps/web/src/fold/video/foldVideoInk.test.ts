import { expect, it } from 'vitest';
import { foldVideoInkOn, foldVideoLightInk } from './foldVideoInk';

it('writes in dark gray where that reads, and in black or white where it does not', () => {
  expect(foldVideoInkOn('#ffffff')).toEqual({ color: '#383a42', light: false });
  expect(foldVideoInkOn('#f3d9b1')).toEqual({ color: '#383a42', light: false });
  expect(foldVideoInkOn('#8c8c8c')).toEqual({ color: '#000000', light: false });
  expect(foldVideoInkOn('#1b1f27')).toEqual({ color: '#ffffff', light: true });
  expect(foldVideoInkOn('#00ff00')).toEqual({ color: '#383a42', light: false });
});

it('turns dark ink light and light ink dark, and leaves its hue', () => {
  expect(foldVideoLightInk([0, 0, 0])).toEqual([1, 1, 1]);
  expect(foldVideoLightInk([1, 1, 1])).toEqual([0, 0, 0]);
  const light = foldVideoLightInk([0.7, 0.1, 0.1]);
  for (const [k, share] of [0.9, 0.3, 0.3].entries()) expect(light[k]).toBeCloseTo(share, 9);
});
