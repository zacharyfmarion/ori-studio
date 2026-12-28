import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type { DiagramTurnedBy } from '../../analytics';
import { SAME_STOP_DEG, type RotationStops } from '../../diagram/capture/rotationStops';
import { storedTurnOf } from '../../diagram/capture/stepTurn';
import { SliderRow, type SliderRowDetent } from '../ui/fieldRows/SliderRow';
import styles from './DiagramStepRotationRow.module.css';

/** A turn as the readout's field holds it: to a tenth of a degree, as a typed turn is kept. */
const tenths = (turn: number) => String(Number(turn.toFixed(1)));

/** A turn as the readout says it. */
const degrees = (turn: number) => `${tenths(turn)}°`;

/** The turn whose text is the widest the row shows, "359.9°": the readout's box is sized for it. */
const WIDEST_TURN = 359.9;

/** A turn this close to a stop is on it: a drag that snaps takes the stop's own value. */
const ON_STOP_DEG = 0.0005;

/**
 * The stops as the slider's detents, an upright one strong where it is also
 * straight (a straight one within `SAME_STOP_DEG` of it is it), each named
 * on hover; 0° at both ends of the track, which are the same turn.
 */
function detentsOf(stops: RotationStops, t: TFunction): SliderRowDetent[] {
  const detents: SliderRowDetent[] = stops.upright.map((value) => ({
    value,
    strong: true,
    title: t('panels:diagram.pose.stopUpright', 'Upright: {{angle}}', { angle: degrees(value) }),
  }));
  for (const value of stops.straight) {
    if (detents.some((detent) => Math.abs(detent.value - value) < SAME_STOP_DEG)) continue;
    detents.push({
      value,
      title: t('panels:diagram.pose.stopStraight', 'Straight: {{angle}}', {
        angle: degrees(value),
      }),
    });
  }
  const zero = detents.find((detent) => detent.value === 0);
  if (zero) detents.push({ ...zero, value: 360 });
  return detents;
}

/**
 * A crease pattern's or a flat fold's turn as a slider (Zach, 2026-11-30;
 * `implementation-plans/diagram-rotation-slider.md`), a linked pattern's and
 * a Fold step's alike: the shared slider row (`SliderRow`), as the Fold
 * angle's, from 0° to 360°. Dragged, the picture turns with the thumb
 * (`onPreview`), which snaps to a stop near it — a turn that stands one of
 * the fold's long edges straight, or, strong, one that stands it upright on
 * a mirror axis; let go, the turn is committed once. The arrow keys turn a
 * degree, with Shift 15°, and the readout opens a field for an exact angle
 * (a typed −90° is 270°).
 *
 * Until a committed turn lands the thumb stays where it was let go, so it
 * never jumps back to the turn being replaced.
 */
export function DiagramStepRotationRow({
  turn,
  stops,
  disabled,
  onPreview,
  onCommit,
  onCancel,
  onPrepare,
}: {
  /** The step's turn, degrees clockwise in [0°, 360°). */
  turn: number;
  stops: RotationStops;
  disabled: boolean;
  /** Show the picture at a turn before it is committed; absent where no picture shows one (the Pages view). */
  onPreview?: (degrees: number) => void;
  /** Commit a turn, degrees clockwise in [0°, 360°), as one undo step: settled once it has landed. */
  onCommit: (degrees: number, turnedBy: DiagramTurnedBy) => Promise<unknown> | void;
  /** A drag let go where it began: nothing to commit, and the preview comes down. */
  onCancel?: () => void;
  /** The slider is about to be used — the pointer over it, or the focus in it: get the stops ready. */
  onPrepare?: () => void;
}) {
  const { t } = useTranslation();
  // A turn committed and not landed yet: the slider shows it, never the turn being replaced.
  const [pending, setPending] = useState<number | null>(null);
  // Each turn asked for: a commit that lands after a newer one leaves the slider to it.
  const asked = useRef(0);
  // Where a drag is, until it is let go.
  const dragged = useRef<number | null>(null);
  const shown = pending ?? turn;
  const detents = useMemo(() => detentsOf(stops, t), [stops, t]);

  const commit = (to: number, turnedBy: DiagramTurnedBy) => {
    const ours = ++asked.current;
    setPending(to);
    const release = () => {
      if (asked.current === ours) setPending(null);
    };
    const landed = onCommit(storedTurnOf(to), turnedBy);
    if (landed) void landed.then(release, release);
    else release();
  };

  return (
    // Lays out nothing of its own: the row is the section's.
    <div className={styles.row} onPointerEnter={onPrepare} onFocus={onPrepare}>
      <SliderRow
        label={t('panels:diagram.pose.rotation', 'Rotation')}
        value={shown}
        min={0}
        max={360}
        step={1}
        bigStep={15}
        wrap
        detents={detents}
        format={degrees}
        valueText={(value) =>
          t('panels:diagram.pose.degrees', '{{degrees}}° clockwise', {
            degrees: Number(value.toFixed(1)),
          })
        }
        exact={{
          label: t('panels:diagram.pose.rotationExact', 'Exact rotation, in degrees'),
          title: t('panels:diagram.pose.rotationExactHint', 'Type an exact angle'),
          // A stop finer than a tenth stays put when the field closes as it opened (`SliderRow`).
          text: tenths,
          widest: WIDEST_TURN,
        }}
        disabled={disabled}
        onDrag={(value) => {
          if (value !== null) {
            dragged.current = value;
            onPreview?.(value);
            return;
          }
          // Let go where it began: nothing follows to commit.
          if (dragged.current === shown) onCancel?.();
          dragged.current = null;
        }}
        onCommit={(value, input) => {
          if (input === 'typed') {
            // Any angle typed, to a tenth of a degree (Zach, 2026-10-05): a 22.5° design stands at 157.5°.
            commit(Math.round(value * 10) / 10, 'typed');
            return;
          }
          commit(
            value,
            detents.some((detent) => Math.abs(detent.value - value) < ON_STOP_DEG)
              ? 'stop'
              : 'slider'
          );
        }}
      />
    </div>
  );
}
