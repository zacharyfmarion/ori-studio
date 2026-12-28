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
  chosenDocumentPaperStyle,
  documentPaperStyleChoices,
  documentPaperStyleOf,
  type DocumentPaperStyle,
  type DocumentPaperStyleChoice,
} from '../../lib/paper/documentPaperStyle';
import { paperStyleEquals } from '../../lib/paper/paperStyle';
import { exportFilename } from '../../platform/exportFilename';
import { useSettingsStore } from '../../store/settingsStore';
import type { FoldOrbitAngles } from '../canvas/placed/foldPlacedCamera';
import { FOLD_TURN_VIEW, isFoldOrbitStill } from '../canvas/placed/foldPlacedViews';
import type {
  FoldVideoPatternPlace,
  FoldVideoRange,
  FoldVideoReading,
  FoldVideoRecording,
} from './foldVideo';
import { foldVideoPatternPlace, isFoldVideoForPhone } from './foldVideoLayout';
import { planFoldVideo } from './foldVideoPlan';
import { FoldVideoPlayer } from './foldVideoPlayer';
import type { FoldVideoServices } from './foldVideoServices';
import { foldVideoRate, type FoldVideoScope, type FoldVideoSource } from './foldVideoSettings';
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
  source: FoldVideoSource;
  scope: FoldVideoScope;
  setScope: (scope: FoldVideoScope) => void;
  /** The steps it plays; null until they are known, and where there are none to show. */
  range: FoldVideoRange | null;
  /** How the paper looks: as it is kept, until another style is chosen for the video alone. */
  style: DocumentPaperStyle;
  setStyle: (choice: DocumentPaperStyleChoice) => void;
  /** The style it is kept in, to go back to. */
  ownStyle: DocumentPaperStyle;
  /** Where a picture of its size has room for each step's crease pattern; null where it has none. */
  patternPlace: FoldVideoPatternPlace | null;
  /** The diagrams it needs are not there in its style: on their way, or they could not be drawn. */
  diagramsMissing: 'coming' | 'failed' | null;
  retryDiagrams: () => void;
  player: FoldVideoPlayer;
  /** Each step is seen as its picture was drawn: the model is not the viewer's to turn. */
  posed: boolean;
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
  source,
  title,
  style: keptStyle,
  close,
  services,
}: {
  source: FoldVideoSource;
  title: string;
  /** What its paper style will be read as: said at once, so that it does not blink. */
  style: DocumentPaperStyle;
  close: () => void;
  services: FoldVideoServices;
}): FoldVideoExportBinding {
  const { t } = useTranslation();
  const { session, ...read } = useFoldVideoReading(source, services);
  const { reading, steps, cuts, recognised, status } = read;
  // Before it has been read, as it will be: nothing is said of turning a diagram, and then taken back.
  const posed = reading?.posed ?? source === 'diagram';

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
        onFailed: (cause) => reportFoldVideoFailure(source, 'draw', cause),
      })
  );
  const pictured = useSyncExternalStore(player.subscribe, player.picture) !== 'none';

  const choices = useFoldVideoChoices({ source, session, reading, pictured });
  const { settings, size, records } = choices;
  const { captions, background } = settings;
  const phone = isFoldVideoForPhone(size);
  const patternPlace = foldVideoPatternPlace(size);
  const pattern = settings.pattern ? patternPlace : null;
  const ownStyle = reading?.style ?? keptStyle;
  const [styleId, setStyleId] = useState<string | null>(null);
  const paperStyle = useSettingsStore((state) => state.paperStyle);
  // As Settings has it now: it can be changed there while this window is open.
  const documentStyle = useMemo(
    () => documentPaperStyleChoices(paperStyle).find(({ id }) => id === styleId)?.style ?? ownStyle,
    [paperStyle, styleId, ownStyle]
  );
  const style = documentPaperStyleOf(documentStyle);
  const drawings = useFoldVideoDrawings(
    source,
    { status, session },
    services,
    { all: settings.diagrams || (posed ? false : null), style },
    player.refresh
  );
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
    () => ({ captions, diagrams, pattern, phone, background, style }),
    [captions, diagrams, pattern, phone, background, style]
  );
  const [scope, setScope] = useState<FoldVideoScope>('all');
  const range = useMemo(() => (reading ? rangeOf(reading, scope) : null), [reading, scope]);

  // A video that is to open with its diagrams waits for them on its first picture; asked for
  // later, or in another style, they join it where it is.
  const begun = useRef<FoldVideoRange | null>(null);
  const waits = diagramsMissing === 'coming' && !drawings.drawn;
  useEffect(() => {
    if (range) player.setProgramme({ plan, range, look, waits: waits && begun.current !== range });
  }, [player, plan, range, look, waits]);
  // Once every step is in, and again for each choice of steps.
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
    status === 'ready' &&
    range !== null &&
    diagramsMissing === null &&
    records === true &&
    work === null;

  const exportFailed = (stage: 'encode' | 'save', cause: unknown) => {
    lastSave.current = 'failed';
    reportFoldVideoFailure(source, stage, cause);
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
      useSettingsStore.getState().rememberFoldVideoExport(source, settings);
      const choice = chosenDocumentPaperStyle(documentStyle, documentPaperStyleChoices(paperStyle));
      trackFoldVideoExported(source, {
        ...settings,
        scope,
        pattern: pattern !== null,
        style: choice?.analytics ?? 'custom',
        styleChanged: !paperStyleEquals(style, documentPaperStyleOf(ownStyle)),
        turned,
        cuts: cuts.some((step) => step >= first && step <= last),
        recognised: recognised.slice(first, last + 1).filter((made) => made !== undefined),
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
    trackFoldVideoExportDismissed(source, scope, lastSave.current);
    close();
  };

  return {
    ...read,
    source,
    retry: () => {
      setExportError(null);
      player.reset();
      drawings.reset();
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
    setStyle: ({ id }) => {
      setExportError(null);
      setStyleId(id);
    },
    ownStyle,
    patternPlace,
    diagramsMissing,
    retryDiagrams: drawings.retry,
    player,
    posed,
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

function rangeOf(
  { script, shown }: FoldVideoReading,
  scope: FoldVideoScope
): FoldVideoRange | null {
  if (script.steps.length === 0) return null;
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
