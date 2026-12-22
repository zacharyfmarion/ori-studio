/**
 * A valley, mountain or fold-and-unfold arrow's shape, as its Layers row
 * offers it: an `arc`, as every fold arrow was before the choice, or a `hook`
 * — a valley fold's loop at its tail, a fold-and-unfold arrow's smaller one
 * there with its return beside it, a mountain fold's U round the edge of the
 * paper that goes behind (`hookedArrowGeometry.ts`). Saved on a mark as its
 * `hook`, unsaid for an arc. Its own module, as `pushShape.ts` is.
 */
export type DiagramFoldArrowShape = 'arc' | 'hook';

/** Every fold arrow shape, in the order the Layers row offers them: the arc every arrow is laid as first. */
export const FOLD_ARROW_SHAPES: readonly DiagramFoldArrowShape[] = ['arc', 'hook'];

/** Whether a value is a fold arrow shape: what the row's choice is read as. */
export function isFoldArrowShape(value: unknown): value is DiagramFoldArrowShape {
  return value === 'arc' || value === 'hook';
}
