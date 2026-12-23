import { useLayoutEffect } from 'react';

/** How far up the app's messages start: the height of what has their corner. */
const TOAST_LIFT = '--toast-lift';

const above = (margin: number) => ({ bottom: `calc(${margin}px + var(${TOAST_LIFT}, 0px))` });

/** The toaster's margins, which are Sonner's own, over what has its corner. */
export const TOAST_OFFSET = above(24);
export const TOAST_OFFSET_ON_PHONE = above(16);

/** Keeps the app's messages above `bar` for as long as it is there: its buttons are in their corner. */
export function useToastsAbove(bar: HTMLElement | null): void {
  useLayoutEffect(() => {
    if (!bar) return;
    const { style } = document.documentElement;
    const lift = () => {
      const { top } = bar.getBoundingClientRect();
      style.setProperty(TOAST_LIFT, `${Math.max(0, window.innerHeight - top)}px`);
    };
    lift();
    const resized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(lift);
    resized?.observe(bar);
    window.addEventListener('resize', lift);
    return () => {
      resized?.disconnect();
      window.removeEventListener('resize', lift);
      style.removeProperty(TOAST_LIFT);
    };
  }, [bar]);
}
