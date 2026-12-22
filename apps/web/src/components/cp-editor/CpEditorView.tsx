import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useCpEditor, useCpEditorController } from '../../cp-editor/CpEditorContext';
import type { PrivateCpEditor } from '../../cp-editor/privateCpEditor';
import { cpPatternStrokes } from '../../cp-workspace/adapters/cpPatternStrokes';
import { useCpAuxLineView } from '../../cp-workspace/auxLines/useCpAuxLineView';
import { cpContentBounds } from '../../cp-workspace/cpContentBounds';
import { cpCreaseStrokeWidthPx } from '../../cp-workspace/cpSizingScales';
import {
  buildCpDiagnosticMarkers,
  buildCpDiagnosticWedges,
  resolveCpDiagnosticToneColors,
} from '../../cp-workspace/diagnostics/geometry';
import { visibleCpDiagnosticEntries } from '../../cp-workspace/diagnostics/visibleEntries';
import { modelBoundsToUser } from '../../cp-workspace/references/referencesViewGeometry';
import { PaperPane, type PaperLook } from '../../cp-workspace/surface/PaperPane';
import type { CpSurfaceControls } from '../../cp-workspace/surface/useCpSurface';
import type { OristudioCpDocumentSnapshot } from '../../engine/oristudioCpTypes';
import {
  cpModelToSvg,
  DEFAULT_ORISTUDIO_CP_FOLD_ANGLE_DISPLAY,
  DEFAULT_ORISTUDIO_CP_LINE_STYLE,
  DEFAULT_ORISTUDIO_CP_LINE_WIDTH,
  ORIEDITA_PAPER_BOUNDS,
} from '../../lib/creasePatternViewport';
import { DEFAULT_PAPER_STYLE } from '../../lib/paper/paperStyle';
import { PAPER_STYLE_POLICIES } from '../../lib/paper/paperStyleResolve';
import { useSettingsStore } from '../../store/settingsStore';
import { useThemeStore } from '../../store/themeStore';
import { ViewportToolbar } from '../panels/ViewportToolbar';
import styles from './CpEditorView.module.css';

/** The pane paints no paper, only creases, but asks how it would. */
const LOOK: PaperLook = { style: DEFAULT_PAPER_STYLE, policy: PAPER_STYLE_POLICIES.fold };
const NO_LINES: OristudioCpDocumentSnapshot['crease_pattern']['line_segments'] = [];
const nothing = () => null;

/** The pattern of the editor it is in, its findings marked, and the bar that zooms it. */
export const CpEditorView = memo(function CpEditorView({
  showIn,
}: Pick<PrivateCpEditor, 'showIn'>) {
  const { t } = useTranslation();
  const editor = useCpEditorController();
  const pane = useRef<CpSurfaceControls>(null);
  const [zoomPercent, setZoomPercent] = useState(100);
  useEffect(
    () =>
      showIn({
        frameModelBounds: (bounds) => pane.current?.frameUserBounds(modelBoundsToUser(bounds)),
      }),
    [showIn]
  );

  const lines = useCpEditor(
    ({ document }) => document?.document.crease_pattern.line_segments ?? NO_LINES
  );
  const loadId = useCpEditor((state) => state.loadId);
  const contentBounds = useMemo(
    () =>
      cpContentBounds({ lineSegments: lines, modelToSvg: cpModelToSvg }) ??
      modelBoundsToUser(ORIEDITA_PAPER_BOUNDS),
    [lines]
  );

  const themeKey = useThemeStore((state) => state.currentTheme.name);
  const view = useCpEditor((state) => state.viewOptions);
  const lineStyle = view.lineStyle ?? DEFAULT_ORISTUDIO_CP_LINE_STYLE;
  const lineWidth = view.lineWidth ?? DEFAULT_ORISTUDIO_CP_LINE_WIDTH;
  const foldAngleDisplay = view.foldAngleDisplay ?? DEFAULT_ORISTUDIO_CP_FOLD_ANGLE_DISPLAY;
  const auxWidthMul = useCpAuxLineView(lineWidth).widthMul;
  const { creases } = useMemo(
    () =>
      cpPatternStrokes(lines, document.documentElement, {
        lineStyle,
        lineWidth,
        foldAngleDisplay,
        auxWidthMul,
      }),
    // The inks are read off the page: the theme's name is what says they changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lines, themeKey, lineStyle, lineWidth, foldAngleDisplay, auxWidthMul]
  );

  const checkResult = useCpEditor((state) => state.checkResult);
  const lastCommandResult = useCpEditor((state) => state.document?.lastCommandResult ?? null);
  const rules = useCpEditor((state) => state.suppressionRules);
  const findingsShown = view.camvIssuesVisible !== false;
  const marks = useMemo(() => {
    const entries = visibleCpDiagnosticEntries(
      checkResult,
      lastCommandResult,
      findingsShown,
      rules
    );
    const tones = resolveCpDiagnosticToneColors(document.documentElement);
    return {
      markers: buildCpDiagnosticMarkers(entries, tones),
      wedges: buildCpDiagnosticWedges(entries, tones),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the tones follow the theme too
  }, [checkResult, lastCommandResult, findingsShown, rules, themeKey]);

  const wheelGesture = useSettingsStore((state) => state.cpWheelGesture);
  const snapRadius = useSettingsStore((state) => state.cpSnapRadius);

  return (
    <div className={styles.view}>
      <PaperPane<never>
        ref={pane}
        scene={null}
        look={LOOK}
        modelToSvg={cpModelToSvg}
        creases={creases}
        diagnosticMarkers={marks.markers}
        diagnosticWedges={marks.wedges}
        strokeWidthPx={(frame) => cpCreaseStrokeWidthPx(lineWidth, frame)}
        hitTest={nothing}
        sameHit={Object.is}
        onPick={nothing}
        contentBounds={contentBounds}
        framingKey={String(loadId)}
        initialCamera={editor.getState().camera}
        onCameraChange={editor.setCamera}
        wheelGesture={wheelGesture}
        snapRadius={snapRadius}
        themeKey={themeKey}
        onZoomPercentChange={setZoomPercent}
        ariaLabel={t(
          'dialogs:cpEditor.canvas',
          'Crease pattern. Drag to pan, scroll or pinch to zoom.'
        )}
        testId="cp-editor-canvas"
        errorSurface="cp-editor:webgl"
      />
      <ViewportToolbar
        ariaLabel={t('panels:creasePattern.viewportControls', 'Crease pattern viewport controls')}
        zoomPercent={zoomPercent}
        zoomIn={() => pane.current?.zoomIn()}
        zoomOut={() => pane.current?.zoomOut()}
        fitToView={() => pane.current?.fit()}
        setZoomLevel={(scale) => pane.current?.setZoomPercent(scale * 100)}
      />
    </div>
  );
});
