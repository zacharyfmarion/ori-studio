import { createLucideIcon } from 'lucide-react';

/** A mountain line, corner to corner, as Annotate's Line tool draws it. */
const LINE: Parameters<typeof createLucideIcon>[1][number] = [
  'path',
  {
    key: 'line',
    d: 'M3.5 20.5 20.5 3.5',
    strokeDasharray: '5.2 2 1.2 2',
    strokeLinecap: 'butt',
  },
];

/** The fold lines the app draws on a diagram's steps. */
export const FoldLinesIcon = createLucideIcon('fold-lines', [LINE]);

/** Those taken away. */
export const FoldLinesOffIcon = createLucideIcon('fold-lines-off', [
  LINE,
  ['path', { key: 'away', d: 'm15.5 15.5 5 5m0-5-5 5' }],
]);
