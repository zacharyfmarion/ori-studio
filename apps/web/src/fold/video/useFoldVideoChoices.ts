/**
 * What the video is to be: the window's choices, held to what this browser can
 * make a file of.
 *
 * They are a draft seeded from the last video saved from the same workspace, so
 * a window closed without one changes nothing.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSettingsStore } from '../../store/settingsStore';
import type { FoldVideoReading, FoldVideoSize } from './foldVideo';
import {
  FOLD_VIDEO_NAMED_SIZES,
  foldVideoPixels,
  nearestFoldVideoResolution,
  normalizeFoldVideoSettings,
  type FoldVideoResolution,
  type FoldVideoSettings,
  type FoldVideoSource,
} from './foldVideoSettings';
import type { FoldVideoReadingBinding } from './useFoldVideoReading';

export interface FoldVideoChoices {
  /** As the video is made: at the nearest resolution this browser takes, where it refuses the one asked for. */
  settings: FoldVideoSettings;
  patch: (next: Partial<FoldVideoSettings>) => void;
  /** The file's pixels. */
  size: FoldVideoSize;
  /** Whether this browser can make a file of that size; null until it has said. */
  records: boolean | null;
  /** Whether it refuses every size with a name too: it makes no videos at all. */
  recordsNone: boolean;
  /** Whether it refuses a resolution of the size chosen. */
  refuses: (resolution: FoldVideoResolution) => boolean;
}

/** What the browser has said of the sizes it was asked about, by their pixels. */
type Answers = Readonly<Record<string, boolean>>;

const keyOf = ({ width, height }: FoldVideoSize) => `${width} × ${height}`;

export function useFoldVideoChoices({
  source,
  session,
  reading,
  pictured,
}: Pick<FoldVideoReadingBinding, 'session'> & {
  source: FoldVideoSource;
  reading: FoldVideoReading | null;
  /** The preview has a picture up. */
  pictured: boolean;
}): FoldVideoChoices {
  const [draft, setDraft] = useState(() => useSettingsStore.getState().foldVideoExport[source]);
  const patch = useCallback(
    (next: Partial<FoldVideoSettings>) =>
      setDraft((current) => normalizeFoldVideoSettings({ ...current, ...next }, source)),
    [source]
  );

  const [answers, setAnswers] = useState<Answers>({});
  const refuses = useCallback(
    (resolution: FoldVideoResolution) =>
      answers[keyOf(foldVideoPixels({ ...draft, resolution }))] === false,
    [answers, draft]
  );
  const settings = useMemo(
    () => ({ ...draft, resolution: nearestFoldVideoResolution(draft.resolution, refuses) }),
    [draft, refuses]
  );
  const size = useMemo(() => foldVideoPixels(settings), [settings]);

  // Every size with a name, so that none waits as it is chosen: but only once the first picture
  // is up, which they would hold up, or at once where the size chosen is refused.
  const asksAll = pictured || Object.values(answers).includes(false);
  useEffect(() => {
    const studio = session.current?.studio;
    if (!reading || !studio) return;
    const wanted = asksAll ? [size, ...FOLD_VIDEO_NAMED_SIZES] : [size];
    const unknown = wanted.filter((each) => !(keyOf(each) in answers));
    if (unknown.length === 0) return;
    Promise.all(
      unknown.map(async (each) => [keyOf(each), await studio.canRecord(each)] as const)
    ).then(
      (said) => setAnswers((known) => ({ ...known, ...Object.fromEntries(said) })),
      () => undefined
    );
  }, [session, reading, size, asksAll, answers]);

  const said = answers[keyOf(size)] ?? null;
  // Until it has said of a new size, what it said of the one before: nothing blinks.
  const [records, setRecords] = useState(said);
  if (said !== null && said !== records) setRecords(said);

  return {
    settings,
    patch,
    size,
    records,
    recordsNone: FOLD_VIDEO_NAMED_SIZES.every((each) => answers[keyOf(each)] === false),
    refuses,
  };
}
