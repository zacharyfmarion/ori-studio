import type { TFunction } from 'i18next';
import type { PaperPart } from './paperParts';

/** A part of a paper style, as its row names it. */
export function paperPartLabel(t: TFunction, part: PaperPart): string {
  switch (part) {
    case 'front':
      return t('dialogs:settings.paper.front', 'Front');
    case 'back':
      return t('dialogs:settings.paper.back', 'Back');
    case 'edges':
      return t('dialogs:settings.paper.pen.edges', 'Edges');
    case 'mountainFolds':
      return t('dialogs:settings.paper.pen.mountainFolds', 'Mountain folds');
    case 'valleyFolds':
      return t('dialogs:settings.paper.pen.valleyFolds', 'Valley folds');
    case 'auxCreases':
      return t('dialogs:settings.paper.pen.auxCreases', 'Auxiliary creases');
    case 'mountainDiagramCreases':
      return t('dialogs:settings.paper.part.mountainToMake', 'Mountain fold to make');
    case 'valleyDiagramCreases':
      return t('dialogs:settings.paper.part.valleyToMake', 'Valley fold to make');
    case 'arrows':
      return t('dialogs:settings.paper.pen.arrows', 'Arrows');
    case 'light':
      return t('dialogs:settings.paper.part.light', 'Light');
  }
}

/** A part heading a screen of its own, where nothing around it says it is of the paper. */
export function paperPartHeading(t: TFunction, part: PaperPart): string {
  switch (part) {
    case 'front':
      return t('dialogs:settings.paper.part.frontOfPaper', 'Front of the paper');
    case 'back':
      return t('dialogs:settings.paper.part.backOfPaper', 'Back of the paper');
    default:
      return paperPartLabel(t, part);
  }
}
