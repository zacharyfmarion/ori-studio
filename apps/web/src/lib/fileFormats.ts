import type { TFunction } from 'i18next';

/**
 * The file formats Ori Studio opens, named without the parsers that read them.
 *
 * A leaf on purpose: the landing page lists these formats, and importing them from
 * `nativeProjectFile` or `creasePatternImport` put the whole import pipeline in its bundle.
 * Those modules re-export from here, so every existing import keeps working.
 */

export const NATIVE_PROJECT_EXTENSION = 'osf';

export type ImportedCreasePatternFormat = 'fold' | 'cp' | 'ori' | 'orh';

export function importedCreasePatternFormat(filename: string): ImportedCreasePatternFormat {
  if (/\.cp$/i.test(filename)) return 'cp';
  if (/\.ori$/i.test(filename)) return 'ori';
  if (/\.orh$/i.test(filename)) return 'orh';
  return 'fold';
}

/** The crease-pattern files the kernel loads, in the order a picker lists them. */
export const CREASE_PATTERN_EXTENSIONS: readonly ImportedCreasePatternFormat[] = [
  'cp',
  'fold',
  'ori',
  'orh',
];

/** The most of one crease-pattern file a dialog reads: a real one is a few megabytes in any format. */
export const CREASE_PATTERN_FILE_MAX_BYTES = 64 * 1024 * 1024;

/** A crease-pattern file's format, by its extension; null for a file no loader takes. */
export function creasePatternFileFormat(filename: string): ImportedCreasePatternFormat | null {
  const extension = /\.([^.\\/]+)$/.exec(filename)?.[1]?.toLowerCase();
  return CREASE_PATTERN_EXTENSIONS.find((format) => format === extension) ?? null;
}

/**
 * The picker for those files. None of the formats is registered with Apple, and
 * iOS greys out a file it cannot match, so the picker offers any file and the
 * name decides.
 */
export function creasePatternFilePicker(title: string) {
  return {
    title,
    extensions: [...CREASE_PATTERN_EXTENSIONS],
    mimeTypes: ['application/octet-stream'],
    filterName: 'Ori Studio',
  };
}

/**
 * Extensions File ▸ Open accepts, in the order its dialog filter lists them.
 * `openProject` consumes this list, so the set a drop understands and the set
 * the Open dialog offers cannot drift apart.
 */
export const OPENABLE_FILE_EXTENSIONS = [
  NATIVE_PROJECT_EXTENSION,
  'tmd',
  'tmd4',
  'tmd5',
  'fold',
  'cp',
  'ori',
  'orh',
  'bps',
] as const;

/**
 * File ▸ Open's dialog. The start screen opens the same one before the workspace has loaded.
 * Given `t` rather than importing the app's i18n instance, which would put that module
 * wherever the format list goes.
 */
export function openProjectDialog(t: TFunction) {
  return {
    title: t('dialogs:openProject.title', 'Open Ori Studio Project or Crease Pattern'),
    extensions: [...OPENABLE_FILE_EXTENSIONS],
  };
}
