/**
 * A graphics card for the tests of a video's passes: the simulator's stand-in,
 * with the calls these make and the painter does not.
 */
import {
  createGlStateMachine,
  GL_ENUMS,
  type GlDraw,
  type GlStateMachine,
} from '@treemaker/origami-simulator/testing';
import type { FoldVideoSize } from './foldVideo';

export interface FoldVideoGl extends GlStateMachine {
  /** What was done to the picture, in order: cleared, copied, and drawn on with this and that. */
  readonly log: readonly string[];
  /** The draws with one thing. */
  draws(what: string): readonly GlDraw[];
}

/** What each program draws, told by a uniform that none of those after it has. */
const DRAWN = [
  ['u_view', 'paper'],
  ['toOutline', 'outline'],
  ['light', 'marks'],
  ['corners', 'drawn paper'],
  ['shown', 'the picture before'],
] as const;

const nameOf = ({ uniforms }: GlDraw) =>
  DRAWN.find(([uniform]) => uniforms.has(uniform))?.[1] ?? 'something else';

export function foldVideoGl(size: FoldVideoSize): FoldVideoGl {
  const log: string[] = [];
  /** The paper alone takes many draws. */
  const note = (what: string) => {
    if (log.at(-1) !== what) log.push(what);
  };
  const machine = createGlStateMachine({
    ...size,
    onDraw: (draw) => note(nameOf(draw)),
    onClear: ({ mask }) => {
      if (mask & GL_ENUMS.COLOR_BUFFER_BIT) note('cleared');
    },
  });
  const { gl, events } = machine;
  Object.assign(gl, {
    uniform3fv: gl.uniform1fv,
    uniform4fv: gl.uniform1fv,
    generateMipmap: () => undefined,
    createRenderbuffer: () => ({}),
    copyTexImage2D: () => note('copied'),
  });
  return {
    ...machine,
    log,
    draws: (what) =>
      events.flatMap((event) =>
        event.kind === 'draw' && nameOf(event.draw) === what ? [event.draw] : []
      ),
  };
}
