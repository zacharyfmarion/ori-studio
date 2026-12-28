import { useTranslation } from 'react-i18next';
import {
  DIVISIONS_OFFSET_MM,
  DIVISIONS_PARTS,
  divisionsOffsetOf,
  divisionsOffsetWithin,
  divisionsParts,
  divisionsPartsOf,
  SHORT_DIVIDERS_FROM_MM,
  shortDividersShow,
} from '../../diagram/annotate/annotationModel';
import {
  sharedNumber,
  sharedValue,
  switchedValue,
  type NumberOfMark,
} from '../../diagram/annotate/sharedValue';
import { useDivisionsCrowded } from '../../diagram/annotate/useDivisionsCrowded';
import { useFieldFocusRequest } from '../../diagram/annotate/useFieldFocusRequest';
import type {
  DiagramStep,
  DiagramTicks,
  KnownDiagramAnnotation,
} from '../../diagram/document/diagramDocument';
import { NumberRow, ToggleRow } from '../ui/fieldRows';
import { Notice } from '../ui/Notice';
import { DiagramTicksRow } from './DiagramTicksRow';
import styles from './DiagramDivisionsControls.module.css';

/**
 * Equal divisions' own rows in the Layers pane (Revision 2): Parts — which
 * takes the focus for a mark just laid, so its count is typed and Enter gives
 * the canvas its keys back (ED5) — with a warning when its parts are too short
 * for their ticks at the size the step prints (ED10); Offset, in mm as it
 * prints (ED3); Ticks (ED7); Number, whether the count prints beside the
 * line (ED6); and Short Dividers, whether the dividers between the ends are
 * short strokes across the line (Revision 3, R3-1 A), with a note while it
 * is on and the line is too near the measured line for it to show. Each
 * change is one undo step. Several are warned of where one's parts are too
 * short, and noted where Short Dividers shows on none it is on for.
 */
export function DiagramDivisionsControls({
  step,
  marks,
  editable,
  onParts,
  onOffset,
  onTicks,
  onNumbered,
  onShortDividers,
}: {
  step: DiagramStep;
  marks: readonly KnownDiagramAnnotation[];
  editable: boolean;
  onParts: (partsOf: NumberOfMark) => void;
  onOffset: (offsetOf: NumberOfMark) => void;
  onTicks: (ticks: DiagramTicks) => void;
  onNumbered: (numbered: boolean) => void;
  onShortDividers: (short: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const parts = useFieldFocusRequest<HTMLInputElement>(
    marks.length === 1 ? marks[0]!.id : null,
    'parts'
  );
  const crowded = useDivisionsCrowded(step, marks);
  const short = marks.filter((mark) => mark.shortDividers === true);
  return (
    <>
      <NumberRow
        label={t('panels:diagram.annotations.parts', 'Parts')}
        {...sharedNumber(marks, divisionsPartsOf, onParts)}
        min={DIVISIONS_PARTS.min}
        max={DIVISIONS_PARTS.max}
        disabled={!editable}
        normalize={divisionsParts}
        fieldRef={parts}
      />
      {crowded && (
        <div className={styles.notice}>
          <Notice tone="warning">
            {t(
              'panels:diagram.annotations.partsCrowded',
              'Too many parts to print clearly at this size.'
            )}
          </Notice>
        </div>
      )}
      <NumberRow
        label={t('panels:diagram.annotations.offset', 'Offset')}
        {...sharedNumber(marks, divisionsOffsetOf, onOffset)}
        min={DIVISIONS_OFFSET_MM.min}
        max={DIVISIONS_OFFSET_MM.max}
        step={DIVISIONS_OFFSET_MM.step}
        suffix="mm"
        disabled={!editable}
        normalize={divisionsOffsetWithin}
      />
      <DiagramTicksRow marks={marks} disabled={!editable} onChange={onTicks} />
      <ToggleRow
        label={t('panels:diagram.annotations.number', 'Number')}
        help={t('panels:diagram.annotations.numberHelp', 'Print the count beside the line.')}
        checked={switchedValue(sharedValue(marks, ({ numbered }) => numbered === true))}
        disabled={!editable}
        onChange={onNumbered}
      />
      <ToggleRow
        label={t('panels:diagram.annotations.shortDividers', 'Short Dividers')}
        help={t(
          'panels:diagram.annotations.shortDividersHelp',
          'Draw the dividers between the ends as short strokes across the line.'
        )}
        checked={switchedValue(sharedValue(marks, (mark) => mark.shortDividers === true))}
        disabled={!editable}
        onChange={onShortDividers}
      />
      {short.length > 0 && !short.some((mark) => shortDividersShow(divisionsOffsetOf(mark))) && (
        <div className={styles.notice}>
          <Notice>
            {t(
              'panels:diagram.annotations.shortDividersInert',
              'Short dividers show once the line is more than {{mm}} mm out. Closer than that, every divider already reaches across the line.',
              {
                mm: new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 2 }).format(
                  SHORT_DIVIDERS_FROM_MM
                ),
              }
            )}
          </Notice>
        </div>
      )}
    </>
  );
}
