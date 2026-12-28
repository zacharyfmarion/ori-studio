import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PAPER_STYLE as style } from '../../lib/paper/paperStyle';
import { flapOver, shotOf } from './foldMovingPaper.testSupport';
import type { FoldVideoFrame, FoldVideoLayer } from './foldVideoFilm';
import { foldVideoGl, type FoldVideoGl } from './foldVideoGl.testSupport';
import { marksOf, windowOf } from './foldVideoPaper.fixtures';
import { FoldVideoSurface } from './foldVideoSurface';

const size = { width: 540, height: 540 };

let on: FoldVideoGl;

/** A canvas in the background: the video's own, and those that words and patterns are set on. */
class StandInCanvas {
  constructor(
    public width: number,
    public height: number
  ) {}

  getContext(kind: string) {
    return kind === 'webgl2' ? on.gl : { canvas: this };
  }

  addEventListener() {}
}

beforeEach(() => {
  on = foldVideoGl(size);
  vi.stubGlobal('OffscreenCanvas', StandInCanvas);
});
afterEach(() => vi.unstubAllGlobals());

const film = flapOver();
const shot = shotOf(film, size);
const paper = { paper: film, progress: 0, shot, style };
const window = { window: windowOf({ edge: 'whole' }), shot };
const [marked, drawn] = [marksOf(), marksOf({ paper: {} as ImageBitmap })];
const drawings = new Map([marked, drawn].map((one) => [one, one] as const));
const marks = { drawing: marked, paper: false, marks: true, shot };
const drawing = { drawing: drawn, paper: true, marks: true, shot };

function draw(...layers: Partial<FoldVideoLayer>[]): FoldVideoGl {
  const frame: FoldVideoFrame = {
    size,
    background: '#336699',
    layers: layers.map((layer) => ({
      share: 1,
      paper: null,
      drawing: null,
      window: null,
      ...layer,
    })),
    style,
    pattern: null,
    caption: null,
    next: null,
  };
  FoldVideoSurface.open()!.draw(frame, drawings);
  return on;
}

describe('a picture of a video', () => {
  it('is the paper and the marks on it', () => {
    expect(draw({ paper, drawing: marks }).log).toEqual(['cleared', 'paper', 'marks']);
  });

  it('has the outline of a zoomed step over the paper and under the marks', () => {
    expect(draw({ paper, drawing: marks, window }).log).toEqual([
      'cleared',
      'paper',
      'outline',
      'marks',
    ]);
  });

  it('has a drawing’s own paper on the background, where the video has no other', () => {
    const { log, events } = draw({ drawing, window });
    expect(log).toEqual(['cleared', 'drawn paper', 'outline', 'marks']);
    const [first] = events;
    expect(first?.kind === 'clear' && first.clear.state.clearColor).toEqual([0.2, 0.4, 0.6, 1]);
  });

  it('draws every layer whole, and what was there before over it for what the layer lacks', () => {
    const { log, draws } = draw({ paper }, { drawing, share: 0.25 }, { paper, window, share: 0.4 });
    expect(log).toEqual([
      ...['cleared', 'paper'],
      ...['copied', 'cleared', 'drawn paper', 'marks', 'the picture before'],
      ...['copied', 'cleared', 'paper', 'outline', 'the picture before'],
    ]);
    expect(draws('the picture before').map(({ uniforms }) => uniforms.get('shown'))).toEqual([
      [0.75],
      [0.6],
    ]);
  });
});
