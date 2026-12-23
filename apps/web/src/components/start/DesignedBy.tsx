import { Trans } from 'react-i18next';
import { ExternalAnchor } from '../ui/ExternalAnchor';
import type { StartFigureModel } from './startFigures';

export interface DesignedByProps {
  designer: StartFigureModel['designer'];
  linkClassName?: string;
  onOpen?: () => void;
}

/**
 * "Designed by …", the name linked where the designer has a page of their own.
 *
 * Not the key `startFigure.credit`: that one used to have Brandon Wong's name in
 * its text, and the service worker can still serve a catalog that says so.
 */
export function DesignedBy({ designer, linkClassName, onOpen }: DesignedByProps) {
  return (
    <Trans
      i18nKey="common:startFigure.designedBy"
      defaults="Designed by <0>{{designer}}</0>"
      values={{ designer: designer.name }}
      components={[
        designer.href === undefined ? (
          <span key="name" />
        ) : (
          <ExternalAnchor
            key="name"
            className={linkClassName}
            href={designer.href}
            onClick={onOpen}
          />
        ),
      ]}
    />
  );
}
