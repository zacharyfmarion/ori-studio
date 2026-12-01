import { Button } from '../ui/Button';

/**
 * A verb a Diagram row draws as a button: an enlargement's or an anchor's
 * (`ZoomAction`, `zoomActions.ts`), or a step's held face's
 * (`diagramStepHeldFaceActions.ts`). Plain data from a React-free catalog:
 * an id the button is found by, what its tooltip says, and whether it is
 * pressed or waiting on its own work.
 */
export interface DiagramRowVerb {
  id: string;
  label: string;
  /** What its tooltip says: what it does, or why it cannot. */
  hint: string;
  disabled: boolean;
  /** A toggle's state: Enlarged on, or Pick armed. */
  pressed?: boolean;
  /** Refused while a capture of the step runs: it keeps the focus, as Pose's verbs do. */
  waiting?: boolean;
  run: () => void;
}

/**
 * One of an enlargement's verbs, an anchor's (Revision 2), or a step's held
 * face's: a button that refuses, keeping the focus, when it cannot act or is
 * waiting on its own work (Update folding faces), and says why. An
 * enlargement's controls and the Picked/Auto rows (`DiagramAnchorRow`) show
 * them.
 */
export function DiagramZoomVerb({ action }: { action: DiagramRowVerb }) {
  const held = action.disabled || action.waiting === true;
  return (
    <Button
      size="sm"
      // A toggle that is on (Pick, while the canvas asks for a face) wears the pressed look.
      variant={action.pressed ? 'secondary' : 'ghost'}
      isActive={action.pressed}
      title={action.hint}
      aria-disabled={held || undefined}
      aria-busy={action.waiting || undefined}
      aria-pressed={action.pressed}
      data-zoom-action={action.id}
      onClick={() => {
        if (!held) action.run();
      }}
    >
      {action.label}
    </Button>
  );
}
