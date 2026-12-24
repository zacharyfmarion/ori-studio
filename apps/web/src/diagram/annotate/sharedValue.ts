/**
 * What several selected marks have in common, for the rows of the Layers
 * pane's inspector (`implementation-plans/diagram-annotate-multi-select.md`,
 * D3). A row reads the one value they share, or {@link MIXED}, and each kind
 * of control says that its own way: a segmented row has nothing pressed, a
 * switch stands halfway, and a number, a list and a colour read "Mixed". One
 * mark is a list of one, which shares every value with itself.
 */
import type { SeveralNumbers } from '../../components/ui/NumberField';
import type { KnownDiagramAnnotation } from '../document/diagramDocument';

/** Said in place of a value they do not share. A symbol, as null is a colour's Ink and a size's With the picture. */
export const MIXED: unique symbol = Symbol('mixed');

export type Shared<T> = T | typeof MIXED;

/** The value `read` finds on every one of `items`, or {@link MIXED} where they differ. */
export function sharedValue<Item, T extends string | number | boolean | null>(
  items: readonly Item[],
  read: (item: Item) => T
): Shared<T> {
  const [first, ...rest] = items.map(read);
  return rest.every((value) => value === first) ? first! : MIXED;
}

/** A shared value for a control that shows null as no choice: a segmented row, a select. */
export function chosenValue<T>(value: Shared<T>): T | null {
  return value === MIXED ? null : value;
}

/** A shared value for a switch: halfway where they differ. */
export function switchedValue(value: Shared<boolean>): boolean | 'mixed' {
  return value === MIXED ? 'mixed' : value;
}

/** What each mark's number is to be: the one typed for them all, or its own a step on. */
export type NumberOfMark = (mark: KnownDiagramAnnotation) => number;

/** What a number row takes from {@link sharedNumber}: the props `NumberRow` reads its number from and answers with. */
export interface SharedNumber {
  value: number | null;
  several?: SeveralNumbers;
  onCommit: (value: number) => void;
}

/**
 * A number row for `items`: the number `read` finds, or where they differ
 * "Mixed", with a number typed set on them all and a step moving each from its
 * own. `onChange` is told what each one's number is to be, by either, so both
 * are one edit. `clamp` holds one to bounds of its own, inside the row's: how
 * deep a line can go where it lies.
 */
export function sharedNumber<Item>(
  items: readonly Item[],
  read: (item: Item) => number,
  onChange: (numberOf: (item: Item) => number) => void,
  clamp: (value: number, item: Item) => number = (value) => value
): SharedNumber {
  return {
    value: chosenValue(sharedValue(items, read)),
    ...(items.length > 1
      ? {
          several: {
            canStep: (step) => items.some((item) => clamp(step(read(item)), item) !== read(item)),
            onStep: (step) => onChange((item) => clamp(step(read(item)), item)),
          },
        }
      : {}),
    onCommit: (value) => onChange((item) => clamp(value, item)),
  };
}
