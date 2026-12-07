import { describe, expect, it } from 'vitest';
import { valleyAt } from '../document/foldSequence.fixtures';
import type { FoldOp } from '../document/foldSequenceDocument';
import { needsUpRetry, withFoldUp } from './needsUpRetry';
import type { FoldRefused } from './refusalNotice';

const refused = (code: string): FoldRefused => ({
  refusal: { code } as FoldRefused['refusal'],
  fixes: [],
});
const ONTO: FoldOp = { ...valleyAt(0.5), angle: 180, on: [0.25, 0.5] };

describe('needsUpRetry', () => {
  it('sends the side the first pick saw for a valley or mountain refused for want of up', () => {
    expect(needsUpRetry(ONTO, refused('needs_up'), 'front')).toBe('front');
    expect(needsUpRetry({ ...ONTO, kind: 'mountain' }, refused('needs_up'), 'back')).toBe('back');
  });

  it('retries nothing else: another refusal, an op that says its up or names no face, or no side seen', () => {
    expect(needsUpRetry(ONTO, null, 'front')).toBeNull();
    expect(needsUpRetry(ONTO, refused('fold_paper_held'), 'front')).toBeNull();
    expect(needsUpRetry({ ...ONTO, up: 'back' }, refused('needs_up'), 'front')).toBeNull();
    expect(needsUpRetry(valleyAt(0.5), refused('needs_up'), 'front')).toBeNull();
    expect(needsUpRetry(ONTO, refused('needs_up'), undefined)).toBeNull();
    expect(
      needsUpRetry({ kind: 'turn', axis: 'vertical' }, refused('needs_up'), 'front')
    ).toBeNull();
  });

  it('sets up on a valley or mountain only', () => {
    expect(withFoldUp(ONTO, 'back')).toEqual({ ...ONTO, up: 'back' });
    const turn: FoldOp = { kind: 'turn', axis: 'vertical' };
    expect(withFoldUp(turn, 'back')).toBe(turn);
  });
});
