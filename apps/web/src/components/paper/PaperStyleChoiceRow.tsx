import { useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus } from 'lucide-react';
import { trackPaperStyleSettingsOpened, type PaperStyleSurface } from '../../analytics';
import { paperPresetLabel } from '../../i18n/enumLabels';
import {
  chosenDocumentPaperStyle,
  documentPaperStyleChoices,
  EXPORT_STYLE_CHOICE,
  type DocumentPaperStyle,
  type DocumentPaperStyleChoice,
} from '../../lib/paper/documentPaperStyle';
import { useSettingsStore } from '../../store/settingsStore';
import { SelectRow } from '../ui/fieldRows';

/** The entry for a style no choice holds now: the document's own, kept as it is. */
const KEPT = 'kept';
/** The list's last entry: not a style but the way to make one, in Settings ▸ Paper. */
const NEW_STYLE = 'new-style';

/**
 * A document's paper style, picked as the Diagram's Page pane and Fold's Paper
 * tab pick theirs: a built-in, the export style from Settings, or a preset
 * saved there — the last two copied into the document as they are when
 * chosen (`lib/paper/documentPaperStyle`). Its value is the document's own
 * style, not a key into this machine's settings, which is why it is not the
 * export dialog's picker. A style none of the choices holds now (a preset
 * since edited, or one saved elsewhere) shows as `keptLabel`.
 *
 * The list ends in New style…, which picks nothing and opens Settings ▸ Paper
 * as it is, where a style is made and saved as a preset, after which it is
 * one of the choices here (`implementation-plans/page-pane-cleanup.md`). It
 * opens once the list has closed and handed the focus back to its trigger,
 * so the dialog hands it back there when it closes.
 */
export function PaperStyleChoiceRow({
  value,
  own = value,
  disabled,
  label,
  help,
  keptLabel,
  surface,
  onChange,
}: {
  value: DocumentPaperStyle;
  /** The document's own, where `value` can be another that does not replace it: it stays in the list. */
  own?: DocumentPaperStyle;
  disabled: boolean;
  label: string;
  help?: string;
  /** What a style none of the choices holds is called: the document's own. */
  keptLabel: string;
  /** Which pane the row is in, for the count of New style… opening Settings. */
  surface: PaperStyleSurface;
  onChange: (choice: DocumentPaperStyleChoice) => void;
}) {
  const { t } = useTranslation();
  const openSettings = useSettingsStore((state) => state.openSettings);
  // New style… was chosen: the list's closing opens Settings.
  const opening = useRef(false);
  const paperStyle = useSettingsStore((state) => state.paperStyle);
  const choices = useMemo(() => documentPaperStyleChoices(paperStyle), [paperStyle]);
  const chosen = chosenDocumentPaperStyle(value, choices);
  const kept: DocumentPaperStyleChoice | null =
    chosen && chosenDocumentPaperStyle(own, choices)
      ? null
      : { id: KEPT, style: own, builtIn: null, presetName: null, analytics: 'custom' };
  const name = (choice: DocumentPaperStyleChoice) =>
    choice.builtIn
      ? paperPresetLabel(t, choice.builtIn)
      : choice.id === EXPORT_STYLE_CHOICE
        ? t('panels:diagram.pagePane.exportStyle', 'Export style from Settings')
        : (choice.presetName ?? '');
  const options = [
    ...choices.map((choice) => ({ id: choice.id, label: name(choice) })),
    ...(kept ? [{ id: KEPT, label: keptLabel }] : []),
    {
      id: NEW_STYLE,
      label: t('panels:diagram.pagePane.newStyle', 'New style…'),
      icon: <Plus size={12} />,
    },
  ];
  return (
    <SelectRow
      label={label}
      value={chosen?.id ?? KEPT}
      options={options}
      disabled={disabled}
      help={help}
      onChange={(id) => {
        if (id === NEW_STYLE) {
          opening.current = true;
          return;
        }
        const choice = id === KEPT ? kept : choices.find((entry) => entry.id === id);
        if (choice) onChange(choice);
      }}
      contentProps={{
        onCloseAutoFocus: () => {
          if (!opening.current) return;
          opening.current = false;
          trackPaperStyleSettingsOpened(surface);
          openSettings('paper');
        },
      }}
    />
  );
}
