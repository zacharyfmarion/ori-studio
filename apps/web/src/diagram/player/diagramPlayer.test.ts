// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SPREAD_AMOUNT_RANGE } from '../../cp-workspace/folded/layerSpreadSettings';
import { foldVideoGl, type FoldVideoGl } from '../../fold/video/foldVideoGl.testSupport';
import { FoldPaperTooDeepError, FoldVideoPainter } from '../../fold/video/foldVideoPainter';
import { FOLD_VIDEO_PASS_MS } from '../../fold/video/foldVideoPlan';
import { DiagramPlayer } from './diagramPlayer';
import { framesByHand, type HandFrames } from './handFrames.testSupport';
import { picturesByHand, type HandPictures } from './handPictures.testSupport';
import type { RecordedDiagram } from './recordedDiagram';
import { drawingOf, lineAt, recordedOf, recordedStrip, STRIP } from './recordedDiagram.testSupport';
import { stepParts } from './stepTimeline';

const SIZE = { width: 600, height: 400 };
/** From one step to the next, as in a video at normal speed. */
const PASS_MS = FOLD_VIDEO_PASS_MS;
/** Longer than it takes to go straight to a step. */
const CUT_MS = 240;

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
  const listeners = new Map<string, Set<(event: unknown) => void>>();
  const listenersOf = (kind: string) =>
    listeners.get(kind) ?? listeners.set(kind, new Set()).get(kind)!;
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => (hasGl ? gl.gl : null),
    addEventListener: (kind: string, listener: () => void) => listenersOf(kind).add(listener),
    removeEventListener: (kind: string, listener: () => void) => listenersOf(kind).delete(listener),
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
  const tell = (kind: string) => {
    for (const listener of [...listenersOf(kind)]) listener({ preventDefault: () => undefined });
  };
  return { player, onChange, canvas, listenersOf, tell };
}

/** Where the last paper that was drawn has the sheet's first corner, in the canvas's pixels from its top left. */
function cornerDrawn(): readonly [number, number] {
  const { uniforms } = gl.draws('paper').at(-1)!;
  const [center, [scale], [right, down]] = ['u_center', 'u_scale', 'u_principal'].map(
    (name) => uniforms.get(name) as number[]
  ) as [number[], [number], [number, number]];
  return [SIZE.width / 2 + right - scale * center[0]!, SIZE.height / 2 + down + scale * center[1]!];
}

/** How long the step that shows takes from before its fold to after it, at normal speed. */
const foldMs = ({ timeline }: DiagramPlayer) =>
  stepParts(timeline).reduce((sum, { ms }) => sum + ms, 0);

/** How much has been made for the graphics card since then, and how much of it is still there. */
function texturesFromNow() {
  const [made, gone] = [vi.spyOn(gl.gl, 'createTexture'), vi.spyOn(gl.gl, 'deleteTexture')];
  const count = ({ mock }: { mock: { calls: readonly unknown[] } }) => mock.calls.length;
  return { made: () => count(made), held: () => count(made) - count(gone) };
}

describe('going from step to step', () => {
  it('makes what is left of a fold on the way to the next, as fast as a video has it', async () => {
    const { player } = await open();
    const whole = foldMs(player);
    player.setFolded(0.4);
    void player.next();
    await frames.pass(0.6 * whole - 64);
    expect([player.step, player.isPlaying]).toEqual([STRIP.folds, true]);
    expect(player.folded).toBeLessThan(1);
    await frames.pass(128);
    expect([player.step, player.isPlaying, player.hasArrived]).toEqual([STRIP.turns, false, false]);
    await frames.pass(PASS_MS);
    expect(player.hasArrived).toBe(true);
  });

  it('takes as much longer as it is asked to be slower', async () => {
    const { player } = await open();
    const whole = foldMs(player);
    player.setRate(0.5);
    void player.next();
    await frames.pass(2 * whole - 96);
    expect(player.step).toBe(STRIP.folds);
    await frames.pass(192 + 2 * PASS_MS - 192);
    expect([player.step, player.hasArrived]).toEqual([STRIP.turns, false]);
    await frames.pass(192);
    expect(player.hasArrived).toBe(true);
  });

  it('makes a turn of the model by itself, as it comes up', async () => {
    const { player } = await open();
    player.showAt(STRIP.folds, 1);
    void player.next();
    await frames.pass(PASS_MS + 32);
    expect([player.step, player.folded]).toEqual([STRIP.turns, 0]);
    await frames.pass(250 + 1000 + 64);
    expect([player.step, player.folded, player.isPlaying]).toEqual([STRIP.turns, 1, false]);
  });

  it('leaves out the rest of a fold for whoever asks for the next step again', async () => {
    const { player } = await open();
    void player.next();
    await frames.pass(160);
    void player.next();
    expect([player.step, player.folded, player.isPlaying]).toEqual([STRIP.turns, 0, false]);
    // And what the step plays by itself.
    await frames.pass(CUT_MS + 400);
    expect(player.isPlaying).toBe(true);
    void player.next();
    expect([player.step, player.folded]).toEqual([STRIP.stands, 0]);
    await frames.pass(CUT_MS);
    expect(player.hasArrived).toBe(true);
  });

  it('goes on from the step that shows, when it is asked on the way to it', async () => {
    const { player } = await open();
    player.showAt(STRIP.turns, 1);
    void player.next();
    await frames.pass(160);
    expect([player.step, player.hasArrived]).toEqual([STRIP.stands, false]);
    void player.next();
    await frames.pass(32);
    expect(player.step).toBe(STRIP.jumps);
  });

  it('folds the last step when it is asked for the next, and stays there', async () => {
    const diagram = recordedOf(recordedStrip().steps.slice(0, STRIP.folds + 1));
    const { player } = await open({ diagram });
    void player.next();
    await frames.pass(0.5 * foldMs(player));
    expect([player.isPlaying, player.canGoOn]).toEqual([true, true]);
    await frames.pass(0.5 * foldMs(player) + 64);
    expect([player.folded, player.isPlaying, player.canGoOn]).toEqual([1, false, false]);
    void player.next();
    await frames.pass(PASS_MS);
    expect([player.step, player.folded, player.hasArrived]).toEqual([STRIP.folds, 1, true]);
    player.setFolded(0.4);
    expect(player.canGoOn).toBe(true);
    void player.next();
    void player.next();
    expect([player.folded, player.isPlaying]).toEqual([1, false]);
  });

  it('has nothing after a last step that does not fold, and comes to it undisturbed', async () => {
    const { player } = await open();
    player.showAt(STRIP.jumps, 1);
    void player.next();
    await frames.pass(160);
    expect([player.step, player.hasArrived, player.canGoOn]).toEqual([STRIP.picture, false, false]);
    void player.next();
    expect(player.hasArrived).toBe(false);
    await frames.pass(PASS_MS);
    expect([player.step, player.hasArrived]).toEqual([STRIP.picture, true]);
  });

  it('shows the step before as it was left, and takes it apart again', async () => {
    const { player } = await open();
    const whole = foldMs(player);
    player.showAt(STRIP.turns, 0);
    void player.previous();
    await frames.pass(64);
    expect([player.step, player.folded]).toEqual([STRIP.folds, 1]);
    await frames.pass(PASS_MS);
    expect(player.isPlaying).toBe(true);
    await frames.pass(whole + 96);
    expect([player.folded, player.isPlaying]).toEqual([0, false]);
  });

  it('unfolds the step again that it was folding for the next, when it is asked to go back', async () => {
    const { player } = await open();
    void player.next();
    await frames.pass(900);
    const { folded } = player;
    void player.previous();
    await frames.pass(64);
    expect(player.step).toBe(STRIP.folds);
    expect(player.folded).toBeLessThan(folded);
    await frames.pass(1000);
    expect([player.step, player.folded, player.hasArrived]).toEqual([STRIP.folds, 0, true]);
  });

  it('goes straight to a step that is picked, as it is before its fold', async () => {
    const { player } = await open();
    for (const step of [STRIP.jumps, STRIP.stands, STRIP.turns]) {
      void player.goTo(step);
      expect([player.step, player.folded]).toEqual([step, 0]);
      await frames.pass(CUT_MS);
      expect(player.hasArrived).toBe(true);
    }
  });

  it('has the step that is picked at once, though it is on its way there', async () => {
    const { player } = await open();
    void player.next();
    await frames.pass(160);
    void player.goTo(STRIP.folds);
    expect([player.step, player.folded, player.isPlaying]).toEqual([STRIP.folds, 0, false]);
    await frames.pass(CUT_MS);
    expect(player.hasArrived).toBe(true);
  });

  it('has the pictures of the one it comes from until that is gone', async () => {
    const { player } = await open();
    player.showAt(STRIP.stands, 0);
    await pictures.settle();
    const { closed } = pictures;
    void player.goTo(STRIP.picture);
    await frames.pass(96);
    expect(pictures.closed).toBe(closed);
    await frames.pass(CUT_MS);
    expect(pictures.closed).toBeGreaterThan(closed);
  });

  it('is as its author shows it where it is shown at once, though it was being turned', async () => {
    const { player } = await open();
    player.turnOver();
    await frames.pass(96);
    player.showAt(STRIP.stands, 0);
    await frames.pass(800);
    expect(player.isAuthorsView).toBe(true);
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

  it('moves nothing by itself for a reader who wants nothing to move', async () => {
    const { player } = await open({ isStill: true });
    await player.foldTo(1);
    expect(player.folded).toBe(1);
    await player.next();
    expect([player.step, player.folded, player.hasArrived]).toEqual([STRIP.turns, 0, true]);
    await frames.pass(1000);
    expect(player.folded).toBe(0);
    await player.previous();
    expect([player.step, player.folded]).toEqual([STRIP.folds, 0]);
    player.turnOver();
    await frames.pass(16);
    expect(player.isAuthorsView).toBe(false);
    player.resetView();
    await frames.pass(16);
    expect(player.isAuthorsView).toBe(true);
    // What it is asked to play, it plays.
    void player.play();
    await frames.pass(600);
    expect(player.folded).toBeGreaterThan(0);
    expect(player.folded).toBeLessThan(1);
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

  it('plays as fast as is asked, from then on', async () => {
    const { player } = await open();
    const whole = foldMs(player);
    player.setRate(0.5);
    void player.play();
    await frames.pass(whole);
    expect(player.folded).toBeLessThan(0.6);
    player.setRate(2);
    await frames.pass(whole / 4 + 64);
    expect(player.folded).toBe(1);
  });

  it('goes to before or after its fold as fast as it plays, and at once for whoever asks again', async () => {
    const { player } = await open();
    const whole = foldMs(player);
    void player.foldTo(1);
    await frames.pass(whole / 2);
    expect(player.isPlaying).toBe(true);
    expect(player.folded).toBeLessThan(0.8);
    void player.foldTo(0);
    await frames.pass(160);
    expect(player.folded).toBeGreaterThan(0);
    void player.foldTo(0);
    expect([player.folded, player.isPlaying]).toEqual([0, false]);
    void player.play();
    await frames.pass(160);
    void player.foldTo(1);
    expect([player.folded, player.isPlaying]).toEqual([1, false]);
  });

  it('tells that it is there, when it is', async () => {
    const { player, onChange } = await open();
    const told: boolean[] = [];
    onChange.mockImplementation(() => told.push(player.isPlaying));
    void player.foldTo(1);
    await frames.pass(foldMs(player) + 96);
    expect([player.folded, player.isPlaying, told.at(-1)]).toEqual([1, false, false]);
  });

  it('undoes one fold after another, as it made them', async () => {
    const strip = recordedStrip();
    const { read } = strip.steps[STRIP.folds]!;
    const twice = { ...read, legs: [read.legs[0]!, read.legs[0]!] };
    const steps = strip.steps.map((step, k) =>
      k === STRIP.folds ? { ...step, read: twice, folds: [1000, 1000] } : step
    );
    const { player } = await open({ diagram: { ...strip, steps } });
    const [first, second] = player.timeline.legs;
    player.showAt(STRIP.folds, 1);
    void player.foldTo(0);
    await frames.pass(350 + 1000 + 64);
    // It rests between the two.
    expect(player.folded).toBeCloseTo(second!.from);
    await frames.pass(64);
    expect(player.folded).toBeCloseTo(first!.to);
    await frames.pass(170 + 1000);
    expect(player.folded).toBeLessThan(first!.from);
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

  it('draws nothing while it waits to fold it again', async () => {
    const { player, onChange } = await open();
    player.setRepeating(true);
    await frames.pass(1900);
    expect(player.folded).toBe(1);
    onChange.mockClear();
    await frames.pass(800);
    expect(onChange).not.toHaveBeenCalled();
    expect(player.isPlaying).toBe(true);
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

  it('plays nothing where there is nothing to fold, though the steps are repeated', async () => {
    const { player } = await open();
    player.setRepeating(true);
    player.showAt(STRIP.picture, 0);
    void player.play();
    expect(player.isPlaying).toBe(false);
  });
});

describe('turning the model', () => {
  it('stays turned while it folds, and has the next step as its author shows it', async () => {
    const { player } = await open();
    const whole = foldMs(player);
    player.turnBy(0.8, 0.3);
    player.zoomBy(2, 300, 200);
    void player.next();
    await frames.pass(whole - 32);
    expect([player.step, player.isAuthorsView]).toEqual([STRIP.folds, false]);
    await frames.pass(PASS_MS + 160);
    expect([player.step, player.isAuthorsView]).toEqual([STRIP.turns, true]);
  });

  it('is left to the reader’s hand on the way to the next step', async () => {
    const { player } = await open();
    player.showAt(STRIP.turns, 1);
    void player.next();
    await frames.pass(160);
    player.turnBy(0.8, 0.3);
    await frames.pass(PASS_MS);
    expect([player.hasArrived, player.isAuthorsView]).toEqual([true, false]);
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

  it('has the paper’s lines grow with it, as those of the author’s picture do', async () => {
    const { player } = await open();
    player.setFolded(0.6);
    await frames.pass(600);
    const thickness = () =>
      [...gl.draws('paper')]
        .reverse()
        .find(({ uniforms }) => uniforms.has('u_halfWidthPx'))!
        .uniforms.get('u_halfWidthPx')![0] as number;
    const closer = async (by: number) => {
      player.zoomBy(by, 300, 200);
      await frames.pass(16);
      return thickness();
    };
    const before = await closer(2);
    expect(await closer(3)).toBeCloseTo(3 * before);
  });

  it('has the author’s picture as fine as it shows once nothing moves', async () => {
    const { player } = await open();
    player.showAt(STRIP.picture, 0);
    await pictures.settle();
    await frames.pass(400);
    const { sizes } = pictures;
    const made = sizes.length;
    for (let k = 0; k < 20; k += 1) {
      player.zoomBy(1.1, 300, 200);
      await frames.pass(16);
    }
    expect(sizes).toHaveLength(made);
    await frames.pass(200);
    await pictures.settle();
    expect(sizes.slice(made)).toEqual([[SIZE.width, SIZE.height]]);
    await frames.pass(400);
    // It is drawn with that, and lacks no more.
    expect(sizes).toHaveLength(made + 1);
    expect(frames.isAsked).toBe(false);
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
    player.turnOver();
    await frames.pass(600);
    expect(player.isAuthorsView).toBe(true);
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
    player.showAt(STRIP.jumps, 0);
    expect(player.layers).toMatchObject({ way: { kind: 'connected' }, apart: 0 });
    player.pointLayers([0, 1]);
    // 7%, where the app starts that kind.
    expect(player.layers!.apart).toBeCloseTo(0.07);
    player.setApart(0.9);
    player.pointLayers([1, 0]);
    expect(player.layers!.apart).toBe(0.9);
  });

  it('starts each kind of spread as the app does, and has it again as the reader left it', async () => {
    const { player } = await open();
    player.showAt(STRIP.stands, 0);
    player.pointLayers([0, 1]);
    const depth = player.layers;
    player.setLayerKind('affine');
    expect(player.layers).toMatchObject({
      way: { kind: 'affine', keep: 'top', skew: 1, axisDeg: 81 },
      apart: expect.closeTo(0.03 / SPREAD_AMOUNT_RANGE.affine.max),
    });
    player.setAffine({ keep: 'bottom' });
    player.setAffine({ axisDeg: 30 });
    player.setApart(0.4);
    player.setLayerKind('depth');
    expect(player.layers).toEqual(depth);
    player.setLayerKind('affine');
    expect(player.layers).toMatchObject({
      way: { kind: 'affine', keep: 'bottom', skew: 1, axisDeg: 30 },
      apart: 0.4,
    });
  });

  it('starts a kind afresh that was flat when the reader left it', async () => {
    const { player } = await open();
    player.showAt(STRIP.jumps, 0);
    expect(player.layers).toMatchObject({ way: { kind: 'connected' }, apart: 0 });
    const again = () => {
      player.setLayerKind('affine');
      player.setLayerKind('connected');
      return player.layers!.apart;
    };
    expect(again()).toBeCloseTo(0.07);
    player.setApart(0.4);
    expect(again()).toBe(0.4);
    // Flat is how they were left now, whatever they were before.
    player.setApart(0);
    expect(again()).toBeCloseTo(0.07);
  });

  it('has a pad for the two kinds that are pointed, and Affine’s values for Affine', async () => {
    const { player } = await open();
    player.showAt(STRIP.stands, 0);
    const depth = player.layers;
    player.setAffine({ skew: 0.5 });
    expect(player.layers).toEqual(depth);
    player.setLayerKind('affine');
    const affine = player.layers;
    player.pointLayers([0, 1]);
    expect(player.layers).toEqual(affine);
  });

  it('opens those of the step that shows, and of no other', async () => {
    const { player } = await open();
    player.showAt(STRIP.stands, 0);
    const drawn = player.layers!;
    expect(player.hasOwnLayers).toBe(false);
    player.setLayerKind('affine');
    player.setApart(0.8);
    expect([player.layers!.apart, player.hasOwnLayers]).toEqual([0.8, true]);
    player.showAt(STRIP.jumps, 0);
    expect(player.hasOwnLayers).toBe(false);
    expect(player.layers!.apart).not.toBe(0.8);
    // They are as the reader left them for when they come back.
    player.showAt(STRIP.stands, 0);
    expect(player.layers).toMatchObject({ apart: 0.8, way: { kind: 'affine' } });
    player.resetLayers();
    expect([player.layers, player.hasOwnLayers]).toEqual([drawn, false]);
  });

  it('puts back those of one step, and leaves what was done to others', async () => {
    const { player } = await open();
    for (const step of [STRIP.stands, STRIP.jumps]) {
      player.showAt(step, 0);
      player.setApart(0.8);
    }
    player.resetLayers();
    expect(player.hasOwnLayers).toBe(false);
    player.showAt(STRIP.stands, 0);
    expect([player.layers!.apart, player.hasOwnLayers]).toEqual([0.8, true]);
  });

  it('shows a step as its author has it where it is asked to, and keeps what the reader did', async () => {
    const { player } = await open();
    player.showAt(STRIP.stands, 0);
    const drawn = player.layers;
    player.setApart(0.8);
    player.showAt(STRIP.stands, 1, { asDrawn: true });
    expect(player.layers).toEqual(drawn);
    player.showAt(STRIP.stands, 0);
    expect(player.layers!.apart).toBe(0.8);
  });

  it('holds no more of the paper for every way its layers have been', async () => {
    const strip = recordedStrip();
    // Along the start of the strip, whose own edge is cut out of the paper for it.
    const mark = { ...lineAt(0, null), line: [0, 0, 0, 1] as const };
    const steps = strip.steps.map((step, k) =>
      k === STRIP.stands ? { ...step, drawing: drawingOf([mark], { left: -1, right: 0 }) } : step
    );
    const { player, listenersOf } = await open({ diagram: { ...strip, steps } });
    player.showAt(STRIP.stands, 0);
    const textures = texturesFromNow();
    const openTo = async (apart: number) => {
      const before = textures.made();
      player.setApart(apart);
      await frames.pass(16);
      expect(textures.made()).toBeGreaterThan(before);
      return [textures.held(), listenersOf('webglcontextlost').size];
    };
    const first = await openTo(0.1);
    for (let k = 2; k < 10; k += 1) expect(await openTo(k / 10)).toEqual(first);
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

  /** The painter as it is, but for what it does with the paper that the strip's end is folded over with. */
  function failOn(diagram: RecordedDiagram, error: Error) {
    const { draw } = FoldVideoPainter.prototype;
    const fold = diagram.steps[STRIP.folds]!.read.legs[0]!.paper;
    vi.spyOn(FoldVideoPainter.prototype, 'draw').mockImplementation(function (
      this: FoldVideoPainter,
      paper,
      ...how
    ) {
      if (paper === fold) throw error;
      draw.call(this, paper, ...how);
    });
  }

  it('leaves a step that is too deep to draw to its picture, and no other', async () => {
    const diagram = recordedStrip();
    const { player } = await open({ diagram });
    failOn(diagram, new FoldPaperTooDeepError());
    player.setFolded(0.5);
    await frames.pass(16);
    expect(player.isDrawn).toBe(false);
    void player.goTo(STRIP.picture);
    await frames.pass(64);
    expect([player.step, player.isDrawn]).toEqual([STRIP.picture, true]);
    await frames.pass(CUT_MS);
    expect(player.isDrawn).toBe(true);
  });

  it('draws a step alone where the one it comes from turns out not to be drawn', async () => {
    const diagram = recordedStrip();
    const { player } = await open({ diagram });
    player.setFolded(0.5);
    await frames.pass(16);
    failOn(diagram, new FoldPaperTooDeepError());
    void player.goTo(STRIP.picture);
    await frames.pass(64);
    expect([player.step, player.isDrawn]).toEqual([STRIP.picture, true]);
  });

  it('tells of a step that it fails to draw in any other way, for its picture to show', async () => {
    const diagram = recordedStrip();
    const { player, onChange } = await open({ diagram });
    failOn(diagram, new Error('Broken'));
    onChange.mockClear();
    player.setFolded(0.5);
    await expect(frames.pass(16)).rejects.toThrow('Broken');
    expect(player.isDrawn).toBe(false);
    expect(onChange).toHaveBeenCalled();
  });

  it('draws again once it has the canvas back that was taken from it', async () => {
    const { player, tell } = await open();
    const lost = vi.spyOn(gl.gl, 'isContextLost').mockReturnValue(true);
    tell('webglcontextlost');
    await frames.pass(16);
    expect(player.isDrawn).toBe(false);
    lost.mockReturnValue(false);
    tell('webglcontextrestored');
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
