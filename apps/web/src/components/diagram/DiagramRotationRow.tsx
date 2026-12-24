import { useTranslation } from 'react-i18next';
import { sharedNumber, type NumberOfMark } from '../../diagram/annotate/sharedValue';
import { boxedMarkOf } from '../../diagram/annotate/transformGrips';
import type { KnownDiagramAnnotation } from '../../diagram/document/diagramDocument';
import { wrapDegrees } from '../../lib/angleUnits';
import { NumberRow } from '../ui/fieldRows';

/** A boxed mark's turn as its kind reads it, to two decimals, as the image's field reads: never 29.999999. */
const turnOf = (mark: KnownDiagramAnnotation): number =>
  wrapDegrees(Math.round((boxedMarkOf(mark)?.degrees ?? 0) * 100) / 100);

/**
 * Boxed marks' Rotation row in the Layers pane (Revision 3, R3-33 A): their
 * turn in degrees clockwise, wrapped into (−180°, 180°] as an image's
 * Rotation is in the Edit canvas's Properties — the one way to set one back
 * to exactly 0 without Shift. One undo step, the transform box's own label.
 */
export function DiagramRotationRow({
  marks,
  editable,
  onChange,
}: {
  /** Marks with a transform box (`boxedMarkOf`). */
  marks: readonly KnownDiagramAnnotation[];
  editable: boolean;
  onChange: (degreesOf: NumberOfMark) => void;
}) {
  const { t } = useTranslation();
  return (
    <NumberRow
      label={t('panels:diagram.annotations.rotation', 'Rotation')}
      {...sharedNumber(marks, turnOf, onChange)}
      step={1}
      suffix="°"
      disabled={!editable}
      normalize={wrapDegrees}
    />
  );
}
