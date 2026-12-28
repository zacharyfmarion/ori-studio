import { useTranslation } from 'react-i18next';
import { annotationInkColor, autoShadeTones } from '../../diagram/annotate/annotationPrimitives';
import { MIXED, sharedValue } from '../../diagram/annotate/sharedValue';
import {
  DEFAULT_DIAGRAM_STYLE,
  type KnownDiagramAnnotation,
} from '../../diagram/document/diagramDocument';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { FieldRow } from '../ui/fieldRows';
import { DiagramColorSelect } from './DiagramColorSelect';
import { DiagramColorWell } from './DiagramColorWell';

/**
 * The selected marks' Color row in the Layers pane. A solid line's colour
 * (17a), or a label's (17b), is the rail's select, on the mark. A shade's is
 * Auto or picked by hand in a well, as the tool hint offers it. Shades
 * together with lines or labels take the select, without the one choice they
 * do not share: a line's own colour is Ink, and a shade's Auto.
 */
export function DiagramMarkColorRow({
  marks,
  editable,
  onChange,
}: {
  /** Marks that carry a colour (`carriesColor`). */
  marks: readonly KnownDiagramAnnotation[];
  editable: boolean;
  onChange: (color: string | null, pick?: number) => void;
}) {
  const { t } = useTranslation();
  const style = useWorkspaceStore((state) => state.diagram?.style ?? DEFAULT_DIAGRAM_STYLE);
  const label = t('panels:diagram.annotations.color', 'Color');
  const shades = marks.filter(({ kind }) => kind === 'shade').length;
  const alike = shades === 0 || shades === marks.length;
  const color = sharedValue(marks, (mark) => mark.color ?? null);
  return (
    <FieldRow label={label} kind="select" disabled={!editable}>
      {shades === marks.length ? (
        <DiagramColorWell
          variant="row"
          label={label}
          value={color}
          several={marks.length > 1}
          // By the tones Auto lays on the paper.
          auto={autoShadeTones(style)}
          disabled={!editable}
          onChange={onChange}
        />
      ) : (
        <DiagramColorSelect
          variant="row"
          label={label}
          // No colour of their own is Ink on one and Auto on another: not one colour.
          value={!alike && color === null ? MIXED : color}
          ink={annotationInkColor(style)}
          offersInk={alike}
          disabled={!editable}
          onChange={onChange}
        />
      )}
    </FieldRow>
  );
}
