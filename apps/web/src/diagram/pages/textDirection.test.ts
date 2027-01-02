import { describe, expect, it } from 'vitest';
import {
  embeddingLevels,
  hasRightToLeft,
  linesAcrossMm,
  lineLeftMm,
  readsRightToLeft,
  rightToLeftRun,
  visualOrder,
} from './textDirection';

describe('which way a text reads', () => {
  it('reads as its first letter does, whatever digits and signs come before it', () => {
    expect(readsRightToLeft('اطوِ A على B')).toBe(true);
    expect(readsRightToLeft('4. (اطوِ)')).toBe(true);
    expect(readsRightToLeft('Fold الزاوية up')).toBe(false);
    expect(readsRightToLeft('Fold up, 1–3.')).toBe(false);
    expect(readsRightToLeft('')).toBe(false);
  });

  it('asks nothing more of a text with no letter that reads from right to left', () => {
    expect(hasRightToLeft('Fold up, 1–3. 将底角 アイ 아래 Αα Жж')).toBe(false);
    expect(hasRightToLeft('Fold الزاوية up')).toBe(true);
    expect(hasRightToLeft('שלום')).toBe(true);
  });
});

describe('the order runs stand in', () => {
  /** The words of a line in the order they stand, each a run of its own. */
  const stand = (words: readonly string[], rightToLeft: boolean) => {
    const levels = embeddingLevels(words.join(''), rightToLeft);
    let at = 0;
    const own = words.map((word) => {
      const level = levels[at]!;
      at += word.length;
      return level;
    });
    return visualOrder(own).map((index) => words[index]);
  };

  it('is the text’s own from left to right, and turned round from right to left', () => {
    expect(stand(['Fold', ' ', 'up'], false)).toEqual(['Fold', ' ', 'up']);
    expect(stand(['اطوِ', ' ', 'إلى'], true)).toEqual(['إلى', ' ', 'اطوِ']);
  });

  it('keeps Latin words and digits from left to right among Arabic ones', () => {
    expect(stand(['اطوِ ', 'A', ' ', 'B', ' معًا'], true)).toEqual([' معًا', 'A', ' ', 'B', 'اطوِ ']);
    expect(stand(['من ', '15', ' إلى'], true)).toEqual([' إلى', '15', 'من ']);
  });

  it('turns round only the Arabic words of a line that reads from left to right', () => {
    expect(stand(['Fold ', 'هذا', ' ', 'الركن', ' up'], false)).toEqual([
      'Fold ',
      'الركن',
      ' ',
      'هذا',
      ' up',
    ]);
  });
});

describe('a line in its room', () => {
  const lines = [
    { rtl: true as const, widthMm: 30 },
    { rtl: true as const, widthMm: 12 },
  ];

  it('starts at the room’s left, or at its right where it reads from there', () => {
    expect(lineLeftMm({ widthMm: 30 }, 5, 40)).toBe(5);
    expect(lineLeftMm(lines[0]!, 5, 40)).toBe(15);
    expect(lineLeftMm(lines[1]!, 5, 40)).toBe(33);
  });

  it('takes the room from its leftmost end to its rightmost', () => {
    expect(linesAcrossMm(lines, 5, 40)).toEqual({ x: 15, w: 30 });
    expect(linesAcrossMm([{ widthMm: 30 }, { widthMm: 12 }], 5, 40)).toEqual({ x: 5, w: 30 });
    // Lines of both kinds stand at both ends.
    expect(linesAcrossMm([{ widthMm: 12 }, lines[1]!], 5, 40)).toEqual({ x: 5, w: 40 });
    expect(linesAcrossMm([], 5, 40)).toEqual({ x: 5, w: 0 });
  });

  it('says which way a run goes with marks that draw nothing', () => {
    expect(rightToLeftRun('كوب')).toBe('\u202bكوب\u202c');
  });
});
