/**
 * Which faces a picture shows lying on which, for one that keeps only the
 * parts of its faces that show, cut apart and in no order
 * (`StepFaces.clipped`): a part of one that is drawn within the outline of
 * another lies on that, or it would not be seen there.
 *
 * Its layers are spread a little, so that some of what is hidden peeks out
 * from under what covers it. That says how the picture was drawn, not what the
 * folded model shows; whoever asks has to tell the two apart.
 *
 * Pure.
 */
import { boxed, OVER_MIN_WIDTH, overlapsWider } from '../annotate/faceOverlap';
import { unitOf, type StepFaces } from '../zoom/zoomImprint';

/** Each two such faces, the upper first; both ways round for two that are each seen on the other. */
export function facesSeenOver({
  pieces,
  drawn,
  bounds,
}: Pick<StepFaces, 'pieces' | 'drawn' | 'bounds'>): [upper: number, lower: number][] {
  const least = OVER_MIN_WIDTH * unitOf(bounds);
  const outlines = drawn.map(boxed);
  const under = drawn.map(() => new Set<number>());
  for (const { face, ring } of pieces) {
    const part = boxed(ring);
    outlines.forEach((outline, other) => {
      if (other === face || under[face]!.has(other)) return;
      if (overlapsWider(part, outline, least)) under[face]!.add(other);
    });
  }
  return under.flatMap((faces, upper) =>
    [...faces].map((lower): [number, number] => [upper, lower])
  );
}
