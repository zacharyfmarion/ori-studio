/**
 * The turn's rings on a 3D model (`implementation-plans/fold-3d-hold-still.md`,
 * section 5): each half on a canvas of its own, the far halves under the
 * paper and the near halves over it; the pill that names the ring in focus
 * with its angle; and the swatch a ring's field wears. Fold's Rotate tool
 * shows them on a 3D state, and Pose's 3D view over its viewport. They moved
 * out of Fold (`FoldRotateRings.tsx`) with no logic change, but for the
 * pill's angle: the host passes its turn (`turn`), where the pill read Fold's
 * pending turn (`implementation-plans/pose-floor-rotation.md`, section 3).
 * The `data-fold-*` attributes and the `--ring-*` properties keep their names
 * (L16), which the 3D bench finds the rings and their inks by.
 *
 * What they are laid on (`ground`) sets their inks, as it sets the floor's
 * look (L18): on Fold's pane the theme's colours, on Pose's stage, which is
 * white whatever the theme, fixed inks of the same hues. The pill and a
 * ring's swatch take the same word, so a ring and its key always match.
 */
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import type { Turn3d, TurnRing } from '../../paper3d/turn/turnGimbal';
import type { TurnRingsBinding } from '../../paper3d/turn/turnRingsSource';
import type { TurnRingFocus, TurnRingFocusStore } from '../../paper3d/turn/useTurnRings';
import {
  isTurnRingSegmentFar,
  type TurnRingSample,
  type TurnRingsDrawn,
} from '../../paper3d/turn/turnRings';
import { turnRingLabel } from '../../paper3d/turn/turnFields';
import { formatNumber } from '../../lib/geometry';
import type { PaperGround } from './paperGround';
import styles from './TurnRings.module.css';

/** A half of the rings: the far one, drawn under the paper, or the near one, over it. */
export type TurnRingsHalf = 'near' | 'far';

/** The rings' colours, as the module's custom properties resolve them in the theme and on the ground now. */
export interface TurnRingInks {
  frontBack: string;
  leftRight: string;
  spin: string;
  /** The line down the middle of the ring lit. */
  core: string;
}

/** The rings' drawing order, the one lit drawn last, over the others (the mockup's). */
const ORDER: readonly TurnRing[] = ['spin', 'leftRight', 'frontBack'];

function inksOf(element: Element): TurnRingInks {
  const style = getComputedStyle(element);
  const read = (name: string) => style.getPropertyValue(name).trim();
  return {
    frontBack: read('--ring-front-back'),
    leftRight: read('--ring-left-right'),
    spin: read('--ring-spin'),
    core: read('--ring-core'),
  };
}

/**
 * One half of a ring, as runs of its polyline: the segments on that half
 * ({@link isTurnRingSegmentFar}, which the grab reads too). Each segment is
 * drawn once, by one canvas or the other, so the two halves meet without a gap.
 */
function strokeRuns(
  context: CanvasRenderingContext2D,
  samples: readonly TurnRingSample[],
  near: boolean
): void {
  context.beginPath();
  let pen = false;
  for (let i = 0; i + 1 < samples.length; i += 1) {
    if (isTurnRingSegmentFar(samples, i) === near) {
      pen = false;
      continue;
    }
    const from = samples[i]!;
    const to = samples[i + 1]!;
    if (!pen) context.moveTo(from.x, from.y);
    context.lineTo(to.x, to.y);
    pen = true;
  }
  context.stroke();
}

/**
 * One half of the rings as a painted frame shows them
 * (`implementation-plans/fold-3d-hold-still.md`, section 5): the near halves
 * 2.5 px wide, the one under the pointer 4 px with a core, the one in hand
 * 5 px with a glow and a core; the far halves faint, 2 px at 0.38, the one lit
 * 3 px at 0.6. Never dashed: dashes mean valley folds. `cssPx` is the drawn
 * frame's px per CSS px, which every width is given in.
 */
export function drawTurnRingsHalf(
  context: CanvasRenderingContext2D,
  drawn: TurnRingsDrawn,
  half: TurnRingsHalf,
  focus: TurnRingFocus | null,
  inks: TurnRingInks,
  cssPx: number
): void {
  const near = half === 'near';
  const lit = focus?.ring ?? null;
  const order = lit === null ? ORDER : [...ORDER.filter((ring) => ring !== lit), lit];
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.setLineDash([]);
  for (const ring of order) {
    const samples = drawn.rings[ring].samples;
    const ink = inks[ring];
    const isLit = ring === lit;
    context.strokeStyle = ink;
    if (!near) {
      context.globalAlpha = isLit ? 0.6 : 0.38;
      context.lineWidth = (isLit ? 3 : 2) * cssPx;
      strokeRuns(context, samples, false);
      continue;
    }
    context.globalAlpha = 1;
    if (isLit && focus?.dragging) {
      context.shadowColor = ink;
      context.shadowBlur = 10 * cssPx;
      context.lineWidth = 5 * cssPx;
      strokeRuns(context, samples, true);
      context.shadowBlur = 0;
      context.shadowColor = 'transparent';
      context.strokeStyle = inks.core;
      context.lineWidth = 1.5 * cssPx;
      strokeRuns(context, samples, true);
    } else if (isLit) {
      context.lineWidth = 4 * cssPx;
      strokeRuns(context, samples, true);
      context.strokeStyle = inks.core;
      context.globalAlpha = 0.55;
      context.lineWidth = cssPx;
      strokeRuns(context, samples, true);
    } else {
      context.lineWidth = 2.5 * cssPx;
      strokeRuns(context, samples, true);
    }
  }
  context.globalAlpha = 1;
}

/** What a rings canvas shows: everything {@link drawTurnRingsHalf} draws from, but the theme's inks. */
interface RingsShown {
  drawn: TurnRingsDrawn | null;
  ring: TurnRing | null;
  dragging: boolean;
  /** The canvas's width on screen, CSS px, which the widths are given in. */
  box: number;
}

function sameRingsShown(a: RingsShown, b: RingsShown): boolean {
  return a.drawn === b.drawn && a.ring === b.ring && a.dragging === b.dragging && a.box === b.box;
}

/**
 * A half of the rings on its canvas, drawn when a frame is painted and when
 * the ring lit changes: outside React, at the worker's rate. The canvas is
 * the drawn frame's size, so the rings sit on the picture px for px.
 *
 * Drawn only when what it shows changes ({@link RingsShown}): the pointer
 * moving along a ring moves the pill alone. Chromium flushes a 2D canvas to
 * the GPU process after every task that draws on it, and waits on that
 * process when the canvases are drawn more often than the page is; with the
 * simulator keeping it busy, the same rings drawn again blocked the main
 * thread (`implementation-plans/fold-3d-hold-still.md`, stage 4).
 */
function useRingsCanvas(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  half: TurnRingsHalf,
  binding: TurnRingsBinding,
  focus: TurnRingFocusStore,
  inkKey: string,
  ground: PaperGround
): void {
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d') ?? null;
    if (!canvas || !context) return;
    // Read again when the theme changes (`inkKey`), or the ground the canvas carries, which gives it its own inks.
    const inks = inksOf(canvas);
    let shown: RingsShown | null = null;
    const draw = () => {
      const drawn = binding.drawn();
      const lit = focus.focus();
      const next: RingsShown = {
        drawn,
        ring: lit?.ring ?? null,
        dragging: lit?.dragging ?? false,
        box: drawn ? canvas.clientWidth : 0,
      };
      if (shown && sameRingsShown(shown, next)) return;
      shown = next;
      if (!drawn) {
        context.clearRect(0, 0, canvas.width, canvas.height);
        return;
      }
      const { width, height } = drawn.camera;
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      context.clearRect(0, 0, width, height);
      drawTurnRingsHalf(context, drawn, half, lit, inks, next.box > 0 ? width / next.box : 1);
    };
    // A context the browser lost comes back blank: drawn again, though nothing else changed.
    const restored = () => {
      shown = null;
      draw();
    };
    draw();
    const stopDrawn = binding.subscribe(draw);
    const stopFocus = focus.subscribe(draw);
    canvas.addEventListener('contextrestored', restored);
    return () => {
      stopDrawn();
      stopFocus();
      canvas.removeEventListener('contextrestored', restored);
    };
  }, [canvasRef, half, binding, focus, inkKey, ground]);
}

export interface TurnRingsProps {
  binding: TurnRingsBinding;
  /** The ring under the pointer or in hand (`useTurnRings`). */
  focus: TurnRingFocusStore;
  /** Theme colours are DOM-resolved; they are read again when this changes. */
  inkKey: string;
  /**
   * What the rings are laid on, which sets their inks: `'pane'`, the
   * default, the theme's colours (Fold's 3D pane); `'stage'`, fixed inks of
   * the same hues, which read on Pose's stage in any theme.
   */
  ground?: PaperGround;
}

/** The near halves': the rings', and the turn whose angles the pill shows. */
export interface TurnRingsOverProps extends TurnRingsProps {
  /** The turn the rings set, the host's (Fold's pending turn): the pill shows the ring in focus's angle in it. */
  turn: Turn3d;
}

/**
 * The rings' far halves, under the paper (Fold's `FoldPlacedPaper`, Pose's
 * stage under its canvas), whose canvas is clear where there is none, and
 * over the floor, which carries Fold's pane's ground and lies on Pose's stage.
 */
export function TurnRingsUnder({ binding, focus, inkKey, ground = 'pane' }: TurnRingsProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  useRingsCanvas(canvasRef, 'far', binding, focus, inkKey, ground);
  return (
    <canvas
      ref={canvasRef}
      className={styles.rings}
      data-half="far"
      data-ground={ground}
      data-fold-rings="far"
      aria-hidden="true"
    />
  );
}

/** How far the pill keeps from the pane's edges, CSS px. */
const PILL_MARGIN = 8;

/** The ring under the pointer, or in hand, named beside the pointer with its angle in `turn`, ringed in its ink on `ground`. */
function TurnRingPill({
  focus,
  turn,
  ground,
}: {
  focus: TurnRingFocus;
  turn: Turn3d;
  ground: PaperGround;
}) {
  const { t } = useTranslation();
  const angle = turn[focus.ring];
  const ref = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const pill = ref.current;
    const pane = pill?.offsetParent;
    if (!pill || !(pane instanceof HTMLElement)) return;
    const x = Math.min(
      Math.max(PILL_MARGIN, focus.x + 16),
      pane.clientWidth - pill.offsetWidth - PILL_MARGIN
    );
    const y = Math.min(
      Math.max(PILL_MARGIN, focus.y - 34),
      pane.clientHeight - pill.offsetHeight - PILL_MARGIN
    );
    pill.style.transform = `translate(${x}px, ${y}px)`;
  });
  const tenths = Math.round(angle * 10) / 10;
  return (
    <div
      ref={ref}
      className={styles.pill}
      data-ring={focus.ring}
      data-ground={ground}
      data-fold-ring-pill=""
      aria-hidden="true"
    >
      {t('tools:fold.rotate.ringPill', '{{ring}} {{angle}}°', {
        ring: turnRingLabel(t, focus.ring),
        angle: formatNumber(tenths === 0 ? 0 : tenths, 1),
      })}
    </div>
  );
}

/**
 * The rings' near halves, over the paper and the tools' canvas, and the pill.
 * Mounted in the pane itself, whose pointer leaving it lights nothing.
 */
export function TurnRingsOver({
  binding,
  focus,
  inkKey,
  ground = 'pane',
  turn,
}: TurnRingsOverProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  useRingsCanvas(canvasRef, 'near', binding, focus, inkKey, ground);
  const focused = useSyncExternalStore(focus.subscribe, focus.focus);
  useEffect(() => {
    const pane = canvasRef.current?.parentElement;
    if (!pane) return;
    pane.addEventListener('pointerleave', focus.leave);
    return () => pane.removeEventListener('pointerleave', focus.leave);
  }, [focus]);
  return (
    <>
      <canvas
        ref={canvasRef}
        className={styles.rings}
        data-half="near"
        data-ground={ground}
        data-fold-rings="near"
        aria-hidden="true"
      />
      {focused && <TurnRingPill focus={focused} turn={turn} ground={ground} />}
    </>
  );
}

/**
 * A ring's colour, beside its field (Fold's 3D Rotate window, Pose's Step
 * pane): its ink on `ground`, what its rings are laid on, wherever the field
 * itself sits.
 */
export function TurnRingSwatch({
  ring,
  ground = 'pane',
}: {
  ring: TurnRing;
  ground?: PaperGround;
}) {
  return (
    <span className={styles.swatch} data-ring={ring} data-ground={ground} aria-hidden="true" />
  );
}
