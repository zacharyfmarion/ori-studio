import { describe, expect, it } from 'vitest';
import {
  autoShadePaint,
  colorsApart,
  MAX_PICKED_OPACITY,
  pickedShadePaint,
  shadedColor,
  shadePaint,
} from './shadeColor';

describe('a shade’s Auto colour', () => {
  it('is the lightest black that tones the paper plainly, past its other face where the faces differ', () => {
    // The Diagram preset: white, and a grey back a light shade of white would be taken for.
    expect(autoShadePaint({ front: '#ffffff', back: '#b3b3b3' })).toEqual({
      color: '#000000',
      opacity: 0.45,
    });
    // The pale lavender of the request: a quarter black, as it was shaded by hand.
    expect(autoShadePaint({ front: '#ada9bd', back: '#ada9bd' })).toEqual({
      color: '#000000',
      opacity: 0.25,
    });
    // White both sides, and the Default preset's yellow over a pale grey: a fifth.
    expect(autoShadePaint({ front: '#ffffff', back: '#ffffff' })).toEqual({
      color: '#000000',
      opacity: 0.2,
    });
    expect(autoShadePaint({ front: '#ffff32', back: '#e9e9e9' })).toEqual({
      color: '#000000',
      opacity: 0.2,
    });
  });

  it('lightens dark paper, which black would hide the lines on', () => {
    expect(autoShadePaint({ front: '#1f2a44', back: '#1f2a44' }).color).toBe('#ffffff');
    // Black on one side and white on the other: no one strength serves both, so the front's.
    expect(autoShadePaint({ front: '#000000', back: '#ffffff' }).color).toBe('#ffffff');
  });

  it('is Auto wherever a shade has no colour of its own', () => {
    const paper = { front: '#ada9bd', back: '#ada9bd' };
    expect(shadePaint(undefined, paper)).toEqual(autoShadePaint(paper));
    expect(shadePaint('#ccccff', paper)).toEqual(pickedShadePaint('#ccccff'));
  });
});

describe('a picked shade colour', () => {
  it('is laid as a highlighter is: exactly the colour on white, by the least ink that makes it', () => {
    expect(pickedShadePaint('#ccccff')).toEqual({ color: '#0000ff', opacity: 0.2 });
    expect(shadedColor('#ffffff', pickedShadePaint('#ccccff'))).toBe('#ccccff');
    // A grey is a black.
    expect(pickedShadePaint('#808080')).toEqual({ color: '#000000', opacity: 0.498 });
    expect(shadedColor('#ffffff', pickedShadePaint('#808080'))).toBe('#808080');
  });

  it('never hides what it lies on, and tones nothing in white', () => {
    expect(pickedShadePaint('#000000')).toEqual({ color: '#000000', opacity: MAX_PICKED_OPACITY });
    expect(shadedColor('#ffffff', pickedShadePaint('#000000'))).toBe('#333333');
    expect(pickedShadePaint('#ffffff').opacity).toBe(0);
  });
});

describe('how far apart two colours look', () => {
  it('is nothing for one and the same, 100 for black and white, and as much for a hue as for a tone', () => {
    expect(colorsApart('#0033cc', '#0033CC')).toBe(0);
    expect(colorsApart('#000000', '#ffffff')).toBeCloseTo(100, 1);
    // A dark grey is nearer black than the darkest blue is.
    expect(colorsApart('#000000', '#222222')).toBeLessThan(15);
    expect(colorsApart('#000000', '#000080')).toBeGreaterThan(50);
  });
});
