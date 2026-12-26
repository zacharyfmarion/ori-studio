import type { ReactNode } from 'react';
import { Download } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useStore } from 'zustand';
import type { ExportRequest, ExportWindowStore } from '../../store/exportWindowStore';
import { ClosedWhenLeft } from '../ClosedWhenLeft';
import { PreviewDialogFrame, type PreviewDialogTab } from '../ui/PreviewDialog';

/** One of its tabs, by the name its store knows it by. */
export interface ExportWindowTab<Tab extends string> extends PreviewDialogTab {
  value: Tab;
}

/**
 * A workspace's one export window, with a tab in its title bar for each kind of
 * file it can write, where there is more than one: Fold's (`FoldExportModal`)
 * and the Diagram's (`DiagramExportModal`). A tab's page (`PreviewDialogPage`) is mounted the
 * first time it is shown (`useLastShown`) and stays, so what was chosen there
 * is still there on the way back; opening the window makes only what its first
 * tab needs.
 *
 * It belongs to where it was opened, and goes when that is left.
 */
export function ExportWindow<Tab extends string>({
  title,
  request,
  store,
  tabs,
  children,
}: {
  title: string;
  request: ExportRequest<Tab>;
  store: ExportWindowStore<Tab>;
  tabs: readonly ExportWindowTab<Tab>[];
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const show = useStore(store, (state) => state.show);
  const hold = useStore(store, (state) => state.hold);
  const closeRequest = useStore(store, (state) => state.closeRequest);
  return (
    <>
      <ClosedWhenLeft id={request.id} onLeft={closeRequest} />
      <PreviewDialogFrame
        title={title}
        icon={<Download size={15} aria-hidden="true" />}
        returnFocus={request.returnFocus}
        tabs={{
          label: t('dialogs:diagramExport.kind', 'Export as'),
          value: request.tab,
          onValueChange: (value) => {
            const chosen = tabs.find((tab) => tab.value === value);
            if (chosen) show(chosen.value);
          },
          onHeldChange: hold,
          list: tabs,
        }}
      >
        {children}
      </PreviewDialogFrame>
    </>
  );
}
