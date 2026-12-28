/**
 * Where the light comes from, aimed on a disc instead of typed as two angles.
 *
 * The disc is a picture of the light it sets: the highlight is drawn where the
 * light is, so aiming it is dragging the shine across a sphere rather than
 * guessing which of 322° and 43° is the one to change. Its name says the two
 * angles.
 *
 * A drag is one gesture — `onAdjust` per pointer move, `onCommit` at the end —
 * so it can count once and settle once, the way the colour pickers do. Arrow
 * keys step it instead, each press a write of its own.
 */
import {
  useCallback,
  useRef,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useTranslation } from 'react-i18next';
import {
  lightAtDiscOffset,
  lightDiscPoint,
  LIGHT_DISC_SIZE,
  stepLight,
} from '../../lib/paper/paperLightDisc';
import { lightStrength, type PaperLight, type PaperStyle } from '../../lib/paper/paperStyle';
import { paperFaceFill } from '../../lib/paper/paperSvg';
import styles from './PaperLightDisc.module.css';

/** The angles as the accessible name states them, and a readout beside the disc: whole degrees. */
export function formatLightDegrees(degrees: number): string {
  return `${Math.round(degrees)}°`;
}

/** Which way an arrow key moves the light, as steps of azimuth and elevation. */
function arrowStep(key: string): { azimuth: number; elevation: number } | null {
  switch (key) {
    case 'ArrowLeft':
      return { azimuth: -1, elevation: 0 };
    case 'ArrowRight':
      return { azimuth: 1, elevation: 0 };
    // Up is toward the view axis: the light straightens rather than travelling
    // north, which is what the disc shows a press doing.
    case 'ArrowUp':
      return { azimuth: 0, elevation: 1 };
    case 'ArrowDown':
      return { azimuth: 0, elevation: -1 };
    default:
      return null;
  }
}

/** A ball of the front of a style's paper, where the light is and across from it, at full strength. */
const LIT_SHADE = 1.08;
const DIM_SHADE = 0.55;

function ballColors(style: PaperStyle, light: PaperLight) {
  const strength = light.enabled ? lightStrength(light) : 0;
  const shaded = (shade: number) => paperFaceFill(style, 'front', 1 + (shade - 1) * strength);
  return { '--lit': shaded(LIT_SHADE), '--dim': shaded(DIM_SHADE) };
}

export function PaperLightDisc({
  light,
  paper,
  size = 'md',
  disabled = false,
  onAdjust,
  onSet,
  onCommit,
}: {
  light: PaperLight;
  /** The style whose paper the disc is a ball of. Without one it is a grey one. */
  paper?: PaperStyle;
  /** `lg` is a phone's, for a finger. */
  size?: 'md' | 'lg';
  disabled?: boolean;
  /** A continuous write: one pointer move of a drag. */
  onAdjust: (light: PaperLight) => void;
  /** A discrete write: one arrow press. */
  onSet: (light: PaperLight) => void;
  /** The end of a drag. */
  onCommit?: () => void;
}) {
  const { t } = useTranslation();
  const discRef = useRef<HTMLButtonElement>(null);
  const dragging = useRef<number | null>(null);
  const point = lightDiscPoint(light);

  // The disc is square and the handle is placed as a fraction of it, so one
  // pair of percentages serves both the gradient's centre and the handle.
  const style = {
    '--light-x': `${(point.x / LIGHT_DISC_SIZE) * 100}%`,
    '--light-y': `${(point.y / LIGHT_DISC_SIZE) * 100}%`,
    ...(paper && ballColors(paper, light)),
  } as CSSProperties;

  const aimAt = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>) => {
      const rect = discRef.current?.getBoundingClientRect();
      if (!rect || rect.width === 0) return;
      // Through the rect rather than the constant: the disc is 104 px until a
      // browser zoom or its size says otherwise.
      const scale = LIGHT_DISC_SIZE / rect.width;
      const dx = (event.clientX - (rect.left + rect.width / 2)) * scale;
      const dy = (event.clientY - (rect.top + rect.height / 2)) * scale;
      onAdjust({ ...light, ...lightAtDiscOffset(dx, dy) });
    },
    [light, onAdjust]
  );

  const end = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (dragging.current !== event.pointerId) return;
    dragging.current = null;
    if (discRef.current?.hasPointerCapture?.(event.pointerId)) {
      discRef.current.releasePointerCapture(event.pointerId);
    }
    onCommit?.();
  };

  return (
    <button
      ref={discRef}
      type="button"
      className={styles.disc}
      data-size={size}
      data-paper={paper ? '' : undefined}
      style={style}
      disabled={disabled}
      aria-label={t(
        'dialogs:settings.paper.light.disc',
        'Light direction: azimuth {{azimuth}}, elevation {{elevation}}',
        {
          azimuth: formatLightDegrees(light.azimuth),
          elevation: formatLightDegrees(light.elevation),
        }
      )}
      onPointerDown={(event) => {
        if (disabled) return;
        // The press is the first sample of the drag, so the light jumps to
        // where the disc was clicked rather than waiting for a move.
        dragging.current = event.pointerId;
        try {
          discRef.current?.setPointerCapture?.(event.pointerId);
        } catch {
          // No live pointer to capture (a synthetic event); the moves still
          // reach the disc.
        }
        aimAt(event);
      }}
      onPointerMove={(event) => {
        if (dragging.current !== event.pointerId) return;
        aimAt(event);
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onKeyDown={(event) => {
        const step = arrowStep(event.key);
        if (!step) return;
        event.preventDefault();
        onSet(stepLight(light, step.azimuth, step.elevation));
      }}
    >
      <span className={styles.handle} aria-hidden="true" />
    </button>
  );
}
