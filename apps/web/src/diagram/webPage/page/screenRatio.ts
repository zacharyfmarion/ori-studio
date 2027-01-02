/** How many of a canvas's pixels are in one of the page's: as sharp as the screen, up to what an eye can tell. */
export const screenRatio = () => Math.min(window.devicePixelRatio || 1, 2);
