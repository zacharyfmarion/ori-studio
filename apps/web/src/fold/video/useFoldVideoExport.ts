/**
 * The video window's state and verbs: what the video is to be, its preview,
 * and the file.
 *
 * The choices are a draft seeded from the last video saved, so a window closed
 * without one changes nothing. The preview follows them through the player,
 * which keeps the time to itself (`foldVideoPlayer.ts`): a picture is never a
 * render of the window. One studio draws the preview and makes the file, one
 * thing at a time, so the player holds still while a file is being made.
 */
import { proxy } from 'comlink';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import type { PaperExportLastSave } from '../../analytics/events';
import {
  trackFoldVideoExportDismissed,
  trackFoldVideoExported,
} from '../../analytics/trackFoldVideo';
import { prefersReducedMotion } from '../../lib/foldMotion/foldTransport';
import { exportFilename } from '../../platform/exportFilename';
import { useSettingsStore } from '../../store/settingsStore';
import type { FoldOrbitAngles } from '../canvas/placed/foldPlacedCamera';
import { FOLD_TURN_VIEW, isFoldOrbitStill } from '../canvas/placed/foldPlacedViews';
import {
  FOLD_VIDEO_RATES,
  FOLD_VIDEO_SIZES,
  type FoldVideoRange,
  type FoldVideoReading,
  type FoldVideoRecording,
  type FoldVideoSize,
} from './foldVideo';
import { planFoldVideo } from './foldVideoPlan';
import { FoldVideoPlayer } from './foldVideoPlayer';
import type { FoldVideoServices } from './foldVideoServices';
import {
  normalizeFoldVideoSettings,
  type FoldVideoScope,
  type FoldVideoSettings,
} from './foldVideoSettings';
import { reportFoldVideoFailure } from './reportFoldVideoFailure';
import { useFoldVideoReading, type FoldVideoReadingBinding } from './useFoldVideoReading';

/** What Export is doing: making the file, ending that on Stop, or waiting for the save dialog. */
export type FoldVideoWork = 'making' | 'stopping' | 'saving';

/** A finished file and what it is of, kept so that a dismissed save dialog costs nothing. */
interface MadeVideo {
  key: string;
  bytes: Uint8Array;
  encodeMs: number;
}

export interface FoldVideoExportBinding extends Omit<FoldVideoReadingBinding, 'session'> {
  settings: FoldVideoSettings;
  patch: (next: Partial<FoldVideoSettings>) => void;
  scope: FoldVideoScope;
  setScope: (scope: FoldVideoScope) => void;
  /** The file's pixels. */
  size: FoldVideoSize;
  /** Whether this browser can make a file of that size; null until it has said. */
  records: boolean | null;
  /** The steps it plays; null until the sequence is known. */
  range: FoldVideoRange | null;
  player: FoldVideoPlayer;
  /** Turn the model, in the preview and in the file. */
  turn: (orbit: FoldOrbitAngles) => void;
  /** Whether it is turned from the angle the window opens at. */
  turned: boolean;
  work: FoldVideoWork | null;
  /** How much of the file is made, 0 to 100; null while none is. */
  percent: number | null;
  /** Why the last press of Export saved nothing. */
  exportError: string | null;
  filename: string;
  canExport: boolean;
  exportNow: () => Promise<void>;
  /** Cancel, Escape and the close button: ends an export under way, and otherwise closes the window. */
  dismiss: () => void;
}

export function useFoldVideoExport({
  title,
  close,
  services,
}: {
  title: string;
  close: () => void;
  services: FoldVideoServices;
}): FoldVideoExportBinding {
  const { t } = useTranslation();
  const { session, ...read } = useFoldVideoReading(services);
  const { reading, steps, cuts, status } = read;

  const [settings, setSettings] = useState(() => useSettingsStore.getState().foldVideoExport);
  const { shape, speed, captions } = settings;
  const size = FOLD_VIDEO_SIZES[shape];
  const pace = useMemo(() => ({ rate: FOLD_VIDEO_RATES[speed], diagram: 0 }), [speed]);
  const plan = useMemo(() => planFoldVideo(steps, pace), [steps, pace]);
  const look = useMemo(
    () => ({ captions, diagrams: pace.diagram > 0, background: '#ffffff' }),
    [captions, pace]
  );
  const patch = useCallback(
    (next: Partial<FoldVideoSettings>) =>
      setSettings((current) => normalizeFoldVideoSettings({ ...current, ...next })),
    []
  );
  const [scope, setScope] = useState<FoldVideoScope>('all');
  const range = useMemo(() => (reading ? rangeOf(reading, scope) : null), [reading, scope]);

  const [player] = useState(
    () =>
      new FoldVideoPlayer({
        clock: services.clock,
        draw: async (picture) => (await session.current?.studio.draw(picture)) ?? null,
        onFailed: (cause) => reportFoldVideoFailure('draw', cause),
      })
  );
  useEffect(() => {
    if (range) player.setProgramme({ plan, range, look });
  }, [player, plan, range, look]);
  // Once every step is in, and again for each choice of steps.
  useEffect(() => {
    if (status === 'ready' && range) player.begin(!prefersReducedMotion());
  }, [player, status, range]);
  useEffect(() => () => void player.hold(), [player]);

  const orbit = useRef(FOLD_TURN_VIEW);
  const [turned, setTurned] = useState(false);
  const turn = (next: FoldOrbitAngles) => {
    orbit.current = next;
    player.turn(next);
    setTurned(!isFoldOrbitStill(FOLD_TURN_VIEW, next));
  };

  const [work, setWork] = useState<FoldVideoWork | null>(null);
  const [percent, setPercent] = useState<number | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const made = useRef<MadeVideo | null>(null);
  const stop = useRef<AbortController | null>(null);
  const lastSave = useRef<PaperExportLastSave>('none');
  const filename = exportFilename(fileStemOf(title, reading, scope), 'mp4');
  const [records, setRecords] = useState<boolean | null>(null);
  useEffect(() => {
    let asked = true;
    session.current?.studio.canRecord(size).then(
      (can) => {
        if (asked) setRecords(can);
      },
      () => undefined
    );
    return () => {
      asked = false;
    };
  }, [session, reading, size]);
  const canExport = status === 'ready' && work === null && records === true;

  const exportFailed = (stage: 'encode' | 'save', cause: unknown) => {
    lastSave.current = 'failed';
    reportFoldVideoFailure(stage, cause);
    setExportError(cause instanceof Error ? cause.message : String(cause));
  };

  /** The file, made now or kept from the last press; null when it was stopped or could not be made. */
  const make = async (recording: FoldVideoRecording): Promise<MadeVideo | null> => {
    const key = JSON.stringify(recording);
    if (made.current?.key === key) return made.current;
    if (!session.current) return null;
    const { studio, signal } = session.current;
    const stopped = new AbortController();
    stop.current = stopped;
    setWork('making');
    setPercent(0);
    try {
      await player.hold();
      if (stopped.signal.aborted) return null;
      const from = services.clock.now();
      const onProgress = (share: number) => setPercent(Math.floor(share * 100));
      const bytes = await studio.record(recording, proxy(onProgress));
      if (!bytes) return null;
      made.current = { key, bytes, encodeMs: services.clock.now() - from };
      // Stopped as the last picture went in: kept, but nobody is asked where to save it.
      return signal.aborted || stopped.signal.aborted ? null : made.current;
    } catch (cause) {
      if (!signal.aborted) exportFailed('encode', cause);
      return null;
    } finally {
      if (!signal.aborted) player.release();
    }
  };

  const save = async (video: MadeVideo, { first, last }: FoldVideoRange) => {
    setWork('saving');
    try {
      const saved = await services.fileService().saveBinaryFile({
        title: 'Export Video',
        bytes: video.bytes,
        suggestedName: filename,
        path: null,
        extensions: ['mp4'],
        mimeType: 'video/mp4',
      });
      if (!saved) {
        lastSave.current = 'cancelled';
        return;
      }
      useSettingsStore.getState().rememberFoldVideoExport(settings);
      trackFoldVideoExported({
        ...settings,
        scope,
        turned,
        cuts: cuts.some((step) => step >= first && step <= last),
        steps: last - first + 1,
        encodeMs: video.encodeMs,
      });
      toast.success(t('toasts:paperExport.saved', 'Exported {{name}}', { name: saved.name }));
      close();
    } catch (cause) {
      exportFailed('save', cause);
    }
  };

  const exportNow = async () => {
    if (!canExport || !range) return;
    lastSave.current = 'none';
    setExportError(null);
    const video = await make({ range, plan, look: { ...look, orbit: orbit.current }, size });
    if (video) await save(video, range);
    setWork(null);
    setPercent(null);
  };

  const dismiss = () => {
    if (work === 'making') {
      lastSave.current = 'stopped';
      stop.current?.abort();
      setWork('stopping');
      void session.current?.studio.stop();
      return;
    }
    trackFoldVideoExportDismissed(scope, lastSave.current);
    close();
  };

  return {
    ...read,
    settings,
    patch,
    scope,
    setScope,
    size,
    records,
    range,
    player,
    turn,
    turned,
    work,
    percent,
    exportError,
    filename,
    canExport,
    exportNow,
    dismiss,
  };
}

function rangeOf({ script, shown }: FoldVideoReading, scope: FoldVideoScope): FoldVideoRange {
  return scope === 'this' && shown !== null
    ? { first: shown, last: shown }
    : { first: 0, last: script.steps.length - 1 };
}

/** The title, and which step for one alone; one with no number only turns the model. */
function fileStemOf(
  title: string,
  reading: FoldVideoReading | null,
  scope: FoldVideoScope
): string {
  if (scope === 'all' || !reading || reading.shown === null) return title;
  const number = reading.script.steps[reading.shown]?.number ?? null;
  return number === null ? `${title} turn` : `${title} step ${number}`;
}
