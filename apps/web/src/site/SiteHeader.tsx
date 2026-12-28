import { ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { buttonClassName } from '../components/ui/Button';
import { DIAGRAM_PATH, EDIT_PATH, FOLD_PATH } from '../routing/paths';
import { SITE_NAME } from '../seo/siteMeta';
import { LANDING_PAGE, pagePath, type SitePageId } from './sitePages';
import { useSitePage } from './useSitePage';

/** A page about one workspace opens that workspace; every other page opens Edit. */
const WORKSPACE_OF_PAGE: Partial<Record<SitePageId, string>> = {
  diagrams: DIAGRAM_PATH,
  fold: FOLD_PATH,
};

/**
 * The masthead of a content page: the name, and the way into the app.
 *
 * No page nav. The footer carries the site's links on every page, landing included, and
 * that is the copy a crawler needs; a second list up here was the page you are on, next to
 * the name of the site, which read as a breadcrumb that went nowhere. The call to action
 * opens the workspace a page is about, and Edit on the general pages. Workspace routes use
 * the same URL in every locale.
 */
export function SiteHeader() {
  const { t } = useTranslation();
  const { locale, page } = useSitePage();

  return (
    <header className="site-header">
      <div className="site-header__inner">
        <Link className="site-header__brand" to={pagePath(LANDING_PAGE, locale)}>
          {SITE_NAME}
        </Link>
        <Link
          className={buttonClassName({
            variant: 'primary',
            size: 'sm',
            className: 'site-header__cta',
          })}
          to={WORKSPACE_OF_PAGE[page.id] ?? EDIT_PATH}
        >
          {t('site:header.openApp', 'Open the app')}
          <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </div>
    </header>
  );
}
