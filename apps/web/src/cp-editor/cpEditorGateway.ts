/**
 * What the crease pattern editor and the workspace that opens it say to each
 * other. The editor knows nothing about steps, so nothing here imports the
 * store, `components/` or `diagram/`.
 */
import type { CpSheetIndex } from '../engine/oristudioCpSheetIndex';
import type { OristudioCpDocumentSnapshot } from '../engine/oristudioCpTypes';
import type { CpClient } from '../engines/cpTaskSession';

/** The pattern as it is drawn, handed to the opener to land. */
export interface CpEditorDraft {
  readonly document: OristudioCpDocumentSnapshot;
  readonly sheets: CpSheetIndex;
  readonly changed: boolean;
  /** Runs on the editor's engine: a picture asks it for the sheet's own faces. */
  withKernel<T>(work: (client: CpClient) => Promise<T>): Promise<T>;
}

/** What came of landing a draft: the first two close the editor, the others leave it as it was. */
export type CpEditorCommit =
  | { readonly status: 'committed' | 'unchanged' | 'stopped' }
  | {
      readonly status: 'refused' | 'failed';
      readonly title: string;
      readonly detail: string;
      /** Another way to land it. */
      readonly instead?: { readonly label: string; run(): Promise<CpEditorCommit> };
    };
