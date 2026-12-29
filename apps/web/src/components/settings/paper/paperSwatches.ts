import type { TFunction } from 'i18next';
import type { Hex } from '../../../lib/paper/paperStyle';

type SwatchName =
  | 'white'
  | 'ivory'
  | 'lemon'
  | 'marigold'
  | 'orange'
  | 'red'
  | 'pink'
  | 'plum'
  | 'indigo'
  | 'sky'
  | 'teal'
  | 'green'
  | 'kraft'
  | 'brown'
  | 'gray'
  | 'black'
  | 'ink'
  | 'blue';

export interface PaperSwatch {
  name: SwatchName;
  color: Hex;
}

/** Colours paper comes in, for its two sides. */
export const PAPER_SWATCHES: readonly PaperSwatch[] = [
  { name: 'white', color: '#ffffff' },
  { name: 'ivory', color: '#f6efdf' },
  { name: 'lemon', color: '#ffff32' },
  { name: 'marigold', color: '#f2b632' },
  { name: 'orange', color: '#ec7a32' },
  { name: 'red', color: '#d8402f' },
  { name: 'pink', color: '#ee8fa8' },
  { name: 'plum', color: '#8a4a86' },
  { name: 'indigo', color: '#3f5fa8' },
  { name: 'sky', color: '#7fb4dc' },
  { name: 'teal', color: '#2f8f8a' },
  { name: 'green', color: '#5d9a4e' },
  { name: 'kraft', color: '#cf9f6c' },
  { name: 'brown', color: '#7a5236' },
  { name: 'gray', color: '#b3b3b3' },
  { name: 'black', color: '#2a2a2e' },
];

/** Colours a line reads in, on any paper; the red and the blue are the built-in folds'. */
export const LINE_SWATCHES: readonly PaperSwatch[] = [
  { name: 'black', color: '#000000' },
  { name: 'ink', color: '#231f20' },
  { name: 'brown', color: '#3a281a' },
  { name: 'gray', color: '#9aa4ad' },
  { name: 'white', color: '#ffffff' },
  { name: 'red', color: '#db1f24' },
  { name: 'blue', color: '#1c5cd9' },
  { name: 'green', color: '#2e8b57' },
];

export function paperSwatchLabel(t: TFunction, name: SwatchName): string {
  switch (name) {
    case 'white':
      return t('dialogs:settings.paper.swatch.white', 'White');
    case 'ivory':
      return t('dialogs:settings.paper.swatch.ivory', 'Ivory');
    case 'lemon':
      return t('dialogs:settings.paper.swatch.lemon', 'Lemon');
    case 'marigold':
      return t('dialogs:settings.paper.swatch.marigold', 'Marigold');
    case 'orange':
      return t('dialogs:settings.paper.swatch.orange', 'Orange');
    case 'red':
      return t('dialogs:settings.paper.swatch.red', 'Red');
    case 'pink':
      return t('dialogs:settings.paper.swatch.pink', 'Pink');
    case 'plum':
      return t('dialogs:settings.paper.swatch.plum', 'Plum');
    case 'indigo':
      return t('dialogs:settings.paper.swatch.indigo', 'Indigo');
    case 'sky':
      return t('dialogs:settings.paper.swatch.sky', 'Sky');
    case 'teal':
      return t('dialogs:settings.paper.swatch.teal', 'Teal');
    case 'green':
      return t('dialogs:settings.paper.swatch.green', 'Green');
    case 'kraft':
      return t('dialogs:settings.paper.swatch.kraft', 'Kraft');
    case 'brown':
      return t('dialogs:settings.paper.swatch.brown', 'Brown');
    case 'gray':
      return t('dialogs:settings.paper.swatch.gray', 'Gray');
    case 'black':
      return t('dialogs:settings.paper.swatch.black', 'Black');
    case 'ink':
      return t('dialogs:settings.paper.swatch.ink', 'Ink');
    case 'blue':
      return t('dialogs:settings.paper.swatch.blue', 'Blue');
  }
}
