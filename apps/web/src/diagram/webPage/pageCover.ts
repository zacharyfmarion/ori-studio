/**
 * What a page's cover says of the diagram: its title, and what its title block
 * has. What stands there for its author to type over is for no one else to read.
 */
import type { TFunction } from 'i18next';
import { titleBlockStepCount, type DiagramDocument } from '../document/diagramDocument';
import { writtenWords } from '../document/titleBlockWords';
import type { PageCover } from './page/pageData';

export function pageCoverOf(document: DiagramDocument, t: TFunction): PageCover {
  const { page, titleBlockContent: block } = document;
  const isShown = page.titleBlock.enabled && block;
  const credits = (isShown && block.credits) || [];
  return {
    title:
      writtenWords('title', document.title) || t('dialogs:webPage.untitled', 'Origami diagram'),
    subtitle: isShown ? writtenWords('subtitle', block.subtitle ?? '') : '',
    note: isShown ? (block.note ?? '') : '',
    credits: credits
      .map(({ label, value }) => ({
        label,
        value:
          typeof value === 'string'
            ? writtenWords('authorName', value)
            : String(titleBlockStepCount(document)),
      }))
      .filter(({ value }) => value !== ''),
  };
}
