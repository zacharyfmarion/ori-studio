import type { SpreadKeep, SpreadKind } from '../../../cp-workspace/folded/foldedLayerSpread';
import type { DiagramPlayer } from '../../player/diagramPlayer';
import { choice } from './choice';
import { button, make, mark, measure } from './element';
import { layerPad } from './layerPad';
import styles from './layerPanel.module.css';
import type { PageWords } from './pageWords';
import { viewSection } from './viewSection';

const KINDS = ['connected', 'affine', 'depth'] as const satisfies readonly SpreadKind[];
const KEEPS = ['top', 'bottom'] as const satisfies readonly SpreadKeep[];
const POSITIONS = 1000;
/** Whose way of spreading layers Affine is. */
const AFFINE = 'https://kei-morisue.github.io/step-folder/';

/** How far the layers of the model are open, and how. */
export function layerPanel(player: DiagramPlayer, words: PageWords) {
  const drawn = button({ class: styles.drawn }, () => player.resetLayers(), words.asDrawn);
  const range = make('input', {
    class: styles.range,
    type: 'range',
    min: 0,
    max: POSITIONS,
    'aria-label': words.howApart,
  });
  range.addEventListener('input', () => player.setApart(Number(range.value) / POSITIONS));
  const kinds = choice(
    words.spreadBy,
    KINDS.map((kind) => [kind, words.spreads[kind]] as const),
    (kind) => player.setLayerKind(kind)
  );
  const pad = layerPad(words.whichWay, (at) => player.pointLayers(at));
  const says = make('p', { class: styles.says });
  const keeps = choice(
    words.keepStill,
    KEEPS.map((keep) => [keep, words[keep]] as const),
    (keep) => player.setKeep(keep)
  );
  const held = make(
    'div',
    { class: styles.held },
    make('span', {}, words.keepStill),
    make('div', { class: styles.keeps }, keeps.element),
    make('a', { href: AFFINE, target: '_blank', rel: 'noopener' }, words.affineCredit)
  );
  const body = make(
    'div',
    { class: styles.body },
    range,
    make(
      'div',
      { class: styles.ends },
      make('span', {}, words.flat),
      make('span', {}, words.apart)
    ),
    make('p', { class: styles.name }, words.spreadBy),
    kinds.element
  );
  const element = viewSection(
    words.layers,
    drawn,
    body,
    make('div', { class: styles.way }, pad.element, says),
    held
  );

  return {
    element,
    follow() {
      const { layers } = player;
      const canOpen = layers?.canOpen ?? false;
      const {
        kind,
        pad: at,
        keep,
      } = layers?.way ?? { kind: 'connected', pad: [0, 0], keep: 'top' };
      const apart = layers?.apart ?? 0;
      drawn.disabled = !player.hasOwnLayers;
      // Nothing here to spread: what is there stays where it is, out of reach.
      for (const one of [body, pad.element]) {
        one.inert = !canOpen;
        mark(one, 'closed', !canOpen);
      }
      range.value = String(Math.round(apart * POSITIONS));
      range.setAttribute('aria-valuetext', `${Math.round(100 * apart)}%`);
      measure(range, { at: apart });
      kinds.show(kind);
      keeps.show(keep);
      pad.show(at, kind === 'affine');
      held.hidden = !canOpen || kind !== 'affine';
      const text = !layers ? words.noLayers : canOpen ? words.ways[kind] : words.oneLayer;
      if (says.textContent !== text) says.textContent = text;
    },
  };
}
