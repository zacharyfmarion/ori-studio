import { createContext, useContext, useLayoutEffect, useRef } from 'react';

/** What the open section of Settings can say to the window around it. */
export interface SettingsSectionHost {
  /**
   * Has the section asked first when Escape is pressed: true says it used the key, and the window
   * stays. Returns what gives that up again.
   */
  claimEscape: (first: () => boolean) => () => void;
  /** Whether the section shows a screen with a way back of its own, so a phone's bar puts its Back away. */
  setOwnBack: (own: boolean) => void;
}

export const SettingsSectionContext = createContext<SettingsSectionHost | null>(null);

/** Gives a section the first say on Escape, so that what is open inside it closes before Settings does. */
export function useSettingsEscape(onEscape: () => boolean): void {
  const host = useContext(SettingsSectionContext);
  const latest = useRef(onEscape);
  useLayoutEffect(() => {
    latest.current = onEscape;
  });
  useLayoutEffect(() => host?.claimEscape(() => latest.current()), [host]);
}

/** Puts the bar's Back away while `own`: the section's own is right under what it goes back from. */
export function useSettingsOwnBack(own: boolean): void {
  const host = useContext(SettingsSectionContext);
  useLayoutEffect(() => {
    if (!host || !own) return undefined;
    host.setOwnBack(true);
    return () => host.setOwnBack(false);
  }, [host, own]);
}
