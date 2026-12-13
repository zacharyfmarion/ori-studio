import { describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import { pendingBadge, pendingTag } from './foldSequenceWords';

const t = i18n.t.bind(i18n);

describe('pendingTag', () => {
  it('names where the step being folded goes once committed: never a new branch (D7)', () => {
    expect(pendingTag(t, 'append')).toBe('Next');
    expect(pendingTag(t, 'insert')).toBe('Insert');
    // A step rebuilt in place replaces its own: it is the next step there.
    expect(pendingTag(t, null)).toBe('Next');
    expect(pendingTag(t, 'replace')).toBe('Next');
  });
});

describe('pendingBadge', () => {
  it('says Blocked for a step that cannot be made as asked, or where it is asked, else Preview', () => {
    expect(pendingBadge(t, false)).toBe('Preview');
    expect(pendingBadge(t, true)).toBe('Blocked');
  });
});
