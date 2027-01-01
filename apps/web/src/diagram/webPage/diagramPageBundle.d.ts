/** The page that `page/pageEntry.ts` starts, bundled by itself (`vite/diagramPage.ts`). */
declare module 'virtual:diagram-page' {
  /** As it can stand in an element of a page. */
  export const script: string;
  /** Of that, for a page to say that it runs nothing else. */
  export const scriptHash: string;
  export const style: string;
}
