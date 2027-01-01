import type { Hex } from '../../../lib/paper/paperStyle';
import { button, make } from './element';
import { PAPER_COLORS } from './pageColors';
import type { PageWords } from './pageWords';
import styles from './paperPicker.module.css';
import { viewSection } from './viewSection';

/** The colors a reader can have the paper in, its author's first. */
export function paperPicker(
  drawn: Hex,
  words: Pick<PageWords, 'paperColors' | 'paperColor'>,
  onPick: (color: Hex) => void
) {
  const colors = [['drawn', drawn] as const, ...PAPER_COLORS];
  const show = (picked: number) =>
    buttons.forEach((one, k) => one.setAttribute('aria-pressed', String(k === picked)));
  const buttons = colors.map(([name, color], k) => {
    const label = words.paperColors[name];
    return button(
      { class: styles.color, style: `--color: ${color}`, 'aria-label': label, title: label },
      () => {
        show(k);
        onPick(color);
      }
    );
  });
  show(0);
  const colorsOf = { class: styles.colors, role: 'group', 'aria-label': words.paperColor };
  return viewSection(words.paperColor, null, make('div', colorsOf, ...buttons));
}
