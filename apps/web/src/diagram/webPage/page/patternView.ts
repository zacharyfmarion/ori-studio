import type { PaperScene } from '../../../lib/paper/paperScene';
import { DEFAULT_MOUNTAIN_COLOR, DEFAULT_VALLEY_COLOR } from '../../../lib/paper/paperStyle';
import { onDensityChange } from '../../../lib/screenDensity';
import { drawCreasePattern, hasOwnFolds } from '../../player/creasePatternCanvas';
import { make, mark } from './element';
import { taggedParts, type PageWords } from './pageWords';
import styles from './patternView.module.css';
import { screenRatio } from './screenRatio';

const COLORS: Readonly<Record<string, string>> = {
  m: DEFAULT_MOUNTAIN_COLOR,
  v: DEFAULT_VALLEY_COLOR,
};

/** Smaller than this, in CSS pixels, it has no words under it. */
const WITH_WORDS = { width: 320, height: 240 };
const WORDS_HEIGHT = 44;

/** A step's crease pattern, with what its colors are where there is room for that. */
export function patternView(words: PageWords) {
  const canvas = make('canvas', { class: styles.canvas, role: 'img', 'aria-label': words.pattern });
  const legend = make('figcaption', { class: styles.legend });
  const element = make('figure', { class: styles.pattern }, canvas, legend);
  let pattern: PaperScene | null = null;
  let corner = { width: 0, height: 0 };

  const draw = () => {
    const { clientWidth, clientHeight } = element;
    const isLarge = clientWidth >= WITH_WORDS.width && clientHeight >= WITH_WORDS.height;
    drawCreasePattern(canvas, pattern, {
      ratio: screenRatio(),
      foot: Math.max(corner.height, isLarge ? WORDS_HEIGHT : 0),
    });
    legend.hidden = pattern !== null && !isLarge;
    legend.style.marginRight = `${corner.width}px`;
    mark(element, 'empty', pattern === null);
  };
  new ResizeObserver(draw).observe(element);
  onDensityChange(draw);

  const folds = () =>
    taggedParts(words.patternFolds).map(({ tag, text }) => {
      const color = tag && COLORS[tag];
      return color ? make('span', { style: `color: ${color}` }, text) : text;
    });

  return {
    element,
    show(next: PaperScene | null) {
      pattern = next;
      legend.replaceChildren(
        ...(!next
          ? [words.noPattern]
          : hasOwnFolds(next)
            ? [...folds(), ' ', words.patternBright]
            : folds())
      );
      draw();
    },
    /** Something of this size lies over its corner at the bottom right: it keeps clear of it. */
    setCorner(next: { width: number; height: number } | null) {
      const { width, height } = next ?? { width: 0, height: 0 };
      if (width === corner.width && height === corner.height) return;
      corner = { width, height };
      draw();
    },
  };
}
