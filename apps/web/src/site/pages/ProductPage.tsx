import { ArrowRight, Download } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { buttonClassName } from '../../components/ui/Button';
import { SiteLayout } from '../SiteLayout';
import { DOWNLOAD_PAGE, pagePath } from '../sitePages';
import { useSitePage } from '../useSitePage';
import styles from './ProductPage.module.css';

/**
 * The frame of a page about one workspace: a hero with the two ways in beside a plate,
 * sections that each open with a heading and a sentence, and the ways in again at the
 * end. The origami diagrams page and the origami folding page are both built from it, so
 * a reader who has seen one knows where to look on the other.
 */
export function ProductPage({ children }: { children: ReactNode }) {
  return (
    <SiteLayout>
      <article className={styles.page}>{children}</article>
    </SiteLayout>
  );
}

/** Lucide's default stroke is heavier than the type a mark sits beside. */
export const PRODUCT_MARK_ICON = { size: 18, strokeWidth: 1.75, 'aria-hidden': true } as const;

/** The start screen's own mark for an action, around an icon. */
export function ProductMark({ children }: { children: ReactNode }) {
  return <span className={styles.mark}>{children}</span>;
}

/**
 * The two ways in, by where each one runs: the workspace in this browser, or the desktop
 * app. A page's hero and its last section offer the same pair, in the same words.
 */
export function ProductWaysIn({ workspace }: { workspace: string }) {
  const { t } = useTranslation();
  const { locale } = useSitePage();
  return (
    <div className={styles.actions}>
      <Link className={buttonClassName({ variant: 'primary', size: 'lg' })} to={workspace}>
        {t('site:product.openWeb', 'Open on web')} <ArrowRight size={16} aria-hidden="true" />
      </Link>
      <Link
        className={buttonClassName({ variant: 'secondary', size: 'lg' })}
        to={pagePath(DOWNLOAD_PAGE, locale)}
      >
        <Download size={16} aria-hidden="true" /> {t('site:nav.download', 'Download')}
      </Link>
    </div>
  );
}

export interface ProductHeroProps {
  /** The words of the page's `<title>`, so the reader a search sent here sees them first. */
  eyebrow: string;
  title: string;
  lead: string;
  /** The workspace the hero opens. */
  workspace: string;
  /** What sits beside the words: the page's plate. */
  children: ReactNode;
}

export function ProductHero({ eyebrow, title, lead, workspace, children }: ProductHeroProps) {
  return (
    <header className={styles.hero}>
      <div className={styles.intro}>
        <p className={styles.eyebrow}>{eyebrow}</p>
        <h1>{title}</h1>
        <p className={styles.lead}>{lead}</p>
        <ProductWaysIn workspace={workspace} />
      </div>
      {children}
    </header>
  );
}

export interface ProductPlateProps {
  /** What the plate shows. */
  children: ReactNode;
  /** Under it: what it is, and where in it the reader is. */
  caption?: readonly [name: ReactNode, place: ReactNode];
  /** One of several on a page, so without the hero's lift off the page. */
  quiet?: boolean;
}

/**
 * Paper, in every theme: what is drawn on it is drawn in ink for a white page, and a dark
 * plate would be a picture of something nobody exports.
 */
export function ProductPlate({ children, caption, quiet = false }: ProductPlateProps) {
  return (
    <figure className={styles.plate} data-quiet={quiet || undefined}>
      <div className={styles.sheet}>{children}</div>
      {caption && (
        <figcaption>
          <span>{caption[0]}</span>
          <span>{caption[1]}</span>
        </figcaption>
      )}
    </figure>
  );
}

/**
 * The plate's paper with no plate round it, filling a frame something else draws: a slide
 * of the landing's slideshow, which keeps its own shape and border. What is on it lies in
 * its middle.
 */
export function ProductPaper({ children }: { children: ReactNode }) {
  return <div className={styles.paper}>{children}</div>;
}

export interface ProductSectionProps {
  /** The section's anchor; its heading is `<id>-title`. */
  id: string;
  title: string;
  lead?: string;
  children: ReactNode;
}

/** A heading and the sentence under it: every section opens the same way. */
export function ProductSection({ id, title, lead, children }: ProductSectionProps) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={styles.section}>
      <div className={styles.sectionHead}>
        <h2 id={`${id}-title`}>{title}</h2>
        {lead && <p>{lead}</p>}
      </div>
      {children}
    </section>
  );
}

export interface ProductPoint {
  id: string;
  icon: ReactNode;
  title: string;
  body: string;
}

/** A few things said about a picture, each under its mark: down its side, or `across` under it. */
export function ProductPoints({
  points,
  across = false,
}: {
  points: readonly ProductPoint[];
  across?: boolean;
}) {
  return (
    <ul className={styles.points} data-across={across || undefined}>
      {points.map(({ id, icon, title, body }) => (
        <li key={id}>
          <ProductMark>{icon}</ProductMark>
          <div>
            <h3>{title}</h3>
            <p>{body}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** A picture, and beside it what the page has to say about it: most often its points. */
export function ProductSplit({ figure, children }: { figure: ReactNode; children: ReactNode }) {
  return (
    <div className={styles.split}>
      {figure}
      {children}
    </div>
  );
}

/** A picture the width of the page, and under it the few things it shows. */
export function ProductShowcase({
  figure,
  points,
}: {
  figure: ReactNode;
  points: readonly ProductPoint[];
}) {
  return (
    <div className={styles.showcase}>
      {figure}
      <ProductPoints points={points} across />
    </div>
  );
}

export interface ProductClosingProps {
  title: string;
  body: string;
  workspace: string;
}

/** The way in, again. */
export function ProductClosing({ title, body, workspace }: ProductClosingProps) {
  return (
    <section className={styles.closing} aria-labelledby="start-title">
      <h2 id="start-title">{title}</h2>
      <p>{body}</p>
      <ProductWaysIn workspace={workspace} />
    </section>
  );
}
