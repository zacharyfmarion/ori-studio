import { useMemo, useState } from 'react';
import type { DiagramStyleChoiceName } from '../../analytics/events';
import { useSettingsStore } from '../../store/settingsStore';
import {
  chosenDocumentPaperStyle,
  documentPaperStyleChoices,
  documentPaperStyleOf,
  type DocumentPaperStyle,
  type DocumentPaperStyleChoice,
} from './documentPaperStyle';
import { paperStyleEquals, type PaperStyle } from './paperStyle';

export interface ExportPaperStyle {
  /** As its document is kept, until another is chosen for the file alone. */
  documentStyle: DocumentPaperStyle;
  /** The same, for what draws with it. */
  style: PaperStyle;
  choose: (choice: DocumentPaperStyleChoice) => void;
  /** What a saved file says of it: which of the list it is, never a saved style's name. */
  counted: () => { style: DiagramStyleChoiceName; styleChanged: boolean };
}

/** The paper style of a file that is being exported from a document, whose own is `own`. */
export function useExportPaperStyle(own: DocumentPaperStyle): ExportPaperStyle {
  const [chosenId, setChosenId] = useState<string | null>(null);
  const settings = useSettingsStore((state) => state.paperStyle);
  // As Settings has it now: it can be changed there while the export's window is open.
  const documentStyle = useMemo(
    () => documentPaperStyleChoices(settings).find(({ id }) => id === chosenId)?.style ?? own,
    [settings, chosenId, own]
  );
  const style = documentPaperStyleOf(documentStyle);
  return {
    documentStyle,
    style,
    choose: ({ id }) => setChosenId(id),
    counted: () => ({
      style:
        chosenDocumentPaperStyle(documentStyle, documentPaperStyleChoices(settings))?.analytics ??
        'custom',
      styleChanged: !paperStyleEquals(style, documentPaperStyleOf(own)),
    }),
  };
}
