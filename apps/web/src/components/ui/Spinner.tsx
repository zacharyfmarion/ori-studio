import { LoaderCircle } from 'lucide-react';
import styles from './Spinner.module.css';

export interface SpinnerProps {
  /** Its width and height, in px. */
  size?: number;
  /**
   * What is under way, for assistive tech: a labelled spinner is an image of
   * that name. Without one it is decoration, as beside words that say it
   * already ("Refolding 3 of 19").
   */
  label?: string;
}

/**
 * Something under way: a circle turning, still where motion is reduced, in
 * the colour of the text around it. The one spinner of the app: a picture on
 * its way (`PictureLoading`), a busy button before its label.
 */
export function Spinner({ size = 16, label }: SpinnerProps) {
  return (
    <LoaderCircle
      size={size}
      className={styles.spinner}
      data-spinner=""
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': 'true' })}
    />
  );
}
