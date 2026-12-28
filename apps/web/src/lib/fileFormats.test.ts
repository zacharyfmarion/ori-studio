import { describe, expect, it } from 'vitest';
import { CREASE_PATTERN_EXTENSIONS, creasePatternFileFormat } from './fileFormats';

describe('creasePatternFileFormat', () => {
  it('reads each format from the extension, whatever its case', () => {
    expect(['a.cp', 'b.FOLD', 'c.ori', 'two.words.orh'].map(creasePatternFileFormat)).toEqual([
      'cp',
      'fold',
      'ori',
      'orh',
    ]);
    for (const extension of CREASE_PATTERN_EXTENSIONS) {
      expect(creasePatternFileFormat(`a.${extension}`)).toBe(extension);
    }
  });

  it('refuses every other file rather than guess', () => {
    for (const name of ['project.osf', 'tree.tmd5', 'photo.png', 'noextension', 'cp', 'a.cp.txt']) {
      expect(creasePatternFileFormat(name), name).toBeNull();
    }
  });
});
