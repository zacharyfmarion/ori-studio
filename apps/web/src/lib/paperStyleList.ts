/**
 * The paper styles a person has, and what Settings ▸ Paper does to them.
 *
 * Every style has a name. The screen uses one of them; exported pictures use another, or the
 * one on screen. Changing a style changes it wherever it is used. A built-in is never changed:
 * a change to one makes a copy that has it.
 *
 * Pure: settings in, settings out, and the same object back when there is nothing to change.
 * The names a style is given are the caller's, in the person's language ({@link PaperStyleNames}).
 */
import {
  PAPER_EXPORT_KINDS,
  PAPER_EXPORT_STYLE_SLOT,
  type PaperExportMemory,
  type PaperExportStyleChoice,
} from './paperExportSettings';
import {
  builtInPaperPreset,
  PAPER_PRESET_NAME_MAX_LENGTH,
  paperPresetKey,
  userPaperPresetKey,
  type BuiltInPaperPresetId,
  type PaperStylePreset,
} from './paper/paperPresets';
import { paperStyleEquals, type PaperStyle } from './paper/paperStyle';
import { paperPresetRows, paperSlotPreset, type PaperPresetRow } from './paperPresetRows';
import type { PaperStyleSettings, PaperStyleSlot } from './paperStyleSettings';

/** Everything that holds a paper style, or remembers one by its key. */
export interface PaperStyles {
  paperStyle: PaperStyleSettings;
  paperExport: PaperExportMemory;
  creasePatternFoldedFigureStyle: PaperExportStyleChoice;
}

/** What a style is called when the person has not named it. */
export interface PaperStyleNames {
  /** The built-ins as they read in the list: no other style is given the same name. */
  builtIn: readonly string[];
  /** A changed copy of a built-in, "My Default". */
  copyOfBuiltIn: (id: BuiltInPaperPresetId) => string;
  /** A style that came from none of the others. */
  unnamed: string;
}

type TakenNames = Pick<PaperStyleNames, 'builtIn'>;

/**
 * The style a slot uses, or null when what it holds is none of them as they are now. Exports
 * that follow the screen use what it does.
 */
export function paperStyleInUse(
  settings: PaperStyleSettings,
  slot: PaperStyleSlot
): PaperPresetRow | null {
  const { applied, modified } = paperSlotPreset(settings, slot, paperPresetRows(settings.presets));
  return modified ? null : applied;
}

/** A name nothing in the list has: `base`, or "base 2", "base 3" and so on. */
export function freePaperStyleName(
  base: string,
  presets: readonly PaperStylePreset[],
  { builtIn }: TakenNames
): string {
  const taken = new Set([...builtIn, ...presets.map((preset) => preset.name)]);
  const cut = (room: number) => base.trim().slice(0, room).trimEnd();
  let name = cut(PAPER_PRESET_NAME_MAX_LENGTH);
  for (let count = 2; taken.has(name); count += 1) {
    const suffix = ` ${count}`;
    name = cut(PAPER_PRESET_NAME_MAX_LENGTH - suffix.length) + suffix;
  }
  return name;
}

/** A slot on a style: its values, and which it came from. */
function withSlotOn(
  settings: PaperStyleSettings,
  slot: PaperStyleSlot,
  preset: PaperStylePreset
): PaperStyleSettings {
  return {
    ...settings,
    [slot]: preset.style,
    appliedPreset: { ...settings.appliedPreset, [slot]: paperPresetKey(preset) },
  };
}

/** One of the person's own styles with other values, in the list and in each slot that uses it. */
function withStyleValues(
  settings: PaperStyleSettings,
  name: string,
  style: PaperStyle
): PaperStyleSettings {
  const key = userPaperPresetKey(name);
  const uses = (slot: PaperStyleSlot) => paperStyleInUse(settings, slot)?.key === key;
  return {
    ...settings,
    presets: settings.presets.map((preset) =>
      preset.name === name ? { ...preset, style } : preset
    ),
    display: uses('display') ? style : settings.display,
    export: settings.export !== null && uses('export') ? style : settings.export,
  };
}

/**
 * What is on screen, changed from a pane that has a few of its rows. A style of the person's own
 * is changed with it, as in Settings; a built-in is left, and what is on screen has no name until
 * Settings gives it one ({@link withStylesNamed}).
 */
export function withDisplayEdited(
  settings: PaperStyleSettings,
  style: PaperStyle
): PaperStyleSettings {
  const used = paperStyleInUse(settings, 'display');
  if (!used) return { ...settings, display: style };
  return used.builtIn
    ? withSlotOn(settings, 'display', { ...used.preset, style })
    : withStyleValues(settings, used.preset.name, style);
}

/** The style on screen, changed in Settings: itself, or a copy of it when it is a built-in. */
export function withStyleEdited(
  styles: PaperStyles,
  style: PaperStyle,
  names: PaperStyleNames
): PaperStyles {
  const { paperStyle } = styles;
  if (paperStyleEquals(style, paperStyle.display)) return styles;
  const used = paperStyleInUse(paperStyle, 'display');
  if (used && !used.builtIn) {
    return { ...styles, paperStyle: withStyleValues(paperStyle, used.preset.name, style) };
  }
  const name = used?.builtIn ? names.copyOfBuiltIn(used.builtIn) : names.unnamed;
  return withStyleAdded(styles, { version: 1, name, style }, names);
}

export function withStyleOnScreen(styles: PaperStyles, row: PaperPresetRow): PaperStyles {
  const { paperStyle } = styles;
  if (paperStyleInUse(paperStyle, 'display')?.key === row.key) return styles;
  return { ...styles, paperStyle: withSlotOn(paperStyle, 'display', row.preset) };
}

/** Exported pictures in a style of their own, or, with null, in the one on screen. */
export function withExportStyle(styles: PaperStyles, row: PaperPresetRow | null): PaperStyles {
  const { paperStyle } = styles;
  const now = paperStyle.export === null ? null : paperStyleInUse(paperStyle, 'export');
  if (row) {
    return now?.key === row.key
      ? styles
      : { ...styles, paperStyle: withSlotOn(paperStyle, 'export', row.preset) };
  }
  if (paperStyle.export === null) return styles;
  const appliedPreset = { ...paperStyle.appliedPreset, export: null };
  return { ...styles, paperStyle: { ...paperStyle, export: null, appliedPreset } };
}

/** A new style, last in the list and on screen, called `preset.name` or the next free name. */
export function withStyleAdded(
  styles: PaperStyles,
  preset: PaperStylePreset,
  names: TakenNames
): PaperStyles {
  const { paperStyle } = styles;
  const added = { ...preset, name: freePaperStyleName(preset.name, paperStyle.presets, names) };
  const presets = [...paperStyle.presets, added];
  return { ...styles, paperStyle: withSlotOn({ ...paperStyle, presets }, 'display', added) };
}

/** A style from a file, on screen. One already here with its name and its values is that one. */
export function withStyleImported(
  styles: PaperStyles,
  preset: PaperStylePreset,
  names: TakenNames
): PaperStyles {
  const here = paperPresetRows(styles.paperStyle.presets).find(
    (row) => row.preset.name === preset.name && paperStyleEquals(row.preset.style, preset.style)
  );
  return here ? withStyleOnScreen(styles, here) : withStyleAdded(styles, preset, names);
}

/** One of the person's own styles called `to`, or the next free name; a blank one changes nothing. */
export function withStyleRenamed(
  styles: PaperStyles,
  from: string,
  to: string,
  names: TakenNames
): PaperStyles {
  const { paperStyle } = styles;
  const others = paperStyle.presets.filter((preset) => preset.name !== from);
  const name = freePaperStyleName(to, others, names);
  if (!name || name === from || others.length === paperStyle.presets.length) return styles;
  const key = userPaperPresetKey(from);
  const renamed = <Key extends string | null>(choice: Key) =>
    choice === key ? userPaperPresetKey(name) : choice;
  const presets = paperStyle.presets.map((preset) =>
    preset.name === from ? { ...preset, name } : preset
  );
  const appliedPreset = {
    display: renamed(paperStyle.appliedPreset.display),
    export: renamed(paperStyle.appliedPreset.export),
  };
  return withExportChoices(
    { ...styles, paperStyle: { ...paperStyle, presets, appliedPreset } },
    renamed
  );
}

/**
 * Without one of the person's own styles. Where it was on screen, Default is; where exports used
 * it, they use what is on screen.
 */
export function withStyleDeleted(styles: PaperStyles, name: string): PaperStyles {
  const { paperStyle } = styles;
  const presets = paperStyle.presets.filter((preset) => preset.name !== name);
  if (presets.length === paperStyle.presets.length) return styles;
  const key = userPaperPresetKey(name);
  const uses = (slot: PaperStyleSlot) => paperStyleInUse(paperStyle, slot)?.key === key;
  const kept = { ...styles, paperStyle: { ...paperStyle, presets } };
  const next = uses('export') ? withExportStyle(kept, null) : kept;
  return withExportChoices(
    uses('display')
      ? {
          ...next,
          paperStyle: withSlotOn(next.paperStyle, 'display', builtInPaperPreset('default')),
        }
      : next,
    (choice) => (choice === key ? PAPER_EXPORT_STYLE_SLOT : choice)
  );
}

/** The styles each kind of export remembers, by the keys `keyOf` gives them now. */
function withExportChoices(
  styles: PaperStyles,
  keyOf: (choice: PaperExportStyleChoice) => PaperExportStyleChoice
): PaperStyles {
  const kinds = PAPER_EXPORT_KINDS.map((kind) => {
    const options = styles.paperExport[kind];
    const style = keyOf(options.style);
    return [kind, style === options.style ? options : { ...options, style }] as const;
  });
  const moved = kinds.some(([kind, options]) => options !== styles.paperExport[kind]);
  return {
    ...styles,
    paperExport: moved ? (Object.fromEntries(kinds) as PaperExportMemory) : styles.paperExport,
    creasePatternFoldedFigureStyle: keyOf(styles.creasePatternFoldedFigureStyle),
  };
}

/**
 * The styles with a name for whatever is on screen, or set apart for exports, and has none:
 * changed in a pane while a built-in was in use, or left changed by a version whose styles were
 * saved by hand. Where a style has the same values it is that one, and otherwise it becomes one:
 * "My Default" from a built-in, "Kraft 2" from Kraft, which keeps what it was.
 */
export function withStylesNamed(styles: PaperStyles, names: PaperStyleNames): PaperStyles {
  let named = withSlotNamed(styles.paperStyle, 'display', names);
  if (named.export !== null) named = withSlotNamed(named, 'export', names);
  return named === styles.paperStyle ? styles : { ...styles, paperStyle: named };
}

function withSlotNamed(
  settings: PaperStyleSettings,
  slot: PaperStyleSlot,
  names: PaperStyleNames
): PaperStyleSettings {
  if (paperStyleInUse(settings, slot)) return settings;
  const rows = paperPresetRows(settings.presets);
  const style = settings[slot] ?? settings.display;
  const same = rows.find((row) => paperStyleEquals(row.preset.style, style));
  if (same) return withSlotOn(settings, slot, same.preset);
  const { applied: from } = paperSlotPreset(settings, slot, rows);
  const base = from?.builtIn
    ? names.copyOfBuiltIn(from.builtIn)
    : (from?.preset.name ?? names.unnamed);
  const name = freePaperStyleName(base, settings.presets, names);
  const added: PaperStylePreset = { version: 1, name, style };
  return withSlotOn({ ...settings, presets: [...settings.presets, added] }, slot, added);
}
