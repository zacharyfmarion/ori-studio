import { expect, it } from 'vitest';
import { foldVideoInkOn } from './foldVideoInk';

it('writes in dark gray where that reads, and in black or white where it does not', () => {
  expect(foldVideoInkOn('#ffffff')).toEqual({ color: '#383a42', light: false });
  expect(foldVideoInkOn('#f3d9b1')).toEqual({ color: '#383a42', light: false });
  expect(foldVideoInkOn('#8c8c8c')).toEqual({ color: '#000000', light: false });
  expect(foldVideoInkOn('#1b1f27')).toEqual({ color: '#ffffff', light: true });
  expect(foldVideoInkOn('#00ff00')).toEqual({ color: '#383a42', light: false });
});
