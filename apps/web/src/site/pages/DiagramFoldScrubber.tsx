import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { track } from '../../analytics';
import styles from './DiagramFoldScrubber.module.css';

const ART = '/diagram-samples/features/rose-simulation.webp';

/** One capture every five percent, from the open sheet to the collapsed step. */
const FRAMES = 21;
const COLUMNS = 3;
const ROWS = FRAMES / COLUMNS;

/**
 * The slider for the simulated fold, as its two halves: the control that sits under a
 * feature's words, and the picture it scrubs.
 *
 * A hook rather than a component because the two halves live in different columns of the
 * feature's layout and share one number.
 *
 * Nothing moves when the slider does. The frames are one image, packed three across, so
 * scrubbing never waits on a request; one caption speaks for the whole collapse; and the
 * readout holds the width of "100%". Before, each of those changed with the value, and the
 * words beside the picture re-centred against a figure that kept changing height.
 */
export function useDiagramFoldScrubber(initial = 14) {
  const { t } = useTranslation();
  const [frame, setFrame] = useState(initial);
  const explored = useRef(false);
  const sliderId = useId();
  const pictureId = useId();
  const amount = frame * 5;

  function select(next: number) {
    setFrame(next);
    if (next !== frame && !explored.current) {
      track('landing feature opened', { feature: 'diagrams-simulate' });
      explored.current = true;
    }
  }

  const control = (
    <div className={styles.slider}>
      <label htmlFor={sliderId}>{t('site:diagrams.simulate.amount', 'Fold amount')}</label>
      <output htmlFor={sliderId}>{amount + '%'}</output>
      <input
        id={sliderId}
        type="range"
        min={0}
        max={100}
        step={5}
        value={amount}
        aria-valuetext={amount + '%'}
        aria-controls={pictureId}
        onChange={(event) => select(Math.round(event.currentTarget.valueAsNumber / 5))}
      />
    </div>
  );

  const picture = (
    <figure className={styles.figure} id={pictureId}>
      <div className={styles.stage}>
        <img
          src={ART}
          alt={t(
            'site:diagrams.simulate.alt',
            'Kawasaki Rose, step 16, simulated at {{amount}}% folded.',
            {
              amount,
            }
          )}
          width="2664"
          height="3360"
          loading="lazy"
          decoding="async"
          style={{
            width: COLUMNS * 100 + '%',
            height: ROWS * 100 + '%',
            left: -(frame % COLUMNS) * 100 + '%',
            top: -Math.floor(frame / COLUMNS) * 100 + '%',
          }}
        />
      </div>
      <figcaption>
        {t(
          'site:diagrams.simulate.caption',
          'This example shows part of the Kawasaki Rose collapse.'
        )}
      </figcaption>
    </figure>
  );

  return { control, picture };
}
