import { useState } from 'react';

/**
 * Which of `tabs` is on show, or was the last to be: null until one of them has
 * been. An export window's page is one tab's, or several's with one page
 * between them, and stays mounted once it has been shown.
 */
export function useLastShown<Tab extends string, Own extends Tab>(
  shown: Tab,
  tabs: readonly Own[]
): Own | null {
  const now = tabs.find((tab) => tab === shown) ?? null;
  const [last, setLast] = useState(now);
  if (now !== null && now !== last) setLast(now);
  return now ?? last;
}
