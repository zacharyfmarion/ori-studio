import { autoShadeTones } from '../../diagram/annotate/annotationPrimitives';
import { DEFAULT_DIAGRAM_STYLE } from '../../diagram/document/diagramDocument';
import { useSettingsStore } from '../../store/settingsStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { DiagramColorWell } from './DiagramColorWell';

/**
 * The tool hint’s Shade Color, while the Shade tool is in hand: Auto, a tone
 * worked out from the diagram's paper, or a colour picked in the well — the
 * next shade's. A preference, kept as it was left, as a solid line's colour is.
 */
export function DiagramShadeColorControl({
  label,
  disabled,
}: {
  label: string;
  disabled: boolean;
}) {
  const color = useSettingsStore((state) => state.diagramAnnotateShadeColor);
  const setColor = useSettingsStore((state) => state.setDiagramAnnotateShadeColor);
  const style = useWorkspaceStore((state) => state.diagram?.style ?? DEFAULT_DIAGRAM_STYLE);
  return (
    <DiagramColorWell
      variant="hint"
      auto={autoShadeTones(style)}
      label={label}
      value={color}
      disabled={disabled}
      onChange={(next) => setColor(next)}
    />
  );
}
