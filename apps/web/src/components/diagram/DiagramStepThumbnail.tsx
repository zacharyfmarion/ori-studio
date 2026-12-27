import { useRef } from 'react';
import {
  DEFAULT_DIAGRAM_STYLE,
  stepById,
  type DiagramAsset,
  type DiagramStep,
  type DiagramStyle,
} from '../../diagram/document/diagramDocument';
import { useNearView, useStepPictureUrl } from '../../diagram/pictures/useStepPictureUrl';
import { useWorkspaceStore } from '../../store/workspaceStore';
import styles from './DiagramStepThumbnail.module.css';

const NO_ASSETS: Readonly<Record<string, DiagramAsset>> = {};

/**
 * A listed step's picture, as its card draws it, filling the cell its list
 * gives it: Copy view from's, and the list a step's number is linked from. It
 * is painted only once its row comes near the list's view, as a card waits for
 * the grid's: a long list paints the pictures it shows, not one for every step
 * as it opens.
 */
export function DiagramStepThumbnail({ stepId }: { stepId: string }) {
  const own = useRef<HTMLSpanElement | null>(null);
  const near = useNearView(own);
  return (
    <span ref={own} className={styles.thumbnail}>
      {near && <StepPicture stepId={stepId} />}
    </span>
  );
}

/** A listed step's picture; nothing while it paints, or for a step gone. */
function StepPicture({ stepId }: { stepId: string }) {
  const step = useWorkspaceStore((state) =>
    state.diagram ? stepById(state.diagram, stepId) : null
  );
  const assets = useWorkspaceStore((state) => state.diagram?.assets ?? NO_ASSETS);
  const style = useWorkspaceStore((state) => state.diagram?.style ?? DEFAULT_DIAGRAM_STYLE);
  return step ? <PaintedStep step={step} assets={assets} style={style} /> : null;
}

function PaintedStep({
  step,
  assets,
  style,
}: {
  step: DiagramStep;
  assets: Readonly<Record<string, DiagramAsset>>;
  style: DiagramStyle;
}) {
  const url = useStepPictureUrl(step, assets, style);
  return url ? <img className={styles.picture} src={url} alt="" draggable={false} /> : null;
}
