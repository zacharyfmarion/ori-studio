/** Public entry point for the analytics layer. Import from here, never from
 * `posthog-js` directly (see AGENTS.md → Common patterns → Analytics). */

export {
  ANALYTICS_EVENTS,
  bucketCount,
  COUNT_BUCKETS,
  CP_FAVORITE_COUNT_BUCKETS,
  CP_SNAP_RADIUS_BUCKETS,
  DESIGN_TAB_COUNT_BUCKETS,
  DURATION_MS_BUCKETS,
  FOLD_DURATION_MS_BUCKETS,
  PACKING_CIRCLE_COUNT_BUCKETS,
  SIMULATOR_PIN_COUNT_BUCKETS,
  UPDATE_PENDING_MS_BUCKETS,
} from './events';
export type {
  AnalyticsEventName,
  AnalyticsProperties,
  AnalyticsPropertyValue,
  AnalyticsErrorDomain,
  CommandGroup,
  CommunityLinkSurface,
  ContextMenuSurface,
  ContextMenuTargetKind,
  CpFavoriteSurface,
  CreasePatternFoldedFigure,
  CreasePatternFoldedFigureSpread,
  CreasePatternLineWidth,
  CreasePatternPngScale,
  CreasePatternSpreadRender,
  DesignMethod,
  DesignTabSource,
  DesignVariant,
  DesktopDownloadBuild,
  DesktopDownloadSurface,
  DiagramPictureExportFormat,
  DiagramPictureFormat,
  DiagramCaptureKind,
  DiagramCaptureOutcome,
  DiagramCaptureVia,
  DiagramPictureHand,
  DiagramPictureKind,
  DiagramPictureSide,
  DiagramTurnedBy,
  DiagramTurnModelInput,
  DiagramPictureUploadOutcome,
  DiagramPoseAction,
  DiagramPageSetting,
  DiagramRepackScope,
  DiagramRepackVia,
  DiagramSourceWorkspace,
  DiagramExampleOutcome,
  DiagramStepOpenedVia,
  DiagramStyleChoiceName,
  DiagramTitleBlockBand,
  DiagramStepNumbersChoice,
  DiagramTitleBlockChoice,
  DiagramTitleBlockPatternFormat,
  DiagramTitleBlockCreditChange,
  DiagramTitleBlockSize,
  DiagramTitleBlockTextShown,
  DiagramView,
  DiagramPulledInto,
  DiagramPulledMode,
  DiagramImportMenuFrom,
  DiagramImportWayName,
  DiagramMarksLiftedVia,
  DiagramStepAddedSource,
  DiagramStepAddedVia,
  DiagramTurnAddedVia,
  DiagramStepOpenedMode,
  DiagramStepEnlargedVia,
  DiagramShowAsName,
  DiagramSpreadDirection,
  DiagramSpreadTracking,
  DiagramShowAsVia,
  DiagramPoseCarryResult,
  DiagramPoseCarryVia,
  ExportFormat,
  FoldabilityCheckSource,
  FoldCycleDirection,
  FoldedFormExportFormat,
  FoldMode,
  FoldSimulationSource,
  FoldVerdict,
  HeldFaceVia,
  FoldChoiceKind,
  FoldRepeatPaper,
  FoldSpreadAction,
  FoldSpreadVia,
  FoldStepAddedOpKind,
  FoldStepAngle,
  FoldStepAngleInput,
  FoldStepExtent,
  FoldStepLayerScope,
  FoldStepPlane,
  FoldStepRotationAmount,
  FoldStepVertexForm,
  FoldStepVia,
  LandingCta,
  LandingFeatureId,
  LandingSectionId,
  SitePageViewedId,
  LandingSurface,
  OptimizerKind,
  PaperExportBackground,
  PaperExportFormat,
  PaperExportHiddenFaces,
  PaperExportLastSave,
  PaperExportResolution,
  PaperExportScope,
  PaperExportSlotStyleName,
  PaperExportStyleName,
  PaperExportSurface,
  PaperOverrideSurface,
  PaperStyleSurface,
  PaperPresetExportSource,
  PaperPresetName,
  PaperPresetUnsavedChoice,
  PaperSlotStyleName,
  PaperStyleEditSource,
  PaperStyleFieldName,
  ProjectOpenSource,
  ReferenceExactnessClass,
  ReferenceQueryOutcome,
  ReferenceRefusalReason,
  ReferenceTargetKind,
  SettingsSectionName,
  SimulatorPinsClearSource,
  SimulatorPoseReleaseSource,
  SimulatorPullRefusal,
  SimulatorToolOptionSource,
  SimulatorToolSelectSource,
  UpdateCheckResult,
  UpdateDismissScope,
  UpdateFailureReason,
  UpdateFailureStage,
  UpdateInstallKind,
  UpdateTrigger,
  WorkspaceScreen,
} from './events';

export {
  AnalyticsRuntimeProvider,
  createAnalyticsApi,
  track,
  trackAnalyticsError,
  trackCountedUse,
  useAnalytics,
} from './runtime';
export type { AnalyticsApi, AnalyticsErrorContext } from './runtime';
export type { CountedUseEvent } from './countedUses';

export {
  trackCpToolFavorited,
  trackCpToolFavoritesReordered,
  trackFoldToolFavorited,
  trackFoldToolFavoritesReordered,
  trackFoldToolPickerOpened,
} from './trackToolFavorites';
export { trackCommunityLink } from './trackCommunityLink';
export { trackDesignSentToEdit } from './trackSendToEdit';
export {
  trackDiagramPictureCaptured,
  trackDiagramPoseCarried,
  trackDiagramStepShownAs,
  trackDiagramExported,
  trackDiagramPictureExported,
  trackDiagramAnnotationAdded,
  trackDiagramAnnotationBehind,
  trackDiagramAnnotationFlipped,
  trackDiagramAnnotationRecolored,
  trackDiagramTextStyled,
  trackDiagramMarkStyled,
  trackDiagramArrowShaped,
  trackDiagramPicturePosed,
  trackDiagramSimulationResumed,
  trackDiagramSimulationFoldedAgain,
  trackDiagramPictureRemoved,
  trackDiagramSourceOpened,
  trackDiagramReferencesBrowserOpened,
  trackDiagramImportWayChosen,
  trackDiagramStepsPulledFromReferences,
  trackDiagramImportedMarkEdited,
  trackDiagramReferencesMarksLifted,
  trackDiagramPictureUploaded,
  trackDiagramStepAdded,
  trackDiagramTurnAdded,
  trackDiagramStepOpened,
  trackDiagramPageSetupChanged,
  trackDiagramPagesRepacked,
  trackDiagramViewSwitched,
  spreadTracking,
  trackDiagramExampleOpened,
  trackDiagramTutorialOpened,
} from './trackDiagram';
export { trackDiagramEnlargementChanged, trackDiagramStepEnlarged } from './trackDiagramZoom';
export { trackDesktopDownload } from './trackDesktopDownload';
export { trackPaperStyleSettingsOpened } from './trackPaperStyle';
export { trackSpatialSpreadChanged } from './trackSpatialSpread';
export {
  trackFoldChoiceOffered,
  trackFoldLineRetried,
  trackFoldRefused,
  trackFoldSpreadChanged,
  trackFoldStepAdded,
} from './trackFold';
export {
  trackLayerConstraintsDismissed,
  trackLayerConstraintsNeedAttention,
} from './trackLayerOrder';
export { trackHeldFaceChanged } from './trackHeldFace';
export {
  creasePatternLineWidthBucket,
  creasePatternPngScaleName,
  creasePatternSpreadProperties,
  trackCreasePatternExported,
  type CreasePatternSpreadDrawn,
} from './trackCreasePatternExport';
export {
  trackPaperExportDismissed,
  trackPaperExported,
  trackPaperExportFailed,
  trackPaperExportOpened,
  type PaperExportedEvent,
} from './trackPaperExport';
export { trackSymmetryPairChanged, type SymmetryPairAction } from './trackSymmetryPairChanged';
export {
  trackSimulatorAuxLinesChanged,
  trackSimulatorModelPulled,
  trackSimulatorPinnedFoldMoved,
  trackSimulatorPinsCleared,
  trackSimulatorPinsEdited,
  trackSimulatorPoseReleased,
  trackSimulatorPullRefused,
  trackSimulatorSolverRecovered,
  trackSimulatorToolOptionChanged,
  trackSimulatorToolPickerOpened,
  trackSimulatorToolSelected,
} from './trackSimulatorTools';

export { useAppOpenedEvent } from './useAppOpenedEvent';
export { useBpPatternNotFoundEvent } from './useBpPatternNotFoundEvent';
export { useDiagramOutdatedShapeEvent } from './useDiagramOutdatedShapeEvent';
export { useLandingSectionViewedEvents, useLandingViewedEvent } from './useLandingViewedEvent';
export { useWorkspaceViewedEvent } from './useWorkspaceViewedEvent';
export { useSettingsSectionViewedEvent } from './useSettingsSectionViewedEvent';
export {
  useReferencesWaysExploredEvent,
  type ReferencesWaysVisitCard,
} from './useReferencesWaysExploredEvent';
export { useSitePageViewedEvent } from './useSitePageViewedEvent';

export { getBootstrapSharedProperties, initializePostHog } from './bootstrap';
export type { BootstrapOptions, PostHogClientLike, PostHogEnvironment } from './bootstrap';

export { clearStableId, getOrCreateStableId, peekStableId } from './stableId';
export { consumeInternalUserFlag, isInternalUser } from './internalUser';
