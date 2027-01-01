/**
 * What a page remembers of its reader, for when they come back. Where they were is
 * in the browser's storage by the diagram's title, and in the page's address by
 * the step's number; how they like a page to be is the same in every diagram.
 */
import { FOLD_VIDEO_RATES } from '../../../fold/video/foldVideo';
import { FOLD_VIDEO_RATE } from '../../../fold/video/foldVideoSettings';
import {
  readBoolean,
  readNumber,
  readOptionalBoolean,
  storageKey,
  writeBoolean,
  writeNumber,
} from '../../../lib/storage';

export interface PageMemory {
  /** The step they were at last; null for somebody new. */
  recall: () => number | null;
  /** They are at a step now, for which the address has a number; or at the cover, which is not kept. */
  arriveAt: (step: { place: number; number: number } | null) => void;
  /** They have begun again. */
  forget: () => void;
  /** The number of the step that the address asks for. */
  asked: () => number | null;

  /** Whether they have turned the model before. */
  hasTurned: () => boolean;
  turned: () => void;
  /** How fast a step folds for them, as `FOLD_VIDEO_RATES` has it. */
  rate: () => number;
  setRate: (rate: number) => void;
  /** Whether anything moves that they did not ask to; null until they have said. */
  isAnimated: () => boolean | null;
  setAnimated: (isAnimated: boolean) => void;
}

const NONE = -1;

export function pageMemory(title: string): PageMemory {
  const keyOf = (...parts: string[]) => storageKey('diagram-page', ...parts);
  const [step, turned] = [keyOf('step', title), keyOf('turned')];
  const [rate, animated] = [keyOf('rate'), keyOf('animated')];
  const { min, max } = FOLD_VIDEO_RATE;
  return {
    recall: () => {
      const place = readNumber(step, NONE);
      return place > 0 ? place : null;
    },
    arriveAt: (at) => {
      if (at) writeNumber(step, at.place);
      const { pathname, search } = window.location;
      const address = at ? `#step-${at.number}` : pathname + search;
      try {
        window.history.replaceState(null, '', address);
      } catch {
        // Some hosts show a page in a frame that may not change its address.
      }
    },
    forget: () => writeNumber(step, NONE),
    asked: () => {
      const number = /^#step-(\d+)$/.exec(window.location.hash)?.[1];
      return number ? Number(number) : null;
    },

    hasTurned: () => readBoolean(turned, false),
    turned: () => writeBoolean(turned, true),
    rate: () => Math.min(max, Math.max(min, readNumber(rate, FOLD_VIDEO_RATES.normal))),
    setRate: (next) => writeNumber(rate, next),
    isAnimated: () => readOptionalBoolean(animated),
    setAnimated: (isAnimated) => writeBoolean(animated, isAnimated),
  };
}

/** Of a page that its author looks at: it leaves nothing behind. */
export const NO_MEMORY: PageMemory = {
  recall: () => null,
  arriveAt: () => undefined,
  forget: () => undefined,
  asked: () => null,
  hasTurned: () => false,
  turned: () => undefined,
  rate: () => FOLD_VIDEO_RATES.normal,
  setRate: () => undefined,
  isAnimated: () => null,
  setAnimated: () => undefined,
};
