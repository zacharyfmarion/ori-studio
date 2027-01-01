/** An exported page as it is in a browser, for its tests: jsdom lays nothing out, so a test says how wide it is. */
import { vi } from 'vitest';
import i18n from '../../../i18n';
import { foldVideoGl } from '../../../fold/video/foldVideoGl.testSupport';
import { sheetWithCrease } from '../../../lib/paper/paperScene.fixtures';
import { framesByHand, type HandFrames } from '../../player/handFrames.testSupport';
import { recordedStrip } from '../../player/recordedDiagram.testSupport';
import type { RecordedDiagram } from '../../player/recordedDiagram';
import { recordPatterns } from '../../player/recordedPatterns';
import { coloredSide } from '../../player/paperFills';
import { svgDataUrl } from '../../player/svgBitmap';
import { stubDevice } from '../../../test/device';
import { pageWordsIn } from '../pageWordsIn';
import { DiagramPage } from './diagramPage';
import { PAGE_FORMAT, type PageCover, type PageData } from './pageData';
import type { PagePreview } from './pagePreview';

export const COVER_WORDS: PageCover = {
  title: 'Strip',
  subtitle: 'For tests',
  note: '',
  credits: [{ label: 'Author', value: 'Nobody' }],
};

/** The crease patterns of the strip's steps: two of them have one, a crease across its sheet. */
export const STRIP_PATTERNS = recordedStrip().steps.map((_, k) =>
  k === 0 || k === 2 ? sheetWithCrease() : undefined
);

const stripWithPatterns = (): RecordedDiagram => ({
  ...recordedStrip(),
  patterns: recordPatterns(STRIP_PATTERNS),
});

export const pageDataOf = (data: Partial<PageData> = {}): PageData => ({
  format: PAGE_FORMAT,
  cover: COVER_WORDS,
  words: pageWordsIn(i18n.t),
  diagram: stripWithPatterns(),
  ...data,
});

/** A picture for each step, with paper in the color the strip is in. */
export const picturesOf = ({ diagram }: PageData) => {
  const { paper } = diagram.style;
  const side = coloredSide(paper);
  const sheet = `<path data-paper="${side} 100" d="M0,0H9V9Z" fill="${paper[side]}"/>`;
  return diagram.steps.map((_, k) =>
    svgDataUrl(`<svg xmlns="http://www.w3.org/2000/svg" id="step-${k}">${sheet}</svg>`)
  );
};

export interface Browser {
  frames: HandFrames;
  /** Makes the window this wide, for what asks with a media query. */
  widen: (width: number) => void;
}

/** What a page finds in a browser and not in jsdom. Undone by `vi.unstubAllGlobals` and `vi.restoreAllMocks`. */
export function browserOf({
  width = 1280,
  hasGl = true,
}: { width?: number; hasGl?: boolean } = {}): Browser {
  const frames = framesByHand();
  const { gl } = foldVideoGl({ width: 600, height: 400 });
  const nothing = new Proxy({}, { get: () => () => undefined, set: () => true });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) =>
    kind === '2d' ? nothing : hasGl ? gl : null) as never);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    }
  );
  vi.stubGlobal(
    'Image',
    class {
      src = '';
      decode = () => Promise.resolve();
    }
  );
  vi.stubGlobal('createImageBitmap', async ({ width, height }: HTMLCanvasElement) => ({
    ...{ width, height },
    close: () => undefined,
  }));
  Element.prototype.scrollTo = () => undefined;

  return { frames, widen: stubWidth(width) };
}

/** Has the window this wide for media queries, and answers with what makes it another width. */
function stubWidth(width: number): (next: number) => void {
  const ofWidth = (wide: number) => ({ pointer: 'fine', width: wide, height: 800 }) as const;
  const turnInto = stubDevice(ofWidth(width));
  return (next) => turnInto(ofWidth(next));
}

/** Opens a page in the document, which the one before has left. */
export async function openPage(
  data: PageData,
  { frames }: Browser,
  preview: PagePreview | null = null
) {
  document.body.replaceChildren();
  const page = new DiagramPage(document.body, data, picturesOf(data), preview);
  await frames.pass(32);
  return page;
}
