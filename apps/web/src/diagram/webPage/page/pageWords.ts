/**
 * All that an exported page says of itself, in the language its author exports
 * it in (`diagram/webPage/pageWordsIn.ts`). A name in braces stands for what the
 * page fills in.
 */
export interface PageWords {
  steps: string;
  step: string;
  stepWords: string;
  stepOf: string;
  view: string;
  close: string;

  start: string;
  continueFrom: string;
  startOver: string;
  next: string;
  previous: string;
  madeWith: string;

  play: string;
  pause: string;
  before: string;
  after: string;
  howFolded: string;
  folded: string;
  repeat: string;
  repeatEach: string;
  isPicture: string;

  dragToTurn: string;
  resetView: string;
  otherSide: string;

  pattern: string;
  noPattern: string;
  /** With `<m>` and `<v>` round the words that are in the colors of mountain and valley folds. */
  patternFolds: string;
  patternBright: string;
  swap: string;

  animations: string;
  speed: string;
  speeds: Readonly<Record<SpeedName, string>>;
  ownSpeed: string;

  paperColor: string;
  paperColors: Readonly<Record<PaperColorName, string>>;

  layers: string;
  reset: string;
  resetLayers: string;
  flat: string;
  apart: string;
  howApart: string;
  spreadBy: string;
  spreads: Readonly<Record<SpreadName, string>>;
  /** What the pad does for each of them. */
  ways: Readonly<Record<SpreadName, string>>;
  whichWay: string;
  keepStill: string;
  top: string;
  bottom: string;
  affineCredit: string;
  oneLayer: string;
  noLayers: string;
}

export type PaperColorName =
  'drawn' | 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'purple' | 'black';
type SpeedName = 'slow' | 'normal' | 'fast' | 'custom';
type SpreadName = 'connected' | 'affine' | 'depth';

/** `words` with what goes in the place of each name in braces. */
export const fillIn = (words: string, values: Readonly<Record<string, string | number>>) =>
  words.replace(/\{(\w+)\}/g, (whole, name: string) => String(values[name] ?? whole));

/** `words` in parts, each with the tag that is round it. */
export function taggedParts(words: string): { tag: string | null; text: string }[] {
  return words
    .split(/(<(\w)>.*?<\/\2>)/)
    .flatMap((text, k) => (k % 3 === 2 ? [] : [text]))
    .filter((text) => text !== '')
    .map((text) => {
      const [, tag, inside] = /^<(\w)>(.*)<\/\1>$/.exec(text) ?? [];
      return tag ? { tag, text: inside! } : { tag: null, text };
    });
}
