/** The small drawings Settings ▸ Paper names things with: a line, the light, a style, a dash. */
import { shadeFor } from '@treemaker/origami-simulator';
import {
  lightStrength,
  ptToDevicePx,
  type PaperStyle,
  type PenCap,
} from '../../../lib/paper/paperStyle';
import { lightVector, penDashDevicePx, type Vec3 } from '../../../lib/paper/paperStyleResolve';
import { paperFaceFill } from '../../../lib/paper/paperSvg';
import { penShown, type PaperLinePart } from './paperParts';
import type { LivePaperStyles } from './paperStyleHistory';
import { usePaperStyleOnScreen } from './usePaperStyleOnScreen';
import styles from './PaperSamples.module.css';

/** The finest line a sample draws, in px: a pen of a tenth of a point is still a line. */
const FINEST_PX = 0.6;

/**
 * A line as its pen draws it, across the front of the paper and the back; the paper alone where the
 * style does not show it.
 */
export function LineSample({ part, live }: { part: PaperLinePart; live: LivePaperStyles }) {
  const pen = usePaperStyleOnScreen(live, (style) => penShown(style, part));
  const paper = usePaperStyleOnScreen(live, (style) => style.paper);
  return (
    <svg className={styles.sample} data-sheet="" viewBox="0 0 52 28" aria-hidden="true">
      {/* All of it: where two halves met, what is behind them would show between. */}
      <rect width="52" height="28" fill={paper.back} />
      <rect width="26" height="28" fill={paper.front} />
      {pen && (
        <path
          d={part === 'arrows' ? 'M8 21C15 11 27 7 38 9.5' : 'M5 14H47'}
          fill="none"
          stroke={pen.color}
          strokeWidth={Math.max(FINEST_PX, ptToDevicePx(pen.width, 1))}
          strokeDasharray={penDashDevicePx(pen, 1)?.join(' ')}
          strokeLinecap={pen.cap}
        />
      )}
      {pen && part === 'arrows' && (
        <path d="M45 11.5 36.5 14 38.5 9.8 36.2 5.8Z" fill={pen.color} />
      )}
    </svg>
  );
}

/** Two facets of the front of the paper, turned either way in the style's light. */
export function LightSample({ live }: { live: LivePaperStyles }) {
  const light = usePaperStyleOnScreen(live, (style) => style.light);
  const paper = usePaperStyleOnScreen(live, (style) => style.paper);
  const lit = (normal: Vec3) =>
    paperFaceFill(
      { paper },
      'front',
      light.enabled
        ? shadeFor(normal, lightVector(light.azimuth, light.elevation), lightStrength(light))
        : 1
    );
  return (
    <svg className={styles.sample} viewBox="0 0 52 28" aria-hidden="true">
      <path d="M3 25 26 4V25Z" fill={lit([-0.6, 0, 0.8])} />
      <path d="M26 4 49 25H26Z" fill={lit([0.6, 0, 0.8])} />
      <path className={styles.edge} d="M3 25 26 4 49 25Z" />
    </svg>
  );
}

/** A style in a glance: a sheet of its front with a corner folded over to its back. */
export function StyleSwatch({ style }: { style: PaperStyle }) {
  const sheet =
    'M1.5 3a1.5 1.5 0 0 1 1.5-1.5h12A1.5 1.5 0 0 1 16.5 3v5.5l-8 8H3A1.5 1.5 0 0 1 1.5 15Z';
  return (
    <svg className={styles.swatch} viewBox="0 0 18 18" aria-hidden="true">
      <path d={sheet} fill={style.paper.front} />
      <path d="M16.5 8.5H10A1.5 1.5 0 0 0 8.5 10v6.5Z" fill={style.paper.back} />
      <path className={styles.edge} d={sheet} />
    </svg>
  );
}

/** A dash as a line of the text's colour. */
export function DashSample({ dash, cap }: { dash: readonly number[] | null; cap: PenCap }) {
  const width = 1.6;
  return (
    <svg className={styles.dash} viewBox="0 0 56 12" aria-hidden="true">
      <path
        d="M1 6H55"
        fill="none"
        stroke="currentColor"
        strokeWidth={width}
        strokeDasharray={dash?.map((run) => run * width).join(' ')}
        strokeLinecap={cap}
      />
    </svg>
  );
}
