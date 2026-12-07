import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';
import { getShortcutDefinition, SHORTCUT_DEFINITIONS } from '../keyboard/shortcuts';
import { shortcutActionLabel, shortcutCategoryLabel, shortcutScopeLabel } from './shortcutLabels';

// Answers with the key, so a label read from the catalogue is told apart from
// the registry's English fallback, which is the same words.
const keyOf = ((key: string) => key) as unknown as TFunction;

describe('shortcutActionLabel', () => {
  it('names the Simulate rail’s verbs with its buttons’ own words', () => {
    const label = (id: 'simulator.exportView' | 'simulator.setUpright') =>
      shortcutActionLabel(keyOf, getShortcutDefinition(id)!);
    expect(label('simulator.exportView')).toBe('panels:simulatorExport.trigger');
    expect(label('simulator.setUpright')).toBe('panels:simulator.setUpright');
  });

  it('names every Diagram verb, its scope and its category from the catalogue', () => {
    for (const id of [
      'diagram.previousStep',
      'diagram.nextStep',
      'diagram.moveStepEarlier',
      'diagram.moveStepLater',
    ] as const) {
      expect(shortcutActionLabel(keyOf, getShortcutDefinition(id)!)).toBe(`tools:${id}`);
    }
    expect(shortcutScopeLabel(keyOf, 'diagram')).toBe('tools:diagram.scopeLabel');
    expect(shortcutCategoryLabel(keyOf, 'Diagram')).toBe('tools:diagram.categoryLabel');
  });

  it('names the folded pane’s 3D views from the catalogue, Home as the front view under its old id', () => {
    const label = (id: 'fold.topView' | 'fold.resetView' | 'fold.facePaper') =>
      shortcutActionLabel(keyOf, getShortcutDefinition(id)!);
    expect(label('fold.topView')).toBe('tools:fold.keys.frontView');
    expect(label('fold.resetView')).toBe('tools:fold.keys.resetView');
    expect(label('fold.facePaper')).toBe('tools:fold.keys.facePaper');
    // The registry's own English, which the list falls back to before the catalogue loads.
    expect(getShortcutDefinition('fold.topView')!.label).toBe('Front View');
  });

  it('names the 3D Rotate window’s Set upright with Edit’s words, bindable with no default key', () => {
    const definition = getShortcutDefinition('fold.setUpright')!;
    expect(shortcutActionLabel(keyOf, definition)).toBe('panels:simulator.setUpright');
    expect(definition.scope).toBe('fold');
    expect(definition.defaultChords).toEqual([]);
  });

  it('names every placement key on the pages, and its scope, from the catalogue', () => {
    const placement = SHORTCUT_DEFINITIONS.filter(
      (definition) => definition.scope === 'diagram-place'
    );
    expect(placement.length).toBe(9);
    for (const definition of placement) {
      expect(shortcutActionLabel(keyOf, definition)).toBe(`tools:${definition.id}`);
    }
    expect(shortcutScopeLabel(keyOf, 'diagram-place')).toBe('tools:diagram.placeScopeLabel');
  });
});
