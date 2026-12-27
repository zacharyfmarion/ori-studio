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
import { isPaperStepPart, penOf, type PaperLinePart } from './paperParts';
import styles from './PaperSamples.module.css';

/** The finest line a sample draws, in px: a pen of a tenth of a point is still a line. */
const FINEST_PX = 0.6;

/** A line of a style, as its pen draws it, on the side of the paper it is seen on. */
export function LineSample({ style, part }: { style: PaperStyle; part: PaperLinePart }) {
  const pen = penOf(style, part);
  const hidden = part === 'auxCreases' && !style.auxCreases.visible;
  return (
    <svg className={styles.sample} data-sheet="" viewBox="0 0 46 26" aria-hidden="true">
      <rect
        width="46"
        height="26"
        fill={isPaperStepPart(part) ? style.paper.back : style.paper.front}
      />
      {!hidden && (
        <path
          d={part === 'arrows' ? 'M8 19C14 10 24 7 33 9' : 'M6 13H40'}
          fill="none"
          stroke={pen.color}
          strokeWidth={Math.max(FINEST_PX, ptToDevicePx(pen.width, 1))}
          strokeDasharray={penDashDevicePx(pen, 1)?.join(' ')}
          strokeLinecap={pen.cap}
        />
      )}
      {part === 'arrows' && <path d="M40 10.5 31.5 13.5 33.5 9.3 31 5.3Z" fill={pen.color} />}
    </svg>
  );
}

/** Two facets of the front of the paper, turned either way in the style's light. */
export function LightSample({ style }: { style: PaperStyle }) {
  const { light } = style;
  const lit = (normal: Vec3) =>
    paperFaceFill(
      style,
      'front',
      light.enabled
        ? shadeFor(normal, lightVector(light.azimuth, light.elevation), lightStrength(light))
        : 1
    );
  return (
    <svg className={styles.sample} viewBox="0 0 46 26" aria-hidden="true">
      <path d="M2 23 23 3V23Z" fill={lit([-0.6, 0, 0.8])} />
      <path d="M23 3 44 23H23Z" fill={lit([0.6, 0, 0.8])} />
      <path className={styles.edge} d="M2 23 23 3 44 23Z" />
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
