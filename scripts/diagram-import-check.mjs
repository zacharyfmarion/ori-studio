/** External-corpus browser check. No private inputs are copied into the repository. */
import { chromium } from 'playwright';
import { mkdir, writeFile, readdir } from 'node:fs/promises';
import path from 'node:path';
const input = process.argv[2];
if (!input) throw new Error('usage: node scripts/diagram-import-check.mjs FILE_OR_FOLDER [finish]');
let files = /\.defox$/i.test(input)
  ? [input]
  : (await readdir(input))
      .filter((n) => /\.(cp|svg|png|jpe?g|webp)$/i.test(n))
      .sort()
      .map((n) => path.join(input, n));
if (process.env.ORI_IMPORT_LIMIT) files = files.slice(0, Number(process.env.ORI_IMPORT_LIMIT));
/** How many steps are refreshed after the import, spread over it. */
const REFRESHED = Number(process.env.ORI_IMPORT_REFRESH ?? 12);
const OUT = 'artifacts/diagram-import';
const browser = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
page.on('console', (m) => {
  if (process.env.ORI_IMPORT_PROFILE) console.log(m.text());
});
await page.routeWebSocket('**', () => {}); // Freeze HMR while measuring an in-flight job.
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const wrong = [];
const must = (holds, what) => {
  if (!holds) wrong.push(what);
};
const result = {};
const keep = () => writeFile(`${OUT}/result.json`, JSON.stringify(result, null, 2));
try {
  const site = process.env.ORI_IMPORT_URL ?? 'http://localhost:5237/';
  await page.goto(new URL('diagram', site).href, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => Boolean(window.__treemakerWorkspaceStore));
  // Nothing is opened in Edit first: an import neither needs it nor changes it.
  await page.evaluate(async () => {
    const commands = await import('/src/commands/menuActions.ts');
    window.__importModules = {
      commands,
      file: await import('/src/diagram/document/diagramFile.ts'),
      link: await import('/src/diagram/capture/linkStatus.ts'),
      capture: await import('/src/diagram/capture/stepCaptureActions.ts'),
    };
    /** Everything the store keeps of Edit, to be the very same objects after. */
    window.__editState = () => {
      const state = window.__treemakerWorkspaceStore.getState();
      return Object.fromEntries(
        Object.entries(state).filter(
          ([name, value]) => name.startsWith('oristudioCp') && typeof value !== 'function'
        )
      );
    };
    window.__editChanged = (before) => {
      const now = window.__editState();
      return Object.keys(now).filter((name) => !Object.is(now[name], before[name]));
    };
    /** How each step stands to the pattern it keeps, and how long the first look at them took. */
    window.__ownedLinks = () => {
      const { diagram } = window.__treemakerWorkspaceStore.getState();
      const linked = diagram.steps.filter((step) => step.source?.kind === 'cp');
      const at = performance.now();
      const statuses = linked.map((step) =>
        step.source.pattern === undefined
          ? 'no pattern of its own'
          : window.__importModules.link.ownedPatternStatus(step.source, diagram.assets)
      );
      const ms = performance.now() - at;
      const counts = {};
      for (const status of statuses) counts[status] = (counts[status] ?? 0) + 1;
      return { ms, patterns: linked.length, counts };
    };
    await commands.handleMenuAction('view.diagram');
    await commands.handleMenuAction('file.importDiagramSteps');
    window.__editBefore = window.__editState();
  });
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose files…', exact: true }).click();
  await (await chooser).setFiles(files);
  // The Diagram's own Import button is behind it.
  const start = page.getByRole('dialog').getByRole('button', { name: 'Import', exact: true });
  await start.waitFor();
  await mkdir(OUT, { recursive: true });
  await page.screenshot({ path: `${OUT}/preview.png` });
  await page.evaluate(() => {
    window.__importLongTasks = [];
    window.__importObserver = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) window.__importLongTasks.push(e.duration);
    });
    window.__importObserver.observe({ type: 'longtask', buffered: false });
  });
  const cdp = process.env.ORI_IMPORT_PROFILE ? await page.context().newCDPSession(page) : null;
  if (cdp) {
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.start');
  }
  const at = Date.now();
  await start.click();
  if (process.argv[3] === 'finish')
    await page.getByRole('button', { name: 'Finish import now', exact: true }).click();
  await page.waitForFunction(
    () =>
      document.querySelector('[role=dialog]')?.textContent?.includes('Steps added:') ||
      document.querySelector('[role=dialog] [role=alert]'),
    {},
    { timeout: 1800000 }
  );
  const alert = await page.locator('[role=dialog] [role=alert]').allTextContents();
  if (alert.length) throw new Error(alert.join(' '));
  result.importMs = Date.now() - at;
  console.log('Import completed', result.importMs);
  if (cdp)
    await writeFile(
      `${OUT}/import.cpuprofile`,
      JSON.stringify((await cdp.send('Profiler.stop')).profile)
    );

  await page.screenshot({ path: `${OUT}/result.png`, timeout: 180000 });
  Object.assign(
    result,
    await page.evaluate(() => {
      const s = window.__treemakerWorkspaceStore.getState();
      const { writeDiagram, readDiagram } = window.__importModules.file;
      const serialized = JSON.stringify(writeDiagram(s.diagram));
      const read = readDiagram(JSON.parse(serialized));
      const assets = Object.values(s.diagram.assets);
      return {
        steps: s.diagram.steps.length,
        patterns: assets.filter((asset) => asset.kind === 'cp-document').length,
        pictures: assets.filter((asset) => asset.kind !== 'cp-document').length,
        diagramBytes: serialized.length,
        failed: s.diagram.steps.filter((x) => x.importStatus === 'failed').length,
        pending: s.diagram.steps.filter((x) => x.importStatus === 'pending').length,
        wireframes: s.diagram.steps.filter(
          (x) => x.source?.render?.mode === 'folded-flat' && x.picture?.kind === 'fixed'
        ).length,
        readOnly: read?.readOnly,
        readSteps: read?.document.steps.length,
        unknownSteps: read?.document.steps.filter((x) => x.unknown).length,
        undoSteps: s.diagramHistory.past.map((entry) => entry.label),
        editChanged: window.__editChanged(window.__editBefore),
        longTasks: window.__importLongTasks,
        // What the list says of a file, below the files themselves.
        said: [...document.querySelectorAll('[role=dialog] li')]
          .filter((row) => row.querySelector('strong'))
          .map((row) => row.innerText),
      };
    })
  );
  result.longestTaskMs = Math.max(0, ...result.longTasks);
  must(result.editChanged.length === 0, `Edit changed: ${result.editChanged.join(', ')}`);
  must(result.undoSteps.length === 1, `Undo steps: ${result.undoSteps.join(', ')}`);
  must(result.readSteps === result.steps && !result.readOnly, 'The diagram did not read back');
  await page.evaluate(() => {
    window.__importLongTasks.length = 0;
  });
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.waitForTimeout(2000);
  await page.screenshot({ path: `${OUT}/diagram.png`, timeout: 90000 });
  result.gridLongestTaskMs = await page.evaluate(() => Math.max(0, ...window.__importLongTasks));
  await keep();
  console.log(JSON.stringify(result, null, 2));

  // Optional interaction measurement: run after import and before cold analysis
  // so it measures card painting, not a whole-document cache reconstruction.
  if (process.env.ORI_IMPORT_SCROLL_CHECK) {
    result.scrolling = await page.evaluate(async () => {
      const grid = document.querySelector('[data-diagram-steps]');
      const scroller = grid?.parentElement;
      if (!grid || !scroller) throw new Error('The Steps grid is not mounted');
      const samples = [];
      for (const position of [0.25, 0.5, 0.75, 1, 0]) {
        let previous = performance.now();
        const start = previous;
        let maxFrameMs = 0;
        let readyAtMs = null;
        scroller.scrollTop = (scroller.scrollHeight - scroller.clientHeight) * position;
        while (performance.now() - start < 2000) {
          await new Promise(requestAnimationFrame);
          const now = performance.now();
          maxFrameMs = Math.max(maxFrameMs, now - previous);
          previous = now;
          if (readyAtMs === null) {
            const viewport = scroller.getBoundingClientRect();
            const steps = grid.querySelectorAll('[data-step-id]:not([data-extra])');
            const visible = [...steps].filter((card) => {
              const box = card.getBoundingClientRect();
              return box.bottom > viewport.top && box.top < viewport.bottom;
            });
            if (
              visible.length &&
              visible.every((card) =>
                card.querySelector('canvas[data-picture-preview]:not([hidden])')
              )
            ) {
              readyAtMs = now - start;
            }
          }
        }
        samples.push({
          position,
          maxFrameMs,
          readyAtMs,
          mountedCards: grid.querySelectorAll('[role=option]').length,
        });
      }
      return samples;
    });
    console.log('Scroll samples', JSON.stringify(result.scrolling));
  }

  // Every step reads the pattern it keeps, and a Refresh finds nothing to change.
  result.links = await page.evaluate(() => window.__ownedLinks());
  must(
    result.links.patterns === (result.links.counts.current ?? 0),
    `Links: ${JSON.stringify(result.links.counts)}`
  );
  result.refreshed = await page.evaluate(async (most) => {
    const store = window.__treemakerWorkspaceStore;
    const before = store.getState().diagram;
    const steps = before.steps.filter(
      (step) => step.source?.kind === 'cp' && step.source.render.mode !== 'defox'
    );
    const every = Math.max(1, Math.floor(steps.length / most));
    const tried = steps.filter((_, index) => index % every === 0).slice(0, most);
    const changed = [];
    for (const { id } of tried) {
      const landed = await window.__importModules.capture.refreshDiagramStep(id);
      if (!landed || store.getState().diagram !== before) changed.push(id);
    }
    return { tried: tried.length, changed: changed.length };
  }, REFRESHED);
  must(result.refreshed.changed === 0, `Refresh changed ${result.refreshed.changed} steps`);
  // One undo takes the import back from the Diagram, and one redo returns it.
  result.undo = await page.evaluate(async () => {
    const { getState } = window.__treemakerWorkspaceStore;
    const imported = getState().diagram;
    await window.__importModules.commands.handleMenuAction('edit.undo');
    const undone = getState().diagram?.steps.length ?? 0;
    await window.__importModules.commands.handleMenuAction('edit.redo');
    return { undone, redone: getState().diagram === imported };
  });
  must(result.undo.undone === 0 && result.undo.redone, `Undo: ${JSON.stringify(result.undo)}`);
  await keep();
  const native = await page.evaluate(async () => {
    const store = window.__treemakerWorkspaceStore;
    let text = '';
    const service = {
      surface: 'web',
      supportsNativeDialogs: false,
      saveTextFile: async (options) => {
        text = options.contents;
        return { name: 'import-check.osf', path: null };
      },
      openTextFile: async () => ({ name: 'import-check.osf', path: null, text }),
      openBinaryFiles: async () => null,
      openBinaryFile: async () => null,
      saveBinaryFile: async () => null,
    };
    const before = store.getState();
    const at = performance.now();
    console.log('Saving native project');
    if (!(await before.saveProjectAs(service)))
      throw new Error('Native save failed: ' + store.getState().projectMessage);
    const bytes = text.length,
      saveMs = performance.now() - at;
    console.log('Reopening native project', bytes);
    window.__importLongTasks.length = 0;
    if (!(await store.getState().openProject(service, { confirmDiscard: false })))
      throw new Error('Native reopen failed: ' + store.getState().projectMessage);
    const reopenMs = performance.now() - at - saveMs;
    const s = store.getState();
    // Before anything has looked at them: what the first look costs in one go.
    const links = window.__ownedLinks();
    await new Promise((resolve) => setTimeout(resolve, 2000));
    return {
      bytes,
      saveMs,
      reopenMs,
      longestTaskMs: Math.max(0, ...window.__importLongTasks),
      steps: s.diagram?.steps.length,
      readOnly: s.diagramReadOnly,
      links,
    };
  });
  result.nativeRoundtrip = native;
  must(native.steps === result.steps && !native.readOnly, 'The project did not read back');
  must(
    native.links.patterns === (native.links.counts.current ?? 0),
    `Links after reopening: ${JSON.stringify(native.links.counts)}`
  );
  await page.screenshot({ path: `${OUT}/reopened.png`, timeout: 60000 });
  result.errors = errors;
  must(errors.length === 0, `Errors on the page: ${errors.join('; ')}`);
  result.wrong = wrong;
  await keep();
  console.log(JSON.stringify(result, null, 2));
  if (wrong.length) throw new Error(wrong.join('\n'));
} finally {
  await browser.close();
}
