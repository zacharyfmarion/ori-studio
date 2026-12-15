import { describe, expect, it } from 'vitest';
import i18n from '../i18n';
import type { FoldTurn3d } from './document/foldSequenceDocument';
import { foldStepSentence } from './stepSentence';
import { turn3dBadge, turn3dLabel, turn3dSentence } from './stepSentenceTurn3d';
import { operationBadge, operationLabel } from './stepWords';

/** A 3D turn's words (`implementation-plans/fold-3d-hold-still.md`, section 8). */
const t = i18n.t.bind(i18n);

const turn = (frontBack: number, leftRight: number, spin: number): FoldTurn3d => ({
  frontBack,
  leftRight,
  spin,
});

describe('a 3D turn’s sentence', () => {
  it('names only the parts that turn, each part’s sign its way', () => {
    expect(turn3dSentence(t, turn(20, 10, 30))).toBe(
      'Rotate: tilt 20° toward the front, 10° toward the right, spin 30° counterclockwise.'
    );
    expect(turn3dSentence(t, turn(-20, -10, -30))).toBe(
      'Rotate: tilt 20° toward the back, 10° toward the left, spin 30° clockwise.'
    );
    expect(turn3dSentence(t, turn(45, 0, 0))).toBe('Rotate: tilt 45° toward the front.');
    expect(turn3dSentence(t, turn(-45, 0, 0))).toBe('Rotate: tilt 45° toward the back.');
    // Left/right alone, by anything but a half turn, is a tilt of its own (section 15).
    expect(turn3dSentence(t, turn(0, 25, 0))).toBe('Rotate: tilt 25° toward the right.');
    expect(turn3dSentence(t, turn(0, -90, 0))).toBe('Rotate: tilt 90° toward the left.');
    expect(turn3dSentence(t, turn(0, 12.5, 30))).toBe(
      'Rotate: tilt 12.5° toward the right, spin 30° counterclockwise.'
    );
    expect(turn3dSentence(t, turn(60, -35.5, 0))).toBe(
      'Rotate: tilt 60° toward the front, 35.5° toward the left.'
    );
  });

  it('has a sentence of its own for every mix of parts and ways', () => {
    const ways = [-1, 0, 1];
    const said = new Set<string>();
    let mixes = 0;
    for (const a of ways)
      for (const b of ways)
        for (const c of ways) {
          // Spin alone is a 2D turn, said below; with no part at all, nothing turns.
          if (a === 0 && b === 0) continue;
          const words = turn3dSentence(t, turn(a * 30, b * 40, c * 50));
          expect(words).toMatch(/^Rotate: /);
          said.add(words);
          mixes++;
        }
    // Every mix but spin alone and nothing at all: 3 × 3 × 3 − 3.
    expect(mixes).toBe(24);
    expect(said.size).toBe(24);
  });

  // About the table's axes (section 15): left/right 180 turns it over side to side, front/back 180 top to
  // bottom, and spin is Rotate, counterclockwise seen from above as it grows.
  it('reads a pure turn as its 2D kin', () => {
    expect(turn3dSentence(t, turn(0, 180, 0))).toBe('Turn over, side to side.');
    expect(turn3dSentence(t, turn(180, 0, 0))).toBe('Turn over, top to bottom.');
    expect(turn3dSentence(t, turn(0, 0, -90))).toBe('Rotate 1/4 turn clockwise.');
    expect(turn3dSentence(t, turn(0, 0, 30))).toBe('Rotate 30° counterclockwise.');
    // Both together turn it over and around: no 2D turn, so its parts.
    expect(turn3dSentence(t, turn(180, 0, 180))).toBe(
      'Rotate: tilt 180° toward the front, spin 180° counterclockwise.'
    );
  });

  it('says angles to a hundredth of a degree, so a part that rounds to 0° is not named', () => {
    expect(turn3dSentence(t, turn(0.004, 30, 0))).toBe('Rotate: tilt 30° toward the right.');
    expect(turn3dSentence(t, turn(0.004, 0, 30))).toBe('Rotate 30° counterclockwise.');
    expect(turn3dSentence(t, turn(179.999, 0.001, 0))).toBe('Turn over, top to bottom.');
    expect(turn3dSentence(t, turn(12.345678, 0, 0))).toBe('Rotate: tilt 12.35° toward the front.');
    expect(turn3dSentence(t, turn(0.001, -0.002, 0.003))).toBe('Rotate slightly.');
  });

  it('is the step’s sentence, label and badge', () => {
    const step = { op: 'turn-3d', turn: turn(20, 0, 0) } as const;
    expect(foldStepSentence(t, step)).toBe('Rotate: tilt 20° toward the front.');
    expect(operationLabel(t, step)).toBe(turn3dLabel(t));
    expect(operationLabel(t, step)).toBe('Rotate in 3D');
    expect(operationBadge(t, step)).toBe(turn3dBadge(t));
    expect(operationBadge(t, step)).toBe('Rotate');
  });
});
