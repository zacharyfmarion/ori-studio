import { describe, expect, it, vi } from 'vitest';
import { NEWER } from '../../lib/documentFile';
import * as patternText from '../../lib/cpPatternText';
import {
  CP_DOCUMENT_KEYS,
  CP_DOCUMENT_MAX_BYTES,
  cpDocumentOf,
  readCpDocumentAsset,
  sameCpDocumentAsset,
  writeCpDocumentAsset,
} from './cpDocumentAsset';
import { cpDocumentAsset } from './diagramSteps.fixtures';

const entry = (patch: Record<string, unknown> = {}) => ({
  ...writeCpDocumentAsset(cpDocumentAsset('asset-cp')),
  ...patch,
});
/** Text of a given length: the reader takes a pattern's text without parsing it. */
const textOfLength = (length: number) => 'x'.repeat(length);

describe('a step’s own pattern as an asset', () => {
  it('writes the fields it is read by, and reads back what it wrote', () => {
    const asset = cpDocumentAsset('asset-cp', 3);
    const written = writeCpDocumentAsset(asset);
    expect(new Set(Object.keys(written))).toEqual(CP_DOCUMENT_KEYS);
    expect(readCpDocumentAsset('asset-cp', written)).toEqual(asset);
  });

  it('takes a text up to 8 MiB, and carries a longer one', () => {
    expect(CP_DOCUMENT_MAX_BYTES).toBe(8 * 1024 * 1024);
    const most = entry({ document: textOfLength(CP_DOCUMENT_MAX_BYTES) });
    expect(readCpDocumentAsset('asset-cp', most)).toMatchObject({ bytes: CP_DOCUMENT_MAX_BYTES });
    const over = entry({ document: textOfLength(CP_DOCUMENT_MAX_BYTES + 1) });
    expect(readCpDocumentAsset('asset-cp', over)).toBe(NEWER);
  });

  it.each([
    ['a pattern that is a record', { document: { crease_pattern: {} } }],
    ['no pattern', { document: undefined }],
    ['no fingerprint', { fingerprint: '' }],
    ['a fingerprint that is a number', { fingerprint: 7 }],
    ['no fingerprint of its drawn lines', { drawnFingerprint: undefined }],
  ])('carries one with %s, rather than drop the only copy', (_label, patch) => {
    expect(readCpDocumentAsset('asset-cp', entry(patch))).toBe(NEWER);
  });

  it('reads the pattern when it is first asked for, and once', () => {
    const read = vi.spyOn(patternText, 'readCpPattern');
    const asset = readCpDocumentAsset('asset-cp', entry());
    if (asset === NEWER) throw new Error('an asset');
    expect(read).not.toHaveBeenCalled();
    const document = cpDocumentOf(asset);
    expect(document?.crease_pattern.line_segments).toHaveLength(4);
    expect(cpDocumentOf(asset)).toBe(document);
    expect(read).toHaveBeenCalledOnce();
    read.mockRestore();
  });

  it('is null for a text that does not read, which is kept', () => {
    const asset = readCpDocumentAsset('asset-cp', entry({ document: '{"crease_pattern":' }));
    if (asset === NEWER) throw new Error('an asset');
    expect(cpDocumentOf(asset)).toBeNull();
    expect(writeCpDocumentAsset(asset).document).toBe('{"crease_pattern":');
  });

  it('finds the asset that holds the same text, and no other', () => {
    const first = cpDocumentAsset('asset-1');
    const second = cpDocumentAsset('asset-2', 5);
    const assets = {
      'asset-0': { id: 'asset-0', unknown: { kind: 'cp-document', document: second.document } },
      'asset-1': first,
      'asset-2': second,
    };
    expect(sameCpDocumentAsset(assets, second.document)).toBe(second);
    expect(sameCpDocumentAsset(assets, cpDocumentAsset('x', 6).document)).toBeNull();
  });
});
