import { describe, expect, it } from 'vitest';
import { GL_ENUMS } from '@treemaker/origami-simulator/testing';
import { flapOver, shotOf } from './foldMovingPaper.testSupport';
import { FoldVideoDrawingOverPaper } from './foldVideoDrawingOverPaper';
import { foldVideoGl } from './foldVideoGl.testSupport';
import { marksOf } from './foldVideoPaper.fixtures';

const size = { width: 1080, height: 1080 };
const picture = () => ({}) as ImageBitmap;

/** A drawing, seen from so many degrees over the table. */
const placed = (up = 90) => ({ drawing: marksOf(), shot: shotOf(flapOver(), size, { up }) });

function easel() {
  const on = foldVideoGl(size);
  const made = (what: string) => on.calls.get(what) ?? 0;
  return {
    ...on,
    drawing: new FoldVideoDrawingOverPaper(on.gl),
    copied: () => made('texImage2D'),
    textures: () => made('createTexture'),
  };
}

describe('drawing what the Diagram draws of a step', () => {
  it('copies each picture once for as long as it is open, over those that have been closed', () => {
    const { drawing, copied, textures } = easel();
    const [here, there] = [placed(), placed()];
    const [paper, marks, next] = [picture(), picture(), picture()];
    for (let frame = 0; frame < 3; frame += 1) {
      drawing.keep(new Map([[here.drawing, { paper, marks }]]));
      drawing.drawPaper(here, paper, size);
      drawing.drawMarks(here, marks, size, false);
    }
    expect(copied()).toBe(2);
    const made = textures();
    drawing.keep(new Map([[there.drawing, { paper: null, marks: next }]]));
    drawing.drawMarks(there, next, size, false);
    expect(copied()).toBe(3);
    expect(textures()).toBe(made);
  });

  it('leaves word of where its paper is, for what is drawn over it', () => {
    const { drawing, draws } = easel();
    drawing.drawPaper(placed(), picture(), size);
    expect(draws('drawn paper')[0]!.state).toMatchObject({ depthTest: true, depthMask: true });
  });

  it('draws marks light where there is no paper, on a background they would be lost on', () => {
    const { drawing, draws } = easel();
    drawing.drawMarks(placed(), picture(), size, true);
    expect(draws('marks').map(({ uniforms, state }) => [state.depthFunc, uniforms.get('light')]))
      // Behind the paper, and in front of the empty picture.
      .toEqual([
        [GL_ENUMS.GREATER, [0]],
        [GL_ENUMS.LESS, [1]],
      ]);
  });

  it('draws nothing of what is seen from behind', () => {
    const { drawing, log } = easel();
    for (const up of [0, -40]) {
      drawing.drawPaper(placed(up), picture(), size);
      drawing.drawMarks(placed(up), picture(), size, false);
    }
    expect(log).toEqual([]);
  });
});
