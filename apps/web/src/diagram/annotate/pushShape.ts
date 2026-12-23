import type { PushArrowLook } from '../../lib/stepDiagram/stepDiagramGeometry';

/**
 * A push arrow's shape, as the Push Arrow tool's Shape and a push's Layers
 * row offer it: `straight`, stretched between its ends as every push was
 * before the fishtail, or Lang's `fishtail`, drawn at a fixed size pointing at
 * the spot it pushes. Saved on a mark as its `look`, unsaid for straight. Its
 * own module, as `starFill.ts` is, so the settings store reads the tool's
 * choice without the tools' records.
 */
export type DiagramPushShape = 'straight' | PushArrowLook;

/**
 * Every push shape, in the order the tool window and the Layers row offer them:
 * the tool's default, Fishtail, first.
 */
export const PUSH_SHAPES: readonly DiagramPushShape[] = ['fishtail', 'straight'];

/** Whether a value is a push shape: what the tool's stored choice is read as. */
export function isPushShape(value: unknown): value is DiagramPushShape {
  return value === 'straight' || value === 'fishtail';
}

/** The look a push drawn in `shape` is saved with: none for straight. */
export function pushLookFor(shape: DiagramPushShape): PushArrowLook | null {
  return shape === 'straight' ? null : shape;
}
