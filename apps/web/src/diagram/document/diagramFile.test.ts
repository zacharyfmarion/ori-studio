// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

import { DEFAULT_PAPER_STYLE } from '../../lib/paper/paperStyle';
import {
  DEFAULT_DIAGRAM_STYLE,
  DEFAULT_FLOW_PACKING,
  DEFAULT_PAGE_SETUP,
  PAGE_SETTINGS,
  PAGE_SETTING_KEYS,
  createDiagram,
  createStep,
  duplicateStep,
  insertSteps,
  setDiagramStyle,
  setHanStyle,
  setPageSetup,
  setPageStarts,
  setStepText,
  setTitleBlockContent,
  setTurn,
  createTurn,
  isLockedTurn,
  isTurn,
  stepNumber,
  withPageArrangements,
  withoutPageArrangements,
  type DiagramPageArrangement,
  type DiagramIdFactory,
  type DiagramCpRender,
  type DiagramCpSource,
  type DiagramPageSetup,
  type DiagramRotation,
  type DiagramTitleBlockContentPatch,
  type KnownDiagramAnnotation,
} from './diagramDocument';
import { readDiagram, storedCpSource, storedSceneJson, writeDiagram } from './diagramFile';
import { withRotationDegrees } from './diagramRotation';
import { withTurnPreset } from '../../lib/steps/turn';
import { SVG_STORED_MAX_BYTES, sanitizeSvg } from '../upload/svgSanitize';
import { SCENE_JSON_MAX_BYTES } from './paperFacesFile';
import { MAX_STORED_STROKES } from '../../cp-workspace/sheets/sheetThumbnail';
import {
  insertPictureSteps,
  setStepText as setText,
  type KnownDiagramAsset,
} from './diagramDocument';
import { CP_DOCUMENT_MAX_BYTES } from './cpDocumentAsset';
import {
  createNativeProjectFile,
  parseNativeProjectFile,
  serializeNativeProjectFile,
} from '../../lib/nativeProjectFile';
import {
  cpDocumentAsset,
  cpStep,
  fixedPicture,
  FIXED_SVG,
  ownedStep,
  referencesStep,
  scenePicture,
  stepDiagramPicture,
  stepsIn,
} from './diagramSteps.fixtures';
import { markup, sceneOf, sheetWithCrease } from '../../lib/paper/paperScene.fixtures';
import { diagramLayoutSteps } from '../pages/diagramPages';
import { cellSlots } from '../pages/stepPlaces';
import { simulatorShapeOf, storedSimulatedShape } from '../capture/simulatedShape';
import type { SheetPoint } from '../../simulator/simulatorShape';

function sequentialIds(): DiagramIdFactory {
  let next = 0;
  return (prefix) => `${prefix}-${++next}`;
}

/** What `serializeNativeProjectFile` does to the value, and back. */
const throughJson = (value: unknown) => JSON.parse(JSON.stringify(value, null, 2));

function sampleDiagram() {
  const ids = sequentialIds();
  let diagram = createDiagram({ title: 'Crane · 千纸鹤', hanStyle: 'sc', newId: ids });
  diagram = insertSteps(diagram, [createStep(ids), createStep(ids)], 0);
  diagram = setStepText(diagram, stepsIn(diagram)[0].id, 'Fold the corner up.');
  diagram = setStepText(diagram, stepsIn(diagram)[1].id, '将底角向上折至顶角。');
  return setPageSetup(diagram, {
    layout: 'flow',
    columns: 4,
    pageNumbers: { enabled: true, first: 3 },
  });
}

describe('writeDiagram / readDiagram', () => {
  it('round-trips every field a Phase 1 diagram holds', () => {
    const diagram = sampleDiagram();
    const read = readDiagram(throughJson(writeDiagram(diagram)));
    expect(read).not.toBeNull();
    expect(read!.readOnly).toBe(false);
    expect(read!.document).toEqual(diagram);
  });

  it('writes every page setting, whatever its value, in one order, and reads a file without one as its legacy value', () => {
    // Every setting said, a default as much as a choice: a later change to a default reaches no saved diagram.
    const fresh = throughJson(writeDiagram(createDiagram({ newId: sequentialIds() })));
    expect(Object.keys(fresh.page)).toEqual([...PAGE_SETTING_KEYS]);
    expect(fresh.page).toEqual(DEFAULT_PAGE_SETUP);
    const chosen = throughJson(writeDiagram(sampleDiagram()));
    expect(Object.keys(chosen.page)).toEqual([...PAGE_SETTING_KEYS]);
    // Use the legacy value for a setting the writer did not yet know.
    for (const key of PAGE_SETTING_KEYS) {
      const { [key]: _unsaid, ...page } = chosen.page;
      const read = readDiagram({ ...chosen, page })!;
      expect(read.readOnly, key).toBe(false);
      expect(read.document.newer, key).toBeUndefined();
      const legacy =
        key === 'stepsPerPage'
          ? PAGE_SETTINGS.stepsPerPage.legacy(chosen.page)
          : PAGE_SETTINGS[key].legacy;
      expect(read.document.page[key], key).toEqual(legacy);
      // Older diagrams retain their original encoding of the page flow.
      expect(throughJson(writeDiagram(read.document)).page[key], key).toEqual(
        key === 'flowContinuation' ? undefined : legacy
      );
    }
    expect(PAGE_SETTINGS.layout).toEqual({ default: 'flow', legacy: 'grid' });
    expect(PAGE_SETTINGS.stepsPerPage.legacy({ columns: 4, rows: 3 })).toBe(12);
  });

  it('writes the chosen continuation and preserves an older diagram until its author changes page flow', () => {
    const fresh = throughJson(writeDiagram(sampleDiagram()));
    expect(fresh.page.flowContinuation).toBe('stacked');
    const { flowContinuation: _new, ...page } = fresh.page;
    const old = { ...fresh, page };
    const { document } = readDiagram(old)!;
    expect(document.page.flowContinuation).toBe('spread');
    expect(JSON.stringify(writeDiagram(document))).toBe(JSON.stringify(old));
    expect(
      throughJson(writeDiagram(setPageSetup(document, { showTitle: false }))).page
    ).not.toHaveProperty('flowContinuation');
    const stacked = setPageSetup(document, { flowContinuation: 'stacked' });
    for (const value of ['stacked', 'spread'] as const) {
      const chosen = setPageSetup(stacked, { flowContinuation: value });
      const written = throughJson(writeDiagram(chosen));
      expect(written.page.flowContinuation).toBe(value);
      expect(readDiagram(written)!.document).toEqual(chosen);
    }
    const future = readDiagram({
      ...fresh,
      page: { ...page, flowContinuation: 'future-mode' },
    })!.document;
    expect(future.page.flowContinuation).toBe('spread');
    expect(throughJson(writeDiagram(future)).page.flowContinuation).toBe('future-mode');
  });

  it('writes the first page’s side, either one, and reads a file without it as the left', () => {
    const left = throughJson(writeDiagram(sampleDiagram()));
    expect(left.page.firstPageSide).toBe('left');
    const { firstPageSide: _unsaid, ...unsaid } = left.page;
    expect(readDiagram({ ...left, page: unsaid })!.document.page.firstPageSide).toBe('left');
    const onTheRight = setPageSetup(sampleDiagram(), { firstPageSide: 'right' });
    const right = throughJson(writeDiagram(onTheRight));
    expect(right.page.firstPageSide).toBe('right');
    const read = readDiagram(right)!;
    expect(read.readOnly).toBe(false);
    expect(read.document).toEqual(onTheRight);
    // Damage reads as the left; a side this build has no name for is a newer build's, shown as the left and kept.
    expect(
      readDiagram({ ...right, page: { ...right.page, firstPageSide: 3 } })!.document.page
        .firstPageSide
    ).toBe('left');
    const both = readDiagram({ ...right, page: { ...right.page, firstPageSide: 'both' } })!;
    expect(both.readOnly).toBe(false);
    expect(both.document.page.firstPageSide).toBe('left');
    expect(throughJson(writeDiagram(both.document)).page.firstPageSide).toBe('both');
  });

  it('writes how the step numbers show, and reads a file without it, or with a way this build has no name for, as numbers standing apart', () => {
    const plain = throughJson(writeDiagram(sampleDiagram()));
    expect(plain.page.stepNumberDisplay).toBe('apart');
    const { stepNumberDisplay: _display, ...unsaid } = plain.page;
    // Every file saved before the choice drew its numbers apart.
    expect(readDiagram({ ...plain, page: unsaid })!.document.page.stepNumberDisplay).toBe('apart');
    for (const display of ['caption', 'hidden'] as const) {
      const chosen = setPageSetup(sampleDiagram(), { stepNumberDisplay: display });
      const written = throughJson(writeDiagram(chosen));
      expect(written.page.stepNumberDisplay).toBe(display);
      const read = readDiagram(written)!;
      expect(read.readOnly).toBe(false);
      expect(read.document).toEqual(chosen);
    }
    // Damage reads as apart; a way this build has no name for is a newer build's, shown apart and kept.
    expect(
      readDiagram({ ...plain, page: { ...plain.page, stepNumberDisplay: 2 } })!.document.page
        .stepNumberDisplay
    ).toBe('apart');
    const newer = readDiagram({ ...plain, page: { ...plain.page, stepNumberDisplay: 'margin' } })!;
    expect(newer.readOnly).toBe(false);
    expect(newer.document.page.stepNumberDisplay).toBe('apart');
    expect(throughJson(writeDiagram(newer.document)).page.stepNumberDisplay).toBe('margin');
    // Set here, it is this build's again.
    const set = setPageSetup(newer.document, { stepNumberDisplay: 'caption' });
    expect(throughJson(writeDiagram(set)).page.stepNumberDisplay).toBe('caption');
  });

  it('writes the flow band’s width and colour whatever they are, and reads a file without them as their legacy values', () => {
    const plain = throughJson(writeDiagram(sampleDiagram()));
    expect(plain.page).toMatchObject({ pathWidthMm: 20, pathColor: '#ecece8' });
    const { pathWidthMm: _width, pathColor: _color, ...unsaid } = plain.page;
    // 20 mm: a file that never chose, which drew the band in proportion to its steps until 2026-10-08, too.
    expect(readDiagram({ ...plain, page: unsaid })!.document.page).toMatchObject({
      pathWidthMm: 20,
      pathColor: '#ecece8',
    });
    const chosen = setPageSetup(sampleDiagram(), { pathWidthMm: 18, pathColor: '#D6E8F5' });
    expect(chosen.page).toMatchObject({ pathWidthMm: 18, pathColor: '#d6e8f5' });
    const written = throughJson(writeDiagram(chosen));
    expect(written.page).toMatchObject({ pathWidthMm: 18, pathColor: '#d6e8f5' });
    const read = readDiagram(written)!;
    expect(read.readOnly).toBe(false);
    expect(read.document).toEqual(chosen);
    // Back to the defaults: said as they are.
    const reset = throughJson(
      writeDiagram(setPageSetup(chosen, { pathWidthMm: 20, pathColor: '#ecece8' }))
    );
    expect(reset.page).toMatchObject({ pathWidthMm: 20, pathColor: '#ecece8' });
    // A width past the range is shown clamped, as the margin is, and written back as it came; damage reads as the default.
    const page = (patch: Record<string, unknown>) =>
      readDiagram({ ...written, page: { ...written.page, ...patch } })!;
    expect(page({ pathWidthMm: 400 }).document.page.pathWidthMm).toBe(60);
    expect(throughJson(writeDiagram(page({ pathWidthMm: 400 }).document)).page.pathWidthMm).toBe(
      400
    );
    expect(page({ pathWidthMm: 1 }).document.page.pathWidthMm).toBe(4);
    expect(page({ pathWidthMm: '18' }).document.page.pathWidthMm).toBe(20);
    expect(page({ pathWidthMm: null }).document.page.pathWidthMm).toBe(20);
    expect(page({ pathColor: 7 }).document.page.pathColor).toBe('#ecece8');
    expect(page({ pathColor: 7 }).readOnly).toBe(false);
    // A colour in a notation this build cannot read is a newer build's: shown as the default, kept as it came.
    for (const pathColor of ['oklch(0.9 0.02 90)', '#d6e8f580', 'teal']) {
      const newer = page({ pathColor });
      expect(newer.readOnly, pathColor).toBe(false);
      expect(newer.document.page.pathColor, pathColor).toBe('#ecece8');
      expect(throughJson(writeDiagram(newer.document)).page.pathColor, pathColor).toBe(pathColor);
    }
  });

  it('writes the steps per page always, and reads a file without them as its columns × rows', () => {
    // A new diagram's flow, 9 on its 3 × 3: said.
    const fresh = throughJson(writeDiagram(createDiagram({ newId: sequentialIds() })));
    expect(fresh.page.stepsPerPage).toBe(9);
    expect(readDiagram(fresh)!.document.page.stepsPerPage).toBe(9);
    const seven = setPageSetup(sampleDiagram(), { stepsPerPage: 7 });
    const written = throughJson(writeDiagram(seven));
    expect(written.page.stepsPerPage).toBe(7);
    const read = readDiagram(written)!;
    expect(read.readOnly).toBe(false);
    expect(read.document).toEqual(seven);
    // A grid keeps them, for when it turns back to flow, and says them where they are its cells too.
    const grid = setPageSetup(seven, { layout: 'grid', columns: 4, rows: 3 });
    const gridWritten = throughJson(writeDiagram(grid));
    expect(gridWritten.page.stepsPerPage).toBe(7);
    expect(readDiagram(gridWritten)!.document).toEqual(grid);
    const twelve = throughJson(writeDiagram(setPageSetup(grid, { stepsPerPage: 12 })));
    expect(twelve.page.stepsPerPage).toBe(12);
    expect(readDiagram(twelve)!.document.page).toMatchObject({
      layout: 'grid',
      columns: 4,
      rows: 3,
      stepsPerPage: 12,
    });
    // A flow page from before they could be chosen holds as many steps as its columns and rows did, 5 × 6 included.
    const { stepsPerPage: _unsaid, ...before } = written.page;
    const page = (patch: Record<string, unknown>) =>
      readDiagram({ ...written, page: { ...before, ...patch } })!;
    expect(page({ columns: 2, rows: 3 }).document.page.stepsPerPage).toBe(6);
    expect(page({ columns: 4, rows: 3 }).readOnly).toBe(false);
    expect(page({ columns: 5, rows: 5 }).document.page.stepsPerPage).toBe(25);
    expect(page({ columns: 5, rows: 6 }).document.page.stepsPerPage).toBe(30);
    // Clamped to their range, whole; damage reads as the columns × rows.
    expect(page({ stepsPerPage: 40 }).document.page.stepsPerPage).toBe(30);
    expect(page({ stepsPerPage: 1 }).document.page.stepsPerPage).toBe(2);
    expect(page({ stepsPerPage: 7.4 }).document.page.stepsPerPage).toBe(7);
    expect(page({ stepsPerPage: '7', columns: 2, rows: 2 }).document.page.stepsPerPage).toBe(4);
    expect(page({ stepsPerPage: '7' }).readOnly).toBe(false);
  });

  it('carries steps per page past this build’s range as a newer build’s, and reads unsaid ones from the columns and rows as said', () => {
    const written = throughJson(writeDiagram(sampleDiagram()));
    const { stepsPerPage: _unsaid, ...before } = written.page;
    const page = (patch: Record<string, unknown>) =>
      readDiagram({ ...written, page: { ...before, ...patch } })!;
    for (const [stepsPerPage, shown] of [
      [36, 30],
      [1, 2],
    ] as const) {
      const newer = page({ stepsPerPage });
      expect(newer.readOnly).toBe(false);
      expect(newer.document.page.stepsPerPage).toBe(shown);
      expect(newer.document.newer).toEqual({ page: { stepsPerPage } });
      expect(throughJson(writeDiagram(newer.document)).page.stepsPerPage).toBe(stepsPerPage);
      // Chosen here, they are this build's.
      expect(
        throughJson(writeDiagram(setPageSetup(newer.document, { stepsPerPage: 8 }))).page
          .stepsPerPage
      ).toBe(8);
    }
    // A newer build's 24 columns of 1 row, its steps per page unsaid: 24, as it meant them, saved as it came and said.
    const wide = page({ columns: 24, rows: 1 });
    expect(wide.document.page).toMatchObject({ columns: 23, rows: 1, stepsPerPage: 24 });
    expect(throughJson(writeDiagram(wide.document)).page).toEqual({
      ...before,
      columns: 24,
      rows: 1,
      stepsPerPage: 24,
    });
  });

  describe('a custom paper size and one column (diagram-custom-paper-and-one-column.md)', () => {
    const written = () => throughJson(writeDiagram(sampleDiagram()));
    /** The sample diagram as a file saying `patch` on its page, its custom size unsaid unless the patch says it. */
    const page = (patch: Record<string, unknown>) => {
      const file = written();
      const { customSize: _unsaid, ...before } = file.page;
      return readDiagram({ ...file, page: { ...before, ...patch } })!;
    };

    it('writes a custom size whole, and reads it back as it was', () => {
      const custom = setPageSetup(sampleDiagram(), {
        size: 'custom',
        customSize: { widthMm: 170, heightMm: 240.5 },
        orientation: 'landscape',
      });
      const file = throughJson(writeDiagram(custom));
      expect(file.page).toMatchObject({
        size: 'custom',
        customSize: { widthMm: 170, heightMm: 240.5 },
        orientation: 'landscape',
      });
      // Right after the size, in the order of the table.
      expect(Object.keys(file.page).slice(0, 3)).toEqual(['size', 'customSize', 'orientation']);
      const read = readDiagram(file)!;
      expect(read.readOnly).toBe(false);
      expect(read.document.newer).toBeUndefined();
      expect(read.document).toEqual(custom);
      // Kept under a named size, for the file to say every setting.
      const named = throughJson(writeDiagram(setPageSetup(custom, { size: 'a5' })));
      expect(named.page.customSize).toEqual({ widthMm: 170, heightMm: 240.5 });
    });

    it('reads a custom size it is not told as A4’s sides, and damage as its legacy value', () => {
      const legacy = { widthMm: 210, heightMm: 297 };
      expect(page({}).document.page.customSize).toEqual(legacy);
      // `custom` with no sides said, hand-edited: an A4 sheet.
      expect(page({ size: 'custom' }).document.page).toMatchObject({
        size: 'custom',
        customSize: legacy,
      });
      expect(
        page({ customSize: { widthMm: '170', heightMm: 240 } }).document.page.customSize
      ).toEqual({ widthMm: 210, heightMm: 240 });
      const notASheet = page({ customSize: 'big' });
      expect(notASheet.document.page.customSize).toEqual(legacy);
      expect(notASheet.document.newer).toBeUndefined();
    });

    it('carries a newer build’s custom size as it came, a side past the range or a field it has no name for, shown held to the range', () => {
      for (const [customSize, shown] of [
        [
          { widthMm: 1200, heightMm: 240 },
          { widthMm: 1000, heightMm: 240 },
        ],
        [
          { widthMm: 170, heightMm: 40 },
          { widthMm: 170, heightMm: 100 },
        ],
        [
          { widthMm: 170, heightMm: 240, bleedMm: 3 },
          { widthMm: 170, heightMm: 240 },
        ],
      ] as const) {
        const label = JSON.stringify(customSize);
        const newer = page({ size: 'custom', customSize });
        expect(newer.readOnly, label).toBe(false);
        expect(newer.document.page.customSize, label).toEqual(shown);
        expect(newer.document.newer, label).toEqual({ page: { customSize } });
        expect(throughJson(writeDiagram(newer.document)).page.customSize, label).toEqual(
          customSize
        );
        // Typed here, it is this build's.
        const typed = setPageSetup(newer.document, { customSize: { widthMm: 180, heightMm: 240 } });
        expect(throughJson(writeDiagram(typed)).page.customSize, label).toEqual({
          widthMm: 180,
          heightMm: 240,
        });
      }
    });

    it('reads one column as this build’s, and none as a newer build’s', () => {
      const one = page({ layout: 'grid', columns: 1 });
      expect(one.document.page.columns).toBe(1);
      expect(one.document.newer).toBeUndefined();
      expect(throughJson(writeDiagram(one.document)).page.columns).toBe(1);
      const none = page({ layout: 'grid', columns: 0 });
      expect(none.document.page.columns).toBe(1);
      expect(none.document.newer).toEqual({ page: { columns: 0 } });
      expect(throughJson(writeDiagram(none.document)).page.columns).toBe(0);
    });
  });

  describe('the flow’s packing (diagram-flow-packing.md, Decision 7)', () => {
    const PACKING_KEYS = [
      'flowBands',
      'flowPreferBands',
      'flowBendSteps',
      'flowNesting',
      'flowSteadiness',
    ];
    const packingSaid = (page: Record<string, unknown>) =>
      Object.keys(page).filter((key) => PACKING_KEYS.includes(key));
    /** The packing every flow page had before it could be chosen, Zach's (Decision 7): what a file that does not say it reads as. */
    const LEGACY_PACKING = {
      flowBands: 'auto',
      flowPreferBands: 0.5,
      flowBendSteps: true,
      flowNesting: 0.8,
      flowSteadiness: 0.85,
    } as const;

    it('writes every choice, a default too, and reads a file without one as the packing every page had before: Zach’s', () => {
      // Said, at its default: part of every flow page's signature, so a default changed later re-packs nothing saved.
      const plain = throughJson(writeDiagram(sampleDiagram()));
      expect(packingSaid(plain.page)).toEqual(PACKING_KEYS);
      expect(plain.page).toMatchObject(DEFAULT_FLOW_PACKING);
      expect(createDiagram().page).toMatchObject(DEFAULT_FLOW_PACKING);
      // Unsaid, as every file before every setting was said: the legacy packing, Zach's (Decision 7).
      const unsaid = Object.fromEntries(
        Object.entries(plain.page).filter(([key]) => !PACKING_KEYS.includes(key))
      );
      const legacy = readDiagram({ ...plain, page: unsaid })!;
      expect(legacy.document.page).toMatchObject(LEGACY_PACKING);
      expect(legacy.document).toEqual(
        readDiagram({ ...plain, page: { ...plain.page, ...LEGACY_PACKING } })!.document
      );
      const choices = {
        flowBands: 3,
        flowPreferBands: 0.2,
        flowBendSteps: false,
        flowNesting: 0.4,
        flowSteadiness: 1,
      } as const;
      const chosen = setPageSetup(sampleDiagram(), choices);
      const written = throughJson(writeDiagram(chosen));
      expect(written.page).toMatchObject(choices);
      const read = readDiagram(written)!;
      expect(read.readOnly).toBe(false);
      expect(read.document).toEqual(chosen);
      // Back to the defaults: said as they are.
      expect(throughJson(writeDiagram(setPageSetup(chosen, DEFAULT_FLOW_PACKING))).page).toEqual(
        plain.page
      );
    });

    it('starts a new diagram at a steadiness of 0.5, and keeps every file’s as it says it, or reads it as 0.85 (Zach, 2026-10-15)', () => {
      expect(PAGE_SETTINGS.flowSteadiness).toEqual({ default: 0.5, legacy: 0.85 });
      expect(createDiagram().page.flowSteadiness).toBe(0.5);
      const plain = throughJson(writeDiagram(sampleDiagram()));
      expect(plain.page.flowSteadiness).toBe(0.5);
      // Saved at 0.85, as every diagram until now: read and written back at 0.85, its pages packed as they were.
      const saved = readDiagram({ ...plain, page: { ...plain.page, flowSteadiness: 0.85 } })!;
      expect(saved.document.page.flowSteadiness).toBe(0.85);
      expect(throughJson(writeDiagram(saved.document)).page.flowSteadiness).toBe(0.85);
      // A file that does not say it, written before every setting was said: 0.85, and said from then on.
      const { flowSteadiness: _unsaid, ...unsaid } = plain.page;
      const old = readDiagram({ ...plain, page: unsaid })!;
      expect(old.document.page.flowSteadiness).toBe(0.85);
      expect(throughJson(writeDiagram(old.document)).page.flowSteadiness).toBe(0.85);
    });

    it('holds each choice to its range, a band count whole, and reads damage as the packing every page had before', () => {
      // As a hand-made patch might say them: past the ranges, a band count not whole.
      const set = (patch: Record<string, unknown>) =>
        setPageSetup(sampleDiagram(), patch as Partial<DiagramPageSetup>).page;
      expect(set({ flowBands: 7 })).toMatchObject({ flowBands: 5 });
      expect(set({ flowBands: 3.4 })).toMatchObject({ flowBands: 3 });
      expect(set({ flowNesting: 2, flowSteadiness: -1, flowPreferBands: 1.5 })).toMatchObject({
        flowNesting: 1,
        flowSteadiness: 0,
        flowPreferBands: 1,
      });
      const plain = throughJson(writeDiagram(sampleDiagram()));
      const page = (patch: Record<string, unknown>) =>
        readDiagram({ ...plain, page: { ...plain.page, ...patch } })!;
      // Within range, a band count not whole is rounded, as the steps per page are: this build's, not a newer one's.
      expect(page({ flowBands: 3.4 }).document.page.flowBands).toBe(3);
      expect(page({ flowBands: 3.4 }).document.newer).toBeUndefined();
      for (const damage of [
        { flowBendSteps: 'yes' },
        { flowNesting: null },
        { flowSteadiness: '0.5' },
        { flowPreferBands: Number.NaN },
        { flowBands: null },
        { flowBands: true },
      ]) {
        const read = page(damage);
        expect(read.readOnly, JSON.stringify(damage)).toBe(false);
        // The damaged setting as a file that does not say it; the rest as the file says them, a new diagram's.
        const [key] = Object.keys(damage) as (keyof typeof LEGACY_PACKING)[];
        expect(read.document.page, JSON.stringify(damage)).toMatchObject({
          ...DEFAULT_FLOW_PACKING,
          [key!]: LEGACY_PACKING[key!],
        });
        expect(read.document.newer, JSON.stringify(damage)).toBeUndefined();
      }
    });

    it('carries a choice past this build’s range, or a band word it has no name for, as a newer build’s', () => {
      const plain = throughJson(writeDiagram(sampleDiagram()));
      const page = (patch: Record<string, unknown>) =>
        readDiagram({ ...plain, page: { ...plain.page, ...patch } })!;
      for (const [patch, shown] of [
        [{ flowBands: 6 }, { flowBands: 5 }],
        [{ flowBands: 1 }, { flowBands: 2 }],
        [{ flowBands: 'fit' }, { flowBands: 'auto' }],
        [{ flowPreferBands: 1.5 }, { flowPreferBands: 1 }],
        [{ flowNesting: -0.2 }, { flowNesting: 0 }],
        [{ flowSteadiness: 2 }, { flowSteadiness: 1 }],
      ] as const) {
        const newer = page(patch);
        expect(newer.readOnly).toBe(false);
        expect(newer.document.page).toMatchObject(shown);
        expect(newer.document.newer).toEqual({ page: patch });
        expect(throughJson(writeDiagram(newer.document)).page).toEqual({ ...plain.page, ...patch });
        // Chosen here, it is this build's.
        const [key] = Object.keys(patch) as (keyof typeof DEFAULT_FLOW_PACKING)[];
        const chosen = setPageSetup(newer.document, {
          [key!]: DEFAULT_FLOW_PACKING[key!],
        } as Partial<DiagramPageSetup>);
        expect(chosen.newer).toBeUndefined();
        expect(throughJson(writeDiagram(chosen)).page).toEqual(plain.page);
      }
    });
  });

  describe('the title block (diagram-title-block.md)', () => {
    const LEGACY = { enabled: false, heightShare: 0.27 };

    it('writes its setting whole, always, and reads a file without it, or with it damaged, as no block', () => {
      // A new diagram has the block, J1b's shorter one (2026-10-15), and says so.
      const plain = throughJson(writeDiagram(sampleDiagram()));
      expect(plain.page.titleBlock).toEqual({ enabled: true, heightShare: 0.23 });
      const on = setPageSetup(sampleDiagram(), { titleBlock: { enabled: true, heightShare: 0.3 } });
      const written = throughJson(writeDiagram(on));
      expect(written.page.titleBlock).toEqual({ enabled: true, heightShare: 0.3 });
      expect(readDiagram(written)!.document).toEqual(on);
      const page = (titleBlock: unknown) =>
        readDiagram({ ...written, page: { ...written.page, titleBlock } })!;
      // Unsaid: a first page drawn before there was a block, which has none.
      const { titleBlock: _unsaid, ...unsaid } = written.page;
      expect(readDiagram({ ...written, page: unsaid })!.document.page.titleBlock).toEqual(LEGACY);
      // Damaged, whole or a field at a time: the legacy value, as damage elsewhere reads.
      for (const [damage, shown] of [
        ['on', LEGACY],
        [null, LEGACY],
        [[true, 0.3], LEGACY],
        [{ enabled: 'yes', heightShare: '0.3' }, LEGACY],
        [{ enabled: true }, { enabled: true, heightShare: 0.27 }],
        [
          { enabled: true, heightShare: Number.NaN },
          { enabled: true, heightShare: 0.27 },
        ],
      ] as const) {
        const read = page(damage);
        expect(read.readOnly, JSON.stringify(damage)).toBe(false);
        expect(read.document.newer, JSON.stringify(damage)).toBeUndefined();
        expect(read.document.page.titleBlock, JSON.stringify(damage)).toEqual(shown);
      }
      // An edit holds the share to its range.
      expect(
        setPageSetup(sampleDiagram(), { titleBlock: { enabled: true, heightShare: 0.9 } }).page
          .titleBlock
      ).toEqual({
        enabled: true,
        heightShare: 0.5,
      });
    });

    it('carries a share past this build’s range, or a field it has no name for, as a newer build’s: shown as the nearest block here', () => {
      const on = throughJson(
        writeDiagram(
          setPageSetup(sampleDiagram(), { titleBlock: { enabled: true, heightShare: 0.3 } })
        )
      );
      for (const [titleBlock, shown] of [
        [
          { enabled: true, heightShare: 0.6 },
          { enabled: true, heightShare: 0.5 },
        ],
        [
          { enabled: true, heightShare: 0.1 },
          { enabled: true, heightShare: 0.15 },
        ],
        [
          { enabled: true, heightShare: 0.3, at: 'bottom' },
          { enabled: true, heightShare: 0.3 },
        ],
        [
          { enabled: false, heightShare: 0.3, at: 'bottom' },
          { enabled: false, heightShare: 0.3 },
        ],
      ] as const) {
        const written = { ...on, page: { ...on.page, titleBlock } };
        const read = readDiagram(written)!;
        expect(read.readOnly).toBe(false);
        // Each field it knows read as a margin past its range is (rule 2), so the first page holds what the newer
        // build's held at the same share, and the pages after it keep their steps; its value written back as it came.
        expect(read.document.page.titleBlock, JSON.stringify(titleBlock)).toEqual(shown);
        expect(read.document.newer).toEqual({ page: { titleBlock } });
        expect(throughJson(writeDiagram(read.document))).toEqual(written);
        // Another setting changed keeps it; the block set here is this build's.
        expect(
          throughJson(writeDiagram(setPageSetup(read.document, { marginMm: 15 }))).page.titleBlock
        ).toEqual(titleBlock);
        const chosen = setPageSetup(read.document, {
          titleBlock: { enabled: true, heightShare: 0.3 },
        });
        expect(chosen.newer).toBeUndefined();
        expect(throughJson(writeDiagram(chosen))).toEqual(on);
      }
    });

    it('cuts and signs every page of a newer build’s block with a field it has no name for as that block’s: none re-packs', () => {
      // Twenty steps, nine a page: seven on the first under the block, then nine and four.
      const steps = Array.from({ length: 20 }, (_, index) => cpStep(`s${index}`));
      const saved = setPageSetup(insertSteps(createDiagram({ newId: sequentialIds() }), steps, 0), {
        layout: 'flow',
        stepsPerPage: 9,
        titleBlock: { enabled: true, heightShare: 0.27 },
      });
      const written = throughJson(writeDiagram(saved));
      const newer = readDiagram({
        ...written,
        page: { ...written.page, titleBlock: { ...written.page.titleBlock, align: 'center' } },
      })!;
      expect(newer.document.newer).toBeDefined();
      expect(cellSlots(newer.document).pages.map((page) => page.length)).toEqual([7, 9, 4]);
      expect(cellSlots(newer.document).signatures).toEqual(cellSlots(saved).signatures);
    });

    it('writes its content only when a part is set, in one order, and reads each part', () => {
      const plain = throughJson(writeDiagram(sampleDiagram()));
      expect(plain).not.toHaveProperty('titleBlockContent');
      const set = [
        { note: '設計：笠原邦彦\n用紙：15 cm', patternSize: 0.5, modelSize: 0.75 },
        { credits: { op: 'add', credit: { label: '作者', value: '笠原邦彦' } } },
        { credits: { op: 'add', credit: { label: '工程数', value: { kind: 'step-count' } } } },
        {
          subtitle: '折り紙の図',
          pattern: { kind: 'none' },
          model: { kind: 'step', stepId: 'step-3' },
        },
      ].reduce(
        (document, patch) => setTitleBlockContent(document, patch as DiagramTitleBlockContentPatch),
        sampleDiagram()
      );
      const written = throughJson(writeDiagram(set));
      expect(JSON.stringify(written.titleBlockContent)).toBe(
        JSON.stringify({
          model: { kind: 'step', stepId: 'step-3' },
          pattern: { kind: 'none' },
          subtitle: '折り紙の図',
          credits: [
            { label: '作者', value: '笠原邦彦' },
            { label: '工程数', value: { kind: 'step-count' } },
          ],
          note: '設計：笠原邦彦\n用紙：15 cm',
          modelSize: 0.75,
          patternSize: 0.5,
        })
      );
      const read = readDiagram(written)!;
      expect(read.document).toEqual(set);
      expect(read.document.newer).toBeUndefined();
      expect(throughJson(writeDiagram(read.document))).toEqual(written);
      // Every part back to Auto, its default or none: nothing written.
      const cleared = [
        {
          model: 'auto',
          pattern: 'auto',
          subtitle: '',
          note: '',
          modelSize: 'default',
          patternSize: 0.79,
        },
        { credits: { op: 'remove', at: 0 } },
        { credits: { op: 'remove', at: 0 } },
      ].reduce(
        (document, patch) => setTitleBlockContent(document, patch as DiagramTitleBlockContentPatch),
        set
      );
      expect(throughJson(writeDiagram(cleared))).toEqual(plain);
    });

    it('keeps a size a file says at the default as it says it: unsaid is the default, said is the author’s', () => {
      const base = throughJson(writeDiagram(sampleDiagram()));
      const written = { ...base, titleBlockContent: { modelSize: 0.59, patternSize: 0.79 } };
      const read = readDiagram(written)!;
      expect(read.document.titleBlockContent).toEqual({ modelSize: 0.59, patternSize: 0.79 });
      expect(throughJson(writeDiagram(read.document))).toEqual(written);
    });

    it('drops a part that does not read alone, as Auto, none or the default; the rest reads', () => {
      const base = throughJson(
        writeDiagram(setTitleBlockContent(sampleDiagram(), { pattern: { kind: 'none' } }))
      );
      const content = (titleBlockContent: unknown) => readDiagram({ ...base, titleBlockContent })!;
      for (const damage of [
        { model: 'step-1' },
        { model: { stepId: 'step-1' } },
        { model: { kind: 'step' } },
        { model: { kind: 'step', stepId: '' } },
        { model: { kind: 3 } },
        { subtitle: 3 },
        { subtitle: ' \n ' },
        { note: ['Design: Lang'] },
        { note: '  \n ' },
        { credits: 'Author: Lang' },
        { credits: { label: 'Author', value: 'Lang' } },
        { credits: [] },
        { credits: ['Author', 3, null, [{ label: 'Author' }]] },
        { modelSize: '0.5' },
        { patternSize: null },
        { byline: 3 },
        { byline: '  \n ' },
      ]) {
        const read = content({ ...damage, pattern: { kind: 'none' } });
        expect(read.readOnly, JSON.stringify(damage)).toBe(false);
        expect(read.document.titleBlockContent, JSON.stringify(damage)).toEqual({
          pattern: { kind: 'none' },
        });
        expect(read.document.newer, JSON.stringify(damage)).toBeUndefined();
      }
      // Content that is no object at all: none.
      for (const damage of ['auto', 7, null, []]) {
        const read = content(damage);
        expect(read.document.titleBlockContent, JSON.stringify(damage)).toBeUndefined();
        expect(read.document.newer, JSON.stringify(damage)).toBeUndefined();
      }
      // Text is cleaned as every string a user typed is; the subtitle, a label and a text value are one line each.
      expect(
        content({
          subtitle: 'Origami\ndiagram',
          credits: [{ label: 'Au\u0000thor', value: 'Robert\nLang' }],
          note: 'Design\u0000: Lang\nPaper: 15 cm',
        }).document.titleBlockContent
      ).toEqual({
        subtitle: 'Origami diagram',
        credits: [{ label: 'Author', value: 'Robert Lang' }],
        note: 'Design: Lang\nPaper: 15 cm',
      });
    });

    it('reads a credit leniently: a field that does not read is empty, the credit kept', () => {
      const base = throughJson(writeDiagram(sampleDiagram()));
      const read = readDiagram({
        ...base,
        titleBlockContent: {
          credits: [
            { label: 3, value: 'Lang' },
            { label: 'Paper' },
            { label: 'Size', value: 60 },
            { label: 'Steps', value: { kind: 3 } },
            {},
          ],
        },
      })!;
      expect(read.document.newer).toBeUndefined();
      expect(read.document.titleBlockContent).toEqual({
        credits: [
          { label: '', value: 'Lang' },
          { label: 'Paper', value: '' },
          { label: 'Size', value: '' },
          { label: 'Steps', value: '' },
          { label: '', value: '' },
        ],
      });
    });

    it('reads this branch’s byline as the note, and never writes it', () => {
      const base = throughJson(writeDiagram(sampleDiagram()));
      const read = (titleBlockContent: unknown) =>
        readDiagram({ ...base, titleBlockContent })!.document;
      const bylined = read({
        model: { kind: 'none' },
        byline: '디자인: 김민수\n종이: 35 cm 정사각형',
      });
      expect(bylined.newer).toBeUndefined();
      expect(bylined.titleBlockContent).toEqual({
        model: { kind: 'none' },
        note: '디자인: 김민수\n종이: 35 cm 정사각형',
      });
      expect(throughJson(writeDiagram(bylined)).titleBlockContent).toEqual({
        model: { kind: 'none' },
        note: '디자인: 김민수\n종이: 35 cm 정사각형',
      });
      // A note said wins; a byline beside it is let go.
      expect(read({ byline: 'Design: Lang', note: 'Paper: 15 cm' }).titleBlockContent).toEqual({
        note: 'Paper: 15 cm',
      });
      expect(read({ byline: 'Design: Lang', note: ' ' }).titleBlockContent).toEqual({
        note: 'Design: Lang',
      });
    });

    it('reads back exactly what an edit set: the edit holds a source to what the file reads', () => {
      const set = setTitleBlockContent(sampleDiagram(), {
        model: { kind: 'step', stepId: '' },
        pattern: { kind: 'none' },
      });
      expect(readDiagram(throughJson(writeDiagram(set)))!.document).toEqual(set);
    });

    it('carries a part of a kind or with a field it has no name for, and a field of its own, as a newer build’s: Auto here', () => {
      const base = throughJson(
        writeDiagram(setTitleBlockContent(sampleDiagram(), { note: 'Design: Lang' }))
      );
      for (const [patch, carried] of [
        [{ model: { kind: 'own', step: { id: 'title-model' } } }, 'model'],
        [
          { pattern: { kind: 'own', scope: {}, fingerprint: 'fp', thumbnail: 'thumb-own' } },
          'pattern',
        ],
        [{ model: { kind: 'step', stepId: 'step-1', pose: 'front' } }, 'model'],
        [{ pattern: { kind: 'none', why: 'no pattern' } }, 'pattern'],
        [{ ribbon: 'gold' }, 'ribbon'],
      ] as const) {
        const titleBlockContent = { ...patch, note: 'Design: Lang' };
        const written = { ...base, titleBlockContent };
        const read = readDiagram(written)!;
        expect(read.readOnly, carried).toBe(false);
        expect(read.document.titleBlockContent, carried).toEqual({ note: 'Design: Lang' });
        expect(read.document.newer, carried).toEqual({ titleBlockContent: patch });
        expect(throughJson(writeDiagram(read.document)), carried).toEqual(written);
        // Another part set keeps it; that part set here lets it go.
        const noted = throughJson(
          writeDiagram(setTitleBlockContent(read.document, { note: 'Design: Kasahara' }))
        );
        expect(noted.titleBlockContent, carried).toEqual({ ...patch, note: 'Design: Kasahara' });
        if (carried !== 'ribbon') {
          const auto = setTitleBlockContent(read.document, { [carried]: 'auto' });
          expect(auto.newer, carried).toBeUndefined();
          expect(throughJson(writeDiagram(auto)), carried).toEqual(base);
        }
      }
    });

    it('carries credits with a credit or a value it has no name for, shown as it reads them, until the credits are edited here', () => {
      const base = throughJson(
        writeDiagram(setTitleBlockContent(sampleDiagram(), { note: 'Design: Lang' }))
      );
      for (const [credits, shown] of [
        [
          [
            { label: 'Author', value: 'Lang' },
            { label: 'Pages', value: { kind: 'page-count' } },
          ],
          [
            { label: 'Author', value: 'Lang' },
            { label: 'Pages', value: '' },
          ],
        ],
        [
          [{ label: 'Steps', value: { kind: 'step-count', from: 2 } }],
          [{ label: 'Steps', value: '' }],
        ],
        [
          [{ label: 'Author', value: 'Lang', align: 'right' }],
          [{ label: 'Author', value: 'Lang' }],
        ],
      ] as const) {
        const written = { ...base, titleBlockContent: { credits, note: 'Design: Lang' } };
        const read = readDiagram(written)!;
        const label = JSON.stringify(credits);
        expect(read.readOnly, label).toBe(false);
        expect(read.document.titleBlockContent, label).toEqual({
          credits: shown,
          note: 'Design: Lang',
        });
        expect(read.document.newer, label).toEqual({ titleBlockContent: { credits } });
        expect(throughJson(writeDiagram(read.document)), label).toEqual(written);
        // Another part set keeps them; a credit edited here lets them go, the list as shown here taking their place.
        expect(
          throughJson(writeDiagram(setTitleBlockContent(read.document, { note: 'Paper' })))
            .titleBlockContent.credits,
          label
        ).toEqual(credits);
        const edited = setTitleBlockContent(read.document, {
          credits: { op: 'set', at: 0, label: 'By' },
        });
        expect(edited.newer, label).toBeUndefined();
        expect(throughJson(writeDiagram(edited)).titleBlockContent.credits, label).toEqual([
          { ...shown[0], label: 'By' },
          ...shown.slice(1),
        ]);
      }
    });

    it('carries a size past its range as a newer build’s, drawn here at the nearest, until it is set here', () => {
      const base = throughJson(writeDiagram(sampleDiagram()));
      for (const [titleBlockContent, shown, carried] of [
        [{ modelSize: 1.4 }, { modelSize: 1 }, { modelSize: 1.4 }],
        [{ patternSize: 0.1 }, { patternSize: 0.3 }, { patternSize: 0.1 }],
        [
          { modelSize: 1.4, patternSize: 0.5 },
          { modelSize: 1, patternSize: 0.5 },
          { modelSize: 1.4 },
        ],
      ] as const) {
        const written = { ...base, titleBlockContent };
        const read = readDiagram(written)!;
        const label = JSON.stringify(titleBlockContent);
        expect(read.document.titleBlockContent, label).toEqual(shown);
        expect(read.document.newer, label).toEqual({ titleBlockContent: carried });
        expect(throughJson(writeDiagram(read.document)), label).toEqual(written);
      }
      const read = readDiagram({ ...base, titleBlockContent: { modelSize: 1.4 } })!.document;
      const set = setTitleBlockContent(read, { modelSize: 0.9 });
      expect(set.newer).toBeUndefined();
      expect(throughJson(writeDiagram(set)).titleBlockContent).toEqual({ modelSize: 0.9 });
    });

    it('carries a subtitle or a note of a kind it has no name for — a richer one — as a newer build’s, none here until set here (review, 2026-10-15)', () => {
      const base = throughJson(writeDiagram(sampleDiagram()));
      const rich = {
        kind: 'rich',
        blocks: [
          { text: 'Design: ', marks: [] },
          { text: 'Lang', marks: ['italic'] },
        ],
      };
      for (const titleBlockContent of [
        { note: rich },
        { subtitle: { kind: 'styled', text: 'Origami diagram' } },
        { note: rich, credits: [{ label: 'Steps', value: { kind: 'step-count' } }] },
      ]) {
        const written = { ...base, titleBlockContent };
        const read = readDiagram(written)!;
        const label = JSON.stringify(titleBlockContent);
        expect(read.readOnly, label).toBe(false);
        expect(read.document.titleBlockContent?.note, label).toBeUndefined();
        expect(read.document.titleBlockContent?.subtitle, label).toBeUndefined();
        expect(throughJson(writeDiagram(read.document)), label).toEqual(written);
      }
      // Set here, it is this build's: the newer one let go.
      const read = readDiagram({ ...base, titleBlockContent: { note: rich } })!.document;
      const set = setTitleBlockContent(read, { note: 'Design: Lang' });
      expect(set.newer).toBeUndefined();
      expect(throughJson(writeDiagram(set)).titleBlockContent).toEqual({ note: 'Design: Lang' });
    });
  });

  describe('the page arrangements (diagram-flow-packing.md, Decision 1)', () => {
    /** A packed page of the sample's two steps, the second standing in the bend after band 0, packed for a Size of 2. */
    const ARRANGED: DiagramPageArrangement = {
      signature: 'pack-1:abc',
      k: 0.912345,
      steps: {
        'step-3': {
          box: [120.5, 40, 62.25, 80.1],
          scale: { frameMm: 41.2346 },
          band: 0,
          bend: true,
          zoomScale: 2,
          numberRoom: 9.43,
        },
        'step-2': { box: [12, 30.04, 70, 90], scale: { mmPerUnit: 0.512346 }, band: 0 },
      },
    };
    const arranged = () => withPageArrangements(sampleDiagram(), { 'step-2': ARRANGED });

    it('round-trips a flow’s, its keys and fields written in one order, so a second save writes the same', () => {
      const document = arranged();
      const written = throughJson(writeDiagram(document));
      expect(Object.keys(written.pageArrangements)).toEqual(['step-2']);
      expect(written.pageArrangements['step-2']).toEqual({
        signature: 'pack-1:abc',
        k: 0.912345,
        steps: {
          'step-2': { box: [12, 30.04, 70, 90], scale: { mmPerUnit: 0.512346 }, band: 0 },
          'step-3': {
            box: [120.5, 40, 62.25, 80.1],
            scale: { frameMm: 41.2346 },
            band: 0,
            bend: true,
            zoomScale: 2,
            numberRoom: 9.43,
          },
        },
      });
      // Steps by id, each step's fields as this build writes them.
      expect(Object.keys(written.pageArrangements['step-2'].steps)).toEqual(['step-2', 'step-3']);
      expect(Object.keys(written.pageArrangements['step-2'].steps['step-3'])).toEqual([
        'box',
        'scale',
        'band',
        'bend',
        'zoomScale',
        'numberRoom',
      ]);
      const read = readDiagram(written)!;
      expect(read.readOnly).toBe(false);
      expect(read.document).toEqual(document);
      expect(read.document.newer).toBeUndefined();
      expect(JSON.stringify(writeDiagram(read.document))).toBe(
        JSON.stringify(writeDiagram(document))
      );
      // Several pages, by key.
      const two = withPageArrangements(document, { 'step-3': ARRANGED, 'step-2': ARRANGED });
      expect(Object.keys(throughJson(writeDiagram(two)).pageArrangements)).toEqual([
        'step-2',
        'step-3',
      ]);
    });

    it('writes none for a diagram without any, or in the grid', () => {
      expect('pageArrangements' in throughJson(writeDiagram(sampleDiagram()))).toBe(false);
      expect(
        'pageArrangements' in
          throughJson(writeDiagram(setPageSetup(arranged(), { layout: 'grid' })))
      ).toBe(false);
      expect(
        readDiagram(throughJson(writeDiagram(sampleDiagram())))!.document.pageArrangements
      ).toBeUndefined();
    });

    it('drops a malformed arrangement alone, and reads anything but a record as none', () => {
      const written = throughJson(writeDiagram(arranged()));
      const good = written.pageArrangements['step-2'];
      const step = good.steps['step-2'];
      const withStep = (patch: Record<string, unknown>) => ({
        ...good,
        steps: { ...good.steps, 'step-2': { ...step, ...patch } },
      });
      for (const damage of [
        7,
        null,
        { ...good, signature: 4 },
        { ...good, k: 0 },
        { ...good, k: '1' },
        { ...good, steps: [] },
        { signature: 'pack-1:abc', k: 1 },
        { ...good, steps: { ...good.steps, 'step-2': 'here' } },
        withStep({ box: [1, 2, 3] }),
        withStep({ box: [1, 2, 0, 4] }),
        withStep({ box: [1, 2, 3, Number.NaN] }),
        withStep({ scale: { mmPerUnit: 0 } }),
        withStep({ scale: { mmPerUnit: 1, frameMm: 2 } }),
        withStep({ scale: 3 }),
        withStep({ band: -1 }),
        withStep({ band: 1.5 }),
        withStep({ band: undefined }),
        withStep({ bend: 'yes' }),
        withStep({ zoomScale: 0 }),
        withStep({ zoomScale: 'fill' }),
        withStep({ numberRoom: -1 }),
        withStep({ numberRoom: '5' }),
        withStep({ numberRoom: Number.POSITIVE_INFINITY }),
      ]) {
        const read = readDiagram({
          ...written,
          pageArrangements: { 'step-2': damage, 'step-3': good },
        })!;
        expect(read.readOnly, JSON.stringify(damage)).toBe(false);
        expect(Object.keys(read.document.pageArrangements ?? {}), JSON.stringify(damage)).toEqual([
          'step-3',
        ]);
        expect(read.document.newer, JSON.stringify(damage)).toBeUndefined();
      }
      // A bend said false is none.
      expect(
        readDiagram({ ...written, pageArrangements: { 'step-2': withStep({ bend: false }) } })!
          .document.pageArrangements!['step-2']!.steps['step-2']
      ).toEqual(ARRANGED.steps['step-2']);
      for (const none of [[], 'packed', 3]) {
        const read = readDiagram({ ...written, pageArrangements: none })!;
        expect(read.document.pageArrangements).toBeUndefined();
        expect(read.document.newer).toBeUndefined();
      }
    });

    it('keeps the packer an arrangement records as it came, none where none is said, and lets an unreadable one go alone', () => {
      // Unsaid, as on every arrangement saved before packers were recorded: none read, none written.
      const plain = throughJson(writeDiagram(arranged()));
      expect('packer' in plain.pageArrangements['step-2']).toBe(false);
      expect('packer' in readDiagram(plain)!.document.pageArrangements!['step-2']!).toBe(false);
      // Said, any packer — an older build's, this one's or a later one's — is kept, written after the signature, and
      // holds the page alike.
      for (const packer of ['pack-3', 'pack-4', 'pack-99']) {
        const stamped = throughJson(
          writeDiagram(withPageArrangements(sampleDiagram(), { 'step-2': { ...ARRANGED, packer } }))
        );
        expect(Object.keys(stamped.pageArrangements['step-2'])).toEqual([
          'signature',
          'packer',
          'k',
          'steps',
        ]);
        const read = readDiagram(stamped)!;
        expect(read.document.pageArrangements!['step-2']).toEqual({ ...ARRANGED, packer });
        expect(read.document.newer).toBeUndefined();
        expect(throughJson(writeDiagram(read.document))).toEqual(stamped);
      }
      // Not a string: it says only what packed the page, so it alone goes, and the page is held as before.
      for (const packer of [3, null, { version: 4 }]) {
        const read = readDiagram({
          ...plain,
          pageArrangements: { 'step-2': { ...plain.pageArrangements['step-2'], packer } },
        })!;
        expect(read.document.pageArrangements!['step-2'], JSON.stringify(packer)).toEqual(ARRANGED);
        expect(read.document.newer).toBeUndefined();
      }
    });

    it('carries one with a field or a value it has no name for as a newer build’s, until the page is re-packed here', () => {
      const written = throughJson(writeDiagram(arranged()));
      const good = written.pageArrangements['step-2'];
      const step = good.steps['step-2'];
      const withStep = (patch: Record<string, unknown>) => ({
        ...good,
        steps: { ...good.steps, 'step-2': { ...step, ...patch } },
      });
      for (const newer of [
        { ...good, rows: 3 },
        withStep({ tilt: 2 }),
        withStep({ scale: { pxPerUnit: 3 } }),
        withStep({ band: 7 }),
        // Whatever else it holds: only that newer build knows what it means.
        { ...withStep({ tilt: 2 }), k: 'wide' },
      ]) {
        const read = readDiagram({
          ...written,
          pageArrangements: { 'step-2': newer, 'step-3': good },
        })!;
        expect(read.readOnly, JSON.stringify(newer)).toBe(false);
        expect(Object.keys(read.document.pageArrangements ?? {})).toEqual(['step-3']);
        expect(read.document.newer).toEqual({ pageArrangements: { 'step-2': newer } });
        expect(throughJson(writeDiagram(read.document)).pageArrangements).toEqual({
          'step-2': newer,
          'step-3': good,
        });
        // One this build packs beside it is held here; the file keeps the newer one in its place.
        const adopted = withPageArrangements(read.document, {
          ...read.document.pageArrangements,
          'step-2': ARRANGED,
        });
        expect(throughJson(writeDiagram(adopted)).pageArrangements['step-2']).toEqual(newer);
        // Re-packed here, it is let go of.
        const repacked = withoutPageArrangements(adopted, ['step-2']);
        expect(repacked.newer).toBeUndefined();
        expect(throughJson(writeDiagram(repacked)).pageArrangements).toEqual({ 'step-3': good });
      }
      // A newer build’s arrangements are written back on a grid too: carried as they came.
      const read = readDiagram({
        ...written,
        pageArrangements: { 'step-2': withStep({ tilt: 2 }) },
      })!;
      expect(
        throughJson(writeDiagram(setPageSetup(read.document, { layout: 'grid' }))).pageArrangements
      ).toEqual({ 'step-2': withStep({ tilt: 2 }) });
    });
  });

  it('reads a legacy flow page setup as its build drew it, and saves it with every setting said', () => {
    // As the build before wrote a flow page: every field it knew, none of the choices made.
    for (const [columns, rows] of [
      [3, 3],
      [4, 2],
      [5, 6],
    ]) {
      const saved = {
        formatVersion: 1,
        id: 'diagram-flow',
        title: 'Crane',
        hanStyle: 'sc',
        style: { preset: 'diagram' },
        page: {
          size: 'a4',
          orientation: 'portrait',
          marginMm: 12,
          layout: 'flow',
          columns,
          rows,
          showPath: true,
          showTitle: true,
          pageNumbers: { enabled: true, first: 1 },
        },
        steps: [],
        assets: {},
      };
      const read = readDiagram(saved)!;
      expect(read.readOnly).toBe(false);
      expect(read.document.page.stepsPerPage).toBe(columns * rows);
      // What it said, as it said it, and every setting it did not say at the value it was drawn with, in one order.
      expect(JSON.stringify(writeDiagram(read.document).page, null, 2)).toBe(
        JSON.stringify(
          {
            size: 'a4',
            // A4's sides, which an A4 draws nothing with: a file says every setting.
            customSize: { widthMm: 210, heightMm: 297 },
            orientation: 'portrait',
            marginMm: 12,
            layout: 'flow',
            columns,
            rows,
            stepsPerPage: columns! * rows!,
            showPath: true,
            pathWidthMm: 20,
            pathColor: '#ecece8',
            firstPageSide: 'left',
            showTitle: true,
            pageNumbers: { enabled: true, first: 1 },
            flowBands: 'auto',
            flowPreferBands: 0.5,
            flowBendSteps: true,
            flowNesting: 0.8,
            flowSteadiness: 0.85,
            // Numbers at their boxes' corners: every page's before they went by the drawing.
            stepNumbers: 'box',
            // Each standing apart: every page's before one could go before its caption or be hidden.
            stepNumberDisplay: 'apart',
            // No title block: a first page drawn before there was one.
            titleBlock: { enabled: false, heightShare: 0.27 },
          },
          null,
          2
        )
      );
      // Written so, it reads back the same.
      expect(readDiagram(throughJson(writeDiagram(read.document)))!.document).toEqual(
        read.document
      );
    }
  });

  it('keeps a diagram saved in the grid a grid, now that a new one starts in the flow', () => {
    // As a build before the flow was the default wrote it: every page field, the layout said.
    const saved = {
      formatVersion: 1,
      id: 'diagram-old',
      title: 'Crane',
      hanStyle: 'sc',
      style: { preset: 'diagram' },
      page: {
        size: 'a4',
        orientation: 'portrait',
        marginMm: 12,
        layout: 'grid',
        columns: 3,
        rows: 3,
        showPath: true,
        scale: 'fit',
        showTitle: true,
        pageNumbers: { enabled: true, first: 1 },
      },
      steps: [],
      assets: {},
    };
    const read = readDiagram(saved)!;
    expect(read.readOnly).toBe(false);
    expect(read.document.page.layout).toBe('grid');
    expect(throughJson(writeDiagram(read.document)).page.layout).toBe('grid');
    // A layout not said — a hand-edited or damaged page — reads as the grid too, never as the new default.
    const { layout: _layout, ...unsaid } = saved.page;
    expect(readDiagram({ ...saved, page: unsaid })!.document.page.layout).toBe('grid');
    expect(
      readDiagram({ ...saved, page: { ...saved.page, layout: 7 } })!.document.page.layout
    ).toBe('grid');
    expect(readDiagram({ ...saved, page: undefined })!.document.page.layout).toBe('grid');
    // A new diagram is a flow, and says so: it opens as one again.
    const fresh = createDiagram({ newId: sequentialIds() });
    expect(fresh.page.layout).toBe('flow');
    const written = throughJson(writeDiagram(fresh));
    expect(written.page.layout).toBe('flow');
    expect(readDiagram(written)!.document.page.layout).toBe('flow');
  });

  it('opens a diagram saved with One scale as any other, and writes no scale', () => {
    const saved = throughJson(writeDiagram(sampleDiagram()));
    expect('scale' in saved.page).toBe(false);
    for (const scale of ['paper', 'fit', 'another', 7]) {
      const read = readDiagram({ ...saved, page: { ...saved.page, scale } })!;
      expect(read.readOnly, String(scale)).toBe(false);
      expect(read.document.page).toEqual(readDiagram(saved)!.document.page);
      expect('scale' in throughJson(writeDiagram(read.document)).page).toBe(false);
    }
  });

  it('round-trips a resolved paper style', () => {
    const diagram = { ...sampleDiagram(), style: { style: DEFAULT_PAPER_STYLE } };
    expect(readDiagram(throughJson(writeDiagram(diagram)))!.document.style).toEqual({
      style: DEFAULT_PAPER_STYLE,
    });
  });

  it('reads nothing that is not a diagram', () => {
    expect(readDiagram(null)).toBeNull();
    expect(readDiagram([])).toBeNull();
    expect(readDiagram('diagram')).toBeNull();
  });

  it('drops malformed steps and keeps the rest', () => {
    const written = throughJson(writeDiagram(sampleDiagram()));
    written.steps.splice(1, 0, 'not a step', { text: 'no id' }, { ...written.steps[0] });
    const read = readDiagram(written)!;
    // The id-less step and the string are malformed; the repeated id is a copy.
    expect(stepsIn(read.document).map((step) => step.text)).toEqual([
      'Fold the corner up.',
      '将底角向上折至顶角。',
    ]);
  });

  it('falls back field by field for damaged top-level fields', () => {
    const read = readDiagram(
      { id: 7, title: 9, hanStyle: 4, style: { preset: 5 }, page: 'big', steps: 'many' },
      { newId: sequentialIds() }
    )!;
    // Wrong types are damage, not a newer build's news: still editable.
    expect(read.readOnly).toBe(false);
    expect(read.document).toMatchObject({
      id: 'diagram-1',
      title: '',
      hanStyle: 'sc',
      style: { preset: 'diagram' },
      steps: [],
    });
  });

  it('removes characters XML cannot hold from stored text', () => {
    const written = throughJson(writeDiagram(sampleDiagram()));
    written.title = 'Crane\u0001';
    written.steps[0].text = 'Fold\u000C up';
    const read = readDiagram(written)!;
    expect(read.document.title).toBe('Crane');
    expect(stepsIn(read.document)[0].text).toBe('Fold up');
  });
});

describe('a newer build’s work', () => {
  it('carries a step whose source it cannot read, locked and verbatim', () => {
    const written = throughJson(writeDiagram(sampleDiagram()));
    const newer = {
      ...written.steps[0],
      source: { kind: 'hologram', depth: 3 },
      picture: { kind: 'hologram-scene', data: 'abc' },
      futureField: [1, 2],
    };
    written.steps[0] = newer;
    const read = readDiagram(written)!;
    expect(stepsIn(read.document)[0].unknown).toEqual(newer);
    // Written back exactly as read.
    expect(stepsIn(throughJson(writeDiagram(read.document)))[0]).toEqual(newer);
  });

  it.each([
    [
      'a step field',
      (step: Record<string, unknown>) => ({
        ...step,
        hologram: { from: 'annotation-1', depth: 3 },
      }),
    ],
    [
      'a field of its scene picture',
      (step: Record<string, unknown>) => ({
        ...step,
        picture: { ...(step.picture as object), depthMap: '{}' },
      }),
    ],
    [
      'a step field no build has written yet',
      (step: Record<string, unknown>) => ({ ...step, layers: [1, 2] }),
    ],
    [
      'an import status word',
      (step: Record<string, unknown>) => ({ ...step, importStatus: 'queued' }),
    ],
    [
      'a Defox view past the snapshot this build keeps',
      (step: Record<string, unknown>) => ({
        ...step,
        source: {
          ...(step.source as object),
          render: { mode: 'defox', snapshot: JSON.stringify({ pad: 'x'.repeat(2 * 1024 * 1024) }) },
        },
      }),
    ],
  ])(
    'carries a step with %s it has no name for, locked, and writes it back byte for byte',
    (_label, patch) => {
      const written = throughJson(writeDiagram(linkedDiagram()));
      const newer = patch(written.steps[0]);
      written.steps[0] = newer;
      const read = readDiagram(written)!;
      expect(read.readOnly).toBe(false);
      expect(stepsIn(read.document)[0].unknown).toEqual(newer);
      // The other steps read as ever.
      expect(
        stepsIn(read.document)
          .slice(1)
          .every((step) => step.unknown === undefined)
      ).toBe(true);
      expect(JSON.stringify(writeDiagram(read.document))).toBe(JSON.stringify(written));
    }
  );

  // Decision 2 of the launch review: drawn rather than blank, and still locked.
  it('shows a newer build’s step as far as it reads it — its link, picture and marks — never its placement', () => {
    const written = throughJson(writeDiagram(linkedDiagram()));
    written.steps[1].place = { frame: [3.5, -2] };
    written.steps[1].annotations = [
      { id: 'ann-1', kind: 'valley-arrow', from: [0, 0], to: [0.5, 0.5] },
    ];
    const ours = stepsIn(readDiagram(written)!.document)[1];
    const newer = { ...written.steps[1], layers: [1, 2] };
    written.steps[1] = newer;
    const read = readDiagram(written)!;
    const step = stepsIn(read.document)[1];
    expect(step.unknown).toEqual(newer);
    expect(step.source).toEqual(ours.source);
    expect(step.picture).toEqual(ours.picture);
    expect(step.annotations).toEqual(ours.annotations);
    expect(step.place).toBeUndefined();
    // Written back as it came, whatever was read of it.
    expect(throughJson(writeDiagram(read.document))).toEqual(written);
  });

  it('shows nothing of a newer build’s step whose frame, marks or picture it cannot read', () => {
    const cases: [string, (step: Record<string, unknown>) => Record<string, unknown>][] = [
      ['a frame', (step) => ({ ...step, zoom: { from: 'ann-1', shape: 'hexagon' } })],
      [
        'more marks than a step holds',
        (step) => ({
          ...step,
          annotations: Array.from({ length: 501 }, (_, i) => ({ id: `a${i}` })),
        }),
      ],
      [
        'a picture',
        (step) => ({ ...step, picture: { ...(step.picture as object), kind: 'hologram' } }),
      ],
    ];
    for (const [label, patch] of cases) {
      const written = throughJson(writeDiagram(linkedDiagram()));
      written.steps[1] = patch(written.steps[1]);
      const step = stepsIn(readDiagram(written)!.document)[1];
      expect(step.unknown, label).toEqual(written.steps[1]);
      expect(step.picture, label).toBeNull();
    }
  });

  // Bug 2: a folded picture's link keeps the lines its sheet draws beside the
  // lines it folds. A link saved before it did reads without them, and is
  // compared as it was saved (`drawnLinesMatch`).
  it('reads a folded link’s drawn lines and writes them back, nothing locked; a link saved before them reads without', () => {
    const written = throughJson(writeDiagram(linkedDiagram()));
    const flat = written.steps.find((step: WrittenSource) => step.id === 'step-flat');
    const keys = Object.keys(flat.source);
    flat.source = Object.fromEntries(
      keys.flatMap((key) =>
        key === 'fingerprint'
          ? [
              [key, flat.source[key]],
              ['drawnFingerprint', 'rc1:drawn'],
            ]
          : [[key, flat.source[key]]]
      )
    );
    const read = readDiagram(written)!;
    const step = stepsIn(read.document).find((entry) => entry.id === 'step-flat')!;
    expect(step.unknown).toBeUndefined();
    expect(step.source).toMatchObject({ kind: 'cp', drawnFingerprint: 'rc1:drawn' });
    expect(JSON.stringify(throughJson(writeDiagram(read.document)))).toBe(JSON.stringify(written));
    const before = stepsIn(readDiagram(throughJson(writeDiagram(linkedDiagram())))!.document);
    expect(
      before.every((entry) => entry.source?.kind !== 'cp' || !('drawnFingerprint' in entry.source))
    ).toBe(true);
  });

  it('drops a drawn-lines fingerprint that is not one alone: the link is compared by its folds', () => {
    for (const damaged of [7, '', null, { digest: 'x' }]) {
      const written = throughJson(writeDiagram(linkedDiagram()));
      const flat = written.steps.find((step: WrittenSource) => step.id === 'step-flat');
      flat.source.drawnFingerprint = damaged;
      const step = stepsIn(readDiagram(written)!.document).find(
        (entry) => entry.id === 'step-flat'
      )!;
      expect(step.unknown, String(damaged)).toBeUndefined();
      expect(step.source, String(damaged)).not.toHaveProperty('drawnFingerprint');
      expect(step.source, String(damaged)).toMatchObject({ kind: 'cp', fingerprint: 'fp-1' });
    }
  });

  it('reads every step a build writes with nothing locked, and writes it back byte for byte', () => {
    for (const document of [
      sampleDiagram(),
      linkedDiagram(),
      uploadDiagram().document,
      sentDiagram(),
    ]) {
      const written = throughJson(writeDiagram(document));
      const read = readDiagram(written)!;
      expect(stepsIn(read.document).every((step) => step.unknown === undefined)).toBe(true);
      expect(JSON.stringify(throughJson(writeDiagram(read.document)))).toBe(
        JSON.stringify(written)
      );
    }
  });

  it('carries annotations and assets it cannot read, verbatim', () => {
    const written = throughJson(writeDiagram(sampleDiagram()));
    const annotation = { id: 'ann-1', kind: 'spiral-arrow', from: [0, 0], to: [1, 1] };
    const asset = { id: 'asset-1', kind: 'video', bytes: 3 };
    written.steps[1].annotations = [annotation, { kind: 'no id' }];
    written.assets = { 'asset-1': asset, broken: 'not an asset' };
    const read = readDiagram(written)!;
    expect(stepsIn(read.document)[1].unknown).toBeUndefined();
    expect(stepsIn(read.document)[1].annotations).toEqual([{ id: 'ann-1', unknown: annotation }]);
    const again = throughJson(writeDiagram(read.document));
    expect(stepsIn(again)[1].annotations).toEqual([annotation]);
    expect(again.assets).toEqual({ 'asset-1': asset });
  });

  // Decisions 1 and 2 together: an asset or a thumbnail that only a newer
  // build's writing names is that build's too, wherever the name is.
  const NAMES_BOTH = { assetId: 'asset-cover', thumbnail: 'thumb-cover' };
  it.each([
    ['field of the diagram', (written: WrittenSource) => (written.cover = NAMES_BOTH)],
    [
      'page field',
      (written: WrittenSource) => (written.page = { ...written.page, background: NAMES_BOTH }),
    ],
    [
      'style',
      (written: WrittenSource) => (written.style = { preset: 'future', paper: NAMES_BOTH }),
    ],
    [
      'turn',
      (written: WrittenSource) =>
        written.steps.push({ id: 'turn-newer', kind: 'spin', cover: NAMES_BOTH }),
    ],
    [
      'annotation',
      (written: WrittenSource) =>
        (written.steps[0].annotations = [{ id: 'ann-newer', kind: 'sticker', ...NAMES_BOTH }]),
    ],
    [
      'asset',
      (written: WrittenSource) =>
        (written.assets['asset-video'] = { id: 'asset-video', kind: 'video', poster: NAMES_BOTH }),
    ],
    [
      'title block part',
      (written: WrittenSource) =>
        (written.titleBlockContent = { model: { kind: 'own', ...NAMES_BOTH } }),
    ],
  ])('keeps the asset and the thumbnail only a newer build’s %s names', (_label, patch) => {
    const written = throughJson(writeDiagram(linkedDiagram()));
    written.assets = { ...written.assets, 'asset-cover': rasterAsset('asset-cover', 64, 48) };
    written.thumbnails['thumb-cover'] = JSON.stringify({ viewBox: '0 0 100 100', strokes: [] });
    patch(written);
    const read = readDiagram(written)!;
    expect(throughJson(writeDiagram(read.document))).toEqual(written);
    // And through an edit elsewhere, which the store prunes as it lands.
    const again = throughJson(
      writeDiagram(setStepText(read.document, read.document.steps[0]!.id, 'Fold in half.'))
    );
    expect(again.assets['asset-cover']).toEqual(written.assets['asset-cover']);
    expect(again.thumbnails['thumb-cover']).toBe(written.thumbnails['thumb-cover']);
  });

  // Decision 2 of the launch review: what a newer build wrote at the
  // document's level falls back alone, and the diagram stays editable.
  it.each([
    ['a document key it does not know', { fonts: { han: 'sc' } }, {}],
    ['a Han style it does not know', { hanStyle: 'vi' }, { hanStyle: 'sc' }],
    [
      'a preset it does not know',
      { style: { preset: 'future' } },
      { style: { preset: 'diagram' } },
    ],
    [
      'a style field it does not know',
      { style: { preset: 'diagram', ink: 'riso' } },
      { style: { preset: 'diagram' } },
    ],
    [
      'a paper style it does not read whole',
      { style: { style: { ...DEFAULT_PAPER_STYLE, grain: 'washi' } } },
      { style: { style: DEFAULT_PAPER_STYLE } },
    ],
    ['a page size it does not know', { page: { size: 'a3' } }, { page: { size: 'a4' } }],
    ['a page key it does not know', { page: { bleedMm: 3 } }, {}],
    ['a margin past what it reads', { page: { marginMm: 45 } }, { page: { marginMm: 30 } }],
    ['more columns than it lays out', { page: { columns: 30 } }, { page: { columns: 23 } }],
    ['more rows than it lays out', { page: { rows: 21 } }, { page: { rows: 20 } }],
    [
      'page numbers with a field it does not know',
      { page: { pageNumbers: { enabled: true, first: 3, at: 'top' } } },
      {},
    ],
    [
      'a first page number past what it reads',
      { page: { pageNumbers: { enabled: true, first: 20_000 } } },
      {},
    ],
    [
      'a title block taller than it lays out',
      { page: { titleBlock: { enabled: true, heightShare: 0.6 } } },
      { page: { titleBlock: { enabled: true, heightShare: 0.5 } } },
    ],
    [
      'a title block with a field it does not know',
      { page: { titleBlock: { enabled: true, heightShare: 0.27, align: 'center' } } },
      { page: { titleBlock: { enabled: true, heightShare: 0.27 } } },
    ],
    [
      'a title block part of a kind it does not know',
      { titleBlockContent: { model: { kind: 'own' } } },
      {},
    ],
  ])(
    'falls back alone, stays editable and writes back as it came, a diagram with %s',
    (_label, patch, shown) => {
      const base = throughJson(writeDiagram(sampleDiagram()));
      const written = { ...base, ...patch };
      if ('page' in patch) written.page = { ...base.page, ...patch.page };
      const read = readDiagram(written)!;
      expect(read.readOnly).toBe(false);
      expect(read.document.newer).toBeDefined();
      expect(read.document).toMatchObject(shown);
      // Steps read as ever.
      expect(stepsIn(read.document)).toHaveLength(2);
      expect(throughJson(writeDiagram(read.document))).toEqual(written);
      // And an edit elsewhere keeps it.
      const edited = setStepText(read.document, stepsIn(read.document)[0].id, 'Fold in half.');
      const again = throughJson(writeDiagram(edited));
      expect({ ...again, steps: written.steps }).toEqual(written);
    }
  );

  it('lets go of a newer value when the field is set here, and keeps the rest', () => {
    const base = throughJson(writeDiagram(sampleDiagram()));
    const written = {
      ...base,
      hanStyle: 'vi',
      style: { preset: 'future' },
      page: { ...base.page, size: 'a3', bleedMm: 3 },
    };
    const read = readDiagram(written)!.document;
    // Set to the value shown in its place: still a choice made here.
    const sized = setPageSetup(read, { size: 'a4' });
    expect(throughJson(writeDiagram(sized)).page).toMatchObject({ size: 'a4', bleedMm: 3 });
    const styled = setDiagramStyle(sized, { preset: 'diagram' });
    expect(throughJson(writeDiagram(styled)).style).toEqual(DEFAULT_DIAGRAM_STYLE);
    const han = setHanStyle(styled, 'sc');
    expect(throughJson(writeDiagram(han)).hanStyle).toBe('sc');
    expect(han.newer).toEqual({ page: { bleedMm: 3 } });
    expect(setPageSetup(han, { bleedMm: 1 } as never).newer).toBeUndefined();
  });

  it('reads a diagram this build wrote with nothing newer', () => {
    for (const document of [
      sampleDiagram(),
      setDiagramStyle(sampleDiagram(), { style: DEFAULT_PAPER_STYLE }),
    ]) {
      expect(readDiagram(throughJson(writeDiagram(document)))!.document.newer).toBeUndefined();
    }
  });

  it('gives a duplicated step’s carried annotations ids of their own in the file', () => {
    const written = throughJson(writeDiagram(sampleDiagram()));
    written.steps[0].annotations = [{ id: 'ann-1', kind: 'spiral-arrow' }];
    const read = readDiagram(written)!;
    const copied = duplicateStep(read.document, stepsIn(read.document)[0].id, sequentialIds())!;
    const ids = stepsIn(throughJson(writeDiagram(copied.document))).map(
      (step: { annotations: { id: string }[] }) =>
        step.annotations.map((annotation) => annotation.id)
    );
    expect(ids[0]).toEqual(['ann-1']);
    // The copy's own id, in memory and in the file alike.
    expect(ids[1]).toEqual([stepsIn(copied.document)[1].annotations[0].id]);
    expect(ids[1]).not.toEqual(['ann-1']);
  });

  it('opens a newer format read-only and writes it back unchanged', () => {
    const written = {
      ...throughJson(writeDiagram(sampleDiagram())),
      formatVersion: 2,
      layers: [1],
    };
    const read = readDiagram(written)!;
    expect(read.readOnly).toBe(true);
    expect(read.document.steps).toHaveLength(2);
    expect(writeDiagram(read.document, read.raw)).toBe(written);
  });
});

/** A PNG's signature and IHDR: all the header check reads. */
function pngDataUrl(width: number, height: number): string {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, height);
  bytes.set([8, 6, 0, 0, 0], 24);
  return `data:image/png;base64,${btoa(String.fromCharCode(...bytes))}`;
}

function rasterAsset(id: string, width: number, height: number): KnownDiagramAsset {
  const src = pngDataUrl(width, height);
  return { id, kind: 'raster', src, widthPx: width, heightPx: height, bytes: src.length };
}

/** An SVG as an upload stores it: sanitized at import, with the asset's id as its prefix. */
function svgAsset(id: string, markup: string): KnownDiagramAsset {
  const result = sanitizeSvg(markup, { idPrefix: id, mode: 'import' });
  if (!result.ok) throw new Error(result.error);
  return {
    id,
    kind: 'svg',
    svg: result.svg,
    widthPx: result.widthPx,
    heightPx: result.heightPx,
    bytes: result.svg.length,
  };
}

const ARROW = `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30" viewBox="0 0 40 30">
  <defs><linearGradient id="g"><stop offset="0" stop-color="#f00"/></linearGradient></defs>
  <path d="M0 0 L40 30" stroke="url(#g)"/>
</svg>`;

function uploadDiagram() {
  const ids = sequentialIds();
  const diagram = createDiagram({ title: 'Crane', newId: ids });
  const { document, stepIds } = insertPictureSteps(
    diagram,
    [svgAsset('asset-a', ARROW), rasterAsset('asset-b', 64, 48)],
    0,
    ids
  );
  return { document: setText(document, stepIds[0], 'Valley fold.'), stepIds };
}

describe('annotations in the file', () => {
  const every = [
    { id: 'a-1', kind: 'valley-arrow', from: [0.1, 0.2], to: [0.5, 0.2], bend: 0.134 },
    { id: 'a-2', kind: 'mountain-arrow', from: [0.1, 0.3], to: [0.5, 0.3], bend: -0.2 },
    { id: 'a-3', kind: 'fold-unfold-arrow', from: [0.1, 0.4], to: [0.5, 0.4], bend: 0.5 },
    { id: 'a-4', kind: 'push-arrow', from: [0.9, 0.9], to: [0.7, 0.7] },
    {
      id: 'a-4w',
      kind: 'white-arrow',
      from: [0.1, 0.6],
      to: [0.5, 0.7],
      path: [
        { at: [0.1, 0.6], out: [0.2, 0.4] },
        { at: [0.5, 0.7], in: [0.4, 0.5] },
      ],
      width: 'wide',
      tail: 'cleft',
    },
    { id: 'a-5', kind: 'turn-over', from: [0.5, 0.5], to: [0.5, 0.5], axis: 'horizontal' },
    {
      id: 'a-6',
      kind: 'rotate',
      from: [0.2, 0.8],
      to: [0.2, 0.8],
      rotate: { amount: 'eighth', direction: 'ccw' },
    },
    { id: 'a-7', kind: 'valley-line', from: [-0.2, 0.5], to: [1.2, 0.5] },
    { id: 'a-8', kind: 'mountain-line', from: [0, 0], to: [1, 1] },
    { id: 'a-9', kind: 'hidden-line', from: [0, 1], to: [1, 0] },
    { id: 'a-10', kind: 'label', from: [0.3, 0.3], to: [0.3, 0.3], text: 'A 谷折り' },
    { id: 'a-11', kind: 'circle', from: [0.25, 0.75], to: [0.25, 0.75] },
    {
      id: 'a-12',
      kind: 'callout',
      from: [0.4, 0.6],
      to: [1.3, -0.2],
      text: 'Repeat behind 裏も同様に',
    },
    // Every field equal divisions write (Revision 2).
    {
      id: 'a-13',
      kind: 'divisions',
      from: [0, 0],
      to: [1, 0],
      parts: 7,
      offset: 1.5,
      mirrored: true,
      ticks: 2,
      numbered: true,
    },
  ];

  function withAnnotations(annotations: unknown[]) {
    const written = throughJson(writeDiagram(sampleDiagram()));
    written.steps[0].annotations = annotations;
    return stepsIn(readDiagram(written)!.document)[0]!.annotations;
  }

  it('round-trips every kind it draws, field for field', () => {
    const read = withAnnotations(every);
    expect(read).toEqual(every);
    const document = { ...sampleDiagram() };
    document.steps = [{ ...stepsIn(document)[0]!, annotations: read }, stepsIn(document)[1]!];
    expect(stepsIn(throughJson(writeDiagram(document)))[0].annotations).toEqual(every);
  });

  it('carries what a newer build might write: a kind, a field, a value or a range it does not know', () => {
    const newer = [
      { id: 'n-1', kind: 'spiral-arrow', from: [0, 0], to: [1, 1] },
      { id: 'n-2', kind: 'valley-arrow', from: [0, 0], to: [1, 1], bend: 0.1, colour: 'red' },
      {
        id: 'n-3',
        kind: 'rotate',
        from: [0, 0],
        to: [0, 0],
        rotate: { amount: 'third', direction: 'cw' },
      },
      { id: 'n-4', kind: 'turn-over', from: [0, 0], to: [0, 0], axis: 'diagonal' },
      { id: 'n-5', kind: 'valley-arrow', from: [0, 0], to: [1, 1], bend: 0.9 },
      { id: 'n-6', kind: 'push-arrow', from: [0, 0], to: [9, 1] },
      { id: 'n-7', kind: 'label', from: [0, 0], to: [0, 0], text: 'x'.repeat(200) },
      // A circle with a letter, or out past reach: a later build's (decision 8 leaves the letter out).
      { id: 'n-8', kind: 'circle', from: [0.5, 0.5], to: [0.5, 0.5], text: 'A' },
      { id: 'n-9', kind: 'circle', from: [5, 0.5], to: [5, 0.5] },
      // A callout with a field it has no name for, words longer than a label's, or its box past reach.
      {
        id: 'n-10',
        kind: 'callout',
        from: [0.5, 0.5],
        to: [0.9, 0.1],
        text: 'Repeat behind',
        size: 2,
      },
      { id: 'n-11', kind: 'callout', from: [0.5, 0.5], to: [0.9, 0.1], text: 'x'.repeat(200) },
      { id: 'n-12', kind: 'callout', from: [0.5, 0.5], to: [9, 0.1], text: 'Repeat behind' },
    ];
    expect(withAnnotations(newer)).toEqual(
      newer.map((entry) => ({ id: entry.id, unknown: entry }))
    );
  });

  it('drops one that does not read, and a second with an id already read', () => {
    const read = withAnnotations([
      { id: 'd-1', kind: 'valley-line', from: [0, 0] },
      { id: 'd-2', kind: 'label', from: [0, 0], to: [0, 0], text: 7 },
      { id: 'd-3', kind: 'valley-arrow', from: [0, 0], to: [1, 1], bend: 0 },
      { id: 'd-4', kind: 7 },
      { id: 'd-5', kind: 'hidden-line', from: [0, 0], to: [1, Number.NaN] },
      { id: 'd-6', kind: 'hidden-line', from: [0, 0], to: [1, 1] },
      { id: 'd-6', kind: 'valley-line', from: [0, 0], to: [1, 1] },
      { id: 'd-7', kind: 'circle', to: [0.5, 0.5] },
      // A callout with no words, or words that are not text, or no box.
      { id: 'd-8', kind: 'callout', from: [0.5, 0.5], to: [0.9, 0.1] },
      { id: 'd-9', kind: 'callout', from: [0.5, 0.5], to: [0.9, 0.1], text: ['Repeat'] },
      { id: 'd-10', kind: 'callout', from: [0.5, 0.5], text: 'Repeat behind' },
    ]);
    expect(read).toEqual([{ id: 'd-6', kind: 'hidden-line', from: [0, 0], to: [1, 1] }]);
  });

  it('fills what a kind may leave out, puts a sign where it is, and cleans a label', () => {
    const read = withAnnotations([
      { id: 'f-1', kind: 'valley-arrow', from: [0, 0], to: [1, 0] },
      { id: 'f-2', kind: 'turn-over', from: [0.5, 0.5], to: [0.9, 0.9] },
      { id: 'f-3', kind: 'rotate', from: [0.5, 0.5], to: [0.5, 0.5] },
      { id: 'f-4', kind: 'label', from: [0.5, 0.5], to: [0.5, 0.5], text: 'A\u0000B' },
      { id: 'f-5', kind: 'circle', from: [0.4, 0.6], to: [0.9, 0.9] },
      { id: 'f-6', kind: 'callout', from: [0.4, 0.6], to: [0.9, 0.9], text: 'Repeat\u0000 behind' },
    ]);
    expect(read).toEqual([
      {
        id: 'f-1',
        kind: 'valley-arrow',
        from: [0, 0],
        to: [1, 0],
        bend: 1 - Math.cos(Math.PI / 6),
      },
      { id: 'f-2', kind: 'turn-over', from: [0.5, 0.5], to: [0.5, 0.5], axis: 'vertical' },
      {
        id: 'f-3',
        kind: 'rotate',
        from: [0.5, 0.5],
        to: [0.5, 0.5],
        rotate: { amount: 'quarter', direction: 'cw' },
      },
      { id: 'f-4', kind: 'label', from: [0.5, 0.5], to: [0.5, 0.5], text: 'AB' },
      { id: 'f-5', kind: 'circle', from: [0.4, 0.6], to: [0.4, 0.6] },
      // Its box where it was put, not at its point: it is no sign.
      { id: 'f-6', kind: 'callout', from: [0.4, 0.6], to: [0.9, 0.9], text: 'Repeat behind' },
    ]);
  });

  it('carries a step with more than a step holds, locked and whole, rather than cutting it short', () => {
    const many = Array.from({ length: 600 }, (_, index) => ({
      id: `m-${index}`,
      kind: 'valley-line',
      from: [0, 0],
      to: [1, 1],
    }));
    const written = throughJson(writeDiagram(sampleDiagram()));
    written.steps[0].annotations = many;
    const read = readDiagram(written)!.document;
    expect(stepsIn(read)[0]!.unknown).toBeDefined();
    expect(stepsIn(throughJson(writeDiagram(read)))[0].annotations).toHaveLength(600);
  });

  describe('a shaped arrow', () => {
    const path = [
      { at: [0.1, 0.5], out: [0.2, 0.3] },
      { at: [0.4, 0.5], in: [0.3, 0.6], out: [0.5, 0.4], type: 'corner' },
      { at: [0.7, 0.5], in: [0.6, 0.7] },
    ];
    const shaped = (more: Record<string, unknown> = {}, nodes: unknown = path) => ({
      id: 'p-1',
      kind: 'fold-unfold-arrow',
      from: [0.1, 0.5],
      to: [0.7, 0.5],
      path: nodes,
      ...more,
    });

    it('round-trips its path, node for node, and gets no bend', () => {
      const read = withAnnotations([shaped(), { ...shaped(), id: 'p-2', kind: 'valley-arrow' }]);
      expect(read).toEqual([shaped(), { ...shaped(), id: 'p-2', kind: 'valley-arrow' }]);
      expect(read[0]).not.toHaveProperty('bend');
      const document = { ...sampleDiagram() };
      document.steps = [{ ...stepsIn(document)[0]!, annotations: read }, stepsIn(document)[1]!];
      expect(stepsIn(throughJson(writeDiagram(document)))[0].annotations).toEqual([
        shaped(),
        { ...shaped(), id: 'p-2', kind: 'valley-arrow' },
      ]);
    });

    it('carries, verbatim, a path a newer build might write', () => {
      const [first, middle, last] = path;
      const newer = [
        shaped({ id: 'n-both', bend: 0.2 }),
        shaped({ id: 'n-field' }, [first, { ...middle, weight: 2 }, last]),
        shaped({ id: 'n-type' }, [first, { ...middle, type: 'symmetric' }, last]),
        shaped(
          { id: 'n-many', to: [0.1, 0.5] },
          Array.from({ length: 25 }, () => ({ at: [0.1, 0.5] }))
        ),
        shaped({ id: 'n-far' }, [first, { ...middle, at: [9, 0.5] }, last]),
        shaped({ id: 'n-handle' }, [first, { ...middle, out: [0.5, -4.5] }, last]),
        shaped({ id: 'n-tail-in' }, [{ ...first, in: [0, 0] }, middle, last]),
        shaped({ id: 'n-tip-out' }, [first, middle, { ...last, out: [1, 1] }]),
        // The kinds that stay straight have no path to read.
        shaped({ id: 'n-push', kind: 'push-arrow' }),
      ];
      expect(withAnnotations(newer)).toEqual(
        newer.map((entry) => ({ id: entry.id, unknown: entry }))
      );
    });

    it('drops a path that does not read', () => {
      const [first, middle, last] = path;
      const read = withAnnotations([
        shaped({ id: 'd-one' }, [first]),
        shaped({ id: 'd-list' }, { at: [0, 0] }),
        shaped({ id: 'd-node' }, [first, 'middle', last]),
        shaped({ id: 'd-at' }, [first, { ...middle, at: [0.4] }, last]),
        shaped({ id: 'd-handle' }, [first, { ...middle, in: 'left' }, last]),
        shaped({ id: 'd-type' }, [first, { ...middle, type: 7 }, last]),
        shaped({ id: 'd-ends', to: [0.6, 0.5] }),
        shaped({ id: 'kept' }),
      ]);
      expect(read.map((annotation) => annotation.id)).toEqual(['kept']);
    });

    it('round-trips a fold-and-unfold arrow’s return shaped by hand, from the tip', () => {
      const back = [
        { at: [0.7, 0.5], out: [0.6, 0.65] },
        { at: [0.15, 0.55], in: [0.3, 0.7], out: [0.1, 0.5] },
        { at: [0.12, 0.45], in: [0.1, 0.48] },
      ];
      const read = withAnnotations([shaped({ back })]);
      expect(read).toEqual([shaped({ back })]);
      const document = { ...sampleDiagram() };
      document.steps = [{ ...stepsIn(document)[0]!, annotations: read }, stepsIn(document)[1]!];
      expect(stepsIn(throughJson(writeDiagram(document)))[0].annotations).toEqual([
        shaped({ back }),
      ]);
    });

    it('drops a return that does not start at the tip, and carries one no build writes as a newer build’s', () => {
      const back = [{ at: [0.7, 0.5], out: [0.6, 0.65] }, { at: [0.15, 0.55] }];
      const read = withAnnotations([
        shaped({ id: 'd-start', back: [{ at: [0.6, 0.5] }, { at: [0.15, 0.55] }] }),
        shaped({ id: 'd-one', back: [{ at: [0.7, 0.5] }] }),
        shaped({ id: 'kept', back }),
      ]);
      expect(read.map((annotation) => annotation.id)).toEqual(['kept']);
      const newer = [
        // A return on an arrow that has none, or with no path to return along.
        shaped({ id: 'n-valley', kind: 'valley-arrow', back }),
        {
          id: 'n-arc',
          kind: 'fold-unfold-arrow',
          from: [0.1, 0.5],
          to: [0.7, 0.5],
          bend: 0.2,
          back,
        },
      ];
      expect(withAnnotations(newer)).toEqual(
        newer.map((entry) => ({ id: entry.id, unknown: entry }))
      );
    });

    it('is kept, verbatim and undrawn, by a build that reads no path: as any field it has no name for', () => {
      // What a build before shaped arrows does with one: its reader names no
      // `path`, so the arrow is a newer build's (`colour` here stands for it).
      const older = shaped({ colour: 'red' });
      expect(withAnnotations([older])).toEqual([{ id: 'p-1', unknown: older }]);
      const written = throughJson(writeDiagram(sampleDiagram()));
      written.steps[0].annotations = [older];
      const again = throughJson(writeDiagram(readDiagram(written)!.document));
      expect(again.steps[0].annotations).toEqual([older]);
    });
  });

  describe('a white arrow', () => {
    const white = (more: Record<string, unknown> = {}) => ({
      id: 'w-1',
      kind: 'white-arrow',
      from: [0.1, 0.5],
      to: [0.7, 0.5],
      path: [
        { at: [0.1, 0.5], out: [0.2, 0.3] },
        { at: [0.4, 0.5], in: [0.3, 0.6], out: [0.5, 0.4], type: 'corner' },
        { at: [0.7, 0.5], in: [0.6, 0.7] },
      ],
      width: 'narrow',
      tail: 'square',
      ...more,
    });

    it('round-trips its path and its look, and gets the template’s look where it says none', () => {
      expect(withAnnotations([white()])).toEqual([white()]);
      const { width: _width, tail: _tail, ...unsaid } = white();
      expect(withAnnotations([unsaid])).toEqual([white({ width: 'regular', tail: 'pointed' })]);
    });

    it('carries, verbatim, what a newer build might write: a width or tail it has no name for, a bend, a point past reach', () => {
      const newer = [
        white({ id: 'n-width', width: 'huge' }),
        white({ id: 'n-tail', tail: 'feathered' }),
        white({ id: 'n-bend', bend: 0.2 }),
        white({ id: 'n-colour', colour: 'red' }),
        white({ id: 'n-far', to: [9, 0.5], path: [{ at: [0.1, 0.5] }, { at: [9, 0.5] }] }),
        // News before damage: a newer tail on a path that does not read is still a newer build's.
        white({ id: 'n-first', tail: 'feathered', path: 'no path' }),
      ];
      expect(withAnnotations(newer)).toEqual(
        newer.map((entry) => ({ id: entry.id, unknown: entry }))
      );
    });

    it('drops one that does not read: no path, a path that does not, a look that is not a word, ends not the path’s', () => {
      const { path: _path, ...pathless } = white();
      const read = withAnnotations([
        { ...pathless, id: 'd-none' },
        white({ id: 'd-one', path: [{ at: [0.1, 0.5] }] }),
        white({ id: 'd-width', width: 2 }),
        white({ id: 'd-tail', tail: null }),
        white({ id: 'd-ends', to: [0.6, 0.5] }),
        white({ id: 'kept' }),
      ]);
      expect(read.map((annotation) => annotation.id)).toEqual(['kept']);
    });

    it('round-trips a solid one’s fill, and reads none as white, written as none (15d)', () => {
      const solid = white({ id: 's-1', fill: 'black' });
      expect(withAnnotations([solid, white()])).toEqual([solid, white()]);
      const document = { ...sampleDiagram() };
      document.steps = [
        { ...stepsIn(document)[0]!, annotations: withAnnotations([solid, white()]) },
        stepsIn(document)[1]!,
      ];
      expect(stepsIn(throughJson(writeDiagram(document)))[0].annotations).toEqual([solid, white()]);
    });

    it('carries a fill it has no name for as a newer build’s, and drops one that is not a word (15d)', () => {
      const newer = white({ id: 'n-fill', fill: 'grey' });
      expect(withAnnotations([newer])).toEqual([{ id: 'n-fill', unknown: newer }]);
      expect(withAnnotations([white({ id: 'd-fill', fill: true })])).toEqual([]);
      // A fill is a white arrow's alone: on a push it is a field this build has no name for.
      const push = {
        id: 'p-fill',
        kind: 'push-arrow',
        from: [0.1, 0.5],
        to: [0.7, 0.5],
        fill: 'black',
      };
      expect(withAnnotations([push])).toEqual([{ id: 'p-fill', unknown: push }]);
    });

    it('is kept, verbatim and undrawn, by a build before white arrows: as any kind it has no name for', () => {
      // Checked against a34d74086's own reader, which names no `white-arrow`:
      // it carries one as a newer build's and writes it back unchanged.
      // `spiral` stands for it here, as this build's reader knows the kind.
      const older = white({ kind: 'spiral' });
      expect(withAnnotations([older])).toEqual([{ id: 'w-1', unknown: older }]);
      const written = throughJson(writeDiagram(sampleDiagram()));
      written.steps[0].annotations = [older];
      const again = throughJson(writeDiagram(readDiagram(written)!.document));
      expect(again.steps[0].annotations).toEqual([older]);
    });
  });

  it('carries a rotation of a shape it does not know, even one it would call incomplete', () => {
    const newer = {
      id: 'n-8',
      kind: 'rotate',
      from: [0, 0],
      to: [0, 0],
      rotate: { turns: 0.3, direction: 'cw' },
    };
    expect(withAnnotations([newer])).toEqual([{ id: 'n-8', unknown: newer }]);
  });

  describe('a rotation of its own angle', () => {
    const rotate = (rotation: unknown, id = 'r-1') => ({
      id,
      kind: 'rotate',
      from: [0.2, 0.8],
      to: [0.2, 0.8],
      rotate: rotation,
    });
    /** An angle's mark as this build holds it: the shared turn type's `amount: 'degrees'` beside its degrees. */
    const held = (entry: ReturnType<typeof rotate>) => {
      const { degrees, direction } = entry.rotate as { degrees: number; direction: string };
      return { ...entry, rotate: { amount: 'degrees', degrees, direction } };
    };
    const writtenBack = (read: ReturnType<typeof withAnnotations>) => {
      const document = { ...sampleDiagram() };
      document.steps = [{ ...stepsIn(document)[0]!, annotations: read }, stepsIn(document)[1]!];
      return throughJson(writeDiagram(document)).steps[0].annotations;
    };

    it('round-trips an angle, to a tenth, written `{ degrees, direction }`', () => {
      const every = [
        rotate({ degrees: 135, direction: 'cw' }),
        rotate({ degrees: 22.5, direction: 'ccw' }, 'r-2'),
        rotate({ degrees: 359.9, direction: 'cw' }, 'r-3'),
      ];
      const read = withAnnotations(every);
      expect(read).toEqual(every.map(held));
      const written = writtenBack(read);
      expect(written).toEqual(every);
      expect(JSON.stringify(written[1].rotate)).toBe('{"degrees":22.5,"direction":"ccw"}');
    });

    it('keeps an angle as it came: past a half turn, a preset’s own, or a Fold rotation’s to a millionth', () => {
      const every = [
        rotate({ degrees: 270, direction: 'cw' }),
        rotate({ degrees: 90, direction: 'ccw' }, 'r-2'),
        rotate({ degrees: 33.333333, direction: 'cw' }, 'r-3'),
      ];
      const read = withAnnotations(every);
      expect(read).toEqual(every.map(held));
      expect(writtenBack(read)).toEqual(every);
    });

    it('reads one as the Fold launch build wrote it, `amount: degrees` beside it, and writes it as every angle is', () => {
      const launch = rotate({ amount: 'degrees', degrees: 30, direction: 'ccw' });
      const read = withAnnotations([launch]);
      expect(read).toEqual([launch]);
      expect(writtenBack(read)).toEqual([rotate({ degrees: 30, direction: 'ccw' })]);
    });

    it('writes a preset as every build before angles wrote one, even after it was an angle', () => {
      const preset = { amount: 'eighth', direction: 'ccw' };
      const document = { ...sampleDiagram() };
      const withRotation = (rotation: DiagramRotation) => {
        const step = {
          ...stepsIn(document)[0]!,
          annotations: [rotate(rotation) as KnownDiagramAnnotation],
        };
        return writeDiagram({ ...document, steps: [step, stepsIn(document)[1]!] });
      };
      const asWritten = JSON.stringify(withRotation(preset as DiagramRotation));
      expect(asWritten).toContain('"rotate":{"amount":"eighth","direction":"ccw"}');
      // Made an angle and given its preset back, it is written as if it had never been one.
      const back = withTurnPreset(
        withRotationDegrees({ amount: 'eighth', direction: 'ccw' }, 135),
        'eighth'
      );
      expect(JSON.stringify(withRotation(back))).toBe(asWritten);
    });

    it('drops one that says both a preset and an angle, or an angle that is no number above none', () => {
      const read = withAnnotations([
        rotate({ amount: 'quarter', degrees: 90, direction: 'cw' }, 'd-1'),
        rotate({ amount: 'quarter', degrees: 30, direction: 'cw' }, 'd-8'),
        rotate({ amount: 'degrees', degrees: 0, direction: 'cw' }, 'd-9'),
        rotate({ degrees: 0, direction: 'cw' }, 'd-2'),
        rotate({ degrees: -45, direction: 'cw' }, 'd-3'),
        rotate({ degrees: '135', direction: 'cw' }, 'd-4'),
        rotate({ degrees: Number.POSITIVE_INFINITY, direction: 'cw' }, 'd-5'),
        rotate({ degrees: Number.NaN, direction: 'cw' }, 'd-6'),
        rotate({ degrees: 135 }, 'd-7'),
        rotate({ amount: 'quarter', direction: 'cw' }, 'kept'),
      ]);
      expect(read.map((annotation) => annotation.id)).toEqual(['kept']);
    });

    it('carries, locked, an angle of a whole turn or more, or finer than a millionth: a later build may allow it', () => {
      const newer = [
        rotate({ degrees: 360, direction: 'cw' }, 'n-1'),
        rotate({ degrees: 720, direction: 'ccw' }, 'n-2'),
        rotate({ degrees: 22.0000005, direction: 'cw' }, 'n-3'),
        rotate({ degrees: 45, direction: 'spin' }, 'n-4'),
        // Fold's spelling with no angle beside it names no preset this build knows.
        rotate({ amount: 'degrees', direction: 'cw' }, 'n-5'),
      ];
      expect(withAnnotations(newer)).toEqual(
        newer.map((entry) => ({ id: entry.id, unknown: entry }))
      );
    });

    it('is carried, verbatim and locked, by a build before angles: `degrees` is a key it has no name for', () => {
      // v0.6.2's `readRotation` (diagramFile.ts at bae1821a8), its first
      // rule word for word: a key other than `amount` and `direction` is a
      // newer build's, before a missing `amount` is damage — so it carries
      // the mark whole (`readAnnotations` keeps `{ id, unknown: entry }`)
      // and writes it back as it came, rather than dropping it.
      const v062CallsNewer = (rotation: Record<string, unknown>) =>
        Object.keys(rotation).some((key) => key !== 'amount' && key !== 'direction');
      const angle = rotate({ degrees: 135, direction: 'cw' });
      const document = { ...sampleDiagram() };
      document.steps = [
        { ...stepsIn(document)[0]!, annotations: withAnnotations([angle]) },
        stepsIn(document)[1]!,
      ];
      const written = throughJson(writeDiagram(document)).steps[0].annotations[0];
      expect(written.rotate).toEqual({ degrees: 135, direction: 'cw' });
      expect(v062CallsNewer(written.rotate)).toBe(true);
      expect(v062CallsNewer({ amount: 'quarter', direction: 'cw' })).toBe(false);
      // That carry is this reader's too, unchanged: `turns` stands for a key it has no name for.
      const later = rotate({ turns: 0.375, direction: 'cw' });
      const carried = withAnnotations([later]);
      expect(carried).toEqual([{ id: 'r-1', unknown: later }]);
      document.steps = [{ ...stepsIn(document)[0]!, annotations: carried }, stepsIn(document)[1]!];
      expect(stepsIn(throughJson(writeDiagram(document)))[0].annotations).toEqual([later]);
    });
  });

  describe('a solid line (17a)', () => {
    const solid = (more: Record<string, unknown> = {}) => ({
      id: 's-1',
      kind: 'solid-line',
      from: [0.1, 0.5],
      to: [0.7, 0.5],
      ...more,
    });

    it('round-trips its colour and its ends behind a flap, and one with no colour, written with none', () => {
      const every = [
        solid({ color: '#c91d87' }),
        solid({ id: 's-2', color: '#1971C2', behind: { from: 1, to: 2 } }),
        solid({ id: 's-3' }),
      ];
      expect(withAnnotations(every)).toEqual(every);
      const document = { ...sampleDiagram() };
      document.steps = [
        { ...stepsIn(document)[0]!, annotations: withAnnotations(every) },
        stepsIn(document)[1]!,
      ];
      expect(stepsIn(throughJson(writeDiagram(document)))[0].annotations).toEqual(every);
    });

    it('carries a colour it cannot draw as a newer build’s, and drops one that is not a word', () => {
      for (const color of ['magenta', 'theme:accent', '#c91d87ff', 'rgb(1, 2, 3)']) {
        const newer = solid({ id: `n-${color}`, color });
        expect(withAnnotations([newer]), color).toEqual([{ id: newer.id, unknown: newer }]);
      }
      expect(
        withAnnotations([solid({ id: 'd-number', color: 7 }), solid({ id: 'd-null', color: null })])
      ).toEqual([]);
      // A colour is a solid line's alone: on a valley line it is a field this build has no name for.
      const valley = {
        id: 'v-color',
        kind: 'valley-line',
        from: [0, 0],
        to: [1, 1],
        color: '#e03131',
      };
      expect(withAnnotations([valley])).toEqual([{ id: 'v-color', unknown: valley }]);
    });

    it('is kept, verbatim and undrawn, by a build before solid lines: as any kind it has no name for', () => {
      // A build before 17a names no `solid-line`; `spiral-line` stands for it here.
      const older = solid({ kind: 'spiral-line', color: '#e03131' });
      expect(withAnnotations([older])).toEqual([{ id: 's-1', unknown: older }]);
      const written = throughJson(writeDiagram(sampleDiagram()));
      written.steps[0].annotations = [older];
      expect(
        throughJson(writeDiagram(readDiagram(written)!.document)).steps[0].annotations
      ).toEqual([older]);
    });
  });

  describe('a label’s options (17b)', () => {
    const label = (more: Record<string, unknown> = {}) => ({
      id: 't-1',
      kind: 'label',
      from: [0.2, 0.3],
      to: [0.2, 0.3],
      text: 'P',
      ...more,
    });

    it('round-trips every option, each written only as it is set, and a plain label as it was', () => {
      const every = [
        label({ color: '#c91d87', bold: true, halo: true, sizePt: 9, offsetPt: [-6.5, 4.25] }),
        label({ id: 't-2', bold: true }),
        label({ id: 't-3', sizePt: 4 }),
        label({ id: 't-4', sizePt: 48, offsetPt: [200, -200] }),
        label({ id: 't-5' }),
      ];
      expect(withAnnotations(every)).toEqual(every);
      const document = { ...sampleDiagram() };
      document.steps = [
        { ...stepsIn(document)[0]!, annotations: withAnnotations(every) },
        stepsIn(document)[1]!,
      ];
      const written = throughJson(writeDiagram(document)).steps[0].annotations;
      expect(written).toEqual(every);
      // A plain label is written with the fields every label was written with before them.
      expect(Object.keys(written[4])).toEqual(['id', 'kind', 'from', 'to', 'text']);
      // Bold and the halo read false as unsaid, and are never written false.
      expect(withAnnotations([label({ id: 't-6', bold: false, halo: false })])).toEqual([
        label({ id: 't-6' }),
      ]);
    });

    it('carries a colour, a size or an offset past what it draws as a newer build’s', () => {
      const newer = [
        label({ id: 'n-color', color: 'magenta' }),
        label({ id: 'n-size', sizePt: 72 }),
        label({ id: 'n-offset', offsetPt: [0, 240] }),
      ];
      expect(withAnnotations(newer)).toEqual(
        newer.map((entry) => ({ id: entry.id, unknown: entry }))
      );
    });

    it('drops one whose options are damaged', () => {
      const damaged = [
        label({ id: 'd-bold', bold: 'yes' }),
        label({ id: 'd-halo', halo: 1 }),
        label({ id: 'd-size', sizePt: 2 }),
        label({ id: 'd-size-nan', sizePt: 'large' }),
        label({ id: 'd-offset', offsetPt: [1] }),
        label({ id: 'd-offset-word', offsetPt: ['1', 2] }),
        label({ id: 'd-color', color: 7 }),
      ];
      expect(withAnnotations(damaged)).toEqual([]);
    });

    it('is kept, verbatim and undrawn, by a build before them, as a field it has no name for is; a callout never had them', () => {
      // A build before 17b names `text` alone on a label: any option is a field it has no name for.
      const styled = label({ bold: true, offsetPt: [3, 4], underline: true });
      expect(withAnnotations([styled])).toEqual([{ id: 't-1', unknown: styled }]);
      const callout = {
        id: 'c-bold',
        kind: 'callout',
        from: [0.1, 0.1],
        to: [0.3, 0.3],
        text: 'Repeat',
        bold: true,
      };
      expect(withAnnotations([callout])).toEqual([{ id: 'c-bold', unknown: callout }]);
    });
  });

  describe('a mark lifted from a References card (17d)', () => {
    const lifted = [
      { id: 'i-1', kind: 'valley-line', from: [0, 0.5], to: [1, 0.5], imported: 'untouched' },
      {
        id: 'i-2',
        kind: 'solid-line',
        from: [0, 0],
        to: [1, 0],
        color: '#c91d87',
        imported: 'edited',
      },
      { id: 'i-3', kind: 'circle', from: [0, 1], to: [0, 1], imported: 'untouched' },
      {
        id: 'i-4',
        kind: 'fold-unfold-arrow',
        from: [0.1, 0.4],
        to: [0.5, 0.4],
        bend: -0.134,
        imported: 'untouched',
      },
      {
        id: 'i-5',
        kind: 'label',
        from: [0, 1],
        to: [0, 1],
        text: 'P',
        color: '#c91d87',
        bold: true,
        halo: true,
        sizePt: 9,
        offsetPt: [-6.02, 7.73],
        imported: 'untouched',
      },
    ];

    it('round-trips its tag on every kind, and a mark of the author’s with none', () => {
      expect(withAnnotations(lifted)).toEqual(lifted);
      const document = { ...sampleDiagram() };
      document.steps = [
        { ...stepsIn(document)[0]!, annotations: withAnnotations(lifted) },
        stepsIn(document)[1]!,
      ];
      expect(stepsIn(throughJson(writeDiagram(document)))[0].annotations).toEqual(lifted);
      expect(
        Object.keys(stepsIn(throughJson(writeDiagram(sampleDiagram())))[0].annotations[0] ?? {})
      ).not.toContain('imported');
    });

    it('carries a state it does not know as a newer build’s, told before damage, and drops a tag that is not a word', () => {
      const newer = { id: 'n-1', kind: 'circle', from: [0, 1], to: [0, 1], imported: 'linked' };
      expect(withAnnotations([newer])).toEqual([{ id: 'n-1', unknown: newer }]);
      // News before damage: a newer tag on a mark whose bend does not read is still a newer build's.
      const both = {
        id: 'n-2',
        kind: 'valley-arrow',
        from: [0, 0],
        to: [1, 0],
        bend: 'wide',
        imported: 'linked',
      };
      expect(withAnnotations([both])).toEqual([{ id: 'n-2', unknown: both }]);
      expect(
        withAnnotations([
          { ...lifted[0], imported: 3 },
          { ...lifted[2], imported: null },
        ])
      ).toEqual([]);
    });

    it('is kept, verbatim and undrawn, by a build before 17d, as a field it has no name for is', () => {
      // A build before 17d names no `imported`; `borrowed` stands for it here.
      const older = { id: 'o-1', kind: 'circle', from: [0, 1], to: [0, 1], borrowed: 'untouched' };
      expect(withAnnotations([older])).toEqual([{ id: 'o-1', unknown: older }]);
    });
  });

  describe('a right angle', () => {
    const mark = (more: Record<string, unknown> = {}) => ({
      id: 'r-1',
      kind: 'right-angle',
      from: [0.5, 0.5],
      to: [0.5 + 0.02 * Math.SQRT1_2, 0.5 - 0.02 * Math.SQRT1_2],
      ...more,
    });

    it('round-trips its corner and the way it opens, at whatever distance `to` was written', () => {
      // Only its direction is read: a `to` further along reads as written, and is written back so.
      const far = mark({ id: 'r-2', to: [0.9, 0.1] });
      const read = withAnnotations([mark(), far]);
      expect(read).toEqual([mark(), far]);
      const document = { ...sampleDiagram() };
      document.steps = [{ ...stepsIn(document)[0]!, annotations: read }, stepsIn(document)[1]!];
      expect(stepsIn(throughJson(writeDiagram(document)))[0].annotations).toEqual([mark(), far]);
    });

    it('carries what a newer build might write: a field it has no name for, or a point past reach', () => {
      const newer = [
        mark({ id: 'r-3', size: 'large' }),
        mark({ id: 'r-4', from: [4.5, 0.5], to: [4.6, 0.4] }),
      ];
      expect(withAnnotations(newer)).toEqual(
        newer.map((entry) => ({ id: entry.id, unknown: entry }))
      );
    });

    it('drops one that opens no way, or has no corner', () => {
      expect(
        withAnnotations([mark({ to: [0.5, 0.5] }), mark({ id: 'r-5', from: undefined })])
      ).toEqual([]);
    });

    it('is kept, verbatim and undrawn, by a build that knows no right angle: as any kind it has no name for', () => {
      // What a build before right angles does with one: its reader names no
      // such kind, so it is a newer build's (`spiral-arrow` here stands for it).
      const older = mark({ kind: 'spiral-arrow' });
      expect(withAnnotations([older])).toEqual([{ id: 'r-1', unknown: older }]);
      const written = throughJson(writeDiagram(sampleDiagram()));
      written.steps[0].annotations = [older];
      const again = throughJson(writeDiagram(readDiagram(written)!.document));
      expect(again.steps[0].annotations).toEqual([older]);
    });
  });

  it('round-trips a sized circle and preserves a legacy circle without a radius', () => {
    const circle = { id: 'ring', kind: 'circle', from: [0.3, 0.3], to: [0.3, 0.3], radius: 0.2 };
    expect(withAnnotations([circle])).toEqual([circle]);
    const written = throughJson(writeDiagram(sampleDiagram()));
    written.steps[0].annotations = [circle];
    expect(throughJson(writeDiagram(readDiagram(written)!.document)).steps[0].annotations).toEqual([
      circle,
    ]);
    const { radius: _radius, ...legacy } = circle;
    expect(withAnnotations([legacy])).toEqual([legacy]);
  });

  describe('an angle mark (15b)', () => {
    const mark = (more: Record<string, unknown> = {}) => ({
      id: 'm-1',
      kind: 'angle-mark',
      from: [0.5, 0.98],
      to: [0.48, 0.96],
      other: [0.5, 0.96],
      ...more,
    });

    it('round-trips the radius and hidden indicator, preserving out-of-range future values', () => {
      const custom = mark({ radiusMm: 2.5, hidden: true });
      expect(withAnnotations([custom])).toEqual([custom]);
      const written = throughJson(writeDiagram(sampleDiagram()));
      written.steps[0].annotations = [custom];
      expect(
        throughJson(writeDiagram(readDiagram(written)!.document)).steps[0].annotations
      ).toEqual([custom]);
      const future = mark({ radiusMm: 60 });
      expect(withAnnotations([future])).toEqual([{ id: future.id, unknown: future }]);
      expect(withAnnotations([mark({ radiusMm: -1 }), mark({ hidden: 'yes' })])).toEqual([]);
    });

    it('round-trips its vertex, its arms and its ticks', () => {
      const ticked = mark({ id: 'm-2', ticks: 2 });
      const read = withAnnotations([mark(), ticked]);
      expect(read).toEqual([mark(), ticked]);
      const document = { ...sampleDiagram() };
      document.steps = [{ ...stepsIn(document)[0]!, annotations: read }, stepsIn(document)[1]!];
      expect(stepsIn(throughJson(writeDiagram(document)))[0].annotations).toEqual([mark(), ticked]);
    });

    it('carries what a newer build might write: more ticks than three, a field it has no name for, an arm past reach', () => {
      const newer = [
        mark({ id: 'm-3', ticks: 4 }),
        mark({ id: 'm-4', style: 'arc' }),
        mark({ id: 'm-5', other: [4.5, 0.5] }),
      ];
      expect(withAnnotations(newer)).toEqual(
        newer.map((entry) => ({ id: entry.id, unknown: entry }))
      );
    });

    it('drops one with no second arm, ticks that are no count, or arms that make no angle', () => {
      const damaged = [
        mark({ other: undefined }),
        mark({ id: 'm-6', ticks: 0 }),
        mark({ id: 'm-7', ticks: 1.5 }),
        // Along one line: no angle to mark.
        mark({ id: 'm-8', to: [0.4, 0.98], other: [0.6, 0.98] }),
      ];
      expect(withAnnotations(damaged)).toEqual([]);
    });
  });

  describe('a mark behind a flap (15e)', () => {
    const arrow = (more: Record<string, unknown> = {}) => ({
      id: 'a-1',
      kind: 'valley-arrow',
      from: [0.2, 0.5],
      to: [0.7, 0.4],
      bend: 0.1,
      ...more,
    });

    it('round-trips the ends behind and how deep each is, from end to end', () => {
      const read = withAnnotations([
        arrow({ behind: { from: 1, to: 3 } }),
        arrow({ id: 'a-2', behind: { to: 2 } }),
      ]);
      expect(read).toEqual([
        arrow({ behind: { from: 1, to: 3 } }),
        arrow({ id: 'a-2', behind: { to: 2 } }),
      ]);
      const document = { ...sampleDiagram() };
      document.steps = [{ ...stepsIn(document)[0]!, annotations: read }, stepsIn(document)[1]!];
      const written = stepsIn(throughJson(writeDiagram(document)))[0].annotations;
      expect(written).toEqual([
        arrow({ behind: { from: 1, to: 3 } }),
        arrow({ id: 'a-2', behind: { to: 2 } }),
      ]);
      // A circle's one end, a line's two.
      const circle = {
        id: 'c-1',
        kind: 'circle',
        from: [0.5, 0.5],
        to: [0.5, 0.5],
        behind: { from: 1 },
      };
      const line = {
        id: 'l-1',
        kind: 'mountain-line',
        from: [0.1, 0.5],
        to: [0.9, 0.5],
        behind: { from: 2, to: 1 },
      };
      expect(withAnnotations([circle, line])).toEqual([circle, line]);
      // Said with no end: in front.
      expect(withAnnotations([arrow({ behind: {} })])).toEqual([arrow()]);
    });

    it('carries what a newer build might write: an end its kind has no name for, more layers than nine, behind on a kind that never is', () => {
      const newer = [
        { id: 'n-1', kind: 'circle', from: [0.5, 0.5], to: [0.5, 0.5], behind: { to: 1 } },
        arrow({ id: 'n-2', behind: { from: 10 } }),
        arrow({ id: 'n-3', behind: { from: 1, middle: 2 } }),
        { id: 'n-4', kind: 'push-arrow', from: [0.1, 0.5], to: [0.6, 0.5], behind: { from: 1 } },
        { id: 'n-5', kind: 'hidden-line', from: [0.1, 0.5], to: [0.6, 0.5], behind: { from: 1 } },
      ];
      expect(withAnnotations(newer)).toEqual(
        newer.map((entry) => ({ id: entry.id, unknown: entry }))
      );
    });

    it('drops one whose layers are no whole count, or whose `behind` is no record', () => {
      const damaged = [
        arrow({ behind: { from: 0 } }),
        arrow({ id: 'd-2', behind: { to: 1.5 } }),
        arrow({ id: 'd-3', behind: true }),
      ];
      expect(withAnnotations(damaged)).toEqual([]);
    });
  });

  describe('a pleat arrow (15c)', () => {
    const pleat = (more: Record<string, unknown> = {}) => ({
      id: 'p-1',
      kind: 'pleat-arrow',
      from: [0.62, 0.42],
      to: [0.18, 0.5],
      ...more,
    });

    it('round-trips its ends, its Zs and the side they step to — one, and the right, when unsaid', () => {
      const pleated = pleat({ id: 'p-2', kinks: 2, mirrored: true });
      const read = withAnnotations([pleat(), pleated]);
      expect(read).toEqual([pleat(), pleated]);
      const document = { ...sampleDiagram() };
      document.steps = [{ ...stepsIn(document)[0]!, annotations: read }, stepsIn(document)[1]!];
      expect(stepsIn(throughJson(writeDiagram(document)))[0].annotations).toEqual([
        pleat(),
        pleated,
      ]);
    });

    it('reads its Zs stepping right when a file says so, and writes nothing for it', () => {
      const read = withAnnotations([pleat({ mirrored: false })]);
      expect(read).toEqual([pleat()]);
    });

    it('carries what a newer build might write: more Zs than five, a field it has no name for', () => {
      const newer = [pleat({ id: 'p-3', kinks: 6 }), pleat({ id: 'p-4', zigzag: true })];
      expect(withAnnotations(newer)).toEqual(
        newer.map((entry) => ({ id: entry.id, unknown: entry }))
      );
    });

    it('drops one whose Zs are no count, or whose side is not a yes or a no', () => {
      const damaged = [
        pleat({ kinks: 0 }),
        pleat({ id: 'p-5', kinks: 2.5 }),
        pleat({ id: 'p-6', kinks: 'two' }),
        pleat({ id: 'p-7', mirrored: 'left' }),
      ];
      expect(withAnnotations(damaged)).toEqual([]);
    });
  });

  describe('a repeat arrow', () => {
    const repeat = (more: Record<string, unknown> = {}) => ({
      id: 'r-1',
      kind: 'repeat-arrow',
      from: [0.3, 0.6],
      to: [0.45, 0.52],
      ...more,
    });

    it('round-trips its ends and how many times it repeats — once when unsaid', () => {
      const thrice = repeat({ id: 'r-2', repeats: 3 });
      const ten = repeat({ id: 'r-3', repeats: 10 });
      const read = withAnnotations([repeat(), thrice, ten]);
      expect(read).toEqual([repeat(), thrice, ten]);
      const document = { ...sampleDiagram() };
      document.steps = [{ ...stepsIn(document)[0]!, annotations: read }, stepsIn(document)[1]!];
      expect(stepsIn(throughJson(writeDiagram(document)))[0].annotations).toEqual([
        repeat(),
        thrice,
        ten,
      ]);
    });

    it('carries what a newer build might write: more repeats than ten, a field it has no name for', () => {
      const newer = [repeat({ id: 'r-4', repeats: 11 }), repeat({ id: 'r-5', behind: { to: 1 } })];
      expect(withAnnotations(newer)).toEqual(
        newer.map((entry) => ({ id: entry.id, unknown: entry }))
      );
    });

    it('drops one whose repeats are no count', () => {
      const damaged = [
        repeat({ repeats: 0 }),
        repeat({ id: 'r-6', repeats: 2.5 }),
        repeat({ id: 'r-7', repeats: 'twice' }),
      ];
      expect(withAnnotations(damaged)).toEqual([]);
    });
  });

  describe('an arrow whose head keeps its size however short it is', () => {
    const short = { from: [0.2, 0.5], to: [0.26, 0.47] };
    const kept = [
      { id: 'k-1', kind: 'valley-arrow', ...short, bend: 0.1, constantHead: true },
      { id: 'k-2', kind: 'mountain-arrow', ...short, bend: -0.1, constantHead: true },
      { id: 'k-3', kind: 'fold-unfold-arrow', ...short, bend: 0.1, constantHead: true },
      { id: 'k-4', kind: 'pleat-arrow', ...short, constantHead: true },
    ];

    it('round-trips on every fold and pleat arrow', () => {
      const read = withAnnotations(kept);
      expect(read).toEqual(kept);
      const document = { ...sampleDiagram() };
      document.steps = [{ ...stepsIn(document)[0]!, annotations: read }, stepsIn(document)[1]!];
      expect(stepsIn(throughJson(writeDiagram(document)))[0].annotations).toEqual(kept);
    });

    it('stays unsaid on an arrow saved before the choice, read and written again, so it draws as it did', () => {
      const before = { id: 'k-5', kind: 'valley-arrow', ...short, bend: 0.1 };
      const read = withAnnotations([before]);
      expect(read).toEqual([before]);
      const document = { ...sampleDiagram() };
      document.steps = [{ ...stepsIn(document)[0]!, annotations: read }, stepsIn(document)[1]!];
      const written = stepsIn(throughJson(writeDiagram(document)))[0].annotations;
      expect(written).toEqual([before]);
      expect(Object.hasOwn(written[0]!, 'constantHead')).toBe(false);
      // Said no: the same as unsaid, and written as nothing.
      expect(withAnnotations([{ ...before, constantHead: false }])).toEqual([before]);
    });

    it('carries one on a kind with no such head as a newer build writes it', () => {
      const newer = [
        { id: 'n-1', kind: 'push-arrow', from: [0.1, 0.5], to: [0.6, 0.5], constantHead: true },
        { id: 'n-2', kind: 'valley-line', from: [0.1, 0.5], to: [0.6, 0.5], constantHead: true },
      ];
      expect(withAnnotations(newer)).toEqual(
        newer.map((entry) => ({ id: entry.id, unknown: entry }))
      );
    });

    it('drops one whose choice is not a yes or a no', () => {
      expect(withAnnotations([{ ...kept[0], constantHead: 'yes' }])).toEqual([]);
    });
  });

  describe('a fold-and-unfold arrow whose return is drawn beside it', () => {
    const ends = { from: [0.12, 0.3], to: [0.12, 0.7] };
    const tight = {
      id: 't-1',
      kind: 'fold-unfold-arrow',
      ...ends,
      bend: -0.134,
      tightReturn: true,
    };

    it('round-trips', () => {
      const read = withAnnotations([tight]);
      expect(read).toEqual([tight]);
      const document = { ...sampleDiagram() };
      document.steps = [{ ...stepsIn(document)[0]!, annotations: read }, stepsIn(document)[1]!];
      expect(stepsIn(throughJson(writeDiagram(document)))[0].annotations).toEqual([tight]);
    });

    it('stays unsaid on an arrow saved before it, so its return draws as it did', () => {
      const before = { id: 't-2', kind: 'fold-unfold-arrow', ...ends, bend: -0.134 };
      const document = { ...sampleDiagram() };
      document.steps = [
        { ...stepsIn(document)[0]!, annotations: withAnnotations([before]) },
        stepsIn(document)[1]!,
      ];
      const written = stepsIn(throughJson(writeDiagram(document)))[0].annotations;
      expect(written).toEqual([before]);
      expect(Object.hasOwn(written[0]!, 'tightReturn')).toBe(false);
      // Said no: the same as unsaid.
      expect(withAnnotations([{ ...before, tightReturn: false }])).toEqual([before]);
    });

    it('carries one on another kind as a newer build writes it', () => {
      const newer = [{ id: 't-3', kind: 'valley-arrow', ...ends, bend: 0.134, tightReturn: true }];
      expect(withAnnotations(newer)).toEqual(
        newer.map((entry) => ({ id: entry.id, unknown: entry }))
      );
    });

    it('drops one whose choice is not a yes or a no', () => {
      expect(withAnnotations([{ ...tight, tightReturn: 'yes' }])).toEqual([]);
    });
  });

  describe('a hooked fold arrow', () => {
    const ends = { from: [0.2, 0.5], to: [0.6, 0.45] };
    const hooked = [
      { id: 'h-1', kind: 'valley-arrow', ...ends, bend: 0.13, constantHead: true, hook: true },
      { id: 'h-2', kind: 'mountain-arrow', ...ends, bend: -0.13, constantHead: true, hook: true },
    ];
    const roundTrip = (annotations: unknown[]) => {
      const document = { ...sampleDiagram() };
      document.steps = [
        { ...stepsIn(document)[0]!, annotations: withAnnotations(annotations) },
        stepsIn(document)[1]!,
      ];
      return stepsIn(throughJson(writeDiagram(document)))[0].annotations;
    };

    it('round-trips on a valley and a mountain arrow, its side the sign of its bend', () => {
      expect(withAnnotations(hooked)).toEqual(hooked);
      expect(roundTrip(hooked)).toEqual(hooked);
    });

    it('keeps its side beside a path shaped by hand, so Reset Shape can bring the hook back', () => {
      const path = [
        { at: [0.2, 0.5], out: [0.18, 0.48] },
        { at: [0.6, 0.45], in: [0.3, 0.3] },
      ];
      const shaped = [{ ...hooked[0], path }];
      expect(roundTrip(shaped)).toEqual(shaped);
    });

    it('carries an arc and a path both as a newer build writes them, when it is not hooked', () => {
      const newer = [
        {
          id: 'n-3',
          kind: 'valley-arrow',
          ...ends,
          bend: 0.13,
          path: [{ at: [0.2, 0.5] }, { at: [0.6, 0.45] }],
        },
      ];
      expect(withAnnotations(newer)).toEqual(
        newer.map((entry) => ({ id: entry.id, unknown: entry }))
      );
    });

    it('round-trips on a fold-and-unfold arrow, which loops as a valley arrow does', () => {
      const looped = [
        { id: 'u-1', kind: 'fold-unfold-arrow', ...ends, bend: 0.13, hook: true },
        { id: 'u-2', kind: 'fold-unfold-arrow', ...ends, bend: -0.13, hook: 'tip' },
      ];
      expect(withAnnotations(looped)).toEqual(looped);
      expect(roundTrip(looped)).toEqual(looped);
    });

    it('carries one on a kind that is never hooked as a newer build writes it', () => {
      const newer = [
        { id: 'n-4', kind: 'pleat-arrow', ...ends, hook: true },
        { id: 'n-5', kind: 'push-arrow', ...ends, hook: true },
      ];
      expect(withAnnotations(newer)).toEqual(
        newer.map((entry) => ({ id: entry.id, unknown: entry }))
      );
    });

    it('round-trips a tip loop, beside a path shaped by hand too', () => {
      const tip = [
        { id: 't-1', kind: 'mountain-arrow', ...ends, bend: -0.13, hook: 'tip' },
        { id: 't-2', kind: 'valley-arrow', ...ends, bend: 0.13, hook: 'tip' },
      ];
      expect(withAnnotations(tip)).toEqual(tip);
      expect(roundTrip(tip)).toEqual(tip);
      const shaped = [
        {
          ...tip[0],
          path: [
            { at: [0.2, 0.5], out: [0.18, 0.48] },
            { at: [0.6, 0.45], in: [0.3, 0.3] },
          ],
        },
      ];
      expect(roundTrip(shaped)).toEqual(shaped);
    });

    it('carries a look it has no name for as a newer build’s, and drops one that is no word, yes or no', () => {
      const newer = [{ ...hooked[0], hook: 'spiral' }];
      expect(withAnnotations(newer)).toEqual(
        newer.map((entry) => ({ id: entry.id, unknown: entry }))
      );
      expect(withAnnotations([{ ...hooked[0], hook: 3 }])).toEqual([]);
      // Said no: the same as unsaid, and written as nothing.
      const { hook: _unsaid, ...arc } = hooked[0]!;
      expect(withAnnotations([{ ...hooked[0], hook: false }])).toEqual([arc]);
    });

    it('round-trips the tip a mountain fold’s U stands on, and leaves it unsaid on one laid before it', () => {
      const standing = [{ ...hooked[1], standsOn: [0.4, 0.3] }];
      expect(withAnnotations(standing)).toEqual(standing);
      expect(roundTrip(standing)).toEqual(standing);
      // A U written before it, read and written again, stands between its ends as it did.
      const written = roundTrip([hooked[1]]);
      expect(written).toEqual([hooked[1]]);
      expect(Object.hasOwn(written[0]!, 'standsOn')).toBe(false);
      // Beside a path shaped by hand, so Reset Shape stands it on the tip again.
      const path = [
        { at: [0.2, 0.5], out: [0.3, 0.2] },
        { at: [0.6, 0.45], in: [0.5, 0.2] },
      ];
      const shaped = [{ ...standing[0], path }];
      expect(roundTrip(shaped)).toEqual(shaped);
    });

    it('carries a tip beside anything but a mountain fold’s U as a newer build writes it, and drops a damaged one', () => {
      const newer = [
        { ...hooked[0], id: 'n-6', standsOn: [0.4, 0.3] },
        { ...hooked[1], id: 'n-7', hook: 'tip', standsOn: [0.4, 0.3] },
        { id: 'n-8', kind: 'mountain-arrow', ...ends, bend: -0.13, standsOn: [0.4, 0.3] },
        { ...hooked[1], id: 'n-9', standsOn: [40, 0.3] },
      ];
      expect(withAnnotations(newer)).toEqual(
        newer.map((entry) => ({ id: entry.id, unknown: entry }))
      );
      expect(withAnnotations([{ ...hooked[1], standsOn: 'the top' }])).toEqual([]);
      expect(withAnnotations([{ ...hooked[1], standsOn: [0.4] }])).toEqual([]);
    });
  });

  describe('how deep a mark goes in the folds', () => {
    const ends = { from: [0.2, 0.5], to: [0.6, 0.45] };
    const valley = { kind: 'valley-arrow', ...ends, bend: 0.13 };
    const roundTrip = (annotations: unknown[]) => {
      const document = { ...sampleDiagram() };
      document.steps = [
        { ...stepsIn(document)[0]!, annotations: withAnnotations(annotations) },
        stepsIn(document)[1]!,
      ];
      return stepsIn(throughJson(writeDiagram(document)))[0].annotations;
    };

    it('round-trips at an arrow’s two ends, left out or dotted, and on a line and a circle', () => {
      const marks = [
        { id: 'u-1', ...valley, under: { from: 2, to: 1 } },
        { id: 'u-2', ...valley, kind: 'mountain-arrow', under: { to: 12, hidden: true } },
        { id: 'u-3', ...valley, kind: 'fold-unfold-arrow', under: { from: 1, hidden: true } },
        { id: 'u-4', kind: 'pleat-arrow', ...ends, under: { from: 1, to: 1 } },
        { id: 'u-5', kind: 'mountain-line', ...ends, under: { from: 3 } },
        { id: 'u-6', kind: 'circle', from: [0.5, 0.5], to: [0.5, 0.5], under: { from: 1 } },
      ];
      expect(withAnnotations(marks)).toEqual(marks);
      expect(roundTrip(marks)).toEqual(marks);
    });

    it('round-trips on a white arrow and a solid one', () => {
      const path = [{ at: ends.from, out: [0.3, 0.4] }, { at: ends.to }];
      const white = { kind: 'white-arrow', ...ends, path, width: 'regular', tail: 'pointed' };
      const marks = [
        { id: 'w-1', ...white, under: { from: 1, to: 2 } },
        { id: 'w-2', ...white, fill: 'black', under: { to: 1, hidden: true } },
      ];
      expect(withAnnotations(marks)).toEqual(marks);
      expect(roundTrip(marks)).toEqual(marks);
      // It was never saved behind a flap, before marks had Depths.
      const behind = { id: 'w-3', ...white, behind: { to: 1 } };
      expect(withAnnotations([behind])).toEqual([{ id: 'w-3', unknown: behind }]);
    });

    it('keeps the pen a valley or mountain line’s dots are in, and leaves one that says none as it is', () => {
      const marks = [
        { id: 'o-1', kind: 'valley-line', ...ends, under: { from: 1, ownPen: true } },
        { id: 'o-2', kind: 'mountain-line', ...ends, under: { from: 2 } },
      ];
      expect(withAnnotations(marks)).toEqual(marks);
      expect(roundTrip(marks)).toEqual(marks);
      const inFront = { id: 'o-3', kind: 'valley-line', ...ends };
      expect(withAnnotations([{ ...inFront, under: { ownPen: true } }])).toEqual([inFront]);
      expect(withAnnotations([{ ...inFront, under: { from: 1, ownPen: 'yes' } }])).toEqual([]);
    });

    it('is not said on a mark in front', () => {
      const front = { id: 'u-7', ...valley };
      expect(withAnnotations([{ ...front, under: {} }])).toEqual([front]);
      expect(withAnnotations([{ ...front, under: { hidden: true } }])).toEqual([front]);
    });

    it('carries what a newer build might write: another end, more to say, a line left out, or a mark with both fields', () => {
      const newer = [
        { id: 'n-1', kind: 'circle', from: [0.5, 0.5], to: [0.5, 0.5], under: { to: 1 } },
        { id: 'n-2', kind: 'valley-line', ...ends, under: { from: 1, to: 1 } },
        { id: 'n-3', kind: 'valley-line', ...ends, under: { from: 1, hidden: true } },
        { id: 'n-4', ...valley, under: { to: 1, middle: 1 } },
        { id: 'n-5', ...valley, under: { to: 1 }, behind: { to: 1 } },
        { id: 'n-6', kind: 'push-arrow', ...ends, under: { from: 1 } },
        { id: 'n-7', kind: 'solid-line', ...ends, under: { from: 1, ownPen: true } },
      ];
      expect(withAnnotations(newer)).toEqual(
        newer.map((entry) => ({ id: entry.id, unknown: entry }))
      );
    });

    it('drops one that is no record, or whose Depth is no whole number from one', () => {
      const damaged = [true, { from: 0 }, { to: 1.5 }, { to: '1' }, { to: 1, hidden: 'yes' }];
      expect(
        withAnnotations(damaged.map((under, i) => ({ id: `d-${i}`, ...valley, under })))
      ).toEqual([]);
    });

    it('reads what this change’s first builds wrote: an arrow left out behind a flap, and a tuck’s pocket', () => {
      const pocket = [[ends.from, ends.to, [0.7, 0.7]]];
      const left = { id: 'f-1', ...valley, behind: { to: 1 }, behindLook: 'hidden', pocket };
      const tuck = { id: 'f-2', ...valley, behind: { to: 1 }, pocket };
      expect(withAnnotations([left, tuck])).toEqual([
        { id: 'f-1', ...valley, under: { to: 1, hidden: true } },
        { id: 'f-2', ...valley, behind: { to: 1 } },
      ]);
    });
  });

  describe('a fold line too short to read, run on past its ends', () => {
    const ends = { from: [0.4, 0.5], to: [0.45, 0.5] };
    const runOn = [
      { id: 'r-1', kind: 'valley-line', ...ends, runsOn: { from: 2.5, to: 0 } },
      { id: 'r-2', kind: 'mountain-line', ...ends, runsOn: { from: 1.5, to: 3.25, first: 'to' } },
    ];

    it('round-trips each end’s room and the end it runs on past first', () => {
      expect(withAnnotations(runOn)).toEqual(runOn);
      const document = { ...sampleDiagram() };
      document.steps = [
        { ...stepsIn(document)[0]!, annotations: withAnnotations(runOn) },
        stepsIn(document)[1]!,
      ];
      expect(stepsIn(throughJson(writeDiagram(document)))[0].annotations).toEqual(runOn);
    });

    it('reads an end alone, as the first builds wrote it, as running on past that end as far as it needs', () => {
      const alone = [
        { id: 'r-3', kind: 'valley-line', ...ends, runsOn: 'to' },
        { id: 'r-4', kind: 'mountain-line', ...ends, runsOn: 'from' },
      ];
      expect(withAnnotations(alone)).toEqual([
        { ...alone[0], runsOn: { from: 0, to: 1000 } },
        { ...alone[1], runsOn: { from: 1000, to: 0 } },
      ]);
    });

    it('carries a word, a field or a first end it does not know as a newer build writes it', () => {
      const newer = [
        { id: 'n-1', kind: 'valley-line', ...ends, runsOn: 'both' },
        { id: 'n-2', kind: 'mountain-line', ...ends, runsOn: { from: 1, to: 1, upTo: 2 } },
        { id: 'n-3', kind: 'mountain-line', ...ends, runsOn: { from: 1, to: 1, first: 'middle' } },
      ];
      expect(withAnnotations(newer)).toEqual(
        newer.map((entry) => ({ id: entry.id, unknown: entry }))
      );
    });

    it('drops one whose room is not a length, or whose run-on is no record', () => {
      expect(withAnnotations([{ ...runOn[0], runsOn: { from: -1, to: 1 } }])).toEqual([]);
      expect(withAnnotations([{ ...runOn[0], runsOn: { from: '1', to: 1 } }])).toEqual([]);
      expect(withAnnotations([{ ...runOn[0], runsOn: { from: 1 } }])).toEqual([]);
      expect(withAnnotations([{ ...runOn[0], runsOn: 3 }])).toEqual([]);
      expect(withAnnotations([{ ...runOn[1], runsOn: { from: 1, to: 1, first: 2 } }])).toEqual([]);
    });
  });

  describe('a fold-and-unfold arrow whose stroke starts at its tail', () => {
    const before = {
      id: 't-1',
      kind: 'fold-unfold-arrow',
      from: [0.2, 0.5],
      to: [0.6, 0.4],
      bend: 0.1,
    };
    const rewritten = (annotations: unknown[]) => {
      const document = { ...sampleDiagram() };
      document.steps = [
        { ...stepsIn(document)[0]!, annotations: withAnnotations(annotations) },
        stepsIn(document)[1]!,
      ];
      return stepsIn(throughJson(writeDiagram(document)))[0].annotations;
    };

    it('round-trips', () => {
      const drawn = [{ ...before, fromTail: true }];
      expect(withAnnotations(drawn)).toEqual(drawn);
      expect(rewritten(drawn)).toEqual(drawn);
    });

    it('stays unsaid on one saved before, read and written again, so it draws as it did', () => {
      expect(withAnnotations([before])).toEqual([before]);
      const written = rewritten([before]);
      expect(written).toEqual([before]);
      expect(Object.hasOwn(written[0]!, 'fromTail')).toBe(false);
      // Said no: the same as unsaid, and written as nothing.
      expect(withAnnotations([{ ...before, fromTail: false }])).toEqual([before]);
    });

    it('carries one on any other kind as a newer build writes it', () => {
      const newer = [
        { id: 'n-3', kind: 'valley-arrow', from: [0.1, 0.5], to: [0.6, 0.5], fromTail: true },
        { id: 'n-4', kind: 'circle', from: [0.1, 0.5], to: [0.1, 0.5], fromTail: true },
      ];
      expect(withAnnotations(newer)).toEqual(
        newer.map((entry) => ({ id: entry.id, unknown: entry }))
      );
    });

    it('drops one whose choice is not a yes or a no', () => {
      expect(withAnnotations([{ ...before, fromTail: 'yes' }])).toEqual([]);
    });
  });

  describe('a push arrow drawn as Lang’s fishtail', () => {
    const tail = { from: [0.4, 0.5], to: [0.53, 0.5] };

    it('round-trips its look', () => {
      const pushes = [{ id: 'f-1', kind: 'push-arrow', ...tail, look: 'fishtail' }];
      const read = withAnnotations(pushes);
      expect(read).toEqual(pushes);
      const document = { ...sampleDiagram() };
      document.steps = [{ ...stepsIn(document)[0]!, annotations: read }, stepsIn(document)[1]!];
      expect(stepsIn(throughJson(writeDiagram(document)))[0].annotations).toEqual(pushes);
    });

    it('stays unsaid on a push arrow saved before it, read and written again, so it draws as it did', () => {
      const before = { id: 'f-2', kind: 'push-arrow', from: [0.1, 0.5], to: [0.6, 0.5] };
      const read = withAnnotations([before]);
      expect(read).toEqual([before]);
      const document = { ...sampleDiagram() };
      document.steps = [{ ...stepsIn(document)[0]!, annotations: read }, stepsIn(document)[1]!];
      const written = stepsIn(throughJson(writeDiagram(document)))[0].annotations;
      expect(written).toEqual([before]);
      expect(Object.hasOwn(written[0]!, 'look')).toBe(false);
    });

    it('reads a fishtail as this change’s first builds wrote it, and writes it as a look', () => {
      const first = { id: 'f-6', kind: 'push-arrow', ...tail, fishtail: true };
      const read = withAnnotations([first]);
      expect(read).toEqual([{ id: 'f-6', kind: 'push-arrow', ...tail, look: 'fishtail' }]);
      const document = { ...sampleDiagram() };
      document.steps = [{ ...stepsIn(document)[0]!, annotations: read }, stepsIn(document)[1]!];
      const written = stepsIn(throughJson(writeDiagram(document)))[0].annotations;
      expect(Object.hasOwn(written[0]!, 'fishtail')).toBe(false);
      // Said no: the same as unsaid.
      const { fishtail: _first, ...straight } = first;
      expect(withAnnotations([{ ...first, fishtail: false }])).toEqual([straight]);
    });

    it('reads a sink’s solid push as this change’s earlier builds wrote it: the Solid Arrow it is now', () => {
      const earlier = {
        id: 'f-5',
        kind: 'push-arrow',
        ...tail,
        look: 'solid',
        imported: 'untouched',
      };
      const read = withAnnotations([earlier]);
      expect(read).toHaveLength(1);
      expect(read[0]).toMatchObject({
        id: 'f-5',
        kind: 'white-arrow',
        width: 'narrow',
        tail: 'square',
        fill: 'black',
        imported: 'untouched',
      });
      expect(Object.hasOwn(read[0]!, 'look')).toBe(false);
      // Pointing the way the push did, its tip short of the point it pushed.
      const arrow = read[0] as unknown as { from: number[]; to: number[] };
      expect(arrow.to[1]).toBeCloseTo(0.5, 12);
      expect(arrow.from[1]).toBeCloseTo(0.5, 12);
      expect(arrow.to[0]).toBeLessThan(0.53);
      expect(arrow.from[0]).toBeLessThan(arrow.to[0]);
      // Written as the Solid Arrow it is.
      const document = { ...sampleDiagram() };
      document.steps = [{ ...stepsIn(document)[0]!, annotations: read }, stepsIn(document)[1]!];
      const written = stepsIn(throughJson(writeDiagram(document)))[0].annotations;
      expect(written[0]).toMatchObject({ id: 'f-5', kind: 'white-arrow', fill: 'black' });
      expect(Object.hasOwn(written[0]!, 'look')).toBe(false);
    });

    it('carries a look this build does not draw, or one on another kind, as a newer build writes it', () => {
      const newer = [
        { id: 'f-3', kind: 'pleat-arrow', ...tail, look: 'fishtail' },
        { id: 'f-7', kind: 'push-arrow', ...tail, look: 'hollow' },
      ];
      expect(withAnnotations(newer)).toEqual(
        newer.map((entry) => ({ id: entry.id, unknown: entry }))
      );
    });

    it('drops one whose look is not a word, or whose first-build choice is not a yes or a no', () => {
      expect(withAnnotations([{ id: 'f-4', kind: 'push-arrow', ...tail, look: 1 }])).toEqual([]);
      expect(
        withAnnotations([{ id: 'f-8', kind: 'push-arrow', ...tail, fishtail: 'yes' }])
      ).toEqual([]);
    });
  });

  describe('equal divisions (Revision 2)', () => {
    const divisions = (more: Record<string, unknown> = {}) => ({
      id: 'e-1',
      kind: 'divisions',
      from: [0, 0],
      to: [1, 0],
      parts: 4,
      offset: 2.5,
      ...more,
    });

    it('round-trip their line, parts and offset — the line to the right, one tick and no count when unsaid — and every field when said', () => {
      const full = divisions({
        id: 'e-2',
        parts: 32,
        offset: 0,
        mirrored: true,
        ticks: 3,
        numbered: true,
      });
      const odd = divisions({ id: 'e-3', offset: 2.37 });
      const read = withAnnotations([divisions(), full, odd]);
      expect(read).toEqual([divisions(), full, odd]);
      const document = { ...sampleDiagram() };
      document.steps = [{ ...stepsIn(document)[0]!, annotations: read }, stepsIn(document)[1]!];
      expect(stepsIn(throughJson(writeDiagram(document)))[0].annotations).toEqual([
        divisions(),
        full,
        odd,
      ]);
    });

    it('round-trip short dividers (Revision 3), written only when on', () => {
      const short = divisions({
        id: 'e-20',
        parts: 3,
        offset: 10,
        numbered: true,
        shortDividers: true,
      });
      const read = withAnnotations([short, divisions({ id: 'e-21', shortDividers: false })]);
      expect(read).toEqual([short, divisions({ id: 'e-21' })]);
      const document = { ...sampleDiagram() };
      document.steps = [{ ...stepsIn(document)[0]!, annotations: read }, stepsIn(document)[1]!];
      const written = stepsIn(throughJson(writeDiagram(document)))[0].annotations;
      expect(written).toEqual([short, divisions({ id: 'e-21' })]);
      expect(Object.keys(written[1]).sort()).toEqual([
        'from',
        'id',
        'kind',
        'offset',
        'parts',
        'to',
      ]);
    });

    it('drop those whose short dividers are not a yes or a no', () => {
      expect(
        withAnnotations([
          divisions({ shortDividers: 'yes' }),
          divisions({ id: 'e-22', shortDividers: 1 }),
        ])
      ).toEqual([]);
    });

    it('are kept, verbatim and undrawn, with short dividers by a build before Revision 3: as a field it has no name for', () => {
      // A build before 18a names no `shortDividers`; `stubDividers` stands for it here.
      const older = divisions({ id: 'e-23', stubDividers: true });
      expect(withAnnotations([older])).toEqual([{ id: 'e-23', unknown: older }]);
      const written = throughJson(writeDiagram(sampleDiagram()));
      written.steps[0].annotations = [older];
      const again = throughJson(writeDiagram(readDiagram(written)!.document));
      expect(again.steps[0].annotations).toEqual([older]);
    });

    it('read a side, a count or ticks said as their defaults, and write nothing for them', () => {
      const read = withAnnotations([divisions({ mirrored: false, numbered: false })]);
      expect(read).toEqual([divisions()]);
      const written = throughJson(
        writeDiagram({
          ...sampleDiagram(),
          steps: [{ ...stepsIn(sampleDiagram())[0]!, annotations: read }],
        })
      );
      expect(Object.keys(written.steps[0].annotations[0]).sort()).toEqual([
        'from',
        'id',
        'kind',
        'offset',
        'parts',
        'to',
      ]);
    });

    it('carry what a newer build might write: more parts than 32, an offset past 15 mm, a field they have no name for, `behind`', () => {
      const newer = [
        divisions({ id: 'e-4', parts: 33 }),
        divisions({ id: 'e-5', offset: 16 }),
        divisions({ id: 'e-6', style: 'drafting' }),
        divisions({ id: 'e-7', behind: { from: 1 } }),
        divisions({ id: 'e-8', ticks: 4 }),
      ];
      expect(withAnnotations(newer)).toEqual(
        newer.map((entry) => ({ id: entry.id, unknown: entry }))
      );
    });

    it('drop those whose parts are no count of two or more, whose offset is below none or no number, or that leave either unsaid', () => {
      const damaged = [
        divisions({ parts: 1 }),
        divisions({ id: 'e-9', parts: 2.5 }),
        divisions({ id: 'e-10', offset: -1 }),
        divisions({ id: 'e-11', offset: '2.5' }),
        divisions({ id: 'e-12', parts: undefined }),
        divisions({ id: 'e-13', offset: undefined }),
        divisions({ id: 'e-14', numbered: 'yes' }),
        divisions({ id: 'e-15', mirrored: 'left' }),
        divisions({ id: 'e-16', ticks: 0 }),
      ];
      expect(withAnnotations(damaged)).toEqual([]);
    });

    it('are kept, verbatim and undrawn, by a build that knows none: as any kind it has no name for', () => {
      // What a build before them does: its reader names no such kind, so they
      // are a newer build's (`spiral-arrow` here stands for it).
      const older = divisions({ kind: 'spiral-arrow', mirrored: true, numbered: true, ticks: 2 });
      expect(withAnnotations([older])).toEqual([{ id: 'e-1', unknown: older }]);
      const written = throughJson(writeDiagram(sampleDiagram()));
      written.steps[0].annotations = [older];
      const again = throughJson(writeDiagram(readDiagram(written)!.document));
      expect(again.steps[0].annotations).toEqual([older]);
    });
  });

  describe('a star (Revision 3)', () => {
    const star = (more: Record<string, unknown> = {}) => ({
      id: 's-1',
      kind: 'star',
      from: [0.4, 0.6],
      to: [0.4, 0.6],
      ...more,
    });

    it('round-trips its point, its fill, its turn and its scale — an outline, upright, at its print size when unsaid', () => {
      const full = star({ id: 's-2', fill: 'black', angle: 37.5, scale: 2.25 });
      const read = withAnnotations([star(), full]);
      expect(read).toEqual([star(), full]);
      const document = { ...sampleDiagram() };
      document.steps = [{ ...stepsIn(document)[0]!, annotations: read }, stepsIn(document)[1]!];
      const written = stepsIn(throughJson(writeDiagram(document)))[0].annotations;
      expect(written).toEqual([star(), full]);
      expect(Object.keys(written[0]).sort()).toEqual(['from', 'id', 'kind', 'to']);
    });

    it('reads its `to` as its point, whatever is written there', () => {
      expect(withAnnotations([star({ to: [0.9, 0.1] })])).toEqual([star()]);
    });

    it('reads its turn within [0, 360), and drops a turn that is no number alone, keeping the star', () => {
      expect(withAnnotations([star({ angle: -90 }), star({ id: 's-3', angle: 725 })])).toEqual([
        star({ angle: 270 }),
        star({ id: 's-3', angle: 5 }),
      ]);
      expect(withAnnotations([star({ angle: '30' }), star({ id: 's-4', angle: null })])).toEqual([
        star(),
        star({ id: 's-4' }),
      ]);
    });

    it('carries what a newer build might write: a fill it does not know, a scale past half to four times, a field it has no name for', () => {
      const newer = [
        star({ id: 's-5', fill: 'grey' }),
        star({ id: 's-6', scale: 4.5 }),
        star({ id: 's-7', scale: 0.25 }),
        star({ id: 's-8', halo: true }),
        star({ id: 's-9', behind: { from: 1 } }),
      ];
      expect(withAnnotations(newer)).toEqual(
        newer.map((entry) => ({ id: entry.id, unknown: entry }))
      );
      // Written back as it came.
      const written = throughJson(writeDiagram(sampleDiagram()));
      written.steps[0].annotations = newer;
      expect(
        throughJson(writeDiagram(readDiagram(written)!.document)).steps[0].annotations
      ).toEqual(newer);
    });

    it('drops one whose scale is no positive number, or whose fill is no word', () => {
      const damaged = [
        star({ scale: 0 }),
        star({ id: 's-10', scale: -1 }),
        star({ id: 's-11', scale: '2' }),
        star({ id: 's-12', fill: 1 }),
      ];
      expect(withAnnotations(damaged)).toEqual([]);
    });

    it('is kept, verbatim and undrawn, by a build that knows none: as any kind it has no name for', () => {
      // What a build before Revision 3 does: its reader names no such kind (`spiral-arrow` stands for it).
      const older = star({ kind: 'spiral-arrow', fill: 'black', angle: 20, scale: 2 });
      expect(withAnnotations([older])).toEqual([{ id: 's-1', unknown: older }]);
      const written = throughJson(writeDiagram(sampleDiagram()));
      written.steps[0].annotations = [older];
      expect(
        throughJson(writeDiagram(readDiagram(written)!.document)).steps[0].annotations
      ).toEqual([older]);
    });
  });

  describe('an eye (Revision 3)', () => {
    const eye = (more: Record<string, unknown> = {}) => ({
      id: 'e-1',
      kind: 'eye',
      from: [0.4, 0.6],
      to: [0.4, 0.6],
      ...more,
    });

    it('round-trips its centre, the way it looks and its scale — looking right, at its print size, when unsaid', () => {
      const full = eye({ id: 'e-2', angle: 217.25, scale: 1.75 });
      const read = withAnnotations([eye(), full]);
      expect(read).toEqual([eye(), full]);
      const document = { ...sampleDiagram() };
      document.steps = [{ ...stepsIn(document)[0]!, annotations: read }, stepsIn(document)[1]!];
      const written = stepsIn(throughJson(writeDiagram(document)))[0].annotations;
      expect(written).toEqual([eye(), full]);
      expect(Object.keys(written[0]).sort()).toEqual(['from', 'id', 'kind', 'to']);
    });

    it('reads its `to` as its centre, whatever is written there: the way it looks is its angle', () => {
      expect(withAnnotations([eye({ to: [0.9, 0.1] })])).toEqual([eye()]);
    });

    it('reads the way it looks within [0, 360), and drops one that is no number alone, keeping the eye', () => {
      expect(withAnnotations([eye({ angle: -90 }), eye({ id: 'e-3', angle: 540 })])).toEqual([
        eye({ angle: 270 }),
        eye({ id: 'e-3', angle: 180 }),
      ]);
      expect(withAnnotations([eye({ angle: 'left' }), eye({ id: 'e-4', angle: null })])).toEqual([
        eye(),
        eye({ id: 'e-4' }),
      ]);
    });

    it('carries what a newer build might write: a scale past half to four times, a fill or a field it has no name for', () => {
      const newer = [
        eye({ id: 'e-5', scale: 4.5 }),
        eye({ id: 'e-6', scale: 0.25 }),
        eye({ id: 'e-7', fill: 'black' }),
        eye({ id: 'e-8', arrow: true }),
      ];
      expect(withAnnotations(newer)).toEqual(
        newer.map((entry) => ({ id: entry.id, unknown: entry }))
      );
      const written = throughJson(writeDiagram(sampleDiagram()));
      written.steps[0].annotations = newer;
      expect(
        throughJson(writeDiagram(readDiagram(written)!.document)).steps[0].annotations
      ).toEqual(newer);
    });

    it('drops one whose scale is no positive number, or whose centre does not read', () => {
      const damaged = [
        eye({ scale: 0 }),
        eye({ id: 'e-9', scale: -2 }),
        eye({ id: 'e-10', scale: '2' }),
        eye({ id: 'e-11', from: [0.4] }),
      ];
      expect(withAnnotations(damaged)).toEqual([]);
    });

    it('is kept, verbatim and undrawn, by a build that knows none: as any kind it has no name for', () => {
      // What a build before Revision 3 does: its reader names no such kind (`spiral-arrow` stands for it).
      const older = eye({ kind: 'spiral-arrow', angle: 180, scale: 2 });
      expect(withAnnotations([older])).toEqual([{ id: 'e-1', unknown: older }]);
      const written = throughJson(writeDiagram(sampleDiagram()));
      written.steps[0].annotations = [older];
      expect(
        throughJson(writeDiagram(readDiagram(written)!.document)).steps[0].annotations
      ).toEqual([older]);
    });
  });

  describe('an oval and a rectangle (Revision 3)', () => {
    const shape = (kind: 'oval' | 'rectangle', more: Record<string, unknown> = {}) => ({
      id: `${kind}-1`,
      kind,
      from: [0.4, 0.6],
      to: [0.4, 0.6],
      size: [0.3, 0.45],
      ...more,
    });

    it('round-trips its centre, its size and its turn — upright when unsaid — each kind its own', () => {
      const shapes = [
        shape('oval'),
        shape('rectangle', { id: 'r-2', angle: 37.5 }),
        shape('oval', { id: 'o-3', size: [2, 0.015] }),
      ];
      const read = withAnnotations(shapes);
      expect(read).toEqual(shapes);
      const document = { ...sampleDiagram() };
      document.steps = [{ ...stepsIn(document)[0]!, annotations: read }, stepsIn(document)[1]!];
      const written = stepsIn(throughJson(writeDiagram(document)))[0].annotations;
      expect(written).toEqual(shapes);
      expect(Object.keys(written[0]).sort()).toEqual(['from', 'id', 'kind', 'size', 'to']);
    });

    it('reads its `to` as its centre, whatever is written there', () => {
      expect(withAnnotations([shape('rectangle', { to: [0.9, 0.1] })])).toEqual([
        shape('rectangle'),
      ]);
    });

    it('reads its turn within [0, 180), a half turn drawing it the same, and drops one that is no number alone', () => {
      expect(
        withAnnotations([
          shape('oval', { angle: -30 }),
          shape('rectangle', { id: 'r-4', angle: 200 }),
        ])
      ).toEqual([shape('oval', { angle: 150 }), shape('rectangle', { id: 'r-4', angle: 20 })]);
      expect(
        withAnnotations([shape('oval', { angle: 'level' }), shape('rectangle', { angle: null })])
      ).toEqual([shape('oval'), shape('rectangle')]);
    });

    it('drops one with no size, or a size that is not two positive numbers, or whose centre does not read', () => {
      const { size: _none, ...unsized } = shape('oval');
      const damaged = [
        unsized,
        shape('rectangle', { size: [0.3] }),
        shape('oval', { id: 'o-5', size: [0.3, -0.1] }),
        shape('rectangle', { id: 'r-6', size: '0.3' }),
        shape('oval', { id: 'o-7', from: [0.4] }),
      ];
      expect(withAnnotations(damaged)).toEqual([]);
    });

    it('carries what a newer build might write: a side past a slip to twice the frame, a fill, a field it has no name for', () => {
      const newer = [
        shape('oval', { id: 'o-8', size: [2.5, 0.3] }),
        shape('rectangle', { id: 'r-9', size: [0.3, 0.01] }),
        shape('rectangle', { id: 'r-10', fill: 'white' }),
        shape('oval', { id: 'o-11', radius: 0.2 }),
      ];
      expect(withAnnotations(newer)).toEqual(
        newer.map((entry) => ({ id: entry.id, unknown: entry }))
      );
      const written = throughJson(writeDiagram(sampleDiagram()));
      written.steps[0].annotations = newer;
      expect(
        throughJson(writeDiagram(readDiagram(written)!.document)).steps[0].annotations
      ).toEqual(newer);
    });

    it('is kept, verbatim and undrawn, by a build that knows neither: as any kind it has no name for', () => {
      const older = shape('oval', { kind: 'spiral-arrow', angle: 30 });
      expect(withAnnotations([older])).toEqual([{ id: 'oval-1', unknown: older }]);
      const written = throughJson(writeDiagram(sampleDiagram()));
      written.steps[0].annotations = [older];
      expect(
        throughJson(writeDiagram(readDiagram(written)!.document)).steps[0].annotations
      ).toEqual([older]);
    });
  });

  describe('a shade', () => {
    const shade = (more: Record<string, unknown> = {}) => ({
      id: 'shade-1',
      kind: 'shade',
      from: [0.2, 0.3],
      to: [0.2, 0.3],
      points: [
        [0.2, 0.3],
        [0.6, 0.25],
        [0.5, 0.7],
      ],
      ...more,
    });

    it('round-trips its corners, in order, and its colour — Auto when unsaid', () => {
      const shades = [
        shade(),
        shade({ id: 'shade-2', color: '#c0d8ff' }),
        shade({
          id: 'shade-3',
          from: [-0.2, 1.1],
          to: [-0.2, 1.1],
          points: [
            [-0.2, 1.1],
            [0.123456789, 0.5],
            [1.2, 0.9],
            [0.7, 1.15],
          ],
        }),
      ];
      const read = withAnnotations(shades);
      expect(read).toEqual(shades);
      const document = { ...sampleDiagram() };
      document.steps = [{ ...stepsIn(document)[0]!, annotations: read }, stepsIn(document)[1]!];
      const written = stepsIn(throughJson(writeDiagram(document)))[0].annotations;
      expect(written).toEqual(shades);
      expect(Object.keys(written[0]).sort()).toEqual(['from', 'id', 'kind', 'points', 'to']);
    });

    it('reads its `to` as its first corner, whatever is written there', () => {
      expect(withAnnotations([shade({ to: [0.9, 0.1] })])).toEqual([shade()]);
    });

    it('drops one with fewer than three corners, a corner or a colour that does not read, or a first corner off its `from`', () => {
      const { points: _none, ...cornerless } = shade({ id: 'shade-8' });
      const damaged = [
        shade({
          points: [
            [0.2, 0.3],
            [0.6, 0.25],
          ],
        }),
        shade({ id: 'shade-4', points: [[0.2, 0.3], [0.6], [0.5, 0.7]] }),
        shade({ id: 'shade-5', points: 'round' }),
        shade({ id: 'shade-6', from: [0.4, 0.4], to: [0.4, 0.4] }),
        shade({ id: 'shade-7', color: 7 }),
        cornerless,
      ];
      expect(withAnnotations(damaged)).toEqual([]);
    });

    it('carries what a newer build might write: more corners than it lays, a corner past its reach, a field it has no name for', () => {
      const many = Array.from({ length: 65 }, (_, index) => [
        0.5 + 0.4 * Math.cos((index / 65) * 2 * Math.PI),
        0.5 + 0.4 * Math.sin((index / 65) * 2 * Math.PI),
      ]);
      const newer = [
        shade({ id: 'shade-9', from: many[0], to: many[0], points: many }),
        shade({
          id: 'shade-10',
          points: [
            [0.2, 0.3],
            [9, 0.25],
            [0.5, 0.7],
          ],
        }),
        shade({ id: 'shade-11', pattern: 'hatched' }),
        shade({ id: 'shade-12', color: 'grey' }),
      ];
      expect(withAnnotations(newer)).toEqual(
        newer.map((entry) => ({ id: entry.id, unknown: entry }))
      );
      const written = throughJson(writeDiagram(sampleDiagram()));
      written.steps[0].annotations = newer;
      expect(
        throughJson(writeDiagram(readDiagram(written)!.document)).steps[0].annotations
      ).toEqual(newer);
    });

    it('is kept, verbatim and undrawn, by a build that knows none: as any kind it has no name for', () => {
      const older = shade({ kind: 'spiral-arrow' });
      expect(withAnnotations([older])).toEqual([{ id: 'shade-1', unknown: older }]);
    });
  });

  describe('a close-up (15f)', () => {
    const closeUp = (more: Record<string, unknown> = {}) => ({
      id: 'z-1',
      kind: 'close-up',
      from: [0.5, 0.3],
      to: [1.21, 0.3],
      radius: 0.08,
      scale: 2,
      ...more,
    });

    it('round-trips its centres, its area and its scale — exactly, an unsaid scale unsaid', () => {
      const { scale: _unsaid, ...twice } = closeUp({ id: 'z-2' });
      const odd = closeUp({ id: 'z-3', radius: 0.0712345678, scale: 2.345 });
      const read = withAnnotations([closeUp(), twice, odd]);
      expect(read).toEqual([closeUp(), twice, odd]);
      const document = { ...sampleDiagram() };
      document.steps = [{ ...stepsIn(document)[0]!, annotations: read }, stepsIn(document)[1]!];
      expect(stepsIn(throughJson(writeDiagram(document)))[0].annotations).toEqual([
        closeUp(),
        twice,
        odd,
      ]);
    });

    it('carries what a newer build might write: an area or a scale past this build’s, a field it has no name for', () => {
      const newer = [
        closeUp({ id: 'n-1', radius: 1.5 }),
        closeUp({ id: 'n-2', radius: 0.001 }),
        closeUp({ id: 'n-3', scale: 8 }),
        closeUp({ id: 'n-4', scale: 1.1 }),
        closeUp({ id: 'n-5', shape: 'square' }),
        closeUp({ id: 'n-6', to: [4.5, 0.3] }),
      ];
      expect(withAnnotations(newer)).toEqual(
        newer.map((entry) => ({ id: entry.id, unknown: entry }))
      );
    });

    it('drops one with no area, or an area or a scale that is no size', () => {
      const damaged = [
        closeUp({ radius: undefined }),
        closeUp({ id: 'd-2', radius: 0 }),
        closeUp({ id: 'd-3', radius: '0.1' }),
        closeUp({ id: 'd-4', scale: -2 }),
        closeUp({ id: 'd-5', scale: 'twice' }),
        closeUp({ id: 'd-6', to: undefined }),
      ];
      expect(withAnnotations(damaged)).toEqual([]);
    });
  });
});

describe('an enlarge area in the file (Revision 2)', () => {
  const area = (more: Record<string, unknown> = {}) => ({
    id: 'z-1',
    kind: 'zoom',
    from: [0.4, 0.3],
    to: [0.4, 0.3],
    radius: 0.15,
    ...more,
  });
  const rounded = (more: Record<string, unknown> = {}) => {
    const { radius: _circle, ...rest } = area({ id: 'z-2', size: [0.3, 0.2], ...more });
    return rest;
  };
  function withAnnotations(annotations: unknown[]) {
    const written = throughJson(writeDiagram(sampleDiagram()));
    written.steps[0].annotations = annotations;
    return stepsIn(readDiagram(written)!.document)[0]!.annotations;
  }
  const writtenBack = (annotations: unknown[]) => {
    const document = { ...sampleDiagram() };
    document.steps = [
      { ...stepsIn(document)[0]!, annotations: withAnnotations(annotations) },
      stepsIn(document)[1]!,
    ];
    return stepsIn(throughJson(writeDiagram(document)))[0].annotations;
  };

  it('round-trips a circle and a rounded rectangle, every field when said and nothing for what is not', () => {
    const full = rounded({
      id: 'z-3',
      angle: 37.5,
      scale: 2.25,
      edge: 'cut',
      anchor: [12.5, -40.125],
    });
    const all = [area(), rounded(), full, area({ id: 'z-4', edge: 'whole', scale: 6 })];
    expect(withAnnotations(all)).toEqual(all);
    expect(writtenBack(all)).toEqual(all);
    expect(Object.keys(writtenBack([area()])[0]).sort()).toEqual([
      'from',
      'id',
      'kind',
      'radius',
      'to',
    ]);
  });

  it('carries what a newer build might write: a size, a radius or a Size past this build’s, an edge or a field it has no name for', () => {
    const newer = [
      rounded({ id: 'n-1', size: [2.5, 0.2] }),
      area({ id: 'n-2', radius: 1.5 }),
      area({ id: 'n-3', scale: 7 }),
      area({ id: 'n-4', edge: 'feathered' }),
      area({ id: 'n-5', glow: true }),
      area({ id: 'n-6', from: [4.5, 0.3] }),
    ];
    expect(withAnnotations(newer)).toEqual(
      newer.map((entry) => ({ id: entry.id, unknown: entry }))
    );
    expect(writtenBack(newer)).toEqual(newer);
  });

  it('drops one with both a radius and a size, or neither, or a size that is not two sizes', () => {
    const damaged = [
      area({ size: [0.3, 0.3] }),
      area({ id: 'd-2', radius: undefined }),
      rounded({ id: 'd-3', size: [0, 0.2] }),
      rounded({ id: 'd-4', size: [0.3] }),
      area({ id: 'd-5', radius: '0.1' }),
    ];
    expect(withAnnotations(damaged)).toEqual([]);
  });

  it('drops alone a turn, a Size, an edge or an anchor that does not read, and keeps the area', () => {
    const read = withAnnotations([
      rounded({ angle: 'askew', scale: -2, edge: 3, anchor: [1] }),
      area({ id: 'z-5', anchor: ['a', 2] }),
    ]);
    expect(read).toEqual([rounded(), area({ id: 'z-5' })]);
  });

  it('is kept, verbatim and undrawn, by a build that knows none: as any kind it has no name for', () => {
    const older = rounded({ kind: 'spiral-arrow', angle: 12, edge: 'cut', anchor: [1, 2] });
    expect(withAnnotations([older])).toEqual([{ id: 'z-2', unknown: older }]);
    expect(writtenBack([older])).toEqual([older]);
  });
});

describe('an x-ray in the file (Revision 3, 18e)', () => {
  const xray = (more: Record<string, unknown> = {}) => ({
    id: 'x-1',
    kind: 'x-ray',
    from: [0.4, 0.3],
    to: [0.4, 0.3],
    radius: 0.15,
    depth: 2,
    ...more,
  });
  function withAnnotations(annotations: unknown[]) {
    const written = throughJson(writeDiagram(sampleDiagram()));
    written.steps[0].annotations = annotations;
    return stepsIn(readDiagram(written)!.document)[0]!.annotations;
  }
  const writtenBack = (annotations: unknown[]) => {
    const document = { ...sampleDiagram() };
    document.steps = [
      { ...stepsIn(document)[0]!, annotations: withAnnotations(annotations) },
      stepsIn(document)[1]!,
    ];
    return stepsIn(throughJson(writeDiagram(document)))[0].annotations;
  };

  it('round-trips its window, its depth — always written, with no upper bound — and a picked anchor on the paper', () => {
    const all = [
      xray(),
      xray({ id: 'x-2', depth: 1, anchor: [12.5, -40.125] }),
      xray({ id: 'x-3', depth: 40, radius: 1 }),
    ];
    expect(withAnnotations(all)).toEqual(all);
    expect(writtenBack(all)).toEqual(all);
    expect(Object.keys(writtenBack([xray()])[0]).sort()).toEqual([
      'depth',
      'from',
      'id',
      'kind',
      'radius',
      'to',
    ]);
  });

  it('reads its `to` as its centre, whatever is written there', () => {
    expect(withAnnotations([xray({ to: [0.9, 0.1] })])).toEqual([xray()]);
  });

  it('drops one with no depth, a depth under one or not whole, or a window with no radius', () => {
    const { depth: _unsaid, ...undeep } = xray();
    const damaged = [
      undeep,
      xray({ id: 'd-2', depth: 0 }),
      xray({ id: 'd-3', depth: 1.5 }),
      xray({ id: 'd-4', depth: '2' }),
      xray({ id: 'd-5', radius: undefined }),
      xray({ id: 'd-6', radius: 0 }),
    ];
    expect(withAnnotations(damaged)).toEqual([]);
  });

  it('drops alone an anchor that does not read, and keeps the x-ray counted at its centre', () => {
    expect(withAnnotations([xray({ anchor: [1] }), xray({ id: 'x-4', anchor: ['a', 2] })])).toEqual(
      [xray(), xray({ id: 'x-4' })]
    );
  });

  it('carries what a newer build might write: a window past this build’s range, a shape, a field it has no name for', () => {
    const newer = [
      xray({ id: 'n-1', radius: 1.5 }),
      xray({ id: 'n-2', size: [0.3, 0.2] }),
      xray({ id: 'n-3', creases: true }),
      xray({ id: 'n-4', from: [4.5, 0.3] }),
    ];
    expect(withAnnotations(newer)).toEqual(
      newer.map((entry) => ({ id: entry.id, unknown: entry }))
    );
    expect(writtenBack(newer)).toEqual(newer);
  });

  it('is kept, verbatim and undrawn, by a build that knows none: as any kind it has no name for', () => {
    const older = xray({ kind: 'spiral-arrow', anchor: [1, 2] });
    expect(withAnnotations([older])).toEqual([{ id: 'x-1', unknown: older }]);
    expect(writtenBack([older])).toEqual([older]);
  });
});

describe('an enlarged step in the file (Revision 2)', () => {
  const zoom = (more: Record<string, unknown> = {}) => ({
    from: 'annotation-9',
    shape: 'circle',
    frame: { centre: [0.5, 0.4], radius: 0.2 },
    imprint: { centre: [12.5, -8.25], radius: 30.5, on: [40.25, 60.5] },
    ...more,
  });
  function withZoom(value: unknown, step = 1) {
    const written = throughJson(writeDiagram(linkedDiagram()));
    // Its marks drawn on its picture, as an enlarged step's are, in its window.
    written.steps[step].annotatedPictureKey = written.steps[step].picture.key;
    written.steps[step].zoom = value;
    const read = readDiagram(written)!;
    return { written, read, step: stepsIn(read.document)[step]! };
  }

  it('round-trips its provenance, shape, frame, imprint, Size and Edge, every optional field only when said', () => {
    for (const value of [
      zoom(),
      zoom({
        shape: 'rounded',
        frame: { centre: [0.5, 0.4], size: [0.4, 0.2], angle: 30 },
        imprint: undefined,
        scale: 1.5,
        edge: 'cut',
      }),
      zoom({ imprint: { centre: [1, 2], radius: 3, on: [4, 5], picked: true } }),
      zoom({ frame: undefined }),
    ]) {
      const { written, read, step } = withZoom(JSON.parse(JSON.stringify(value)));
      expect(step.unknown).toBeUndefined();
      expect(step.zoom).toEqual(JSON.parse(JSON.stringify(value)));
      expect(JSON.stringify(throughJson(writeDiagram(read.document)))).toBe(
        JSON.stringify(written)
      );
    }
  });

  it('writes none for a step that is not enlarged', () => {
    const written = throughJson(writeDiagram(linkedDiagram()));
    expect(written.steps.every((step: Record<string, unknown>) => !('zoom' in step))).toBe(true);
  });

  it.each([
    ['a field it has no name for', zoom({ depth: 2 })],
    ['a shape it has no name for', zoom({ shape: 'hexagon' })],
    ['an edge it has no name for', zoom({ edge: 'feathered' })],
    ['a Size past its range', zoom({ scale: 8 })],
    [
      'a field of its frame it has no name for',
      zoom({ frame: { centre: [0.5, 0.4], radius: 0.2, blur: 1 } }),
    ],
    ['a frame past reach', zoom({ frame: { centre: [5, 0.4], radius: 0.2 } })],
    [
      'a field of its imprint it has no name for',
      zoom({ imprint: { centre: [1, 2], radius: 3, on: [4, 5], face: 3 } }),
    ],
  ])('locks a step whose zoom has %s, and writes it back byte for byte', (_label, value) => {
    const { written, read, step } = withZoom(value);
    expect(step.unknown).toBeDefined();
    expect(JSON.stringify(writeDiagram(read.document))).toBe(JSON.stringify(written));
  });

  it.each([
    ['no provenance', zoom({ from: '' })],
    ['no shape', zoom({ shape: 7 })],
    [
      'a frame of both a radius and a size',
      zoom({ frame: { centre: [0.5, 0.4], radius: 0.2, size: [1, 1] } }),
    ],
    ['a frame of neither', zoom({ frame: { centre: [0.5, 0.4] } })],
    ['a frame not of its shape', zoom({ shape: 'rounded' })],
    ['an imprint with no paper point', zoom({ imprint: { centre: [1, 2], radius: 3 } })],
    [
      'a picked flag that is not true',
      zoom({ imprint: { centre: [1, 2], radius: 3, on: [4, 5], picked: 'yes' } }),
    ],
    ['a Size that is no size', zoom({ scale: 'twice' })],
    ['a zoom that is no record', 'enlarged'],
  ])(
    'drops a zoom with %s, and leaves the marks drawn in its window out of step',
    (_label, value) => {
      const { step } = withZoom(value);
      expect(step.unknown).toBeUndefined();
      expect(step.zoom).toBeUndefined();
      expect(step.annotatedPictureKey).toBeNull();
      // Read with a zoom that reads, the same marks are in step.
      expect(withZoom(zoom()).step.annotatedPictureKey).not.toBeNull();
      expect(step.picture).not.toBeNull();
    }
  );

  describe('the area it was captured from, as it was (review fix 4)', () => {
    const AREA_WAS = { stepId: 'step-area', outline: { centre: [0.25, 0.75], radius: 0.1 } };

    it('round-trips the area’s step, its outline — a circle’s or a turned rectangle’s — a picked anchor, Size and Edge, each only when said', () => {
      for (const areaWas of [
        AREA_WAS,
        {
          stepId: 'step-area',
          outline: { centre: [0.5, 0.5], size: [0.3, 0.2], angle: 15 },
          anchor: [40.25, 60.5],
        },
        // The Size and Edge the capture copied (review of review fix 4).
        { ...AREA_WAS, scale: 2.5, edge: 'whole' },
      ]) {
        const value = zoom({ areaWas });
        const { written, read, step } = withZoom(JSON.parse(JSON.stringify(value)));
        expect(step.unknown).toBeUndefined();
        expect(step.zoom!.areaWas).toEqual(areaWas);
        expect(JSON.stringify(throughJson(writeDiagram(read.document)))).toBe(
          JSON.stringify(written)
        );
      }
    });

    it('is unsaid in a file from before it, and written so: the step is not known to be out of date until its area is edited', () => {
      const { written, step } = withZoom(zoom());
      expect(step.zoom!.areaWas).toBeUndefined();
      expect(
        JSON.stringify(throughJson(writeDiagram(readDiagram(written)!.document)))
      ).not.toContain('areaWas');
    });

    it.each([
      ['no step', { ...AREA_WAS, stepId: '' }],
      ['an outline that does not read', { ...AREA_WAS, outline: { centre: [0.5, 0.5] } }],
      ['an anchor that is no point', { ...AREA_WAS, anchor: ['a', 2] }],
      ['a Size that is no number', { ...AREA_WAS, scale: 'big' }],
      ['an Edge that is no word', { ...AREA_WAS, edge: 3 }],
      ['a record that is no record', 'moved'],
    ])(
      'drops a record with %s alone, keeping the frame: the step is not known to be out of date',
      (_label, areaWas) => {
        const { step } = withZoom(zoom({ areaWas }));
        expect(step.unknown).toBeUndefined();
        expect(step.zoom).toEqual(zoom());
        expect(step.annotatedPictureKey).not.toBeNull();
      }
    );

    it.each([
      ['a field it has no name for', { ...AREA_WAS, size: 2 }],
      ['an outline past reach', { ...AREA_WAS, outline: { centre: [5, 0.5], radius: 0.1 } }],
      ['a Size past reach', { ...AREA_WAS, scale: 40 }],
      ['an Edge it has no name for', { ...AREA_WAS, edge: 'dashed' }],
    ])(
      'locks a step whose record has %s, as its zoom’s own fields do, and writes it back byte for byte',
      (_label, areaWas) => {
        const { written, read, step } = withZoom(zoom({ areaWas }));
        expect(step.unknown).toBeDefined();
        expect(JSON.stringify(writeDiagram(read.document))).toBe(JSON.stringify(written));
      }
    );
  });

  it('is kept, locked and verbatim, by a build that reads no zoom: as any step field it has no name for', () => {
    // A build before enlarged steps knows no `zoom` key (`STEP_KEYS`): `hologram` stands for it here.
    const { written, read, step } = withZoom(undefined);
    written.steps[1].hologram = zoom();
    const older = readDiagram(written)!;
    expect(stepsIn(older.document)[1]!.unknown).toEqual(written.steps[1]);
    expect(JSON.stringify(writeDiagram(older.document))).toBe(JSON.stringify(written));
    expect(step.zoom).toBeUndefined();
    expect(read.readOnly).toBe(false);
  });
});

describe('a step placed by hand in the file (page overrides)', () => {
  const PLACED = {
    frame: [3.5, -2],
    number: [1, 0],
    picture: [0, 4.2],
    text: [-1.5, 2],
    scale: { mmPerUnit: 0.25 },
  };
  function withPlace(value: unknown, step = 1) {
    const written = throughJson(writeDiagram(linkedDiagram()));
    written.steps[step].place = value;
    const read = readDiagram(written)!;
    return { written, read, step: stepsIn(read.document)[step]! };
  }

  it('round-trips every field, each only when said, byte for byte', () => {
    for (const value of [
      PLACED,
      { scale: { frameMm: 52.5 } },
      { text: [0, 3] },
      { frame: [-4, 0], picture: [1, 1] },
    ]) {
      const { written, read, step } = withPlace(value);
      expect(read.readOnly).toBe(false);
      expect(step.unknown).toBeUndefined();
      expect(step.placeNewer).toBeUndefined();
      expect(step.place).toEqual(value);
      expect(JSON.stringify(throughJson(writeDiagram(read.document)))).toBe(
        JSON.stringify(written)
      );
    }
  });

  it('writes none for a step placed by no one, or whose placement comes to nothing', () => {
    const written = throughJson(writeDiagram(linkedDiagram()));
    expect(written.steps.every((step: Record<string, unknown>) => !('place' in step))).toBe(true);
    const document = linkedDiagram();
    const steps = document.steps.map((entry, index) =>
      index === 1 ? { ...entry, place: { frame: [0, 0], text: [0.01, -0.04] } } : entry
    );
    expect(
      'place' in throughJson(writeDiagram({ ...document, steps } as typeof document)).steps[1]
    ).toBe(false);
  });

  it('keeps an offset to a tenth of a mm, and one under 0.05 mm both ways as none', () => {
    const { step } = withPlace({ frame: [1.234, -0.26], number: [0.04, -0.049], text: [0.06, 0] });
    expect(step.place).toEqual({ frame: [1.2, -0.3], text: [0.1, 0] });
    const document = linkedDiagram();
    const steps = document.steps.map((entry, index) =>
      index === 1 ? { ...entry, place: { picture: [2.449, 0.0000001] } } : entry
    );
    expect(
      throughJson(writeDiagram({ ...document, steps } as typeof document)).steps[1].place
    ).toEqual({ picture: [2.4, 0] });
  });

  it('round-trips a caption’s pinned width, alone or with the rest, byte for byte', () => {
    for (const value of [
      { textWidth: 62.5 },
      { text: [-3, 0], textWidth: 40 },
      { ...PLACED, textWidth: 28.1 },
    ]) {
      const { written, read, step } = withPlace(value);
      expect(step.placeNewer).toBeUndefined();
      expect(step.place).toEqual(value);
      expect(JSON.stringify(throughJson(writeDiagram(read.document)))).toBe(
        JSON.stringify(written)
      );
    }
    // Kept to a tenth of a mm, as an offset is.
    expect(withPlace({ textWidth: 37.25 }).step.place).toEqual({ textWidth: 37.3 });
  });

  it.each([
    ['of no width', 0],
    ['under a twentieth of a mm', 0.04],
    ['below zero', -12],
    ['that is no number', '40mm'],
    ['that is null', null],
  ] as const)(
    'drops a caption width %s alone, and keeps the rest of the placement',
    (_label, textWidth) => {
      const { step } = withPlace({ ...PLACED, textWidth });
      expect(step.place).toEqual(PLACED);
      expect(step.placeNewer).toBeUndefined();
      expect(withPlace({ textWidth }).step.place).toBeUndefined();
    }
  );

  it.each([
    ['an offset that is not two numbers', { ...PLACED, frame: [1, 2, 3] }, 'frame'],
    ['an offset that is not finite', { ...PLACED, text: [Number.MAX_VALUE * 10, 1] }, 'text'],
    ['a pin of no size', { ...PLACED, scale: { mmPerUnit: 0 } }, 'scale'],
    ['a pin of both measures', { ...PLACED, scale: { mmPerUnit: 1, frameMm: 40 } }, 'scale'],
    ['a pin that is no record', { ...PLACED, scale: 40 }, 'scale'],
  ] as const)('drops %s alone, and keeps the rest of the placement', (_label, value, dropped) => {
    const { step } = withPlace(value);
    const { [dropped]: _gone, ...rest } = PLACED;
    expect(step.place).toEqual(rest);
    expect(step.placeNewer).toBeUndefined();
    expect(step.picture).not.toBeNull();
  });

  it('reads a placement that is no record, or one left with nothing, as none', () => {
    for (const value of ['moved', [1, 2], null, {}, { frame: 'left' }]) {
      const { step } = withPlace(value);
      expect(step.place).toBeUndefined();
      expect(step.placeNewer).toBeUndefined();
      expect(step.unknown).toBeUndefined();
    }
  });

  it.each([
    ['a field it has no name for', { ...PLACED, rotate: 15 }],
    ['a field of its pin it has no name for', { ...PLACED, scale: { printedMm: 40 } }],
  ])(
    'carries a placement with %s whole, written back byte for byte and never applied, the step still editable',
    (_label, value) => {
      const { written, read, step } = withPlace(value);
      expect(step.unknown).toBeUndefined();
      expect(step.place).toBeUndefined();
      expect(step.placeNewer).toEqual(value);
      expect(read.readOnly).toBe(false);
      expect(JSON.stringify(writeDiagram(read.document))).toBe(JSON.stringify(written));
      // Never applied: the layout is not given it.
      expect(diagramLayoutSteps(read.document).every((each) => each.place === undefined)).toBe(
        true
      );
      // Placed by this build, it is.
      expect(diagramLayoutSteps(withPlace(PLACED).read.document)[1]!.place).toEqual(PLACED);
    }
  );

  it('leaves a newer build’s step as it came, placement and all: never read, never applied', () => {
    const { written } = withPlace(PLACED);
    written.steps[1].hologram = 3;
    const read = readDiagram(written)!;
    const step = stepsIn(read.document)[1]!;
    expect(step.unknown).toEqual(written.steps[1]);
    expect(step.place).toBeUndefined();
    expect(diagramLayoutSteps(read.document)[1]!.place).toBeUndefined();
    expect(JSON.stringify(writeDiagram(read.document))).toBe(JSON.stringify(written));
  });

  it('is kept, locked and verbatim, by a build that reads no placement: as any step field it has no name for', () => {
    // A build before placement knows no `place` key (`STEP_KEYS`): `hologram` stands for it here, as for `zoom`.
    const { written } = withPlace(undefined);
    written.steps[1].hologram = PLACED;
    const older = readDiagram(written)!;
    expect(stepsIn(older.document)[1]!.unknown).toEqual(written.steps[1]);
    expect(JSON.stringify(writeDiagram(older.document))).toBe(JSON.stringify(written));
  });
});

describe('a page’s own count in the file (diagram-flow-pages)', () => {
  function withCount(value: unknown, step = 1) {
    const written = throughJson(writeDiagram(linkedDiagram()));
    written.steps[step].pageSteps = value;
    const read = readDiagram(written)!;
    return { written, read, step: stepsIn(read.document)[step]! };
  }

  it('round-trips a count from 1 to 30, after the page break, byte for byte', () => {
    for (const value of [1, 7, 30]) {
      const { written, read, step } = withCount(value);
      expect(read.readOnly).toBe(false);
      expect(step.unknown).toBeUndefined();
      expect(step.pageSteps).toBe(value);
      const again = throughJson(writeDiagram(read.document));
      expect(JSON.stringify(again)).toBe(JSON.stringify(written));
      const keys = Object.keys(again.steps[1]);
      expect(keys[keys.indexOf('breakBefore') + 1]).toBe('pageSteps');
    }
  });

  it('writes none for a step that starts no page of its own count, so a file without counts saves as it did', () => {
    const written = throughJson(writeDiagram(linkedDiagram()));
    expect(written.steps.every((step: Record<string, unknown>) => !('pageSteps' in step))).toBe(
      true
    );
    const counted = throughJson(
      writeDiagram(setPageStarts(linkedDiagram(), new Map([['step-3d', { pageSteps: 5 }]])))
    );
    expect(
      counted.steps
        .filter((step: Record<string, unknown>) => 'pageSteps' in step)
        .map((step: Record<string, unknown>) => [step.id, step.pageSteps])
    ).toEqual([['step-3d', 5]]);
  });

  it.each([
    ['none', 0],
    ['fewer than none', -3],
    ['a number not whole', 7.5],
    ['a word', 'seven'],
    ['no number at all', null],
    ['a list', [7]],
  ])('drops a count of %s alone, the step editable, the rest of it read', (_label, value) => {
    const { read, step } = withCount(value);
    expect(read.readOnly).toBe(false);
    expect(step.unknown).toBeUndefined();
    expect('pageSteps' in step).toBe(false);
    expect(step.picture).not.toBeNull();
    expect(throughJson(writeDiagram(read.document)).steps[1].pageSteps).toBeUndefined();
  });

  it('carries a count past the most this build lays out: the step a newer build’s, locked and verbatim, starting a page of 30', () => {
    const { written, read, step } = withCount(40);
    expect(read.readOnly).toBe(false);
    expect(step.unknown).toEqual(written.steps[1]);
    // Shown as far as this build reads it: its picture, and a page of the most it lays out.
    expect(step.picture).not.toBeNull();
    expect(step.pageSteps).toBe(30);
    expect(JSON.stringify(writeDiagram(read.document))).toBe(JSON.stringify(written));
  });

  it('is kept, locked and verbatim, by a build that reads no count: as any step field it has no name for', () => {
    // A build before counts knows no `pageSteps` key (`STEP_KEYS`): `hologram` stands for it here.
    const { written } = withCount(undefined);
    delete written.steps[1].pageSteps;
    written.steps[1].hologram = 7;
    const older = readDiagram(written)!;
    expect(stepsIn(older.document)[1]!.unknown).toEqual(written.steps[1]);
    expect(JSON.stringify(writeDiagram(older.document))).toBe(JSON.stringify(written));
  });
});

describe('a step’s own light in the file (diagram-step-light, D3)', () => {
  const LIGHT = { enabled: true, azimuth: 0, elevation: 90 };
  /** `linkedDiagram()` written, its 3D step (the third) given `value` as its light, and read back. */
  function withLight(value: unknown, step = 2) {
    const written = throughJson(writeDiagram(linkedDiagram()));
    written.steps[step].light = value;
    const read = readDiagram(written)!;
    return { written, read, step: stepsIn(read.document)[step]! };
  }

  it('writes none for a step that follows the diagram’s, so a file without lights saves as it did', () => {
    const written = throughJson(writeDiagram(linkedDiagram()));
    expect(written.steps.every((step: Record<string, unknown>) => !('light' in step))).toBe(true);
  });

  it('round-trips a light, on or off, at full strength or below, after the page break, byte for byte', () => {
    for (const value of [
      LIGHT,
      { ...LIGHT, enabled: false },
      { enabled: true, azimuth: 322.19347, elevation: -12.5, strength: 0.35 },
      { ...LIGHT, strength: 0 },
    ]) {
      const { written, read, step } = withLight(value);
      expect(read.readOnly).toBe(false);
      expect(step.unknown).toBeUndefined();
      expect(step.light).toEqual(value);
      const again = throughJson(writeDiagram(read.document));
      expect(JSON.stringify(again)).toBe(JSON.stringify(written));
      const keys = Object.keys(again.steps[2]);
      expect(keys[keys.indexOf('breakBefore') + 1]).toBe('light');
    }
  });

  it('reads full strength as a light without one, the form every light is kept in', () => {
    const { read, step } = withLight({ ...LIGHT, strength: 1 });
    expect(step.unknown).toBeUndefined();
    expect(step.light).toEqual(LIGHT);
    expect(throughJson(writeDiagram(read.document)).steps[2].light).toEqual(LIGHT);
  });

  it.each([
    ['a field it has no name for', { ...LIGHT, warmth: 0.2 }],
    ['an azimuth of a whole turn', { ...LIGHT, azimuth: 360 }],
    ['an azimuth below none', { ...LIGHT, azimuth: -1 }],
    ['an elevation past straight on', { ...LIGHT, elevation: 91 }],
    ['a strength past full', { ...LIGHT, strength: 1.5 }],
    ['a strength below none', { ...LIGHT, strength: -0.1 }],
  ])('carries a light with %s: the step a newer build’s, locked and verbatim', (_label, value) => {
    const { written, read, step } = withLight(value);
    expect(read.readOnly).toBe(false);
    expect(step.unknown).toEqual(written.steps[2]);
    // Its picture is shown, lit as that build lit it.
    expect(step.picture).not.toBeNull();
    expect(JSON.stringify(writeDiagram(read.document))).toBe(JSON.stringify(written));
  });

  it.each([
    ['a word', 'bright'],
    ['nothing', null],
    ['a list', [LIGHT]],
    ['a switch that is not one', { ...LIGHT, enabled: 'yes' }],
    ['no elevation', { enabled: true, azimuth: 0 }],
    ['an azimuth that is no number', { ...LIGHT, azimuth: null }],
    ['a strength that is no number', { ...LIGHT, strength: 'soft' }],
  ])('drops a light of %s alone: the step editable, following the diagram’s', (_label, value) => {
    const { read, step } = withLight(value);
    expect(read.readOnly).toBe(false);
    expect(step.unknown).toBeUndefined();
    expect('light' in step).toBe(false);
    expect(step.picture).not.toBeNull();
    expect(throughJson(writeDiagram(read.document)).steps[2].light).toBeUndefined();
  });

  it('keeps no light on a step whose picture cannot be drawn lit (D4)', () => {
    const written = throughJson(writeDiagram(sampleDiagram()));
    written.steps[0].light = LIGHT;
    const step = stepsIn(readDiagram(written)!.document)[0]!;
    expect(step.unknown).toBeUndefined();
    expect('light' in step).toBe(false);
  });

  it('is copied by Duplicate, and written with the copy', () => {
    const { read } = withLight(LIGHT);
    const copied = duplicateStep(read.document, 'step-3d', sequentialIds())!;
    const written = throughJson(writeDiagram(copied.document));
    expect(written.steps[3].light).toEqual(LIGHT);
  });

  it('is kept, locked and verbatim, by a build that reads no light: as any step field it has no name for (D4)', () => {
    // A build before step lights knows no `light` key (`STEP_KEYS`): `hologram` stands for it here.
    const { written } = withLight(undefined);
    delete written.steps[2].light;
    written.steps[2].hologram = LIGHT;
    const older = readDiagram(written)!;
    expect(stepsIn(older.document)[2]!.unknown).toEqual(written.steps[2]);
    expect(JSON.stringify(writeDiagram(older.document))).toBe(JSON.stringify(written));
  });
});

describe('a flat capture’s faces in the file (Revision 2)', () => {
  /** A flat step whose scene draws faces 0 and 1, and its faces as a capture keeps them. */
  function flatFaces(spread: boolean, faces: Record<string, unknown> = {}) {
    const scene = {
      bounds: { minX: 0, minY: 0, maxX: 10, maxY: 10 },
      sheet: 10,
      items: [
        {
          kind: 'face',
          face: 0,
          side: 'front',
          rings: [
            [
              [0, 0],
              [10, 0],
              [10, 10],
              [0, 10],
            ],
          ],
          shade: 1,
          hidden: false,
        },
        ...(spread
          ? [
              {
                kind: 'face',
                face: 1,
                side: 'back',
                rings: [
                  [
                    [1, 1],
                    [11, 1],
                    [11, 11],
                    [1, 11],
                  ],
                ],
                shade: 1,
                hidden: false,
              },
            ]
          : []),
      ],
    };
    const paperFaces = JSON.stringify({
      points: [
        [0, 0, 0, 0],
        [5, 0, 10, 0],
        [5, 5, 10, 10],
        [0, 5, 0, 10],
        [5, 10, 0, 0],
        [0, 10, 10, 0],
      ],
      rings: [
        [0, 1, 2, 3],
        [4, 5, 2, 3],
      ],
      levels: [0, 1],
      ...faces,
    });
    const render: DiagramCpRender = {
      mode: 'folded-flat',
      side: 'front',
      rotationDeg: 0,
      foldCase: 1,
      ...(spread ? { spread: { kind: 'depth', amount: 0.05, toward: 'down' } } : {}),
    };
    const picture = {
      ...scenePicture('scene-faces'),
      sceneJson: storedSceneJson(scene)!,
      paperFaces,
    };
    const diagram = insertSteps(
      createDiagram({ title: 'Faces' }),
      [cpStep('step-faces', render, picture)],
      0
    );
    return throughJson(writeDiagram(diagram));
  }
  const readFaces = (written: Record<string, unknown>) => {
    const read = readDiagram(written)!;
    return { read, step: stepsIn(read.document)[0]! };
  };

  it('round-trips them, as one string, byte for byte', () => {
    for (const spread of [false, true]) {
      const written = flatFaces(spread);
      expect(typeof written.steps[0].picture.paperFaces).toBe('string');
      const { read, step } = readFaces(written);
      expect(step.unknown).toBeUndefined();
      expect(step.picture).toMatchObject({ paperFaces: written.steps[0].picture.paperFaces });
      expect(JSON.stringify(throughJson(writeDiagram(read.document)))).toBe(
        JSON.stringify(written)
      );
    }
  });

  it('locks a step whose faces have a field it has no name for, and writes it back byte for byte', () => {
    const written = flatFaces(true, { held: 3 });
    const { read, step } = readFaces(written);
    expect(step.unknown).toEqual(written.steps[0]);
    expect(JSON.stringify(writeDiagram(read.document))).toBe(JSON.stringify(written));
  });

  it.each([
    ['not JSON', (picture: Record<string, unknown>) => (picture.paperFaces = '{points')],
    ['not a string', (picture: Record<string, unknown>) => (picture.paperFaces = { points: [] })],
    [
      'counts that disagree',
      (picture: Record<string, unknown>) =>
        (picture.paperFaces = flatFaces(false, { levels: [0] }).steps[0].picture.paperFaces),
    ],
    [
      'an index past the points',
      (picture: Record<string, unknown>) =>
        (picture.paperFaces = flatFaces(false, {
          rings: [
            [0, 1, 2, 3],
            [4, 5, 9],
          ],
        }).steps[0].picture.paperFaces),
    ],
    [
      'a ring of two',
      (picture: Record<string, unknown>) =>
        (picture.paperFaces = flatFaces(false, {
          rings: [
            [0, 1],
            [4, 5, 2, 3],
          ],
        }).steps[0].picture.paperFaces),
    ],
    [
      'a point of three numbers',
      (picture: Record<string, unknown>) =>
        (picture.paperFaces = flatFaces(false, {
          points: [[0, 0, 0]],
        }).steps[0].picture.paperFaces),
    ],
    [
      'a level that is no count',
      (picture: Record<string, unknown>) =>
        (picture.paperFaces = flatFaces(false, { levels: [0, -1] }).steps[0].picture.paperFaces),
    ],
    [
      'a face the scene draws that it does not list',
      (picture: Record<string, unknown>) =>
        (picture.paperFaces = flatFaces(true, {
          rings: [[0, 1, 2, 3]],
          levels: [0],
        }).steps[0].picture.paperFaces),
    ],
  ])('drops faces that are %s, and keeps the step and its picture', (_label, damage) => {
    const written = flatFaces(true);
    damage(written.steps[0].picture);
    const { step } = readFaces(written);
    expect(step.unknown).toBeUndefined();
    expect(step.picture?.kind).toBe('scene');
    expect(step.picture && 'paperFaces' in step.picture).toBe(false);
  });

  it('drops them on a spread step whose scene does not draw a face whole, corner for corner, as they list it', () => {
    const written = flatFaces(true, {
      rings: [
        [0, 1, 2, 3],
        [4, 5, 2],
      ],
    });
    const { step } = readFaces(written);
    expect(step.picture && 'paperFaces' in step.picture).toBe(false);
    // With no spread the drawn places are the unspread ones: a buried face need not be drawn.
    const plain = readFaces(
      flatFaces(false, {
        rings: [
          [0, 1, 2, 3],
          [4, 5, 2],
        ],
      })
    ).step;
    expect(plain.picture && 'paperFaces' in plain.picture).toBe(true);
  });

  it('round-trips a picture whose layers could not be spread, its faces checked as the unspread fold’s', () => {
    // A spread step whose scene draws a face in part, as an unspread fold does: kept, its layers drawn unspread.
    const written = flatFaces(true, {
      rings: [
        [0, 1, 2, 3],
        [4, 5, 2],
      ],
    });
    written.steps[0].picture.spreadFailed = true;
    const { read, step } = readFaces(written);
    expect(step.unknown).toBeUndefined();
    expect(step.picture).toMatchObject({
      spreadFailed: true,
      paperFaces: written.steps[0].picture.paperFaces,
    });
    expect(JSON.stringify(throughJson(writeDiagram(read.document)))).toBe(JSON.stringify(written));
    // Anything but true says nothing, and is not written back.
    written.steps[0].picture.spreadFailed = 'yes';
    const damaged = readFaces(written).step;
    expect(damaged.unknown).toBeUndefined();
    expect(damaged.picture && 'spreadFailed' in damaged.picture).toBe(false);
  });

  it('checks them against the scene as the load read it, with no second parse of the scene', () => {
    const written = flatFaces(true);
    const sceneJson = written.steps[0].picture.sceneJson as string;
    const parse = vi.spyOn(JSON, 'parse');
    try {
      const { step } = readFaces(written);
      expect(step.picture && 'paperFaces' in step.picture).toBe(true);
      expect(parse.mock.calls.filter(([text]) => text === sceneJson)).toHaveLength(1);
    } finally {
      parse.mockRestore();
    }
  });

  it('keeps them only on a flat fold’s scene', () => {
    const written = flatFaces(false);
    written.steps[0].source.render = { mode: 'crease-pattern', rotationDeg: 0 };
    const { step } = readFaces(written);
    expect(step.picture && 'paperFaces' in step.picture).toBe(false);
  });
});

describe('uploaded pictures in the file', () => {
  it('round-trips the raster capture frame and rejects malformed frames', () => {
    const { document } = uploadDiagram();
    const written = throughJson(writeDiagram(document));
    written.steps[1].picture.sceneFrame = [-10, 20, 100, 80];
    const loaded = readDiagram(written)!;
    expect(loaded.document.steps[1]).toMatchObject({ picture: { sceneFrame: [-10, 20, 100, 80] } });
    expect(throughJson(writeDiagram(loaded.document)).steps[1].picture.sceneFrame).toEqual([
      -10, 20, 100, 80,
    ]);
    // A bitmap of a fold whose layers could not be spread says so, as a scene does.
    written.steps[1].picture.spreadFailed = true;
    expect(readDiagram(written)!.document.steps[1]).toMatchObject({
      picture: { spreadFailed: true },
    });
    delete written.steps[1].picture.spreadFailed;
    for (const frame of [
      [0, 0, -1, 1],
      [0, 0, 1, 0],
      [0, 0, 1],
      [0, NaN, 1, 1],
      [0, 0, 1, 1, 1],
    ]) {
      written.steps[1].picture.sceneFrame = frame;
      expect(readDiagram(written)!.document.steps[1]).toMatchObject({ picture: null });
    }
  });

  it('round-trips upload steps and their assets unchanged', () => {
    const { document } = uploadDiagram();
    const read = readDiagram(throughJson(writeDiagram(document)))!;
    expect(read.readOnly).toBe(false);
    expect(read.document).toEqual(document);
    // And again: what a load writes is what it read.
    expect(throughJson(writeDiagram(read.document))).toEqual(throughJson(writeDiagram(document)));
  });

  it('sanitizes an SVG again on the way in, so a hand-edited file is held to the rules', () => {
    const { document } = uploadDiagram();
    const written = throughJson(writeDiagram(document));
    written.assets['asset-a'].svg = written.assets['asset-a'].svg.replace(
      '</svg>',
      '<script>alert(1)</script><rect width="5" height="5" onclick="alert(2)"/></svg>'
    );
    const asset = readDiagram(written)!.document.assets['asset-a'];
    expect(asset).toMatchObject({ kind: 'svg' });
    const svg = (asset as { svg: string }).svg;
    expect(svg).not.toContain('script');
    expect(svg).not.toContain('onclick');
    expect(svg).toContain('<rect');
  });

  it('drops an asset that does not read, and the step that showed it keeps its words', () => {
    const { document, stepIds } = uploadDiagram();
    const written = throughJson(writeDiagram(document));
    written.assets['asset-a'].svg = '<html><body>not a picture</body></html>';
    const read = readDiagram(written)!.document;
    expect(read.assets['asset-a']).toBeUndefined();
    const step = stepsIn(read).find((entry) => entry.id === stepIds[0])!;
    expect(step).toMatchObject({ source: null, picture: null, text: 'Valley fold.' });
    expect(step.unknown).toBeUndefined();
  });

  it.each([
    ['a size that disagrees with its header', { widthPx: 65 }],
    ['bytes that are not the format named', { src: 'data:image/png;base64,AAAA' }],
    ['a link rather than data', { src: 'https://example.com/a.png' }],
  ])('drops a bitmap with %s', (_label, patch) => {
    const { document } = uploadDiagram();
    const written = throughJson(writeDiagram(document));
    Object.assign(written.assets['asset-b'], patch);
    const read = readDiagram(written)!.document;
    expect(read.assets['asset-b']).toBeUndefined();
    expect(stepsIn(read)[1].picture).toBeNull();
  });

  it.each([
    [
      'in a format other than PNG or JPEG',
      { src: pngDataUrl(64, 48).replace('image/png', 'image/gif') },
    ],
    ['with more than 2048 px a side', { src: pngDataUrl(4096, 48), widthPx: 4096 }],
    ['with a field it has no name for', { colourSpace: 'p3' }],
  ])(
    'carries a bitmap %s as a newer build’s, and locks the step that shows it',
    (_label, patch) => {
      const { document } = uploadDiagram();
      const written = throughJson(writeDiagram(document));
      Object.assign(written.assets['asset-b'], patch);
      const read = readDiagram(written)!;
      expect(read.readOnly).toBe(false);
      expect(read.document.assets['asset-b']).toEqual({
        id: 'asset-b',
        unknown: written.assets['asset-b'],
      });
      expect(stepsIn(read.document)[1].unknown).toEqual(written.steps[1]);
      expect(stepsIn(read.document)[0].unknown).toBeUndefined();
      const again = throughJson(writeDiagram(read.document));
      expect(again.assets['asset-b']).toEqual(written.assets['asset-b']);
      expect(again.steps).toEqual(written.steps);
    }
  );

  it('carries an SVG longer than it keeps, or with a field it has no name for, as a newer build’s', () => {
    for (const patch of [
      { svg: `<svg xmlns="http://www.w3.org/2000/svg">${' '.repeat(SVG_STORED_MAX_BYTES)}</svg>` },
      { layers: 2 },
    ]) {
      const { document } = uploadDiagram();
      const written = throughJson(writeDiagram(document));
      Object.assign(written.assets['asset-a'], patch);
      const read = readDiagram(written)!.document;
      expect(read.assets['asset-a']).toEqual({ id: 'asset-a', unknown: written.assets['asset-a'] });
      expect(stepsIn(read)[0].unknown).toEqual(written.steps[0]);
    }
  });

  it('carries an asset of a kind it does not know, and writes it back as it came', () => {
    const { document } = uploadDiagram();
    const written = throughJson(writeDiagram(document));
    written.assets['asset-v'] = { id: 'asset-v', kind: 'video', frames: 3 };
    written.steps.push({
      id: 'step-later',
      source: { kind: 'video', assetId: 'asset-v' },
      text: '',
    });
    const read = readDiagram(written)!;
    expect(read.document.assets['asset-v']).toEqual({
      id: 'asset-v',
      unknown: written.assets['asset-v'],
    });
    expect(stepsIn(read.document).at(-1)?.unknown).toEqual(written.steps.at(-1));
    const again = throughJson(writeDiagram(read.document));
    expect(again.assets['asset-v']).toEqual(written.assets['asset-v']);
    expect(stepsIn(again).at(-1)).toEqual(written.steps.at(-1));
  });

  it('carries, locked, an upload step whose asset is of a kind it does not know', () => {
    const { document } = uploadDiagram();
    const written = throughJson(writeDiagram(document));
    written.assets['asset-pdf'] = { id: 'asset-pdf', kind: 'pdf', pages: 2 };
    written.steps[0].source.assetId = 'asset-pdf';
    written.steps[0].picture.assetId = 'asset-pdf';
    written.steps[0].picture.key = 'asset:asset-pdf';
    const read = readDiagram(written)!;
    expect(read.readOnly).toBe(false);
    expect(stepsIn(read.document)[0].unknown).toEqual(written.steps[0]);
    // Written back as it came, with the asset it names.
    const again = throughJson(writeDiagram(read.document));
    expect(stepsIn(again)[0]).toEqual(written.steps[0]);
    expect(again.assets['asset-pdf']).toEqual(written.assets['asset-pdf']);
  });

  it('reads a picture whose source names another asset, or none, as no picture', () => {
    const { document } = uploadDiagram();
    const written = throughJson(writeDiagram(document));
    written.steps[0].source.assetId = 'asset-b';
    written.steps[1].source = null;
    const read = readDiagram(written)!.document;
    expect(stepsIn(read).map((step) => step.picture)).toEqual([null, null]);
  });

  it('reads a pose it does not understand as upright', () => {
    const { document } = uploadDiagram();
    const written = throughJson(writeDiagram(document));
    written.steps[0].source.rotationQuarterTurns = 'half';
    written.steps[0].source.mirrored = 'yes';
    expect(stepsIn(readDiagram(written)!.document)[0].source).toMatchObject({
      rotationQuarterTurns: 0,
      mirrored: false,
    });
  });

  it('carries, locked, an upload turned past the four quarter turns it draws, or with a source field it has no name for', () => {
    for (const patch of [
      { rotationQuarterTurns: 5 },
      { rotationQuarterTurns: 0.5 },
      { cropped: [0, 0, 1, 1] },
    ]) {
      const { document } = uploadDiagram();
      const written = throughJson(writeDiagram(document));
      Object.assign(written.steps[0].source, patch);
      const read = readDiagram(written)!.document;
      expect(stepsIn(read)[0].unknown).toEqual(written.steps[0]);
      expect(stepsIn(throughJson(writeDiagram(read)))[0]).toEqual(written.steps[0]);
    }
  });

  it('leaves out an asset nothing refers to', () => {
    const { document, stepIds } = uploadDiagram();
    const trimmed = {
      ...document,
      steps: stepsIn(document).filter((step) => step.id !== stepIds[1]),
    };
    expect(Object.keys(throughJson(writeDiagram(trimmed)).assets)).toEqual(['asset-a']);
  });
});

/** A linked step's source as `throughJson` gives it back: any shape, for damaging. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a file read back, damaged on purpose
type WrittenSource = Record<string, any>;

/**
 * A written link with its thumbnail inline, as files before the table held
 * it (decision 4), so a patch to it changes that link alone and not every
 * step that shares the sheet's entry.
 */
function withOwnThumbnail(written: WrittenSource, source: WrittenSource): WrittenSource {
  source.thumbnail = JSON.parse(written.thumbnails[source.thumbnail]);
  return source;
}

/** Change a written References card's model, which the file holds as one string. */
function patchModel(picture: WrittenSource, patch: (model: WrittenSource) => unknown): void {
  const model = JSON.parse(picture.model);
  patch(model);
  picture.model = JSON.stringify(model);
}

/** A flat fold with its layers spread (Phase 13). */
const SPREAD_FLAT = {
  mode: 'folded-flat' as const,
  side: 'front' as const,
  rotationDeg: 0,
  foldCase: 1,
  spread: { kind: 'depth' as const, amount: 0.075, toward: 'down-right' as const },
};

/** An affine spread (13g), off its defaults in every field. */
const AFFINE_SPREAD = {
  kind: 'affine' as const,
  amount: 0.04,
  keep: 'bottom' as const,
  skew: 0.35,
  axisDeg: 120,
};

/** A linked step of each render mode, with each kind of captured picture. */
function linkedDiagram() {
  const ids = sequentialIds();
  const stored = sanitizeSvg(FIXED_SVG, { idPrefix: 'fixed-1', mode: 'import' });
  if (!stored.ok) throw new Error(stored.error);
  const steps = [
    cpStep('step-cp', { mode: 'crease-pattern', rotationDeg: 45 }),
    {
      ...cpStep('step-flat', { mode: 'folded-flat', side: 'back', rotationDeg: 90, foldCase: 2 }),
      // Shown as its crease pattern before, turned: the pose Show as brings back (D19).
      source: {
        ...cpStep('step-flat', { mode: 'folded-flat', side: 'back', rotationDeg: 90, foldCase: 2 })
          .source!,
        remembered: { 'crease-pattern': { mode: 'crease-pattern' as const, rotationDeg: 30 } },
      } as DiagramCpSource,
    },
    cpStep(
      'step-3d',
      { mode: 'folded-3d', camera: { yaw: 0.5, pitch: -0.4, zoom: 1.2 }, side: 'front' },
      { ...scenePicture('scene-3d'), styleKey: 'light-1' }
    ),
    cpStep(
      'step-fixed',
      { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 },
      {
        ...fixedPicture('fixed-1', stored.svg),
        widthPx: stored.widthPx,
        heightPx: stored.heightPx,
      }
    ),
    cpStep('step-unposed', undefined, null),
    cpStep('step-simulated', {
      mode: 'simulated',
      foldPercent: 0,
      view: { yaw: 0.8, pitch: -0.9, zoom: 1.4 },
    }),
    // Folded part way in Pose, stood upright: the orientation is kept with the camera.
    cpStep('step-simulated-40', {
      mode: 'simulated',
      foldPercent: 40.5,
      view: { yaw: 0.8, pitch: -0.9, zoom: 1.4, orient: [1, 0, 0, 0, 0, -1, 0, 1, 0] },
    }),
    // Its layers spread (Phase 13).
    cpStep('step-spread', { ...SPREAD_FLAT, rotationDeg: 15 }),
    // Shown as its pattern, remembering a spread fold to come back to (D19).
    {
      ...cpStep('step-remembers-spread', { mode: 'crease-pattern', rotationDeg: 0 }),
      source: {
        ...cpStep('step-remembers-spread', { mode: 'crease-pattern', rotationDeg: 0 }).source!,
        remembered: { folded: SPREAD_FLAT },
      } as DiagramCpSource,
    },
    // Opened as DEFOX opens a fold (13g).
    cpStep('step-affine', { ...SPREAD_FLAT, spread: AFFINE_SPREAD }),
    // A crease pattern seen from the paper's back.
    cpStep('step-cp-back', { mode: 'crease-pattern', rotationDeg: 330, side: 'back' }),
  ];
  const diagram = createDiagram({ title: 'Crane', newId: ids });
  return insertSteps(diagram, steps, 0);
}

// Decision 4 of the launch review: what fifty steps on one sheet cost.
describe('thumbnails and References cards in the file', () => {
  /** A written diagram in the layout before the table: each link's thumbnail inline, each card's model a record. */
  function beforeTheTable(written: WrittenSource): WrittenSource {
    const old = throughJson(written);
    for (const step of old.steps) {
      if (typeof step.source?.thumbnail === 'string')
        step.source.thumbnail = JSON.parse(old.thumbnails[step.source.thumbnail]);
      if (typeof step.picture?.model === 'string')
        step.picture.model = JSON.parse(step.picture.model);
    }
    delete old.thumbnails;
    return old;
  }

  it('stores a sheet’s thumbnail once, however many links show it, under a key from what it draws', () => {
    const written = throughJson(writeDiagram(linkedDiagram()));
    const keys = Object.keys(written.thumbnails);
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatch(/^thumb-[0-9a-z]+$/);
    expect(typeof written.thumbnails[keys[0]!]).toBe('string');
    const links = stepsIn(written).filter((step: WrittenSource) => step.source?.kind === 'cp');
    expect(links.length).toBeGreaterThan(5);
    expect(links.every((step: WrittenSource) => step.source.thumbnail === keys[0])).toBe(true);
    // A References step's sheet is a thumbnail like any other.
    const sent = throughJson(writeDiagram(sentDiagram()));
    expect(
      stepsIn(sent).every((step: WrittenSource) => typeof step.source.thumbnail === 'string')
    ).toBe(true);
  });

  it('reads the links that name one entry as sharing its thumbnail, as the file does', () => {
    const read = readDiagram(throughJson(writeDiagram(linkedDiagram())))!.document;
    const thumbnails = stepsIn(read).flatMap((step) =>
      step.source?.kind === 'cp' ? [step.source.thumbnail] : []
    );
    expect(thumbnails.length).toBeGreaterThan(5);
    expect(new Set(thumbnails).size).toBe(1);
  });

  it('writes a References card’s model as one string', () => {
    const written = throughJson(writeDiagram(sentDiagram()));
    const pictures = stepsIn(written)
      .map((step: WrittenSource) => step.picture)
      .filter(Boolean);
    expect(pictures.length).toBeGreaterThan(0);
    expect(pictures.every((picture: WrittenSource) => typeof picture.model === 'string')).toBe(
      true
    );
  });

  it('reads a file from before the table as it was, and writes the table', () => {
    for (const document of [linkedDiagram(), sentDiagram()]) {
      const written = throughJson(writeDiagram(document));
      const old = beforeTheTable(written);
      expect(old.thumbnails).toBeUndefined();
      const read = readDiagram(old)!;
      expect(stepsIn(read.document).every((step) => step.unknown === undefined)).toBe(true);
      expect(read.document).toEqual(readDiagram(written)!.document);
      expect(throughJson(writeDiagram(read.document))).toEqual(written);
    }
  });

  it('gives two thumbnails that differ two entries, and leaves out one no link shows', () => {
    const document = linkedDiagram();
    const steps = stepsIn(document);
    const other = steps[1]!.source as DiagramCpSource;
    const changed = {
      ...other,
      thumbnail: {
        ...other.thumbnail,
        strokes: [
          ...other.thumbnail.strokes,
          { x1: 0, y1: 0, x2: 1, y2: 1, role: 'valley' as const },
        ],
      },
    };
    const two = {
      ...document,
      steps: document.steps.map((entry) =>
        entry.id === steps[1]!.id ? { ...entry, source: changed } : entry
      ),
    };
    expect(Object.keys(throughJson(writeDiagram(two)).thumbnails)).toHaveLength(2);
    const none = {
      ...document,
      steps: document.steps.filter(
        (entry) => stepsIn({ steps: [entry] })[0]?.source?.kind !== 'cp'
      ),
    };
    expect(throughJson(writeDiagram(none)).thumbnails).toBeUndefined();
  });

  it('drops a link whose thumbnail the table does not hold, or holds as no thumbnail, and keeps the words', () => {
    for (const damage of [
      (written: WrittenSource) => (written.steps[1].source.thumbnail = 'thumb-nowhere'),
      (written: WrittenSource) =>
        (written.thumbnails[written.steps[1].source.thumbnail] = '{not json'),
    ]) {
      const written = throughJson(writeDiagram(linkedDiagram()));
      written.steps[1].text = 'Fold it.';
      damage(written);
      const step = stepsIn(readDiagram(written)!.document)[1];
      expect(step).toMatchObject({ source: null, picture: null, text: 'Fold it.' });
      expect(step.unknown).toBeUndefined();
    }
  });

  it('keeps the entry a newer build’s step names, while that step is in the diagram', () => {
    const written = throughJson(writeDiagram(linkedDiagram()));
    // A newer build's step, its thumbnail of its own in the table.
    written.thumbnails['thumb-newer'] = JSON.stringify({
      viewBox: '0 0 100 100',
      strokes: [],
      depth: 2,
    });
    written.steps[1] = {
      ...written.steps[1],
      source: { ...written.steps[1].source, thumbnail: 'thumb-newer' },
      layers: [1],
    };
    const read = readDiagram(written)!;
    expect(stepsIn(read.document)[1].unknown).toEqual(written.steps[1]);
    expect(throughJson(writeDiagram(read.document))).toEqual(written);
    // Deleted, the step takes its entry with it.
    const without = {
      ...read.document,
      steps: read.document.steps.filter((entry) => entry.id !== written.steps[1].id),
    };
    expect(throughJson(writeDiagram(without)).thumbnails['thumb-newer']).toBeUndefined();
  });

  it('reads a card’s model that is a string but no JSON as no card, and keeps the link', () => {
    const written = throughJson(writeDiagram(sentDiagram()));
    written.steps[0].picture.model = '{nope';
    const step = stepsIn(readDiagram(written)!.document)[0];
    expect(step).toMatchObject({ source: { kind: 'references-step' }, picture: null });
  });
});

describe('linked steps in the file', () => {
  it('round-trips every render mode and captured picture unchanged', () => {
    const document = linkedDiagram();
    const read = readDiagram(throughJson(writeDiagram(document)))!;
    expect(read.readOnly).toBe(false);
    expect(read.document).toEqual(document);
    expect(throughJson(writeDiagram(read.document))).toEqual(throughJson(writeDiagram(document)));
  });

  it('drops a remembered pose that does not read, or names the way the step is shown now, and keeps the step', () => {
    const written = throughJson(writeDiagram(linkedDiagram()));
    written.steps[1].source.remembered = {
      'crease-pattern': { mode: 'crease-pattern', rotationDeg: 'thirty' },
      folded: { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 },
    };
    const source = stepsIn(readDiagram(written)!.document)[1].source as DiagramCpSource;
    expect(source.render).toMatchObject({ mode: 'folded-flat', foldCase: 2 });
    expect(source.remembered).toBeUndefined();
  });

  it('keeps a stored scene as one string, so the file is not a line per coordinate', () => {
    const written = throughJson(writeDiagram(linkedDiagram()));
    expect(typeof written.steps[0].picture.sceneJson).toBe('string');
  });

  it('takes the markup out of a stored scene, and keeps the rest', () => {
    const written = throughJson(writeDiagram(linkedDiagram()));
    const withMarkup = sceneOf([...sheetWithCrease().items, markup('<script>alert(1)</script>')]);
    written.steps[0].picture.sceneJson = JSON.stringify(withMarkup);
    const picture = stepsIn(readDiagram(written)!.document)[0].picture;
    expect(picture?.kind).toBe('scene');
    const scene = JSON.parse((picture as { sceneJson: string }).sceneJson);
    expect(scene.items.map((item: { kind: string }) => item.kind)).toEqual(['face', 'line']);
  });

  it('sanitizes a fixed picture again on the way in', () => {
    const written = throughJson(writeDiagram(linkedDiagram()));
    written.steps[3].picture.svg = written.steps[3].picture.svg.replace(
      '</svg>',
      '<script>alert(1)</script><a href="javascript:alert(2)"><rect width="5" height="5"/></a></svg>'
    );
    const picture = stepsIn(readDiagram(written)!.document)[3].picture as {
      kind: string;
      svg: string;
    };
    expect(picture.kind).toBe('fixed');
    expect(picture.svg).not.toContain('script');
    expect(picture.svg).not.toContain('javascript');
    expect(picture.svg).toContain('<rect');
  });

  // Prefixing every id lengthens a picture as it is sanitized. One that only
  // fits before then would be saved longer than the cap: so the cap is held
  // to what is kept, and a picture past it — which this build never saves —
  // is a newer build's, carried with its step rather than dropped.
  it('carries, locked, a fixed picture that sanitizing makes too long to keep', () => {
    // A long key prefixes every id with itself: a few thousand ids are enough.
    const key = `fixed-${'k'.repeat(500)}`;
    const rects = Array.from({ length: 5_000 }, (_, index) => `<rect id="r${index}"/>`).join('');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10">${rects}</svg>`;
    expect(svg.length).toBeLessThan(SVG_STORED_MAX_BYTES);
    expect(svg.length + 5_000 * key.length).toBeGreaterThan(SVG_STORED_MAX_BYTES);
    const written = throughJson(writeDiagram(linkedDiagram()));
    Object.assign(written.steps[3].picture, { svg, key });
    const step = stepsIn(readDiagram(written)!.document)[3];
    expect(step.unknown).toEqual(written.steps[3]);
  });

  it.each([
    ['a scene that is not JSON', 0, { sceneJson: '{nope' }],
    ['a scene that is not a scene', 0, { sceneJson: '{"items":3}' }],
    ['a fixed picture that is not an SVG', 3, { svg: '<html/>' }],
    ['a fixed picture whose key cannot prefix an id', 3, { key: '1 bad' }],
    ['a picture with no key', 0, { key: '' }],
  ])('drops %s, and the step keeps its link and words', (_label, index, patch) => {
    const written = throughJson(writeDiagram(linkedDiagram()));
    written.steps[index].text = 'Fold it.';
    Object.assign(written.steps[index].picture, patch);
    const step = stepsIn(readDiagram(written)!.document)[index];
    expect(step.picture).toBeNull();
    expect(step.source?.kind).toBe('cp');
    expect(step.text).toBe('Fold it.');
    expect(step.unknown).toBeUndefined();
  });

  it.each([
    ['a scope with no rim', (source: WrittenSource) => (source.scope.region.boundary = [])],
    ['no fingerprint', (source: WrittenSource) => (source.fingerprint = '')],
    ['a fold case of zero', (source: WrittenSource) => (source.render.foldCase = 0)],
    ['no side', (source: WrittenSource) => delete source.render.side],
  ])('drops a link with %s, and the picture with it; the words stay', (_label, damage) => {
    const written = throughJson(writeDiagram(linkedDiagram()));
    written.steps[1].text = 'Fold it.';
    damage(written.steps[1].source);
    const step = stepsIn(readDiagram(written)!.document)[1];
    expect(step).toMatchObject({ source: null, picture: null, text: 'Fold it.' });
    expect(step.unknown).toBeUndefined();
  });

  // Decision 1 of the launch review: what a newer build adds is carried and
  // locked, never dropped on save — at any depth of a link.
  it.each([
    ['a field of the source', 1, (source: WrittenSource) => (source.followsSheet = true)],
    [
      'a scope of a kind it has no name for',
      1,
      (source: WrittenSource) => (source.scope = { kind: 'faces', faces: [1] }),
    ],
    ['a field of the scope', 1, (source: WrittenSource) => (source.scope.depth = 2)],
    ['a field of the region', 1, (source: WrittenSource) => (source.scope.region.layer = 2)],
    [
      'a field of the region’s box',
      1,
      (source: WrittenSource) => (source.scope.region.bounds.z = 0),
    ],
    [
      'a field of a point of the region’s rim',
      1,
      (source: WrittenSource) => (source.scope.region.boundary[0][0].face = 4),
    ],
    [
      'a thumbnail line of a role it has no name for',
      1,
      (source: WrittenSource) => (source.thumbnail.strokes[0].role = 'cut'),
    ],
    [
      'a field of the thumbnail',
      1,
      (source: WrittenSource) => (source.thumbnail.background = '#fff'),
    ],
    [
      'a field of a thumbnail line',
      1,
      (source: WrittenSource) => (source.thumbnail.strokes[0].dashed = true),
    ],
    [
      'more thumbnail lines than it keeps',
      1,
      (source: WrittenSource) => {
        source.thumbnail.strokes = Array.from(
          { length: MAX_STORED_STROKES + 1 },
          () => source.thumbnail.strokes[0]
        );
      },
    ],
    ['a field of the render', 1, (source: WrittenSource) => (source.render.lighting = 'warm')],
    [
      'a side of a flat fold it has no name for',
      1,
      (source: WrittenSource) => (source.render.side = 'both'),
    ],
    ['a field of a 3D camera', 2, (source: WrittenSource) => (source.render.camera.fov = 30)],
    [
      'a side of a 3D fold it has no name for',
      2,
      (source: WrittenSource) => (source.render.side = 'edge'),
    ],
    [
      'a field of the simulated camera',
      5,
      (source: WrittenSource) => (source.render.view.roll = 0.2),
    ],
    [
      'a fold past the whole of one',
      5,
      (source: WrittenSource) => (source.render.foldPercent = 120),
    ],
    [
      'a field beside Folded layer order that it has no name for',
      5,
      (source: WrittenSource) => Object.assign(source.render, { foldedOrder: true, lift: 0.1 }),
    ],
    [
      'a remembered render with a field it has no name for',
      1,
      (source: WrittenSource) => {
        source.remembered['crease-pattern'].mirror = true;
      },
    ],
  ])('carries, locked and as it came, a link with %s', (_label, index, patch) => {
    const written = throughJson(writeDiagram(linkedDiagram()));
    patch(withOwnThumbnail(written, written.steps[index].source));
    const read = readDiagram(written)!;
    expect(read.readOnly).toBe(false);
    const steps = stepsIn(read.document);
    expect(steps[index].unknown).toEqual(written.steps[index]);
    expect(steps.filter((step) => step.unknown !== undefined)).toHaveLength(1);
    expect(throughJson(writeDiagram(read.document))).toEqual(written);
  });

  it.each([
    ['a field of the picture', 3, (picture: WrittenSource) => (picture.opacity = 0.5)],
    [
      'a scene longer than it keeps',
      0,
      (picture: WrittenSource) => (picture.sceneJson = ' '.repeat(SCENE_JSON_MAX_BYTES + 1)),
    ],
    [
      'a scene item of a kind it has no name for',
      0,
      (picture: WrittenSource) => {
        const scene = JSON.parse(picture.sceneJson);
        scene.items.push({ kind: 'gradient', stops: [] });
        picture.sceneJson = JSON.stringify(scene);
      },
    ],
    [
      'a scene line of a role it has no name for',
      0,
      (picture: WrittenSource) => {
        const scene = JSON.parse(picture.sceneJson);
        scene.items.find((item: { kind: string }) => item.kind === 'line').role = 'pleat';
        picture.sceneJson = JSON.stringify(scene);
      },
    ],
    [
      'a field of a scene item',
      0,
      (picture: WrittenSource) => {
        const scene = JSON.parse(picture.sceneJson);
        scene.items[0].opacity = 0.5;
        picture.sceneJson = JSON.stringify(scene);
      },
    ],
    [
      'a field of the scene',
      0,
      (picture: WrittenSource) => {
        const scene = JSON.parse(picture.sceneJson);
        scene.lights = [];
        picture.sceneJson = JSON.stringify(scene);
      },
    ],
    [
      'an SVG longer than it keeps',
      3,
      (picture: WrittenSource) => (picture.svg = `<svg>${' '.repeat(SVG_STORED_MAX_BYTES)}</svg>`),
    ],
    [
      'a picture of a kind it has no name for',
      0,
      (picture: WrittenSource) => (picture.kind = 'hologram'),
    ],
  ])('carries, locked and as it came, a picture with %s', (_label, index, patch) => {
    const written = throughJson(writeDiagram(linkedDiagram()));
    patch(written.steps[index].picture);
    const read = readDiagram(written)!;
    expect(stepsIn(read.document)[index].unknown).toEqual(written.steps[index]);
    expect(throughJson(writeDiagram(read.document))).toEqual(written);
  });

  describe('a simulated step’s shape: Pose’s saved positions, or a build with Pose’s tools’ (decision 5)', () => {
    const shape = {
      id: 'shape-1',
      sheet: 'sheet-abc',
      pins: [[0.25, 0.5]],
      posed: true,
      state: 'v1:AAAA',
    };

    it('is carried as it came, and the step stays editable', () => {
      const written = throughJson(writeDiagram(linkedDiagram()));
      written.steps[6].source.render.shape = shape;
      const read = readDiagram(written)!;
      const step = stepsIn(read.document)[6];
      expect(step.unknown).toBeUndefined();
      expect(step.source).toMatchObject({
        render: { mode: 'simulated', foldPercent: 40.5, shape },
      });
      expect(throughJson(writeDiagram(read.document))).toEqual(written);
    });

    it('as Pose saves it, unsettled, is written back as it came: what Pose opens on held', () => {
      const saved = { sheet: 'sk1:sheet', state: 'ss1:AAAAPwAAgL8=', settled: false };
      const written = throughJson(writeDiagram(linkedDiagram()));
      written.steps[6].source.render.shape = saved;
      const read = readDiagram(written)!;
      expect(stepsIn(read.document)[6].source).toMatchObject({
        render: { mode: 'simulated', foldPercent: 40.5, shape: saved },
      });
      expect(throughJson(writeDiagram(read.document))).toEqual(written);
    });

    it('is absent on a step saved before Pose kept positions, which reads and writes as it did', () => {
      const written = throughJson(writeDiagram(linkedDiagram()));
      expect(written.steps[6].source.render).not.toHaveProperty('shape');
      const read = readDiagram(written)!;
      expect((stepsIn(read.document)[6].source as DiagramCpSource).render).not.toHaveProperty(
        'shape'
      );
      expect(throughJson(writeDiagram(read.document))).toEqual(written);
    });

    it('is dropped alone when it is no record, and the link stays', () => {
      const written = throughJson(writeDiagram(linkedDiagram()));
      written.steps[6].source.render.shape = 'a shape';
      const step = stepsIn(readDiagram(written)!.document)[6];
      expect(step.unknown).toBeUndefined();
      expect(step.source).toMatchObject({ render: { mode: 'simulated', foldPercent: 40.5 } });
      expect((step.source as DiagramCpSource).render).not.toHaveProperty('shape');
    });

    /** A diagram of one step shown Simulated, with the shape Pose stores of a read. */
    const shapedDiagram = (pins: SheetPoint[], posed: boolean) => {
      const state = Float32Array.from([0.5, -1]);
      const shape = storedSimulatedShape({ sheet: 'sk1:sheet', pins, posed, state }, false)!;
      const render: DiagramCpRender = {
        mode: 'simulated',
        foldPercent: 40.5,
        view: { yaw: 0.8, pitch: -0.9, zoom: 1.4 },
        shape,
      };
      const diagram = createDiagram({ title: 'Crane', newId: sequentialIds() });
      return { render, document: insertSteps(diagram, [cpStep('step-shaped', render)], 0) };
    };

    it('nobody pinned or pulled is written as before Pose had tools: the same text', () => {
      const { document } = shapedDiagram([], false);
      const written = throughJson(writeDiagram(document));
      expect(JSON.stringify(written.steps[0].source.render.shape)).toBe(
        '{"sheet":"sk1:sheet","state":"ss1:AAAAPwAAgL8=","settled":false}'
      );
    });

    it('pinned and posed by Pose’s tools survives saving and opening, every pin bit for bit', () => {
      const pins: SheetPoint[] = [
        [0.1 + 0.2, -0, 1e-300],
        [2.5, 1e300, Number.MIN_VALUE],
      ];
      const { render, document } = shapedDiagram(pins, true);
      const written = throughJson(writeDiagram(document));
      // A string and a flag beside the state: no line in the file per number.
      expect(written.steps[0].source.render.shape).toEqual({
        sheet: 'sk1:sheet',
        state: 'ss1:AAAAPwAAgL8=',
        settled: false,
        pins: expect.stringMatching(/^sp1:[A-Za-z0-9+/]{64}$/),
        posed: true,
      });
      const read = readDiagram(written)!;
      const step = stepsIn(read.document)[0];
      expect(step.unknown).toBeUndefined();
      const reread = (step.source as DiagramCpSource).render;
      expect(reread).toEqual(render);
      const opened = simulatorShapeOf(reread.mode === 'simulated' ? reread.shape : undefined);
      expect(opened).toMatchObject({ sheet: 'sk1:sheet', posed: true });
      const bitsOf = (points: readonly SheetPoint[]) =>
        Array.from(new Uint8Array(Float64Array.from(points.flat()).buffer));
      expect(opened && bitsOf(opened.pins)).toEqual(bitsOf(pins));
      expect(throughJson(writeDiagram(read.document))).toEqual(written);
    });
  });

  describe('a simulated step’s Folded layer order (simulated-folded-order.md)', () => {
    const render = {
      mode: 'simulated' as const,
      foldPercent: 40.5,
      view: { yaw: 0.8, pitch: -0.9, zoom: 1.4 },
    };
    const shape = { sheet: 'sk1:sheet', state: 'ss1:AAAAPwAAgL8=', settled: false };
    const inOrder = { ...render, foldedOrder: true as const };

    it('is written only when on, between the camera and the shape, and read back byte for byte', () => {
      const written = throughJson(writeDiagram(linkedDiagram()));
      written.steps[6].source.render = { ...inOrder, shape };
      written.steps[0].source.remembered = { simulated: inOrder };
      const read = readDiagram(written)!;
      const steps = stepsIn(read.document);
      expect(steps.every((step) => step.unknown === undefined)).toBe(true);
      const sources = steps.map((step) => step.source as DiagramCpSource);
      expect(sources[6].render).toEqual({ ...inOrder, shape });
      expect(sources[0].remembered).toEqual({ simulated: inOrder });
      // Off, as every simulated step was before it: written as nothing.
      expect(sources[5].render).not.toHaveProperty('foldedOrder');
      expect(JSON.stringify(throughJson(writeDiagram(read.document)))).toBe(
        JSON.stringify(written)
      );
      // What a capture keeps comes back from the same reader, as it was built.
      expect(JSON.stringify(storedCpSource(sources[6])?.render)).toBe(
        JSON.stringify({ ...inOrder, shape })
      );
    });

    it.each([
      ['false', false],
      ['a word', 'yes'],
      ['a number', 1],
      ['null', null],
    ])(
      'is off when it reads %s, dropped alone: the step keeps its picture and stays editable',
      (_label, foldedOrder) => {
        const written = throughJson(writeDiagram(linkedDiagram()));
        written.steps[6].source.render = { ...render, foldedOrder, shape };
        const read = readDiagram(written)!;
        const step = stepsIn(read.document)[6];
        expect(step.unknown).toBeUndefined();
        expect(step.picture).not.toBeNull();
        expect((step.source as DiagramCpSource).render).toEqual({ ...render, shape });
        const again = throughJson(writeDiagram(read.document));
        expect(again.steps[6].source.render).toEqual({ ...render, shape });
      }
    );
  });

  it('drops a 3D camera that is not one, and the link with it', () => {
    const written = throughJson(writeDiagram(linkedDiagram()));
    written.steps[2].source.render.camera.zoom = -1;
    expect(stepsIn(readDiagram(written)!.document)[2].source).toBeNull();
  });

  it('writes a rotation one way: within a turn, never negative', () => {
    const written = throughJson(writeDiagram(linkedDiagram()));
    written.steps[0].source.render.rotationDeg = -45;
    written.steps[1].source.render.rotationDeg = 810;
    const steps = stepsIn(readDiagram(written)!.document);
    expect(steps[0].source).toMatchObject({ render: { rotationDeg: 315 } });
    expect(steps[1].source).toMatchObject({ render: { rotationDeg: 90 } });
  });

  it('writes a crease pattern’s side only for its back, and reads one with none as the front', () => {
    const written = throughJson(writeDiagram(linkedDiagram()));
    // Files from before there was a back read as the front, as this build writes it.
    expect(written.steps[0].source.render).toEqual({ mode: 'crease-pattern', rotationDeg: 45 });
    expect(written.steps[10].source.render).toEqual({
      mode: 'crease-pattern',
      rotationDeg: 330,
      side: 'back',
    });
    const steps = stepsIn(readDiagram(written)!.document);
    expect((steps[10].source as DiagramCpSource).render).toEqual({
      mode: 'crease-pattern',
      rotationDeg: 330,
      side: 'back',
    });
    // A front said out loud — never written, but a hand may — is the front, written back as none.
    written.steps[0].source.render.side = 'front';
    const front = stepsIn(readDiagram(written)!.document)[0];
    expect(front.unknown).toBeUndefined();
    expect((front.source as DiagramCpSource).render).toEqual({
      mode: 'crease-pattern',
      rotationDeg: 45,
    });
  });

  it('writes a crease pattern’s Flip creases only when on, and keeps it on the front, where it draws nothing', () => {
    const flipped = {
      mode: 'crease-pattern' as const,
      rotationDeg: 330,
      side: 'back' as const,
      flipCreases: true as const,
    };
    const diagram = linkedDiagram();
    const back = stepsIn(diagram)[10]!;
    const withFlip = {
      ...diagram,
      steps: diagram.steps.map((entry) =>
        entry === back
          ? { ...back, source: { ...(back.source as DiagramCpSource), render: flipped } }
          : entry
      ),
    };
    const written = throughJson(writeDiagram(withFlip));
    expect(written.steps[10].source.render).toEqual(flipped);
    // Off, as every crease pattern was before: written as nothing.
    expect(written.steps[0].source.render).not.toHaveProperty('flipCreases');
    expect(throughJson(writeDiagram(linkedDiagram())).steps[10].source.render).not.toHaveProperty(
      'flipCreases'
    );
    const read = readDiagram(written)!;
    const step = stepsIn(read.document)[10]!;
    expect(step.unknown).toBeUndefined();
    expect((step.source as DiagramCpSource).render).toEqual(flipped);
    // Written back as it came.
    expect(JSON.stringify(writeDiagram(read.document))).toBe(
      JSON.stringify(writeDiagram(withFlip))
    );
    // On the front: kept, for the back to bring back.
    delete written.steps[10].source.render.side;
    expect((stepsIn(readDiagram(written)!.document)[10].source as DiagramCpSource).render).toEqual({
      mode: 'crease-pattern',
      rotationDeg: 330,
      flipCreases: true,
    });
    // Off said out loud — never written, but a hand may — is off, written back as nothing.
    written.steps[10].source.render.flipCreases = false;
    const off = stepsIn(readDiagram(written)!.document)[10];
    expect(off.unknown).toBeUndefined();
    expect((off.source as DiagramCpSource).render).toEqual({
      mode: 'crease-pattern',
      rotationDeg: 330,
    });
  });

  it.each([
    ['a word', 'yes'],
    ['a number', 1],
    ['null', null],
  ])(
    'drops a crease pattern whose Flip creases is %s, and the picture with it; the words stay',
    (_label, flip) => {
      const written = throughJson(writeDiagram(linkedDiagram()));
      written.steps[10].text = 'Turn it over.';
      written.steps[10].source.render.flipCreases = flip;
      const step = stepsIn(readDiagram(written)!.document)[10];
      expect(step).toMatchObject({ source: null, picture: null, text: 'Turn it over.' });
      expect(step.unknown).toBeUndefined();
    }
  );

  it.each([
    ['a side that is not a word', 3],
    ['a side of null', null],
    ['a side that is true', true],
  ])('drops a crease pattern with %s, and the picture with it; the words stay', (_label, side) => {
    const written = throughJson(writeDiagram(linkedDiagram()));
    written.steps[10].text = 'Turn it over.';
    written.steps[10].source.render.side = side;
    const step = stepsIn(readDiagram(written)!.document)[10];
    expect(step).toMatchObject({ source: null, picture: null, text: 'Turn it over.' });
    expect(step.unknown).toBeUndefined();
  });

  it.each([
    ['no spread', (source: WrittenSource) => delete source.render.spread, null],
    [
      'a spread at the most it reads',
      (source: WrittenSource) => (source.render.spread.amount = 0.2),
      0.2,
    ],
    [
      'a spread finer than a slider sets',
      (source: WrittenSource) => (source.render.spread.amount = 0.001),
      0.001,
    ],
    // Written on this branch before a spread had a kind: every one was by depth.
    [
      'a spread saved before there were two kinds',
      (source: WrittenSource) => delete source.render.spread.kind,
      0.075,
    ],
  ])('reads a flat fold with %s', (_label, patch, amount) => {
    const written = throughJson(writeDiagram(linkedDiagram()));
    patch(written.steps[7].source);
    const source = stepsIn(readDiagram(written)!.document)[7].source as DiagramCpSource;
    expect(source.render).toEqual({
      mode: 'folded-flat',
      side: 'front',
      rotationDeg: 15,
      foldCase: 1,
      ...(amount === null ? {} : { spread: { kind: 'depth', amount, toward: 'down-right' } }),
    });
  });

  it('writes a spread with its kind first, and reads a kindless one back with it', () => {
    const written = throughJson(writeDiagram(linkedDiagram()));
    expect(Object.keys(written.steps[7].source.render.spread)).toEqual([
      'kind',
      'amount',
      'toward',
    ]);
    expect(Object.keys(written.steps[9].source.render.spread)).toEqual([
      'kind',
      'amount',
      'keep',
      'skew',
      'axisDeg',
    ]);
    delete written.steps[7].source.render.spread.kind;
    const again = throughJson(writeDiagram(readDiagram(written)!.document));
    expect(again.steps[7].source.render.spread).toEqual({
      kind: 'depth',
      amount: 0.075,
      toward: 'down-right',
    });
  });

  it.each([
    ['the most it opens', { amount: 0.25 }],
    ['no skew', { skew: 0 }],
    ['all skew', { skew: 1 }],
    ['an axis along x', { axisDeg: 0 }],
    ['the last axis before x again', { axisDeg: 179 }],
    ['the top held still', { keep: 'top' }],
  ])('reads an affine spread at %s', (_label, patch) => {
    const written = throughJson(writeDiagram(linkedDiagram()));
    Object.assign(written.steps[9].source.render.spread, patch);
    const source = stepsIn(readDiagram(written)!.document)[9].source as DiagramCpSource;
    expect(source.render).toMatchObject({ spread: { ...AFFINE_SPREAD, ...patch } });
  });

  it.each([
    ['no step at all', 7, (spread: WrittenSource) => (spread.amount = 0)],
    ['a step back', 7, (spread: WrittenSource) => (spread.amount = -0.05)],
    ['an amount that is not a number', 7, (spread: WrittenSource) => (spread.amount = '5%')],
    ['no direction', 7, (spread: WrittenSource) => delete spread.toward],
    ['a direction that is not a name', 7, (spread: WrittenSource) => (spread.toward = 315)],
    ['a kind that is not a name', 7, (spread: WrittenSource) => (spread.kind = 2)],
    ['a kind of null', 7, (spread: WrittenSource) => (spread.kind = null)],
    ['an affine opening of nothing', 9, (spread: WrittenSource) => (spread.amount = 0)],
    ['no layer held still', 9, (spread: WrittenSource) => delete spread.keep],
    ['a layer held still that is not a name', 9, (spread: WrittenSource) => (spread.keep = 1)],
    ['a skew that is not a number', 9, (spread: WrittenSource) => (spread.skew = 'full')],
    ['no axis', 9, (spread: WrittenSource) => delete spread.axisDeg],
  ])(
    'drops a link whose spread has %s, and the picture with it; the words stay',
    (_label, index, damage) => {
      const written = throughJson(writeDiagram(linkedDiagram()));
      written.steps[index].text = 'Fold it.';
      damage(written.steps[index].source.render.spread);
      const step = stepsIn(readDiagram(written)!.document)[index];
      expect(step).toMatchObject({ source: null, picture: null, text: 'Fold it.' });
      expect(step.unknown).toBeUndefined();
    }
  );

  it.each([
    ['a spread that is not one', (source: WrittenSource) => (source.render.spread = true)],
    ['a spread of null', (source: WrittenSource) => (source.render.spread = null)],
  ])('drops a link with %s', (_label, damage) => {
    const written = throughJson(writeDiagram(linkedDiagram()));
    damage(written.steps[7].source);
    expect(stepsIn(readDiagram(written)!.document)[7].source).toBeNull();
  });

  it.each([
    [
      'a scope it does not know',
      (source: WrittenSource) => (source.scope = { kind: 'lasso', path: [1] }),
    ],
    [
      'a render mode it does not know',
      (source: WrittenSource) => (source.render = { mode: 'animated', percent: 40 }),
    ],
    // An older build would write these back without what it cannot name (Phase 13).
    [
      'a field on its render it does not know',
      (source: WrittenSource) => (source.render.mirrored = true),
    ],
    [
      'a spread on a render that has none here',
      (source: WrittenSource) => {
        source.render = {
          mode: 'crease-pattern',
          rotationDeg: 0,
          spread: { amount: 0.05, toward: 'up' },
        };
      },
    ],
    [
      'a spread with a field it does not know',
      (source: WrittenSource) => {
        source.render.spread = { amount: 0.05, toward: 'up', easing: 'linear' };
      },
    ],
    [
      'a spread toward a direction it does not know',
      (source: WrittenSource) => {
        source.render.spread = { amount: 0.05, toward: 'away' };
      },
    ],
    [
      'a spread past the amount it reads',
      (source: WrittenSource) => {
        source.render.spread = { amount: 0.35, toward: 'up' };
      },
    ],
    // 13g: a spread is one of two kinds, each with its own fields and ranges.
    [
      'a spread of a kind it does not know',
      (source: WrittenSource) => {
        source.render.spread = { kind: 'wavy', amount: 0.05 };
      },
    ],
    [
      'a depth spread past the amount it reads, which an affine one could take',
      (source: WrittenSource) => {
        source.render.spread = { kind: 'depth', amount: 0.22, toward: 'up' };
      },
    ],
    [
      'a depth spread with an affine field',
      (source: WrittenSource) => {
        source.render.spread = { kind: 'depth', amount: 0.05, toward: 'up', keep: 'top' };
      },
    ],
    [
      'an affine spread with a direction',
      (source: WrittenSource) => {
        source.render.spread = { ...AFFINE_SPREAD, toward: 'up' };
      },
    ],
    [
      'an affine spread past the amount it reads',
      (source: WrittenSource) => {
        source.render.spread = { ...AFFINE_SPREAD, amount: 0.3 };
      },
    ],
    [
      'an affine spread holding a layer it does not know still',
      (source: WrittenSource) => {
        source.render.spread = { ...AFFINE_SPREAD, keep: 'middle' };
      },
    ],
    [
      'an affine spread skewed past all the way',
      (source: WrittenSource) => {
        source.render.spread = { ...AFFINE_SPREAD, skew: 1.5 };
      },
    ],
    [
      'an affine spread skewed the other way',
      (source: WrittenSource) => {
        source.render.spread = { ...AFFINE_SPREAD, skew: -0.1 };
      },
    ],
    [
      'an affine spread about an axis past the half turn',
      (source: WrittenSource) => {
        source.render.spread = { ...AFFINE_SPREAD, axisDeg: 180 };
      },
    ],
    [
      'an affine spread about an axis below zero',
      (source: WrittenSource) => {
        source.render.spread = { ...AFFINE_SPREAD, axisDeg: -1 };
      },
    ],
    [
      'a remembered affine spread with a field it does not know',
      (source: WrittenSource) => {
        source.remembered.folded = {
          ...source.render,
          side: 'front',
          spread: { ...AFFINE_SPREAD, catalyst: [1, 2] },
        };
        source.render = { mode: 'crease-pattern', rotationDeg: 0 };
        delete source.remembered['crease-pattern'];
      },
    ],
    [
      'a remembered render with a field it does not know',
      (source: WrittenSource) => {
        source.remembered['crease-pattern'].mirrored = true;
      },
    ],
    [
      'a remembered render of a mode it does not know',
      (source: WrittenSource) => {
        source.remembered['crease-pattern'] = { mode: 'traced', rotationDeg: 30 };
      },
    ],
    [
      'a remembered spread past the amount it reads',
      (source: WrittenSource) => {
        source.remembered.folded = {
          ...source.render,
          side: 'front',
          spread: { amount: 0.5, toward: 'up' },
        };
        source.render = { mode: 'crease-pattern', rotationDeg: 0 };
        delete source.remembered['crease-pattern'];
      },
    ],
    [
      'a way of showing it does not know',
      (source: WrittenSource) => {
        source.remembered.animated = { mode: 'animated', percent: 40 };
      },
    ],
    // A crease pattern seen from a side this build has no name for.
    [
      'a crease pattern seen from a side it does not know',
      (source: WrittenSource) => {
        source.render = { mode: 'crease-pattern', rotationDeg: 0, side: 'both' };
        delete source.remembered['crease-pattern'];
      },
    ],
    [
      'a remembered crease pattern seen from a side it does not know',
      (source: WrittenSource) => {
        source.remembered['crease-pattern'].side = 'edge-on';
      },
    ],
  ])('carries, locked and verbatim, a linked step with %s', (_label, newer) => {
    const written = throughJson(writeDiagram(linkedDiagram()));
    newer(written.steps[1].source);
    const read = readDiagram(written)!;
    expect(read.readOnly).toBe(false);
    expect(stepsIn(read.document)[1].unknown).toEqual(written.steps[1]);
    expect(stepsIn(throughJson(writeDiagram(read.document)))[1]).toEqual(written.steps[1]);
  });

  it('keeps a capture held as a bitmap, and drops a scene with no link to say what it is', () => {
    const written = throughJson(writeDiagram(linkedDiagram()));
    const raster = rasterAsset('asset-r', 64, 48);
    written.assets = { 'asset-r': raster };
    written.steps[0].picture = {
      kind: 'asset',
      assetId: 'asset-r',
      paperScale: 3,
      styleKey: 'pens-1',
      key: 'raster-1',
    };
    written.steps[1].source = null;
    const read = readDiagram(written)!.document;
    // With the style it was drawn in, so a change of style says it is out of date.
    expect(stepsIn(read)[0].picture).toEqual({
      kind: 'asset',
      assetId: 'asset-r',
      paperScale: 3,
      styleKey: 'pens-1',
      key: 'raster-1',
    });
    expect(stepsIn(throughJson(writeDiagram(read)))[0].picture).toEqual(written.steps[0].picture);
    expect(read.assets['asset-r']).toEqual(raster);
    expect(stepsIn(read)[1].picture).toBeNull();
  });
});

/** A sequence card, a Find step of the back, a card no region matched, and one pulled with its plan and way. */
function sentDiagram() {
  const steps = [
    referencesStep('step-seq'),
    referencesStep('step-find', {
      mode: 'find',
      settings: null,
      line: null,
      card: 1,
      side: 'back',
    }),
    referencesStep('step-turn', { card: null, line: null, fingerprint: null }),
    referencesStep('step-pulled', {
      plan: '{"planner":"p"}',
      way: 'O1:c0,c1:0',
      sentence: 'Fold P onto Q &amp; R.',
    }),
    referencesStep('step-shown', {
      plan: '{"planner":"p"}',
      marks: { letters: false, highlights: true },
    }),
  ];
  return insertSteps(createDiagram({ title: 'Crane', newId: sequentialIds() }), steps, 0);
}

describe('steps sent from References in the file', () => {
  it('round-trips every one unchanged, byte for byte', () => {
    const document = sentDiagram();
    const read = readDiagram(throughJson(writeDiagram(document)))!;
    expect(read.document).toEqual(document);
    expect(JSON.stringify(writeDiagram(read.document))).toBe(
      JSON.stringify(writeDiagram(document))
    );
  });

  it('drops a plan or a way that does not read, and keeps the step and the rest of its source', () => {
    const written = throughJson(writeDiagram(sentDiagram()));
    written.steps[3].source.plan = 7;
    written.steps[3].source.way = '';
    written.steps[3].source.sentence = 3;
    const step = stepsIn(readDiagram(written)!.document)[3];
    expect(step.source).toMatchObject({ kind: 'references-step', card: 2 });
    expect(step.source).not.toHaveProperty('plan');
    expect(step.source).not.toHaveProperty('way');
    expect(step.source).not.toHaveProperty('sentence');
  });

  it('keeps the marks a step pulled (17d), and drops a choice that does not read alone', () => {
    const read = stepsIn(readDiagram(throughJson(writeDiagram(sentDiagram())))!.document);
    expect(read[4]!.source).toMatchObject({ marks: { letters: false, highlights: true } });
    expect(read[0]!.source).not.toHaveProperty('marks');
    for (const marks of [{ letters: 'no', highlights: true }, { letters: false }, 'none', null]) {
      const written = throughJson(writeDiagram(sentDiagram()));
      written.steps[4].source.marks = marks;
      const step = stepsIn(readDiagram(written)!.document)[4]!;
      expect(step.source).toMatchObject({ kind: 'references-step', plan: '{"planner":"p"}' });
      expect(step.source).not.toHaveProperty('marks');
    }
  });

  it('reads a card’s recorded sentence as a step’s text is read: XML-clean', () => {
    const written = throughJson(writeDiagram(sentDiagram()));
    written.steps[3].source.sentence = 'Fold\u0000 P';
    expect(stepsIn(readDiagram(written)!.document)[3]!.source).toMatchObject({
      sentence: 'Fold P',
    });
  });

  it('keeps a card drawn with a primitive this build does not draw, locked and verbatim', () => {
    const written = throughJson(writeDiagram(sentDiagram()));
    patchModel(written.steps[0].picture, (model) =>
      model.primitives.push({ kind: 'hinge', at: [0.5, 0.5] })
    );
    const read = readDiagram(written)!;
    expect(stepsIn(read.document)[0].unknown).toEqual(written.steps[0]);
    expect(stepsIn(throughJson(writeDiagram(read.document)))[0]).toEqual(written.steps[0]);
  });

  it('drops a card whose drawing does not read, and keeps the link and the words', () => {
    const written = throughJson(writeDiagram(sentDiagram()));
    patchModel(written.steps[0].picture, (model) => (model.primitives[1].to = [1, 'a']));
    const step = stepsIn(readDiagram(written)!.document)[0];
    expect(step).toMatchObject({ source: { kind: 'references-step' }, picture: null });
    expect(step.text).toBe('Fold the bottom edge to the top.');
  });

  it.each([
    ['no rim', (source: WrittenSource) => (source.region.boundary = [])],
    ['an empty fingerprint', (source: WrittenSource) => (source.fingerprint = '')],
    ['a mode that is not a word', (source: WrittenSource) => (source.mode = 3)],
    [
      'a setting that is not a switch',
      (source: WrittenSource) => (source.settings.precreaseGrid = 'yes'),
    ],
    ['a card numbered zero', (source: WrittenSource) => (source.card = 0)],
    ['a line whose normal is not a unit', (source: WrittenSource) => (source.line.n = [3, 4])],
    ['no side', (source: WrittenSource) => delete source.side],
  ])('drops a source with %s, and the picture with it; the words stay', (_label, damage) => {
    const written = throughJson(writeDiagram(sentDiagram()));
    damage(written.steps[0].source);
    const step = stepsIn(readDiagram(written)!.document)[0];
    expect(step).toMatchObject({
      source: null,
      picture: null,
      text: 'Fold the bottom edge to the top.',
    });
    expect(step.unknown).toBeUndefined();
  });

  // Decision 1 of the launch review: what a newer build adds is carried and
  // locked, never dropped on save.
  it.each([
    ['a mode it has no name for', (source: WrittenSource) => (source.mode = 'guess')],
    ['a side it has no name for', (source: WrittenSource) => (source.side = 'both')],
    ['a field of the source', (source: WrittenSource) => (source.difficulty = 'easy')],
    ['a field of the region', (source: WrittenSource) => (source.region.layer = 2)],
    [
      'a planner setting it has no name for',
      (source: WrittenSource) => (source.settings.allowPleats = true),
    ],
    ['a field of the line', (source: WrittenSource) => (source.line.through = [0, 0])],
    [
      'a field of the marks it pulled',
      (source: WrittenSource) =>
        (source.marks = { letters: true, highlights: true, arrows: false }),
    ],
    [
      'a thumbnail line of a role it has no name for',
      (source: WrittenSource) => (source.thumbnail.strokes[0].role = 'cut'),
    ],
  ])('carries, locked and as it came, a source with %s', (_label, patch) => {
    const written = throughJson(writeDiagram(sentDiagram()));
    patch(withOwnThumbnail(written, written.steps[0].source));
    const read = readDiagram(written)!;
    expect(stepsIn(read.document)[0].unknown).toEqual(written.steps[0]);
    expect(throughJson(writeDiagram(read.document))).toEqual(written);
  });

  it('keeps a card only as a References step’s picture, and a step diagram only there', () => {
    const written = throughJson(writeDiagram(sentDiagram()));
    written.steps[0].picture = scenePicture();
    written.steps[1].source = throughJson(cpStep('x').source);
    written.steps[1].picture = stepDiagramPicture();
    const steps = stepsIn(readDiagram(written)!.document);
    expect(steps[0].picture).toBeNull();
    expect(steps[1]).toMatchObject({ source: { kind: 'cp' }, picture: null });
  });
});

describe('turns between steps (D22)', () => {
  function turning() {
    const ids = sequentialIds();
    let diagram = createDiagram({ title: 'Crane', newId: ids });
    diagram = insertSteps(
      diagram,
      [
        createStep(ids),
        createTurn({ kind: 'turn-over', axis: 'horizontal' }, ids),
        createStep(ids),
        createTurn({ kind: 'rotate', rotate: { amount: 'eighth', direction: 'ccw' } }, ids),
      ],
      0
    );
    return diagram;
  }

  it('writes a turn as what it is and reads it back in its place', () => {
    const diagram = turning();
    const written = throughJson(writeDiagram(diagram));
    expect(written.steps[1]).toEqual({ id: 'turn-3', kind: 'turn-over', axis: 'horizontal' });
    expect(written.steps[3]).toEqual({
      id: 'turn-5',
      kind: 'rotate',
      rotate: { amount: 'eighth', direction: 'ccw' },
    });
    expect(readDiagram(written)!.document).toEqual(diagram);
  });

  it('turns over side to side, or a quarter clockwise, when a turn does not say', () => {
    const written = throughJson(writeDiagram(turning()));
    delete written.steps[1].axis;
    delete written.steps[3].rotate;
    const read = readDiagram(written)!.document.steps;
    expect(read[1]).toEqual({ id: 'turn-3', kind: 'turn-over', axis: 'vertical' });
    expect(read[3]).toEqual({
      id: 'turn-5',
      kind: 'rotate',
      rotate: { amount: 'quarter', direction: 'cw' },
    });
  });

  it('carries a newer build’s turn whole and locked: a kind, a field or a value this build does not know', () => {
    for (const newer of [
      { id: 'turn-3', kind: 'spin', axis: 'vertical' },
      { id: 'turn-3', kind: 'turn-over', axis: 'vertical', speed: 2 },
      { id: 'turn-3', kind: 'turn-over', axis: 'diagonal' },
      { id: 'turn-3', kind: 'rotate', rotate: { amount: 'third', direction: 'cw' } },
    ]) {
      const written = throughJson(writeDiagram(turning()));
      written.steps[1] = newer;
      const read = readDiagram(written)!.document;
      const carried = read.steps[1]!;
      // Still a turn: it takes no number, and the step after it is step 2.
      expect(isTurn(carried) && isLockedTurn(carried)).toBe(true);
      expect(carried).toMatchObject({ id: 'turn-3', unknown: newer });
      expect(stepNumber(read, read.steps[2]!.id)).toBe(2);
      // Written back exactly as it came.
      expect(throughJson(writeDiagram(read)).steps[1]).toEqual(newer);
    }
  });

  it('leaves out a turn that does not read, and keeps the rest', () => {
    const written = throughJson(writeDiagram(turning()));
    written.steps[1] = { id: 'turn-3', kind: 'turn-over', axis: 7 };
    written.steps[3] = { kind: 'rotate' };
    const read = readDiagram(written)!.document;
    expect(read.steps.map((entry) => entry.id)).toEqual(['step-2', 'step-4']);
  });

  it('writes a preset turn byte for byte as before angles, and round-trips one of its own angle', () => {
    const diagram = turning();
    expect(JSON.stringify(throughJson(writeDiagram(diagram)).steps[3])).toBe(
      '{"id":"turn-5","kind":"rotate","rotate":{"amount":"eighth","direction":"ccw"}}'
    );
    const angled = setTurn(diagram, 'turn-5', {
      kind: 'rotate',
      rotate: { amount: 'degrees', degrees: 135, direction: 'cw' },
    });
    const written = throughJson(writeDiagram(angled));
    expect(JSON.stringify(written.steps[3])).toBe(
      '{"id":"turn-5","kind":"rotate","rotate":{"degrees":135,"direction":"cw"}}'
    );
    expect(readDiagram(written)!.document).toEqual(angled);
    // Given its preset back, the file is the one it was.
    const back = setTurn(angled, 'turn-5', {
      kind: 'rotate',
      rotate: withTurnPreset({ amount: 'degrees', degrees: 135, direction: 'ccw' }, 'eighth'),
    });
    expect(JSON.stringify(writeDiagram(back))).toBe(JSON.stringify(writeDiagram(diagram)));
  });

  it('writes a rotation by an exact angle — a Fold rotate step’s, pulled in — with its degrees, and reads it back', () => {
    const ids = sequentialIds();
    // Fold keeps an angle to a millionth (`turnRotationOfDegrees`): a third of 100°, as its Rotate tool makes it.
    const diagram = insertSteps(
      createDiagram({ title: 'Crane', newId: ids }),
      [
        createStep(ids),
        createTurn(
          { kind: 'rotate', rotate: { amount: 'degrees', degrees: 33.333333, direction: 'cw' } },
          ids
        ),
      ],
      0
    );
    const written = throughJson(writeDiagram(diagram));
    expect(JSON.stringify(written.steps[1])).toBe(
      '{"id":"turn-3","kind":"rotate","rotate":{"degrees":33.333333,"direction":"cw"}}'
    );
    expect(readDiagram(written)!.document).toEqual(diagram);
  });

  it('reads a turn as the Fold launch build wrote it, `amount: degrees` beside its angle, any angle below a whole turn', () => {
    for (const degrees of [30, 270, 90]) {
      const written = throughJson(writeDiagram(turning()));
      written.steps[1] = {
        id: 'turn-3',
        kind: 'rotate',
        rotate: { amount: 'degrees', degrees, direction: 'cw' },
      };
      const read = readDiagram(written)!.document.steps[1]!;
      expect(isTurn(read) && !isLockedTurn(read) && read.kind === 'rotate' && read.rotate).toEqual({
        amount: 'degrees',
        degrees,
        direction: 'cw',
      });
    }
  });

  it('carries, locked, a turn past a whole turn or finer than a millionth, never as a preset', () => {
    for (const rotate of [
      { degrees: 360, direction: 'cw' },
      { degrees: 0.0000005, direction: 'cw' },
      { amount: 'degrees', direction: 'cw' },
      { amount: 'degrees', degrees: 360, direction: 'cw' },
    ]) {
      const written = throughJson(writeDiagram(turning()));
      written.steps[3] = { id: 'turn-5', kind: 'rotate', rotate };
      const carried = readDiagram(written)!.document.steps[3]!;
      expect(isTurn(carried) && isLockedTurn(carried), JSON.stringify(rotate)).toBe(true);
      expect(throughJson(writeDiagram(readDiagram(written)!.document)).steps[3]).toEqual(
        written.steps[3]
      );
    }
  });

  it('leaves out a turn that says both a preset and an angle, or no angle above none', () => {
    for (const rotate of [
      { amount: 'half', degrees: 180, direction: 'cw' },
      { amount: 'quarter', degrees: 30, direction: 'cw' },
      { degrees: -90, direction: 'cw' },
      { degrees: 0, direction: 'ccw' },
      { amount: 'degrees', degrees: 0, direction: 'cw' },
    ]) {
      const written = throughJson(writeDiagram(turning()));
      written.steps[3] = { id: 'turn-5', kind: 'rotate', rotate };
      expect(
        readDiagram(written)!.document.steps.map((entry) => entry.id),
        JSON.stringify(rotate)
      ).toEqual(['step-2', 'turn-3', 'step-4']);
    }
  });
});

describe('a linked step’s layer order', () => {
  // The fixture is this writer's output from before layer orders existed,
  // written by the commit that added this test, ahead of the feature: a
  // diagram with no record keeps those bytes, written fresh or read back.
  const WRITTEN_BEFORE_LAYER_ORDERS = './__fixtures__/layer-order-zero-bytes.diagram.json';

  it('writes a diagram with no layer order exactly as before layer orders existed', async () => {
    const fresh = throughJson(writeDiagram(linkedDiagram()));
    expect(fresh.page.flowContinuation).toBe('stacked');
    expect(fresh.page.stepNumbers).toBe('ink');
    expect(fresh.page.stepNumberDisplay).toBe('apart');
    expect(fresh.page.customSize).toEqual({ widthMm: 210, heightMm: 297 });
    // Recreate the page setup at the time of the frozen fixture.
    delete fresh.page.flowContinuation;
    delete fresh.page.stepNumbers;
    delete fresh.page.stepNumberDisplay;
    delete fresh.page.customSize;
    const written = JSON.stringify(fresh, null, 2);
    await expect(written).toMatchFileSnapshot(WRITTEN_BEFORE_LAYER_ORDERS);
    const again = throughJson(writeDiagram(readDiagram(JSON.parse(written))!.document));
    // Read back, it says where its numbers go, as every file saved before that could be chosen reads: at the corner.
    expect(again.page.stepNumbers).toBe('box');
    expect(again.page.stepNumberDisplay).toBe('apart');
    delete again.page.stepNumbers;
    delete again.page.stepNumberDisplay;
    // And a custom size's sides, A4's, as every file saved before there was one reads.
    expect(again.page.customSize).toEqual({ widthMm: 210, heightMm: 297 });
    delete again.page.customSize;
    expect(JSON.stringify(again, null, 2)).toBe(written);
  });

  const RECORD =
    '{"v":1,"faces":[{"at":[-0.25,0.1],"area":0.125},{"at":[0.3,-0.2],"area":0.25}],"constraints":[[0,1,1]],"order":[[1,0,-1]]}';

  /** The linked diagram with its flat step (the second) constrained: `layerOrder` on its source. */
  function constrainedDiagram(layerOrder: unknown = RECORD) {
    const diagram = linkedDiagram();
    const [first, flat, ...rest] = stepsIn(diagram);
    const source = { ...(flat!.source as DiagramCpSource), layerOrder } as DiagramCpSource;
    return { ...diagram, steps: [first!, { ...flat!, source }, ...rest] };
  }

  it('round-trips a step’s layer order on its source, byte for byte, the step unlocked', () => {
    const written = throughJson(writeDiagram(constrainedDiagram()));
    expect(written.steps[1].source.layerOrder).toBe(RECORD);
    // After the fields it had before, so a step without one is written as it was.
    expect(Object.keys(written.steps[1].source).at(-1)).toBe('layerOrder');
    const read = readDiagram(written)!;
    const step = stepsIn(read.document)[1]!;
    expect(step.unknown).toBeUndefined();
    expect((step.source as DiagramCpSource).layerOrder).toBe(RECORD);
    expect(JSON.stringify(throughJson(writeDiagram(read.document)))).toBe(JSON.stringify(written));
  });

  it('leaves the field out of a step that has none (the fourth zero-bytes rule)', () => {
    const written = throughJson(writeDiagram(constrainedDiagram()));
    expect(
      written.steps.filter((step: { source: object }) => 'layerOrder' in step.source)
    ).toHaveLength(1);
  });

  it('keeps a step’s layer order whatever the step is shown as, 3D included', () => {
    const written = throughJson(writeDiagram(constrainedDiagram()));
    written.steps[1].source.render = {
      mode: 'folded-3d',
      camera: { yaw: 0.5, pitch: -0.4, zoom: 1.2 },
      side: 'front',
    };
    written.steps[1].source.remembered = {};
    const step = stepsIn(readDiagram(written)!.document)[1]!;
    expect(step.unknown).toBeUndefined();
    expect((step.source as DiagramCpSource).layerOrder).toBe(RECORD);
  });

  it.each([
    ['a later version', JSON.stringify({ ...JSON.parse(RECORD), v: 2 })],
    ['a field it has no name for', JSON.stringify({ ...JSON.parse(RECORD), chosenBy: 'count' })],
    [
      'more than this build keeps',
      JSON.stringify({ ...JSON.parse(RECORD), pad: 'x'.repeat(1024 * 1024) }),
    ],
  ])(
    'locks a step whose record is a newer build’s — %s — keeps its picture, and writes it back unchanged',
    (_label, layerOrder) => {
      const written = throughJson(writeDiagram(constrainedDiagram(layerOrder)));
      const ours = stepsIn(readDiagram(throughJson(writeDiagram(linkedDiagram())))!.document)[1]!;
      const read = readDiagram(written)!;
      const step = stepsIn(read.document)[1]!;
      expect(step.unknown).toEqual(written.steps[1]);
      // It shows what this build reads of it: its picture, as its link says.
      expect(step.picture).toEqual(ours.picture);
      expect((step.source as DiagramCpSource).render).toEqual(
        (ours.source as DiagramCpSource).render
      );
      expect(read.readOnly).toBe(false);
      expect(stepsIn(read.document).filter((entry) => entry.unknown !== undefined)).toHaveLength(1);
      expect(JSON.stringify(throughJson(writeDiagram(read.document)))).toBe(
        JSON.stringify(written)
      );
    }
  );

  it('is kept, locked and verbatim, by a build that reads no layer order: as any source field it has no name for', () => {
    // A build before layer orders knows no `layerOrder` (`SOURCE_KEYS.cp`): `hologram` stands for it here.
    const written = throughJson(writeDiagram(linkedDiagram()));
    written.steps[1].source.hologram = RECORD;
    const older = readDiagram(written)!;
    expect(stepsIn(older.document)[1]!.unknown).toEqual(written.steps[1]);
    expect(JSON.stringify(throughJson(writeDiagram(older.document)))).toBe(JSON.stringify(written));
  });

  it.each([
    ['not a string', { v: 1 }],
    ['not JSON', '{"v":1,'],
    [
      'a constraint past its faces',
      JSON.stringify({ ...JSON.parse(RECORD), constraints: [[0, 5, 1]] }),
    ],
  ])(
    'drops a record that does not read — %s — alone: the step keeps its picture and stays unlocked',
    (_label, layerOrder) => {
      const written = throughJson(writeDiagram(constrainedDiagram(layerOrder)));
      const ours = stepsIn(readDiagram(throughJson(writeDiagram(linkedDiagram())))!.document)[1]!;
      const step = stepsIn(readDiagram(written)!.document)[1]!;
      expect(step.unknown).toBeUndefined();
      expect(step.source).toEqual(ours.source);
      expect(step.picture).toEqual(ours.picture);
    }
  );

  it('stores a capture’s layer order as the reader reads it', () => {
    const source = {
      ...(cpStep('s', { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 })
        .source as DiagramCpSource),
      layerOrder: RECORD,
    };
    expect(storedCpSource(source)?.layerOrder).toBe(RECORD);
    expect(storedCpSource({ ...source, layerOrder: '{"v":1}' })).not.toHaveProperty('layerOrder');
  });
});

// The face a linked step's fold holds still (`implementation-plans/hold-still-face.md`, build decision 11).
describe('a linked step’s held face', () => {
  /** The linked diagram with its flat step (the second) holding `held`. */
  function heldDiagram(held: unknown) {
    const diagram = linkedDiagram();
    const [first, flat, ...rest] = stepsIn(diagram);
    const source = { ...(flat!.source as DiagramCpSource), held } as DiagramCpSource;
    return { ...diagram, steps: [first!, { ...flat!, source }, ...rest] };
  }

  it.each([
    ['the middle of its paper', 'middle'],
    ['a picked spot', { at: [137.5, -12.25] }],
    ['a spot picked for it alone', { at: [137.5, -12.25], own: true }],
  ])('round-trips a step holding %s, last on its source, the step unlocked', (_label, held) => {
    const written = throughJson(writeDiagram(heldDiagram(held)));
    expect(written.steps[1].source.held).toEqual(held);
    expect(Object.keys(written.steps[1].source).at(-1)).toBe('held');
    const read = readDiagram(written)!;
    const step = stepsIn(read.document)[1]!;
    expect(step.unknown).toBeUndefined();
    expect((step.source as DiagramCpSource).held).toEqual(held);
    expect(JSON.stringify(throughJson(writeDiagram(read.document)))).toBe(JSON.stringify(written));
  });

  it('writes nothing for a step captured before held faces: it keeps face 1, and its bytes', () => {
    const written = throughJson(writeDiagram(linkedDiagram()));
    expect(
      written.steps.filter((step: { source?: object }) => step.source && 'held' in step.source)
    ).toHaveLength(0);
    expect(
      (stepsIn(readDiagram(written)!.document)[1]!.source as DiagramCpSource).held
    ).toBeUndefined();
  });

  it.each([
    ['a word it has no name for', 'top'],
    ['a field it has no name for', { at: [1, 2], face: 3 }],
  ])(
    'locks a step whose held face is a newer build’s — %s — and writes it back unchanged',
    (_label, held) => {
      const written = throughJson(writeDiagram(heldDiagram(held)));
      const read = readDiagram(written)!;
      expect(stepsIn(read.document)[1]!.unknown).toEqual(written.steps[1]);
      expect(read.readOnly).toBe(false);
      expect(JSON.stringify(throughJson(writeDiagram(read.document)))).toBe(
        JSON.stringify(written)
      );
    }
  );

  it.each([
    ['not a spot', 7],
    ['a spot of one number', { at: [1] }],
    ['a spot past the numbers', { at: [1, null] }],
    ['no spot at all', {}],
  ])(
    'drops a held face that does not read — %s — alone: the step reads as one captured before them',
    (_label, held) => {
      const written = throughJson(writeDiagram(heldDiagram(held)));
      const ours = stepsIn(readDiagram(throughJson(writeDiagram(linkedDiagram())))!.document)[1]!;
      const step = stepsIn(readDiagram(written)!.document)[1]!;
      expect(step.unknown).toBeUndefined();
      expect(step.source).toEqual(ours.source);
    }
  );

  it.each([
    ['false', false],
    ['a word', 'yes'],
    ['a number', 1],
    ['null', null],
  ])(
    'reads a spot whose own is %s as one that follows its sheet: the step unlocked, written without it',
    (_label, own) => {
      const written = throughJson(writeDiagram(heldDiagram({ at: [3, 4], own })));
      const read = readDiagram(written)!;
      const step = stepsIn(read.document)[1]!;
      expect(step.unknown).toBeUndefined();
      expect((step.source as DiagramCpSource).held).toEqual({ at: [3, 4] });
      expect(throughJson(writeDiagram(read.document)).steps[1].source.held).toEqual({ at: [3, 4] });
    }
  );

  it('stores a capture’s held face as the reader reads it', () => {
    const source = cpStep('s', { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 })
      .source as DiagramCpSource;
    expect(storedCpSource({ ...source, held: 'middle' })?.held).toBe('middle');
    expect(storedCpSource({ ...source, held: { at: [3, 4] } })?.held).toEqual({ at: [3, 4] });
    // A face picked for the step alone keeps saying so through every capture and pose.
    expect(storedCpSource({ ...source, held: { at: [3, 4], own: true } })?.held).toEqual({
      at: [3, 4],
      own: true,
    });
  });
});

describe('a step’s own pattern in the file', () => {
  const RENDERS: DiagramCpRender[] = [
    { mode: 'crease-pattern', rotationDeg: 0 },
    { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 },
  ];
  /** Two steps of one pattern, one shown each way, a third of its own, and a step linked to Edit's. */
  function ownedDiagram() {
    const steps = [
      ownedStep('step-a', 'asset-cp', RENDERS[0]),
      ownedStep('step-b', 'asset-cp', RENDERS[1]),
      ownedStep('step-c', 'asset-other', RENDERS[0]),
      cpStep('step-linked', RENDERS[0]),
    ];
    const diagram = createDiagram({ title: 'Own', newId: sequentialIds() });
    return {
      ...insertSteps(diagram, steps, 0),
      assets: {
        'asset-cp': cpDocumentAsset('asset-cp'),
        'asset-other': cpDocumentAsset('asset-other', 12.5),
      },
    };
  }
  const written = () => throughJson(writeDiagram(ownedDiagram()));
  const patterns = (document: ReturnType<typeof ownedDiagram>) =>
    stepsIn(document).map((step) => (step.source as DiagramCpSource).pattern);

  it('comes back whole: the same steps and patterns, saved again byte for byte', () => {
    const { document, readOnly } = readDiagram(written())!;
    expect(readOnly).toBe(false);
    expect(stepsIn(document).every((step) => step.unknown === undefined)).toBe(true);
    expect(document.assets).toEqual(ownedDiagram().assets);
    expect(document.steps).toEqual(ownedDiagram().steps);
    expect(JSON.stringify(throughJson(writeDiagram(document)))).toBe(JSON.stringify(written()));
  });

  it('writes the pattern once for the steps that share it, as one string', () => {
    const { assets } = written();
    expect(Object.keys(assets)).toEqual(['asset-cp', 'asset-other']);
    expect(assets['asset-cp']).toEqual(cpDocumentAsset('asset-cp'));
    expect(typeof assets['asset-cp'].document).toBe('string');
  });

  // Two sources are compared as JSON: a key in another place would read as an edit.
  it('names the pattern right after the source’s kind, and says nothing on a linked step', () => {
    const [own, , , linked] = written().steps;
    expect(Object.keys(own.source).slice(0, 3)).toEqual(['kind', 'pattern', 'scope']);
    expect('pattern' in linked.source).toBe(false);
    const read = stepsIn(readDiagram(written())!.document);
    expect('pattern' in read[3]!.source!).toBe(false);
    const { pattern, ...rest } = read[0]!.source as DiagramCpSource;
    expect(JSON.stringify(storedCpSource({ ...rest, pattern }))).toBe(
      JSON.stringify(read[0]!.source)
    );
  });

  it('keeps the name of a pattern that is gone, or is no pattern: never a link to Edit’s', () => {
    for (const assets of [{}, { 'asset-cp': { ...rasterAsset('asset-cp', 4, 4) } }] as Record<
      string,
      KnownDiagramAsset
    >[]) {
      const file = { ...written(), assets };
      const { document } = readDiagram(file)!;
      expect(stepsIn(document).every((step) => step.unknown === undefined)).toBe(true);
      expect(patterns(document as ReturnType<typeof ownedDiagram>)).toEqual([
        'asset-cp',
        'asset-cp',
        'asset-other',
        undefined,
      ]);
      expect(throughJson(writeDiagram(document)).steps).toEqual(file.steps);
    }
  });

  it('leaves out a pattern no step names', () => {
    const { document } = readDiagram(written())!;
    const without = { ...document, steps: document.steps.slice(0, 2) };
    expect(Object.keys(throughJson(writeDiagram(without)).assets)).toEqual(['asset-cp']);
  });

  it.each([
    ['longer than a file takes', { document: 'x'.repeat(CP_DOCUMENT_MAX_BYTES + 1) }],
    ['with a field it has no name for', { sheets: 2 }],
    ['that says what it holds another way', { document: { lines: [] } }],
    ['of a kind it does not know', { kind: 'cp-document-2' }],
  ])('locks the steps of a pattern %s, and saves them and it unchanged', (_label, patch) => {
    const file = written();
    Object.assign(file.assets['asset-cp'], patch);
    const { document, readOnly } = readDiagram(file)!;
    expect(readOnly).toBe(false);
    expect(document.assets['asset-cp']).toEqual({
      id: 'asset-cp',
      unknown: file.assets['asset-cp'],
    });
    expect(stepsIn(document).map((step) => step.unknown)).toEqual([
      file.steps[0],
      file.steps[1],
      undefined,
      undefined,
    ]);
    expect(JSON.stringify(throughJson(writeDiagram(document)))).toBe(JSON.stringify(file));
  });

  it.each([
    ['null', null],
    ['an empty name', ''],
    ['a record', { asset: 'asset-cp', sheet: 1 }],
  ])('locks a step whose pattern is %s, rather than link it to Edit’s', (_label, pattern) => {
    const file = written();
    file.steps[0].source.pattern = pattern;
    const { document } = readDiagram(file)!;
    expect(stepsIn(document)[0]!.unknown).toEqual(file.steps[0]);
    expect(throughJson(writeDiagram(document)).steps[0]).toEqual(file.steps[0]);
  });

  it('keeps a pattern only a newer build’s step names', () => {
    const file = written();
    file.steps = [{ ...file.steps[2], source: { ...file.steps[2].source, sheets: ['x'] } }];
    const { document } = readDiagram(file)!;
    expect(stepsIn(document)[0]!.unknown).toBeDefined();
    expect(Object.keys(throughJson(writeDiagram(document)).assets)).toEqual(['asset-other']);
  });

  it('opens and saves with the whole project file', () => {
    const project = createNativeProjectFile({
      workspaceTitle: 'Own',
      filename: 'own.osf',
      path: null,
      designs: [],
      diagrams: [writeDiagram(ownedDiagram())],
      appVersion: '0',
    });
    const opened = parseNativeProjectFile(serializeNativeProjectFile(project));
    const { document } = readDiagram(opened.workspace.diagrams![0])!;
    expect(document.assets).toEqual(ownedDiagram().assets);
    expect(patterns(document as ReturnType<typeof ownedDiagram>)).toEqual(patterns(ownedDiagram()));
  });
});

it.each([2, 4])('round trips spatial amount %s and locks an unknown spatial version', (amount) => {
  const written = throughJson(writeDiagram(linkedDiagram()));
  written.steps[2].source.render.spread = { kind: 'spatial', version: 1, amount };
  const read = readDiagram(written)!;
  expect((stepsIn(read.document)[2]!.source as DiagramCpSource).render).toMatchObject({
    spread: { kind: 'spatial', version: 1, amount },
  });
  expect(throughJson(writeDiagram(read.document)).steps[2].source.render.spread).toEqual(
    written.steps[2].source.render.spread
  );
  written.steps[2].source.render.spread.version = 2;
  const shared = readDiagram(written)!;
  expect(stepsIn(shared.document)[2]!.unknown).toBeUndefined();
  expect(throughJson(writeDiagram(shared.document)).steps[2].source.render.spread.version).toBe(2);
  written.steps[2].source.render.spread.version = 3;
  expect(stepsIn(readDiagram(written)!.document)[2]!.unknown).toBeDefined();
});
