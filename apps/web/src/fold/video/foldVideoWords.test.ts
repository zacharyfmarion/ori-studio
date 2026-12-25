import { describe, expect, it } from 'vitest';
import type { FoldVideoBox } from './foldVideoLayout';
import { drawFoldVideoWords, setFoldVideoWords, type FoldVideoPen } from './foldVideoWords';

interface Written {
  text: string;
  x: number;
  y: number;
  font: string;
}

/** A canvas whose letters are half as wide as the type is high, and whose Chinese and Japanese ones are as wide. */
function standInPen(): FoldVideoPen & { written: Written[] } {
  const written: Written[] = [];
  const pen: FoldVideoPen & { written: Written[] } = {
    written,
    font: '',
    fillStyle: '',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    measureText: (text) => {
      const size = Number(/([\d.]+)px/.exec(pen.font)?.[1]);
      const widths = Array.from(text, (letter) => (/[\u3000-\u9fff]/u.test(letter) ? 1 : 0.5));
      return { width: size * widths.reduce((sum, width) => sum + width, 0) } as TextMetrics;
    },
    fillText: (text, x, y) => {
      written.push({ text, x, y, font: pen.font });
    },
  };
  return pen;
}

/** The type is 18 px: a line holds 50 letters, or 25 Japanese ones. */
const box: FoldVideoBox = { x: 40, y: 200, width: 450, height: 100 };
const set = (sentence: string, number: number | null = 1) =>
  setFoldVideoWords(standInPen(), number, sentence, box);
const widthOf = (line: string, size: number) => {
  const pen = standInPen();
  pen.font = `${size}px`;
  return pen.measureText(line).width;
};

describe('setFoldVideoWords', () => {
  it('keeps a short sentence on one line', () => {
    const { lines } = set('Fold the top edge down to the bottom edge.');
    expect(lines).toEqual(['Fold the top edge down to the bottom edge.']);
  });

  it('breaks a sentence a word too long into two even lines, not a line and a word', () => {
    const { lines, size } = set('Fold the top edge down to the bottom edge and unfold.');
    expect(lines).toHaveLength(2);
    expect(lines.join(' ')).toBe('Fold the top edge down to the bottom edge and unfold.');
    const [first, second] = lines.map((line) => widthOf(line, size));
    expect(Math.min(first!, second!) / Math.max(first!, second!)).toBeGreaterThan(0.75);
  });

  it('wraps Japanese, which has no spaces, and starts no line with a full stop', () => {
    const sentence = '上のふちを下のふちに合わせて折り、しっかりと折り筋をつけてから元に戻します。';
    const { lines, size } = set(sentence);
    expect(lines).toHaveLength(2);
    expect(lines.join('')).toBe(sentence);
    for (const line of lines) {
      expect(widthOf(line, size)).toBeLessThanOrEqual(box.width);
      expect(line).not.toMatch(/^[、。]/u);
    }
  });

  it('never splits a word to even the lines out', () => {
    const { lines } = set('Falte die Donaudampfschifffahrtsgesellschaftskapitänsmütze zu.');
    expect(lines.join(' ').split(' ')).toEqual([
      'Falte',
      'die',
      'Donaudampfschifffahrtsgesellschaftskapitänsmütze',
      'zu.',
    ]);
  });

  it('shrinks the type a little for a sentence of more than three lines', () => {
    const usual = set('Fold.').size;
    const sentence = Array.from({ length: 29 }, () => 'folds').join(' ');
    const { lines, size } = set(sentence);
    expect(lines).toHaveLength(3);
    expect(lines.join(' ')).toBe(sentence);
    expect(size).toBeLessThan(usual);
    expect(size).toBeGreaterThanOrEqual(usual * 0.8);
  });

  it('cuts the third line of a sentence that is longer still', () => {
    const { lines, size } = set(Array.from({ length: 80 }, () => 'folds').join(' '));
    expect(lines).toHaveLength(3);
    expect(lines[2]).toMatch(/folds?…$/u);
    for (const line of lines) expect(widthOf(line, size)).toBeLessThanOrEqual(box.width);
  });
});

describe('drawFoldVideoWords', () => {
  const drawn = (sentence: string, number: number | null) => {
    const pen = standInPen();
    drawFoldVideoWords(pen, setFoldVideoWords(pen, number, sentence, box), box, '#123456');
    expect(pen.fillStyle).toBe('#123456');
    return pen.written;
  };

  it('writes the number in bold over the sentence, all of it centred in the box', () => {
    const written = drawn('Fold the top edge down to the bottom edge and unfold.', 12);
    expect(written.map(({ text }) => text)).toEqual([
      '12',
      'Fold the top edge down to',
      'the bottom edge and unfold.',
    ]);
    expect(written[0]!.font).toMatch(/^700 /u);
    expect(written[1]!.font).not.toMatch(/^700 /u);
    for (const { x } of written) expect(x).toBe(box.x + box.width / 2);
    const baselines = written.map(({ y }) => y);
    expect(baselines).toEqual([...baselines].sort((a, b) => a - b));
  });

  it('writes no number line for a step without one, and its sentence takes some of the room', () => {
    const [numbered, alone] = [
      drawn('Turn the model over.', 3),
      drawn('Turn the model over.', null),
    ];
    expect(alone.map(({ text }) => text)).toEqual(['Turn the model over.']);
    expect(alone[0]!.y).toBeGreaterThan(numbered[0]!.y);
    expect(alone[0]!.y).toBeLessThan(numbered[1]!.y);
  });

  it('stays in the box with a number and three lines', () => {
    const written = drawn(Array.from({ length: 80 }, () => 'folds').join(' '), 100);
    expect(written).toHaveLength(4);
    for (const { y } of written) {
      expect(y).toBeGreaterThan(box.y);
      // Room under the last line for the tails of its letters.
      expect(y).toBeLessThan(box.y + box.height * 0.95);
    }
  });
});
