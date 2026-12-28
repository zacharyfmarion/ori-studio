import type { ReactNode } from 'react';

/**
 * How a section arranges its heading against its content.
 *
 * `split` puts them side by side, `split-reverse` does the same with the content
 * on the left. The reverse variant flips with `order` rather than DOM position,
 * so reading and tab order still follow the heading.
 */
export type LandingSectionLayout = 'stacked' | 'split' | 'split-reverse';

export interface LandingSectionProps {
  /** DOM id, so the section can be linked to and observed by name. */
  id: string;
  eyebrow: string;
  title: string;
  /** Optional lead paragraph, set above the section's body. */
  lead?: string;
  /**
   * A link that ends the lead, in its last line: where to read more about what
   * the lead has just said. The caller's anchor, so it can be a router link.
   */
  leadLink?: ReactNode;
  /** Alternating background, so consecutive sections read as separate bands. */
  tone?: 'plain' | 'raised';
  layout?: LandingSectionLayout;
  children?: ReactNode;
}

/**
 * One band of the landing page: an eyebrow, a heading, an optional lead, and
 * whatever the section is actually showing.
 *
 * Presentation only. It exists so the sections cannot drift into several
 * slightly different heading sizes, which is what happens when each one brings
 * its own markup.
 */
export function LandingSection({
  id,
  eyebrow,
  title,
  lead,
  leadLink,
  tone = 'plain',
  layout = 'stacked',
  children,
}: LandingSectionProps) {
  return (
    <section className="landing-section" id={id} data-tone={tone} aria-labelledby={`${id}-title`}>
      <div className="landing-section__inner" data-layout={layout}>
        <header className="landing-section__head">
          <span className="landing-section__eyebrow">{eyebrow}</span>
          <h2 className="landing-section__title" id={`${id}-title`}>
            {title}
          </h2>
          {lead ? (
            <p className="landing-section__lead">
              {lead}
              {leadLink ? <> {leadLink}</> : null}
            </p>
          ) : null}
        </header>
        {children}
      </div>
    </section>
  );
}
