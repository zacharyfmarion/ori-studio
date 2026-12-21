import { Github, MessageCircle, PenTool } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { track, type LandingCta, type LandingSectionId } from '../../analytics';
import { DISCORD_URL, REPOSITORY_URL } from '../../constants/release';
import { isWebRuntime } from '../../platform/runtime';
import { DIAGRAMS_PAGE, FOLD_PAGE, pagePath } from '../../site/sitePages';
import { useSitePage } from '../../site/useSitePage';
import { EDIT_PATH } from '../../routing/paths';
import { buttonClassName, ButtonLink } from '../ui/Button';
import { externalAnchorProps } from '../ui/ExternalAnchor';
import { DesktopDownloadButton } from '../download/DesktopDownloadButton';
import { LandingFeatureList } from './LandingFeatureList';
import { LandingSwipeCarousel, type LandingSwipeItem } from './LandingSwipeCarousel';
import { LandingFigure } from './LandingFigure';
import { LandingFormatRing } from './LandingFormatRing';
import { LandingSection } from './LandingSection';
import { useIsPhoneSurface } from '../../platform/mobileSurface';
import './WelcomeLanding.css';

/** The first section below the fold — where the scroll affordance jumps to. */
export const FIRST_LANDING_SECTION_ID = 'landing-what';

/**
 * The sections, paired with the enum each reports as. Exported so the route can
 * hand it to the scroll observer without re-deriving the page's own structure.
 */
export const LANDING_SECTIONS = [
  { id: FIRST_LANDING_SECTION_ID, section: 'what' },
  { id: 'landing-edit', section: 'edit' },
  { id: 'landing-design', section: 'design' },
  { id: 'landing-simulate', section: 'simulate' },
  { id: 'landing-fold', section: 'fold' },
  { id: 'landing-diagram', section: 'diagram' },
  { id: 'landing-compatibility', section: 'compatibility' },
  { id: 'landing-get', section: 'get' },
] as const satisfies ReadonlyArray<{ id: string; section: LandingSectionId }>;

/**
 * The landing page below the fold on `/welcome`.
 *
 * The pitch, in the order it lands: what this is, then the crease-pattern editor
 * (the bulk of the app, and the thing that decides whether someone stays), then
 * the design workspace and the simulator, then folding step by step and the
 * diagrams that come out of it, then compatibility, then how to get in.
 *
 * One claim it deliberately does **not** make: reading a crease pattern out of an
 * image. The detector ships only where `isCpDetectBuildEnabled` says so, and
 * whether to sell it is a separate decision from whether it builds.
 *
 * The desktop download used to be withheld the same way. It is not any more —
 * the builds are published, and {@link DesktopDownloadButton} resolves the real
 * asset for the visitor's platform.
 *
 * The same content serves the desktop page and the phone one; only what sits
 * above it differs (the desktop start screen, or the phone masthead).
 */
export function WelcomeLanding() {
  const { t } = useTranslation();
  const phone = useIsPhoneSurface();
  const { locale } = useSitePage();

  return (
    <div className="welcome-landing">
      <LandingSection
        id={FIRST_LANDING_SECTION_ID}
        layout="split"
        eyebrow={t('landing:what.eyebrow', 'What it is')}
        title={t('landing:what.title', 'A free, open-source workspace for origami design')}
        lead={t(
          'landing:what.lead',
          'Sketch a base, draw the crease pattern, fold it to see whether it works, and diagram it for others to fold — all in one place, with no account. Open it in a browser tab, or install the desktop app.'
        )}
      >
        <LandingFigure
          name="overview"
          alt={t(
            'landing:what.figureAlt',
            'The Ori Studio workspace: a crease pattern on the canvas with the tool rail and inspector panels around it.'
          )}
        />
      </LandingSection>

      <LandingSection
        id="landing-edit"
        tone="raised"
        eyebrow={t('landing:edit.eyebrow', 'Crease patterns')}
        title={t('landing:edit.title', 'An editor that keeps up')}
        lead={t(
          'landing:edit.lead',
          'Draw with a full set of construction and transform tools, snapped to the grid and to angles, and see foldability problems the moment you make them. Reference photos, notes and a folded preview all live on the same canvas.'
        )}
      >
        <EditFeatures
          label={t('landing:edit.carouselLabel', 'Crease-pattern features')}
          items={[
            {
              id: 'edit-angles',
              figure: 'edit-angles',
              title: t('landing:edit.angles.title', 'Support for non-flat creases'),
              body: t(
                'landing:edit.angles.body',
                'Draw, simulate, and solve origami models with non-flat creases.'
              ),
              figureAlt: t(
                'landing:edit.angles.figureAlt',
                'A crease pattern with fold-angle labels on its creases.'
              ),
            },
            {
              id: 'edit-media',
              figure: 'edit-media',
              title: t('landing:edit.media.title', 'Rich Images and Text'),
              body: t(
                'landing:edit.media.body',
                'Put a reference photo of the subject next to the paper and annotate the canvas with rich text. Both are saved with the project and dropped cleanly when you export to a format that has no room for them.'
              ),
              figureAlt: t(
                'landing:edit.media.figureAlt',
                'A reference photo and a text annotation placed beside a crease pattern.'
              ),
            },
            {
              id: 'edit-foldability',
              figure: 'edit-foldability',
              title: t('landing:edit.diagnostics.title', 'Foldability you can check as you go'),
              body: t(
                'landing:edit.diagnostics.body',
                'Kawasaki and Maekawa where the paper folds flat. Where it does not, each vertex is checked in three dimensions — walking its creases around to see whether the folds close back up, and by how far they miss.'
              ),
              figureAlt: t(
                'landing:edit.diagnostics.figureAlt',
                'Foldability diagnostics marking problem vertices on a crease pattern.'
              ),
            },
            {
              id: 'edit-share',
              figure: 'edit-share',
              title: t('landing:edit.share.title', 'Share a crease pattern with a link'),
              body: t(
                'landing:edit.share.body',
                'Send someone a crease pattern as a URL. They open it in their browser with nothing to install.'
              ),
              figureAlt: t(
                'landing:edit.share.figureAlt',
                'The share-link dialog with a copyable URL.'
              ),
            },
          ]}
        />
      </LandingSection>

      <LandingSection
        id="landing-design"
        eyebrow={t('landing:design.eyebrow', 'Design')}
        title={t('landing:design.title', 'A tabbed design workspace')}
        lead={t(
          'landing:design.lead',
          'Pack your model with whichever method suits it, with several designs open side by side in tabs. Each one builds a crease pattern you can send straight to the editor.'
        )}
      >
        <LandingSwipeCarousel
          showTabs={!phone}
          label={t('landing:design.carouselLabel', 'Design methods')}
          items={[
            // Ordered and titled by the *method*, not by the tool it came from:
            // someone choosing how to pack a model is picking box pleating or
            // circle packing, and only then cares which port implements it. The
            // ids and figure names still say `design-bp` / `design-treemaker`,
            // because those are what analytics reports and what the screenshots
            // on disk are called.
            {
              id: 'design-bp',
              figure: 'design-bp',
              title: t('landing:design.bp.title', 'Box Pleating'),
              body: t(
                'landing:design.bp.body',
                'Lay flaps out on a grid, with rivers, stretch devices and symmetry constraints, and read the crease pattern off the packing.'
              ),
              figureAlt: t(
                'landing:design.bp.figureAlt',
                'Flaps packed onto a box-pleating grid with its crease pattern alongside.'
              ),
            },
            {
              id: 'design-treemaker',
              figure: 'design-treemaker',
              title: t('landing:design.treemaker.title', 'Circle Packing'),
              body: t(
                'landing:design.treemaker.body',
                'Sketch a tree, set edge lengths and strain, and let the optimizer pack circles and rivers into a base.'
              ),
              figureAlt: t(
                'landing:design.treemaker.figureAlt',
                'A tree structure beside the circle packing the optimizer found for it.'
              ),
            },
            {
              id: 'design-explori',
              figure: 'design-explori',
              title: t('landing:design.explori.title', 'ExplOri'),
              body: t(
                'landing:design.explori.body',
                "Send your tree to Brandon Wong's searchable archive of 22.5° crease patterns and browse the closest matches it returns."
              ),
              figureAlt: t(
                'landing:design.explori.figureAlt',
                'A grid of 22.5° crease patterns returned from an ExplOri search.'
              ),
            },
          ]}
        />
      </LandingSection>

      <LandingSection
        id="landing-simulate"
        tone="raised"
        layout="split-reverse"
        eyebrow={t('landing:simulate.eyebrow', 'Simulate')}
        title={t('landing:simulate.title', 'Fold it without leaving the crease pattern')}
        lead={t(
          'landing:simulate.lead',
          'Open a simulation in a window right next to the crease pattern you are drawing, so checking an idea costs a glance instead of a round trip through another program. A full Simulate workspace is there when you want the model on its own.'
        )}
      >
        <LandingFigure
          name="simulate"
          alt={t(
            'landing:simulate.figureAlt',
            'A folded 3D model simulating inline beside its crease pattern.'
          )}
        />
      </LandingSection>

      <LandingSection
        id="landing-fold"
        layout="split"
        eyebrow={t('landing:fold.eyebrow', 'Fold')}
        title={t('landing:fold.title', 'Fold a sheet the way you would by hand')}
        lead={t(
          'landing:fold.lead',
          'Fold a model as you would by hand, one step at a time from a flat sheet of paper. Import from and export to the Edit workspace for steps that need a complicated collapse. When you are done, import the entire sequence into the Diagram workspace for complete, formatted diagrams!'
        )}
        leadLink={
          // The site pages are the web's: the desktop app has no `/origami-folding/`.
          isWebRuntime() ? (
            <Link className="landing-section__link" to={pagePath(FOLD_PAGE, locale)}>
              {t('landing:fold.learnMore', 'Learn more')}
            </Link>
          ) : null
        }
      >
        <LandingFigure
          name="fold"
          alt={t(
            'landing:fold.figureAlt',
            'The Fold workspace: a strip of folding steps above the folded paper and its crease pattern.'
          )}
        />
      </LandingSection>

      <LandingSection
        id="landing-diagram"
        tone="raised"
        eyebrow={t('landing:diagram.eyebrow', 'Diagram')}
        title={t('landing:diagram.title', 'From model to printed instructions')}
        lead={t(
          'landing:diagram.lead',
          'Import from the Edit, Fold and References workspaces to create a complete diagram of a model. Each step’s picture is drawn from your crease pattern or a Fold step, so it stays true to the model, and the finished pages export as a PDF ready to print.'
        )}
        leadLink={
          // The site pages are the web's: the desktop app has no `/origami-diagrams/`.
          isWebRuntime() ? (
            <Link className="landing-section__link" to={pagePath(DIAGRAMS_PAGE, locale)}>
              {t('landing:diagram.learnMore', 'Learn more')}
            </Link>
          ) : null
        }
      >
        <LandingSwipeCarousel
          showTabs={!phone}
          label={t('landing:diagram.carouselLabel', 'Diagram features')}
          items={[
            {
              id: 'diagram-pages',
              figure: 'diagram-pages',
              title: t('landing:diagram.pages.title', 'Pages ready to print'),
              body: t(
                'landing:diagram.pages.body',
                'Lay the steps out on A4, A5, B5 or Letter pages, in a grid or a winding flow, with a title block on page one. Export a PDF, or a ZIP of the step pictures.'
              ),
              figureAlt: t(
                'landing:diagram.pages.figureAlt',
                'Page one of a crane diagram: a title block with the crease pattern and the finished model above numbered steps.'
              ),
            },
            {
              id: 'diagram-annotate',
              figure: 'diagram-annotate',
              title: t('landing:diagram.annotate.title', 'All the annotations you need'),
              body: t(
                'landing:diagram.annotate.body',
                'Valley, mountain and fold-and-unfold arrows, fold lines, equal divisions, callouts, close-ups and X-ray windows, snapped to the paper as you draw them.'
              ),
              figureAlt: t(
                'landing:diagram.annotate.figureAlt',
                'A close-up of a crane’s head open for annotation, with a fold-and-unfold arrow and its fold line beside the annotation tools.'
              ),
            },
            {
              id: 'diagram-pose',
              figure: 'diagram-pose',
              title: t('landing:diagram.pose.title', 'Pictures from the model itself'),
              body: t(
                'landing:diagram.pose.body',
                'Show a step as its crease pattern, folded flat with its layers spread apart, or folded in 3D and turned to any angle. A step linked to the model says when the model has changed.'
              ),
              figureAlt: t(
                'landing:diagram.pose.figureAlt',
                'A box folded in 3D and turned to show its inside, in the Diagram’s Pose view.'
              ),
            },
          ]}
        />
      </LandingSection>

      <LandingSection
        id="landing-compatibility"
        layout="split"
        eyebrow={t('landing:compatibility.eyebrow', 'Compatibility')}
        title={t('landing:compatibility.title', 'Built on the tools you already use')}
        lead={t(
          'landing:compatibility.lead',
          'Much of Ori Studio is a careful port of work the community already built — Oriedita, TreeMaker and Box Pleating Studio — and keeping import and export interoperability with those tools is a commitment.'
        )}
      >
        <LandingFormatRing />
      </LandingSection>

      <LandingSection
        id="landing-get"
        tone="raised"
        eyebrow={t('landing:get.eyebrow', 'Get started')}
        title={t('landing:get.title', 'Open a tab, or install it')}
        lead={t(
          'landing:get.lead',
          'Ori Studio runs entirely in your browser, but if you prefer, you can install it as a desktop app.'
        )}
      >
        <div className="landing-actions">
          {phone ? (
            // A phone cannot run any desktop build, and this button used to
            // send it to GitHub's releases page regardless. The browser app is
            // the one way in a phone has, so that is what it leads with.
            <Link
              className={buttonClassName({ variant: 'primary', size: 'lg' })}
              to={EDIT_PATH}
              onClick={() => trackCta('start')}
            >
              <PenTool size={15} aria-hidden="true" />
              {t('landing:get.startCreating', 'Start creating')}
            </Link>
          ) : (
            // Renders nothing in the desktop app. That leaves Discord as the
            // leading control there, which is the right one to lead with in a
            // build whose reader has already installed this.
            <DesktopDownloadButton surface="landing" />
          )}
          {/* A new tab, so the app stays open behind them; on desktop, the
              system browser rather than the app's own window. */}
          <ButtonLink
            variant="secondary"
            size="lg"
            {...externalAnchorProps(DISCORD_URL, () => trackCta('discord'))}
          >
            <MessageCircle size={15} aria-hidden="true" />
            {t('landing:get.discord', 'Join the Discord')}
          </ButtonLink>
          <ButtonLink
            variant="secondary"
            size="lg"
            {...externalAnchorProps(REPOSITORY_URL, () => trackCta('github'))}
          >
            <Github size={15} aria-hidden="true" />
            {t('landing:get.github', 'Source and issues')}
          </ButtonLink>
        </div>
      </LandingSection>
    </div>
  );
}

/**
 * The Edit section's four features: a vertical list beside a panel where there
 * is room for one, a swipe carousel on a phone where there is not.
 *
 * Two components rather than one that does both, because they are different
 * controls — a list you scan against a track you swipe — and the seam between
 * them belongs here, at the one call site that has to choose.
 */
function EditFeatures({ label, items }: { label: string; items: readonly LandingSwipeItem[] }) {
  const phone = useIsPhoneSurface();
  if (phone) return <LandingSwipeCarousel showTabs={false} label={label} items={items} />;
  return <LandingFeatureList label={label} items={items} />;
}

/** Shared by the CTA links here and by the scroll affordance in the route. */
export function trackCta(cta: LandingCta): void {
  track('landing cta clicked', { cta });
}
