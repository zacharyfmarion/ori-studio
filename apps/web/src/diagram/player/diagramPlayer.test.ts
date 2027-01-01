// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { foldVideoGl, type FoldVideoGl } from '../../fold/video/foldVideoGl.testSupport';
import { DiagramPlayer } from './diagramPlayer';
import { framesByHand, type HandFrames } from './handFrames.testSupport';
import { picturesByHand, type HandPictures } from './handPictures.testSupport';
import type { RecordedDiagram } from './recordedDiagram';
import { recordedStrip, STRIP } from './recordedDiagram.testSupport';

const SIZE = { width: 600, height: 400 };

let gl: FoldVideoGl;
let frames: HandFrames;
let pictures: HandPictures;
let players: DiagramPlayer[] = [];

beforeEach(() => {
  gl = foldVideoGl(SIZE);
  frames = framesByHand();
  pictures = picturesByHand();
});
afterEach(() => {
  for (const player of players) player.dispose();
  players = [];
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

interface Opened {
  isStill?: boolean;
  hasGl?: boolean;
  diagram?: RecordedDiagram;
}

async function open({ isStill = false, hasGl = true, diagram = recordedStrip() }: Opened = {}) {
  const listeners = new Map<string, () => void>();
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => (hasGl ? gl.gl : null),
    addEventListener: (kind: string, listener: () => void) => listeners.set(kind, listener),
    removeEventListener: (kind: string) => listeners.delete(kind),
  } as unknown as HTMLCanvasElement;
  const onChange = vi.fn();
  const player = new DiagramPlayer(canvas, diagram, {
    background: '#ffffff',
    isStill: () => isStill,
    onChange,
  });
  players.push(player);
  player.resize(SIZE.width, SIZE.height);
  player.showAt(0, 0);
  await pictures.settle();
  await frames.pass(32);
  return { player, onChange, canvas, listeners };
}

/** Where the last paper that was drawn has the sheet's first corner, in the canvas's pixels from its top left. */
function cornerDrawn(): readonly [number, number] {
  const { uniforms } = gl.draws('paper').at(-1)!;
  const [center, [scale], [right, down]] = ['u_center', 'u_scale', 'u_principal'].map(
    (name) => uniforms.get(name) as number[]
  ) as [number[], [number], [number, number]];
  return [SIZE.width / 2 + right - scale * center[0]!, SIZE.height / 2 + down + scale * center[1]!];
}

describe('going from step to step', () => {
  it('makes what is left of a fold on the way to the next', async () => {
    const { player } = await open();
    void player.next();
    await frames.pass(320);
    expect(player.step).toBe(STRIP.folds);
    expect(player.folded).toBeGreaterThan(0.2);
    await frames.pass(1100);
    expect(player.step).toBe(STRIP.turns);
  });

  it('makes a turn of the model by itself, as it comes up', async () => {
    const { player } = await open();
    void player.next();
    await frames.pass(1200);
    expect(player.folded).toBe(0);
    await frames.pass(2500);
    expect([player.step, player.folded, player.isPlaying]).toEqual([STRIP.turns, 1, false]);
  });

  it('is there at once, and on its way to the one after, when it is asked for again', async () => {
    const { player } = await open();
    void player.next();
    await frames.pass(160);
    void player.next();
    expect(player.step).toBe(STRIP.turns);
    await frames.pass(1600);
    expect(player.step).toBe(STRIP.stands);
  });

  it('shows the step before as it was left, and takes it apart again', async () => {
    const { player } = await open();
    player.showAt(STRIP.turns, 0);
    void player.previous();
    await frames.pass(64);
    expect([player.step, player.folded]).toEqual([STRIP.folds, 1]);
    await frames.pass(1200);
    expect(player.folded).toBe(0);
  });

  it('goes straight to one that is further off', async () => {
    const { player } = await open();
    void player.goTo(STRIP.jumps);
    expect([player.step, player.folded]).toEqual([STRIP.jumps, 0]);
  });

  it('stays at either end', async () => {
    const { player } = await open();
    void player.previous();
    expect(player.step).toBe(0);
    player.showAt(STRIP.picture, 0);
    void player.next();
    await frames.pass(64);
    expect(player.step).toBe(STRIP.picture);
  });

  it('moves nothing for a reader who wants nothing to move', async () => {
    const { player } = await open({ isStill: true });
    await player.next();
    expect([player.step, player.folded]).toEqual([STRIP.turns, 0]);
    await frames.pass(1000);
    expect(player.folded).toBe(0);
  });
});

describe('folding a step', () => {
  it('goes as far as the reader’s hand has it, and plays no further', async () => {
    const { player } = await open();
    void player.play();
    await frames.pass(160);
    player.setFolded(0.4);
    await frames.pass(500);
    expect([player.folded, player.isPlaying]).toEqual([0.4, false]);
  });

  it('plays to its end, and from its start again after that', async () => {
    const { player } = await open();
    void player.play();
    expect(player.isPlaying).toBe(true);
    await frames.pass(2000);
    expect([player.folded, player.isPlaying]).toEqual([1, false]);
    void player.play();
    await frames.pass(32);
    expect([player.folded, player.isPlaying]).toEqual([0, true]);
  });

  it('plays as fast as is asked', async () => {
    const { player } = await open();
    player.setPace(0.5);
    void player.play();
    await frames.pass(2000);
    expect(player.folded).toBeLessThan(0.9);
    await frames.pass(1900);
    expect(player.folded).toBe(1);
  });

  it('can be stopped where it is', async () => {
    const { player } = await open();
    void player.play();
    await frames.pass(900);
    player.pause();
    const { folded } = player;
    expect(folded).toBeGreaterThan(0);
    await frames.pass(900);
    expect([player.folded, player.isPlaying]).toEqual([folded, false]);
  });

  it('plays over and over while it is asked to', async () => {
    const { player } = await open();
    player.setRepeating(true);
    await frames.pass(2000 + 1000 + 1300 + 200);
    expect(player.isPlaying).toBe(true);
    expect(player.folded).toBeLessThan(0.4);
    player.setRepeating(false);
    await frames.pass(2600);
    expect(player.isPlaying).toBe(false);
  });

  it('goes from one picture to the other where nothing is between them', async () => {
    const { player } = await open();
    player.showAt(STRIP.jumps, 0);
    await player.foldTo(1);
    expect([player.folded, player.motion]).toEqual([1, 'jumps']);
  });
});

describe('turning the model', () => {
  it('has the next step as its author shows it', async () => {
    const { player } = await open();
    player.turnBy(0.8, 0.3);
    player.zoomBy(2, 300, 200);
    await frames.pass(16);
    expect(player.isAuthorsView).toBe(false);
    void player.next();
    await frames.pass(1400);
    expect(player.isAuthorsView).toBe(true);
  });

  it('brings closer what is under the fingers, beside what lies over the stage too', async () => {
    const { player } = await open();
    for (const covered of [0, 200]) {
      player.resetView();
      player.setCovered(covered);
      player.setFolded(0.6);
      await frames.pass(600);
      const [x, y] = cornerDrawn();
      player.zoomBy(3, x, y);
      await frames.pass(16);
      const [nowX, nowY] = cornerDrawn();
      expect(nowX).toBeCloseTo(x, 3);
      expect(nowY).toBeCloseTo(y, 3);
    }
  });

  it('turns it over and back', async () => {
    const { player } = await open();
    player.turnOver();
    await frames.pass(600);
    expect(player.isAuthorsView).toBe(false);
    player.turnOver();
    await frames.pass(600);
    expect(player.isAuthorsView).toBe(true);
  });

  it('is not for a step that is only a picture', async () => {
    const { player } = await open();
    expect(player.canTurn).toBe(true);
    player.showAt(STRIP.picture, 0);
    expect(player.canTurn).toBe(false);
  });
});

describe('opening the layers', () => {
  it('shows them where the paper lies still: a fold half made goes to its nearer end', async () => {
    const { player } = await open();
    player.setFolded(0.7);
    player.setApart(0.6);
    await frames.pass(500);
    expect(player.folded).toBe(1);
    expect(player.layers).toMatchObject({ apart: 0.6, canOpen: true });
  });

  it('opens them a little for it to be seen which way they go, where they are flat', async () => {
    const { player } = await open();
    player.showAt(STRIP.folds, 1);
    player.setApart(0);
    player.pointLayers([0, 1]);
    expect(player.layers!.apart).toBeGreaterThan(0.2);
    player.setApart(0.9);
    player.pointLayers([1, 0]);
    expect(player.layers!.apart).toBe(0.9);
  });

  it('remembers how the reader had each kind of spread', async () => {
    const { player } = await open();
    player.showAt(STRIP.stands, 0);
    player.pointLayers([0, 1]);
    player.setLayerKind('affine');
    expect(player.layers!.way.kind).toBe('affine');
    player.setKeep('bottom');
    player.setLayerKind('depth');
    expect(player.layers!.way).toMatchObject({ kind: 'depth', pad: [0, 1] });
    player.setLayerKind('affine');
    expect(player.layers!.way.keep).toBe('bottom');
  });

  it('keeps the reader’s own way through the steps, until they want the author’s', async () => {
    const { player } = await open();
    player.setApart(0.8);
    player.showAt(STRIP.stands, 0);
    expect([player.layers!.apart, player.hasOwnLayers]).toEqual([0.8, true]);
    player.resetLayers();
    expect(player.hasOwnLayers).toBe(false);
    expect(player.layers!.way.kind).toBe('depth');
    expect(player.layers!.apart).toBeLessThan(0.8);
  });

  it('has them no further apart than a reader can take them, whatever the picture has', async () => {
    const diagram = recordedStrip();
    const stands = diagram.steps[STRIP.stands]!;
    const wide = { kind: 'depth', amount: 3, toward: 'right' } as const;
    const steps = diagram.steps.map((step) =>
      step === stands ? { ...step, spread: { ...step.spread, own: wide } } : step
    );
    const { player } = await open({ diagram: { ...diagram, steps } });
    player.showAt(STRIP.stands, 0);
    expect(player.layers!.apart).toBe(1);
  });

  it('tells where there are none to open', async () => {
    const { player } = await open();
    expect(player.layers!.canOpen).toBe(false);
    player.showAt(STRIP.picture, 0);
    expect(player.layers).toBeNull();
  });
});

describe('the canvas', () => {
  it('has the step drawn on it, and tells of each frame', async () => {
    const { player, onChange } = await open();
    expect(gl.log).toContain('paper');
    expect(gl.log).toContain('marks');
    expect(player.isDrawn).toBe(true);
    const before = onChange.mock.calls.length;
    player.setFolded(0.5);
    await frames.pass(16);
    expect(onChange.mock.calls.length).toBe(before + 1);
    expect(frames.isAsked).toBe(false);
  });

  it('has the paper in the reader’s color', async () => {
    const { player } = await open();
    player.setColors('#d5402f', '#f7dad7');
    player.showAt(STRIP.picture, 0);
    await pictures.settle();
    await frames.pass(32);
    expect(gl.log.at(-1)).toBe('drawn paper');
  });

  it('leaves the steps to be read where this browser cannot draw', async () => {
    const { player } = await open({ hasGl: false });
    expect([player.isDrawn, player.motion, player.canTurn]).toEqual([false, 'picture', false]);
    void player.next();
    expect(player.step).toBe(STRIP.turns);
  });

  it('draws again once it has the canvas back that was taken from it', async () => {
    const { player, listeners } = await open();
    const lost = vi.spyOn(gl.gl, 'isContextLost').mockReturnValue(true);
    player.setFolded(0.5);
    await frames.pass(16);
    expect(player.isDrawn).toBe(false);
    lost.mockReturnValue(false);
    listeners.get('webglcontextrestored')!();
    await frames.pass(16);
    expect(player.isDrawn).toBe(true);
  });

  it('leaves a picture alone that it cannot open', async () => {
    const { player } = await open();
    pictures.fail();
    player.setColors('#d5402f', '#f7dad7');
    player.showAt(STRIP.picture, 0);
    await pictures.settle();
    await frames.pass(32);
    expect(player.isDrawn).toBe(false);
    player.showAt(STRIP.folds, 0);
    await frames.pass(32);
    expect(player.isDrawn).toBe(true);
  });
});
