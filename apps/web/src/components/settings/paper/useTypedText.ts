import { useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { isComposingKey } from '../../ui/fieldRows/isComposingKey';

/**
 * The text of a field that is changed only once it is left, or on Enter: `text` until something is
 * typed, then that, and put back by Escape. `field` goes on the input.
 */
export function useTypedText(text: string, onTake: (typed: string) => void) {
  const [typed, setTyped] = useState<string | null>(null);
  return {
    setTyped,
    field: {
      value: typed ?? text,
      onChange: (event: ChangeEvent<HTMLInputElement>) => setTyped(event.currentTarget.value),
      onBlur: () => {
        setTyped(null);
        if (typed !== null && typed !== text) onTake(typed);
      },
      onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => {
        if (isComposingKey(event)) return;
        // At once, so that leaving the field finds nothing typed.
        if (event.key === 'Escape') flushSync(() => setTyped(null));
        if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur();
      },
    },
  };
}
