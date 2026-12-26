import { useEffect, useState } from 'react';
import { reportError } from '../../monitoring';
import { foldSession } from '../../store/workspaceStore/foldSession';
import { useFoldPaperStyle } from '../sequence/useFoldPaperStyle';
import { foldFilePicture, type FoldFilePicture } from './foldFilePicture';
import { FoldHandOffBlocked } from './foldLandedPath';

/** The picture of the sequence's FOLD file, in the style it is kept in: null while it comes. */
export function useFoldFilePicture(): FoldFilePicture | 'failed' | null {
  const style = useFoldPaperStyle();
  const [picture, setPicture] = useState<FoldFilePicture | 'failed' | null>(null);
  useEffect(() => {
    let live = true;
    foldFilePicture(foldSession(), style).then(
      (drawn) => {
        if (live) setPicture(drawn);
      },
      (cause: unknown) => {
        if (!(cause instanceof FoldHandOffBlocked)) {
          reportError(cause, { surface: 'fold:export-preview' });
        }
        if (live) setPicture('failed');
      }
    );
    return () => {
      live = false;
    };
  }, [style]);
  return picture;
}
