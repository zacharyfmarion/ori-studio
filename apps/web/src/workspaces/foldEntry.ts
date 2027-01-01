/**
 * Fold's code, as `foldGateway.ts` loads it: everything the workspace reaches only once Fold
 * is used, behind one `import()`. Nothing outside the gateway imports this module, but for
 * its types.
 *
 * Here rather than under `fold/` because it gathers the Diagram's side of the link too (its
 * From Fold… browser and its captures from Fold), and Fold itself never reaches into the
 * Diagram (`fold/foldDiagramBoundary.test.ts`).
 */

// The panes: the workspace's dock panel and its side panes (docked, or a phone's drawer).
export { FoldPanelWithArrows as FoldPanel } from './FoldPanelWithArrows';
export { FoldPaperPanel } from '../components/panels/FoldPaperPanel';
export { FoldStepPanel } from '../components/panels/FoldStepPanel';
// The overlays the App root mounts: Import CP, an insert's own dialog, the export window, and
// the Diagram's From Fold… browser. The Diagram's own export window takes its Video and Web page
// tabs from here.
export { FoldImportModal } from '../components/fold/import/FoldImportDialog';
export { FoldInsertModal } from '../components/fold/insert/FoldInsertDialog';
export {
  FoldExportWithDiagram as FoldExportModal,
  DiagramVideoExportPage,
} from './FoldExportWithDiagram';
export { DiagramWebPageExportPage } from '../components/diagram/webPage/DiagramWebPageExportPage';
export { DiagramFoldBrowser } from '../components/diagram/DiagramFoldBrowser';
// The session that replays the shown sequence on the fold engine, and what Diagram reads from it.
export { foldSession } from '../store/workspaceStore/foldSession';
export { captureFoldStep, readFoldStepCapture } from '../diagram/fold/foldStepCapture';
export { foldStepCapturedPicture } from '../diagram/fold/foldStepPicture';
export { readFoldStep3dView } from '../diagram/fold/foldStep3dView';
export { pullFoldTargets } from '../diagram/fold/foldPull';
export { foldPathMerges } from '../diagram/fold/foldStepMergeSession';
// The menu bar's verbs: the sequence's, and its imports and hand-offs.
export { runFoldMenuVerb } from '../fold/sequence/foldCommands';
export { runFoldIoCommand } from '../fold/io/foldIoCommands';
