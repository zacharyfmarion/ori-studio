import { describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import type { FoldRefusalBody, FoldTilt, FoldView } from '../engine/foldEngineWire';
import { foldRefusalNotice } from '../tools/refusalNotice';
import {
  repeatAxisName,
  repeatAxisRefusal,
  repeatFailure,
  type RepeatRemedies,
  type RepeatStop,
} from './repeatWords';

const t = i18n.t.bind(i18n);

/** The tool window's words for a refusal, as a valley fold's window shows them. */
function toolWindow(refusal: FoldRefusalBody): { title: string; text: string } {
  return foldRefusalNotice(
    t,
    { refusal, fixes: [] },
    { kind: 'valley', flapNumber: (flap) => flap + 1, flapOf: null, readOnly: false },
    { includeFlaps: () => {}, foldOtherWay: () => {}, pickFlap: () => {}, useLine: () => {} }
  );
}

const BOTH: RepeatRemedies = { otherAxis: true, laterStart: true };

describe("Repeat's refusal words", () => {
  it("says a mirrored fold's refusal of its own picks about the mirror, never with the tool's advice", () => {
    const cases = [
      ['witness_not_in_face', 'Pick inside a layer'],
      ['seed_not_on_moving_side', 'Pick inside a layer'],
      ['free_line_too_short', 'Pick two points farther apart'],
      ['nothing_stays', 'Pick a flap to fold'],
      ['no_root', 'Pick other references'],
      ['no_moving_side', 'Swap the moving side'],
    ] as const;
    for (const [code, toolAdvice] of cases) {
      const refusal = { code } as FoldRefusalBody;
      const words = repeatFailure(t, { code, refusal, op: 'valley' }, BOTH);
      expect(toolWindow(refusal).text).toContain(toolAdvice);
      expect(words).not.toContain(toolAdvice);
      expect(words).toContain('mirrored');
      expect(words).not.toContain(code);
      expect(words.endsWith('Try another axis, or start the range after this operation.')).toBe(
        true
      );
    }
    expect(
      repeatFailure(
        t,
        {
          code: 'witness_not_in_face',
          refusal: { code: 'witness_not_in_face' } as FoldRefusalBody,
        },
        BOTH
      )
    ).toBe(
      'The spot the mirrored fold picks is not inside a layer on the moving side. Try another axis, or start the range after this operation.'
    );
  });

  it("says a mirror that needs flat paper about the mirror, by its code, without the tool's advice to lay the model flat (fold-3d-repeat R12)", () => {
    // A compound fold, an Unfold or a chosen-layers precrease mirrored onto paper that stands up out of flat: refused
    // before folding, with the engine's refusal or by its code alone, and said alike either way.
    const refusal = { code: 'placed_parent', op: 'inside-reverse' } as FoldRefusalBody;
    const tool = toolWindow(refusal);
    expect(tool).toMatchObject({
      title: 'Needs flat paper',
      text: 'Fold or unfold every flap until the model lies flat.',
    });
    const stops: RepeatStop[] = [
      { code: 'placed_parent' },
      { code: 'placed_parent', refusal, op: 'inside-reverse' },
    ];
    for (const stop of stops) {
      const words = repeatFailure(t, stop, BOTH);
      expect(words, JSON.stringify(stop)).toBe(
        'The mirrored operation needs flat paper, and the paper it would fold stands up out of flat. Try another axis, or start the range after this operation.'
      );
      expect(words).not.toContain(tool.text);
      // Under an axis offered disabled: the reason alone, at the operation the repeat stops at.
      expect(repeatAxisRefusal(t, stop, 0), JSON.stringify(stop)).toBe(
        'Stops at operation 1: The mirrored operation needs flat paper, and the paper it would fold stands up out of flat.'
      );
    }
  });

  it("says a 3D fold's refusal of what it marks or picks about the mirror, never with the tool's headline (fold-3d-repeat §5)", () => {
    // The tool's headline speaks of a pick ("Pick again") or of a crease and a flap it marks on screen; a repeat
    // picks nothing and its window marks neither, so the mirror's reason is Repeat's own sentence.
    const cases = [
      [
        'not_in_plane',
        'Pick again',
        'A point the mirrored fold is located from is not on the paper being folded.',
      ],
      [
        'fold_paper_held',
        'This part is still joined',
        'Paper the mirrored fold would move is still joined to paper that stays, along a crease off the mirrored line.',
      ],
      [
        'crease_not_hinge',
        'Not this flap’s crease',
        'The crease the mirrored fold turns about does not join the paper it would move to paper that stays.',
      ],
    ] as const;
    for (const [code, toolTitle, reason] of cases) {
      const refusal = { code } as FoldRefusalBody;
      const tool = toolWindow(refusal);
      expect(tool.title).toBe(toolTitle);
      const words = repeatFailure(t, { code, refusal, op: 'valley' }, BOTH);
      expect(words).toBe(`${reason} Try another axis, or start the range after this operation.`);
      expect(words).not.toContain(tool.title);
      expect(words).not.toContain(tool.text);
      // Under an axis offered disabled: the reason alone, at the operation the repeat stops at.
      expect(repeatAxisRefusal(t, { code, refusal, op: 'precrease' }, 0)).toBe(
        `Stops at operation 1: ${reason}`
      );
    }
  });

  it("keeps the tool window's words where they are a reason alone", () => {
    const refusal = { code: 'layer_order' } as FoldRefusalBody;
    expect(repeatFailure(t, { code: 'layer_order', refusal, op: 'valley' }, BOTH)).toBe(
      `${toolWindow(refusal).text} Try another axis, or start the range after this operation.`
    );
  });

  it("says the rest by the tool window's headline, without the tool's advice", () => {
    const refusal = { code: 'reverse_tip_not_free', blocking: [1], faces: [2] } as FoldRefusalBody;
    const words = repeatFailure(t, { code: refusal.code, refusal, op: 'inside-reverse' }, BOTH);
    expect(words).toBe(
      'Layers are in the way. Try another axis, or start the range after this operation.'
    );
    expect(words).not.toContain('Include their flaps');
  });

  it('adds no second stop to a headline that asks a question', () => {
    const refusal = { code: 'fan_stayer_detached' } as FoldRefusalBody;
    expect(repeatFailure(t, { code: refusal.code, refusal, op: 'swivel' }, BOTH)).toBe(
      'Which paper stays? Try another axis, or start the range after this operation.'
    );
  });

  it('says a closure that takes more flaps without numbering flaps no chip shows', () => {
    const refusal = { code: 'closure_adds_flaps', added: [2] } as FoldRefusalBody;
    const words = repeatFailure(t, { code: refusal.code, refusal });
    expect(words).toBe(
      'Folding the mirrored layers would move other flaps too. Fold the other side with the tools instead.'
    );
    expect(words).not.toContain('flap 3');
  });

  it('advises only what the bar can change: another axis, a later start, else the tools', () => {
    const refusal = { code: 'layer_order' } as FoldRefusalBody;
    const advice = (remedies: RepeatRemedies) =>
      repeatFailure(t, { code: 'layer_order', refusal }, remedies).slice(
        toolWindow(refusal).text.length + 1
      );
    expect(advice({ otherAxis: true, laterStart: true })).toBe(
      'Try another axis, or start the range after this operation.'
    );
    expect(advice({ otherAxis: true, laterStart: false })).toBe(
      'Try another axis, or fold the other side with the tools.'
    );
    expect(advice({ otherAxis: false, laterStart: true })).toBe(
      'Start the range after this operation, or fold the other side with the tools.'
    );
    expect(advice({ otherAxis: false, laterStart: false })).toBe(
      'Fold the other side with the tools instead.'
    );
    // Nothing advises showing the steps individually: that changes how a repeat is saved, not whether it folds.
    expect(advice(BOTH)).not.toMatch(/individual/i);
  });

  it('says a refusal it was not handed no code at all', () => {
    const words = repeatFailure(t, { code: 'layer_order' });
    expect(words).not.toContain('layer_order');
    expect(words).toBe(
      'The mirrored operation cannot be folded. No steps were added. Fold the other side with the tools instead.'
    );
  });

  it("keeps Repeat's own reasons in its own words, advising where they did not", () => {
    expect(repeatFailure(t, { code: 'repeat_limit' }, BOTH)).toBe(
      'This repeat exceeds the search limit. Try a shorter range.'
    );
    expect(repeatFailure(t, { code: 'repeat_order' }, BOTH)).toBe(
      'The original layer relationships cannot be preserved on the other side. Try another axis, or start the range after this operation.'
    );
  });

  it.each([null, { flipped: false, rotation: 0 }])(
    'names a symmetry axis by where it runs on the paper, as the crease pattern shows it, whichever way its normal points (view %j)',
    (view) => {
      const s = Math.SQRT1_2;
      const name = (n: [number, number]) => repeatAxisName(t, { n, d: 0.5 }, view);
      expect(name([1, 0])).toBe('Center line, top to bottom');
      expect(name([-1, 0])).toBe('Center line, top to bottom');
      expect(name([0, 1])).toBe('Center line, left to right');
      expect(name([0, -1])).toBe('Center line, left to right');
      // y up, as the crease pattern pane shows the sheet: the line y = x runs from the bottom left corner to the top right.
      expect(name([s, -s])).toBe('Diagonal, bottom left to top right');
      expect(name([-s, s])).toBe('Diagonal, bottom left to top right');
      expect(name([s, s])).toBe('Diagonal, top left to bottom right');
      // Any other, by its angle from the horizontal.
      expect(name([-Math.sin(Math.PI / 6), Math.cos(Math.PI / 6)])).toBe(
        'Line through the center at 30°'
      );
    }
  );

  it('names a symmetry axis as the folded pane shows it, through the view of the step on screen', () => {
    const s = Math.SQRT1_2;
    const named = (view: { flipped: boolean; rotation: number }) =>
      [
        [1, 0],
        [0, 1],
        [-s, s],
        [s, s],
        [-Math.sin(Math.PI / 6), Math.cos(Math.PI / 6)],
      ].map((n) => repeatAxisName(t, { n: n as [number, number], d: 0.5 }, view));
    // Turned over, left to right: the diagonals trade names, the center lines keep theirs.
    expect(named({ flipped: true, rotation: 0 })).toEqual([
      'Center line, top to bottom',
      'Center line, left to right',
      'Diagonal, top left to bottom right',
      'Diagonal, bottom left to top right',
      'Line through the center at 150°',
    ]);
    // Rotated a quarter turn, either way: the center lines trade names, and so do the diagonals.
    for (const rotation of [Math.PI / 2, -Math.PI / 2])
      expect(named({ flipped: false, rotation })).toEqual([
        'Center line, left to right',
        'Center line, top to bottom',
        'Diagonal, top left to bottom right',
        'Diagonal, bottom left to top right',
        'Line through the center at 120°',
      ]);
    // An eighth of a turn: the diagonals run as the center lines did.
    expect(named({ flipped: false, rotation: Math.PI / 4 }).slice(2, 4)).toEqual([
      'Center line, top to bottom',
      'Center line, left to right',
    ]);
  });

  describe('through a 3D turn, as its home camera shows the model (fold-3d-hold-still §8)', () => {
    const s = Math.SQRT1_2;
    const AXES: [number, number][] = [
      [1, 0],
      [0, 1],
      [-s, s],
      [s, s],
      [-Math.sin(Math.PI / 6), Math.cos(Math.PI / 6)],
    ];
    const named = (view: FoldView | null) =>
      AXES.map((n) => repeatAxisName(t, { n, d: 0.5 }, view));
    /** A turn about the line of sight at rest, counterclockwise: a left/right turn's tilt. */
    const aboutSight = (radians: number): FoldTilt => [
      [Math.cos(radians), -Math.sin(radians), 0],
      [Math.sin(radians), Math.cos(radians), 0],
      [0, 0, 1],
    ];
    /** A front/back turn's tilt, about the sheet's x. */
    const frontBack = (degrees: number): FoldTilt => {
      const a = (degrees * Math.PI) / 180;
      return [
        [1, 0, 0],
        [0, Math.cos(a), -Math.sin(a)],
        [0, Math.sin(a), Math.cos(a)],
      ];
    };

    it('names a turn about the line of sight as the same rotation of the view', () => {
      expect(named({ flipped: false, rotation: 0, tilt: aboutSight(Math.PI / 2) })).toEqual([
        'Center line, left to right',
        'Center line, top to bottom',
        'Diagonal, top left to bottom right',
        'Diagonal, bottom left to top right',
        'Line through the center at 120°',
      ]);
      for (const degrees of [90, -90, 45, 30, 135]) {
        const a = (degrees * Math.PI) / 180;
        expect(named({ flipped: false, rotation: 0, tilt: aboutSight(a) })).toEqual(
          named({ flipped: false, rotation: a })
        );
        // Turned over, the camera sees the turn from below: the rotation the other way.
        expect(named({ flipped: true, rotation: 0, tilt: aboutSight(a) })).toEqual(
          named({ flipped: true, rotation: -a })
        );
      }
    });

    it('names a line tipped toward the eye by the way it runs on screen', () => {
      // Tipped front/back 60°, the sheet's up-and-down shows at half its length: its diagonals run flatter.
      expect(named({ flipped: false, rotation: 0, tilt: frontBack(60) })).toEqual([
        'Center line, top to bottom',
        'Center line, left to right',
        'Line through the center at 27°',
        'Line through the center at 153°',
        'Line through the center at 16°',
      ]);
    });

    it('names a sheet seen edge on as the crease pattern shows it, so no two axes share a name', () => {
      for (const flipped of [false, true])
        expect(named({ flipped, rotation: 0.4, tilt: frontBack(90) })).toEqual(named(null));
    });

    it('names an untilted view as it always did', () => {
      // The way a line runs before 3D turns: mirrored x ↦ −x when turned over, then rotated.
      const before = (n: [number, number], view: FoldView) => {
        const x = view.flipped ? n[1] : -n[1];
        const [cos, sin] = [Math.cos(view.rotation), Math.sin(view.rotation)];
        const [dx, dy] = [cos * x - sin * n[0], sin * x + cos * n[0]];
        return repeatAxisName(t, { n: [dy, -dx], d: 0.5 }, null);
      };
      for (const flipped of [false, true])
        for (let r = -12; r <= 12; r++)
          for (let k = 0; k < 24; k++) {
            const view = { flipped, rotation: (r * Math.PI) / 12 + 0.1 * (r % 2) };
            const n: [number, number] = [
              Math.cos((k * Math.PI) / 24),
              Math.sin((k * Math.PI) / 24),
            ];
            expect(repeatAxisName(t, { n, d: 0.5 }, view)).toBe(before(n, view));
          }
    });
  });

  it("says a sink's refusal by the sink tool's headline", () => {
    const refusal = { code: 'no_order' } as FoldRefusalBody;
    expect(repeatFailure(t, { code: 'no_order', refusal, op: 'unsink' })).toBe(
      'The point cannot come back out here. Fold the other side with the tools instead.'
    );
  });
});
