import type { TFunction } from 'i18next';

/**
 * Why a pattern with `count` sheets cannot be a step's, or null for one: what
 * the button that lands it says while it cannot.
 */
export function patternSheetsRefusal(count: number, t: TFunction): string | null {
  if (count === 1) return null;
  return count === 0
    ? t(
        'panels:diagram.pattern.noSheet',
        'No sheet of paper was found: the pattern needs a closed border'
      )
    : t(
        'panels:diagram.pattern.severalSheets',
        'A step shows one sheet of paper: delete the others'
      );
}
