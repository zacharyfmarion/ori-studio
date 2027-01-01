/** What a page's cover says of the diagram: its title, and what its title block has. */
import type { TFunction } from 'i18next';
import { titleBlockStepCount, type DiagramDocument } from '../document/diagramDocument';
import { titleBlockDefaultWords } from '../document/titleBlockWords';
import type { PageCover } from './page/pageData';

export function pageCoverOf(document: DiagramDocument, t: TFunction): PageCover {
  const unwritten = titleBlockDefaultWords((key, english) => t(key, english));
  // What stands there for its author to type over is for no one else to read.
  const written = (text: string, blank: string) => (text === blank ? '' : text.trim());
  const title = written(document.title, unwritten.title);
  const { page, titleBlockContent: block } = document;
  const isShown = page.titleBlock.enabled && block;
  const credits = (isShown && block.credits) || [];
  return {
    title: title || t('dialogs:webPage.untitled', 'Origami diagram'),
    subtitle: isShown ? written(block.subtitle ?? '', unwritten.subtitle) : '',
    note: isShown ? (block.note ?? '') : '',
    credits: credits
      .map(({ label, value }) => ({
        label,
        value:
          typeof value === 'string'
            ? written(value, unwritten.authorName)
            : String(titleBlockStepCount(document)),
      }))
      .filter(({ value }) => value !== ''),
  };
}
