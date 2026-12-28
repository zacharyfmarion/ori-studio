import { describe, expect, it } from 'vitest';
import { builtInPaperPreset, type PaperStylePreset } from './paper/paperPresets';
import { DEFAULT_PAPER_STYLE, setPaperStyleField, type PaperStyle } from './paper/paperStyle';
import {
  DEFAULT_PAPER_EXPORT_SETTINGS,
  PAPER_EXPORT_STYLE_SLOT,
  paperExportMemoryOf,
} from './paperExportSettings';
import { paperPresetRows } from './paperPresetRows';
import {
  freePaperStyleName,
  paperStyleInUse,
  withDisplayEdited,
  withExportStyle,
  withStyleAdded,
  withStyleDeleted,
  withStyleEdited,
  withStyleImported,
  withStyleOnScreen,
  withStyleRenamed,
  withStylesNamed,
  type PaperStyleNames,
  type PaperStyles,
} from './paperStyleList';
import { DEFAULT_PAPER_STYLE_SETTINGS } from './paperStyleSettings';

const NAMES: PaperStyleNames = {
  builtIn: ['Default', 'Diagram'],
  copyOfBuiltIn: (id) => (id === 'default' ? 'My Default' : 'My Diagram'),
  unnamed: 'My style',
};

const paper = (front: `#${string}`): PaperStyle =>
  setPaperStyleField(DEFAULT_PAPER_STYLE, 'paper.front', front);
const KRAFT: PaperStylePreset = { version: 1, name: 'Kraft', style: paper('#cf9f6c') };
const INDIGO: PaperStylePreset = { version: 1, name: 'Indigo', style: paper('#3f5fa8') };

const FIRST_RUN: PaperStyles = {
  paperStyle: DEFAULT_PAPER_STYLE_SETTINGS,
  paperExport: paperExportMemoryOf(DEFAULT_PAPER_EXPORT_SETTINGS),
  creasePatternFoldedFigureStyle: PAPER_EXPORT_STYLE_SLOT,
};
/** Kraft and Indigo saved, Indigo on screen. */
const OWN = [KRAFT, INDIGO].reduce(
  (styles, preset) => withStyleAdded(styles, preset, NAMES),
  FIRST_RUN
);

const row = ({ paperStyle }: PaperStyles, key: string) =>
  paperPresetRows(paperStyle.presets).find((entry) => entry.key === key)!;
const names = ({ paperStyle }: PaperStyles) => paperStyle.presets.map((preset) => preset.name);
const inUse = ({ paperStyle }: PaperStyles) => ({
  screen: paperStyleInUse(paperStyle, 'display')?.key ?? null,
  exports: paperStyle.export && (paperStyleInUse(paperStyle, 'export')?.key ?? null),
});

describe('changing the style on screen', () => {
  it('leaves a built-in as it is and makes a copy that has the change', () => {
    const changed = withStyleEdited(FIRST_RUN, paper('#cf9f6c'), NAMES);
    expect(names(changed)).toEqual(['My Default']);
    expect(inUse(changed)).toEqual({ screen: 'user:My Default', exports: null });
    expect(changed.paperStyle.display.paper.front).toBe('#cf9f6c');
    // The next change is to the copy, which there is then only one of.
    const again = withStyleEdited(changed, paper('#3f5fa8'), NAMES);
    expect(again.paperStyle.presets).toEqual([
      { version: 1, name: 'My Default', style: paper('#3f5fa8') },
    ]);
    // Changing the built-in anew makes another.
    const other = withStyleEdited(
      withStyleOnScreen(again, row(again, 'builtin:default')),
      paper('#2f8f8a'),
      NAMES
    );
    expect(names(other)).toEqual(['My Default', 'My Default 2']);
  });

  it('changes one of the person’s own in place, wherever it is used', () => {
    const both = withExportStyle(OWN, row(OWN, 'user:Indigo'));
    const changed = withStyleEdited(both, paper('#1d2f5e'), NAMES);
    expect(names(changed)).toEqual(['Kraft', 'Indigo']);
    expect(inUse(changed)).toEqual({ screen: 'user:Indigo', exports: 'user:Indigo' });
    expect(changed.paperStyle.export?.paper.front).toBe('#1d2f5e');
    expect(changed.paperStyle.presets[0]).toBe(OWN.paperStyle.presets[0]);
  });

  it('leaves exports on the built-in they use when the screen moves to its copy', () => {
    const both = withExportStyle(FIRST_RUN, row(FIRST_RUN, 'builtin:default'));
    const changed = withStyleEdited(both, paper('#cf9f6c'), NAMES);
    expect(inUse(changed)).toEqual({ screen: 'user:My Default', exports: 'builtin:default' });
  });

  it('keeps who made an imported style', () => {
    const imported = withStyleImported(FIRST_RUN, { ...KRAFT, author: 'Ada' }, NAMES);
    const changed = withStyleEdited(imported, paper('#3f5fa8'), NAMES);
    expect(changed.paperStyle.presets).toEqual([
      { version: 1, name: 'Kraft', author: 'Ada', style: paper('#3f5fa8') },
    ]);
  });

  it('is nothing to do when the values are the same', () => {
    expect(withStyleEdited(OWN, { ...INDIGO.style }, NAMES)).toBe(OWN);
  });
});

describe('changing what is on screen from a pane', () => {
  it('changes the person’s own style with it', () => {
    const changed = withDisplayEdited(OWN.paperStyle, paper('#1d2f5e'));
    expect(changed.presets).toEqual([KRAFT, { ...INDIGO, style: paper('#1d2f5e') }]);
    expect(changed.display.paper.front).toBe('#1d2f5e');
  });

  it('changes only the screen while a built-in is in use, or none is', () => {
    const changed = withDisplayEdited(FIRST_RUN.paperStyle, paper('#cf9f6c'));
    expect(changed.presets).toEqual([]);
    expect(paperStyleInUse(changed, 'display')).toBeNull();
    const again = withDisplayEdited(changed, paper('#3f5fa8'));
    expect(again.presets).toEqual([]);
    expect(again.display.paper.front).toBe('#3f5fa8');
  });
});

describe('which style is used where', () => {
  it('puts one on screen, and exports go with it until they have their own', () => {
    const kraft = withStyleOnScreen(OWN, row(OWN, 'user:Kraft'));
    expect(inUse(kraft)).toEqual({ screen: 'user:Kraft', exports: null });
    const apart = withExportStyle(kraft, row(kraft, 'builtin:diagram'));
    expect(inUse(apart)).toEqual({ screen: 'user:Kraft', exports: 'builtin:diagram' });
    const back = withExportStyle(apart, null);
    expect(back.paperStyle).toEqual(kraft.paperStyle);
  });

  it('is nothing to do for the style already in use', () => {
    expect(withStyleOnScreen(OWN, row(OWN, 'user:Indigo'))).toBe(OWN);
    expect(withStyleOnScreen(FIRST_RUN, row(FIRST_RUN, 'builtin:default'))).toBe(FIRST_RUN);
    expect(withExportStyle(OWN, null)).toBe(OWN);
    const apart = withExportStyle(OWN, row(OWN, 'user:Kraft'));
    expect(withExportStyle(apart, row(apart, 'user:Kraft'))).toBe(apart);
  });
});

describe('names', () => {
  it('finds the next free one, clear of the built-ins too', () => {
    const { presets } = OWN.paperStyle;
    expect(freePaperStyleName('Washi', presets, NAMES)).toBe('Washi');
    expect(freePaperStyleName(' Kraft ', presets, NAMES)).toBe('Kraft 2');
    expect(freePaperStyleName('Default', presets, NAMES)).toBe('Default 2');
    expect(freePaperStyleName('Kraft', [...presets, { ...KRAFT, name: 'Kraft 2' }], NAMES)).toBe(
      'Kraft 3'
    );
  });

  it('keeps to the longest name a style can have, count and all', () => {
    const long = 'k'.repeat(100);
    const taken = [{ ...KRAFT, name: 'k'.repeat(80) }];
    expect(freePaperStyleName(long, [], NAMES)).toBe('k'.repeat(80));
    expect(freePaperStyleName(long, taken, NAMES)).toBe(`${'k'.repeat(78)} 2`);
  });

  it('carries a new name to everything that remembers the style', () => {
    const remembered: PaperStyles = {
      ...withExportStyle(OWN, row(OWN, 'user:Indigo')),
      paperExport: {
        ...OWN.paperExport,
        step: { ...OWN.paperExport.step, style: 'user:Indigo' },
        simulation: { ...OWN.paperExport.simulation, style: 'user:Kraft' },
      },
      creasePatternFoldedFigureStyle: 'user:Indigo',
    };
    const renamed = withStyleRenamed(remembered, 'Indigo', ' Midnight ', NAMES);
    expect(names(renamed)).toEqual(['Kraft', 'Midnight']);
    expect(inUse(renamed)).toEqual({ screen: 'user:Midnight', exports: 'user:Midnight' });
    expect(renamed.paperExport.step.style).toBe('user:Midnight');
    expect(renamed.paperExport.simulation).toBe(remembered.paperExport.simulation);
    expect(renamed.creasePatternFoldedFigureStyle).toBe('user:Midnight');
  });

  it('takes the next free name for one that is taken, and none for a blank', () => {
    expect(names(withStyleRenamed(OWN, 'Indigo', 'Kraft', NAMES))).toEqual(['Kraft', 'Kraft 2']);
    expect(withStyleRenamed(OWN, 'Indigo', '  ', NAMES)).toBe(OWN);
    expect(withStyleRenamed(OWN, 'Indigo', 'Indigo ', NAMES)).toBe(OWN);
    expect(withStyleRenamed(OWN, 'Washi', 'Mulberry', NAMES)).toBe(OWN);
  });
});

describe('deleting one', () => {
  it('puts Default on screen in its place, and exports on what is on screen', () => {
    const used: PaperStyles = {
      ...withExportStyle(OWN, row(OWN, 'user:Indigo')),
      paperExport: {
        ...OWN.paperExport,
        step: { ...OWN.paperExport.step, style: 'user:Indigo' },
      },
      creasePatternFoldedFigureStyle: 'user:Indigo',
    };
    const without = withStyleDeleted(used, 'Indigo');
    expect(names(without)).toEqual(['Kraft']);
    expect(inUse(without)).toEqual({ screen: 'builtin:default', exports: null });
    expect(without.paperExport.step.style).toBe(PAPER_EXPORT_STYLE_SLOT);
    expect(without.creasePatternFoldedFigureStyle).toBe(PAPER_EXPORT_STYLE_SLOT);
  });

  it('leaves the screen and exports alone when they use another', () => {
    const apart = withExportStyle(OWN, row(OWN, 'builtin:diagram'));
    const without = withStyleDeleted(apart, 'Kraft');
    expect(inUse(without)).toEqual({ screen: 'user:Indigo', exports: 'builtin:diagram' });
    expect(without.paperExport).toBe(apart.paperExport);
    expect(withStyleDeleted(OWN, 'Washi')).toBe(OWN);
  });
});

describe('a style from a file', () => {
  it('joins the list, on screen, without replacing one of the same name', () => {
    const other = { ...KRAFT, style: paper('#a87b4c') };
    const imported = withStyleImported(OWN, other, NAMES);
    expect(names(imported)).toEqual(['Kraft', 'Indigo', 'Kraft 2']);
    expect(imported.paperStyle.presets[0]).toEqual(KRAFT);
    expect(inUse(imported).screen).toBe('user:Kraft 2');
  });

  it('is the one already here when it is the same style', () => {
    const imported = withStyleImported(OWN, { ...KRAFT }, NAMES);
    expect(names(imported)).toEqual(['Kraft', 'Indigo']);
    expect(inUse(imported).screen).toBe('user:Kraft');
  });
});

describe('naming what has no name', () => {
  it('leaves a list whose styles are all named as it is, a first run included', () => {
    expect(withStylesNamed(FIRST_RUN, NAMES)).toBe(FIRST_RUN);
    expect(withStylesNamed(OWN, NAMES)).toBe(OWN);
  });

  it('makes a style of what a pane left on screen', () => {
    const edited = {
      ...FIRST_RUN,
      paperStyle: withDisplayEdited(FIRST_RUN.paperStyle, paper('#cf9f6c')),
    };
    const named = withStylesNamed(edited, NAMES);
    expect(named.paperStyle.presets).toEqual([
      { version: 1, name: 'My Default', style: paper('#cf9f6c') },
    ]);
    expect(inUse(named)).toEqual({ screen: 'user:My Default', exports: null });
    expect(withStylesNamed(named, NAMES)).toBe(named);
  });

  it('gives a changed style a name of its own, and leaves the one it came from', () => {
    const changed: PaperStyles = {
      ...OWN,
      paperStyle: { ...OWN.paperStyle, display: paper('#1d2f5e') },
    };
    const named = withStylesNamed(changed, NAMES);
    expect(names(named)).toEqual(['Kraft', 'Indigo', 'Indigo 2']);
    expect(named.paperStyle.presets[1]).toEqual(INDIGO);
    expect(inUse(named).screen).toBe('user:Indigo 2');
  });

  it('is a style of the same values where there is one', () => {
    const reset: PaperStyles = {
      ...OWN,
      paperStyle: { ...OWN.paperStyle, display: DEFAULT_PAPER_STYLE },
    };
    const named = withStylesNamed(reset, NAMES);
    expect(names(named)).toEqual(['Kraft', 'Indigo']);
    expect(inUse(named).screen).toBe('builtin:default');
  });

  it('names what exports were set apart to, after the screen’s', () => {
    const diagram = builtInPaperPreset('diagram').style;
    const apart: PaperStyles = {
      ...FIRST_RUN,
      paperStyle: {
        display: paper('#cf9f6c'),
        export: setPaperStyleField(diagram, 'erode', 0.01),
        presets: [],
        appliedPreset: { display: null, export: 'builtin:diagram' },
      },
    };
    const named = withStylesNamed(apart, NAMES);
    expect(names(named)).toEqual(['My style', 'My Diagram']);
    expect(inUse(named)).toEqual({ screen: 'user:My style', exports: 'user:My Diagram' });
    // Set apart to what the screen shows, they are one style.
    const same = withStylesNamed(
      { ...apart, paperStyle: { ...apart.paperStyle, export: paper('#cf9f6c') } },
      NAMES
    );
    expect(names(same)).toEqual(['My style']);
    expect(inUse(same)).toEqual({ screen: 'user:My style', exports: 'user:My style' });
  });
});
