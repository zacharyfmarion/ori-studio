import { regionReferenceFor } from '../../cp-workspace/regions/regionReference';
import { sheetRegions } from '../../cp-workspace/sheets/cpSheetRegions';
import { cpDocument, twoSquaresIndex } from '../capture/capture.fixtures';
import {
  chooseStepCreases,
  creasesFingerprint,
  drawnLinesFingerprint,
} from '../capture/captureCreases';
import type { DiagramCpRender, DiagramCpSource } from '../document/diagramDocument';
import { cpStep } from '../document/diagramSteps.fixtures';

export const CREASES: DiagramCpRender = { mode: 'crease-pattern', rotationDeg: 0 };

/** A step captured from one of the two squares: 0 is the left one. */
export function linkedStep(id: string, square: 0 | 1 = 0, render: DiagramCpRender = CREASES) {
  const [document, sheets] = [cpDocument(), twoSquaresIndex()];
  const scope = {
    kind: 'segment' as const,
    region: regionReferenceFor(sheetRegions(sheets)[square]!),
  };
  const choice = chooseStepCreases(document, scope, sheets);
  if (choice.status !== 'found') throw new Error('the square should be found');
  const step = cpStep(id, render);
  const source: DiagramCpSource = {
    ...(step.source as DiagramCpSource),
    scope,
    fingerprint: creasesFingerprint(choice.creases, render),
    drawnFingerprint: drawnLinesFingerprint(choice.creases, render),
  };
  return { ...step, source, creases: choice.creases };
}
