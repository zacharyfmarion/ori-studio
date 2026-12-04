import { useId, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { track, type LandingFeatureId } from '../../analytics';
import styles from './DiagramFeature.module.css';

export interface DiagramFeatureView {
  label: string;
  picture: ReactNode;
  caption: string;
  credit?: ReactNode;
}

/** Each illustration can be explored independently as the reader moves down the page. */
export function DiagramFeature({
  feature, title, body, views, initial = 0, control = 'choices', reverse = false,
}: {
  feature: LandingFeatureId;
  title: string;
  body: string;
  views: readonly DiagramFeatureView[];
  initial?: number;
  control?: 'choices' | 'slideshow' | 'fold-percent';
  reverse?: boolean;
}) {
  const [index, setIndex] = useState(initial);
  const explored = useRef(false);
  const headingId = useId();
  const pictureId = useId();
  const sliderId = useId();
  const view = views[index];

  function select(next: number) {
    setIndex(next);
    if (next !== index && !explored.current) {
      track('landing feature opened', { feature });
      explored.current = true;
    }
  }

  return (
    <section id={feature} className={styles.feature} data-reverse={reverse || undefined} aria-labelledby={headingId}>
      <div className={styles.copy}>
        <h3 id={headingId}>{title}</h3>
        <p>{body}</p>
        {control === 'slideshow' ? (
          <div className={styles.slideshow} role="group" aria-label="Pose examples" lang="en">
            <button type="button" aria-label="Previous model" aria-controls={pictureId}
              onClick={() => select((index + views.length - 1) % views.length)}>
              <ChevronLeft size={19} aria-hidden="true" />
            </button>
            <span aria-live="polite" aria-atomic="true">
              {view.label} <small>{index + 1} / {views.length}</small>
            </span>
            <button type="button" aria-label="Next model" aria-controls={pictureId}
              onClick={() => select((index + 1) % views.length)}>
              <ChevronRight size={19} aria-hidden="true" />
            </button>
          </div>
        ) : control === 'fold-percent' ? (
          <div className={styles.slider}>
            <label htmlFor={sliderId} lang="en">{'Fold amount'}</label>
            <output htmlFor={sliderId}>{view.label}</output>
            <input
              id={sliderId} type="range" min={0} max={100} step={100 / (views.length - 1)} value={100 * index / (views.length - 1)}
              aria-valuetext={view.label} aria-controls={pictureId}
              onChange={(event) => select(Math.round(event.currentTarget.valueAsNumber * (views.length - 1) / 100))}
            />
          </div>
        ) : (
          <div className={styles.choices} role="group" aria-labelledby={headingId} lang="en">
            {views.map((choice, i) => (
              <button key={choice.label} type="button" aria-pressed={index === i} aria-controls={pictureId} onClick={() => select(i)}>
                {choice.label}
              </button>
            ))}
          </div>
        )}
      </div>
      <figure className={styles.figure} id={pictureId}>
        <div className={styles.stage}>{view.picture}</div>
        <figcaption>
          <span lang="en">{view.caption}</span>
          {view.credit && <span className={styles.credit}>{view.credit}</span>}
        </figcaption>
      </figure>
    </section>
  );
}
