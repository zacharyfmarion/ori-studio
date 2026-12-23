import { Undo2 } from 'lucide-react';
import type {
  FoldDirection,
  FoldSwivelKind,
  FoldSwivelValleyOn,
} from '../../../fold/document/foldSequenceDocument';
import type { FoldVertexControls } from '../../../fold/tools/vertex/vertexToolWindow';
import { Button } from '../../ui/Button';
import { FieldRow } from '../../ui/fieldRows/FieldRow';
import { SegmentedControl } from '../../ui/SegmentedControl';
import { FoldChoiceStepperRow, FoldKindChoiceRow } from '../reverse/FoldReverseControls';
import styles from './FoldVertexControls.module.css';

/**
 * A vertex fold's direction in the Fold tool window (`vertexToolWindow`):
 * a swivel on a folded edge's kind, Open or Inside, when both land; the
 * layer a swivel by its valley and mountain reads its valley on, in front
 * or behind, where it reads both ways; Valley and Mountain, each saying in
 * its tooltip which way the paper turns; and under them what the fold needs
 * of the paper — its precondition, said up front — unless the window's
 * instructions already say it above the steps.
 */
export function FoldVertexDirection({ controls }: { controls: FoldVertexControls }) {
  const { direction, kind, valley } = controls;
  return (
    <>
      {/* A swivel's kind, only while both kinds land. */}
      {kind && <FoldKindChoiceRow<FoldSwivelKind> kind={kind} />}
      {/* A swivel's valley's layer, where it reads both ways (`swivelValleyControl`). */}
      {valley && <FoldKindChoiceRow<FoldSwivelValleyOn> kind={valley} />}
      {/* A swivel's only while it has a way to choose. */}
      {direction && (
        <FieldRow
          label={direction.label}
          kind="segmented"
          divider={false}
          disabled={direction.disabled}
        >
          <SegmentedControl<FoldDirection>
            size="sm"
            aria-label={direction.label}
            value={direction.value}
            disabled={direction.disabled}
            options={direction.options.map((option) => ({
              value: option.value,
              label: option.label,
              tooltip: option.tooltip,
              // A way that does not land: offered, its tooltip saying why, never taken.
              ...(option.disabled ? { disabled: true } : {}),
            }))}
            onChange={direction.set}
          />
        </FieldRow>
      )}
      {controls.note && (
        <p className={styles.note} data-fold-vertex-note="">
          {controls.note}
        </p>
      )}
    </>
  );
}

/**
 * A vertex fold's choices: a swivel's other end, when one of its creases
 * runs on to another folded edge; a squash's spine target and, for a flap
 * whose walls are several plies, where it opens; a fan's fourth crease and
 * layers; and the layer order — each only when there is a choice to make.
 */
export function FoldVertexChoices({ controls }: { controls: FoldVertexControls }) {
  const { otherEnd, target, opening, emergent, emergentNote, layers, order } = controls;
  return (
    <>
      {/* A swivel whose crease runs on to another folded edge: the second swivel there, made with it. */}
      {otherEnd && (
        <>
          <FieldRow
            label={otherEnd.label}
            kind="static"
            divider={false}
            disabled={otherEnd.disabled}
          >
            <Button
              size="sm"
              variant="secondary"
              data-fold-swivel-other-end=""
              disabled={otherEnd.disabled}
              onClick={otherEnd.run}
            >
              {otherEnd.action}
            </Button>
          </FieldRow>
          <p className={styles.note}>{otherEnd.note}</p>
        </>
      )}
      {/* Moved by a click on the folded paper, as the steps above say. */}
      {target && (
        <FieldRow label={target.label} kind="static" divider={false}>
          <span className={styles.target}>
            <span className={styles.value} aria-live="polite">
              {target.value}
            </span>
            {target.reset && (
              <Button
                size="sm"
                variant="secondary"
                title={target.reset.label}
                aria-label={target.reset.label}
                disabled={target.reset.disabled}
                onClick={target.reset.run}
              >
                <Undo2 size={13} aria-hidden="true" />
              </Button>
            )}
          </span>
        </FieldRow>
      )}
      {opening && <FoldChoiceStepperRow stepper={opening} />}
      {emergent && <FoldChoiceStepperRow stepper={emergent} />}
      {/* Kept to its height whatever it says, so the rows under it never move. */}
      {emergentNote && (
        <p className={styles.note} data-reserved="" role="status">
          {emergentNote}
        </p>
      )}
      {layers && <FoldChoiceStepperRow stepper={layers} />}
      {order && <FoldChoiceStepperRow stepper={order} />}
    </>
  );
}
