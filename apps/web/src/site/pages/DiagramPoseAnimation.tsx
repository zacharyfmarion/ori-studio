import { Pause, Play } from 'lucide-react';
import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import styles from './DiagramPoseAnimation.module.css';

const reducedMotion = '(prefers-reduced-motion: reduce)';

function watchMotionPreference(update: () => void) {
  const preference = window.matchMedia(reducedMotion);
  preference.addEventListener('change', update);
  return () => preference.removeEventListener('change', update);
}

/**
 * A recorded gesture in the Pose view, as a slide of a carousel: it fills the slide's
 * frame, with its own play and pause and, where the model is somebody's design, the
 * credit, on the paper it was recorded against.
 */
export function DiagramPoseAnimation({
  src,
  alt,
  credit,
}: {
  src: string;
  alt: string;
  credit?: ReactNode;
}) {
  const { t } = useTranslation();
  const prefersStill = useSyncExternalStore(
    watchMotionPreference,
    () => window.matchMedia(reducedMotion).matches,
    () => false
  );
  const [playback, setPlayback] = useState<boolean>();
  const playing = playback ?? !prefersStill;
  const action = playing
    ? t('site:diagrams.pose.still', 'Show still image')
    : t('site:diagrams.pose.play', 'Play animation');
  return (
    <div className={styles.frame}>
      <picture>
        {playback === undefined && <source media={reducedMotion} srcSet={src + '.webp'} />}
        <img
          src={src + (playback === false ? '.webp' : '.gif')}
          alt={alt}
          width="1480"
          height="800"
          loading="lazy"
        />
      </picture>
      {credit && <span className={styles.credit}>{credit}</span>}
      <button
        type="button"
        onClick={() => setPlayback(!playing)}
        aria-label={action}
        title={action}
      >
        {playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
      </button>
    </div>
  );
}
