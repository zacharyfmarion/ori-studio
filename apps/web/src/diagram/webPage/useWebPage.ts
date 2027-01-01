/**
 * The page that a diagram is exported as, made anew as what it is to be changes.
 *
 * The diagram is read once. Another choice of steps or another paper style draws
 * it again, and leaving out the crease patterns only writes it again.
 */
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { PaperStyle } from '../../lib/paper/paperStyle';
import { isTurn } from '../document/diagramDocument';
import { chooseSteps } from './chooseSteps';
import { PAGE_FORMAT } from './page/pageData';
import type { PagePreview } from './page/pagePreview';
import { pageCoverOf } from './pageCover';
import { pageWordsIn } from './pageWordsIn';
import type { DiagramReading } from './readDiagram';
import { recordDiagram, type DiagramRecording } from './recordDiagram';
import { reportWebPageFailure } from './reportWebPageFailure';
import { useMade, type Made, type Make } from './useMade';
import { previewHead, type WebPage } from './webPageFile';
import type { WebPageServices } from './webPageServices';

/** The steps from one number through another. */
export interface StepRange {
  from: number;
  to: number;
}

export interface WebPageChoices {
  /** Null for all of them. */
  range: StepRange | null;
  style: PaperStyle;
  /** Whether its readers can have the crease patterns. */
  creasePatterns: boolean;
}

export interface MadeWebPage {
  file: Blob;
  /** The same page for a frame of the app's window. */
  preview: (preview: PagePreview) => string;
  /** The diagram's steps that are in it, by their IDs. */
  steps: readonly string[];
  /** Their crease patterns: in it, left out by its author, or none that could be. */
  patterns: 'on' | 'off' | 'none';
}

export interface WebPageMaking {
  /** As it is now, or as it was last while another is being made. */
  page: MadeWebPage | null;
  isMaking: boolean;
  /** How much is done of what takes a while, 0 to 100; null while nothing does. */
  percent: number | null;
  /** That its code cannot be loaded is for a reload of the app; anything else can be tried again. */
  failure: 'load' | 'make' | null;
  retry: () => void;
  /** The numbers that the diagram's steps go from and to; null until it has been read, and where it has none. */
  numbers: StepRange | null;
  /** Whether any of its steps has a crease pattern; null until it has been read. */
  hasPatterns: boolean | null;
  /** None of the steps asked for has a picture. */
  isEmpty: boolean;
}

/** Reading the diagram takes most of the time until the first page is there. */
const READING = 0.75;

export function useWebPage(
  services: WebPageServices,
  { range, style, creasePatterns }: WebPageChoices
): WebPageMaking {
  const { t, i18n } = useTranslation();
  const { document, write: writePage } = services;
  const lang = i18n.resolvedLanguage ?? 'en';
  const code = useMade(services.loadPage, (cause) => reportWebPageFailure('load', cause));
  const reading = useMade(services.read, (cause) => reportWebPageFailure('read', cause));
  const read = reading.made;
  const chosen = useMemo(() => read && (range ? stepsIn(read, range) : read), [read, range]);
  const isEmpty = chosen?.steps.every(({ entry }) => isTurn(entry)) ?? false;

  const record = useMemo<Make<RecordedSteps> | null>(() => {
    if (!chosen || isEmpty) return null;
    return async (signal, onProgress) => {
      const recording = await recordDiagram(chosen, { document, style, signal, onProgress });
      return recording && { ...recording, ids: chosen.steps.map(({ entry }) => entry.id) };
    };
  }, [chosen, isEmpty, document, style]);
  const recording = useMade(record, (cause) => reportWebPageFailure('draw', cause));
  const recorded = recording.made;

  const write = useMemo<Make<MadeWebPage> | null>(() => {
    if (!recorded || !code.made) return null;
    const { scriptUrl, style: styles, ...script } = code.made;
    const { diagram, cards, ids } = recorded;
    return async (signal) => {
      const page: WebPage = {
        data: {
          format: PAGE_FORMAT,
          cover: pageCoverOf(document, t),
          words: pageWordsIn(t),
          diagram: creasePatterns ? diagram : { ...diagram, patterns: null },
        },
        cards,
        lang,
        plainNote: t(
          'dialogs:webPage.page.plain',
          'These are the pictures only. To play each step, turn the model and open its layers, open this file in a browser on a computer.'
        ),
        style: styles,
      };
      const { file, body } = await writePage(page, script, signal);
      return {
        file,
        preview: (preview) => previewHead(page, scriptUrl, preview) + body,
        steps: ids,
        patterns: !diagram.patterns ? 'none' : creasePatterns ? 'on' : 'off',
      };
    };
  }, [recorded, code.made, creasePatterns, document, t, lang, writePage]);
  const writing = useMade(write, (cause) => reportWebPageFailure('write', cause));

  const parts = [code, reading, recording, writing];
  const hasFailed = parts.some((part) => part.hasFailed);
  const isMaking = !isEmpty && !hasFailed && parts.some((part) => part.isComing);
  const isFirst = writing.made === null;
  return {
    page: writing.made,
    isMaking,
    percent:
      isMaking && (isFirst || recording.isComing)
        ? Math.floor(100 * (isFirst ? shareOf(reading, recording) : recording.share))
        : null,
    failure: code.hasFailed ? 'load' : hasFailed ? 'make' : null,
    retry: () => parts.forEach((part) => part.hasFailed && part.again()),
    numbers: useMemo(() => read && numbersOf(read), [read]),
    hasPatterns: useMemo(() => read && read.steps.some((step) => step.read.pattern), [read]),
    isEmpty,
  };
}

interface RecordedSteps extends DiagramRecording {
  ids: readonly string[];
}

const shareOf = (reading: Made<unknown>, recording: Made<unknown>) =>
  reading.made ? READING + (1 - READING) * recording.share : READING * reading.share;

function numbersOf({ script }: DiagramReading): StepRange | null {
  const numbers = script.steps.flatMap(({ number }) => (number === null ? [] : [number]));
  return numbers.length === 0 ? null : { from: numbers[0]!, to: numbers.at(-1)! };
}

/** From the first step whose number is in the range to the last one, and so without a turn on either side. */
function stepsIn(reading: DiagramReading, { from, to }: StepRange): DiagramReading {
  const places = reading.script.steps.flatMap(({ number }, place) =>
    number !== null && number >= from && number <= to ? [place] : []
  );
  return chooseSteps(reading, places[0] ?? 0, places.length === 0 ? 0 : places.at(-1)! + 1);
}
