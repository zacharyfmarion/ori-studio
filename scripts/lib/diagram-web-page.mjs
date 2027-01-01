/**
 * The page a diagram is exported as (`implementation-plans/diagram-web-page-export.md`),
 * for the scripts that use it: saved from the built app as a person saves it, and read from
 * its file as its reader does, but in a time of the script's own.
 */

/** How far on each frame is. The page takes a longer wait for a pause. */
const FRAME_MS = 100;

/** What a page does that nobody should see; `site` leaves out what other sites answer it. */
export function faultsOf(page, site = '') {
  const faults = [];
  page.on('pageerror', (error) => faults.push(error.message));
  page.on('console', (message) => {
    const isOwn = message.location().url.startsWith(site);
    if (message.type() === 'error' && isOwn) faults.push(message.text());
  });
  return faults;
}

// ---------------------------------------------------------------------------
// The app

/** Opens the example crane in the built app, or a project's file, and the Web page tab on its diagram. Gives the export window. */
export async function openWebPageTab(page, url, project = null) {
  // Without this the app asks for a file through a window of the browser's own, which no script can answer.
  await page.addInitScript(() => delete window.showOpenFilePicker);
  await page.goto(`${url}diagram`);
  const dialog = page.getByRole('dialog', { name: 'Export diagram' });
  // Edit has an Export… of its own, and a project with a crease pattern opens on that.
  const exporting = page.locator('button:has-text("Print…") + button:has-text("Export…")');
  const press = (button) => button.click({ timeout: 500 }).catch(() => undefined);
  const workspace = (name) => page.getByRole('button', { name: `${name} workspace` });
  const until = Date.now() + 90_000;
  let asked = 0;
  while (!(await dialog.isVisible())) {
    if (Date.now() > until) throw new Error('The diagram never opened');
    // Before its engine is there the app opens nothing, and has to be asked again.
    if (Date.now() - asked > (project ? 20_000 : 1000)) {
      asked = Date.now();
      if (project) await openProject(page, project).catch(() => undefined);
      else await press(page.getByRole('button', { name: 'Open the example crane' }));
    }
    // The button only changes the address. Pressed while the app was still opening the
    // project in another workspace, it has nothing left to change.
    if (await page.evaluate(showsAnotherWorkspace)) await press(workspace('Edit'));
    await press(workspace('Diagram'));
    await press(exporting);
  }
  await dialog.getByRole('tab', { name: /^Web page/ }).click();
  return dialog;
}

/** In the page: whether its address is the diagram's, and what it shows is not. */
function showsAnotherWorkspace() {
  const shown = document.querySelector('[data-workspace]')?.dataset.workspace ?? 'diagram';
  return location.pathname === '/diagram' && shown !== 'diagram';
}

async function openProject(page, project) {
  await page.waitForLoadState('networkidle');
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser', { timeout: 5000 }),
    page.keyboard.press('ControlOrMeta+o'),
  ]);
  await chooser.setFiles(project);
}

/** Saves the page that the window makes. Gives the name it was offered under, or null where the diagram has no pictures yet. */
export async function saveWebPage(page, dialog, file) {
  const nothing = dialog.getByText('No step has a picture yet: there is nothing to export.');
  const save = dialog.locator('button:not([aria-disabled="true"])', { hasText: 'Export web page' });
  await save.or(nothing).waitFor({ timeout: 120_000 });
  if (await nothing.isVisible()) return null;
  const [download] = await Promise.all([page.waitForEvent('download'), save.click()]);
  await download.saveAs(file);
  return download.suggestedFilename();
}

// ---------------------------------------------------------------------------
// The file

/** Runs before the page's own script: draws its frames one after another, and looks at each. */
function driveFrames({ frameMs, look: { width, height } }) {
  const asked = new Map();
  const { port1, port2 } = new MessageChannel();
  let count = 0;
  let time = 0;
  let isPosted = false;
  let waits = 0;
  const post = () => {
    if (isPosted || asked.size === 0) return;
    isPosted = true;
    port2.postMessage(null);
  };
  port1.onmessage = () => {
    isPosted = false;
    time += frameMs;
    const due = [...asked.values()];
    asked.clear();
    for (const draw of due) draw(time);
    post();
  };
  window.requestAnimationFrame = (draw) => {
    count += 1;
    asked.set(count, draw);
    post();
    return count;
  };
  window.cancelAnimationFrame = (id) => void asked.delete(id);

  // Pictures are all else that the page waits for, and by the clock for the photos in them.
  const counted = (make) =>
    function (...given) {
      waits += 1;
      const made = make.apply(this, given);
      const done = () => void (waits -= 1);
      made.then(done, done);
      return made;
    };
  HTMLImageElement.prototype.decode = counted(HTMLImageElement.prototype.decode);
  window.createImageBitmap = counted(window.createImageBitmap);
  const wait = window.setTimeout.bind(window);
  window.setTimeout = (done, ms) => {
    waits += 1;
    return wait(() => {
      waits -= 1;
      done();
    }, ms);
  };

  // A canvas that WebGL draws on is emptied once it has been shown, unless it is asked to keep it.
  let drawn = null;
  const { getContext } = HTMLCanvasElement.prototype;
  HTMLCanvasElement.prototype.getContext = function (kind, given) {
    if (!String(kind).startsWith('webgl')) return getContext.call(this, kind, given);
    const context = getContext.call(this, kind, { ...given, preserveDrawingBuffer: true });
    if (context) drawn ??= this;
    return context;
  };
  const look = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d', {
    willReadFrequently: true,
  });
  const pixels = () => {
    const shown = drawn ?? document.querySelector('main img:not([hidden])');
    const [across, down] = [shown.naturalWidth ?? shown.width, shown.naturalHeight ?? shown.height];
    const by = Math.min(width / across, height / down);
    look.fillStyle = '#fff';
    look.fillRect(0, 0, width, height);
    look.drawImage(shown, 0, 0, by * across, by * down);
    // What it leaves free is of its own ground, as its first pixel is.
    look.fillStyle = `rgb(${look.getImageData(0, 0, 1, 1).data.slice(0, 3).join(' ')})`;
    look.fillRect(by * across, 0, width, height);
    look.fillRect(0, by * down, width, height);
    return look.getImageData(0, 0, width, height).data;
  };

  const apart = (a, b, k, j) =>
    Math.max(...[0, 1, 2].map((channel) => Math.abs(a[k + channel] - b[j + channel])));
  /** What share of two pictures is further apart than `most`, of 255. */
  const shareOf = (now, then, most) => {
    let others = 0;
    for (let k = 0; k < now.length; k += 4) if (apart(now, then, k, k) > most) others += 1;
    return (4 * others) / now.length;
  };
  /** Where a picture is anything but its first pixel's color: `x, y, width, height`. */
  const boxOf = (data, width, height) => {
    let [left, top, right, bottom] = [width, height, 0, 0];
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (apart(data, data, 4 * (y * width + x), 0) <= 24) continue;
        [left, right] = [Math.min(left, x), Math.max(right, x + 1)];
        [top, bottom] = [Math.min(top, y), Math.max(bottom, y + 1)];
      }
    }
    return [left, top, right - left, bottom - top];
  };

  // Before the page's own, which takes the list's place.
  let isListSeen = false;
  document.addEventListener('DOMContentLoaded', () => {
    isListSeen = document.querySelector('article').getClientRects().length > 0;
  });

  const seen = new Map();
  window.__check = {
    isDrawn: () => drawn !== null,
    /** Whether the steps for who runs no scripts could be seen before the page was there. */
    isListSeen: () => isListSeen,
    isAtRest: () => asked.size === 0 && !isPosted && waits === 0,
    /** The model's picture, as the bytes of a PNG in base64. */
    picture() {
      pixels();
      return look.canvas.toDataURL('image/png').split(',')[1];
    },
    note: (name) => void seen.set(name, pixels()),
    /** What share of the model's picture is another than when it was noted. */
    differs(name) {
      return shareOf(pixels(), seen.get(name), 32);
    },
    /**
     * What share of the model's picture is another than its card in the strip, which is the
     * author's picture drawn by the browser: each at the size that makes them equal.
     */
    differsFromCard(card) {
      const now = pixels();
      const [ground, box] = [now.slice(0, 3), boxOf(now, width, height)];
      const image = document.querySelectorAll('nav li button')[card].querySelector('img');
      const sheet = Object.assign(document.createElement('canvas'), { width: 800, height: 800 });
      const context = sheet.getContext('2d', { willReadFrequently: true });
      const by = Math.min(800 / image.naturalWidth, 800 / image.naturalHeight);
      const fill = (to, { width, height }) => {
        to.fillStyle = `rgb(${ground.join(' ')})`;
        to.fillRect(0, 0, width, height);
      };
      fill(context, sheet);
      context.drawImage(image, 0, 0, by * image.naturalWidth, by * image.naturalHeight);
      const from = boxOf(context.getImageData(0, 0, 800, 800).data, 800, 800);
      const same = Object.assign(document.createElement('canvas'), { width, height });
      const other = same.getContext('2d', { willReadFrequently: true });
      fill(other, same);
      other.imageSmoothingQuality = 'high';
      other.drawImage(sheet, ...from, ...box);
      return shareOf(now, other.getImageData(0, 0, width, height).data, 96);
    },
    /** Whether anything is drawn on the crease pattern's canvas. */
    hasPattern() {
      const canvas = document.querySelector('figure canvas');
      if (canvas.width === 0 || canvas.height === 0) return false;
      const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
      return data.some((value, k) => k % 4 === 3 && value > 0);
    },
  };
}

/** A reader of the file: a page that is at rest whenever it is asked for anything. */
export async function readerOf(context, address, look) {
  const page = await context.newPage();
  const faults = faultsOf(page);
  const asked = [];
  page.on('request', (request) => asked.push(request.url()));
  await page.addInitScript(driveFrames, { frameMs: FRAME_MS, look });
  await page.goto(address);
  const button = (name) => page.getByRole('button', { name, exact: true });
  const toRest = () => page.waitForFunction(() => window.__check.isAtRest(), null, { polling: 5 });
  const arrive = async (place) => {
    await page.locator(`[data-place="${place}"]`).waitFor();
    await toRest();
  };
  const press = async (one) => {
    await one.click();
    await toRest();
  };
  return {
    ...{ page, faults, asked, button, toRest, arrive, press },
    jumpTo: async (place) => {
      await page
        .locator('nav li button')
        .nth(place + 1)
        .click();
      await arrive(place);
    },
    /** As it is before its step, a turn too, which is made of itself as it comes up. */
    unfold: async () => {
      const before = button('Before');
      if (!(await before.isVisible())) return;
      await before.click();
      await toRest();
    },
    /** The layers of the step as its author has them, once they have been opened some other way. */
    resetLayers: () => press(button('Reset this step’s layers')),
    note: (name) => page.evaluate((name) => window.__check.note(name), name),
    differs: (name) => page.evaluate((name) => window.__check.differs(name), name),
    differsFromCard: (place) =>
      page.evaluate((card) => window.__check.differsFromCard(card), place + 1),
  };
}
