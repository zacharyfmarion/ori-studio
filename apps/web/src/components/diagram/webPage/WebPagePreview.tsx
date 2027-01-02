import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Monitor, Smartphone } from 'lucide-react';
import type { MadeWebPage } from '../../../diagram/webPage/useWebPage';
import type { WebPageExportBinding } from '../../../diagram/webPage/useWebPageExport';
import { ExportSheet, ExportStage } from '../../paperExport/ExportStage';
import { observeResizeDeferred } from '../../ui/observeResizeDeferred';
import { PictureLoading } from '../../ui/PictureLoading';
import { SegmentedControl } from '../../ui/SegmentedControl';
import { useFramedPages } from './useFramedPages';
import styles from './WebPagePreview.module.css';

/** What the page is looked at on, in its own pixels: one wide enough for its sidebar, and a phone. */
const SCREENS = {
  computer: { width: 1200, height: 900 },
  phone: { width: 390, height: 780 },
} as const;
type Screen = keyof typeof SCREENS;

/** The page itself, to be used as its readers will, on a screen that is made as small as the room there is. */
export function WebPagePreview({ binding }: { binding: WebPageExportBinding }) {
  const { t } = useTranslation();
  const { page, isMaking, isEmpty, range } = binding;
  const [screen, setScreen] = useState<Screen>('computer');
  return (
    <ExportStage
      busy={isMaking}
      under={
        <div className={styles.screens}>
          <SegmentedControl
            size="sm"
            aria-label={t('dialogs:webPage.screen', 'Preview on')}
            value={screen}
            onChange={setScreen}
            options={[
              {
                value: 'computer',
                label: t('dialogs:webPage.computer', 'Computer'),
                icon: <Monitor size={13} aria-hidden="true" />,
              },
              {
                value: 'phone',
                label: t('dialogs:webPage.phone', 'Phone'),
                icon: <Smartphone size={13} aria-hidden="true" />,
              },
            ]}
          />
        </div>
      }
    >
      {isEmpty ? (
        <p className={styles.nothing} role="alert">
          {range
            ? t('dialogs:webPage.nothingInRange', 'None of these steps has a picture.')
            : t(
                'dialogs:diagramExport.nothing',
                'No step has a picture yet: there is nothing to export.'
              )}
        </p>
      ) : (
        <Pages page={page} screen={screen} />
      )}
    </ExportStage>
  );
}

function Pages({ page, screen }: { page: MadeWebPage | null; screen: Screen }) {
  const { t } = useTranslation();
  const { frames, onLoad } = useFramedPages(page);
  const isShown = frames.some(({ isThere }) => isThere);
  return (
    <>
      {frames.length > 0 && (
        <ExportSheet aspect={SCREENS[screen].width / SCREENS[screen].height} ground="none">
          <SmallScreen {...SCREENS[screen]} isOn={isShown}>
            {frames.map((framed, place) => (
              <iframe
                key={framed.id}
                className={styles.page}
                title={t('dialogs:export.preview', 'Export preview')}
                srcDoc={framed.html}
                data-coming={place > 0 || !framed.isThere || undefined}
                onLoad={(event) => onLoad(framed, event.currentTarget)}
              />
            ))}
          </SmallScreen>
        </ExportSheet>
      )}
      {/* A long diagram's page takes a while to open, too. */}
      {!isShown && <PictureLoading />}
    </>
  );
}

/** A screen of a size of its own, drawn as small as the sheet that it is on. */
function SmallScreen({
  width,
  height,
  isOn,
  children,
}: {
  width: number;
  height: number;
  /** Whether there is anything on it yet. */
  isOn: boolean;
  children: ReactNode;
}) {
  const screen = useRef<HTMLDivElement>(null);
  const [share, setShare] = useState(0);
  useLayoutEffect(() => {
    const element = screen.current!;
    const fit = () => setShare(element.clientWidth / width);
    fit();
    return observeResizeDeferred(element, fit);
  }, [width]);
  const size = { '--width': `${width}px`, '--height': `${height}px`, '--share': share };
  return (
    <div
      ref={screen}
      className={styles.screen}
      style={size as CSSProperties}
      data-off={!isOn || undefined}
    >
      {children}
    </div>
  );
}
