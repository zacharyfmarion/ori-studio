import { Pause, Play } from 'lucide-react';
import {
  type CSSProperties,
  type KeyboardEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { track } from '../../analytics';
import styles from './FoldSequencePlayer.module.css';
import { SEQUENCE_STRIP, type SequenceStepKind } from './foldPageFigures';
import { ProductPlate } from './ProductPage';

const { states, cellWidth, cellHeight } = SEQUENCE_STRIP;
const LAST = states.length - 1;

/**
 * The state the page opens on, in the prerendered copy as in the browser: the flat sheet,
 * where the steps start, so the page a reader is sent is the one that starts to play.
 */
const OPENING = 0;

/**
 * What a reader who asked for less motion is shown instead, since nothing plays for them
 * and a blank sheet says nothing: the folded model, beside every crease that made it.
 */
const STILL = LAST;

/** How long a step is on show while the steps play; the last one longer, before the sheet starts over. */
const STEP_MS = 1500;
const LAST_STEP_MS = 3200;

/** The state after `step` as the steps play: the next one, and after the folded model the sheet again. */
const after = (step: number) => (step === LAST ? 0 : step + 1);

/** How much of a card its paper fills. */
const CARD_FILL = 0.86;

/** A cell's proportions, which the strips' windows take from the strips rather than repeat. */
const CELL_SHAPE = { '--cell-shape': `${cellWidth} / ${cellHeight}` } as CSSProperties;

/**
 * One cell of a strip. The strip is as many cells wide as it has states and slides under
 * a window the shape of one, so the window shows a state and nothing of its neighbours.
 */
function StripCell({
  src,
  at,
  alt,
  className,
  style,
}: {
  src: string;
  at: number;
  alt: string;
  className: string;
  style?: CSSProperties;
}) {
  return (
    <span className={className} style={style}>
      <img
        src={src}
        alt={alt}
        width={cellWidth * states.length}
        height={cellHeight}
        style={{ transform: `translateX(${(-at / states.length) * 100}%)` }}
        draggable={false}
      />
    </span>
  );
}

/**
 * A state on its card, as the workspace's own step cards show one: fitted, where the
 * panes above keep the paper's size. The cell is scaled until the paper's longer side
 * fills the card, and the card crops the empty rest of the cell.
 *
 * The cell's window is given both its sides, each a share of the square card. Given only
 * its height, Firefox and Safari make a positioned box as wide as what is in it, here the
 * whole strip, rather than take the width from the box's shape.
 */
function CardPicture({ step }: { step: number }) {
  const fit = (CARD_FILL * cellHeight) / states[step].extent;
  return (
    <span className={styles.thumb}>
      <StripCell
        className={styles.thumbCell}
        style={{
          width: `${((fit * cellWidth) / cellHeight) * 100}%`,
          height: `${fit * 100}%`,
        }}
        src={SEQUENCE_STRIP.folded}
        at={step}
        alt=""
      />
    </span>
  );
}

/**
 * A swan, folded: every step of a real sequence, the folded paper beside its crease
 * pattern, as the Fold workspace keeps them. The steps play from the flat sheet, on their
 * own, until the reader picks one, and do not play at all for a reader who has asked for
 * less motion: theirs is the folded model, still, until they press Play.
 */
export function FoldSequencePlayer() {
  const { t } = useTranslation();
  const [at, setAt] = useState<number>(OPENING);
  const [playing, setPlaying] = useState(false);
  const explored = useRef(false);
  const cards = useRef<Array<HTMLButtonElement | null>>([]);
  const panesId = useId();

  // Nothing plays in the prerendered page: the steps start once the script runs, from the
  // sheet that page already shows. A reader who prefers reduced motion gets the still in
  // their place, and so does a browser that cannot say which the reader prefers. In a layout
  // effect, so the reader who gets the still never sees the sheet for a frame before it.
  useLayoutEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === false) setPlaying(true);
    else setAt(STILL);
  }, []);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => setAt(after), at === LAST ? LAST_STEP_MS : STEP_MS);
    return () => window.clearTimeout(timer);
  }, [playing, at]);

  function explore() {
    if (explored.current) return;
    explored.current = true;
    track('landing feature opened', { feature: 'fold-sequence' });
  }

  /** The reader picks a step: it is theirs from here, so the steps stop playing. */
  function choose(next: number, focus = false) {
    setPlaying(false);
    setAt(next);
    explore();
    if (focus) cards.current[next]?.focus();
  }

  function onKeyDown(event: KeyboardEvent) {
    const next =
      event.key === 'ArrowRight'
        ? Math.min(at + 1, LAST)
        : event.key === 'ArrowLeft'
          ? Math.max(at - 1, 0)
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? LAST
              : null;
    if (next === null) return;
    event.preventDefault();
    choose(next, true);
  }

  // Each step's instruction, in the words the workspace gives it.
  const sentences: Record<SequenceStepKind, string> = {
    sheet: t('site:fold.player.sheet', 'Start with a square, front side up.'),
    precrease: t('site:fold.player.precrease', 'Fold and unfold.'),
    valley: t('site:fold.player.valley', 'Valley fold.'),
    mountain: t('site:fold.player.mountain', 'Mountain fold.'),
    outsideReverse: t('site:fold.player.outsideReverse', 'Outside reverse fold.'),
  };
  const place = (step: number) =>
    step === 0
      ? t('site:fold.player.flat', 'Flat sheet')
      : t('site:fold.player.place', 'Step {{number}} of {{total}}', {
          number: step,
          total: LAST,
        });

  return (
    <ProductPlate caption={[t('site:fold.player.model', 'Traditional origami swan'), place(at)]}>
      <div className={styles.player} style={CELL_SHAPE}>
        <div className={styles.panes} id={panesId} role="tabpanel">
          <div className={styles.pane}>
            <span className={styles.label}>{t('site:fold.player.folded', 'Folded paper')}</span>
            <StripCell
              className={styles.cell}
              src={SEQUENCE_STRIP.folded}
              at={at}
              alt={t('site:fold.player.foldedAlt', 'The swan’s paper as folded at this step.')}
            />
          </div>
          <div className={styles.pane}>
            <span className={styles.label}>{t('site:fold.player.pattern', 'Crease pattern')}</span>
            <StripCell
              className={styles.cell}
              src={SEQUENCE_STRIP.pattern}
              at={at}
              alt={t(
                'site:fold.player.patternAlt',
                'The swan’s crease pattern at this step: mountain folds red, valley folds blue, and the creases the step made dashed.'
              )}
            />
          </div>
        </div>
        <div className={styles.controls}>
          <button
            type="button"
            className={styles.play}
            aria-label={
              playing
                ? t('site:fold.player.pause', 'Pause')
                : t('site:fold.player.play', 'Play the steps')
            }
            onClick={() => {
              // Play is answered on the paper at once, not a step's wait later: the next
              // step, or from the folded model the sheet again.
              if (!playing) setAt(after);
              setPlaying(!playing);
              explore();
            }}
          >
            {playing ? (
              <Pause size={15} aria-hidden="true" />
            ) : (
              <Play size={15} aria-hidden="true" />
            )}
          </button>
          <p className={styles.sentence}>{sentences[states[at].kind]}</p>
        </div>
        <div
          className={styles.strip}
          role="tablist"
          aria-label={t('site:fold.player.steps', 'Steps')}
          onKeyDown={onKeyDown}
        >
          {states.map(({ kind }, step) => (
            <button
              key={step}
              ref={(card) => {
                cards.current[step] = card;
              }}
              type="button"
              role="tab"
              className={styles.card}
              aria-selected={step === at}
              aria-controls={panesId}
              aria-label={t('site:fold.player.card', '{{place}}: {{instruction}}', {
                place: place(step),
                instruction: sentences[kind],
              })}
              tabIndex={step === at ? 0 : -1}
              onClick={() => choose(step)}
            >
              <CardPicture step={step} />
            </button>
          ))}
        </div>
      </div>
    </ProductPlate>
  );
}
