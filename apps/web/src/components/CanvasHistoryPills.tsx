import { Redo2, Undo2 } from 'lucide-react';
import { IconButton } from './ui/IconButton';

/** One side of a canvas's history, as its pill shows it. */
export interface CanvasHistoryVerb {
  /** The pill's name and its tooltip. */
  label: string;
  /** Whether there is a step to take. */
  enabled: boolean;
  run: () => void;
}

export interface CanvasHistoryPillsProps {
  undo: CanvasHistoryVerb;
  redo: CanvasHistoryVerb;
}

/**
 * Undo and redo, in the canvas pill lane.
 *
 * On touch the only route to them was the Edit menu, which on a phone is a
 * truncated trigger in a scrolling toolbar — three taps for the verb a drawing
 * app reaches for most. A tablet has the same problem with fewer taps: the menu
 * bar is still the only place either verb appears.
 *
 * Whose history is the caller's: the shell's is `WorkspaceHistoryPills`.
 *
 * Two pills rather than one segmented control: they are two verbs, they disable
 * independently, and the lane already reads as a row of separate pills.
 */
export function CanvasHistoryPills({ undo, redo }: CanvasHistoryPillsProps) {
  return (
    <>
      <IconButton
        size="md"
        variant="toolbar"
        className="canvas-pill"
        title={undo.label}
        tooltipSide="bottom"
        disabled={!undo.enabled}
        onClick={undo.run}
      >
        <Undo2 size={17} />
      </IconButton>
      <IconButton
        size="md"
        variant="toolbar"
        className="canvas-pill"
        title={redo.label}
        tooltipSide="bottom"
        disabled={!redo.enabled}
        onClick={redo.run}
      >
        <Redo2 size={17} />
      </IconButton>
    </>
  );
}
