import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { lazyModule } from '../../lib/lazyModule';
import { SurfaceFailure } from '../ui/SurfaceFailure';
import { SurfaceLoading } from '../ui/SurfaceLoading';
import type { PaperStyleHistory } from './paper/paperStyleHistory';

/**
 * Settings ▸ Paper, which draws its styles with the exported pictures' own painter: that and the
 * designs it draws come when Settings opens, not with the app.
 */
const paperSettings = lazyModule(() => import('./paper/PaperSettings'), { reload: false });

/** Starts it loading: Settings is open, and Paper is a press away. */
export function preloadPaperSettings(): void {
  // One that fails is asked for again, and says so, when the section opens.
  paperSettings.load().catch(() => {});
}

export function PaperSection({ history, phone }: { history: PaperStyleHistory; phone: boolean }) {
  const { t } = useTranslation();
  const loaded = paperSettings.useLoaded();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    paperSettings.load().catch(() => {
      if (current) setFailed(true);
    });
    return () => {
      current = false;
    };
  }, []);

  if (loaded) return <loaded.PaperSettings history={history} phone={phone} />;
  if (!failed) {
    return <SurfaceLoading label={t('dialogs:settings.paper.loading', 'Loading paper styles')} />;
  }
  // Without a Try again, which would do nothing: Chrome and Safari keep code that failed to load as
  // failed until the page reloads, and a reload is the person's to choose.
  return (
    <SurfaceFailure
      label={t(
        'dialogs:settings.paper.loadFailed',
        'The paper styles couldn’t be loaded. Check your connection, then reload Ori Studio.'
      )}
    />
  );
}
