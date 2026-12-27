import { useTranslation } from 'react-i18next';
import { setPaperStyleField, type PaperStyle } from '../../../lib/paper/paperStyle';
import { PaperColorEditor } from './PaperColorEditor';
import { PaperLightEditor } from './PaperLightEditor';
import { paperPartHeading } from './paperPartLabels';
import { colorField, isPaperLinePart, isPaperSidePart, type PaperPart } from './paperParts';
import { PaperPenEditor } from './PaperPenEditor';
import { PAPER_SWATCHES } from './paperSwatches';
import type { PaperStylesBinding } from './usePaperStyles';

/** The controls of whichever part of the style is open. */
export function PaperPartEditor({
  part,
  style,
  edit,
}: {
  part: PaperPart;
  style: PaperStyle;
  edit: PaperStylesBinding['edit'];
}) {
  const { t } = useTranslation();
  if (isPaperLinePart(part)) return <PaperPenEditor part={part} style={style} edit={edit} />;
  if (!isPaperSidePart(part)) return <PaperLightEditor style={style} edit={edit} />;
  return (
    <PaperColorEditor
      label={paperPartHeading(t, part)}
      value={style.paper[part]}
      swatches={PAPER_SWATCHES}
      onChange={(color, options) =>
        edit(
          colorField(part),
          (current) => setPaperStyleField(current, `paper.${part}`, color),
          options
        )
      }
    />
  );
}
