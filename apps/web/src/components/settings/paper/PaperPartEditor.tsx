import { useTranslation } from 'react-i18next';
import { setPaperStyleField } from '../../../lib/paper/paperStyle';
import { PaperColorEditor } from './PaperColorEditor';
import { PaperLightEditor } from './PaperLightEditor';
import { paperPartHeading } from './paperPartLabels';
import {
  colorField,
  isPaperLinePart,
  isPaperSidePart,
  type PaperPart,
  type PaperSidePart,
} from './paperParts';
import { PaperPenEditor } from './PaperPenEditor';
import type { LivePaperStyles } from './paperStyleHistory';
import { PAPER_SWATCHES } from './paperSwatches';
import type { PaperStylesBinding } from './usePaperStyles';
import { usePaperStyleOnScreen } from './usePaperStyleOnScreen';

interface EditorProps {
  live: LivePaperStyles;
  edit: PaperStylesBinding['edit'];
}

/** The controls of whichever part of the style is open. */
export function PaperPartEditor({ part, ...style }: EditorProps & { part: PaperPart }) {
  if (isPaperLinePart(part)) return <PaperPenEditor part={part} {...style} />;
  if (isPaperSidePart(part)) return <SideEditor part={part} {...style} />;
  return <PaperLightEditor {...style} />;
}

/** The colour of a side of the paper. */
function SideEditor({ part, live, edit }: EditorProps & { part: PaperSidePart }) {
  const { t } = useTranslation();
  const color = usePaperStyleOnScreen(live, ({ paper }) => paper[part]);
  return (
    <PaperColorEditor
      label={paperPartHeading(t, part)}
      value={color}
      swatches={PAPER_SWATCHES}
      onChange={(to, options) =>
        edit(
          colorField(part),
          (current) => setPaperStyleField(current, `paper.${part}`, to),
          options
        )
      }
    />
  );
}
