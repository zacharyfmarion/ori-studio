import { useId, useRef, useState, type ReactNode } from 'react';
import { track, type LandingFeatureId } from '../../analytics';
import styles from './DiagramFeature.module.css';

export interface DiagramFeatureView {
  label: string;
  picture: ReactNode;
  caption: string;
}

/** Each illustration can be explored independently as the reader moves down the page. */
export function DiagramFeature({
  feature, title, body, views, initial = 0, slider = false, credit, reverse = false,
}: {
  feature: LandingFeatureId;
  title: string;
  body: string;
  views: readonly DiagramFeatureView[];
  initial?: number;
  slider?: boolean;
  credit?: ReactNode;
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
    <section className={styles.feature} data-reverse={reverse || undefined} aria-labelledby={headingId}>
      <div className={styles.copy}>
        <h3 id={headingId}>{title}</h3>
        <p>{body}</p>
        {slider ? (
          <div className={styles.slider}>
            <label htmlFor={sliderId} lang="en">{'Fold amount'}</label>
            <output htmlFor={sliderId}>{view.label}</output>
            <input
              id={sliderId} type="range" min={0} max={views.length - 1} step={1} value={index}
              aria-valuetext={view.label} aria-controls={pictureId}
              onChange={(event) => select(Number(event.currentTarget.value))}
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
          {credit && <span className={styles.credit}>{credit}</span>}
        </figcaption>
      </figure>
    </section>
  );
}
