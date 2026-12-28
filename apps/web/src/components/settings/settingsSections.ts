import type { TFunction } from 'i18next';
import {
  BookOpen,
  Keyboard,
  Palette,
  PenTool,
  SlidersHorizontal,
  StickyNote,
  type LucideIcon,
} from 'lucide-react';
import type { SettingsTab } from '../../store/settingsStore';

/** The sections of Settings, in their order. The first is the one that opens when nothing asked for another. */
export const SETTINGS_SECTIONS: ReadonlyArray<{ id: SettingsTab; icon: LucideIcon }> = [
  { id: 'general', icon: SlidersHorizontal },
  { id: 'appearance', icon: Palette },
  // A sheet with a corner folded over: the paper, not the pen.
  { id: 'paper', icon: StickyNote },
  { id: 'shortcuts', icon: Keyboard },
  { id: 'workspace', icon: PenTool },
  { id: 'diagram', icon: BookOpen },
];

/** A section's name. Literal `t()` calls keep the keys extractable. */
export function settingsSectionLabel(t: TFunction, section: SettingsTab): string {
  switch (section) {
    case 'general':
      return t('dialogs:settings.tab.general', 'General');
    case 'appearance':
      return t('dialogs:settings.tab.appearance', 'Appearance');
    case 'paper':
      return t('dialogs:settings.tab.paper', 'Paper');
    case 'shortcuts':
      return t('dialogs:settings.tab.shortcuts', 'Shortcuts');
    case 'workspace':
      return t('dialogs:settings.tab.workspace', 'Edit Workspace');
    case 'diagram':
      return t('dialogs:settings.tab.diagram', 'Diagram Workspace');
  }
}
