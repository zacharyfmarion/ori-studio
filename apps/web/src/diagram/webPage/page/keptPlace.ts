/**
 * Where a reader was, for when they come back: in the browser's storage by the
 * diagram's title, and in the page's address by the step's number.
 */
import {
  readBoolean,
  readNumber,
  storageKey,
  writeBoolean,
  writeNumber,
} from '../../../lib/storage';

export interface KeptPlace {
  /** The step they were at last; null for somebody new. */
  recall: () => number | null;
  /** They are at a step now, for which the address has a number; or at the cover, which is not kept. */
  arriveAt: (step: { place: number; number: number } | null) => void;
  /** They have begun again. */
  forget: () => void;
  /** The number of the step that the address asks for. */
  asked: () => number | null;
  /** Whether they have turned the model before, in any diagram. */
  hasTurned: () => boolean;
  turned: () => void;
}

const NONE = -1;

export function keptPlace(title: string): KeptPlace {
  const [step, turned] = [
    storageKey('diagram-page', 'step', title),
    storageKey('diagram-page', 'turned'),
  ];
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
  };
}

/** Of a page that its author looks at: it leaves nothing behind. */
export const KEEPS_NOTHING: KeptPlace = {
  recall: () => null,
  arriveAt: () => undefined,
  forget: () => undefined,
  asked: () => null,
  hasTurned: () => false,
  turned: () => undefined,
};
