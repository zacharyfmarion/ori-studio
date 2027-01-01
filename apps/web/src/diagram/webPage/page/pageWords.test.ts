import { describe, expect, it } from 'vitest';
import i18n from '../../../i18n';
import { pageWordsIn } from '../pageWordsIn';
import { fillIn, taggedParts } from './pageWords';

describe('what a page says', () => {
  it('has the names that the page fills in itself', () => {
    const words = pageWordsIn(i18n.t);
    expect(fillIn(words.stepOf, { number: 3, total: 28 })).toBe('Step 3 of 28');
    expect(fillIn(words.stepWords, { number: 3, words: 'Fold {total}' })).toBe(
      'Step 3: Fold {total}'
    );
    expect(fillIn(words.continueFrom, { number: 9 })).toBe('Continue from step 9');
    expect(fillIn(words.folded, { percent: 40 })).toBe('40% folded');
    expect(JSON.stringify(words)).not.toContain('{{');
  });

  it('says which of its words are about something', () => {
    expect(taggedParts('<m>Mountain</m> and <v>valley</v> folds.')).toEqual([
      { tag: 'm', text: 'Mountain' },
      { tag: null, text: ' and ' },
      { tag: 'v', text: 'valley' },
      { tag: null, text: ' folds.' },
    ]);
    expect(taggedParts('No tags')).toEqual([{ tag: null, text: 'No tags' }]);
  });
});
