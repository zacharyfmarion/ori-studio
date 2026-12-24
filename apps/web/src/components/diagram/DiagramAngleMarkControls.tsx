import { useTranslation } from 'react-i18next';
import {
  ANGLE_RADIUS_MM,
  angleRadiusMm,
  angleRadiusWithin,
} from '../../diagram/annotate/angleMarkStyle';
import {
  sharedNumber,
  sharedValue,
  switchedValue,
  type NumberOfMark,
} from '../../diagram/annotate/sharedValue';
import type { KnownDiagramAnnotation } from '../../diagram/document/diagramDocument';
import { NumberRow, ToggleRow } from '../ui/fieldRows';

/** Bisectors' equal-angle indicators; hiding one keeps it editable in Layers. */
export function DiagramAngleMarkControls({
  marks,
  editable,
  onVisible,
  onRadius,
}: {
  marks: readonly KnownDiagramAnnotation[];
  editable: boolean;
  onVisible: (visible: boolean) => void;
  onRadius: (radiusOf: NumberOfMark) => void;
}) {
  const { t } = useTranslation();
  const visible = sharedValue(marks, (mark) => !mark.hidden);
  return (
    <>
      <ToggleRow
        label={t('panels:diagram.annotations.showEqualAngles', 'Show equal angles')}
        checked={switchedValue(visible)}
        disabled={!editable}
        onChange={onVisible}
      />
      <NumberRow
        label={t('panels:diagram.annotations.angleRadius', 'Indicator radius')}
        {...sharedNumber(marks, angleRadiusMm, onRadius)}
        min={ANGLE_RADIUS_MM.min}
        max={ANGLE_RADIUS_MM.max}
        step={ANGLE_RADIUS_MM.step}
        suffix="mm"
        disabled={!editable || visible === false}
        normalize={angleRadiusWithin}
      />
    </>
  );
}
