/**
 * A step's own crease pattern in the diagram's assets ({@link DiagramCpDocumentAsset}):
 * how a file holds it, how much of one a file takes, and reading it when it is
 * first needed.
 */
import type { OristudioCpDocumentSnapshot } from '../../engine/oristudioCpTypes';
import { NEWER } from '../../lib/documentFile';
import { readCpPattern } from '../../lib/cpPatternText';
import {
  isCpDocumentAsset,
  type DiagramAsset,
  type DiagramCpDocumentAsset,
} from './diagramDocument';

/**
 * The longest pattern text a file takes: 8 MiB, about 44,000 lines at the 190
 * bytes one takes (measured over 484 real designs, the largest 9,396 lines and
 * 1.8 MB). A longer one is refused as it is drawn, and read as a newer build's.
 */
export const CP_DOCUMENT_MAX_BYTES = 8 * 1024 * 1024;

/** The fields it is written with. Changing what its text holds needs another, so that this build does not open it. */
export const CP_DOCUMENT_KEYS: ReadonlySet<string> = new Set([
  'id',
  'kind',
  'document',
  'fingerprint',
  'drawnFingerprint',
  'bytes',
]);

export function writeCpDocumentAsset(asset: DiagramCpDocumentAsset): Record<string, unknown> {
  return {
    id: asset.id,
    kind: 'cp-document',
    document: asset.document,
    fingerprint: asset.fingerprint,
    drawnFingerprint: asset.drawnFingerprint,
    bytes: asset.document.length,
  };
}

/**
 * The asset from a file, its text not parsed. Anything but what this build
 * writes is carried as a newer build's would be, damage too: it is the only
 * copy of what its step was drawn from.
 */
export function readCpDocumentAsset(
  id: string,
  entry: Record<string, unknown>
): DiagramCpDocumentAsset | typeof NEWER {
  const { document, fingerprint, drawnFingerprint } = entry;
  if (typeof document !== 'string' || document.length > CP_DOCUMENT_MAX_BYTES) return NEWER;
  if (typeof fingerprint !== 'string' || fingerprint.length === 0) return NEWER;
  if (typeof drawnFingerprint !== 'string' || drawnFingerprint.length === 0) return NEWER;
  return {
    id,
    kind: 'cp-document',
    document,
    fingerprint,
    drawnFingerprint,
    bytes: document.length,
  };
}

const documents = new WeakMap<DiagramCpDocumentAsset, OristudioCpDocumentSnapshot | null>();

/**
 * The pattern an asset holds, read once and shared by everyone who asks, so it
 * must not be changed; null for a text that does not read.
 */
export function cpDocumentOf(asset: DiagramCpDocumentAsset): OristudioCpDocumentSnapshot | null {
  let document = documents.get(asset);
  if (document === undefined) {
    document = readCpPattern(asset.document);
    documents.set(asset, document);
  }
  return document;
}

/** The asset that already holds this very pattern, for a step to share: compared whole, so never another's. */
export function sameCpDocumentAsset(
  assets: Readonly<Record<string, DiagramAsset>>,
  text: string
): DiagramCpDocumentAsset | null {
  return (
    Object.values(assets)
      .filter(isCpDocumentAsset)
      .find((asset) => asset.document === text) ?? null
  );
}
