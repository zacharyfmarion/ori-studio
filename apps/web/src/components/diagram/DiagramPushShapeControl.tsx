import { useTranslation } from 'react-i18next';
import { pushShapeHelp, pushShapeLabel } from '../../diagram/annotate/annotateTools';
import { PUSH_SHAPES, type DiagramPushShape } from '../../diagram/annotate/pushShape';
import { useSettingsStore } from '../../store/settingsStore';
import { SegmentedControl } from '../ui/SegmentedControl';
import { PushShapeGlyph } from './DiagramAnnotateToolGlyph';

/**
 * The tool hint’s Shape while the Push Arrow tool is in hand: Straight or
 * Fishtail, each drawn as the push it lays — the next push's shape. A
 * preference, kept as it was left, as the Star tool's fill is: most
 * diagrams use one shape throughout. Lang's fishtail until Straight is chosen.
 */
export function DiagramPushShapeControl({ label, disabled }: { label: string; disabled: boolean }) {
  const { t } = useTranslation();
  const shape = useSettingsStore((state) => state.diagramAnnotatePushShape);
  const setShape = useSettingsStore((state) => state.setDiagramAnnotatePushShape);
  return (
    <SegmentedControl<DiagramPushShape>
      size="sm"
      fill
      tooltipSide="top"
      aria-label={label}
      value={shape}
      disabled={disabled}
      options={PUSH_SHAPES.map((value) => {
        const name = pushShapeLabel(t, value);
        return {
          value,
          label: name,
          icon: <PushShapeGlyph shape={value} />,
          tooltip: `${name} - ${pushShapeHelp(t, value)}`,
        };
      })}
      onChange={setShape}
    />
  );
}
