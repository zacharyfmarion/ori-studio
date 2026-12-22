import type { TFunction } from 'i18next';
import type { CpSnapTarget } from '../lib/creasePatternViewport';
import type { CpMeasureKind } from './measure';

/**
 * The measure tool's per-step prompt. Literal `t()` keys so the i18n extractor
 * sees every prompt; the step list follows the kind (2 points / 3 with a vertex).
 */
export function measureStepPrompt(t: TFunction, kind: CpMeasureKind, picked: number): string {
  if (kind === 'angle') {
    if (picked <= 0) return t('panels:creasePattern.measurePickFirstPoint', 'Pick first point');
    if (picked === 1) return t('panels:creasePattern.measurePickVertexPoint', 'Pick vertex point');
    return t('panels:creasePattern.measurePickSecondPoint', 'Pick second point');
  }
  return picked <= 0
    ? t('panels:creasePattern.measurePickFirstPoint', 'Pick first point')
    : t('panels:creasePattern.measurePickSecondPoint', 'Pick second point');
}

/** Literal-key `t()` calls so the extractor sees every snap name. */
export function measureSnapLabel(t: TFunction, kind: CpSnapTarget['kind'] | null): string {
  switch (kind) {
    case 'vertex':
      return t('panels:creasePattern.measureSnapVertex', 'vertex');
    case 'grid':
      return t('panels:creasePattern.measureSnapGrid', 'grid');
    case 'point':
      return t('panels:creasePattern.measureSnapPoint', 'point');
    case 'line':
      return t('panels:creasePattern.measureSnapCrease', 'crease');
    case 'crossing':
      return t('panels:creasePattern.measureSnapCrossing', 'crossing');
    default:
      return t('panels:creasePattern.measureSnapFree', 'free');
  }
}
