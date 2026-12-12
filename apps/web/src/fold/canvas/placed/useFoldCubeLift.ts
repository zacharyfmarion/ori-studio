import { useLayoutEffect, useState, type RefObject } from 'react';
import { coveredFromBottom, type FoldInsetRect } from '../useFoldWindowInset';

/**
 * How far a turned view cube's silhouette overhangs its square box, as a
 * share of the box's edge: a corner sits √3/2 of an edge from the centre, so
 * (√3 − 1)/2 (`SimulatorViewCube.module.css`, the bottom-left placement).
 */
const TURNED_OVERHANG = (Math.sqrt(3) - 1) / 2;

/**
 * How far up the folded pane's view cube moves so nothing floating over the
 * pane's bottom edge covers it (the viewport toolbar, on a pane narrow enough
 * that the bar reaches its corner), CSS px, whole: how far the cover reaches
 * up from the pane's bottom where it overlaps the cube's column, its turned
 * overhang included. Nothing for a cover beside the cube, or none.
 */
export function foldCubeLift(
  pane: FoldInsetRect,
  cube: FoldInsetRect,
  cover: FoldInsetRect | null
): number {
  if (!cover) return 0;
  const overhang = (cube.right - cube.left) * TURNED_OVERHANG;
  const column = {
    left: cube.left - overhang,
    right: cube.right + overhang,
    top: pane.top,
    bottom: pane.bottom,
  };
  return Math.round(coveredFromBottom(column, cover));
}

/** The Fold canvas (`FoldCanvas`'s marker), and what floats over its bottom edge: its viewport toolbar (`ViewportToolbar`'s). */
const CANVAS_SELECTOR = '[data-fold-canvas]';
const COVER_SELECTOR = '[data-viewport-toolbar]';

/**
 * The lift {@link foldCubeLift} gives the cube in `corner` (its only child),
 * the box the cube is placed in, which fills the pane it is in: measured as
 * the pane and the toolbar change size, so a bar that grows a menu, or a
 * window narrowed, moves the cube clear of it. The toolbar is the one in
 * `frame`, the corner's closest ancestor matching it: the Fold canvas unless
 * given, or the step's stage under Pose's views (`DiagramPoseStage`).
 */
export function useFoldCubeLift(
  corner: RefObject<HTMLElement | null>,
  frame = CANVAS_SELECTOR
): number {
  const [lift, setLift] = useState(0);
  useLayoutEffect(() => {
    const element = corner.current;
    const pane = element?.parentElement;
    if (!element || !pane) return undefined;
    const cover = element.closest(frame)?.querySelector<HTMLElement>(COVER_SELECTOR) ?? null;
    const measure = () => {
      const cube = element.firstElementChild?.getBoundingClientRect();
      setLift(
        cube
          ? foldCubeLift(pane.getBoundingClientRect(), cube, cover?.getBoundingClientRect() ?? null)
          : 0
      );
    };
    measure();
    const resizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    resizes?.observe(pane);
    if (cover) resizes?.observe(cover);
    window.addEventListener('resize', measure);
    return () => {
      resizes?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [corner, frame]);
  return lift;
}
