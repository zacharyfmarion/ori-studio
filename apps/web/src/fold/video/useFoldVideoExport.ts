/**
 * The video window's state and verbs: what the video is to be
 * (`useFoldVideoChoices.ts`), its preview, and the file.
 *
 * The preview follows the choices through the player, which keeps the time to
 * itself (`foldVideoPlayer.ts`): a picture is never a render of the window. One
 * studio draws the preview and makes the file, one thing at a time, so the
 * player holds still while a file is being made.
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import type { PaperExportLastSave } from '../../analytics/events';
import {
  trackFoldVideoExportDismissed,
  trackFoldVideoExported,
} from '../../analytics/trackFoldVideo';
import { prefersReducedMotion } from '../../lib/foldMotion/foldTransport';
import {
  DEFAULT_DOCUMENT_PAPER_STYLE,
  documentPaperStyleOf,
  type DocumentPaperStyle,
} from '../../lib/paper/documentPaperStyle';
import { exportFilename } from '../../platform/exportFilename';
import { useSettingsStore } from '../../store/settingsStore';
import type { FoldOrbitAngles } from '../canvas/placed/foldPlacedCamera';
import { FOLD_TURN_VIEW, isFoldOrbitStill } from '../canvas/placed/foldPlacedViews';
import type { FoldVideoRange, FoldVideoReading, FoldVideoRecording } from './foldVideo';
import { planFoldVideo } from './foldVideoPlan';
import { FoldVideoPlayer } from './foldVideoPlayer';
import type { FoldVideoServices } from './foldVideoServices';
import { foldVideoRate, type FoldVideoScope } from './foldVideoSettings';
import { reportFoldVideoFailure } from './reportFoldVideoFailure';
import { useFoldVideoChoices, type FoldVideoChoices } from './useFoldVideoChoices';
import { useFoldVideoDrawings } from './useFoldVideoDrawings';
import { useFoldVideoReading, type FoldVideoReadingBinding } from './useFoldVideoReading';

/** What Export is doing: making the file, ending that on Stop, or waiting for the save dialog. */
export type FoldVideoWork = 'making' | 'stopping' | 'saving';

/** A finished file and what it is of, kept so that a dismissed save dialog costs nothing. */
interface MadeVideo {
  key: string;
  bytes: Uint8Array;
  encodeMs: number;
}

export interface FoldVideoExportBinding
  extends Omit<FoldVideoReadingBinding, 'session'>, FoldVideoChoices {
  scope: FoldVideoScope;
  setScope: (scope: FoldVideoScope) => void;
  /** The steps it plays; null until the sequence is known. */
  range: FoldVideoRange | null;
  /** How the paper looks: as it is kept, until another style is chosen for the video alone. */
  style: DocumentPaperStyle;
  setStyle: (style: DocumentPaperStyle) => void;
  /** The diagrams it is to open its steps with are not there: on their way, or they could not be drawn. */
  diagramsMissing: 'coming' | 'failed' | null;
  retryDiagrams: () => void;
  player: FoldVideoPlayer;
  /** Turn the model, in the preview and in the file. */
  turn: (orbit: FoldOrbitAngles) => void;
  /** Whether it is turned from the angle the window opens at. */
  turned: boolean;
  work: FoldVideoWork | null;
  /** How much of the file is made, 0 to 100; null while none is. */
  percent: number | null;
  /** Why the last press of Export saved nothing, until a choice changes. */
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

  const [player] = useState(
    () =>
      new FoldVideoPlayer({
        clock: services.clock,
        draw: async (picture) => {
          const at = session.current;
          try {
            return (await at?.studio.draw(picture)) ?? null;
          } catch (cause) {
            // A studio that has been ended draws no more: that is no failure.
            if (at?.signal.aborted) return null;
            throw cause;
          }
        },
        onFailed: (cause) => reportFoldVideoFailure('draw', cause),
      })
  );
  const pictured = useSyncExternalStore(player.subscribe, player.picture) !== 'none';

  const choices = useFoldVideoChoices({ session, reading, pictured });
  const { settings, size, records } = choices;
  const { captions, background } = settings;
  const [chosenStyle, setChosenStyle] = useState<DocumentPaperStyle | null>(null);
  const documentStyle = chosenStyle ?? reading?.style ?? DEFAULT_DOCUMENT_PAPER_STYLE;
  const style = documentPaperStyleOf(documentStyle);
  const drawings = useFoldVideoDrawings({ status, session }, services, {
    all: settings.diagrams || (reading?.posed ? false : null),
    style,
  });
  const { marked, missing: diagramsMissing } = drawings;
  // None before all of them are there: the video would change its length again and again.
  const diagrams = settings.diagrams && marked !== null;
  const script = useMemo(
    () => (marked ? steps.map((step, k) => ({ ...step, marked: marked[k] })) : steps),
    [steps, marked]
  );
  const rate = foldVideoRate(settings);
  const diagram = diagrams ? Math.round(settings.diagramSeconds * 1000) : 0;
  const plan = useMemo(() => planFoldVideo(script, { rate, diagram }), [script, rate, diagram]);
  const look = useMemo(
    () => ({ captions, diagrams, pattern: false, background, style }),
    [captions, diagrams, background, style]
  );
  const [scope, setScope] = useState<FoldVideoScope>('all');
  const range = useMemo(() => (reading ? rangeOf(reading, scope) : null), [reading, scope]);

  // Again for drawings that have come: the picture that is up may have been without them.
  useEffect(() => {
    if (range) player.setProgramme({ plan, range, look });
  }, [player, plan, range, look, diagramsMissing]);
  // Once every step is in, and again for each choice of steps. A video that is to open with its
  // diagrams waits for them on its first picture; asked for later, they join it where it is.
  const begun = useRef<FoldVideoRange | null>(null);
  const waits = diagramsMissing === 'coming';
  useEffect(() => {
    if (status !== 'ready' || !range || begun.current === range) return;
    if (!waits) begun.current = range;
    player.begin(!waits && !prefersReducedMotion());
  }, [player, status, range, waits]);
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
  const canExport =
    status === 'ready' && diagramsMissing === null && records === true && work === null;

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
      const bytes = await studio.record(recording, onProgress);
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
    retry: () => {
      setExportError(null);
      player.reset();
      drawings.retry();
      read.retry();
    },
    ...choices,
    patch: (next) => {
      setExportError(null);
      choices.patch(next);
    },
    scope,
    setScope: (next) => {
      setExportError(null);
      setScope(next);
    },
    range,
    style: documentStyle,
    setStyle: (next) => {
      setExportError(null);
      setChosenStyle(next);
    },
    diagramsMissing,
    retryDiagrams: drawings.retry,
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
