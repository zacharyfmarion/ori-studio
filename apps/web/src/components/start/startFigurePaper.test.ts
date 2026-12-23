import { describe, expect, it } from 'vitest';
import { parseCssRgb } from '../../simulator/simulatorPalette';
import { startFigurePaperStyle, type StartFigurePaper } from './startFigurePaper';

/** A theme, as the computed styles a figure reads it from. */
function theme(tokens: Record<string, string>): CSSStyleDeclaration {
  return { getPropertyValue: (name: string) => tokens[name] ?? '' } as CSSStyleDeclaration;
}

const NIGHT = theme({
  '--accent-primary': '#61afef',
  '--sim-paper-front': '#e5c07b',
  '--sim-paper-back': '#f4f1ea',
  '--text-primary': '#abb2bf',
});
const DAY = theme({
  '--accent-primary': 'rgb(3, 102, 214)',
  '--sim-paper-front': '#ffd24a',
  '--sim-paper-back': '#ffffff',
  '--text-primary': '#24292e',
});

/** What the figure is drawn in: the two sides of the paper and the ink. */
function colors(styles: CSSStyleDeclaration, paper: StartFigurePaper) {
  const style = startFigurePaperStyle(styles, paper);
  return { ...style.paper, ink: style.edges.color };
}

const brightness = (color: string) =>
  parseCssRgb(color, [0, 0, 0]).reduce((sum, channel) => sum + channel, 0);

describe('startFigurePaperStyle', () => {
  it('draws a model in its own colours, whatever the theme', () => {
    const green = { front: '#77ab56', back: '#ffffff', ink: '#364d27' } as const;
    expect(colors(NIGHT, green)).toEqual(green);
    expect(startFigurePaperStyle(DAY, green)).toEqual(startFigurePaperStyle(NIGHT, green));
  });

  it('draws a model that follows the theme in the theme’s accent, with a darker ink', () => {
    const night = colors(NIGHT, 'theme');
    expect(night).toMatchObject({ front: '#f4f1ea', back: '#61afef' });
    expect(brightness(night.ink)).toBeLessThan(brightness('#61afef'));
    expect(colors(DAY, 'theme')).toMatchObject({ front: '#ffffff', back: '#0366d6' });
  });

  it('falls back to the theme’s own paper where it has no accent', () => {
    const plain = theme({
      '--sim-paper-front': '#e5c07b',
      '--sim-paper-back': '#f4f1ea',
      '--text-primary': '#abb2bf',
    });
    expect(colors(plain, 'theme')).toEqual({ front: '#e5c07b', back: '#f4f1ea', ink: '#abb2bf' });
  });

  it('inks every crease alike, mountains and valleys too', () => {
    const { mountainFolds, valleyFolds, edges } = startFigurePaperStyle(NIGHT, 'theme');
    expect(mountainFolds.color).toBe(edges.color);
    expect(valleyFolds.color).toBe(edges.color);
  });
});
