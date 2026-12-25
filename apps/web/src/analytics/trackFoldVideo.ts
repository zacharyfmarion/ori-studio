import type { FoldVideoScope, FoldVideoSettings } from '../fold/video/foldVideoSettings';
import {
  ANALYTICS_EVENTS,
  bucketCount,
  COUNT_BUCKETS,
  FOLD_VIDEO_ENCODE_MS_BUCKETS,
  type PaperExportLastSave,
} from './events';
import { track } from './runtime';

/** A saved video, as its window knows it. */
export interface FoldVideoExportedEvent extends FoldVideoSettings {
  scope: FoldVideoScope;
  /** Whether the model was turned from the angle the window opens at. */
  turned: boolean;
  /** Whether any step it plays cuts to its result. */
  cuts: boolean;
  steps: number;
  /** How long the file took to make, not to save. */
  encodeMs: number;
}

/**
 * A Fold sequence was saved as a video: its choices as enums, its counts
 * bucketed. Of a custom size, a custom speed and a color, only that it is one.
 */
export function trackFoldVideoExported(video: FoldVideoExportedEvent): void {
  track(ANALYTICS_EVENTS.foldVideoExported, {
    scope: video.scope,
    size: video.size,
    resolution: video.size === 'custom' ? 'custom' : video.resolution,
    speed: video.speed,
    captions: video.captions ? 'on' : 'off',
    background: video.background === '#ffffff' ? 'white' : 'other',
    diagrams: video.diagrams ? 'on' : 'off',
    turned: video.turned ? 'yes' : 'no',
    cuts: video.cuts ? 'some' : 'none',
    step_count_bucket: bucketCount(video.steps, COUNT_BUCKETS),
    encode_ms_bucket: bucketCount(video.encodeMs, FOLD_VIDEO_ENCODE_MS_BUCKETS),
  });
}

/** The video's window was closed without a file: on which steps, and how the last press of Export went. */
export function trackFoldVideoExportDismissed(
  scope: FoldVideoScope,
  lastSave: PaperExportLastSave
): void {
  track(ANALYTICS_EVENTS.foldVideoExportDismissed, { scope, last_save: lastSave });
}

/** What the video's window was doing: reading the motion, drawing the steps' diagrams or the preview, making the file, saving it. */
export type FoldVideoStage = 'read' | 'diagrams' | 'draw' | 'encode' | 'save';

/** Something in the video's window failed: at which stage, never the message. */
export function trackFoldVideoExportFailed(stage: FoldVideoStage): void {
  track(ANALYTICS_EVENTS.foldVideoExportFailed, { stage });
}
