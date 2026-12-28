/**
 * The faces of older flat steps' paper, which their pictures were kept
 * without, against the store's crease pattern
 * (`diagram/capture/stepPaperFaces.ts`).
 */
import type { CaptureLayerOrderResolve } from '../../diagram/capture/captureLayerOrder';
import { CaptureEngineLostError } from '../../diagram/capture/engineLoss';
import {
  lacksPaperFaces,
  stepWithPaperFaces,
  type PaperFacesBackfill,
  type StepPaperFacesRequest,
} from '../../diagram/capture/stepPaperFaces';
import { DEFAULT_DIAGRAM_STYLE, type DiagramStep } from '../../diagram/document/diagramDocument';
import { openLayerOrderResolveBatch } from '../../layer-order/host/hostEngineGateway';
import type { DiagramCaptureStore } from './diagramCapture';
import { editPattern } from './diagramPatternSources';

/**
 * Nothing for a step that has its faces or can have none, nor with no pattern
 * open; a fold that fails, is refused or draws another picture leaves that
 * step to Refresh.
 */
export function storePaperFacesBackfill(
  store: DiagramCaptureStore,
  { paperOnly }: Pick<StepPaperFacesRequest, 'paperOnly'> = {}
): PaperFacesBackfill {
  return async (steps, signal) => {
    const faced = new Map<string, DiagramStep>();
    const wanting = steps.filter(lacksPaperFaces);
    const pattern = editPattern(store);
    if (wanting.length === 0 || !pattern) return faced;
    const style = store.get().diagram?.style ?? DEFAULT_DIAGRAM_STYLE;
    // A step drawn in its layer order is folded in it again (H7): one host engine worker for them all, if any.
    const layerOrders = openLayerOrderResolveBatch();
    const resolveLayerOrder: CaptureLayerOrderResolve = (source, record) =>
      layerOrders.resolve(source, record);
    try {
      const sheets = await pattern.whileAlive(pattern.sheets());
      const runtime = pattern.runtime();
      // A step held by another face than its sheet's is not current: its faces are Refresh's.
      const heldSpots = pattern.heldSpots();
      for (const step of wanting) {
        if (signal?.aborted) break;
        try {
          const got = await pattern.whileAlive(
            stepWithPaperFaces(runtime, {
              step,
              document: pattern.document,
              sheets,
              heldSpots,
              style,
              resolveLayerOrder,
              paperOnly,
            })
          );
          if (got.status === 'faces') faced.set(step.id, got.step);
        } catch (error) {
          if (error instanceof CaptureEngineLostError) throw error;
          // It does not fold: the others may.
        }
      }
    } catch {
      // Those that are left go without, as they do now.
    } finally {
      layerOrders.close();
    }
    return faced;
  };
}
