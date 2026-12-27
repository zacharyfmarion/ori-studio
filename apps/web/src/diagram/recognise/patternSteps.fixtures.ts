/**
 * Diagrams whose steps are drawn from crease patterns of their own, for the
 * tests of what reads them: the hand-made steps of `foldLines.fixtures.ts`, as
 * a capture of those patterns leaves them.
 */
import {
  isCpDocumentAsset,
  ownsPattern,
  type DiagramDocument,
  type DiagramEntry,
} from '../document/diagramDocument';
import { stepsIn } from '../document/diagramSteps.fixtures';
import { diagramOf, type Drawn } from '../foldLines/foldLines.fixtures';

/** `document` with each step's picture of its pattern as that is now, where the diagram keeps it. */
export function captured(document: DiagramDocument): DiagramDocument {
  const steps = stepsIn(document).map((step) => {
    const { source } = step;
    if (source?.kind !== 'cp' || !ownsPattern(source)) return step;
    const asset = document.assets[source.pattern];
    if (!isCpDocumentAsset(asset)) return step;
    const { fingerprint, drawnFingerprint } = asset;
    const remembered =
      source.render.mode === 'crease-pattern'
        ? { fingerprint: drawnFingerprint ?? null }
        : { fingerprint, drawnFingerprint };
    return { ...step, source: { ...source, ...remembered } };
  });
  return { ...document, steps };
}

/** {@link diagramOf}, every picture as its pattern is now. */
export const capturedDiagram = (
  steps: readonly DiagramEntry[],
  patterns: Readonly<Record<string, readonly Drawn[]>>
): DiagramDocument => captured(diagramOf(steps, patterns));
