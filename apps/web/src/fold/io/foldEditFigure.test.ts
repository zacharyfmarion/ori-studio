import { describe, expect, it } from 'vitest';
import type {
  OristudioCpFold3dGivenOrder,
  OristudioCpFoldedFigureEntry,
} from '../../engine/oristudioCpTypes';
import { FOLD_CARRIED_ORDERS_MAX, foldEditGivenOrders } from './foldEditFigure';

/**
 * The layer orders an Import CP of Edit's pattern carries
 * (`implementation-plans/fold-3d-folds.md`, Import CP of a pattern with fold
 * angles): those Edit's 3D figures were given by a Send to Edit, the figure
 * last worked on first, then the newest.
 */

const order = (x: number): OristudioCpFold3dGivenOrder => ({
  faces: [
    [x, 0],
    [x, 1],
  ],
  orders: [[0, 1, 1]],
});

/** A figure as the store holds it: only what the reading looks at. */
function figure(
  id: string,
  given?: OristudioCpFold3dGivenOrder | string | null
): OristudioCpFoldedFigureEntry {
  const text =
    given === undefined || given === null
      ? undefined
      : typeof given === 'string'
        ? given
        : JSON.stringify(given);
  return {
    id,
    folded3d: given === null ? null : { given_order: text },
  } as unknown as OristudioCpFoldedFigureEntry;
}

describe('the orders Edit’s figures carry into an import', () => {
  it('reads the given orders, the active figure’s first and then the newest', () => {
    const figures = [figure('a', order(1)), figure('b', order(2)), figure('c', order(3))];
    expect(
      foldEditGivenOrders({
        oristudioCpFoldedFigures: figures,
        oristudioCpActiveFoldedFigureId: 'b',
      })
    ).toEqual([order(2), order(3), order(1)]);
    expect(
      foldEditGivenOrders({
        oristudioCpFoldedFigures: figures,
        oristudioCpActiveFoldedFigureId: null,
      })
    ).toEqual([order(3), order(2), order(1)]);
  });

  it('leaves out a flat figure, a searched one, and an order that does not read', () => {
    const figures = [
      figure('flat', null),
      figure('searched'),
      figure('broken', '{not json'),
      figure('odd', '[1, 2]'),
      figure('given', order(4)),
    ];
    expect(
      foldEditGivenOrders({
        oristudioCpFoldedFigures: figures,
        oristudioCpActiveFoldedFigureId: 'flat',
      })
    ).toEqual([order(4)]);
    expect(
      foldEditGivenOrders({ oristudioCpFoldedFigures: [], oristudioCpActiveFoldedFigureId: null })
    ).toEqual([]);
  });

  it('carries at most a few', () => {
    const figures = Array.from({ length: FOLD_CARRIED_ORDERS_MAX + 3 }, (_, k) =>
      figure(`f${k}`, order(k))
    );
    const carried = foldEditGivenOrders({
      oristudioCpFoldedFigures: figures,
      oristudioCpActiveFoldedFigureId: null,
    });
    expect(carried).toHaveLength(FOLD_CARRIED_ORDERS_MAX);
    expect(carried[0]).toEqual(order(FOLD_CARRIED_ORDERS_MAX + 2));
  });
});
