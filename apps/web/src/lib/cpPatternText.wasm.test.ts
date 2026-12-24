import { readdirSync, readFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  FIXTURES,
  corpus,
  loadCpWasm,
  wasmAvailable,
} from '../cp-workspace/sheets/sheetsWasmTestSupport';
import { loadCpFile } from '../engine/loadCpFile';
import { decodeCpGeometryToSnapshot } from '../engine/oristudioCpGeometry';
import type { OristudioCpDocumentSnapshot } from '../engine/oristudioCpTypes';
import { oristudioCpWorkerApi as kernel } from '../workers/oristudioCpWorkerApi';
import { cpPatternText, readCpPattern } from './cpPatternText';
import { everyMark } from './cpPatternText.fixtures';
import type { ImportedCreasePatternFormat } from './fileFormats';
import { createStarterOristudioCpDocument } from './oristudioCpStarterDocument';

/**
 * One pattern has one text, held with the real kernel: written, loaded, read
 * back and written again, a pattern gives the same text. A step's stored
 * pattern and "nothing changed" both rest on it, so a kernel that fills in,
 * rounds or drops anything on the way through fails here.
 *
 * More files, as `CP_SHEET_INDEX_CORPUS=a.cp:b.fold` (tests/corpus/README.md).
 */

async function snapshotOf(handle: number): Promise<OristudioCpDocumentSnapshot> {
  try {
    return decodeCpGeometryToSnapshot(await kernel.documentGeometry(handle));
  } finally {
    await kernel.freeDocument(handle);
  }
}

async function openFile(path: string): Promise<OristudioCpDocumentSnapshot> {
  const format = extname(path).slice(1) as ImportedCreasePatternFormat;
  return snapshotOf(
    await loadCpFile(kernel, format, readFileSync(path, 'utf8'), {
      title: basename(path),
      acceptUnknownVersion: true,
    })
  );
}

async function textAfterTheKernel(text: string): Promise<string> {
  const stored = readCpPattern(text);
  if (!stored) throw new Error('the text does not read');
  return cpPatternText(await snapshotOf(await kernel.loadDocument(stored))).text;
}

/** Every crease-pattern file in the repository's fixtures. */
function fixtureFiles(): string[] {
  return readdirSync(FIXTURES, { recursive: true, encoding: 'utf8' })
    .filter((path) => ['.cp', '.fold', '.ori', '.orh'].includes(extname(path)))
    .sort()
    .map((path) => join(FIXTURES, path));
}

describe.skipIf(!wasmAvailable)('a pattern’s text, through the kernel and back', () => {
  beforeAll(async () => {
    await loadCpWasm();
  });

  it.each([
    ['a .cp', 'oriedita/solution_sample_1.cp'],
    ['a .fold with fold angles', 'fold-angle/valid-waterbomb-vertex.fold'],
    ['an .ori', 'oriedita/folded_model_metadata.ori'],
    ['an .orh', 'oriedita/folded_view_colors.orh'],
  ])('is the same text for %s, its lines the file’s', async (_label, path) => {
    const opened = await openFile(join(FIXTURES, path));
    const { text } = cpPatternText(opened);
    expect(opened.crease_pattern.line_segments.length).toBeGreaterThan(0);
    // Through JSON, which has no negative zero.
    const asJson = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
    expect(readCpPattern(text)!.crease_pattern.line_segments).toEqual(
      asJson(opened.crease_pattern.line_segments).map((line) => ({
        ...line,
        active: 'Inactive0',
        selected: 0,
      }))
    );
    expect(await textAfterTheKernel(text)).toBe(text);
  });

  it('keeps the fold angles a file states', async () => {
    const opened = await openFile(join(FIXTURES, 'fold-angle/valid-waterbomb-vertex.fold'));
    const angles = (document: OristudioCpDocumentSnapshot) =>
      document.crease_pattern.line_segments.map((line) => line.fold_magnitude);
    expect(angles(opened).some((angle) => angle !== undefined)).toBe(true);
    expect(angles(readCpPattern(cpPatternText(opened).text)!)).toEqual(angles(opened));
  });

  it('is the same text for every colour, angle, hint and mark a pattern can hold, and for a blank square', async () => {
    for (const document of [everyMark(), createStarterOristudioCpDocument()]) {
      const { text } = cpPatternText(document);
      expect(await textAfterTheKernel(text)).toBe(text);
    }
  });

  it('is the same text for every crease-pattern file in the fixtures', async () => {
    const files = [...fixtureFiles(), ...corpus];
    const changed: string[] = [];
    let opened = 0;
    for (const file of files) {
      let document: OristudioCpDocumentSnapshot;
      try {
        document = await openFile(file);
      } catch {
        // A file the kernel does not take is no pattern: some fixtures are there to be refused.
        continue;
      }
      opened += 1;
      const { text } = cpPatternText(document);
      if ((await textAfterTheKernel(text)) !== text) changed.push(file);
    }
    expect(changed).toEqual([]);
    expect(opened).toBeGreaterThan(50);
  }, 120_000);
});
