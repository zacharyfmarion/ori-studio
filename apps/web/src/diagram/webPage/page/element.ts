/**
 * Makes the page's elements. What an author wrote goes in as text and never as
 * markup.
 */
type Child = Node | string | null | false;
type Attributes = Readonly<Record<string, string | number | boolean | null | undefined>>;

export function make<Tag extends keyof HTMLElementTagNameMap>(
  tag: Tag,
  attributes: Attributes = {},
  ...children: Child[]
): HTMLElementTagNameMap[Tag] {
  const element = document.createElement(tag);
  setAll(element, attributes);
  for (const child of children) if (child) element.append(child);
  return element;
}

export function button(
  attributes: Attributes,
  onPress: () => void,
  ...children: Child[]
): HTMLButtonElement {
  const element = make('button', { type: 'button', ...attributes }, ...children);
  element.addEventListener('click', onPress);
  return element;
}

/**
 * A link to another site, in a tab of its own. The app's preview has its presses
 * too (`useFramedPages.ts`), as the desktop's window opens no tabs.
 */
export const outsideLink = (href: string, text: string): HTMLAnchorElement =>
  make('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text);

const SVG = 'http://www.w3.org/2000/svg';

/** A drawing made of lines, in a square 24 units wide. */
export function icon(...lines: string[]): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  setAll(svg, { viewBox: '0 0 24 24', 'aria-hidden': 'true' });
  for (const line of lines) {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', line);
    svg.append(path);
  }
  return svg;
}

function setAll(element: Element, attributes: Attributes): void {
  for (const [name, value] of Object.entries(attributes)) {
    if (value === null || value === undefined || value === false) continue;
    element.setAttribute(name, value === true ? '' : String(value));
  }
}

/** Says something of an element for its styles, or no longer does. */
export function mark(element: HTMLElement, name: string, value: string | boolean): void {
  if (value === false) delete element.dataset[name];
  else element.dataset[name] = value === true ? '' : value;
}

/** Sets custom properties, which are numbers, for its styles. */
export function measure(element: HTMLElement, values: Readonly<Record<string, number>>): void {
  for (const [name, value] of Object.entries(values)) {
    element.style.setProperty(`--${name}`, value.toFixed(4));
  }
}

/** An `<img>` of something that is told in words beside it. A lazy one is opened once it comes into view. */
export const picture = (src: string, loading: 'eager' | 'lazy' = 'eager') =>
  make('img', { loading, src, alt: '', draggable: 'false' });
