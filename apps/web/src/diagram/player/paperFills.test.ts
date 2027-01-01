import { describe, expect, it } from 'vitest';
import { coloredSide, FINDING_COLORS, withPaperColor, withPaperMarked } from './paperFills';

const { front: found, back: foundBack } = FINDING_COLORS;
const picture = (front: string, back: string) =>
  `<g><path fill="${front}" stroke="${front}" d="M0 0"/><path fill="${back}" d="M1 1"/><rect fill="#444444"/></g>`;

describe('the side of the paper that can have another color', () => {
  it('is the one with the color, where the other is white', () => {
    expect(coloredSide({ front: '#3c7fc4', back: '#ffffff' })).toBe('front');
    expect(coloredSide({ front: '#fdfdfd', back: '#d5402f' })).toBe('back');
  });
});

describe('the paper in a picture', () => {
  const marked = withPaperMarked(picture('#3c7fc4', '#ffffff'), picture(found, foundBack));

  it('says of each face which side it is and how it is lit, and of nothing else', () => {
    expect(marked.match(/data-paper="[^"]*"/g)).toEqual([
      'data-paper="front 100"',
      'data-paper="back 100"',
    ]);
    expect(marked.replace(/ data-paper="[^"]*"/g, '')).toBe(picture('#3c7fc4', '#ffffff'));
  });

  it('takes another color on one of its sides, and so do the seams between its faces', () => {
    const red = withPaperColor(marked, 'front', '#d5402f');
    expect(red).toContain('fill="#d5402f" stroke="#d5402f"');
    expect(red).toContain('fill="#ffffff"');
    expect(red).toContain('fill="#444444"');
  });

  it('stays as dark as it was lit', () => {
    const dim = withPaperMarked('<path fill="#1e3f62"/>', '<path fill="#640064"/>');
    expect(dim).toContain('data-paper="front 50"');
    const [, lit] = /fill="(#[0-9a-f]{6})"/.exec(withPaperColor(dim, 'front', '#ffffff'))!;
    expect(parseInt(lit!.slice(1, 3), 16)).toBeLessThan(0xff);
  });

  it('goes round letters on a sheet as well', () => {
    const letters = (round: string) => `<text fill="#231f20" stroke="${round}">a</text>`;
    const marked = withPaperMarked(letters('#3c7fc4'), letters(found));
    expect(withPaperColor(marked, 'front', '#d5402f')).toContain('fill="#231f20" stroke="#d5402f"');
  });

  it('is not what its author drew in such a color, which stays as it is in both', () => {
    const own = '<path fill="#008080"/><path fill="#ff00ff"/>';
    expect(withPaperMarked(own, own)).toBe(own);
  });

  it('keeps its own colors where the other picture is not the same one', () => {
    const other = '<path fill="#c800c8"/>';
    expect(withPaperMarked(picture('#3c7fc4', '#ffffff'), other)).not.toContain('data-paper');
  });
});
