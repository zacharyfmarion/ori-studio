import type { SpreadKeep, SpreadKind } from '../../../cp-workspace/folded/foldedLayerSpread';
import { spreadAmountSlider } from '../../../cp-workspace/folded/layerSpreadControls';
import { SPREAD_AXIS_RANGE } from '../../../cp-workspace/folded/layerSpreadSettings';
import type { DiagramPlayer, PlayerLayers } from '../../player/diagramPlayer';
import { amountAt } from '../../player/layerWays';
import { choice } from './choice';
import { button, make, mark, outsideLink } from './element';
import { layerPad } from './layerPad';
import styles from './layerPanel.module.css';
import type { PageWords } from './pageWords';
import { sliderRow } from './sliderRow';
import { viewSection } from './viewSection';

const KINDS = ['connected', 'affine', 'depth'] as const satisfies readonly SpreadKind[];
const KEEPS = ['top', 'bottom'] as const satisfies readonly SpreadKeep[];
const AXES = SPREAD_AXIS_RANGE.max;
/** Whose way of spreading layers Affine is. */
const AFFINE = 'https://kei-morisue.github.io/step-folder/';

/** What shows of them where a step has none. */
const NO_LAYERS: PlayerLayers = {
  way: { kind: 'connected', pad: [0, 0] },
  apart: 0,
  canOpen: false,
};

/** How far the layers of the model are open in this step, and how: as the app has it, and in its words. */
export function layerPanel(player: DiagramPlayer, words: PageWords) {
  const reset = button(
    { class: styles.reset, 'aria-label': words.resetLayers, title: words.resetLayers },
    () => player.resetLayers(),
    words.reset
  );
  const kinds = choice(
    words.spreadBy,
    KINDS.map((kind) => [kind, words.spreads[kind]] as const),
    (kind) => player.setLayerKind(kind)
  );
  const amount = sliderRow(words.amount, (to) => player.setApart(to));
  const keeps = choice(
    words.keepStill,
    KEEPS.map((keep) => [keep, words[keep]] as const),
    (keep) => player.setAffine({ keep })
  );
  const skew = sliderRow(words.skew, (to) => player.setAffine({ skew: to }));
  const axis = sliderRow(words.axis, (to) => player.setAffine({ axisDeg: Math.round(to * AXES) }));
  const affine = make(
    'div',
    {},
    make(
      'div',
      { class: styles.held },
      make('span', {}, words.keepStill),
      make('div', { class: styles.keeps }, keeps.element)
    ),
    skew.element,
    axis.element
  );
  const pad = layerPad(words.whichWay, (at) => player.pointLayers(at));
  const says = make('p', { class: styles.says });
  const pointed = make('div', { class: styles.pointed }, pad.element, says);
  const credit = make('p', { class: styles.credit }, outsideLink(AFFINE, words.affineCredit));
  const body = make(
    'div',
    { class: styles.body },
    make('p', { class: styles.name }, words.spreadBy),
    kinds.element,
    make('div', { class: styles.amount }, amount.element),
    affine
  );

  return {
    element: viewSection(words.layers, reset, body, pointed, credit),
    follow() {
      const { layers } = player;
      const { way, apart, canOpen } = layers ?? NO_LAYERS;
      reset.disabled = !player.hasOwnLayers;
      // Nothing here to spread: what is there stays where it is, out of reach.
      for (const one of [body, pad.element]) {
        one.inert = !canOpen;
        mark(one, 'closed', !canOpen);
      }
      kinds.show(way.kind);
      const { max, value } = spreadAmountSlider(way.kind, amountAt(way.kind, apart));
      // The app has a switch for layers that lie flat. Here they are at the start of the slider.
      const percents = apart > 0 ? value : 0;
      amount.show(percents / max, inPercent(percents / 100), max);

      const isAffine = way.kind === 'affine';
      for (const one of [affine, credit]) one.hidden = !isAffine;
      pad.element.hidden = isAffine;
      if (way.kind === 'affine') {
        keeps.show(way.keep);
        skew.show(way.skew, inPercent(way.skew), 100);
        axis.show(way.axisDeg / AXES, `${way.axisDeg}°`, AXES);
      } else pad.show(way.pad);

      const why = layers ? words.oneLayer : words.noLayers;
      const text = !canOpen ? why : way.kind === 'affine' ? '' : words.ways[way.kind];
      if (says.textContent !== text) says.textContent = text;
      pointed.hidden = isAffine && text === '';
    },
  };
}

/** As the page's language writes it. */
const inPercent = (share: number) =>
  share.toLocaleString(document.documentElement.lang || undefined, { style: 'percent' });
