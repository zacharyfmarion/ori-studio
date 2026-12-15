import { useMemo } from 'react';
import { resolveOristudioCpAuxLineWidth } from '../../lib/creasePatternViewport';
import { useSettingsStore } from '../../store/settingsStore';
import type { CpAuxLineView } from '../adapters/cpLineStyle';

/**
 * Edit's aux lines for a pattern drawn at `lineWidth`: the width someone set
 * (or the default that follows Line width) as a share of Line width, which is
 * what a stroke's `widthMul` is, and whether they show.
 */
export function cpAuxLineView(
  storedWidth: number | null,
  visible: boolean,
  lineWidth: number
): CpAuxLineView {
  const base = lineWidth > 0 ? lineWidth : 1;
  return { widthMul: resolveOristudioCpAuxLineWidth(storedWidth, base) / base, visible };
}

/** {@link cpAuxLineView} from the View pane's two app-wide preferences. */
export function useCpAuxLineView(lineWidth: number): CpAuxLineView {
  const storedWidth = useSettingsStore((state) => state.cpAuxLineWidth);
  const visible = useSettingsStore((state) => state.cpAuxLinesVisible);
  return useMemo(
    () => cpAuxLineView(storedWidth, visible, lineWidth),
    [storedWidth, visible, lineWidth]
  );
}
