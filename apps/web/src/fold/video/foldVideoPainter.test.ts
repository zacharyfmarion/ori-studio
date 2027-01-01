import { describe, expect, it, vi } from 'vitest';
import { createGlStateMachine, GL_ENUMS } from '@treemaker/origami-simulator/testing';
import { DEFAULT_PAPER_STYLE as style } from '../../lib/paper/paperStyle';
import type { FoldMovingPaper } from '../engine/foldEngineMotionWire';
import type { FoldVideoSize } from './foldVideo';
import {
  atRest,
  flapOver,
  flapsAround,
  shotOf,
  thickFlapOpens,
} from './foldMovingPaper.testSupport';
import { FoldPaperTooDeepError, FoldVideoPainter, type FoldVideoInk } from './foldVideoPainter';

const white: FoldVideoInk = { style, background: '#ffffff' };

const square: FoldVideoSize = { width: 540, height: 540 };

/** A painter on a context that keeps what each picture was drawn with. */
function easel(size = square) {
  const machine = createGlStateMachine(size);
  const canvas = {
    ...size,
    getContext: () => machine.gl,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  } as unknown as OffscreenCanvas;
  const painter = FoldVideoPainter.on(canvas)!;
  const made = (what: string) => machine.calls.get(what) ?? 0;
  return {
    painter,
    machine,
    /** What a picture is made of: its clears, then the draws of paper and of lines. */
    picture(paper: FoldMovingPaper, progress: number, shot = shotOf(paper, size), ink = white) {
      const first = machine.events.length;
      painter.draw(paper, progress, shot, ink);
      const events = machine.events.slice(first);
      return {
        clears: events.flatMap((event) => (event.kind === 'clear' ? [event.clear] : [])),
        draws: events.flatMap((event) => (event.kind === 'draw' ? [event.draw] : [])),
      };
    },
    /** Buffers and textures of the context that nothing has let go of. */
    held: () =>
      made('createBuffer') - made('deleteBuffer') + made('createTexture') - made('deleteTexture'),
  };
}

type Easel = ReturnType<typeof easel>;

/** The triangles a picture is drawn from: each of a paper's orders has its own. */
const meshOf = (on: Easel, paper: FoldMovingPaper, progress: number) =>
  on.picture(paper, progress).draws.find((draw) => draw.elements)!.vertexArray;

describe('drawing a moving paper', () => {
  it('needs a browser that can draw it', () => {
    expect(
      FoldVideoPainter.on({ getContext: () => null } as unknown as OffscreenCanvas)
    ).toBeNull();
  });

  it('draws the ends in their own orders and the way between in its own', () => {
    const on = easel();
    const paper = flapOver();
    const [start, leaving, under, over, landing, goal] = [0, 0.01, 0.1, 0.9, 0.99, 1].map((at) =>
      meshOf(on, paper, at)
    );
    expect(leaving).toBe(start);
    expect(over).toBe(under);
    expect(landing).toBe(goal);
    expect(new Set([start, under, goal]).size).toBe(3);
  });

  it('goes on to the next order where layers part on the way', () => {
    const on = easel();
    const paper = thickFlapOpens();
    const meshes = [0, 0.3, 0.7, 1].map((at) => meshOf(on, paper, at));
    expect(new Set(meshes).size).toBe(4);
    expect(meshOf(on, paper, 0.5)).toBe(meshes[1]);
  });

  it('draws a crease mark only once the paper has it', () => {
    const on = easel();
    const bare = flapOver();
    const marks = Uint32Array.of(0, 1);
    const marked = {
      ...{ ...bare, marks: Float32Array.of(0.1, 0.2, 0.3, 0.4) },
      goal: { ...bare.goal, marks },
    };
    const lines = (paper: FoldMovingPaper, progress: number) =>
      on
        .picture(paper, progress)
        .draws.filter((draw) => draw.uniforms.has('u_halfWidthPx'))
        .reduce((sum, { count }) => sum + count, 0);
    expect(lines(marked, 0)).toBe(lines(bare, 0));
    expect(lines(marked, 0.5)).toBe(lines(bare, 0.5));
    expect(lines(marked, 1)).toBeGreaterThan(lines(bare, 1));
  });

  it('fills the whole canvas with the background first', () => {
    const on = easel({ width: 960, height: 540 });
    const { clears, draws } = on.picture(flapOver(), 0.5);
    expect(clears[0]!.state.clearColor).toEqual([1, 1, 1, 1]);
    expect(clears[0]!.mask & GL_ENUMS.COLOR_BUFFER_BIT).toBeTruthy();
    for (const { state } of draws) expect(state.viewport).toEqual([0, 0, 960, 540]);
    const blue = on.picture(flapOver(), 0.5, undefined, { style, background: '#003366' });
    expect(blue.clears[0]!.state.clearColor).toEqual([0, 0.2, 0.4, 1]);
  });

  it('looks from where the shot says', () => {
    const on = easel();
    const paper = flapOver();
    const shot = { ...shotOf(paper, square, { up: 50, round: 20 }), principal: [12, -30] as const };
    const { uniforms } = on.picture(paper, 0.5, shot).draws[0]!;
    expect(uniforms.get('u_view')).toEqual([true, ...shot.rotation]);
    expect(uniforms.get('u_center')).toEqual([...shot.centre]);
    expect(uniforms.get('u_scale')).toEqual([shot.scale]);
    expect(uniforms.get('u_principal')).toEqual([12, -30]);
    expect(uniforms.get('u_camDist')![0]).toBeCloseTo(3.2 * shot.radius);
    expect(uniforms.get('u_depthRange')![0]).toBeCloseTo(2 * shot.radius);
  });

  describe('the thickness of its lines', () => {
    const thickness = (size: FoldVideoSize, closer?: number) => {
      const lines = easel(size)
        .picture(flapOver(), 0.5, undefined, { ...white, closer })
        .draws.find((draw) => draw.uniforms.has('u_halfWidthPx'))!;
      return (
        (lines.uniforms.get('u_halfWidthPx') as number[])[0]! / Math.min(size.width, size.height)
      );
    };

    it('is for the picture’s size the same in the preview as in the file', () => {
      const inFile = thickness({ width: 1080, height: 1920 });
      expect(inFile).toBeGreaterThan(0);
      expect(thickness({ width: 360, height: 640 })).toBeCloseTo(inFile);
    });

    it('grows with a model that is brought closer, as what is drawn over it does', () => {
      expect(thickness(square, 3)).toBeCloseTo(3 * thickness(square));
    });
  });

  it('draws paper at rest', () => {
    expect(easel().picture(atRest(flapOver()), 1).draws.length).toBeGreaterThan(0);
  });

  it('has nothing left to make once a paper is prepared', () => {
    const on = easel();
    const paper = flapOver();
    on.painter.prepare(paper);
    const held = on.held();
    for (const at of [0, 0.5, 1]) on.picture(paper, at);
    expect(on.held()).toBe(held);
  });

  it('lets go of every paper but the ones to keep, and makes one anew when it is drawn again', () => {
    const on = easel();
    const [kept, other] = [flapOver(), flapsAround()];
    on.painter.prepare(kept);
    const held = on.held();
    on.painter.prepare(other);
    expect(on.held()).toBeGreaterThan(held);
    on.painter.keep([kept]);
    expect(on.held()).toBe(held);
    expect(on.picture(other, 0.5).draws.length).toBeGreaterThan(0);
  });

  it('will not start on paper too deep to draw', () => {
    const on = easel();
    const paper = atRest(flapOver());
    // As if six million pairs of its layers lay on each other.
    const deep = { ...paper, goal: { ...paper.goal, orders: new Uint32Array(12_000_000) } };
    const held = on.held();
    expect(() => on.painter.prepare(deep)).toThrow(FoldPaperTooDeepError);
    expect(on.held()).toBe(held);
    expect(on.picture(paper, 1).draws.length).toBeGreaterThan(0);
  });

  it('says so when the browser has taken the canvas away', () => {
    const on = easel();
    const paper = flapOver();
    on.painter.prepare(paper);
    vi.spyOn(on.machine.gl, 'isContextLost').mockReturnValue(true);
    expect(() => on.picture(paper, 0.5)).toThrow('The WebGL context was lost');
    expect(() => on.painter.clear('#ffffff')).toThrow('The WebGL context was lost');
    expect(() => on.painter.prepare(flapsAround())).toThrow('The WebGL context was lost');
  });
});
