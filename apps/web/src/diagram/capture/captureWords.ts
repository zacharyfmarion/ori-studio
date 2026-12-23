/**
 * What a capture says when there is something to tell, apart from where it is
 * said: a toast (`sayCaptureOutcome`), or the foot of the window a pattern was
 * drawn in.
 */
import type { TFunction } from 'i18next';
import { fold3dRefusalMessage } from '../../cp-workspace/folded/foldedFigureNotice';
import { humanizeError } from '../../lib/toastMessages';
import type { DiagramCaptureOutcome } from '../../store/workspaceStore/diagramCapture';

export interface CaptureWords {
  readonly tone: 'message' | 'error';
  readonly title: string;
  readonly detail?: string;
}

/** Null for an outcome that says nothing here; one whose layer order was lost has a toast of its own (`sayLayerOrderLost`). */
export function captureWords(outcome: DiagramCaptureOutcome, t: TFunction): CaptureWords | null {
  switch (outcome.status) {
    case 'needs-attention':
      // The Step pane's Picture section says why, with Review… (D14).
      return {
        tone: 'message',
        title:
          outcome.attention.count === 0
            ? t(
                'toasts:diagram.capture.chosenOrderKept',
                'This step’s chosen layer order needs attention, so it keeps its picture.'
              )
            : t(
                'toasts:diagram.capture.layerOrderKept',
                'This step’s layer constraints need attention, so it keeps its picture.'
              ),
      };
    case 'order-refused':
      // D3: the dialog's order is drawn as it was chosen, or not at all; so is the face its pin picked (P5).
      return {
        tone: 'error',
        title: outcome.unheld
          ? t(
              'toasts:diagram.layerOrder.holdRefused',
              'The step couldn’t be folded holding that face still, so nothing changed.'
            )
          : t(
              'toasts:diagram.layerOrder.refused',
              'This layer order couldn’t be drawn, so nothing was changed.'
            ),
      };
    case 'order-not-kept':
      // Drawn from its sheet's new face, the order it shows would have no record, and Pose would fold another.
      return {
        tone: 'error',
        title: t(
          'toasts:diagram.capture.orderNotKept',
          'This step’s layer order couldn’t be kept on the face its sheet now holds still, so the step wasn’t changed.'
        ),
      };
    case 'captured':
      if (outcome.noLayerOrder) {
        return {
          tone: 'message',
          title: t(
            'toasts:diagram.capture.noLayerOrder',
            'Its layers couldn’t be put in order, so the step shows the folded paper see-through.'
          ),
        };
      }
      if (outcome.spreadFailed === 'new') return { tone: 'message', title: spreadFailedWords(t) };
      if (outcome.tooDetailed) {
        return {
          tone: 'message',
          title: t(
            'toasts:diagram.capture.tooDetailed',
            'Too detailed to keep as a drawing, so the step keeps it as an image.'
          ),
        };
      }
      return null;
    case 'refused':
      return {
        tone: 'error',
        title: t('toasts:diagram.capture.refused', 'This pattern doesn’t fold'),
        detail: fold3dRefusalMessage(t, outcome.refusal),
      };
    // In Edit's words for the same fold (a pattern that does not fold flat,
    // a cut through the sheet…), not the kernel's Rust value.
    case 'failed':
      return {
        tone: 'error',
        title: t('toasts:diagram.capture.failed', 'The picture couldn’t be captured'),
        detail: humanizeError(outcome, t),
      };
    case 'missing':
      return {
        tone: 'error',
        title: t(
          'toasts:diagram.capture.missing',
          'That pattern isn’t in the crease pattern any more.'
        ),
      };
    case 'unavailable':
      return {
        tone: 'error',
        title: t('toasts:diagram.capture.unavailable', 'This pattern can’t be simulated.'),
      };
    case 'needs-pose':
      return {
        tone: 'message',
        title: t(
          'toasts:diagram.capture.needsPose',
          'A step folded part way in the simulator is captured in Pose: open it with Adjust Pose.'
        ),
      };
    case 'unknown':
      return {
        tone: 'error',
        title: t(
          'toasts:diagram.capture.unknown',
          'The crease pattern isn’t ready yet. Try again in a moment.'
        ),
      };
    case 'no-pattern':
      return {
        tone: 'error',
        title: t('toasts:diagram.capture.noPattern', 'Open a crease pattern in Edit first.'),
      };
    // The Diagram disables its own verbs on a read-only diagram; this is
    // reached from Edit, where nothing else would say why nothing happened.
    case 'read-only':
      return {
        tone: 'error',
        title: t(
          'toasts:diagram.capture.readOnly',
          'This diagram was made with a newer Ori Studio and opens read-only.'
        ),
      };
    // Nothing to say here: the user stopped it, asked twice, or moved on; no
    // verb that would draw Edit's pattern on a step with its own is offered;
    // and Copy view from's row says why, beside its Apply.
    case 'stopped':
    case 'discarded':
    case 'busy':
    case 'own-pattern':
    case 'view-refused':
    case 'layer-order-lost':
      return null;
  }
}

/**
 * A step asked spread by Default whose layers newly could not be spread —
 * over a resource limit, out of time — drawn unspread, its spread kept: said,
 * with the kinds that need no solve. Shared by every way a step is captured,
 * a linked pattern's and a Fold step's.
 */
export function spreadFailedWords(t: TFunction): string {
  return t(
    'toasts:diagram.capture.spreadFailed',
    'Its layers couldn’t be spread by Default, so the step shows them unspread. Try Affine or Depth instead.'
  );
}
