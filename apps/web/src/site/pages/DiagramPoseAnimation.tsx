import { Pause, Play } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';
import styles from './DiagramPoseAnimation.module.css';

const reducedMotion = '(prefers-reduced-motion: reduce)';

function watchMotionPreference(update: () => void) {
  const preference = window.matchMedia(reducedMotion);
  preference.addEventListener('change', update);
  return () => preference.removeEventListener('change', update);
}

export function DiagramPoseAnimation({ src, alt }: { src: string; alt: string }) {
  const prefersStill = useSyncExternalStore(watchMotionPreference, () => window.matchMedia(reducedMotion).matches, () => false);
  const [playback, setPlayback] = useState<boolean>();
  const playing = playback ?? !prefersStill;
  const action = playing ? 'Show still image' : 'Play animation';
  return (
    <div className={styles.frame}>
      <picture>
        {playback === undefined && <source media={reducedMotion} srcSet={src + '.webp'} />}
        <img src={src + (playback === false ? '.webp' : '.gif')} alt={alt} width="740" height="400" loading="lazy" />
      </picture>
      <button type="button" onClick={() => setPlayback(!playing)} aria-label={action} title={action}>
        {playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
      </button>
    </div>
  );
}
