/**
 * What runs in an exported file, from its head. After it comes the diagram as an
 * ordinary page, for where no script runs, and then what this makes its own page
 * from. Should it fail, the ordinary page is there again.
 */
import { DiagramPage } from './diagramPage';
import { unpackPage } from './pagePack';
import { previewAsked } from './pagePreview';
import './plainList.module.css';
import { keepAwake } from './wakeLock';

const { documentElement: root } = document;
root.dataset.diagramPage = '';

function openPage(): void {
  const plain = document.querySelector('article[data-plain]')!;
  const packed = document.querySelector('script[data-packed]')!;
  const pictures = [...plain.querySelectorAll('li')].map(
    (step) => step.querySelector('img')?.getAttribute('src') ?? null
  );
  const preview = previewAsked(document);
  new DiagramPage(document.body, unpackPage(packed.textContent!), pictures, preview);
  plain.remove();
  packed.remove();
  const model = pictures[pictures.length - 1];
  if (model) document.querySelector('link[rel="icon"]')?.setAttribute('href', model);
  if (!preview) keepAwake();
}

document.addEventListener('DOMContentLoaded', () => {
  try {
    openPage();
  } catch (error) {
    document.querySelector('body > [data-view]')?.remove();
    delete root.dataset.diagramPage;
    throw error;
  }
});
