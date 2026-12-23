import { Play } from 'lucide-react';
import { useState, type MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { trackDiagramTutorialOpened } from '../../analytics';
import { ExternalAnchor } from '../../components/ui/ExternalAnchor';
import { DIAGRAM_TUTORIAL_URL } from '../../diagram/example/diagramTutorial';
import styles from './DiagramTutorialVideo.module.css';

const VIDEO_ID = new URL(DIAGRAM_TUTORIAL_URL).searchParams.get('v');
/** The video's own title, on YouTube: a name, in the language it was published in. */
const TITLE = 'Create Origami Diagrams with Ori Studio';

/**
 * Whether this browser can play the video in the page at all.
 *
 * Every page of the site is cross-origin isolated (`public/_headers`: the wasm engine needs
 * `SharedArrayBuffer`, and a click from here into the editor keeps the document). Under
 * `Cross-Origin-Embedder-Policy: require-corp` a frame may only hold a page that opts in
 * the same way, which YouTube's player does not: the browser refuses it. The one way round
 * is a `credentialless` frame, which Chromium has and Safari and Firefox do not.
 */
function canEmbed(): boolean {
  return (
    typeof HTMLIFrameElement !== 'undefined' && 'credentialless' in HTMLIFrameElement.prototype
  );
}

/**
 * The walkthrough video, in the page where the browser allows it.
 *
 * It starts as a link to YouTube wearing the video's own poster, which is what the
 * prerendered copy, a crawler and a browser without `credentialless` frames all get: one
 * click and the video plays, in a new tab. Where the frame is allowed, the same click
 * swaps the poster for the player instead. Nothing of YouTube's loads until that click —
 * the poster is a file of ours — so a reader who never plays it is never introduced to it.
 */
export function DiagramTutorialVideo() {
  const { t } = useTranslation();
  const [playing, setPlaying] = useState(false);

  function play(event: MouseEvent<HTMLAnchorElement>) {
    trackDiagramTutorialOpened();
    // A modified click is a reader asking for a tab of their own.
    if (!canEmbed() || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0)
      return;
    event.preventDefault();
    setPlaying(true);
  }

  return (
    <div className={styles.frame}>
      {playing ? (
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${VIDEO_ID}?autoplay=1&rel=0`}
          title={TITLE}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          // Not in React's types yet; set as the attribute the browser reads.
          {...{ credentialless: '' }}
        />
      ) : (
        <ExternalAnchor href={DIAGRAM_TUTORIAL_URL} onClick={play}>
          <img
            src="/diagram-samples/tutorial-poster.webp"
            alt=""
            width="1280"
            height="720"
            loading="lazy"
            decoding="async"
          />
          <span className={styles.play}>
            <Play size={26} aria-hidden="true" />
          </span>
          <span className={styles.label}>
            {t('site:diagrams.tutorial.play', 'Play the tutorial: {{title}}', { title: TITLE })}
          </span>
        </ExternalAnchor>
      )}
    </div>
  );
}
