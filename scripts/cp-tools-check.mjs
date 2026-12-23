#!/usr/bin/env node
/**
 * What every crease-pattern tool draws, before and after a change.
 *
 * It does the same gestures on two dev servers, one on the commit before the
 * change and one on the working copy, and compares a picture taken in the
 * middle of each gesture, one taken after it, and the pattern it left. What the
 * tools send the kernel is pinned by `cpToolContract.test.tsx`; the canvas that
 * test stubs is what runs here. With `--server` it does them in Edit and in the
 * pattern editor's window instead, and compares the pattern each left.
 *
 * Both servers run on this Mac and no picture is kept in the repository: the
 * same commit draws differently on another machine. So this runs locally, never
 * in CI. `HELP` below says how to run it and how to read a difference.
 *
 * To add a gesture, add a case to its group in `GROUPS`. A case starts on the
 * pattern below with Box Select in hand, and calls `during()` where the picture
 * in the middle belongs; the one after is taken when the case returns.
 */

import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import * as playwright from 'playwright';
import { darkBox, pixelDiff, settle, steadyShot } from './lib/canvasShots.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputRoot = path.join(repoRoot, 'artifacts/cp-tools-check');

const HELP = `Compare what the crease-pattern tools draw on two dev servers.

  node scripts/cp-tools-check.mjs --before <url> --after <url> [options]

  --before <url>     the dev server of the commit before the change
  --after <url>      the dev server of the working copy
  --group <name>     only this group (repeat for more); see --list
  --surface <name>   where the tools are: edit (the default) or modal, the crease
                     pattern editor's window over the Diagram
  --server <url>     instead of the two: Edit against that window, on this one
                     server. The same gestures must leave the same creases.
  --browser <name>   chromium (the default) or webkit
  --pages <n>        browser pages at a time (default 8)
  --list             list the groups and their gestures

A server each, from two checkouts, both with their wasm built:

  DEV_SERVER_PORT=5302 <checkout before>/scripts/dev-server.sh start
  DEV_SERVER_PORT=5301 scripts/dev-server.sh start
  node scripts/cp-tools-check.mjs --before http://localhost:5302 --after http://localhost:5301

The window alone, before and after, and the window against Edit:

  node scripts/cp-tools-check.mjs --surface modal --before http://localhost:5302 --after http://localhost:5301
  node scripts/cp-tools-check.mjs --server http://localhost:5301

The window's canvas has another size than Edit's, so with --server no pictures
are compared: only the creases, circles, points and selection each gesture
leaves, and what the tool's window says. "edit" and "modal" stand for "before"
and "after" there. Gestures the window has nothing for (its Text tool, a
reference image) are left out, and listed first with the reason.

Restart a server after changing what it serves, or it can go on serving part of
the old code. It exits 0 when nothing differs.

Reading a difference. Each is named by its group and gesture:

  drags / Line by a drag
    the picture during it: 812 pixels differ, by up to 143 of 255
      before  <a picture>
      after   <a picture>
      diff    <a picture: red where they differ>
    the creases after it:
      - Red1 0,0 to 50,50        only before
      + Red1 0,0 to 50,75        only after

"during" is what the tool shows while the gesture is under way, "after" what it
leaves. A difference in every picture of a group is the canvas or its view, one
in a single gesture is that tool. "draws nothing during it" means the picture in
the middle is the one from before the gesture, on that server. "could not be
done" means the gesture itself failed there: a button gone or renamed, or a page
error, which is named. To see whether a difference is the change's, run the same
commit on both servers with --group: it must show none.

Every picture of the last run is in artifacts/cp-tools-check/.
Needs Node 22 and Playwright's Chromium.

WebKit refuses the workers of a dev server. Give it sites built for development
(apps/web: NODE_ENV=development vite build --mode development) and served with
the headers of production (servePagesLike in scripts/lib/serve-dist.mjs). It
cannot be touched with two fingers from here, so the touch group is left out.`;

// ---------------------------------------------------------------------------
// The pattern

/**
 * On the starter square (±200, y down, a grid line every 50): two creases that
 * cross, a vertex of four that folds flat, one of three that needs a fourth,
 * and a loose diagonal. In `.cp`: 1 is an edge, 2 a mountain, 3 a valley.
 */
const PATTERN = `1 -200 -200 200 -200
1 200 -200 200 200
1 200 200 -200 200
1 -200 200 -200 -200
2 -150 -100 50 -100
3 -100 -150 -100 50
2 0 0 150 0
2 0 0 0 150
2 0 0 -50 50
3 0 0 -50 -50
2 -100 100 -150 150
3 -100 100 -150 100
2 -100 100 -50 100
3 100 -150 150 -50
`;

/** A small checker, as the reference image a pattern is traced from. */
const PICTURE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAPUlEQVR4AazPsQ0AIAgEwA8DOYCjMYCdc7iJ9iZsQg/tdzR8ct0nnxc9L5jbDiYo0lDQccHWn2ANE8UJJAAAAP//1A5YrQAAAAZJREFUAwCCuyUBp83kXgAAAABJRU5ErkJggg==';

// ---------------------------------------------------------------------------
// The gestures

const LINE = 'Line';
const BOX_SELECT = 'Box Select';

/** Clicks in order; the picture in the middle is with the pointer over the last. */
const clicks =
  (tool, ...points) =>
  async (hand) => {
    await hand.pick(tool);
    for (const point of points.slice(0, -1)) await hand.click(...point);
    await hand.move(...points.at(-1));
    await hand.during();
    await hand.click(...points.at(-1));
  };

/** One click by a tool that shows nothing until then. */
const oneClick = (tool, point) => async (hand) => {
  await hand.pick(tool);
  await hand.click(...point);
};

/** One drag through the points; the picture in the middle is before the release. */
const drag =
  (tool, ...points) =>
  async (hand) => {
    await hand.pick(tool);
    await hand.press(...points[0]);
    for (const point of points.slice(1)) await hand.move(...point);
    await hand.during();
    await hand.release();
  };

/** The same with creases selected first, by clicking them. */
const withSelected = (at, gesture) => async (hand) => {
  await hand.selectAt(...at);
  await gesture(hand);
};

/** Around the four-crease vertex, not closed: a lasso closes itself. */
const LASSO = [
  [-80, -80],
  [170, -80],
  [170, 60],
  [30, 60],
  [30, 170],
  [-80, 170],
];

const CROSSING = [-100, -100];
const FLAT_VERTEX = [0, 0];
const OPEN_VERTEX = [-100, 100];
const ON_MOUNTAIN = [-20, -100];
const ON_VALLEY = [-100, -40];
const TO_THE_RIGHT = [90, 0];
const DOWNWARD = [0, 90];
const DOWN_LEFT = [-30, 30];
const ON_LOOSE = [125, -100];

const GROUPS = {
  clicks: {
    'Rabbit Ear': clicks('Rabbit Ear', [50, 50], [150, 50], [50, 150]),
    'Reflect Over Line': clicks('Reflect Over Line', [-100, 50], [-100, 150]),
    'Crease Through Layers': clicks('Crease Through Layers', [-150, -50], [100, 50]),
    'Parallel Alternating Lines': clicks('Parallel Alternating Lines', [50, 150], [150, 50]),
    'Draw point': clicks('Draw point', [-50, -100]),
    'Insert vertex': clicks('Insert vertex', CROSSING),
    'Delete Point': async (hand) => {
      await hand.pick('Draw point');
      await hand.click(-50, -100);
      await clicks('Delete Point', [-50, -100])(hand);
    },
    'Delete Overlapping Lines': clicks('Delete Overlapping Lines', [-150, -100], [50, -100]),
    'Delete Extra Vertices': async (hand) => {
      await hand.pick('Draw point');
      await hand.click(-50, -100);
      await hand.pick('Delete Extra Vertices');
    },
    'Reflect selection over line': withSelected(
      ON_MOUNTAIN,
      clicks('Reflect selection over line', [-150, 50], [150, -50])
    ),
    Square: clicks('Square', [-50, -50]),
    'Bird base': clicks('Bird base', [-200, -200], [200, 200]),
    'Draw circle': clicks('Draw circle', [50, 50], [100, 100]),
    'Circle through three points': clicks(
      'Circle through three points',
      [50, 50],
      [150, 50],
      [150, 150]
    ),
  },

  drags: {
    'Line by a drag': drag(LINE, [50, 50], [100, 80], [150, 150]),
    'Line by two clicks': clicks(LINE, [50, 50], [150, 150]),
    'Line let go off the grid': drag(LINE, [50, 50], [128, 71]),
    'Grid Restricted Line': drag('Grid Restricted Line', [-50, 50], [-50, 150], [50, 150]),
    'Grid Restricted Line from off the grid': async (hand) => {
      await hand.pick('Grid Restricted Line');
      await hand.press(128, 71);
      await hand.move(150, 150);
      await hand.release();
    },
    'Divided Line': drag('Divided Line', [50, 50], [150, 150]),
    'Make alternating M/V': drag('Make alternating M/V', [-150, 100], [-50, 100]),
    'Alternate crossing M/V': drag('Alternate crossing M/V', [-150, -50], [150, 100]),
    'Pan with the hand': async (hand) => {
      await hand.pick(LINE);
      await hand.key('1');
      await hand.press(50, 50);
      await hand.move(90, 90);
      await hand.during();
      await hand.release();
    },
  },

  angles: {
    'Angle Restricted Line': drag('Angle Restricted Line', [0, 0], [60, 40], [120, 95]),
    'Angle Restricted Line, another angle': drag('Angle Restricted Line', [0, 0], [-40, 120]),
    'Converging Lines': clicks('Converging Lines', [-150, -50], [150, -50], [0, 60]),
    'Foldable Line': clicks('Foldable Line', OPEN_VERTEX, [-150, 30]),
    'Foldable Line over a vertex that needs nothing': clicks(
      'Foldable Line',
      FLAT_VERTEX,
      [80, 80]
    ),
  },

  'line picks': {
    'Perpendicular Line': clicks('Perpendicular Line', [50, 100], TO_THE_RIGHT),
    'Parallel Line': clicks('Parallel Line', [50, 50], ON_LOOSE, TO_THE_RIGHT),
    'Mirror Line over a crease': clicks('Mirror Line', ON_LOOSE, TO_THE_RIGHT),
    'Mirror Line by points': clicks('Mirror Line', [50, 50], [100, 50], [150, 100]),
    'Angle Bisector by points': clicks('Angle Bisector', [150, 0], [0, 0], [0, 150], ON_LOOSE),
    'Angle Bisector between creases': clicks('Angle Bisector', TO_THE_RIGHT, DOWNWARD, ON_LOOSE),
    'Regular Polygon': clicks('Regular Polygon', [0, 0], [50, 0]),
    'Solve Fold Angles': clicks('Solve Fold Angles', TO_THE_RIGHT, DOWNWARD, DOWN_LEFT),
  },

  lengthen: {
    'Extend Line through creases': async (hand) => {
      await hand.pick('Extend Line');
      await hand.press(-120, 20);
      await hand.move(20, 120);
      await hand.during();
      await hand.release();
      await hand.click(60, 200);
    },
    'Extend Line by a click': clicks('Extend Line', ON_LOOSE, [200, 20]),
    'Extend Line in the active line type': async (hand) => {
      await hand.pick('Extend Line');
      await hand.pressButton('Active');
      await hand.click(...ON_LOOSE);
      await hand.move(200, 20);
      await hand.during();
      await hand.click(200, 20);
    },
    'Extend Line by its key': async (hand) => {
      await hand.pick(BOX_SELECT);
      await hand.key('e');
      await hand.click(...ON_VALLEY);
      await hand.move(-60, 100);
      await hand.during();
      await hand.click(-60, 100);
    },
  },

  boxes: {
    'Box Select': drag(BOX_SELECT, [-170, -170], [170, 20]),
    'Box Select, adding with Shift': async (hand) => {
      await hand.selectAt(...ON_LOOSE);
      await hand.keyDown('Shift');
      await drag(BOX_SELECT, [-170, 80], [-20, 170])(hand);
      await hand.keyUp('Shift');
    },
    'Box Select, a click': oneClick(BOX_SELECT, ON_VALLEY),
    'A box with no tool on the canvas': async (hand) => {
      await hand.pickByName('CreaseSetFoldAngle');
      await hand.press(-170, -170);
      await hand.move(-120, 20);
      await hand.during();
      await hand.release();
    },
    'Box Deselect': withSelected(ON_VALLEY, drag('Box Deselect', [-120, -160], [-80, 60])),
    'Flip Mountain/Valley, a box': drag('Flip Mountain/Valley', [-170, -170], [70, 70]),
    'Flip Mountain/Valley, a click': oneClick('Flip Mountain/Valley', ON_LOOSE),
    'Eraser, a box': drag('Eraser', [-170, 80], [-20, 170]),
    'Eraser, a click': clicks('Eraser', ON_VALLEY),
    'Erase with the right button': async (hand) => {
      await hand.pick(LINE);
      await hand.press(-170, 80, 'right');
      await hand.move(-20, 170);
      await hand.during();
      await hand.release('right');
    },
    'Suppression Region': drag('Suppression Region', [-170, 80], [-20, 170]),
  },

  lassos: {
    'Lasso Select': drag('Lasso Select', ...LASSO),
    'Lasso Deselect': async (hand) => {
      await drag(BOX_SELECT, [-170, -170], [170, 170])(hand);
      await drag('Lasso Deselect', ...LASSO)(hand);
    },
    'Polygon Select': async (hand) => {
      await hand.pickByName('SelectPolygon');
      await hand.press(...LASSO[0]);
      for (const point of LASSO.slice(1)) await hand.move(...point);
      await hand.during();
      await hand.release();
    },
  },

  moving: {
    'Move selected creases': withSelected(
      ON_LOOSE,
      clicks('Move selected creases', [100, -150], [50, 50])
    ),
    'Copy selected creases': withSelected(
      ON_LOOSE,
      clicks('Copy selected creases', [100, -150], [50, 50])
    ),
    'Move by four points': withSelected(
      ON_LOOSE,
      clicks('Move by four points', [100, -150], [150, -50], [50, 50], [150, 100])
    ),
    'Copy by four points': withSelected(
      ON_LOOSE,
      clicks('Copy by four points', [100, -150], [150, -50], [50, 50], [150, 100])
    ),
    'Drag the selection, with no tool on the canvas': async (hand) => {
      await hand.selectAt(...ON_LOOSE);
      await hand.key('Shift+F');
      await hand.press(...ON_LOOSE);
      await hand.move(100, 0);
      await hand.move(75, 100);
      await hand.during();
      await hand.release();
    },
    'Move Vertex': drag('Move Vertex', FLAT_VERTEX, [30, 30], [50, 50]),
    'Pin Vertex, then Move': async (hand) => {
      await hand.pick('Pin Vertex');
      await hand.click(100, -150);
      await withSelected(ON_LOOSE, clicks('Move selected creases', [100, -150], [50, 50]))(hand);
    },
  },

  'images and text': {
    'Text by a click': async (hand) => {
      await hand.pick('Text annotation');
      await hand.click(50, 60);
      await hand.type('Fold here');
      await hand.during();
      await hand.key('Escape');
    },
    'Text in a box': async (hand) => {
      await hand.pick('Text annotation');
      await hand.press(-150, 20);
      await hand.move(-20, 80);
      await hand.during();
      await hand.release();
      await hand.type('Fold here');
      await hand.key('Escape');
    },
    'Move an image': async (hand) => {
      await hand.addPicture({ x: 50, y: 75 }, 100);
      await hand.press(50, 75);
      await hand.move(-50, 50);
      await hand.during();
      await hand.release();
    },
  },

  apply: {
    Voronoi: async (hand) => {
      await hand.pick('Voronoi');
      for (const seed of [
        [50, 50],
        [150, 100],
        [100, 150],
      ])
        await hand.click(...seed);
      await hand.during();
      await hand.pressButton('Apply Voronoi');
    },
    'Concentric from two circles': async (hand) => {
      await clicks('Draw circle', [50, 50], [100, 50])(hand);
      await clicks('Draw circle', [-50, -150], [0, -150])(hand);
      await hand.pick(BOX_SELECT);
      await hand.click(50 + 50 * Math.SQRT1_2, 50 + 50 * Math.SQRT1_2);
      await hand.keyDown('Shift');
      await hand.click(-50 + 50 * Math.SQRT1_2, -150 + 50 * Math.SQRT1_2);
      await hand.keyUp('Shift');
      await hand.pick('Concentric from two circles');
      await hand.pressButton('Apply circle');
    },
    'Solve Fold Angles, applied': async (hand) => {
      await hand.pick('Solve Fold Angles');
      for (const at of [TO_THE_RIGHT, DOWNWARD, DOWN_LEFT]) await hand.click(...at);
      await hand.during();
      await hand.key('Enter');
    },
    'Solve Undecided Creases': async (hand) => {
      await hand.selectAt(...DOWN_LEFT);
      await hand.pickByName('CreaseMakeUnassigned');
      await hand.pick('Solve Undecided Creases');
      await hand.click(...FLAT_VERTEX);
      await hand.during();
      await hand.key('Enter');
    },
  },

  measures: {
    'Measure Length by points': clicks('Measure Length', [50, 50], [150, 150]),
    'Measure Angle': clicks('Measure Angle', [150, 50], [50, 50], [100, 150]),
  },

  'colour and angle': {
    'A valley line': async (hand) => {
      await hand.pressLineType('Valley');
      await drag(LINE, [50, 50], [150, 150])(hand);
    },
    'An auxiliary line': async (hand) => {
      await hand.pressLineType('Auxiliary');
      await drag(LINE, [50, 50], [150, 150])(hand);
    },
    'A mountain line, valley while Control is held': async (hand) => {
      await hand.pressLineType('Mountain');
      await hand.pick(LINE);
      await hand.keyDown('Control');
      await hand.press(50, 50);
      await hand.move(150, 150);
      await hand.during();
      await hand.release();
      await hand.keyUp('Control');
    },
    'A line at 90 degrees': async (hand) => {
      await hand.setCreaseAngle('90');
      await drag(LINE, [50, 50], [150, 150])(hand);
      await hand.setCreaseAngle('180');
    },
    'Line type and angle changed with Line in hand': async (hand) => {
      await hand.pick(LINE);
      await hand.pressLineType('Valley');
      await hand.setCreaseAngle('90');
      await hand.press(50, 50);
      await hand.move(150, 150);
      await hand.during();
      await hand.release();
      await hand.setCreaseAngle('180');
    },
    'Rabbit Ear at 90 degrees': async (hand) => {
      await hand.setCreaseAngle('90');
      await clicks('Rabbit Ear', [50, 50], [150, 50], [50, 150])(hand);
      await hand.setCreaseAngle('180');
    },
    'Set fold angle': async (hand) => {
      await hand.selectAt(...ON_LOOSE);
      await hand.key('Shift+F');
      await hand.pressButton('Fold 90 degrees (square)');
    },
    'Divided Line in three': async (hand) => {
      await hand.pick('Divided Line');
      await hand.fill('Division count', '3');
      await hand.press(50, 50);
      await hand.move(150, 150);
      await hand.during();
      await hand.release();
    },
  },

  Escape: {
    'after one click of a line': async (hand) => {
      await hand.pick(LINE);
      await hand.click(50, 50);
      await hand.move(150, 150);
      await hand.during();
      await hand.key('Escape');
    },
    'after two points of three': async (hand) => {
      await hand.pick('Rabbit Ear');
      await hand.click(50, 50);
      await hand.click(150, 50);
      await hand.move(50, 150);
      await hand.during();
      await hand.key('Escape');
    },
    'after creases to extend are picked': async (hand) => {
      await hand.pick('Extend Line');
      await hand.click(...ON_LOOSE);
      await hand.move(150, 100);
      await hand.during();
      await hand.key('Escape');
    },
    'with creases selected, then again': async (hand) => {
      await hand.selectAt(...ON_LOOSE);
      await hand.pick(LINE);
      await hand.key('Escape');
      await hand.during({ drawsNothing: true });
      await hand.key('Escape');
    },
    'with fold angles to choose': async (hand) => {
      await hand.pick('Solve Fold Angles');
      for (const at of [TO_THE_RIGHT, DOWNWARD, DOWN_LEFT]) await hand.click(...at);
      await hand.during();
      await hand.key('Escape');
    },
  },

  'leaving and coming back': {
    'with a tool in hand': async (hand) => {
      await hand.pick('Angle Bisector');
      await hand.leaveAndComeBack();
      await hand.click(150, 0);
      await hand.click(0, 0);
      await hand.click(0, 150);
      await hand.move(...ON_LOOSE);
      await hand.during();
      await hand.click(...ON_LOOSE);
    },
    'halfway through a gesture': async (hand) => {
      await hand.pick(LINE);
      await hand.click(50, 50);
      await hand.leaveAndComeBack();
      await hand.move(150, 150);
      await hand.during({ drawsNothing: true });
    },
    'with creases selected': async (hand) => {
      await hand.selectAt(...ON_LOOSE);
      await hand.leaveAndComeBack();
    },
  },

  touch: {
    'Line with one finger': async (hand) => {
      await hand.pick(LINE);
      await hand.touch('touchStart', [50, 50]);
      await hand.touch('touchMove', [100, 80]);
      await hand.touch('touchMove', [150, 150]);
      await hand.during();
      await hand.touch('touchEnd');
    },
    'a second finger takes the view': async (hand) => {
      await hand.pick(LINE);
      await hand.touch('touchStart', [50, 50]);
      await hand.touch('touchMove', [100, 80]);
      await hand.touch('touchStart', [100, 80], [-50, 80]);
      for (const step of [10, 20, 30, 40])
        await hand.touch('touchMove', [100 + step, 80 + step], [-50 - step, 80 + step]);
      await hand.during();
      await hand.touch('touchEnd');
    },
    'a touch that is taken away': async (hand) => {
      await hand.pick(LINE);
      await hand.touch('touchStart', [50, 50]);
      await hand.touch('touchMove', [100, 80]);
      await hand.touch('touchMove', [150, 150]);
      await hand.during();
      await hand.touch('touchCancel');
    },
    'the Shift button, then two creases': async (hand) => {
      await hand.pick(BOX_SELECT);
      await hand.pressOnRail('Add to selection');
      await hand.tap(...ON_LOOSE);
      await hand.during();
      await hand.tap(...ON_VALLEY);
      await hand.pressOnRail('Add to selection');
    },
    // By a tap, not a click: once the pointer has passed over bare canvas, a click measures from a point.
    'Measure Length of a crease': async (hand) => {
      await hand.pick('Measure Length');
      await hand.tap(137, -76);
    },
  },
};

/** An iPad-sized page under a finger: the rail is there, and so is the Shift button. */
const TOUCH_PAGE = {
  viewport: { width: 1180, height: 820 },
  hasTouch: true,
  isMobile: true,
};

// ---------------------------------------------------------------------------
// Where the tools are

const EDITS_OWN = 'it is made on Edit’s canvas';
const WORKSPACE_LEFT = 'the window closes with the workspace it is over';

/** The tools with neither a button nor a key of their own, on keys the app has free. */
const KEYS_GIVEN = {
  'cp.action.select-polygon': { key: 'F8' },
  'cp.action.crease-make-unassigned': { key: 'F9' },
};
const TOOL_KEYS = {
  CreaseSetFoldAngle: 'Shift+F',
  SelectPolygon: KEYS_GIVEN['cp.action.select-polygon'].key,
  CreaseMakeUnassigned: KEYS_GIVEN['cp.action.crease-make-unassigned'].key,
};

/**
 * A place with the crease-pattern canvas in it: how it is opened on a pattern,
 * and what the pattern and the selection are there. `lacks` names the gestures
 * it has nothing for, by group and gesture, and why.
 */
const SURFACES = {
  edit: {
    async load(page, url) {
      await page.goto(new URL('/edit', url).href, { waitUntil: 'load', timeout: 120000 });
      await page.waitForFunction(
        () => window.__treemakerWorkspaceStore?.getState().engineReady === true,
        null,
        { timeout: 120000 }
      );
    },
    /** The pattern as a new file, framed, with no tool from the last one. */
    async start(page) {
      const opened = await page.evaluate(async (text) => {
        const store = window.__treemakerWorkspaceStore;
        store.setState({ oristudioCpActiveToolId: null });
        const files = { openTextFile: async () => ({ text, name: 'tools.cp', path: null }) };
        return store.getState().openProject(files, { confirmDiscard: false });
      }, PATTERN);
      if (!opened) throw new Error('The pattern did not open');
    },
    read: (page) =>
      page.evaluate(() => {
        const state = window.__treemakerWorkspaceStore.getState();
        return {
          pattern: state.oristudioCpDocument.document.crease_pattern,
          annotations: state.oristudioCpAnnotations,
          pins: state.oristudioCpPinnedVertices,
          selection: state.oristudioCpSelection,
          error: state.oristudioCpError,
        };
      }),
    pickByName: (page, operation) =>
      page.evaluate(
        (name) => window.__treemakerWorkspaceStore.getState().requestOristudioCpAction(name),
        operation
      ),
    addImage: (page, image) =>
      page.evaluate(
        (each) => window.__treemakerWorkspaceStore.getState().addAnnotation(each),
        image
      ),
    canvas: (page) => page.locator('canvas.cp-webgl-layer'),
    viewport: { width: 1180, height: 820 },
    lacks: {},
  },

  modal: {
    async load(page, url) {
      await page.addInitScript((bindings) => {
        localStorage.setItem('oristudio:shortcuts', JSON.stringify({ version: 2, bindings }));
      }, KEYS_GIVEN);
      await page.goto(new URL('/diagram', url).href, { waitUntil: 'load', timeout: 120000 });
      await page.waitForFunction(
        () =>
          window.__treemakerWorkspaceStore?.getState().engineReady === true &&
          '__treemakerCpEditor' in window,
        null,
        { timeout: 120000 }
      );
    },
    /** A window opened for this pattern, as a new step is drawn, with no tool from the last one. */
    async start(page) {
      const dialog = patternDialog(page);
      if (await dialog.count()) {
        await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
        const discard = page.getByRole('button', { name: 'Discard', exact: true });
        await discard.or(page.locator('body:not(:has([role="dialog"]))')).first().waitFor();
        if (await discard.count()) await discard.click();
        await dialog.waitFor({ state: 'detached' });
      }
      await page.evaluate(() =>
        window.__treemakerWorkspaceStore.setState({ oristudioCpActiveToolId: null })
      );
      await page.getByRole('button', { name: 'More ways to add steps' }).click();
      await page.getByRole('menuitem', { name: 'Draw pattern…' }).click();
      await dialog.getByRole('button', { name: /^Drop a .cp/ }).waitFor();
      await dialog.evaluate((element, text) => {
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(new File([text], 'tools.cp'));
        const init = { bubbles: true, cancelable: true, dataTransfer };
        element.dispatchEvent(new DragEvent('drop', init));
      }, PATTERN);
      await dialog.locator('canvas').waitFor();
      await page.waitForFunction(
        () => window.__treemakerCpEditor()?.getState().document !== null,
        null,
        { timeout: 30000 }
      );
    },
    read: (page) =>
      page.evaluate(() => {
        const state = window.__treemakerCpEditor().getState();
        return {
          pattern: state.document.document.crease_pattern,
          annotations: [],
          pins: [],
          selection: state.selection,
          error: state.error,
        };
      }),
    pickByName: (page, operation) => page.keyboard.press(TOOL_KEYS[operation]),
    canvas: (page) => patternDialog(page).locator('canvas.cp-webgl-layer'),
    // Tall enough for the paper to be as large as on Edit's page, and so wide that no tool's window lies on it.
    viewport: { width: 1440, height: 802 },
    lacks: {
      'boxes / Suppression Region': EDITS_OWN,
      'moving / Pin Vertex, then Move': 'a pin is Edit’s, not the pattern’s',
      'images and text / Text by a click': EDITS_OWN,
      'images and text / Text in a box': EDITS_OWN,
      'images and text / Move an image': 'a reference image lies on Edit’s canvas',
      'leaving and coming back / with a tool in hand': WORKSPACE_LEFT,
      'leaving and coming back / halfway through a gesture': WORKSPACE_LEFT,
      'leaving and coming back / with creases selected': WORKSPACE_LEFT,
    },
  },
};

const patternDialog = (page) => page.getByRole('dialog', { name: 'Draw pattern' });

/** The gestures of a group that `surfaces` all have something for. */
const casesOn = (surfaces, group) =>
  Object.entries(GROUPS[group]).filter(([name]) =>
    surfaces.every(({ lacks }) => !(`${group} / ${name}` in lacks))
  );

// ---------------------------------------------------------------------------
// Waiting

/**
 * Runs in the page before the app: keeps count of what the app has asked its
 * workers (Comlink's messages, each answered under its own id), so a picture is
 * taken when the kernel has answered and not when the screen has merely been
 * still for a while.
 */
const COUNT_ENGINE_CALLS = () => {
  const Native = window.Worker;
  /**
   * `waiting`: each call still to be answered, with its worker and what it asks
   * for. `asked`: how many there have been. `drawn`: how many of those have been
   * answered and their answer drawn.
   */
  const engine = { waiting: new Map(), asked: 0, drawn: 0 };
  window.__cpToolsCheckEngine = engine;
  window.Worker = class extends Native {
    constructor(...args) {
      super(...args);
      this.addEventListener('message', (event) => engine.waiting.delete(event.data?.id));
    }

    postMessage(message, options) {
      // RELEASE is Comlink letting go of a worker, sent when memory is freed and often to a stopped one.
      if (message?.id && message.type && message.type !== 'RELEASE') {
        engine.waiting.set(message.id, { worker: this, call: (message.path ?? []).join('.') });
        engine.asked += 1;
      }
      super.postMessage(message, options);
    }

    /** What a stopped worker was asked is never answered. */
    terminate() {
      for (const [id, { worker }] of engine.waiting) if (worker === this) engine.waiting.delete(id);
      super.terminate();
    }
  };
};

const engineCalls = (page) => page.evaluate(() => window.__cpToolsCheckEngine.asked);

/** An answer can make the app ask again, so this goes on until a drawn frame asks for nothing new. */
async function engineAnswered(page) {
  for (let guard = 0; guard < 50; guard += 1) {
    await settle(page);
    try {
      await page.waitForFunction(() => window.__cpToolsCheckEngine.waiting.size === 0, null, {
        timeout: 60000,
      });
    } catch {
      const calls = await page.evaluate(() =>
        [...window.__cpToolsCheckEngine.waiting.values()].map(({ call }) => call)
      );
      throw new Error(`The engine did not answer ${calls.join(', ')}`);
    }
    const askedMore = await page.evaluate(() => {
      const engine = window.__cpToolsCheckEngine;
      const more = engine.asked !== engine.drawn;
      engine.drawn = engine.asked;
      return more;
    });
    if (!askedMore) return;
  }
  throw new Error('The kernel is never done');
}

// ---------------------------------------------------------------------------
// The hand

/** Room at the canvas's top and bottom for what floats there, which `darkBox` must not see. */
const PAPER_CLIP = { top: 64, bottom: 64 };
/** Darker than this is the paper's outline, by the browser: WebKit draws some sides of it lighter. */
const PAPER_INK = { chromium: 90, webkit: 150 };

class Hand {
  constructor(page, surface, touchscreen) {
    this.page = page;
    this.surface = surface;
    this.touchscreen = touchscreen;
    this.rail = page.getByRole('complementary', { name: 'Crease pattern tools' });
    this.window = page.getByRole('region', { name: 'Crease pattern tool options' });
  }

  /** On the pattern, framed, with Box Select in hand and nothing under the pointer. */
  async begin() {
    this.shots = {};
    this.before = null;
    this.drawsNothing = false;
    this.saidDuring = {};
    await this.surface.start(this.page);
    await engineAnswered(this.page);
    const box = await this.surface.canvas(this.page).boundingBox();
    if (!box) throw new Error('No canvas');
    this.resting = { x: box.x + 8, y: box.y + box.height / 2 };
    await this.pressLineType('Mountain');
    await this.pressOnRail(BOX_SELECT);
    await this.rest();
    await engineAnswered(this.page);
    const clip = {
      x: box.x,
      y: box.y + PAPER_CLIP.top,
      width: box.width,
      height: box.height - PAPER_CLIP.top - PAPER_CLIP.bottom,
    };
    const ink = PAPER_INK[this.page.context().browser().browserType().name()];
    const paper = await darkBox(this.page, await this.page.screenshot({ clip }), ink);
    if (!paper) throw new Error('No paper on the canvas');
    this.paper = {
      x: clip.x + paper.minX,
      y: clip.y + paper.minY,
      width: paper.maxX - paper.minX,
      height: paper.maxY - paper.minY,
    };
    if (Math.abs(this.paper.width - this.paper.height) > 3)
      throw new Error(`The paper is not square on screen: ${JSON.stringify(this.paper)}`);
  }

  /** A point of the pattern on the page. */
  at(x, y) {
    return {
      x: this.paper.x + ((x + 200) / 400) * this.paper.width,
      y: this.paper.y + ((y + 200) / 400) * this.paper.height,
    };
  }

  async rest() {
    if (!this.touchscreen) await this.page.mouse.move(this.resting.x, this.resting.y);
  }

  /** The canvas and what is drawn over it, once the kernel has answered and nothing moves. */
  async shot() {
    for (let guard = 0; guard < 20; guard += 1) {
      const asked = await engineCalls(this.page);
      await engineAnswered(this.page);
      const picture = await steadyShot(this.page, this.surface.canvas(this.page), {
        masked: false,
      });
      if ((await engineCalls(this.page)) === asked) return picture;
    }
    throw new Error('The kernel is never done');
  }

  /** The picture in the middle of the gesture. */
  async during({ drawsNothing = false } = {}) {
    if (!this.before) throw new Error('The case takes a picture before it picks a tool');
    this.shots.during = await this.shot();
    this.drawsNothing = !drawsNothing && this.shots.during.equals(this.before);
    this.saidDuring = await this.said();
  }

  async pick(label) {
    await this.pressOnRail(label);
    await this.rest();
    this.before = await this.shot();
  }

  async pickByName(operation) {
    await this.surface.pickByName(this.page, operation);
    await this.rest();
    this.before = await this.shot();
  }

  async pressOnRail(label) {
    const button = this.rail.getByRole('button', { name: label, exact: true });
    if ((await button.count()) === 0) {
      const shut = this.rail.locator('button[aria-expanded="false"]');
      while ((await shut.count()) > 0) await shut.first().click();
    }
    if (this.touchscreen) await button.tap();
    else await button.click();
    await engineAnswered(this.page);
  }

  pressLineType(label) {
    return this.pressOnRail(label);
  }

  async pressButton(label) {
    await this.window.getByRole('button', { name: label, exact: true }).click();
    await engineAnswered(this.page);
    await this.rest();
  }

  async fill(label, value) {
    const field = this.window.getByLabel(label, { exact: true });
    await field.fill(value);
    await field.press('Enter');
    await field.blur();
    await this.rest();
  }

  async setCreaseAngle(degrees) {
    const field = this.page.getByLabel('Crease angle in degrees', { exact: true });
    // Clicked and typed: the field rewrites its text when it takes focus, which `fill` types into.
    await field.click();
    await this.page.keyboard.type(degrees);
    await this.page.keyboard.press('Enter');
    const taken = await field.inputValue();
    if (taken !== `${degrees}°`) throw new Error(`The crease angle reads ${taken}, not ${degrees}`);
    await this.rest();
  }

  async move(x, y) {
    const to = this.at(x, y);
    // Each step redraws the canvas in software, which is where a run's time goes.
    await this.page.mouse.move(to.x, to.y, { steps: 2 });
    await engineAnswered(this.page);
  }

  async press(x, y, button = 'left') {
    await this.move(x, y);
    await this.page.mouse.down({ button });
    await engineAnswered(this.page);
  }

  async release(button = 'left') {
    await this.page.mouse.up({ button });
    await engineAnswered(this.page);
  }

  async click(x, y) {
    await this.press(x, y);
    await this.release();
  }

  /** Select one crease as a hand does: a click with Box Select. */
  async selectAt(x, y) {
    await this.pick(BOX_SELECT);
    await this.click(x, y);
    await this.rest();
  }

  async key(key) {
    await this.page.keyboard.press(key);
    await engineAnswered(this.page);
  }

  async keyDown(key) {
    await this.page.keyboard.down(key);
  }

  async keyUp(key) {
    await this.page.keyboard.up(key);
  }

  async type(text) {
    await this.page.locator('[contenteditable="true"]').waitFor({ state: 'visible' });
    await this.page.keyboard.type(text);
  }

  async addPicture(center, size) {
    await this.surface.addImage(this.page, {
      kind: 'image',
      id: 'tools-check',
      src: PICTURE,
      naturalWidth: 8,
      naturalHeight: 8,
      center,
      width: size,
      height: size,
      rotation: 0,
      crop: { x: 0, y: 0, w: 1, h: 1 },
      opacity: 1,
      locked: false,
      hidden: false,
      z: 0,
    });
    this.before = await this.shot();
  }

  /** To another workspace and back by the workspace bar, as the app does it: no page load. */
  async leaveAndComeBack() {
    const canvas = this.surface.canvas(this.page);
    const workspaces = this.page.getByRole('complementary', { name: 'Workspaces' });
    await workspaces.getByRole('button', { name: /^Fold/ }).click();
    await canvas.waitFor({ state: 'hidden' });
    await workspaces.getByRole('button', { name: /^Edit/ }).click();
    await canvas.waitFor({ state: 'visible' });
    await this.rest();
    this.before = await this.shot();
  }

  /** The fingers on the glass now, as the browser gets them from the screen. */
  async touch(type, ...points) {
    this.fingers ??= await this.page.context().newCDPSession(this.page);
    await this.fingers.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: points.map((point, id) => ({ ...this.at(...point), id })),
    });
    await engineAnswered(this.page);
  }

  async tap(x, y) {
    await this.touch('touchStart', [x, y]);
    await this.touch('touchEnd');
  }

  /** The gesture is over: its picture, and what it left as text. */
  async end() {
    await this.rest();
    this.shots.after = await this.shot();
    const left = await this.surface.read(this.page);
    return {
      shots: this.shots,
      drawsNothing: this.drawsNothing === true,
      left: words(left),
      saidDuring: this.saidDuring,
      said: await this.said(),
    };
  }

  /** What the tool's window and the canvas's own bars say. */
  async said() {
    const text = async (locator) =>
      (await locator.allInnerTexts()).map((each) => each.replace(/\s+/g, ' ').trim());
    return {
      'words in the tool window': await text(this.window),
      'words in the status strip': await text(this.page.locator('[data-viewport-status-readout]')),
      'errors the canvas counts': await text(this.page.locator('[data-diagnostic-hud]')),
    };
  }
}

const number = (value) => String(Math.round(value * 1e6) / 1e6 + 0);
const point = ({ x, y }) => `${number(x)},${number(y)}`;

/** The pattern as lines of text, a crease to a line. */
function words({ pattern, annotations, pins, selection, error }) {
  const angle = (each) => (each.fold_magnitude == null ? '' : ` at ${each.fold_magnitude}`);
  return {
    creases: pattern.line_segments.map(
      (each) => `${each.color} ${point(each.a)} to ${point(each.b)}${angle(each)}`
    ),
    circles: pattern.circles.map((each) => `${each.color} ${point(each)} r ${number(each.r)}`),
    points: pattern.points.map(point),
    'images, texts and regions': annotations.map(
      (each) =>
        `${each.kind} ${point(each.center)} ${number(each.width)} x ${number(each.height)} ${JSON.stringify(each.runs ?? each.text ?? each.content ?? '')}`
    ),
    pins: pins.map(point),
    selection: Object.entries(selection).map(([kind, ids]) => `${kind} ${JSON.stringify(ids)}`),
    error: error ? [String(error)] : [],
  };
}

// ---------------------------------------------------------------------------
// Running

/**
 * The canvas's own bars are read as words, and out of the picture. A tool's bar
 * stays in it, without what the browser draws a shade differently from run to
 * run: rounded corners and shadows.
 */
const PICTURE_STYLE = `
  section[data-pin], [data-viewport-toolbar], [data-viewport-status-readout],
  [data-diagnostic-hud], [data-sonner-toaster] { opacity: 0 !important; }
  [data-sonner-toaster] { pointer-events: none !important; }
  * { caret-color: transparent !important; border-radius: 0 !important; box-shadow: none !important; }
`;

async function openPage(browser, url, surface, group) {
  const touchscreen = group === 'touch';
  const context = await browser.newContext({
    ...(touchscreen ? TOUCH_PAGE : { viewport: surface.viewport }),
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
    locale: 'en-US',
  });
  await context.addInitScript(COUNT_ENGINE_CALLS);
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (error) => problems.push(error.message));
  await surface.load(page, url);
  await page.addStyleTag({ content: PICTURE_STYLE });
  return { context, page, problems, hand: new Hand(page, surface, touchscreen) };
}

/** So a long group does not keep everybody waiting: how many cases one page does. */
const CASES_PER_PAGE = 6;

/** A group's cases in the lots a page does, the same lots on both sides. */
function lots(cases) {
  return Array.from({ length: Math.ceil(cases.length / CASES_PER_PAGE) }, (_, i) =>
    cases.slice(i * CASES_PER_PAGE, (i + 1) * CASES_PER_PAGE)
  );
}

/** One lot of a group's cases on one server, in order on one page. */
async function runCases(browser, url, surface, group, cases) {
  const results = {};
  let open = null;
  for (const [name, run] of cases) {
    try {
      open ??= await openPage(browser, url, surface, group);
      open.problems.length = 0;
      await open.hand.begin();
      await run(open.hand);
      results[name] = await open.hand.end();
      if (open.problems.length > 0) throw new Error(`page error: ${open.problems[0]}`);
    } catch (error) {
      results[name] = { failed: error.message.split('\n')[0] };
      const page = open?.page;
      results[name].shots = page ? { after: await page.screenshot().catch(() => null) } : {};
      // A gesture left half done would be the next one's.
      await open?.context.close();
      open = null;
    }
  }
  await open?.context.close();
  return results;
}

/** Run the jobs, so many at a time. */
async function inParallel(jobs, limit) {
  const queue = [...jobs];
  const worker = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) await job();
  };
  await Promise.all(Array.from({ length: Math.min(limit, jobs.length) }, worker));
}

// ---------------------------------------------------------------------------
// Comparing

const fileName = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-');

/** Do two lines say the same, but for numbers no further apart than `apart`? */
function sameLine(a, b, apart) {
  if (a === b || apart === 0) return a === b;
  const NUMBER = /-?\d+(?:\.\d+)?/g;
  const [left, right] = [a.match(NUMBER) ?? [], b.match(NUMBER) ?? []];
  return (
    a.replace(NUMBER, '#') === b.replace(NUMBER, '#') &&
    left.every((each, at) => Math.abs(each - right[at]) <= apart)
  );
}

/** Lines only one side has, as a diff; a repeated line counts as often as it is there. */
function lineDiff(before, after, apart) {
  const left = [...before];
  const added = after.filter((line) => {
    const at = left.findIndex((each) => sameLine(each, line, apart));
    if (at >= 0) left.splice(at, 1);
    return at < 0;
  });
  if (
    left.length + added.length === 0 &&
    before.some((line, at) => !sameLine(line, after[at], apart))
  )
    return ['  the same lines, in another order'];
  return [...left.map((line) => `- ${line}`), ...added.map((line) => `+ ${line}`)];
}

/** What a click off the grid places, which is only as near as a pixel of the canvas. */
const PLACED = new Set(['creases', 'circles', 'points']);
const ONE_PIXEL = 1;

/** What differs between the two sides in one case, as lines to print; empty when nothing does. */
async function compareCase(page, sides, results, picturePath, pictures) {
  const [one, other] = sides;
  const [left, right] = sides.map((side) => results[side]);
  const report = [];
  for (const side of sides) {
    const result = results[side];
    if (result.failed) {
      report.push(`could not be done on "${side}": ${result.failed}`);
      if (result.shots.after) report.push(`  the page then  ${picturePath(side, 'after')}`);
    } else if (result.drawsNothing) report.push(`draws nothing during it on "${side}"`);
  }
  if (left.failed || right.failed) return report;

  const from = (side, when) => `  ${side.padEnd(7)} ${picturePath(side, when)}`;
  for (const when of pictures ? ['during', 'after'] : []) {
    const [a, b] = [left.shots[when], right.shots[when]];
    if ((!a && !b) || (a && b && a.equals(b))) continue;
    if (!a || !b) {
      report.push(`the picture ${when} it is missing on "${a ? other : one}"`);
      continue;
    }
    const diff = await pixelDiff(page, a, b);
    if (diff.sameSize && diff.differing === 0) continue;
    const label = `the picture ${when} it`;
    if (diff.sameSize) {
      await writeFile(picturePath('diff', when), Buffer.from(diff.diff, 'base64'));
      report.push(
        `${label}: ${diff.differing} pixels differ, by up to ${diff.maxDelta} of 255`,
        ...[...sides, 'diff'].map((side) => from(side, when))
      );
    } else {
      report.push(
        `${label}: ${diff.sizes.map((size) => size.join(' x ')).join(' became ')}`,
        ...sides.map((side) => from(side, when))
      );
    }
  }
  const compareWords = (when, leftWords, rightWords) => {
    for (const what of Object.keys(leftWords)) {
      // Of the two places, each has a view of its own.
      if (!pictures && what === 'words in the status strip') continue;
      const apart = !pictures && PLACED.has(what) ? ONE_PIXEL : 0;
      const lines = lineDiff(leftWords[what], rightWords[what], apart);
      if (lines.length > 0)
        report.push(`the ${what} ${when} it:`, ...lines.map((line) => `  ${line}`));
    }
  };
  compareWords('during', left.saidDuring, right.saidDuring);
  compareWords('after', { ...left.left, ...left.said }, { ...right.left, ...right.said });
  return report;
}

/**
 * Do the gestures on two sides, `{ name: { url, surface } }`, and say what
 * differs: with `pictures` each picture as well, for the same place on two
 * servers.
 */
async function compareSides({ sides, groups, browserType, pages, pictures }) {
  await rm(outputRoot, { recursive: true, force: true });
  const names = Object.keys(sides);
  const surfaces = Object.values(sides).map(({ surface }) => surface);
  const browser = await browserType.launch();
  try {
    const results = Object.fromEntries(names.map((side) => [side, {}]));
    // The two sides' pages of a lot are next to each other in the queue, so a slow Mac is slow for both.
    const jobs = groups.flatMap((group) =>
      lots(casesOn(surfaces, group)).flatMap((cases) =>
        Object.entries(sides).map(([side, { url, surface }]) => async () => {
          const drawn = await runCases(browser, url, surface, group, cases);
          results[side][group] = { ...results[side][group], ...drawn };
        })
      )
    );
    await inParallel(jobs, pages);

    const page = await browser.newPage();
    let cases = 0;
    const differences = [];
    for (const group of groups) {
      const folder = (side) => path.join(outputRoot, side, fileName(group));
      await Promise.all([...names, 'diff'].map((side) => mkdir(folder(side), { recursive: true })));
      for (const [name] of casesOn(surfaces, group)) {
        cases += 1;
        const picturePath = (side, when) =>
          path.join(folder(side), `${fileName(name)}-${when}.png`);
        const both = Object.fromEntries(names.map((side) => [side, results[side][group][name]]));
        for (const side of names)
          for (const [when, shot] of Object.entries(both[side].shots))
            if (shot) await writeFile(picturePath(side, when), shot);
        const report = await compareCase(page, names, both, picturePath, pictures);
        if (report.length > 0)
          differences.push([`${group} / ${name}`, ...report.map((l) => `  ${l}`)]);
      }
    }
    return { cases, differences };
  } finally {
    await browser.close();
  }
}

// ---------------------------------------------------------------------------

async function main() {
  const { values } = parseArgs({
    options: {
      before: { type: 'string' },
      after: { type: 'string' },
      group: { type: 'string', multiple: true },
      surface: { type: 'string', default: 'edit' },
      server: { type: 'string' },
      browser: { type: 'string', default: 'chromium' },
      pages: { type: 'string', default: '8' },
      list: { type: 'boolean' },
      help: { type: 'boolean' },
    },
  });
  if (values.help) return console.log(HELP);
  if (values.list) {
    for (const [group, cases] of Object.entries(GROUPS))
      console.log(
        `${group}\n${Object.keys(cases)
          .map((name) => `  ${name}\n`)
          .join('')}`
      );
    return undefined;
  }
  const surface = SURFACES[values.surface];
  if (!surface)
    throw new Error(`No surface "${values.surface}"; there is ${Object.keys(SURFACES).join(', ')}`);
  if (!(values.browser in PAPER_INK))
    throw new Error(
      `No browser "${values.browser}"; there is ${Object.keys(PAPER_INK).join(', ')}`
    );
  let sides;
  if (values.server) {
    if (values.before || values.after) throw new Error('Give --server, or --before and --after');
    sides = Object.fromEntries(
      Object.entries(SURFACES).map(([name, each]) => [name, { url: values.server, surface: each }])
    );
  } else if (values.before && values.after) {
    sides = { before: { url: values.before, surface }, after: { url: values.after, surface } };
  } else {
    throw new Error('Give both servers: --before <url> --after <url>. See --help.');
  }
  const touched = values.browser === 'chromium';
  const groups =
    values.group ?? Object.keys(GROUPS).filter((group) => touched || group !== 'touch');
  const unknown = groups.filter((group) => !GROUPS[group]);
  if (unknown.length > 0)
    throw new Error(`No group "${unknown[0]}"; there are ${Object.keys(GROUPS).join(', ')}`);

  const lacks = Object.entries(
    Object.assign({}, ...Object.values(sides).map((side) => side.surface.lacks))
  ).filter(([name]) => groups.some((group) => name.startsWith(`${group} / `)));
  if (lacks.length > 0)
    console.log(`Left out:\n${lacks.map(([name, why]) => `  ${name}: ${why}\n`).join('')}`);

  const started = Date.now();
  const { cases, differences } = await compareSides({
    sides,
    groups,
    browserType: playwright[values.browser],
    pages: Number(values.pages),
    // The two places are not the same size.
    pictures: !values.server,
  });
  for (const lines of differences) console.log(`\n${lines.join('\n')}`);
  const took = `${Math.round((Date.now() - started) / 1000)} s`;
  console.log(
    differences.length === 0
      ? `No difference in ${cases} gestures (${took})`
      : `\n${differences.length} of ${cases} gestures differ (${took}); --help says how to read this`
  );
  if (differences.length > 0) process.exitCode = 1;
  return undefined;
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 2;
});
