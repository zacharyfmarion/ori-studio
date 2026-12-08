import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { track } from '../../analytics';
import styles from './DiagramFoldScrubber.module.css';

const ART = '/diagram-samples/features/rose-simulation.webp';

/** One capture every five percent, from the open sheet to the collapsed step. */
const FRAMES = 21;
const COLUMNS = 3;
const ROWS = FRAMES / COLUMNS;

/** The caption a frame wears: one for each quarter of the fold. */
function captionIndex(frame: number): number {
  return Math.round((frame * 5) / 25);
}

/**
 * The slider for the simulated fold, as its two halves: the control that sits under a
 * feature's words, and the picture it scrubs.
 *
 * A hook rather than a component because the two halves live in different columns of the
 * feature's layout and share one number.
 *
 * Nothing moves when the slider does. The frames are one image, packed three across, so
 * scrubbing never waits on a request; every caption is laid in the same cell with only the
 * current one shown, so the figure is as tall as its longest caption at every position;
 * and the readout holds the width of "100%". Before, each of those changed with the value,
 * and the words beside the picture re-centred against a figure that kept changing height.
 */
export function useDiagramFoldScrubber(initial = 14) {
  const { t } = useTranslation();
  const [frame, setFrame] = useState(initial);
  const explored = useRef(false);
  const sliderId = useId();
  const pictureId = useId();
  const amount = frame * 5;
  const current = captionIndex(frame);
  // One for each quarter of the fold, open sheet first.
  const captions = [
    t(
      'site:diagrams.simulate.open',
      'Start with the rose crease pattern open. Four sets of creases meet around the small center square.'
    ),
    t(
      'site:diagrams.simulate.quarter',
      'The corners rise off the table as the paper starts to bend around the center.'
    ),
    t(
      'site:diagrams.simulate.half',
      'Four ridges rise around the center. You can still trace each one back to its crease in the open sheet.'
    ),
    t(
      'site:diagrams.simulate.threeQuarters',
      'The white underside comes into view between the ridges as the corners tuck in.'
    ),
    t(
      'site:diagrams.simulate.folded',
      'The four ridges form a pinwheel around the center. The white side of the paper peeks through the openings.'
    ),
  ];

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
        {captions.map((caption, index) => (
          // The ones not showing still take their room, and are read by nobody.
          <span
            key={index}
            data-current={index === current || undefined}
            aria-hidden={index !== current || undefined}
          >
            {caption}
          </span>
        ))}
      </figcaption>
    </figure>
  );

  return { control, picture };
}
