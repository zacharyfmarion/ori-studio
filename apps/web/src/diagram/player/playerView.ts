/**
 * How a model is turned and brought closer by hand, from the way its author
 * shows it. A view is laid over each step's own shot, so the next step is seen
 * as its author has it without anything to undo.
 *
 * Pure.
 */
import { multiplyMat3, transposeMat3, type Mat3 } from '@treemaker/origami-simulator';
import { applyMat3, type Vec3 } from '../../fold/canvas/placed/foldPlacedCamera';
import type { FoldVideoShot } from '../../fold/video/foldVideo';

export interface PlayerView {
  /** About what is up on the screen and then about what is across it, in radians. */
  yaw: number;
  pitch: number;
  zoom: number;
  /** How far it is moved, in the canvas's pixels. */
  x: number;
  y: number;
}

/** As the author shows it. */
export const AUTHORS_VIEW: PlayerView = { yaw: 0, pitch: 0, zoom: 1, x: 0, y: 0 };
export const MOST_ZOOM = 8;
/** Short of straight down and straight up, where a turn to the side would spin it. */
const MOST_PITCH = 1.5;
/** How far it is turned, in radians, once the author's flat picture has given way to the paper itself. */
const TILT = 0.14;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** How far it is turned from the author's view, up to 1 where nothing of their flat picture is left. */
export const turnedShare = ({ yaw, pitch }: PlayerView) =>
  clamp(Math.hypot(2 * Math.sin(yaw / 2), pitch) / TILT, 0, 1);

export const isAuthorsView = (view: PlayerView) =>
  turnedShare(view) === 0 && view.zoom === 1 && view.x === 0 && view.y === 0;

export const isFromBehind = ({ yaw }: PlayerView) => Math.cos(yaw) < 0;

export const turnedBy = (view: PlayerView, yaw: number, pitch: number): PlayerView => ({
  ...view,
  yaw: view.yaw + yaw,
  pitch: clamp(view.pitch + pitch, -MOST_PITCH, MOST_PITCH),
});

/** Brought closer about a point, `x` and `y` from the middle of the picture, which stays where it is. */
export function zoomedBy(view: PlayerView, by: number, x: number, y: number): PlayerView {
  const zoom = clamp(view.zoom * by, 1, MOST_ZOOM);
  if (zoom === 1) return { ...view, zoom, x: 0, y: 0 };
  const grown = zoom / view.zoom;
  return { ...view, zoom, x: x - (x - view.x) * grown, y: y - (y - view.y) * grown };
}

/** The same view with no whole turns in it, to go home from the short way round. */
export const unwound = (view: PlayerView): PlayerView => ({
  ...view,
  yaw: Math.atan2(Math.sin(view.yaw), Math.cos(view.yaw)),
});

export function betweenViews(from: PlayerView, to: PlayerView, share: number): PlayerView {
  if (share >= 1) return to;
  const between = (key: keyof PlayerView) => from[key] + (to[key] - from[key]) * share;
  return {
    yaw: between('yaw'),
    pitch: between('pitch'),
    zoom: between('zoom'),
    x: between('x'),
    y: between('y'),
  };
}

/** A shot as the view has it, turned about what is in the middle of the picture. */
export function seenFrom(
  shot: FoldVideoShot,
  { yaw, pitch, zoom, x, y }: PlayerView
): FoldVideoShot {
  const [px, py] = shot.principal;
  const scale = shot.scale * zoom;
  const principal: [number, number] = [px * zoom + x, py * zoom + y];
  if (yaw === 0 && pitch === 0) return { ...shot, scale, principal };
  const [cy, sy] = [Math.cos(yaw), Math.sin(yaw)];
  const [cp, sp] = [Math.cos(pitch), Math.sin(pitch)];
  const orbit: Mat3 = [cy, 0, sy, sp * sy, cp, -sp * cy, -cp * sy, sp, cp * cy];
  const middle: Vec3 = [-px / shot.scale, py / shot.scale, 0];
  const went = applyMat3(orbit, middle);
  const rotation = multiplyMat3(orbit, shot.rotation);
  const off = applyMat3(transposeMat3(rotation), [
    middle[0] - went[0],
    middle[1] - went[1],
    middle[2] - went[2],
  ]);
  const [a, b, c] = shot.centre;
  return { ...shot, rotation, centre: [a - off[0], b - off[1], c - off[2]], scale, principal };
}
