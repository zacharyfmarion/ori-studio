import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { keyDigest } from '../../lib/keyDigest';
import { canonicalJson, foldNodeDigest } from './foldDigest';
import { foldHistoryOp, normalizeFoldLandingOp } from './foldLandingMigration';
import {
  FOLD_DEFAULT_PAPER_STYLE,
  FOLD_SEQUENCE_FORMAT_VERSION,
  isLockedStep,
} from './foldSequenceDocument';
import { readFoldSequences, writeFoldSequences } from './foldSequenceFile';
import { foldStepTree, pathTo } from './foldStepTree';

/**
 * Every Fold sequence saved under `tests/fixtures` — the example projects and
 * the regression files, each saved by the app or written by the generator in
 * `foldTechniqueFixtures.wasm.test.ts` — opens with no step locked and is
 * written back byte for byte, but for the migrations the reader makes of an
 * older file: `formatVersion` 2, the default paper style written, and a plain
 * fold's landing spelled. Each
 * step's `fh1` is the digest of what the file holds for its path, worked out
 * here from the file alone. So a change to the reader or the writer that moved
 * a saved step's bytes, or the `fh1` a Diagram link and the replay cache key
 * on, fails here by name — the 3D fields
 * (`implementation-plans/fold-3d-folds.md`, "Document and compatibility")
 * among them, which must leave every flat step as it was.
 */
const FIXTURE_DIRS = ['fold-examples', 'fold-regressions'];
const FIXTURES = resolve(process.cwd(), '../../tests/fixtures');

interface SavedNode {
  id: string;
  op: unknown;
  choices?: unknown;
}

interface SavedSequence {
  paper: unknown;
  steps: SavedNode[];
}

function savedFiles(dir: string): string[] {
  return readdirSync(resolve(FIXTURES, dir))
    .filter((name) => name.endsWith('.osf'))
    .sort()
    .map((name) => `${dir}/${name}`);
}

const FILES = FIXTURE_DIRS.flatMap(savedFiles);

function savedSequences(file: string): Record<string, unknown>[] {
  const project = JSON.parse(readFileSync(resolve(FIXTURES, file), 'utf8')) as {
    workspace: { foldSequences: unknown };
  };
  const sequences = project.workspace.foldSequences;
  if (!Array.isArray(sequences) || sequences.length === 0)
    throw new Error(`${file}: no Fold sequence`);
  return sequences as Record<string, unknown>[];
}

/**
 * A saved sequence as this build writes it back: the version it writes, the
 * paper style a file from before there was one draws in (after the paper,
 * where the writer puts it), and every plain fold's landing spelled.
 */
function migrated(sequence: Record<string, unknown>): Record<string, unknown> {
  const steps = (sequence.steps as Record<string, unknown>[]).map((node) => ({
    ...node,
    op: normalizeFoldLandingOp(node.op),
  }));
  return Object.fromEntries(
    Object.entries(sequence).flatMap(([key, value]): [string, unknown][] => {
      if (key === 'formatVersion') return [[key, FOLD_SEQUENCE_FORMAT_VERSION]];
      if (key === 'steps') return [[key, steps]];
      if (key === 'paper' && sequence.style === undefined)
        return [
          [key, value],
          ['style', FOLD_DEFAULT_PAPER_STYLE],
        ];
      return [[key, value]];
    })
  );
}

/** The `fh1` of a saved node, spelled from the file alone: its paper, then each op and choices on its path. */
function savedDigest(sequence: SavedSequence, path: readonly string[]): string {
  const byId = new Map(sequence.steps.map((node) => [node.id, node]));
  const keys = path.map((id) => {
    const node = byId.get(id);
    if (!node) throw new Error(`no saved node ${id}`);
    return canonicalJson({
      op: foldHistoryOp(normalizeFoldLandingOp(node.op)),
      choices: node.choices,
    });
  });
  return keyDigest([canonicalJson(sequence.paper), ...keys], 'fh1:');
}

describe('the Fold sequences saved under tests/fixtures', () => {
  it('finds saved sequences in every folder', () => {
    for (const dir of FIXTURE_DIRS) expect(savedFiles(dir).length, dir).toBeGreaterThan(0);
  });

  it.each(FILES)('%s opens with nothing locked and writes back byte for byte', (file) => {
    const sequences = savedSequences(file);
    const held = readFoldSequences(sequences);
    expect(held.map(({ readOnlyRaw }) => readOnlyRaw)).toEqual(sequences.map(() => null));
    expect(
      held.flatMap(({ document }) => document.steps.filter(isLockedStep).map((node) => node.id))
    ).toEqual([]);
    expect(JSON.stringify(writeFoldSequences(held))).toBe(JSON.stringify(sequences.map(migrated)));
  });

  it.each(FILES)('%s gives every step the fh1 of what it saved', (file) => {
    const sequences = savedSequences(file);
    const held = readFoldSequences(sequences);
    held.forEach(({ document }, k) => {
      const saved = sequences[k] as unknown as SavedSequence;
      expect(document.steps.map((node) => node.id)).toEqual(saved.steps.map((node) => node.id));
      const tree = foldStepTree(document.steps);
      for (const node of document.steps) {
        const path = pathTo(tree, node.id)?.map((step) => step.id) ?? [];
        expect(foldNodeDigest(document, node.id), `${file} ${node.id}`).toBe(
          savedDigest(saved, path)
        );
      }
    });
  });
});
