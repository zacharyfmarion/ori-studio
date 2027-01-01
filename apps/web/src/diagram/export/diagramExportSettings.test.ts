import { describe, expect, it } from 'vitest';
import { DEFAULT_PAGE_SETUP } from '../document/diagramDocument';
import {
  DEFAULT_DIAGRAM_EXPORT_SETTINGS,
  normalizeDiagramExportSettings,
} from './diagramExportSettings';
import { STEP_FILE_MM_RANGE, stepFileMinHeightMm } from './stepFileGeometry';

describe('normalizeDiagramExportSettings', () => {
  it('reads anything that is not settings as the defaults', () => {
    for (const value of [null, undefined, 'pdf', 42, []]) {
      expect(normalizeDiagramExportSettings(value)).toEqual(DEFAULT_DIAGRAM_EXPORT_SETTINGS);
    }
  });

  it('keeps what reads, and takes the default for each field that does not', () => {
    expect(
      normalizeDiagramExportSettings({
        kind: 'steps',
        pdf: 'print-shop',
        format: 'png',
        dpi: 600,
        number: 'caption',
        text: 'yes',
        sameSize: false,
        modelSize: 'one',
        widthMm: 120,
        heightMm: 'tall',
        transparent: false,
        creasePatterns: false,
      })
    ).toEqual({
      kind: 'steps',
      pdf: 'print-shop',
      format: 'png',
      dpi: 600,
      number: 'caption',
      text: true,
      sameSize: false,
      modelSize: 'one',
      widthMm: 120,
      heightMm: 100,
      transparent: false,
      creasePatterns: false,
    });
    expect(
      normalizeDiagramExportSettings({
        kind: 'docx',
        dpi: 72,
        modelSize: 'huge',
        number: 'everywhere',
        creasePatterns: 'yes',
      })
    ).toMatchObject({
      kind: 'pdf',
      modelSize: 'diagram',
      dpi: 300,
      number: null,
      creasePatterns: true,
    });
    for (const kind of ['svg', 'video', 'web-page'] as const)
      expect(normalizeDiagramExportSettings({ kind }).kind).toBe(kind);
  });

  it('reads numbers turned on before there was a choice as the pages’ way, and numbers turned off as hidden', () => {
    expect(normalizeDiagramExportSettings({ number: true }).number).toBeNull();
    expect(normalizeDiagramExportSettings({ number: false }).number).toBe('hidden');
  });

  it('holds the canvas to its range, tall enough for the number and the text it carries', () => {
    const tiny = normalizeDiagramExportSettings({
      widthMm: 1,
      heightMm: 1,
      number: 'box',
      text: true,
    });
    expect(tiny.widthMm).toBe(STEP_FILE_MM_RANGE.min);
    const tall = Math.ceil(stepFileMinHeightMm({ number: 'box', text: true }));
    expect(tiny.heightMm).toBe(tall);
    const bare = normalizeDiagramExportSettings({ heightMm: 1, number: 'hidden', text: false });
    expect(bare.heightMm).toBeLessThan(tiny.heightMm);
    // Numbers printed the pages' way take the room those pages' numbers do: of a diagram not known, the least.
    const following = { heightMm: 1, number: null, text: true };
    const least = Math.ceil(stepFileMinHeightMm({ number: 'hidden', text: true }));
    expect(least).toBeLessThan(tall);
    expect(normalizeDiagramExportSettings(following).heightMm).toBe(least);
    expect(
      normalizeDiagramExportSettings(following, {
        ...DEFAULT_PAGE_SETUP,
        stepNumberDisplay: 'apart',
      }).heightMm
    ).toBe(tall);
    expect(
      normalizeDiagramExportSettings(following, {
        ...DEFAULT_PAGE_SETUP,
        stepNumberDisplay: 'caption',
      }).heightMm
    ).toBe(least);
    expect(normalizeDiagramExportSettings({ widthMm: 9000 }).widthMm).toBe(STEP_FILE_MM_RANGE.max);
  });
});
