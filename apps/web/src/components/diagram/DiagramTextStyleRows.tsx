import { useTranslation } from 'react-i18next';
import { textSizeId, textSizeOfId, textSizeOptions } from '../../diagram/annotate/annotateTools';
import { textStyleOf } from '../../diagram/annotate/annotationModel';
import { chosenValue, MIXED, sharedValue, switchedValue } from '../../diagram/annotate/sharedValue';
import type { TextStyleOption } from '../../diagram/annotate/useStepAnnotations';
import type { KnownDiagramAnnotation } from '../../diagram/document/diagramDocument';
import { SelectRow, ToggleRow } from '../ui/fieldRows';

/**
 * The selected labels' Bold, Halo and Size rows in the Layers pane (17b), under
 * the Text and Color rows: Size offers With the picture and the rail's sizes,
 * and a size from a file that is none of these as an item of its own.
 */
export function DiagramTextStyleRows({
  marks,
  editable,
  onChange,
}: {
  marks: readonly KnownDiagramAnnotation[];
  editable: boolean;
  onChange: (option: TextStyleOption) => void;
}) {
  const { t } = useTranslation();
  const size = sharedValue(marks, (mark) => textStyleOf(mark).sizePt);
  return (
    <>
      <ToggleRow
        label={t('panels:diagram.annotations.bold', 'Bold')}
        checked={switchedValue(sharedValue(marks, (mark) => textStyleOf(mark).bold))}
        disabled={!editable}
        onChange={(value) => onChange({ option: 'bold', value })}
      />
      <ToggleRow
        label={t('panels:diagram.annotations.halo', 'Halo')}
        help={t(
          'panels:diagram.annotations.haloHelp',
          'Outlines the text so it reads over lines: in the colour of a References sheet under it, and in white anywhere else.'
        )}
        checked={switchedValue(sharedValue(marks, (mark) => textStyleOf(mark).halo))}
        disabled={!editable}
        onChange={(value) => onChange({ option: 'halo', value })}
      />
      <SelectRow
        label={t('panels:diagram.annotations.textSize', 'Size')}
        value={size === MIXED ? null : textSizeId(size)}
        placeholder={t('common:fieldRow.mixed', 'Mixed')}
        options={textSizeOptions(t, chosenValue(size))}
        disabled={!editable}
        onChange={(id) => onChange({ option: 'size', value: textSizeOfId(id) })}
      />
    </>
  );
}
