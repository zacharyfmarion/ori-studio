/**
 * How the corpus harness holds a step's fold still
 * (`implementation-plans/hold-still-face.md`), written out here rather than
 * imported from the app's held-face modules: the harness also runs on
 * "before", a checkout of the merge-base (`scripts/diagram-dataset/run.mjs`),
 * and a base older than held faces has none of them. So nothing here loads
 * one at runtime, and what the harness passes to the app's calls is what an
 * older call ignores: an extra trailing argument, or an extra field of a
 * request. Test-only.
 *
 * A corpus project was saved before held faces: its sheets keep no picked
 * spot, and its steps record no hold, so each folds from face 1.
 */
import type { CpCaptureRuntime } from '../capture/captureFolded';
import type { StepCreases } from '../capture/captureCreases';
import type { DiagramCpSource } from '../document/diagramDocument';

/** The sheets' picked spots a corpus project keeps (the store's `oristudioCpHeldSpots`): none. */
export const CORPUS_HELD_SPOTS: readonly never[] = Object.freeze([]);

/**
 * The face, from 1, a step's own fold holds still, as Pose resolves it
 * (`stepOwnHold`, then `heldStartingFace`): face 1 for a step captured before
 * held faces, which every corpus step is, asking nothing; else the kernel's
 * face under the middle of its paper, or under its spot, measured from its
 * sheet's least corner.
 */
export async function stepStartingFace(
  runtime: Pick<CpCaptureRuntime, 'startingFaceAt'>,
  lineIds: readonly number[],
  held: DiagramCpSource['held'],
  creases: Pick<StepCreases, 'sheet'>
): Promise<number> {
  if (held === undefined) return 1;
  const { minX, minY } = creases.sheet.bounds;
  const spot = held === 'middle' ? null : { x: minX + held.at[0], y: minY + held.at[1] };
  return (await runtime.startingFaceAt([...lineIds], spot))?.starting_face_id ?? 1;
}
