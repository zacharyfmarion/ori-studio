import { useTranslation } from 'react-i18next';
import type { AnnotateTool } from '../../diagram/annotate/annotateTools';
import {
  annotateToolParameters,
  type AnnotateToolParameter,
} from '../../diagram/annotate/annotateToolParameters';
import type { CircleDrawingMode } from '../../diagram/annotate/circleDrawing';
import { DIAGRAM_LINE_MODES, type DiagramLineMode } from '../../diagram/annotate/lineMode';
import { lineModeLabel } from '../../fold/tools/foldLineModes';
import { useSettingsStore } from '../../store/settingsStore';
import { FoldLineModeGlyph } from '../fold/FoldLineModeGlyph';
import { SegmentedControl } from '../ui/SegmentedControl';
import { DiagramPushShapeControl } from './DiagramPushShapeControl';
import { DiagramShadeColorControl } from './DiagramShadeColorControl';
import { DiagramStarFillControl } from './DiagramStarFillControl';
import { DiagramTextStyleControl } from './DiagramTextStyleControl';
import styles from './DiagramAnnotateToolParameters.module.css';

/** Each parameter owns its bindings; the window just composes these beside instructions. */
export function DiagramAnnotateToolParameters({ tool }: { tool: AnnotateTool }) {
  return annotateToolParameters(tool).map((parameter) => (
    <Parameter key={parameter} parameter={parameter} />
  ));
}

function Parameter({ parameter }: { parameter: AnnotateToolParameter }) {
  const { t } = useTranslation();
  const labels = {
    'text-style': t('panels:diagram.annotate.textStyle', 'Text Style'),
    'star-fill': t('panels:diagram.annotate.starFill', 'Star Fill'),
    'circle-mode': t('panels:diagram.annotate.circleMode', 'Draw circle'),
    // Fold's word for the same choice.
    'line-mode': t('tools:fold.window.lineMode', 'Locate line'),
    'shade-color': t('panels:diagram.annotate.shadeColor', 'Shade Color'),
    // The Layers row's word for the same choice.
    'push-shape': t('panels:diagram.annotations.pushShape', 'Shape'),
  };
  const label = labels[parameter];
  const controls = {
    'text-style': <DiagramTextStyleControl disabled={false} />,
    'star-fill': <DiagramStarFillControl label={label} disabled={false} />,
    'circle-mode': <CircleModeControl label={label} />,
    'line-mode': <LineModeControl label={label} />,
    'shade-color': <DiagramShadeColorControl label={label} disabled={false} />,
    'push-shape': <DiagramPushShapeControl label={label} disabled={false} />,
  };
  return (
    <fieldset className={styles.parameter} aria-label={label}>
      <legend className={styles.heading}>{label}</legend>
      {controls[parameter]}
    </fieldset>
  );
}

function CircleModeControl({ label }: { label: string }) {
  const { t } = useTranslation();
  const mode = useSettingsStore((state) => state.diagramAnnotateCircleMode);
  const setMode = useSettingsStore((state) => state.setDiagramAnnotateCircleMode);
  return (
    <SegmentedControl<CircleDrawingMode>
      size="sm"
      fill
      aria-label={label}
      value={mode}
      options={[
        { value: 'bounds', label: t('panels:diagram.annotate.circleBounds', 'Bounds') },
        { value: 'center', label: t('panels:diagram.annotate.circleCenter', 'Center') },
      ]}
      onChange={setMode}
    />
  );
}

/**
 * How the Line tool locates its line: drawn freely, or by an axiom's picks —
 * side by side as Draw circle's ways are, each by Fold's icon for it, and
 * Fold's name for it in its tooltip.
 */
function LineModeControl({ label }: { label: string }) {
  const { t } = useTranslation();
  const mode = useSettingsStore((state) => state.diagramAnnotateLineMode);
  const setMode = useSettingsStore((state) => state.setDiagramAnnotateLineMode);
  return (
    <SegmentedControl<DiagramLineMode>
      size="sm"
      fill
      iconsOnly
      aria-label={label}
      value={mode}
      options={DIAGRAM_LINE_MODES.map((each) => {
        const name = lineModeLabel(t, each);
        return {
          value: each,
          label: name,
          tooltip: name,
          icon: <FoldLineModeGlyph mode={each} />,
        };
      })}
      onChange={setMode}
    />
  );
}
