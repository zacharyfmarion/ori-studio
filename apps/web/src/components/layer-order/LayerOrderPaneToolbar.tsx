import { Maximize2, Pin, RotateCcw, RotateCw, ZoomIn, ZoomOut } from 'lucide-react';
import { IconButton } from '../ui/IconButton';
import { Toolbar, ToolbarGroup, ToolbarSeparator } from '../ui/Toolbar';
import styles from './LayerOrderPaneToolbar.module.css';

/** The folded pane's Rotate Left and Right: what they are called, and what a press does. */
export interface LayerOrderPaneRotate {
  readonly leftLabel: string;
  readonly rightLabel: string;
  /** 15° anticlockwise (`left`) or clockwise (`right`), as the pane shows the paper. */
  readonly onTurn: (direction: 'left' | 'right') => void;
}

/** The crease pattern pane's Hold still pin (D2): pressing it arms a pick of the face that stays put. */
export interface LayerOrderPaneHold {
  /** The pin's name ("Hold still"). */
  readonly label: string;
  /** The one line shown above the bar while the pin is pressed ("Pick the face that stays put"). */
  readonly tip: string;
  readonly pressed: boolean;
  readonly disabled: boolean;
  /** Pressed again, it lets go (D3). */
  readonly onToggle: () => void;
}

/** What one pane's bar says and does: its own zoom, and Fit, which frames both panes. */
export interface LayerOrderPaneToolbarProps {
  /** The bar's name ("Crease pattern view"). */
  readonly label: string;
  readonly zoomOutLabel: string;
  readonly zoomInLabel: string;
  /** The percentage's name: what pressing it does ("Reset the crease pattern zoom"). */
  readonly resetLabel: string;
  readonly fitLabel: string;
  readonly zoomPercent: number;
  readonly onZoomOut: () => void;
  readonly onZoomIn: () => void;
  /** Back to actual size: 100%. */
  readonly onReset: () => void;
  /** Fit both panes. */
  readonly onFit: () => void;
  /** The folded pane's Rotate Left and Right, after Fit; left out on the crease pattern, which never turns. */
  readonly rotate?: LayerOrderPaneRotate;
  /** The crease pattern pane's Hold still pin, after Fit; left out where the host offers none, and on the folded pane. */
  readonly hold?: LayerOrderPaneHold;
}

/**
 * A Layer order pane's own zoom bar (A3, Round3:384-425): zoom out, the
 * percentage (pressing it is back to 100%), zoom in, and Fit, which frames
 * both panes; on the folded pane, Rotate Left and Right after it, which turn
 * the folded figure for the host to take with Apply; on the crease pattern,
 * for a host that offers it, the Hold still pin, with a tip above the bar
 * while it is pressed. Each pane has one, floating along its bottom edge, so
 * each zooms on its own; a phone's panes have none (D6), and are pinched and
 * double-tapped instead.
 *
 * A `Toolbar` of the app's icon buttons, as the viewport bar is; not that bar
 * itself, which is the workspaces' (`components/panels/`), whose readout is a
 * preset menu where this one resets. Rotate's icons and words are the
 * Diagram's Pose controls' (`DiagramLinkedPoseControls`); the pin's icon is
 * the simulator's (`simulatorToolIcons.ts`).
 *
 * The tip grows the bar's place upward from the pane's bottom edge, so the
 * bar never moves as it comes and goes.
 */
export function LayerOrderPaneToolbar({
  label,
  zoomOutLabel,
  zoomInLabel,
  resetLabel,
  fitLabel,
  zoomPercent,
  onZoomOut,
  onZoomIn,
  onReset,
  onFit,
  rotate,
  hold,
}: LayerOrderPaneToolbarProps) {
  return (
    <div className={styles.placement}>
      {hold?.pressed && (
        <p className={styles.tip} role="status">
          {hold.tip}
        </p>
      )}
      <div className={styles.bar}>
        <Toolbar aria-label={label}>
          <ToolbarGroup>
            <IconButton size="sm" variant="toolbar" aria-label={zoomOutLabel} onClick={onZoomOut}>
              <ZoomOut size={14} />
            </IconButton>
            <button
              type="button"
              className={styles.percent}
              aria-label={resetLabel}
              title={resetLabel}
              onClick={onReset}
            >
              {Math.round(zoomPercent)}%
            </button>
            <IconButton size="sm" variant="toolbar" aria-label={zoomInLabel} onClick={onZoomIn}>
              <ZoomIn size={14} />
            </IconButton>
          </ToolbarGroup>
          <ToolbarSeparator />
          <ToolbarGroup>
            <IconButton size="sm" variant="toolbar" aria-label={fitLabel} onClick={onFit}>
              <Maximize2 size={14} />
            </IconButton>
          </ToolbarGroup>
          {rotate && (
            <>
              <ToolbarSeparator />
              <ToolbarGroup>
                <IconButton
                  size="sm"
                  variant="toolbar"
                  aria-label={rotate.leftLabel}
                  onClick={() => rotate.onTurn('left')}
                >
                  <RotateCcw size={14} />
                </IconButton>
                <IconButton
                  size="sm"
                  variant="toolbar"
                  aria-label={rotate.rightLabel}
                  onClick={() => rotate.onTurn('right')}
                >
                  <RotateCw size={14} />
                </IconButton>
              </ToolbarGroup>
            </>
          )}
          {hold && (
            <>
              <ToolbarSeparator />
              <ToolbarGroup>
                <IconButton
                  size="sm"
                  variant="toolbar"
                  aria-label={hold.label}
                  aria-pressed={hold.pressed}
                  isActive={hold.pressed}
                  disabled={hold.disabled}
                  onClick={hold.onToggle}
                >
                  <Pin size={14} />
                </IconButton>
              </ToolbarGroup>
            </>
          )}
        </Toolbar>
      </div>
    </div>
  );
}
