import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { DiagramTurnedBy } from '../../analytics';
import { nearestStop, signedTurn, type RotationStops } from '../../diagram/capture/rotationStops';
import { storedTurnOf } from '../../diagram/capture/stepTurn';
import { altModifierLabel } from '../../lib/platform';
import { FieldRow } from '../ui/fieldRows';
import { GestureSlider } from '../ui/GestureSlider';
import { NumberField } from '../ui/NumberField';
import styles from './DiagramStepRotationRow.module.css';

/** A dragged thumb settles on a stop this many degrees away. */
const SNAP_DEG = 3;
/** An arrow key's turn, and with Shift, or Page Up and Down, the large one: the old field's step. */
const KEY_STEP_DEG = 1;
const LARGE_KEY_STEP_DEG = 15;
/** Turns this close are the same turn. */
const SAME_TURN_DEG = 0.0005;

/** A turn the thumb is dragged to away from any stop, or typed: to a tenth of a degree. */
const tenth = (degrees: number) => Math.round(degrees * 10) / 10;

/** Where a turn sits along the track, from −180° at its start to 180° at its end. */
const along = (position: number) => `${((position + 180) / 360) * 100}%`;

/** The keys that turn the slider, and by how much (Shift for the large turn on an arrow). */
function keyTurn(event: KeyboardEvent): number | undefined {
  const step = event.shiftKey ? LARGE_KEY_STEP_DEG : KEY_STEP_DEG;
  switch (event.key) {
    case 'ArrowRight':
    case 'ArrowUp':
      return step;
    case 'ArrowLeft':
    case 'ArrowDown':
      return -step;
    case 'PageUp':
      return LARGE_KEY_STEP_DEG;
    case 'PageDown':
      return -LARGE_KEY_STEP_DEG;
    default:
      return undefined;
  }
}

/** One tick under the track: a stop, at its place along it. */
interface Tick {
  position: number;
  upright: boolean;
}

/**
 * The stops as ticks along the track, an upright one taller where it is also
 * straight; a stop at 180° at both ends, which are the same turn.
 */
function ticksOf(stops: RotationStops): Tick[] {
  const ticks: Tick[] = stops.upright.map((position) => ({ position, upright: true }));
  for (const position of stops.straight) {
    if (!ticks.some((tick) => Math.abs(tick.position - position) < 0.05)) ticks.push({ position, upright: false });
  }
  for (const tick of [...ticks]) if (tick.position === 180) ticks.push({ ...tick, position: -180 });
  return ticks.sort((a, b) => a.position - b.position);
}

/**
 * A crease pattern's or a flat fold's turn as a slider (Zach, 2026-11-30;
 * `implementation-plans/diagram-rotation-slider.md`), a linked pattern's and
 * a Fold step's alike: −180° to 180°, 0° in the middle. Dragged, the picture
 * turns with the thumb (`onPreview`), which settles on a stop as it passes —
 * a turn that stands one of the fold's long edges straight, or, taller, one
 * that stands it upright on a mirror axis — unless Option is held; let go,
 * the turn is committed once. Beside it, the number takes any angle typed, to
 * a tenth of a degree; a typed 307° is −53°. The arrow keys turn a degree,
 * with Shift 15°. The step stores its turn in [0°, 360°), as it always has.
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
  onCommit: (degrees: number, input: DiagramTurnedBy) => Promise<unknown> | void;
  /** A drag let go where it began: nothing to commit, and the preview comes down. */
  onCancel?: () => void;
  /** The slider is about to be used — the pointer over it, or the focus in it: get the stops ready. */
  onPrepare?: () => void;
}) {
  const { t } = useTranslation();
  // Where the thumb is while it is held, or let go and not landed yet: null shows the step's own turn.
  const [held, setHeld] = useState<number | null>(null);
  const position = held ?? signedTurn(turn);
  const shown = signedTurn(position);
  const drag = useRef({ from: 0, to: 0, input: 'drag' as DiagramTurnedBy, free: false });
  // Each turn asked for: a commit that lands after a newer one began leaves the thumb to it.
  const asked = useRef(0);
  const allStops = useMemo(() => [...stops.straight, ...stops.upright], [stops]);
  const ticks = useMemo(() => ticksOf(stops), [stops]);

  const commit = (to: number, input: DiagramTurnedBy) => {
    const ours = ++asked.current;
    setHeld(to);
    const release = () => {
      if (asked.current === ours) setHeld(null);
    };
    const landed = onCommit(storedTurnOf(to), input);
    if (landed) void landed.then(release, release);
    else release();
  };

  // Option frees the thumb from the stops: read off the drag's own events, which carry it whatever has focus.
  const notePointer = (event: PointerEvent) => {
    drag.current.free = event.altKey;
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (disabled || !(event.target instanceof HTMLInputElement) || event.target.type !== 'range') return;
    const by = keyTurn(event);
    if (by === undefined) return;
    event.preventDefault();
    const to = signedTurn(shown + by);
    onPreview?.(to);
    commit(to, 'key');
  };

  const valueText =
    shown >= 0
      ? t('panels:diagram.pose.degrees', '{{degrees}}° clockwise', { degrees: tenth(shown) })
      : t('panels:diagram.pose.degreesCounterclockwise', '{{degrees}}° counterclockwise', { degrees: tenth(-shown) });

  return (
    <FieldRow
      label={t('panels:diagram.pose.rotation', 'Rotation')}
      kind="slider"
      disabled={disabled}
      readout={
        <NumberField
          className={styles.readout}
          label={t('panels:diagram.pose.rotationDegrees', 'Rotation in degrees')}
          value={tenth(shown)}
          step={KEY_STEP_DEG}
          suffix="°"
          steppers={false}
          minChars={6}
          disabled={disabled}
          normalize={(degrees) => signedTurn(tenth(degrees))}
          onCommit={(degrees) => {
            if (Math.abs(signedTurn(degrees - shown)) >= SAME_TURN_DEG) commit(signedTurn(degrees), 'typed');
          }}
        />
      }
    >
      <div
        className={styles.slider}
        title={
          allStops.length > 0
            ? t('panels:diagram.pose.rotationFree', '{{modifier}}-drag to turn freely', { modifier: altModifierLabel() })
            : undefined
        }
        onPointerEnter={onPrepare}
        onFocus={onPrepare}
        onPointerDown={notePointer}
        onPointerMove={notePointer}
        onKeyDown={onKeyDown}
      >
        <GestureSlider
          className={styles.input}
          min={-180}
          max={180}
          step={0.001}
          value={position}
          fillFrom={0}
          disabled={disabled}
          aria-label={t('panels:diagram.pose.rotation', 'Rotation')}
          aria-valuetext={valueText}
          commitLabel=""
          onGestureStart={() => {
            if (disabled) return false;
            // A turn still landing leaves the thumb to this drag.
            asked.current += 1;
            drag.current = { ...drag.current, from: position, to: position, input: 'drag' };
            return true;
          }}
          onChange={(raw) => {
            const stop = drag.current.free ? null : nearestStop(allStops, raw, SNAP_DEG);
            // 180° is both ends of the track: the thumb stays at the end it was dragged toward.
            const to = stop === null ? tenth(raw) : stop === 180 && raw < 0 ? -180 : stop;
            drag.current.to = to;
            drag.current.input = stop === null ? 'drag' : 'stop';
            setHeld(to);
            onPreview?.(signedTurn(to));
          }}
          onGestureCommit={() => {
            const { from, to, input } = drag.current;
            if (Math.abs(signedTurn(to - from)) < SAME_TURN_DEG) {
              setHeld(null);
              onCancel?.();
              return;
            }
            commit(to, input);
          }}
        />
        {ticks.length > 0 && (
          <span className={styles.ticks} aria-hidden="true">
            {ticks.map((tick) => (
              <span
                key={`${tick.upright ? 'upright' : 'straight'}:${tick.position}`}
                className={styles.tick}
                style={{ left: along(tick.position) }}
                data-upright={tick.upright || undefined}
                data-on={Math.abs(tick.position - position) < 0.05 || undefined}
              />
            ))}
          </span>
        )}
      </div>
    </FieldRow>
  );
}
