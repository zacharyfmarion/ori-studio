import { useTranslation } from 'react-i18next';
import type { DiagramRotationTarget } from '../../analytics/events';
import { trackDiagramRotationCustomized } from '../../analytics/trackDiagram';
import { turnLabels } from '../../diagram/actions/diagramTurnActions';
import { chosenValue, sharedNumber, sharedValue } from '../../diagram/annotate/sharedValue';
import type { DiagramRotation } from '../../diagram/document/diagramDocument';
import {
  isCustomRotation,
  ROTATION_DEGREES,
  rotationDegrees,
  withRotationDegrees,
} from '../../diagram/document/diagramRotation';
import {
  TURN_FRACTION,
  TURN_PRESET_DEGREES,
  TURN_ROTATION_PRESETS,
  withTurnDirection,
  withTurnPreset,
} from '../../lib/steps/turn';
import { NumberRow, SegmentedRow } from '../ui/fieldRows';

const CUSTOM = 'custom';

/** Room for the widest angle, "359.9", so the field keeps one width as it is typed. */
const ANGLE_CHARS = 5;

/**
 * How far and which way a rotation turns, as controls: its Amount — 1/8,
 * 1/4 or 1/2 of a turn, or Custom, an angle of the author's own — and, while
 * Custom, its Angle under it; then its Direction. Custom starts from the
 * preset it was (1/4 is 90°), and a preset chosen again drops the angle. A
 * Fold rotation's angle pulled in reads as Custom too. The one set of rows
 * for a turn between steps (the Step pane) and rotate marks (the Layers
 * pane), which name the Amount row each their own way. Several marks' are
 * changed each from its own: a new Amount keeps the way each turns, and Angle
 * is there while every one is Custom.
 */
export function DiagramRotationControls({
  rotations,
  amountLabel,
  target,
  disabled,
  onChange,
}: {
  rotations: readonly DiagramRotation[];
  /** The Amount row's name where it is shown. */
  amountLabel: string;
  /** What the rotation is on, for the event Custom sends. */
  target: DiagramRotationTarget;
  disabled: boolean;
  /** What each rotation is to become. */
  onChange: (change: (rotation: DiagramRotation) => DiagramRotation) => void;
}) {
  const { t } = useTranslation();
  const labels = turnLabels(t);
  const custom = rotations.filter(isCustomRotation);
  const allCustom = custom.length === rotations.length;
  const choose = (value: string) => {
    const preset = TURN_ROTATION_PRESETS.find((each) => each === value);
    if (preset) {
      onChange((rotation) => withTurnPreset(rotation, preset));
    } else if (!allCustom) {
      // Several marks restyled together are counted as that.
      if (rotations.length === 1) trackDiagramRotationCustomized(target);
      onChange((rotation) =>
        isCustomRotation(rotation)
          ? rotation
          : withRotationDegrees(rotation, TURN_PRESET_DEGREES[rotation.amount])
      );
    }
  };
  return (
    <>
      <SegmentedRow
        label={amountLabel}
        value={chosenValue(
          sharedValue(rotations, (rotation) =>
            isCustomRotation(rotation) ? CUSTOM : rotation.amount
          )
        )}
        disabled={disabled}
        options={[
          ...TURN_ROTATION_PRESETS.map((amount) => ({ id: amount, label: TURN_FRACTION[amount] })),
          { id: CUSTOM, label: labels.custom },
        ]}
        onChange={choose}
      />
      {allCustom && (
        <NumberRow
          label={labels.angle}
          {...sharedNumber(
            custom,
            ({ degrees }) => degrees,
            (degreesOf) =>
              onChange((rotation) =>
                isCustomRotation(rotation)
                  ? withRotationDegrees(rotation, degreesOf(rotation))
                  : rotation
              )
          )}
          min={ROTATION_DEGREES.min}
          max={ROTATION_DEGREES.max}
          step={ROTATION_DEGREES.step}
          suffix="°"
          minChars={ANGLE_CHARS}
          disabled={disabled}
          normalize={rotationDegrees}
        />
      )}
      <SegmentedRow
        label={t('panels:diagram.annotations.direction', 'Direction')}
        value={chosenValue(sharedValue(rotations, ({ direction }) => direction))}
        disabled={disabled}
        options={[
          { id: 'cw', label: labels.direction.cw },
          { id: 'ccw', label: labels.direction.ccw },
        ]}
        onChange={(direction) =>
          onChange((rotation) => withTurnDirection(rotation, direction === 'ccw' ? 'ccw' : 'cw'))
        }
      />
    </>
  );
}
