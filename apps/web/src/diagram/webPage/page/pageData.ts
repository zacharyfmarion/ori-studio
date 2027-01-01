/**
 * What an exported page is made from, as its file holds it packed
 * (`pagePack.ts`). The pictures of its steps are in the file as an ordinary
 * page, and its script takes them from there.
 */
import type { RecordedDiagram } from '../../player/recordedDiagram';
import type { PageWords } from './pageWords';

/** Goes up when what is in a file is no longer what an older page reads. */
export const PAGE_FORMAT = 1;

/** Where a page is before its first step; any other place is a step's. */
export const COVER = -1;

export interface PageCover {
  title: string;
  subtitle: string;
  note: string;
  credits: readonly { label: string; value: string }[];
}

export interface PageData {
  format: typeof PAGE_FORMAT;
  cover: PageCover;
  words: PageWords;
  diagram: RecordedDiagram;
}
