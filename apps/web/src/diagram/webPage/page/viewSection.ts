import { make } from './element';
import styles from './viewSection.module.css';

/** Some of what can be chosen of the view, under its name; `beside` is next to that. */
export function viewSection(
  name: string,
  beside: HTMLElement | null,
  ...content: HTMLElement[]
): HTMLElement {
  return make(
    'section',
    { class: styles.section },
    make('div', { class: styles.head }, make('h3', { class: styles.name }, name), beside),
    ...content
  );
}
