import { unzipSync } from 'fflate';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createDiagram,
  createStep,
  insertSteps,
  PAGE_SETTINGS,
  type DiagramDocument,
  type DiagramStep,
  type KnownDiagramAnnotation,
} from '../../diagram/document/diagramDocument';
import { cpStep } from '../../diagram/document/diagramSteps.fixtures';
import { DEFAULT_DIAGRAM_EXPORT_SETTINGS } from '../../diagram/export/diagramExportSettings';
import type { PdfWriter } from '../../diagram/export/diagramPdf';
import * as stepFiles from '../../diagram/export/stepFiles';
import type { DiagramExportDependencies } from '../../diagram/export/useDiagramExport';
import { FIXTURE_FONTS, fixtureSubsetter } from '../../diagram/fonts/diagramFonts.fixtures';
import type { FontSubsetter } from '../../diagram/fonts/fontSubset';
import * as diagramPages from '../../diagram/pages/diagramPages';
import { overflowingDiagram } from '../../diagram/pages/pageOverflow.fixtures';
import { readBoolean, removeKey, storageKey, STORAGE_KEYS, writeBoolean } from '../../lib/storage';
import type { FileService } from '../../platform/fileService';
import { useSettingsStore } from '../../store/settingsStore';
import { accessibleName, allByRole, byRole } from '../../test/roleQueries';
import { TooltipProvider } from '../ui/Tooltip';
import { useDiagramExportUiStore } from '../../store/diagramExportUiStore';
import { useLayoutStore } from '../../store/layoutStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { DiagramExportDialog, DiagramExportModal } from './DiagramExportModal';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { track, toastSuccess, reportError, appleMobile } = vi.hoisted(() => ({
  track: vi.fn(),
  toastSuccess: vi.fn(),
  reportError: vi.fn(),
  appleMobile: { value: false },
}));
vi.mock('../../monitoring', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../monitoring')>()),
  reportError,
}));
// An iPad's canvas: 4,096² px in all.
vi.mock('../../platform/runtime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/runtime')>()),
  isAppleMobilePlatform: () => appleMobile.value,
}));
vi.mock('../../analytics/runtime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../analytics/runtime')>()),
  track,
}));
vi.mock('sonner', () => ({ toast: { success: toastSuccess, error: vi.fn() } }));
// Fold's code, as the gateway imports it: the pages of the last two tabs (`DiagramFoldPage.test.tsx`).
vi.mock('../../workspaces/foldEntry', async () => {
  const { PreviewDialogPage } = await import('../ui/PreviewDialog');
  const pageSaying =
    (confirm: string) =>
    ({ active, close }: { active: boolean; close: () => void }) => (
      <PreviewDialogPage
        active={active}
        onClose={close}
        onSubmit={() => undefined}
        busy={false}
        preview={null}
        options={null}
        footer={<button type="submit">{confirm}</button>}
      />
    );
  return {
    DiagramVideoExportPage: pageSaying('Export video'),
    DiagramWebPageExportPage: pageSaying('Export web page'),
  };
});

let subsetter: FontSubsetter;
beforeAll(async () => {
  subsetter = await fixtureSubsetter();
});

function diagram(text = 'Fold in half.'): DiagramDocument {
  return insertSteps(
    createDiagram({ title: 'Crane' }),
    [
      { ...cpStep('step-a'), text },
      { ...createStep(() => 'step-empty'), text: 'Nothing yet.' },
      cpStep('step-b'),
    ],
    0
  );
}

/** What ends the badges of the tabs that came last. */
const VIDEO_SEEN = storageKey(STORAGE_KEYS.diagramVideoSeen);
const WEB_PAGE_SEEN = storageKey(STORAGE_KEYS.diagramWebPageSeen);

let host: HTMLDivElement;
let root: Root;
let saveBinaryFile: ReturnType<typeof vi.fn>;
let saveTextFile: ReturnType<typeof vi.fn>;
let writePdf: ReturnType<typeof vi.fn<PdfWriter>>;
let dependencies: DiagramExportDependencies;

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  useSettingsStore.setState({ diagramExport: DEFAULT_DIAGRAM_EXPORT_SETTINGS });
  useDiagramExportUiStore.setState({ request: null, held: false });
  writeBoolean(VIDEO_SEEN, true);
  writeBoolean(WEB_PAGE_SEEN, true);
  saveBinaryFile = vi.fn(async (options: { suggestedName: string }) => ({
    name: options.suggestedName,
    path: null,
  }));
  saveTextFile = vi.fn(async (options: { suggestedName: string }) => ({
    name: options.suggestedName,
    path: null,
  }));
  writePdf = vi.fn<PdfWriter>(async () => new Uint8Array([0x25, 0x50, 0x44, 0x46]));
  dependencies = {
    load: async () => ({ fonts: FIXTURE_FONTS, subsetter }),
    writePdf,
    fileService: () => ({ saveBinaryFile, saveTextFile }) as unknown as FileService,
  };
  track.mockClear();
  toastSuccess.mockClear();
  reportError.mockClear();
  appleMobile.value = false;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

/** The window its store has open, on `document`. */
function OpenDialog({ document }: { document: DiagramDocument }) {
  const request = useDiagramExportUiStore((state) => state.request);
  if (!request) return null;
  return (
    <DiagramExportDialog
      key={request.id}
      request={request}
      diagram={document}
      dependencies={dependencies}
    />
  );
}

async function open(document: DiagramDocument = diagram()) {
  act(() => useDiagramExportUiStore.getState().open({ returnFocus: null, loadId: 0 }));
  act(() =>
    root.render(
      <TooltipProvider>
        <OpenDialog document={document} />
      </TooltipProvider>
    )
  );
  // The fonts load, then the pages lay out.
  await act(async () => {});
  await act(async () => {});
}

const button = (name: string) =>
  [...host.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === name)!;
/** The page on show's: another tab's stays behind it. */
const exportButton = () =>
  [...host.querySelectorAll<HTMLButtonElement>('button[type="submit"]')].find(
    (candidate) => !candidate.closest('[hidden]')
  )!;
const tab = (name: string) => byRole(host, 'tab', name) as HTMLButtonElement;
const shownTab = () => host.querySelector('[role="tab"][aria-selected="true"]')?.textContent;
const caption = () => host.querySelector('p[aria-live="polite"]')!.textContent;
const notice = () => host.querySelector('[role="status"]')?.textContent ?? '';
const radio = (name: string) =>
  [...host.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find((card) =>
    card.textContent?.includes(name)
  )!;

async function click(element: HTMLElement) {
  await act(async () => {
    element.click();
  });
  await act(async () => {});
}

/** Turns to a tab as a press on it does. */
async function choose(name: string) {
  await act(async () => {
    tab(name).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
  });
  await act(async () => {});
}

describe('DiagramExportDialog', () => {
  it('says nothing of a flow step past its place, which the page shows as it prints', async () => {
    await open(overflowingDiagram(subsetter).overflowing);
    expect(host.querySelector('[data-overflow]')).toBeNull();
    expect(host.querySelector('[data-outside-margin]')).toBeNull();
    expect(notice()).not.toMatch(/no longer fit|Re-pack/);
  });

  it('says which steps refer to one that was deleted, on the pages and in the step files', async () => {
    const lost = (text: string) => ({
      text,
      links: [{ start: text.length - 1, end: text.length, steps: null, between: '' }],
    });
    const written = insertSteps(
      createDiagram({ title: 'Crane' }),
      ['step-a', 'step-b', 'step-c'].map((id) => ({ ...cpStep(id), text: 'Repeat step ?' })),
      0
    );
    await open({ ...written, stepLinks: { 'step-b': lost('Repeat step ?') } });
    const one = 'A step that step 2 refers to was deleted, so its number prints as “?”.';
    expect(notice()).toContain(one);
    await choose('Step files');
    expect(notice()).toContain(one);
  });

  it('opens on a PDF of the pages: one shown, its size, and the steps that print blank', async () => {
    await open();
    expect(host.querySelector('img')?.getAttribute('src')).toMatch(/^data:image\/svg\+xml/);
    expect(caption()).toBe('210 × 297 mm · 1 page');
    expect(notice()).toContain('Step 2 has no picture and will print as blank space.');
    expect(exportButton().textContent).toBe('Export PDF');
    expect(exportButton().disabled).toBe(false);
    // The setup it lays out, and the name the save is offered.
    expect(host.textContent).toContain('Page setupA4 Portrait · Flow, 9 steps per page');
    expect(host.textContent).toContain('Crane.pdf');
    await choose('Step files');
    expect(host.textContent).toContain('Crane.zip');
  });

  it('lists a step placed off the paper as past the margin, the one thing said of a placement, and counts it', async () => {
    const document = diagram();
    await open({
      ...document,
      steps: document.steps.map((entry) =>
        entry.id === 'step-b'
          ? { ...entry, place: { picture: [0, 400] as [number, number] } }
          : entry
      ),
    });
    expect(notice()).toContain('Part of step 3 crosses the margin.');
    expect(notice()).not.toMatch(/placed over|off the paper|path|page boundaries/);
    await click(exportButton());
    expect(track).toHaveBeenCalledWith(
      'diagram exported',
      expect.objectContaining({ placed_step_bucket: '<=1', clash_bucket: '<=1' })
    );
  });

  it('writes the PDF, saves it under the title, remembers how, and says so', async () => {
    // No title block: the next case says when one is written.
    const document = diagram();
    await open({
      ...document,
      page: { ...document.page, titleBlock: PAGE_SETTINGS.titleBlock.legacy },
    });
    await click(exportButton());
    expect(writePdf).toHaveBeenCalledOnce();
    const [pages, fonts, options] = writePdf.mock.calls[0]!;
    expect(pages).toHaveLength(1);
    expect(fonts.length).toBeGreaterThan(0);
    expect(options).toMatchObject({
      trimWidthMm: 210,
      trimHeightMm: 297,
      artBleedMm: 0,
      title: 'Crane',
    });
    expect(saveBinaryFile).toHaveBeenCalledWith(
      expect.objectContaining({
        suggestedName: 'Crane.pdf',
        extensions: ['pdf'],
        mimeType: 'application/pdf',
      })
    );
    expect(toastSuccess).toHaveBeenCalledWith('Exported Crane.pdf');
    expect(track).toHaveBeenCalledWith('diagram exported', {
      format: 'pdf',
      preset: 'home',
      title_block: 'hidden',
      file_count_bucket: '<=1',
      step_count_bucket: '<=5',
      empty_step_bucket: '<=1',
      enlarged_step_bucket: '<=0',
      placed_step_bucket: '<=0',
      clash_bucket: '<=0',
    });
  });

  it('says the pages it writes carry the title block, where the first page has one', async () => {
    const document = diagram();
    await open({
      ...document,
      page: { ...document.page, titleBlock: { enabled: true, heightShare: 0.27 } },
    });
    await click(exportButton());
    expect(track).toHaveBeenCalledWith(
      'diagram exported',
      expect.objectContaining({ format: 'pdf', title_block: 'shown' })
    );
  });

  it('sends a print shop its bleed', async () => {
    await open();
    await click(radio('Print shop'));
    expect(caption()).toBe('210 × 297 mm · 1 page · with 3 mm bleed');
    await click(exportButton());
    expect(writePdf.mock.calls[0]![2]).toMatchObject({
      artBleedMm: 3,
      printShop: { bleedMm: 3, slugMm: 5 },
    });
    expect(useSettingsStore.getState().diagramExport.pdf).toBe('print-shop');
  });

  it('writes a file for each step with a picture, one at a time in the pager, into one ZIP', async () => {
    await open();
    await choose('Step files');
    expect(caption()).toBe('80 × 100 mm · 2 files · ZIP');
    expect(notice()).toContain('Step 2 has no picture and will be skipped.');
    expect(host.textContent).toContain('Step 1 · 1 of 2');
    await click(host.querySelector<HTMLButtonElement>('button[aria-label="Next step"]')!);
    expect(host.textContent).toContain('Step 3 · 2 of 2');
    expect(exportButton().textContent).toBe('Export SVGs as ZIP');

    await click(exportButton());
    const saved = saveBinaryFile.mock.calls[0]![0] as { bytes: Uint8Array; suggestedName: string };
    expect(saved.suggestedName).toBe('Crane.zip');
    expect(Object.keys(unzipSync(saved.bytes))).toEqual(['Crane-step-1.svg', 'Crane-step-3.svg']);
    expect(track).toHaveBeenCalledWith(
      'diagram exported',
      expect.objectContaining({
        format: 'zip',
        file_type: 'svg',
        resolution: 'none',
        canvas: 'same',
        model_size: 'diagram',
        // As a new diagram's pages print them.
        number: 'ink',
      })
    );
    // Step files carry no title block, so they say nothing of one.
    expect(track.mock.calls.find(([event]) => event === 'diagram exported')![1]).not.toHaveProperty(
      'title_block'
    );
  });

  describe('› Step numbers', () => {
    const stepNumbers = () => byRole(host, 'combobox', 'Step numbers');
    /** Opens the dropdown and picks `name` as the keyboard does, and says what it offered. */
    const pick = async (name: string) => {
      const enter = (element: HTMLElement) =>
        element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      act(() => void enter(stepNumbers()));
      const offered = allByRole(document, 'option').map(accessibleName);
      await act(async () => void enter(byRole(document, 'option', name)));
      await act(async () => {});
      return offered;
    };
    const instruction = () => byRole(host, 'switch', 'Instruction');
    /** The text of the file on show: its number, where it has one, and its instruction. */
    const shownText = () => {
      const url = host.querySelector('img')!.getAttribute('src')!;
      const svg = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64').toString('utf8');
      return [
        ...new DOMParser().parseFromString(svg, 'image/svg+xml').querySelectorAll('text'),
      ].map((text) => text.textContent);
    };
    const kept = () => useSettingsStore.getState().diagramExport.number;

    beforeAll(() => {
      Element.prototype.hasPointerCapture ??= () => false;
      Element.prototype.releasePointerCapture ??= () => undefined;
      Element.prototype.scrollIntoView ??= () => undefined;
    });

    it('starts as the pages print them, offers the pages’ choices, and remembers the one picked', async () => {
      await open();
      await choose('Step files');
      expect(stepNumbers().textContent).toBe('By drawing');
      expect(shownText()).toEqual(['1', 'Fold in half.']);
      expect(await pick('Before text')).toEqual([
        'At corner',
        'By drawing',
        'Before text',
        'Hidden',
      ]);
      expect(stepNumbers().textContent).toBe('Before text');
      expect(shownText()).toEqual(['1: Fold in half.']);
      await pick('Hidden');
      expect(shownText()).toEqual(['Fold in half.']);
      // The dialog's draft alone, until it exports.
      expect(kept()).toBeNull();
      await click(exportButton());
      expect(kept()).toBe('hidden');
      expect(track).toHaveBeenCalledWith(
        'diagram exported',
        expect.objectContaining({ number: 'hidden' })
      );
    });

    it('follows each diagram’s pages until told otherwise, and again once told what they do', async () => {
      const made = diagram();
      const caption = {
        ...made,
        page: { ...made.page, stepNumberDisplay: 'caption' as const },
      };
      await open(caption);
      await choose('Step files');
      expect(stepNumbers().textContent).toBe('Before text');
      await pick('At corner');
      await pick('Before text');
      await click(exportButton());
      expect(kept()).toBeNull();
    });

    it('offers Before text only while the files print their instructions, and comes back to it', async () => {
      await open();
      await choose('Step files');
      await pick('Before text');
      await click(instruction());
      // With no text to go before, by the drawing, as the pages put a number standing apart.
      expect(stepNumbers().textContent).toBe('By drawing');
      expect(shownText()).toEqual(['1']);
      await click(instruction());
      expect(stepNumbers().textContent).toBe('Before text');
      await click(instruction());
      expect(await pick('At corner')).toEqual(['At corner', 'By drawing', 'Hidden']);
      await click(instruction());
      expect(stepNumbers().textContent).toBe('At corner');
    });
  });

  it('lays the pages out as spreads on one SVG: a spread in the preview, the sheet in the caption', async () => {
    // Twelve steps with pictures and no title block: two pages, which face each other from a left first page.
    const document = insertSteps(
      createDiagram({ title: 'Crane' }),
      Array.from({ length: 12 }, (_, index) => cpStep(`step-${index}`)),
      0
    );
    await open({
      ...document,
      page: { ...document.page, titleBlock: PAGE_SETTINGS.titleBlock.legacy },
    });
    await choose('SVG');
    expect(host.textContent).toContain('Every page on one sheet, as spreads.');
    expect(host.textContent).toContain('First page: Left');
    expect(host.textContent).toContain('Crane.svg');
    expect(exportButton().textContent).toBe('Export SVG');
    // No print shop: that is the PDF's.
    expect(host.textContent).not.toContain('Print shop');
    expect(caption()).toBe('420 × 297 mm · 2 pages · 1 spread');
    expect(host.querySelectorAll('img')).toHaveLength(2);
    expect(host.querySelector('button[aria-label="Next spread"]')).toBeNull();

    await click(exportButton());
    expect(writePdf).not.toHaveBeenCalled();
    const saved = saveTextFile.mock.calls[0]![0] as {
      contents: string;
      suggestedName: string;
      extensions: string[];
    };
    expect(saved.suggestedName).toBe('Crane.svg');
    expect(saved.extensions).toEqual(['svg']);
    expect(saved.contents).toContain(
      '<svg xmlns="http://www.w3.org/2000/svg" width="420mm" height="297mm"'
    );
    expect(saved.contents.match(/<g id="page-\d+">/g)).toHaveLength(2);
    expect(toastSuccess).toHaveBeenCalledWith('Exported Crane.svg');
    expect(track).toHaveBeenCalledWith('diagram exported', {
      format: 'svg',
      title_block: 'hidden',
      file_count_bucket: '<=2',
      step_count_bucket: '<=20',
      empty_step_bucket: '<=0',
      enlarged_step_bucket: '<=0',
      placed_step_bucket: '<=0',
      clash_bucket: '<=0',
    });
    expect(useSettingsStore.getState().diagramExport.kind).toBe('svg');
  });

  it('walks the spreads of a right first page, page 1 alone on the right', async () => {
    const document = insertSteps(
      createDiagram({ title: 'Crane' }),
      Array.from({ length: 12 }, (_, index) => cpStep(`step-${index}`)),
      0
    );
    await open({ ...document, page: { ...document.page, firstPageSide: 'right' } });
    await choose('SVG');
    expect(host.textContent).toContain('First page: Right');
    expect(caption()).toBe('420 × 604 mm · 2 pages · 2 spreads');
    expect(host.textContent).toContain('Page 1 · 1 of 2');
    // The left of the first spread is empty: one page on show.
    expect(host.querySelectorAll('img')).toHaveLength(1);
    await click(host.querySelector<HTMLButtonElement>('button[aria-label="Next spread"]')!);
    expect(host.textContent).toContain('Page 2 · 2 of 2');
  });

  it('says nothing of an enlarged step printed on the page after its area, and that step files leave its arrow out (Revision 2)', async () => {
    // Nine steps to a page, with no title block: step 9 holds the area, step 10 is enlarged from it on page 2.
    const area: KnownDiagramAnnotation = {
      id: 'area-1',
      kind: 'zoom',
      from: [0.5, 0.4],
      to: [0.5, 0.4],
      radius: 0.2,
    };
    const steps = Array.from({ length: 10 }, (_, index): DiagramStep => {
      const step = cpStep(`step-${index}`);
      if (index === 8) return { ...step, annotations: [area] };
      if (index === 9)
        return {
          ...step,
          zoom: { from: 'area-1', shape: 'circle', frame: { centre: [0.5, 0.4], radius: 0.2 } },
        };
      return step;
    });
    const made = insertSteps(createDiagram({ title: 'Crane' }), steps, 0);
    const document = {
      ...made,
      page: { ...made.page, titleBlock: PAGE_SETTINGS.titleBlock.legacy },
    };
    await open(document);
    // Diagrams print an enlarged step on the page after its area all the time: nothing to say.
    expect(notice()).toBe('');
    await click(exportButton());
    expect(track).toHaveBeenCalledWith(
      'diagram exported',
      expect.objectContaining({ format: 'pdf', enlarged_step_bucket: '<=1' })
    );
    await open(document);
    await choose('Step files');
    expect(notice()).toContain(
      'Enlarge arrows print only on the pages; the step files leave them out.'
    );
    expect(notice()).not.toContain('page after');
  });

  it('counts only the enlarge arrows the pages print: none before a step seeded with no picture yet (Revision 2)', async () => {
    const area: KnownDiagramAnnotation = {
      id: 'area-1',
      kind: 'zoom',
      from: [0.5, 0.4],
      to: [0.5, 0.4],
      radius: 0.2,
    };
    const seeded: DiagramStep = {
      ...createStep(() => 'step-seeded'),
      zoom: { from: 'area-1', shape: 'circle', frame: { centre: [0.5, 0.4], radius: 0.2 } },
    };
    await open(
      insertSteps(
        createDiagram({ title: 'Crane' }),
        [{ ...cpStep('step-area'), annotations: [area] }, seeded],
        0
      )
    );
    await choose('Step files');
    expect(notice()).not.toContain('Enlarge arrows');
    expect(notice()).not.toContain('enlarge arrows');
  });

  it('refuses a PDF with a character the fonts lack, and lets the step files draw a box for it', async () => {
    await open(diagram('Fold 𠀀'));
    expect(notice()).toContain('so a PDF can’t be made');
    expect(exportButton().disabled).toBe(true);
    await choose('Step files');
    expect(notice()).toContain('the files draw a box for each');
    expect(exportButton().disabled).toBe(false);
    await choose('SVG');
    expect(notice()).toContain('the SVG leaves them to the fonts of whatever opens it');
    expect(exportButton().disabled).toBe(false);
  });

  it('says when a font could not be downloaded, rather than blame the text, and tries again when asked', async () => {
    let failing = true;
    dependencies.load = async () => ({
      fonts: { ...FIXTURE_FONTS, unavailable: failing ? [{ key: 'sc', weight: 400 }] : [] },
      subsetter,
    });
    await open(diagram('Fold 𠀀'));
    expect(notice()).toContain('couldn’t be downloaded');
    expect(notice()).not.toContain('Change the text');
    expect(exportButton().disabled).toBe(true);
    failing = false;
    await click(button('Try again'));
    await act(async () => {});
    expect(notice()).not.toContain('couldn’t be downloaded');
    expect(notice()).toContain('Change the text');
  });

  it('refuses a step file too large for a PNG here by saying which, and reports nothing', async () => {
    appleMobile.value = true;
    const document = diagram();
    const long = {
      ...document.steps[2]!,
      text: 'Fold the corner up to the edge, then unfold. '.repeat(300),
    };
    await open({ ...document, steps: [document.steps[0]!, document.steps[1]!, long] });
    await choose('Step files');
    await click(button('PNG'));
    await click(button('600 dpi'));
    await click(
      host.querySelector<HTMLButtonElement>(
        '[role="switch"][aria-label="Same canvas for every step"]'
      )!
    );
    // The file on show fits; the long instruction's does not.
    expect(exportButton().disabled).toBe(false);
    await click(exportButton());
    expect(host.querySelector('[role="alert"]')?.textContent).toMatch(
      /Step 3 would be [\d,]+ × [\d,]+ px/
    );
    expect(saveBinaryFile).not.toHaveBeenCalled();
    expect(reportError).not.toHaveBeenCalled();
  });

  it('shows the Page tab for Edit page setup, from whichever workspace the dialog was opened in', async () => {
    const activatePanel = vi
      .spyOn(useLayoutStore.getState(), 'activatePanel')
      .mockImplementation(() => {});
    try {
      await open();
      await click(button('Edit page setup'));
      await act(async () => {
        await new Promise((resolve) => requestAnimationFrame(resolve));
      });
      expect(activatePanel).toHaveBeenCalledWith('diagram-page');
      // The pages the setup lays out, beside it.
      expect(useWorkspaceStore.getState().diagramView).toBe('pages');
    } finally {
      activatePanel.mockRestore();
    }
  });

  it('keeps what was chosen on each tab while others are looked at', async () => {
    await open();
    expect(allByRole(host, 'tab').map(accessibleName)).toEqual([
      'PDF',
      'SVG',
      'Step files',
      'Video',
      'Web page',
    ]);
    await click(radio('Print shop'));
    await choose('Step files');
    await click(button('PNG'));
    await choose('Video');
    expect(exportButton().textContent).toBe('Export video');
    await choose('Web page');
    expect(exportButton().textContent).toBe('Export web page');
    await choose('PDF');
    expect(radio('Print shop').getAttribute('aria-checked')).toBe('true');
    expect(exportButton().textContent).toBe('Export PDF');
    await choose('Step files');
    expect(exportButton().textContent).toBe('Export PNGs as ZIP');
    // Only an export is remembered.
    expect(useSettingsStore.getState().diagramExport).toEqual(DEFAULT_DIAGRAM_EXPORT_SETTINGS);
  });

  it('lays the pages and the step files out once each, however often their tabs are gone back to', async () => {
    const pages = vi.spyOn(diagramPages, 'preparedPages');
    const files = vi.spyOn(stepFiles, 'prepareStepFiles');
    try {
      await open();
      expect(files).not.toHaveBeenCalled();
      for (const name of ['Step files', 'PDF', 'Video', 'SVG', 'Step files', 'PDF'])
        await choose(name);
      expect(caption()).toBe('210 × 297 mm · 1 page');
      expect(pages).toHaveBeenCalledOnce();
      expect(files).toHaveBeenCalledOnce();
    } finally {
      pages.mockRestore();
      files.mockRestore();
    }
  });

  it('opens on the kind of file exported last, a video or a web page too', async () => {
    await open();
    expect(shownTab()).toBe('PDF');
    await choose('Step files');
    await click(exportButton());
    expect(useDiagramExportUiStore.getState().request).toBeNull();
    await open();
    expect(shownTab()).toBe('Step files');
    for (const [kind, name] of [
      ['video', 'Video'],
      ['web-page', 'Web page'],
    ] as const) {
      act(() => {
        const { request, closeRequest } = useDiagramExportUiStore.getState();
        closeRequest(request!.id);
        useSettingsStore.setState({ diagramExport: { ...DEFAULT_DIAGRAM_EXPORT_SETTINGS, kind } });
      });
      await open();
      expect(shownTab()).toBe(name);
      // The pages are not laid out for a tab that has not been shown.
      expect(host.querySelector('p[aria-live="polite"]')).toBeNull();
    }
    await choose('PDF');
    expect(caption()).toBe('210 × 297 mm · 1 page');
  });

  it.each([
    ['Video', VIDEO_SEEN],
    ['Web page', WEB_PAGE_SEEN],
  ])(
    'points the %s tab out as new until a window in which it was opened has closed',
    async (name, seen) => {
      removeKey(seen);
      const others = ['PDF', 'SVG', 'Step files', 'Video', 'Web page'];
      const pointedOut = others.map((each) => (each === name ? `${name} New` : each));
      const names = () => allByRole(host, 'tab').map(accessibleName);
      const reopen = async () => {
        act(() => {
          const { request, closeRequest } = useDiagramExportUiStore.getState();
          closeRequest(request!.id);
        });
        await open();
      };
      await open();
      expect(names()).toEqual(pointedOut);
      await choose('Step files');
      await reopen();
      expect(names()).toEqual(pointedOut);
      await choose(`${name} New`);
      // No tab changes its width as it is pressed.
      expect(names()).toEqual(pointedOut);
      expect(readBoolean(seen, false)).toBe(true);
      await reopen();
      expect(names()).toEqual(others);
    }
  );

  it('says why a file was not written on its own tab alone', async () => {
    writePdf.mockRejectedValueOnce(new Error('The disk is full.'));
    const alert = () => host.querySelector('[role="alert"]')?.textContent;
    await open();
    await click(exportButton());
    expect(alert()).toBe('Couldn’t export: The disk is full.');
    expect(reportError).toHaveBeenCalledOnce();
    await choose('SVG');
    expect(alert()).toBeUndefined();
    await choose('PDF');
    expect(alert()).toBe('Couldn’t export: The disk is full.');
  });

  it('stays on its tab while the file is being written, whatever asks for another', async () => {
    let fail: (cause: Error) => void = () => {};
    writePdf.mockImplementation(() => new Promise((_, reject) => (fail = reject)));
    await open();
    await click(exportButton());
    expect(tab('Video').disabled).toBe(true);
    await choose('Video');
    // As the desktop's menu bar asks.
    act(() =>
      useDiagramExportUiStore.getState().open({ returnFocus: null, loadId: 0, tab: 'video' })
    );
    expect(shownTab()).toBe('PDF');
    await act(async () => fail(new Error('The disk is full.')));
    expect(tab('Video').disabled).toBe(false);
    await choose('Video');
    expect(shownTab()).toBe('Video');
  });

  it('stops a PDF being written when the dialog closes, and saves nothing', async () => {
    let signal: AbortSignal | undefined;
    let finish: (bytes: Uint8Array) => void = () => {};
    writePdf.mockImplementation((_pages, _fonts, _options, given) => {
      signal = given;
      return new Promise((resolve) => {
        finish = resolve;
      });
    });
    await open();
    // An option changed, so remembering it would show.
    await click(radio('Print shop'));
    await click(exportButton());
    expect(exportButton().textContent).toBe('Writing PDF…');
    expect(button('Stop')).toBeTruthy();
    act(() => root.unmount());
    root = createRoot(host);
    expect(signal?.aborted).toBe(true);
    // The writer answers anyway: nothing is offered to a save dialog, announced or remembered.
    await act(async () => {
      finish(new Uint8Array([0x25, 0x50, 0x44, 0x46]));
    });
    await act(async () => {});
    expect(saveBinaryFile).not.toHaveBeenCalled();
    expect(toastSuccess).not.toHaveBeenCalled();
    expect(track).not.toHaveBeenCalledWith('diagram exported', expect.anything());
    expect(useSettingsStore.getState().diagramExport.pdf).toBe('home');
  });
});

describe('DiagramExportModal', () => {
  afterEach(() => {
    act(() => useWorkspaceStore.setState({ diagram: null }));
  });

  it('closes a request whose diagram goes away or is replaced, rather than reopening it on another', () => {
    const dialog = () => host.querySelector('[role="dialog"]');
    act(() => useWorkspaceStore.setState({ diagram: diagram(), diagramLoadId: 7 }));
    act(() => useDiagramExportUiStore.getState().open({ returnFocus: null, loadId: 7 }));
    act(() =>
      root.render(
        <TooltipProvider>
          <DiagramExportModal />
        </TooltipProvider>
      )
    );
    expect(dialog()).not.toBeNull();

    // Undone back to no diagram: closed, and a diagram made later does not bring it back.
    act(() => useWorkspaceStore.setState({ diagram: null }));
    expect(useDiagramExportUiStore.getState().request).toBeNull();
    act(() => useWorkspaceStore.setState({ diagram: diagram() }));
    expect(dialog()).toBeNull();

    // Another project's diagram in its place: closed too.
    act(() => useDiagramExportUiStore.getState().open({ returnFocus: null, loadId: 7 }));
    expect(dialog()).not.toBeNull();
    act(() => useWorkspaceStore.setState({ diagram: diagram(), diagramLoadId: 8 }));
    expect(useDiagramExportUiStore.getState().request).toBeNull();
    expect(dialog()).toBeNull();
  });
});
