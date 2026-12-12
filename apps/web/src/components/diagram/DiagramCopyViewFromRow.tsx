import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { DiagramCopyViewTarget } from '../../diagram/actions/diagramCopyViewActions';
import { useDiagramCopyView } from '../../diagram/capture/useDiagramCopyView';
import {
  DEFAULT_DIAGRAM_STYLE,
  stepById,
  type DiagramAsset,
  type DiagramStep,
  type DiagramStyle,
} from '../../diagram/document/diagramDocument';
import { useNearView, useStepPictureUrl } from '../../diagram/pictures/useStepPictureUrl';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { Button } from '../ui/Button';
import { StackedRow } from '../ui/fieldRows';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/Select';
import styles from './DiagramCopyViewFromRow.module.css';

/**
 * The Step pane's Copy view from row (`implementation-plans/diagram-copy-step-view.md`),
 * for the step open in Pose: under its label, a dropdown of the steps it can
 * take a view from — Previous step first, each entry with its step's picture
 * while the list is open — and Apply, which gives the step the chosen step's
 * view once. Under them, one line kept for why either is held, so nothing
 * below moves when a reason comes or goes (`useDiagramCopyView`).
 *
 * Keyed by its step where it is placed: another step opened starts on
 * Previous step again.
 */
export function DiagramCopyViewFromRow({
  step,
  target,
}: {
  step: DiagramStep;
  target: DiagramCopyViewTarget;
}) {
  const { t } = useTranslation();
  const row = useDiagramCopyView(step, target);
  const labelId = useId();
  const reasonId = useId();
  // The pictures are painted only while the list is open: Radix lays every option out while it is shut.
  const [open, setOpen] = useState(false);
  const held = row.apply.disabled || row.apply.waiting;
  return (
    <StackedRow
      label={t('panels:diagram.pose.copyViewFrom', 'Copy view from')}
      labelId={labelId}
      disabled={row.locked}
    >
      <span className={styles.controls}>
        <Select
          value={row.value ?? ''}
          disabled={row.choiceHeld}
          onOpenChange={setOpen}
          onValueChange={row.choose}
        >
          <SelectTrigger aria-labelledby={labelId}>
            <SelectValue placeholder={row.placeholder} />
          </SelectTrigger>
          <SelectContent>
            {row.entries.map((entry) => (
              <SelectItem
                key={entry.value}
                value={entry.value}
                disabled={entry.disabled}
                description={entry.description}
                thumbnail={
                  open ? entry.stepId && <StepThumbnail stepId={entry.stepId} /> : undefined
                }
              >
                {entry.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          size="sm"
          variant="secondary"
          title={row.apply.hint}
          aria-disabled={held || undefined}
          aria-busy={row.apply.waiting || undefined}
          aria-describedby={row.reason ? reasonId : undefined}
          onClick={() => {
            if (!held) row.apply.run();
          }}
        >
          {row.apply.label}
        </Button>
      </span>
      <span
        id={reasonId}
        className={styles.reason}
        title={row.reason ?? undefined}
        aria-live="polite"
      >
        {row.reason}
      </span>
    </StackedRow>
  );
}

const NO_ASSETS: Readonly<Record<string, DiagramAsset>> = {};

/**
 * A listed step's picture, as its card draws it, painted only once its row
 * comes near the list's view, as a card waits for the grid's: a long list
 * paints the pictures it shows, not one for every step as it opens.
 */
function StepThumbnail({ stepId }: { stepId: string }) {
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
