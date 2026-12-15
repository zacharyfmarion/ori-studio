import { Trans } from 'react-i18next';
import { ExternalAnchor } from '../ui/ExternalAnchor';

/** The attribution shared by the welcome figure and the diagram examples. */
export function PenguinCredit({ linkClassName }: { linkClassName?: string }) {
  return (
    <Trans i18nKey="common:startFigure.credit">
      Designed by{' '}
      <ExternalAnchor
        className={linkClassName}
        href="https://www.instagram.com/theplantpsychologist"
      >
        Brandon Wong
      </ExternalAnchor>
    </Trans>
  );
}
