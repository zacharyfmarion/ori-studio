import { describe, expect, it } from 'vitest';
import { IDENTITY } from '../../fold/canvas/placed/foldPlacedCamera';
import { flapOver } from '../../fold/video/foldMovingPaper.testSupport';
import { OpenedPapers, type AskedLayers } from './openedPapers';
import { flapLayers } from './recordedDiagram.testSupport';

/** The strip with its end over the rest, its two layers opened by Affine with that one of them held still. */
const asked: AskedLayers = {
  paper: flapOver(5),
  atEnd: true,
  layers: flapLayers(),
  rotation: IDENTITY,
  way: { kind: 'affine', keep: 'top', skew: 0, axisDeg: 0 },
  apart: 0.5,
  heldBy: () => 1,
};

describe('a paper with its layers opened', () => {
  it('is made once for as long as they are the same, and in place when they change', () => {
    const papers = new OpenedPapers();
    const openedAs = (change: Partial<AskedLayers>) =>
      papers.opened({ asked: { ...asked, ...change }, next: null, open: 1, turned: 0 });
    const paper = openedAs({});
    const places = [...paper.places];
    const as = papers.asOf(paper);
    expect([openedAs({}), papers.asOf(paper)]).toEqual([paper, as]);

    // Each of these alone makes other layers of them: what is worked out from the paper goes by its name.
    const changes: Partial<AskedLayers>[] = [
      { heldBy: () => 0 },
      { apart: 0.4 },
      { way: { kind: 'affine', keep: 'top', skew: 1, axisDeg: 45 } },
      { way: { kind: 'depth', pad: [1, 0] } },
    ];
    for (const change of changes) {
      expect(openedAs(change)).toBe(paper);
      expect([...paper.places]).not.toEqual(places);
      expect(papers.asOf(paper)).not.toBe(as);
      openedAs({});
      expect([...paper.places]).toEqual(places);
    }
  });
});
