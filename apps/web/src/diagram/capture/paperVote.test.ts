import { describe, expect, it, vi } from 'vitest';
import { extentOf, facesUnder, type PaperPoint } from '../../lib/paperFaceLookup';
import {
  LEAST_KEPT,
  paperSamples,
  paperVote,
  samePaperSize,
  type PaperVoteRule,
  type VotedPaper,
} from './paperVote';

/** A face for these tests: its ring, and the number a sample on it votes with (null: it says nothing). */
interface TestFace {
  ring: readonly PaperPoint[];
  vote: number | null;
  read?: boolean;
}

function box(x0: number, y0: number, x1: number, y1: number): PaperPoint[] {
  return [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
}

/** A 400 × 100 paper cut into four 100 × 100 squares, left to right, each voting its own number. */
function strip(votes: readonly (number | null)[]): VotedPaper<TestFace> {
  return {
    faces: votes.map((vote, i) => ({ ring: box(-200 + 100 * i, -50, -100 + 100 * i, 50), vote })),
    width: 400,
    height: 100,
  };
}

/** The pose a sample votes for: its face now less its face before, so a face that keeps its number keeps its place. */
const rule: PaperVoteRule<TestFace, number> = {
  reads: (face) => face.read !== false,
  poseOf: (was, is) => (was.vote === null || is.vote === null ? null : is.vote - was.vote),
  same: (first, pose) => Math.abs(first - pose) <= 1,
};

describe('samePaperSize', () => {
  it('takes two papers within half a percent each way as one', () => {
    expect(samePaperSize({ width: 400, height: 100 }, { width: 400, height: 100 })).toBe(true);
    expect(samePaperSize({ width: 400, height: 100 }, { width: 401.9, height: 100.4 })).toBe(true);
    expect(samePaperSize({ width: 400, height: 100 }, { width: 402.1, height: 100 })).toBe(false);
    expect(samePaperSize({ width: 400, height: 100 }, { width: 400, height: 100.6 })).toBe(false);
    expect(samePaperSize({ width: 100, height: 400 }, { width: 400, height: 100 })).toBe(false);
  });
});

describe('paperSamples', () => {
  it('lays 48 × 48 samples row by row, nudged off round numbers', () => {
    const samples = paperSamples({ width: 480, height: 96 });
    expect(samples).toHaveLength(48 * 48);
    expect(samples[0][0]).toBeCloseTo(-240 + 0.5731 * 10, 12);
    expect(samples[0][1]).toBeCloseTo(-48 + 0.5413 * 2, 12);
    // Across first, then down.
    expect(samples[1][0]).toBeCloseTo(samples[0][0] + 10, 12);
    expect(samples[1][1]).toBe(samples[0][1]);
    expect(samples[48][0]).toBe(samples[0][0]);
    expect(samples[48][1]).toBeCloseTo(samples[0][1] + 2, 12);
    const last = samples[48 * 48 - 1];
    expect(last[0]).toBeCloseTo(240 - (1 - 0.5731) * 10, 12);
    expect(last[1]).toBeCloseTo(48 - (1 - 0.5413) * 2, 12);
    // None on a round number of a 22.5° design's grid, every one on the paper.
    for (const [x, y] of samples) {
      expect(Math.abs(x)).toBeLessThan(240);
      expect(Math.abs(y)).toBeLessThan(48);
      expect(Number.isInteger(x * 8)).toBe(false);
    }
  });
});

describe('extentOf', () => {
  it('is the box the points span, or none', () => {
    expect(extentOf(box(-3, -1, 5, 2))).toEqual({ width: 8, height: 3 });
    expect(extentOf([])).toEqual({ width: 0, height: 0 });
  });
});

describe('facesUnder', () => {
  it('finds the face each sample lies on, and none off the paper', () => {
    const paper = strip([0, 0, 0, 0]);
    const samples: PaperPoint[] = [
      [-150, 0],
      [-50, 10],
      [50, -10],
      [150, 49],
      [250, 0],
    ];
    expect([...facesUnder(paper, samples, rule.reads)]).toEqual([0, 1, 2, 3, -1]);
  });

  it('passes over faces it is told not to read, and rings too small to be faces', () => {
    const paper: VotedPaper<TestFace> = {
      faces: [
        { ring: box(-200, -50, -100, 50), vote: 0, read: false },
        {
          ring: [
            [-100, -50],
            [0, 50],
          ],
          vote: 0,
        },
        { ring: box(0, -50, 200, 50), vote: 0 },
      ],
      width: 400,
      height: 100,
    };
    expect([
      ...facesUnder(
        paper,
        [
          [-150, 0],
          [-50, 0],
          [50, 0],
        ],
        rule.reads
      ),
    ]).toEqual([-1, -1, 2]);
  });

  it('gives a sample two faces share to the first, and reads any ring, convex or not', () => {
    const paper: VotedPaper<TestFace> = {
      faces: [
        { ring: box(-200, -50, 0, 50), vote: 0 },
        { ring: box(-100, -50, 200, 50), vote: 0 },
        // An L, inside the second's box but only partly inside it.
        {
          ring: [
            [100, -50],
            [200, -50],
            [200, 50],
            [190, 50],
            [190, -40],
            [100, -40],
          ],
          vote: 0,
        },
      ],
      width: 400,
      height: 100,
    };
    expect([
      ...facesUnder(
        paper,
        [
          [-50, 0],
          [50, 0],
        ],
        rule.reads
      ),
    ]).toEqual([0, 1]);
    const lOnly: VotedPaper<TestFace> = { ...paper, faces: [paper.faces[2]] };
    expect([
      ...facesUnder(
        lOnly,
        [
          [150, -45],
          [150, 0],
          [195, 0],
        ],
        rule.reads
      ),
    ]).toEqual([0, -1, 0]);
  });

  it('finds what a look at every face would, over many small faces', () => {
    // A 30 × 30 grid of triangles: the buckets only speed the look-up.
    const faces: TestFace[] = [];
    for (let row = 0; row < 30; row += 1) {
      for (let column = 0; column < 30; column += 1) {
        const [x0, y0] = [-150 + column * 10, -150 + row * 10];
        faces.push({
          ring: [
            [x0, y0],
            [x0 + 10, y0],
            [x0 + 10, y0 + 10],
          ],
          vote: 0,
        });
        faces.push({
          ring: [
            [x0, y0],
            [x0 + 10, y0 + 10],
            [x0, y0 + 10],
          ],
          vote: 0,
        });
      }
    }
    const paper = { faces, width: 300, height: 300 };
    const samples = paperSamples(paper);
    const found = facesUnder(paper, samples, rule.reads);
    samples.forEach(([x, y], index) => {
      const [column, row] = [Math.floor((x + 150) / 10), Math.floor((y + 150) / 10)];
      const upper = x + 150 - column * 10 > y + 150 - row * 10;
      expect(found[index]).toBe((row * 30 + column) * 2 + (upper ? 0 : 1));
    });
  });
});

describe('paperVote', () => {
  it('carries the pose most of the paper agrees on, with its share', () => {
    // Three squares keep their place; the fourth moved.
    const vote = paperVote(strip([0, 0, 0, 0]), strip([0, 0, 0, 7]), rule);
    expect(vote.status).toBe('voted');
    if (vote.status !== 'voted') return;
    expect(vote.kept).toBe(0.75);
    expect(vote.poses).toHaveLength(48 * 36);
    expect(new Set(vote.poses)).toEqual(new Set([0]));
  });

  it('groups poses by the first of each group, and keeps them in the samples order', () => {
    // 0, then 0.8 (one with 0), then 1.6 (one with 0.8 but not with 0): two groups.
    const vote = paperVote(strip([0, 0, 0, 0]), strip([0, 0.8, 1.6, 1.6]), rule);
    if (vote.status !== 'voted') throw new Error('expected a vote');
    expect(vote.kept).toBe(0.5);
    expect(vote.poses[0]).toBe(0);
    expect(vote.poses.slice(0, 13)).toEqual([...Array(12).fill(0), 0.8]);
  });

  it('gives a tie to the group found first', () => {
    const vote = paperVote(strip([0, 0, 0, 0]), strip([5, 5, 0, 0]), rule);
    if (vote.status !== 'voted') throw new Error('expected a vote');
    expect(vote.kept).toBe(0.5);
    expect(vote.poses[0]).toBe(5);
    const turned = paperVote(strip([0, 0, 0, 0]), strip([0, 0, 5, 5]), rule);
    if (turned.status !== 'voted') throw new Error('expected a vote');
    expect(turned.poses[0]).toBe(0);
  });

  it('counts only the samples that can say: off the paper, unread or without a pose, none', () => {
    const vote = paperVote(strip([0, 0, null, 0]), strip([0, 3, 0, 0]), rule);
    if (vote.status !== 'voted') throw new Error('expected a vote');
    // 36 columns say; 24 of them keep their place.
    expect(vote.kept).toBeCloseTo(24 / 36, 15);
  });

  it('says nothing below the least share, or between papers of two sizes', () => {
    expect(LEAST_KEPT).toBe(0.3);
    const scattered = paperVote(strip([0, 0, 0, 0]), strip([0, 10, 20, 30]), rule);
    expect(scattered).toEqual({ status: 'not-voted', why: 'too-little-kept', kept: 0.25 });
    const none = paperVote(strip([null, null, null, null]), strip([0, 0, 0, 0]), rule);
    expect(none).toEqual({ status: 'not-voted', why: 'too-little-kept', kept: 0 });
    const wider = { ...strip([0, 0, 0, 0]), width: 404 };
    expect(paperVote(strip([0, 0, 0, 0]), wider, rule)).toEqual({
      status: 'not-voted',
      why: 'paper-size',
      kept: 0,
    });
  });

  it('looks each paper up once, and a copy of one by the paper it copies', () => {
    const reads = vi.fn(rule.reads);
    const counted = { ...rule, reads };
    const [was, is] = [strip([0, 0, 0, 0]), strip([2, 2, 2, 9])];
    const vote = paperVote(was, is, counted);
    expect(reads).toHaveBeenCalled();
    reads.mockClear();
    expect(paperVote(was, is, counted)).toEqual(vote);
    // The copy's faces are its own; which of them a sample lies on is not looked up again.
    const copy = { ...is, copyOf: is, faces: is.faces.map((face) => ({ ...face, vote: 5 })) };
    const copied = paperVote(was, copy, counted);
    if (copied.status !== 'voted') throw new Error('expected a vote');
    expect(new Set(copied.poses)).toEqual(new Set([5]));
    expect(reads).not.toHaveBeenCalled();
  });
});
