import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  DiagramCopyViewAction,
  DiagramCopyViewRow,
  DiagramCopyViewTarget,
} from '../../diagram/actions/diagramCopyViewActions';
import { useDiagramBatchCopyView } from '../../diagram/capture/useDiagramBatchCopyView';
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
 * for the step open in Pose (`useDiagramCopyView`): Apply gives it the chosen
 * step's view, once.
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
  return <CopyViewRow row={useDiagramCopyView(step, target)} />;
}

/**
 * The same row for the steps selected, `stepIds`
 * (`implementation-plans/diagram-batch-copy-view.md`,
 * `useDiagramBatchCopyView`): Apply gives each that can take it the chosen
 * step's view, and is Stop while their pictures are captured again.
 *
 * Keyed by its selection where it is placed: another one starts its own list.
 */
export function DiagramBatchCopyViewFromRow({ stepIds }: { stepIds: readonly string[] }) {
  return <CopyViewRow row={useDiagramBatchCopyView(stepIds)} />;
}

/**
 * Copy view from as either pane draws it: under its label, a dropdown of the
 * steps a view can be taken from — Previous step first, each entry with its
 * step's picture while the list is open — and Apply. Under them, one line
 * kept for why either is held, or how far Apply is, so nothing below moves
 * when it comes or goes.
 */
function CopyViewRow({ row }: { row: DiagramCopyViewRow }) {
  const { t } = useTranslation();
  const labelId = useId();
  const reasonId = useId();
  // The pictures are painted only while the list is open: Radix lays every option out while it is shut.
  const [open, setOpen] = useState(false);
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
        <ApplyButton apply={row.apply} describedBy={row.reason ? reasonId : undefined} />
      </span>
      <span
        id={reasonId}
        className={styles.reason}
        title={row.reasonInFull ?? row.reason ?? undefined}
        aria-live="polite"
      >
        {row.reason}
      </span>
    </StackedRow>
  );
}

/** Apply, or the Stop it turned into: one button, as wide as the wider of the two. */
function ApplyButton({
  apply,
  describedBy,
}: {
  apply: DiagramCopyViewAction;
  describedBy?: string;
}) {
  const held = apply.disabled || apply.waiting;
  return (
    <Button
      size="sm"
      variant="secondary"
      title={apply.hint}
      aria-disabled={held || undefined}
      aria-busy={apply.waiting || undefined}
      aria-describedby={describedBy}
      onClick={(event) => {
        // The rest of a double-click on Apply lands on its Stop, and is not meant for it.
        if (!held && !(apply.stops && event.detail > 1)) apply.run();
      }}
    >
      <span className={styles.labels}>
        {apply.label}
        {apply.otherLabel !== undefined && (
          <span className={styles.otherLabel} data-label={apply.otherLabel} aria-hidden="true" />
        )}
      </span>
    </Button>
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
