import type { CSSProperties } from 'react';
import styles from './FestiveTrim.module.css';

/**
 * Whether the decorations are up: `up` or `none` where the date is known, and `held` on
 * the prerendered page, which is built long before it is read. Held, they are in the
 * markup and out of sight, for `seo/staticPaintBody.ts` to show.
 */
export type FestiveTrimState = 'up' | 'held' | 'none';

const FLAKE_COUNT = 26;

/**
 * Where one flake falls and how it looks.
 *
 * Multiples of these two fractions fill a square evenly without lining up, so the flakes
 * are scattered and the same on every render — the live page replaces the prerendered
 * one on screen, and flakes that moved would show it.
 */
function flakeStyle(index: number): CSSProperties {
  const across = (index * 0.7549) % 1;
  const down = (index * 0.5698) % 1;
  const depth = (index * 0.618) % 1;
  return {
    '--across': `${(across * 100).toFixed(1)}%`,
    '--down': down.toFixed(3),
    '--size': `${(8 + depth * 9).toFixed(1)}px`,
    '--seconds': `${(34 - depth * 14).toFixed(1)}s`,
    '--drift': `${(index % 2 === 0 ? 1 : -1) * (24 + (index % 5) * 9)}px`,
    '--turn': `${(index * 25) % 60}deg`,
    '--strength': (0.3 + depth * 0.4).toFixed(2),
  } as CSSProperties;
}

const FLAKES = Array.from({ length: FLAKE_COUNT }, (_, index) => flakeStyle(index));

/**
 * The start screen's holiday decorations: a string of lights and folded-paper ornaments
 * across the top of it, and paper snow falling behind it.
 *
 * Nothing here is content, so it is hidden from assistive technology and takes no clicks.
 * It is all styles, with nothing to run per frame, and it keeps still for a reader who
 * asked for less motion. When it is up is `festiveSeason.ts`.
 */
export function FestiveTrim({ state }: { state: FestiveTrimState }) {
  if (state === 'none') return null;
  return (
    <div className={styles.trim} aria-hidden="true" data-festive-trim="" hidden={state === 'held'}>
      <div className={styles.snow}>
        {FLAKES.map((style, index) => (
          <i key={index} className={styles.flake} style={style} />
        ))}
      </div>
      <div className={styles.garland}>
        <i className={styles.lights} data-set="a" />
        <i className={styles.lights} data-set="b" />
      </div>
    </div>
  );
}
