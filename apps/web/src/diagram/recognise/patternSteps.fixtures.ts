/**
 * Diagrams whose steps are drawn from crease patterns of their own, for the
 * tests of what reads them: the hand-made steps of `foldLines.fixtures.ts`, as
 * a capture of those patterns leaves them.
 */
import {
  isCpDocumentAsset,
  isTurn,
  ownsPattern,
  type DiagramDocument,
  type DiagramEntry,
} from '../document/diagramDocument';
import { diagramOf, type Drawn } from '../foldLines/foldLines.fixtures';

/** `document` with each step's picture of its pattern as that is now, where the diagram keeps it. */
export function captured(document: DiagramDocument): DiagramDocument {
  const steps = document.steps.map((entry) => {
    const source = isTurn(entry) ? null : entry.source;
    if (source?.kind !== 'cp' || !ownsPattern(source)) return entry;
    const asset = document.assets[source.pattern];
    if (!isCpDocumentAsset(asset)) return entry;
    const { fingerprint, drawnFingerprint } = asset;
    const remembered =
      source.render.mode === 'crease-pattern'
        ? { fingerprint: drawnFingerprint ?? null }
        : { fingerprint, drawnFingerprint };
    return { ...entry, source: { ...source, ...remembered } };
  });
  return { ...document, steps };
}

/** {@link diagramOf}, every picture as its pattern is now. */
export const capturedDiagram = (
  steps: readonly DiagramEntry[],
  patterns: Readonly<Record<string, readonly Drawn[]>>
): DiagramDocument => captured(diagramOf(steps, patterns));
