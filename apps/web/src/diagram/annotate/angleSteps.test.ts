import { describe, expect, it } from 'vitest';
import type { ScenePoint } from '../../lib/paper/paperScene';
import { face, line, SQUARE } from '../../lib/paper/paperScene.fixtures';
import {
  DEFAULT_DIAGRAM_STYLE,
  type DiagramCpRender,
  type DiagramStep,
} from '../document/diagramDocument';
import type { SnapContext } from './annotateSnap';
import { ANNOTATION_KINDS, type PicturePoint } from './annotationModel';
import { paperTurnOf, steppedEnd, takesAngleSteps } from './angleSteps';
import { annotation, FLAT, IN_3D, NO_ASSETS, sceneStep, uploadStep } from './pictureSnap.fixtures';

const crease = (a: ScenePoint, b: ScenePoint) => line('diagram-valley', a, b);

/** The way from `from` to `to`, in degrees clockwise from the page's +x. */
function wayOf(from: PicturePoint, to: PicturePoint): number {
  return (Math.atan2(to[1] - from[1], to[0] - from[0]) * 180) / Math.PI;
}

function context(step: DiagramStep, overrides: Partial<SnapContext> = {}): SnapContext {
  return {
    step,
    assets: NO_ASSETS,
    annotations: step.annotations,
    enabled: true,
    radius: 0.05,
    style: DEFAULT_DIAGRAM_STYLE,
    ...overrides,
  };
}

describe('takesAngleSteps', () => {
  it('holds every line to the steps, and nothing else', () => {
    expect(ANNOTATION_KINDS.filter(takesAngleSteps)).toEqual([
      'valley-line',
      'mountain-line',
      'hidden-line',
      'uncreased-line',
      'solid-line',
    ]);
  });
});

describe('paperTurnOf', () => {
  const turned = (render: DiagramCpRender) => paperTurnOf(sceneStep([face([SQUARE])], render));

  it('is a crease pattern’s or a flat fold’s turn, from either side', () => {
    expect(turned({ mode: 'crease-pattern', rotationDeg: 10 })).toBe(10);
    expect(
      turned({ mode: 'crease-pattern', rotationDeg: 33, side: 'back', flipCreases: true })
    ).toBe(33);
    const flat = { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 } as const;
    expect(turned({ ...flat, rotationDeg: 315 })).toBe(315);
    expect(turned({ ...flat, side: 'back', rotationDeg: 12.5 })).toBe(12.5);
  });

  it('is the page’s where the picture has no paper to read it from', () => {
    expect(turned(IN_3D)).toBe(0);
    const perspective = {
      ...FLAT,
      rotationDeg: 30,
      spread: { kind: 'connected', version: 1, amount: 0.3 },
      presentation: { kind: 'perspective' },
    } as never;
    expect(turned(perspective)).toBe(0);
    expect(paperTurnOf(uploadStep().step)).toBe(0);
  });
});

describe('steppedEnd', () => {
  it('lands where a 45° step from a corner meets a crease, exactly', () => {
    const step = sceneStep([face([SQUARE]), crease([50, 0], [50, 100])]);
    const end = steppedEnd(context(step, { radius: 0.1 }), [0, 1], [0.48, 0.55], { free: false });
    expect(end.way).toBe('step');
    expect(end.target).toEqual({ at: end.at, kind: 'crossing' });
    expect(end.at[0]).toBeCloseTo(0.5, 12);
    expect(end.at[1]).toBeCloseTo(0.5, 12);
  });

  it('runs up a paper’s side, and with nothing near on it stays where the pointer is along it', () => {
    const step = sceneStep([face([SQUARE])]);
    const end = steppedEnd(context(step), [0, 1], [0.02, 0.5], { free: false });
    expect(end.target).toBeNull();
    expect(end.way).toBe('step');
    expect(end.at[0]).toBeCloseTo(0, 12);
    expect(end.at[1]).toBeCloseTo(0.5, 12);
  });

  it('turns its steps with the step: from a picture turned 10°, straight up is 280°', () => {
    const step = sceneStep([face([SQUARE])], { mode: 'crease-pattern', rotationDeg: 10 });
    const end = steppedEnd(context(step), [0.5, 0.5], [0.5, 0], { free: false });
    // On the top side, where the way at 280° meets it.
    expect(end.target?.kind).toBe('crossing');
    expect(end.at[1]).toBeCloseTo(0, 12);
    expect(wayOf([0.5, 0.5], end.at)).toBeCloseTo(-80, 9);
  });

  it('runs straight on along a crease at no step, and lands where it meets the paper’s edge', () => {
    // From (0.2, 1) to (0.4, 0.6): 63.4° up from across, 4.1° off the nearest step.
    const step = sceneStep([face([SQUARE]), crease([20, 100], [40, 60])]);
    const end = steppedEnd(context(step), [0.4, 0.6], [0.69, 0.03], { free: false });
    expect(end.way).toBe('straight-on');
    expect(end.target?.kind).toBe('crossing');
    expect(end.at[0]).toBeCloseTo(0.7, 12);
    expect(end.at[1]).toBeCloseTo(0, 12);
  });

  it('keeps the way and lands on nothing with ⌘ held, or the switch off', () => {
    const step = sceneStep([face([SQUARE]), crease([20, 100], [40, 60])]);
    for (const [overrides, free] of [
      [{}, true],
      [{ enabled: false }, false],
    ] as const) {
      const end = steppedEnd(context(step, overrides), [0.4, 0.6], [0.69, 0.03], { free });
      expect(end.target).toBeNull();
      expect(end.way).toBe('straight-on');
      expect(wayOf([0.4, 0.6], end.at)).toBeCloseTo(wayOf([0.2, 1], [0.4, 0.6]), 9);
      // The pointer's distance along the crease's way, not the edge it would have landed on.
      expect(end.at[1]).toBeGreaterThan(0.02);
    }
  });

  it('takes a step, not a crease, where the pointer is nearer the step', () => {
    const step = sceneStep([face([SQUARE]), crease([20, 100], [40, 60])]);
    // 68° up from across: nearer the 67.5° step than the crease's 63.4°.
    const end = steppedEnd(context(step, { enabled: false }), [0.4, 0.6], [0.5, 0.35], {
      free: false,
    });
    expect(end.way).toBe('step');
    expect(wayOf([0.4, 0.6], end.at)).toBeCloseTo(-67.5, 9);
  });

  it('follows a crease within 1° of a step exactly, so it runs on along it', () => {
    // 22.7° down from across: within 1° of the 22.5° step, which it replaces.
    const off = Math.tan((22.7 * Math.PI) / 180) * 50;
    const step = sceneStep([face([SQUARE]), crease([0, 20], [50, 20 + off])]);
    const end = steppedEnd(context(step, { enabled: false }), [0, 0.2], [0.8, 0.53], {
      free: false,
    });
    expect(end.way).toBe('step');
    expect(wayOf([0, 0.2], end.at)).toBeCloseTo(22.7, 6);
  });

  it('lands on a line drawn on the picture, crossing it', () => {
    const drawn = annotation({ id: 'drawn', kind: 'valley-line', from: [0.6, 0], to: [0.6, 1] });
    const step = { ...sceneStep([face([SQUARE])]), annotations: [drawn] };
    const end = steppedEnd(context(step), [0, 0.5], [0.58, 0.51], { free: false });
    expect(end).toEqual({
      at: [0.6, 0.5],
      target: { at: [0.6, 0.5], kind: 'crossing' },
      way: 'step',
    });
  });

  it('lands on a point lying on the way, a line drawn on along it ending there', () => {
    const drawn = annotation({
      id: 'drawn',
      kind: 'valley-line',
      from: [0.2, 0.5],
      to: [0.6, 0.5],
    });
    const step = { ...sceneStep([face([SQUARE])]), annotations: [drawn] };
    const end = steppedEnd(context(step), [0, 0.5], [0.57, 0.53], { free: false });
    expect(end).toEqual({
      at: [0.6, 0.5],
      target: { at: [0.6, 0.5], kind: 'annotation' },
      way: 'step',
    });
  });

  it('lengthens a line along itself when Select drags its end, never landing on itself', () => {
    // 26.6° down from across: 4.1° off the nearest step.
    const own = annotation({ id: 'own', kind: 'solid-line', from: [0.2, 0.2], to: [0.3, 0.25] });
    const step = { ...sceneStep([face([SQUARE])]), annotations: [own] };
    const end = steppedEnd(context(step), own.from, [0.5, 0.36], {
      free: false,
      ignore: own.id,
      own: own.to,
    });
    expect(end.way).toBe('straight-on');
    expect(end.target).toBeNull();
    expect(wayOf(own.from, end.at)).toBeCloseTo(wayOf(own.from, own.to), 9);
  });

  it('puts the end where the pointer is when it has not moved off the start', () => {
    const step = sceneStep([face([SQUARE])]);
    expect(steppedEnd(context(step), [0.3, 0.3], [0.3, 0.3], { free: false })).toEqual({
      at: [0.3, 0.3],
      target: null,
      way: 'step',
    });
  });
});
