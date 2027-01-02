import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useWebPageExport } from '../../../diagram/webPage/useWebPageExport';
import { webPageServices } from '../../../diagram/webPage/webPageServices';
import { PreviewDialogPage } from '../../ui/PreviewDialog';
import { WebPageFooter } from './WebPageFooter';
import { WebPageOptions } from './WebPageOptions';
import { WebPagePreview } from './WebPagePreview';

/**
 * The Web page tab of the Diagram's export window: the diagram as one file to
 * fold from in a browser, with that page itself beside the options. The state
 * and the export are `useWebPageExport`'s; this is the layout.
 */
export function DiagramWebPageExportPage({
  active,
  close,
  servicesOf = webPageServices,
}: {
  active: boolean;
  close: () => void;
  /** Tests hand it their own. */
  servicesOf?: typeof webPageServices;
}) {
  const { t } = useTranslation();
  const [services] = useState(() => servicesOf(t));
  const binding = useWebPageExport({ services, close });
  return (
    <PreviewDialogPage
      active={active}
      onClose={binding.dismiss}
      onSubmit={() => void binding.exportNow()}
      busy={binding.isSaving}
      preview={<WebPagePreview binding={binding} />}
      options={<WebPageOptions binding={binding} />}
      footer={<WebPageFooter binding={binding} />}
    />
  );
}
