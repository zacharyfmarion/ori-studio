import type { DiagramPlayer } from '../../player/diagramPlayer';
import { button, icon, make, mark, measure } from './element';
import styles from './foldSlider.module.css';
import { fillIn, type PageWords } from './pageWords';

const TRIANGLE = 'M8 5l11 7-11 7z';
const BARS = 'M7 5h4v14H7zM13 5h4v14h-4z';
const AGAIN = 'M4 11V9a3 3 0 0 1 3-3h11M15 3l3 3-3 3M20 13v2a3 3 0 0 1-3 3H6M9 21l-3-3 3-3';

const PACES: readonly (readonly [pace: number, text: string])[] = [
  [1, '1×'],
  [0.5, '½×'],
  [0.25, '¼×'],
];
/** The slider's own positions, and how far an arrow key takes it. */
const POSITIONS = 1000;
const KEYS: Readonly<Record<string, number>> = {
  ArrowRight: 0.05,
  ArrowUp: 0.05,
  ArrowLeft: -0.05,
  ArrowDown: -0.05,
};
/** So near an end it is there. */
const AT_END = 0.005;

/** Folds a step: by itself, by hand from before to after, or over and over. */
export function foldSlider(player: DiagramPlayer, words: PageWords) {
  const togglePlay = () => void (player.isPlaying ? player.pause() : player.play());
  const play = button({ class: styles.play }, togglePlay, icon(TRIANGLE), icon(BARS));
  const range = make('input', {
    class: styles.range,
    type: 'range',
    min: 0,
    max: POSITIONS,
    value: 0,
    'aria-label': words.howFolded,
  });
  range.addEventListener('input', () => player.setFolded(Number(range.value) / POSITIONS));
  range.addEventListener('keydown', (event) => {
    const by = KEYS[event.key];
    if (!by || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    player.setFolded(player.folded + by);
  });
  const ticks = make('div', { class: styles.ticks });
  const before = button({}, () => void player.foldTo(0), words.before);
  const after = button({}, () => void player.foldTo(1), words.after);
  const again = button(
    { class: styles.again, 'aria-label': words.repeatEach, title: words.repeatEach },
    () => player.setRepeating(!player.isRepeating),
    icon(AGAIN),
    make('span', {}, words.repeat)
  );
  const pace = button({ class: styles.pace, title: words.speed }, () => {
    const k = PACES.findIndex(([one]) => one === player.pace);
    player.setPace(PACES[(k + 1) % PACES.length]![0]);
  });
  const element = make(
    'div',
    { class: styles.slider },
    play,
    make(
      'div',
      { class: styles.track },
      range,
      ticks,
      make('div', { class: styles.ends }, before, after)
    ),
    again,
    pace,
    make('p', { class: styles.quiet }, words.isPicture)
  );

  return {
    element,
    togglePlay,
    /** Another step has come up. */
    show() {
      mark(element, 'motion', player.motion);
      ticks.replaceChildren(
        ...player.timeline.legs.slice(1).map(({ from }) => {
          const tick = make('i');
          measure(tick, { at: from });
          return tick;
        })
      );
    },
    follow() {
      const { folded, isPlaying, isRepeating } = player;
      range.value = String(Math.round(folded * POSITIONS));
      measure(range, { at: folded });
      const percent = Math.round(100 * folded);
      range.setAttribute('aria-valuetext', fillIn(words.folded, { percent }));
      before.setAttribute('aria-pressed', String(folded < AT_END));
      after.setAttribute('aria-pressed', String(folded > 1 - AT_END));
      mark(play, 'playing', isPlaying);
      const playName = isPlaying ? words.pause : words.play;
      play.setAttribute('aria-label', playName);
      play.title = playName;
      again.setAttribute('aria-pressed', String(isRepeating));
      const text = PACES.find(([one]) => one === player.pace)![1];
      if (pace.textContent !== text) pace.textContent = text;
      pace.setAttribute('aria-label', `${words.speed}, ${text}`);
    },
  };
}
