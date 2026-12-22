import { describe, expect, it } from 'vitest';
import { cpAuxLineView } from './useCpAuxLineView';

describe('cpAuxLineView', () => {
  it('draws aux lines at three quarters of Line width until the width is set', () => {
    expect(cpAuxLineView(null, true, 1)).toEqual({ widthMul: 0.75, visible: true });
    expect(cpAuxLineView(null, true, 4)).toEqual({ widthMul: 0.75, visible: true });
  });

  it('turns a set width into a share of Line width', () => {
    expect(cpAuxLineView(0.5, true, 2)).toEqual({ widthMul: 0.25, visible: true });
    expect(cpAuxLineView(3, false, 2)).toEqual({ widthMul: 1.5, visible: false });
  });
});
