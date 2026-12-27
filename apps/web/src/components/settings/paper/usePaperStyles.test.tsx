import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  builtInPaperPreset,
  parsePaperStylePreset,
  serializePaperStylePreset,
} from '../../../lib/paper/paperPresets';
import {
  DEFAULT_PAPER_STYLE,
  setPaperStyleField,
  type PaperStyle,
} from '../../../lib/paper/paperStyle';
import type { FileService } from '../../../platform/fileService';
import { useSettingsStore } from '../../../store/settingsStore';
import { paperStyleHistory, type PaperStyleHistory } from './paperStyleHistory';
import { usePaperStyles, type PaperStylesBinding } from './usePaperStyles';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const track = vi.hoisted(() => vi.fn());
vi.mock('../../../analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../analytics')>()),
  track,
}));

interface Message {
  action: { label: string; onClick: () => void };
}
const toast = vi.hoisted(() =>
  Object.assign(
    vi.fn((_text: string, _options: Message) => 'message'),
    { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() }
  )
);
vi.mock('sonner', () => ({ toast }));

const openTextFile = vi.fn<FileService['openTextFile']>();
const saveTextFile = vi.fn<FileService['saveTextFile']>();
const fileService: FileService = {
  surface: 'web',
  supportsNativeDialogs: false,
  openTextFile,
  openBinaryFile: async () => null,
  openBinaryFiles: async () => null,
  saveTextFile,
  saveBinaryFile: async () => null,
};

let root: Root;
let history: PaperStyleHistory;
const mounted: { current: PaperStylesBinding | null } = { current: null };

function Probe() {
  const styles = usePaperStyles(history, fileService);
  useEffect(() => {
    mounted.current = styles;
  });
  return null;
}

/** What the hook says as of now. */
const styles = () => mounted.current!;

const stored = () => useSettingsStore.getState().paperStyle;
const onScreen = () => styles().nameOf(styles().inUse);
const names = () => styles().rows.map(styles().nameOf);
const rowOf = (name: string) => styles().rows.find((row) => styles().nameOf(row) === name)!;
const withFront = (front: string) => (style: PaperStyle) =>
  setPaperStyleField(style, 'paper.front', front);
/** What was counted since this was last asked. */
const counted = () => track.mock.calls.splice(0) as [string, Record<string, unknown>][];

beforeEach(() => {
  useSettingsStore.setState(useSettingsStore.getInitialState(), true);
  history = paperStyleHistory();
  root = createRoot(document.createElement('div'));
  act(() => root.render(<Probe />));
});

afterEach(() => {
  act(() => root.unmount());
  useSettingsStore.setState(useSettingsStore.getInitialState(), true);
  vi.clearAllMocks();
});

describe('the paper styles in Settings', () => {
  it('starts with the built-ins, the first on screen and in exports', () => {
    expect(names()).toEqual(['Default', 'Diagram']);
    expect(onScreen()).toBe('Default');
    expect(styles().exportsUse).toBeNull();
    expect([styles().canUndo, styles().canRedo]).toEqual([false, false]);
  });

  it('changes a copy of a built-in, made at the first change and used from then on', () => {
    act(() => styles().edit('paper.front', withFront('#123456')));
    expect(names()).toEqual(['My Default', 'Default', 'Diagram']);
    expect(onScreen()).toBe('My Default');
    expect(stored().display.paper.front).toBe('#123456');
    expect(rowOf('Default').preset.style).toEqual(DEFAULT_PAPER_STYLE);

    act(() => styles().edit('paper.front', withFront('#654321')));
    expect(names()).toEqual(['My Default', 'Default', 'Diagram']);
    // The style in the list is the one on screen, always: there is nothing to save.
    expect(stored().presets[0]!.style).toEqual(stored().display);
    expect(counted()).toEqual([
      ['paper preset saved', { how: 'edit' }],
      ['paper style changed', { source: 'settings', field: 'paper.front' }],
      ['paper style changed', { source: 'settings', field: 'paper.front' }],
    ]);
  });

  it('counts a drag once, and takes it back in one step', () => {
    const dim = (strength: number) => (style: PaperStyle) => ({
      ...style,
      light: { ...style.light, strength },
    });
    act(() => styles().edit('light', dim(0.9), { run: 'strength' }));
    const dragging = styles();
    act(() => styles().edit('light', dim(0.8), { run: 'strength' }));
    act(() => styles().edit('light', dim(0.7), { run: 'strength' }));
    // Nothing that has the list draws again for a move, nor does the app behind Settings.
    expect(styles()).toBe(dragging);
    expect(stored().display.light.strength).toBe(0.9);
    expect(history.styles().paperStyle.display.light.strength).toBe(0.7);
    act(() => history.settle());
    expect(stored().display.light.strength).toBe(0.7);
    expect(stored().presets[0]!.style).toEqual(stored().display);
    expect(counted().filter(([event]) => event === 'paper style changed')).toHaveLength(1);
    act(() => styles().undo());
    expect(onScreen()).toBe('Default');
    expect(names()).toEqual(['Default', 'Diagram']);
    expect([styles().canUndo, styles().canRedo]).toEqual([false, true]);
    act(() => styles().redo());
    expect([onScreen(), stored().display.light.strength]).toEqual(['My Default', 0.7]);
  });

  it('has what is still held of a drag in a copy, in a file, and in the settings once it is gone', async () => {
    const drag = (front: string) =>
      act(() => styles().edit('paper.front', withFront(front), { run: 'color' }));
    drag('#111111');
    drag('#222222');
    act(() => styles().duplicate(rowOf('My Default')));
    expect(stored().display.paper.front).toBe('#222222');

    drag('#333333');
    drag('#444444');
    saveTextFile.mockResolvedValue(null);
    await act(() => styles().exportFile(styles().inUse, 'button'));
    const read = parsePaperStylePreset(saveTextFile.mock.calls[0]![0].contents);
    expect(read.ok && read.preset.style.paper.front).toBe('#444444');

    drag('#555555');
    expect(stored().display.paper.front).not.toBe('#555555');
    act(() => root.render(null));
    expect(stored().display.paper.front).toBe('#555555');
  });

  it('saves what is held of a drag as the page goes', () => {
    act(() => styles().edit('paper.front', withFront('#111111'), { run: 'color' }));
    act(() => styles().edit('paper.front', withFront('#222222'), { run: 'color' }));
    act(() => void window.dispatchEvent(new Event('pagehide')));
    expect(stored().display.paper.front).toBe('#222222');
  });

  it('takes back one press at a time, and from the keys one control at a time', () => {
    const { azimuth, strength } = DEFAULT_PAPER_STYLE.light;
    const lit = (light: Partial<PaperStyle['light']>, run: string) =>
      act(() =>
        styles().edit('light', (style) => ({ ...style, light: { ...style.light, ...light } }), {
          run,
        })
      );
    const light = () => [stored().display.light.azimuth, stored().display.light.strength];
    const pressed = (drag: () => void) => {
      act(() => void window.dispatchEvent(new Event('pointerdown')));
      drag();
      act(() => void window.dispatchEvent(new Event('pointerup')));
    };
    pressed(() => lit({ azimuth: 10 }, 'aim'));
    pressed(() => lit({ azimuth: 20 }, 'aim'));
    act(() => styles().undo());
    expect(light()).toEqual([10, strength]);
    act(() => styles().undo());

    lit({ azimuth: 30 }, 'aim');
    lit({ azimuth: 40 }, 'aim');
    lit({ strength: 0.5 }, 'strength');
    act(() => styles().undo());
    expect(light()).toEqual([40, strength]);
    act(() => styles().undo());
    expect(light()).toEqual([azimuth, strength]);
  });

  it('puts another style on screen, and counts it as a built-in or the person’s own', () => {
    act(() => styles().use(rowOf('Diagram')));
    expect(onScreen()).toBe('Diagram');
    expect(stored().display).toEqual(builtInPaperPreset('diagram').style);
    act(() => styles().add());
    act(() => styles().use(rowOf('Default')));
    act(() => styles().use(rowOf('New style')));
    // The one that is on already is not picked again.
    act(() => styles().use(rowOf('New style')));
    const applied = counted().filter(([event]) => event === 'paper preset applied');
    expect(applied.map(([, properties]) => properties)).toEqual([
      { slot: 'display', preset: 'diagram' },
      { slot: 'display', preset: 'default' },
      { slot: 'display', preset: 'custom' },
    ]);
  });

  it('gives exports a style of their own, whatever is on screen, until they follow it again', () => {
    act(() => styles().setExportsUse(rowOf('Diagram')));
    expect(styles().nameOf(styles().exportsUse!)).toBe('Diagram');
    act(() => styles().edit('paper.front', withFront('#123456')));
    expect(stored().export).toEqual(builtInPaperPreset('diagram').style);
    act(() => styles().setExportsUse(null));
    expect([styles().exportsUse, stored().export]).toEqual([null, null]);
    expect(counted().filter(([event]) => event !== 'paper style changed')).toEqual([
      ['paper export link changed', { linked: false }],
      ['paper preset applied', { slot: 'export', preset: 'diagram' }],
      ['paper preset saved', { how: 'edit' }],
      ['paper export link changed', { linked: true }],
    ]);
  });

  it('changes what exports use along with the style they use', () => {
    act(() => styles().add());
    act(() => styles().setExportsUse(rowOf('New style')));
    act(() => styles().edit('paper.front', withFront('#123456')));
    expect(stored().export?.paper.front).toBe('#123456');
  });

  it('makes a style from the one on screen, and a copy of any other', () => {
    act(() => styles().use(rowOf('Diagram')));
    act(() => styles().add());
    act(() => styles().add());
    expect(names()).toEqual(['New style 2', 'New style', 'Default', 'Diagram']);
    expect(onScreen()).toBe('New style 2');
    expect(stored().display).toEqual(builtInPaperPreset('diagram').style);

    act(() => styles().duplicate(rowOf('Default')));
    expect(onScreen()).toBe('Default copy');
    expect(stored().display).toEqual(DEFAULT_PAPER_STYLE);
    expect(
      counted()
        .filter(([event]) => event === 'paper preset saved')
        .map(([, properties]) => properties)
    ).toEqual([{ how: 'new' }, { how: 'new' }, { how: 'duplicate' }]);
  });

  it('renames a style, and never to another’s name', () => {
    act(() => styles().add());
    act(() => styles().rename(rowOf('New style'), 'Kraft'));
    expect([names()[0], onScreen()]).toEqual(['Kraft', 'Kraft']);
    act(() => styles().rename(rowOf('Kraft'), 'Diagram'));
    expect(names()).toEqual(['Diagram 2', 'Default', 'Diagram']);
    expect(onScreen()).toBe('Diagram 2');
  });

  it('deletes a style with a way back, which another change takes away', () => {
    act(() => styles().add());
    act(() => styles().edit('paper.front', withFront('#123456')));
    act(() => styles().remove(rowOf('New style')));
    expect(names()).toEqual(['Default', 'Diagram']);
    expect(onScreen()).toBe('Default');
    const [said, { action }] = toast.mock.calls[0]!;
    expect([said, action.label]).toEqual(['Deleted New style', 'Undo']);

    act(() => action.onClick());
    expect([onScreen(), stored().display.paper.front]).toEqual(['New style', '#123456']);
    expect(toast.dismiss).toHaveBeenCalledWith('message');

    toast.dismiss.mockClear();
    act(() => styles().remove(rowOf('New style')));
    act(() => styles().use(rowOf('Diagram')));
    expect(toast.dismiss).toHaveBeenCalledTimes(1);
  });

  it('puts a deletion’s way back away for a change in a pane too, with Settings closed', () => {
    act(() => styles().add());
    act(() => styles().remove(rowOf('New style')));
    act(() => root.render(null));
    // Something else about the app is no change to the styles.
    act(() => useSettingsStore.getState().setFoldWarningEnabled(false));
    expect(toast.dismiss).not.toHaveBeenCalled();
    act(() => useSettingsStore.getState().setPaperStyleField('paper.back', '#abcdef'));
    expect(toast.dismiss).toHaveBeenCalledExactlyOnceWith('message');
  });

  it('gives a name to a style a pane changed while a built-in was in use', () => {
    act(() => useSettingsStore.getState().setPaperStyleField('paper.back', '#abcdef'));
    expect(names()).toEqual(['My Default', 'Default', 'Diagram']);
    expect(onScreen()).toBe('My Default');
    expect(stored().presets[0]!.style.paper.back).toBe('#abcdef');
    // It is not a change of the person's to take back here.
    expect(styles().canUndo).toBe(false);
  });
});

describe('a paper style’s file', () => {
  const kraft = { ...builtInPaperPreset('default'), name: 'Kraft', author: 'Somebody' };
  const file = (text: string) => ({ name: 'kraft.json', text, path: null });

  it('is written with the style as it is', async () => {
    saveTextFile.mockResolvedValue({ name: 'My-Default.json', path: null });
    act(() => styles().edit('paper.front', withFront('#123456')));
    counted();
    await act(() => styles().exportFile(styles().inUse, 'button'));
    const [{ suggestedName, contents }] = saveTextFile.mock.calls[0]!;
    expect(suggestedName).toBe('My-Default.json');
    const read = parsePaperStylePreset(contents);
    expect(read.ok && read.preset.name).toBe('My Default');
    expect(read.ok && read.preset.style).toEqual(stored().display);
    expect(toast.success).toHaveBeenCalledWith('Exported My-Default.json');
    expect(counted()).toEqual([['paper preset exported', { source: 'button', preset: 'custom' }]]);
  });

  it('says nothing of one that was not saved after all', async () => {
    saveTextFile.mockResolvedValue(null);
    await act(() => styles().exportFile(rowOf('Diagram'), 'card'));
    expect(toast.success).not.toHaveBeenCalled();
    expect(counted()).toEqual([]);
  });

  it('comes in as a style of the person’s own, on screen, with who made it', async () => {
    openTextFile.mockResolvedValue(file(serializePaperStylePreset(kraft)));
    let imported = false;
    await act(async () => {
      imported = await styles().importFile();
    });
    expect([imported, onScreen(), styles().inUse.preset.author]).toEqual([
      true,
      'Kraft',
      'Somebody',
    ]);
    expect(counted()).toEqual([['paper preset imported', { succeeded: true }]]);
    act(() => styles().undo());
    expect(names()).toEqual(['Default', 'Diagram']);
  });

  it.each([
    ['not json', 'invalid-json', 'That file is not JSON'],
    ['{"a":1}', 'not-a-preset', 'That file is not a paper style: it needs a name and a style'],
  ])('is refused where it is no style, and says why: %s', async (text, reason, message) => {
    openTextFile.mockResolvedValue(file(text));
    let imported = true;
    await act(async () => {
      imported = await styles().importFile();
    });
    expect(imported).toBe(false);
    expect(toast.error).toHaveBeenCalledWith(message);
    expect(names()).toEqual(['Default', 'Diagram']);
    expect(counted()).toEqual([['paper preset imported', { succeeded: false, reason }]]);
  });

  it('changes nothing when none was picked', async () => {
    openTextFile.mockResolvedValue(null);
    await act(async () => {
      expect(await styles().importFile()).toBe(false);
    });
    expect([names(), counted(), styles().canUndo]).toEqual([['Default', 'Diagram'], [], false]);
  });
});
