import { FOLD_VIDEO_RATES, type FoldVideoSpeed } from '../../../fold/video/foldVideo';
import { FOLD_VIDEO_RATE } from '../../../fold/video/foldVideoSettings';
import { choice } from './choice';
import { make } from './element';
import type { PageWords } from './pageWords';
import { range } from './range';
import styles from './speedPanel.module.css';
import { viewSection } from './viewSection';

const SPEEDS = ['slow', 'normal', 'fast'] as const satisfies readonly FoldVideoSpeed[];

/** Twice as fast is as far along the slider anywhere on it. */
const { min, max, step } = FOLD_VIDEO_RATE;
const shareOf = (rate: number) => Math.log(rate / min) / Math.log(max / min);
const rateAt = (share: number) =>
  FOLD_VIDEO_RATE.normalize(step * Math.round((min * (max / min) ** share) / step));

/** How fast a step folds, as one chooses it for a video. `rate` is as fast as it does at first. */
export function speedPanel(
  rate: number,
  words: Pick<PageWords, 'speed' | 'speeds' | 'ownSpeed'>,
  onPick: (rate: number) => void
) {
  const speeds = choice(
    words.speed,
    [...SPEEDS, 'custom' as const].map((speed) => [speed, words.speeds[speed]] as const),
    // One of the reader's own starts from the speed it was.
    (speed) => pick(speed, speed === 'custom' ? rate : FOLD_VIDEO_RATES[speed])
  );
  const slider = range(words.ownSpeed, 'plain', (share) => pick('custom', rateAt(share)));
  const value = make('output', { class: styles.value });
  const own = make('div', { class: styles.own }, slider.element, value);

  const show = (speed: FoldVideoSpeed | 'custom') => {
    speeds.show(speed);
    own.hidden = speed !== 'custom';
    value.textContent = `${rate}×`;
    slider.show(shareOf(rate), value.textContent);
  };
  const pick = (speed: FoldVideoSpeed | 'custom', next: number) => {
    rate = next;
    show(speed);
    onPick(rate);
  };
  show(SPEEDS.find((speed) => FOLD_VIDEO_RATES[speed] === rate) ?? 'custom');
  return viewSection(words.speed, null, speeds.element, own);
}
