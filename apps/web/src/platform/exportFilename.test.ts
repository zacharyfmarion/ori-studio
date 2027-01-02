import { describe, expect, it } from 'vitest';
import { exportFilename } from './exportFilename';

const bytesIn = (text: string) => new TextEncoder().encode(text).length;

describe('the name of a file from a title', () => {
  it.each([
    ['Crane', 'Crane.pdf'],
    ['  My Default ', 'My-Default.pdf'],
    ['Crane 1/2: base', 'Crane-1-2-base.pdf'],
    ['Crane-step-07', 'Crane-step-07.pdf'],
    ['box_v2.1', 'box_v2.1.pdf'],
    ['Crane.PDF', 'Crane.PDF'],
  ])('is its words, with a dash between them: %s', (title, name) => {
    expect(exportFilename(title, 'pdf')).toBe(name);
  });

  it.each([
    ['Chinese', '千纸鹤', '千纸鹤.pdf'],
    ['Chinese, past the letters most fonts have', '𠮷野家', '𠮷野家.pdf'],
    ['Japanese', '折り鶴　その2', '折り鶴-その2.pdf'],
    ['Korean', '종이학', '종이학.pdf'],
    ['Russian', 'Журавль', 'Журавль.pdf'],
    ['Arabic', 'طائر الكركي', 'طائر-الكركي.pdf'],
    ['Arabic, with its vowels and digits', 'مَرْكَب ٣', 'مَرْكَب-٣.pdf'],
    ['Hindi', 'कागज़ की नाव', 'कागज़-की-नाव.pdf'.normalize('NFC')],
    ['Spanish', 'Grúa de papel', 'Grúa-de-papel.pdf'],
    ['French', 'L’étoile', 'L-étoile.pdf'],
    ['German', 'Großer Würfel', 'Großer-Würfel.pdf'],
  ])('keeps the letters of %s', (_language, title, name) => {
    expect(exportFilename(title, 'pdf')).toBe(name);
  });

  it('is the same however its accents are typed', () => {
    for (const title of ['Grúa de papel', '종이학', 'طائر'])
      expect(exportFilename(title.normalize('NFD'), 'svg')).toBe(exportFilename(title, 'svg'));
  });

  it('has nothing in it that is not seen', () => {
    expect(exportFilename('\u200fطائر\u200e \u2067الكركي\u2069', 'pdf')).toBe('طائر-الكركي.pdf');
    expect(exportFilename('کاغذ\u200cها', 'pdf')).toBe('کاغذها.pdf');
    expect(exportFilename('Crane ❤\ufe0f', 'pdf')).toBe('Crane.pdf');
    expect(exportFilename('Crane\u0000\n\u200b2', 'pdf')).toBe('Crane-2.pdf');
  });

  it('is no path, and nothing a system keeps for itself', () => {
    expect(exportFilename('../طائر\\千纸鹤', 'pdf')).toBe('..-طائر-千纸鹤.pdf');
    expect(exportFilename('鹤:*?"<>|／＼：鹤', 'pdf')).toBe('鹤-鹤.pdf');
  });

  it('is Untitled where no letter is left', () => {
    for (const title of ['', '   ', '///', '★ ★', '\u200f', '🕊️'])
      expect(exportFilename(title, 'zip'), title).toBe('Untitled.zip');
  });

  it('fits on a disk, and still tells one step from the next', () => {
    for (const letter of ['a', 'ط', '鹤', '𠮷', 'كَ', '鹤 ']) {
      const names = ['07', '08'].map((step) =>
        exportFilename(`${letter.repeat(3000).trim()}-step-${step}`, 'svg')
      );
      expect(names[0], letter).toMatch(/[^-]-step-07\.svg$/);
      expect(names[1], letter).toMatch(/[^-]-step-08\.svg$/);
      for (const name of names) {
        expect(bytesIn(name), letter).toBeLessThanOrEqual(200);
        expect(bytesIn(name), letter).toBeGreaterThan(190);
        // No half of a letter, and no vowel mark left without one.
        expect(name.isWellFormed(), letter).toBe(true);
        expect(name, letter).not.toMatch(/(?:^|-)\p{M}|--/u);
      }
    }
  });
});
