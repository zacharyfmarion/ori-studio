/** The part of bidi-js that is used here; the package has no types of its own. */
declare module 'bidi-js' {
  interface EmbeddingLevels {
    /** Each UTF-16 unit's level. */
    levels: Uint8Array;
    /** The text's paragraphs, `end` the last unit of each, and the level each reads at. */
    paragraphs: { start: number; end: number; level: number }[];
  }
  interface Bidi {
    getEmbeddingLevels: (text: string, direction?: 'ltr' | 'rtl') => EmbeddingLevels;
  }
  export default function bidiFactory(): Bidi;
}
