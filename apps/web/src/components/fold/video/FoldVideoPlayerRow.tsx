import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Pause, Play } from 'lucide-react';
import { FOLD_VIDEO_FPS } from '../../../fold/video/foldVideo';
import type { FoldVideoPlayer } from '../../../fold/video/foldVideoPlayer';
import { IconButton } from '../../ui/IconButton';
import { Slider } from '../../ui/Slider';
import styles from './FoldVideoPlayerRow.module.css';

/** Play and Pause, the place in the video, and the time as the file will tell it. */
export function FoldVideoPlayerRow({
  player,
  disabled,
}: {
  player: FoldVideoPlayer;
  disabled: boolean;
}) {
  const waits = useSyncExternalStore(player.subscribe, player.waits);
  return (
    <div className={styles.row}>
      <PlayButton player={player} disabled={disabled || waits} />
      <Place player={player} disabled={disabled || waits} />
    </div>
  );
}

function PlayButton({ player, disabled }: { player: FoldVideoPlayer; disabled: boolean }) {
  const { t } = useTranslation();
  const playing = useSyncExternalStore(player.subscribe, player.playing);
  const label = playing
    ? t('panels:diagram.pose.pause', 'Pause')
    : t('panels:diagram.pose.play', 'Play');
  return (
    <IconButton
      size="sm"
      title={`${label} (Space)`}
      aria-label={label}
      disabled={disabled}
      onClick={() => player.toggle()}
    >
      {playing ? <Pause size={15} /> : <Play size={15} />}
    </IconButton>
  );
}

/** On its own, as it alone renders with the pictures. */
function Place({ player, disabled }: { player: FoldVideoPlayer; disabled: boolean }) {
  const { t } = useTranslation();
  const { frame, frames } = useSyncExternalStore(player.subscribe, player.position);
  const time = clockTime(frame);
  const total = clockTime(frames);
  return (
    <div className={styles.place} data-disabled={disabled || undefined}>
      <Slider
        min={0}
        max={frames}
        value={frame}
        disabled={disabled}
        aria-label={t('dialogs:foldVideo.position', 'Position in the video')}
        aria-valuetext={t('dialogs:foldVideo.positionOf', '{{time}} of {{total}}', { time, total })}
        onChange={(next) => player.seek(next)}
      />
      <span className={styles.time}>
        {time} / {total}
      </span>
    </div>
  );
}

/** "1:02", for a frame of the file. */
function clockTime(frame: number): string {
  const seconds = Math.floor(frame / FOLD_VIDEO_FPS);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
