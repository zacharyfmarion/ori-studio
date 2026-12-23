/**
 * The bar over the canvas: the view, the hand, and the angle the next crease is
 * drawn at, with the window that angle is set in. What else a screen puts on its
 * bar comes after them.
 */
import { useMemo, useRef, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ViewportToolbar,
  type ViewportToolbarGroupSpec,
} from '../../components/panels/ViewportToolbar';
import { ProtractorIcon } from '../../components/ui/ProtractorIcon';
import { useCpEditor } from '../../cp-editor/CpEditorContext';
import { shortcutLabelForAction } from '../../keyboard/shortcuts';
import { useShortcutStore } from '../../store/shortcutStore';
import { formatCreaseAngle, isClassicCreaseAngle } from '../foldAngle/activeCreaseAngle';
import { CreaseAngleField } from '../foldAngle/CreaseAngleField';
import { CreaseAnglePopover } from '../foldAngle/CreaseAnglePopover';
import { cpCamera } from '../renderer/cpCameraRegistry';
import { VIEW_ROTATION_STEP_RADIANS } from './cpEditingShortcuts';
import type { CpCanvasView } from './useCpCanvasView';
import type { CpEditingSession } from './useCpEditingSession';

export interface CpCanvasBarProps {
  session: CpEditingSession;
  view: CpCanvasView;
  /** What the screen adds, after the crease angle. */
  groups?: readonly ViewportToolbarGroupSpec[];
  /** `collapsed` for a screen that has something better for a phone's bar than the view. */
  phoneViewControls?: 'inline' | 'collapsed';
  /** Held by the screen, whose key or menu opens the window too. */
  creaseAngleOpen: boolean;
  onCreaseAngleOpenChange: (open: boolean) => void;
  /** What the crease angle's window keeps inside. */
  boundaryRef: RefObject<HTMLElement | null>;
}

const NO_GROUPS: readonly ViewportToolbarGroupSpec[] = [];
/** The menu of zoom levels gives a scale; the camera takes a percent. */
const setZoomLevel = (scale: number) => cpCamera()?.setZoomPercent(scale * 100);

export function CpCanvasBar({
  session,
  view,
  groups = NO_GROUPS,
  phoneViewControls,
  creaseAngleOpen,
  onCreaseAngleOpenChange,
  boundaryRef,
}: CpCanvasBarProps) {
  const { t } = useTranslation();
  const { panToolActive, togglePanTool } = session;
  const { creaseAngle, enterCreaseAngle } = session.tool;
  const patternOpen = useCpEditor((state) => state.document !== null);
  // The field the popover hangs off. A rect rather than the node, because that
  // is what `FloatingToolbar` anchors against.
  const creaseAngleAnchorRef = useRef<HTMLDivElement | null>(null);
  const shortcutOverrides = useShortcutStore((state) => state.overrides);
  const shortcutDefaultsSource = useShortcutStore((state) => state.defaultsSource);
  // Hints must name the key that actually fires, so they read the active layout.
  const shortcutResolution = useMemo(
    () => ({ overrides: shortcutOverrides, defaultsSource: shortcutDefaultsSource }),
    [shortcutOverrides, shortcutDefaultsSource]
  );

  // The crease angle is a readout you set and then draw against, so it earns a
  // place on the bar.
  const creaseAngleGroup: ViewportToolbarGroupSpec = {
    id: 'crease-angle',
    items: [
      {
        kind: 'node',
        id: 'crease-angle',
        // A text field cannot become a `role="menuitem"`, so it cannot
        // collapse — the coarse row below is the touch form of it.
        only: 'fine',
        node: (
          <CreaseAngleField
            degrees={creaseAngle}
            onChange={enterCreaseAngle}
            onOpenPopover={() => onCreaseAngleOpenChange(true)}
            shortcutLabel={shortcutLabelForAction('cp.setActiveCreaseAngle', shortcutResolution)}
            anchorRef={(element) => {
              creaseAngleAnchorRef.current = element;
            }}
          />
        ),
      },
      {
        kind: 'action',
        id: 'crease-angle',
        only: 'coarse',
        // Carries the live value, because on touch this row is the only
        // place the pen is visible at all.
        label: t('tools:creaseAngle.menuRow', 'Crease angle: {{angle}}', {
          angle: formatCreaseAngle(creaseAngle),
        }),
        icon: <ProtractorIcon size={14} />,
        // Deliberately **no** `checked`. This row opens a control; it is
        // not a mode you switch. `OverflowItem` reads any `checked` at all
        // as "this is a mode" and renders a `CheckboxItem`, which swaps
        // the icon for a tick and cancels the select so the menu stays
        // open for runs of layer toggles. Both were wrong here, and both
        // shipped: the row showed a tick instead of a protractor and did
        // not close when tapped.
        opensDialog: true,
        // A pen off 180 changes what every stroke does, and on a phone
        // there is nothing else on screen that says so — the field is not
        // rendered and the status readout is hidden outright. So the
        // trigger carries it, the same way it carries an active pan.
        unseenWhenCollapsed: !isClassicCreaseAngle(creaseAngle),
        onSelect: () => onCreaseAngleOpenChange(true),
      },
    ],
  };

  return (
    <>
      <ViewportToolbar
        ariaLabel={t('panels:creasePattern.viewportControls', 'Crease pattern viewport controls')}
        zoomPercent={view.zoomPercent}
        zoomIn={() => cpCamera()?.zoomIn()}
        zoomOut={() => cpCamera()?.zoomOut()}
        fitToView={() => cpCamera()?.fit()}
        setZoomLevel={setZoomLevel}
        panToolActive={panToolActive}
        togglePanTool={togglePanTool}
        panShortcutLabel={shortcutLabelForAction('viewport.pan', shortcutResolution)}
        viewRotation={view.rotation}
        rotateView={(direction) => cpCamera()?.rotateBy(direction * VIEW_ROTATION_STEP_RADIANS)}
        setViewRotation={(degrees) => cpCamera()?.rotateTo((degrees * Math.PI) / 180)}
        rotateCcwShortcutLabel={shortcutLabelForAction('viewport.rotateCcw', shortcutResolution)}
        rotateCwShortcutLabel={shortcutLabelForAction('viewport.rotateCw', shortcutResolution)}
        resetViewRotation={() => cpCamera()?.rotateReset()}
        groups={patternOpen ? [creaseAngleGroup, ...groups] : groups}
        phoneViewControls={phoneViewControls}
      />
      {/* Portals itself, so where it is mounted only decides its
          lifetime. Beside the bar rather than inside it because it
          outlives the field it anchors to: `Shift+A` opens it on a
          phone, where there is no field at all. */}
      {patternOpen && creaseAngleOpen && (
        <CreaseAnglePopover
          degrees={creaseAngle}
          onChange={enterCreaseAngle}
          onClose={() => onCreaseAngleOpenChange(false)}
          anchorRef={creaseAngleAnchorRef}
          boundaryRef={boundaryRef}
        />
      )}
    </>
  );
}
