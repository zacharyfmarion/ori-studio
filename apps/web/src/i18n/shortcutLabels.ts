import type { TFunction } from 'i18next';
import {
  FOLD_WITH_LAYER_ORDER_SHORTCUT_ID,
  type ShortcutDefinition,
  type ShortcutScope,
} from '../keyboard/shortcuts';
import { foldModelVerbLabel, foldToolLabel, lineModeLabel } from '../fold/tools/foldToolCatalog';
import { foldWithLayerOrderLabel } from '../cp-workspace/folded/selectionFoldActions';
import { cpActionLabelById } from './cpVocab';

/**
 * Translations for the Settings → Shortcuts list. Action labels reuse the already-translated
 * menu keys (menu shortcuts), the cpVocab tool labels (crease-pattern shortcuts), or literal
 * keys (viewport). Categories and scopes get their own literal keys.
 */

export function shortcutActionLabel(t: TFunction, definition: ShortcutDefinition): string {
  // In the crease-pattern tools' space, but no tool: the selection toolbar's button's own words.
  if (definition.id === FOLD_WITH_LAYER_ORDER_SHORTCUT_ID) return foldWithLayerOrderLabel(t);
  if (definition.target === 'cp-action') {
    return cpActionLabelById(t, definition.id);
  }
  if (definition.target === 'menu') {
    // Menu shortcut ids match the menu action ids, whose translations already exist.
    return t(`menu:${definition.id}`, definition.label);
  }
  switch (definition.id) {
    case 'viewport.zoomIn':
      return t('tools:viewport.zoomIn', 'Zoom In');
    case 'viewport.zoomOut':
      return t('tools:viewport.zoomOut', 'Zoom Out');
    case 'viewport.fit':
      return t('dialogs:settings.shortcuts.viewportFit', 'Fit To View');
    case 'viewport.actualSize':
      return t('dialogs:settings.shortcuts.viewportActualSize', 'Actual Size');
    case 'viewport.contextMenu':
      return t('tools:viewport.contextMenu', 'Open Context Menu');
    // The simulator verbs, which until now fell through to the English label
    // below because the shortcut list was their only reader. The simulator's
    // context menu is built from these same definitions, so they are now the
    // wording on a menu row rather than a line in a settings table.
    case 'simulator.playPause':
      return t('tools:simulator.playPause', 'Play / Pause Fold');
    case 'simulator.foldForward':
      return t('tools:simulator.foldForward', 'Fold Forward');
    case 'simulator.foldBackward':
      return t('tools:simulator.foldBackward', 'Fold Backward');
    case 'simulator.foldEnd':
      return t('tools:simulator.foldEnd', 'Jump To Folded');
    case 'simulator.foldStart':
      return t('tools:simulator.foldStart', 'Jump To Flat');
    case 'simulator.replay':
      return t('tools:simulator.replay', 'Restart Simulation');
    case 'simulator.resetView':
      return t('tools:simulator.resetView', 'Reset Simulator View');
    case 'simulator.toggleFaces':
      return t('tools:simulator.toggleFaces', 'Faces');
    case 'simulator.toggleCreases':
      return t('tools:simulator.toggleCreases', 'Crease lines');
    case 'simulator.toggleLighting':
      return t('tools:simulator.toggleLighting', 'Lighting');
    // The rail's own buttons' wording, so the shortcut list names the verb the
    // button does.
    case 'simulator.exportView':
      return t('panels:simulatorExport.trigger', 'Export view…');
    case 'simulator.setUpright':
      return t('panels:simulator.setUpright', 'Set upright');
    case 'simulator.tool.orbit':
      return t('tools:simulator.toolOrbit', 'Orbit Tool');
    case 'simulator.tool.pin':
      return t('tools:simulator.toolPin', 'Pin Tool');
    case 'simulator.tool.pull':
      return t('tools:simulator.toolPull', 'Pull Tool');
    case 'simulator.tool.exit':
      return t('tools:simulator.toolExit', 'Exit Tool');
    case 'simulator.pins.clear':
      return t('tools:simulator.clearPins', 'Clear Pins');
    case 'simulator.pins.throughLayers':
      return t('tools:simulator.pinThroughLayers', 'Pin Through All Layers');
    case 'simulator.pull.springBack':
      return t('tools:simulator.springBack', 'Spring Back');
    case 'references.nextStep':
      return t('tools:references.nextStep', 'Next Step');
    case 'references.previousStep':
      return t('tools:references.previousStep', 'Previous Step');
    case 'references.nextCandidate':
      return t('tools:references.nextCandidate', 'Next Candidate');
    case 'references.previousCandidate':
      return t('tools:references.previousCandidate', 'Previous Candidate');
    case 'references.nextWay':
      return t('tools:references.nextWay', 'Next Way');
    case 'references.previousWay':
      return t('tools:references.previousWay', 'Previous Way');
    case 'references.recompute':
      return t('tools:references.recompute', 'Recompute References');
    case 'references.toggleLandmarksFirst':
      return t('tools:references.toggleLandmarksFirst', 'Landmarks First');
    case 'references.resetView':
      return t('tools:references.resetView', 'Reset References View');
    case 'references.zoomIn':
      return t('tools:references.zoomIn', 'Zoom In References');
    case 'references.zoomOut':
      return t('tools:references.zoomOut', 'Zoom Out References');
    case 'references.playFold':
      return t('tools:references.playFold', 'Play Fold');
    case 'references.exportStep':
      return t('tools:references.exportStep', 'Export step…');
    case 'references.exportAllSteps':
      return t('tools:references.exportAllSteps', 'Export all steps…');
    case 'references.exportStepSvg':
      return t('tools:references.exportStepSvg', 'Export step as SVG…');
    case 'references.exportStepPng':
      return t('tools:references.exportStepPng', 'Export step as PNG…');
    case 'diagram.previousStep':
      return t('tools:diagram.previousStep', 'Previous Step');
    case 'diagram.nextStep':
      return t('tools:diagram.nextStep', 'Next Step');
    case 'diagram.firstStep':
      return t('tools:diagram.firstStep', 'First Step');
    case 'diagram.lastStep':
      return t('tools:diagram.lastStep', 'Last Step');
    case 'diagram.openStep':
      return t('tools:diagram.openStep', 'Open Step');
    case 'diagram.moveStepEarlier':
      return t('tools:diagram.moveStepEarlier', 'Move Step Earlier');
    case 'diagram.moveStepLater':
      return t('tools:diagram.moveStepLater', 'Move Step Later');
    case 'diagram.extendSelectionEarlier':
      return t('tools:diagram.extendSelectionEarlier', 'Extend Selection Earlier');
    case 'diagram.extendSelectionLater':
      return t('tools:diagram.extendSelectionLater', 'Extend Selection Later');
    case 'diagram.toolEditPath':
      return t('tools:diagram.toolEditPath', 'Edit Path');
    case 'diagram.toolValleyArrow':
      return t('tools:diagram.toolValleyArrow', 'Valley Fold Arrow');
    case 'diagram.toolMountainArrow':
      return t('tools:diagram.toolMountainArrow', 'Mountain Fold Arrow');
    case 'diagram.toolFoldUnfoldArrow':
      return t('tools:diagram.toolFoldUnfoldArrow', 'Fold and Unfold Arrow');
    case 'diagram.toolPleatArrow':
      return t('tools:diagram.toolPleatArrow', 'Pleat Arrow');
    case 'diagram.toolPushArrow':
      return t('tools:diagram.toolPushArrow', 'Push Arrow');
    case 'diagram.toolSolidArrow':
      return t('tools:diagram.toolSolidArrow', 'Solid Arrow');
    case 'diagram.toolRepeatArrow':
      return t('tools:diagram.toolRepeatArrow', 'Repeat Arrow');
    case 'diagram.toolWhiteArrow':
      return t('tools:diagram.toolWhiteArrow', 'White Arrow');
    case 'diagram.toolValleyLine':
      return t('tools:diagram.toolValleyLine', 'Valley Line');
    case 'diagram.toolMountainLine':
      return t('tools:diagram.toolMountainLine', 'Mountain Line');
    case 'diagram.toolHiddenLine':
      return t('tools:diagram.toolHiddenLine', 'Hidden Line');
    case 'diagram.toolSolidLine':
      return t('tools:diagram.toolSolidLine', 'Solid Line');
    case 'diagram.toolLabel':
      return t('tools:diagram.toolLabel', 'Label');
    case 'diagram.toolCircle':
      return t('tools:diagram.toolCircle', 'Circle');
    case 'diagram.toolStar':
      return t('tools:diagram.toolStar', 'Star');
    case 'diagram.toolEye':
      return t('tools:diagram.toolEye', 'Eye');
    case 'diagram.toolOval':
      return t('tools:diagram.toolOval', 'Oval');
    case 'diagram.toolRectangle':
      return t('tools:diagram.toolRectangle', 'Rectangle');
    case 'diagram.toolShade':
      return t('tools:diagram.toolShade', 'Shade');
    case 'diagram.toolRightAngle':
      return t('tools:diagram.toolRightAngle', 'Right Angle');
    case 'diagram.toolCallout':
      return t('tools:diagram.toolCallout', 'Callout');
    case 'diagram.toolAngleBisector':
      return t('tools:diagram.toolAngleBisector', 'Angle Bisector');
    case 'diagram.toolDivisions':
      return t('tools:diagram.toolDivisions', 'Equal Divisions');
    case 'diagram.toolCloseUp':
      return t('tools:diagram.toolCloseUp', 'Close-Up');
    case 'diagram.toolEnlarge':
      return t('tools:diagram.toolEnlarge', 'Enlarge');
    case 'diagram.toolEnlargeFrame':
      return t('tools:diagram.toolEnlargeFrame', 'Enlarge in Frame');
    case 'diagram.toolXRay':
      return t('tools:diagram.toolXRay', 'X-Ray');
    case 'diagram.flipArc':
      return t('tools:diagram.flipArc', 'Flip Arc');
    case 'diagram.nudgeNodeLeft':
      return t('tools:diagram.nudgeNodeLeft', 'Nudge Node Left');
    case 'diagram.nudgeNodeRight':
      return t('tools:diagram.nudgeNodeRight', 'Nudge Node Right');
    case 'diagram.nudgeNodeUp':
      return t('tools:diagram.nudgeNodeUp', 'Nudge Node Up');
    case 'diagram.nudgeNodeDown':
      return t('tools:diagram.nudgeNodeDown', 'Nudge Node Down');
    case 'diagram.nudgeNodeLeftLarge':
      return t('tools:diagram.nudgeNodeLeftLarge', 'Nudge Node Left (Large)');
    case 'diagram.nudgeNodeRightLarge':
      return t('tools:diagram.nudgeNodeRightLarge', 'Nudge Node Right (Large)');
    case 'diagram.nudgeNodeUpLarge':
      return t('tools:diagram.nudgeNodeUpLarge', 'Nudge Node Up (Large)');
    case 'diagram.nudgeNodeDownLarge':
      return t('tools:diagram.nudgeNodeDownLarge', 'Nudge Node Down (Large)');
    // The Fold workspace's steps and branches.
    case 'fold.previousStep':
      return t('tools:fold.keys.previousStep', 'Previous Step');
    case 'fold.nextStep':
      return t('tools:fold.keys.nextStep', 'Next Step');
    case 'fold.previousBranch':
      return t('tools:fold.keys.previousBranch', 'Previous Branch');
    case 'fold.nextBranch':
      return t('tools:fold.keys.nextBranch', 'Next Branch');
    // The Fold canvas's tools, in the words the rail names them by.
    case 'fold.toolValley':
      return foldToolLabel(t, 'valley');
    case 'fold.toolMountain':
      return foldToolLabel(t, 'mountain');
    case 'fold.toolPrecrease':
      return foldToolLabel(t, 'precrease');
    case 'fold.toolInsideReverse':
      return foldToolLabel(t, 'inside-reverse');
    case 'fold.toolCrimp':
      return foldToolLabel(t, 'crimp');
    case 'fold.toolPleat':
      return foldToolLabel(t, 'pleat');
    // The vertex folds.
    case 'fold.toolSquash':
      return foldToolLabel(t, 'squash');
    case 'fold.toolPetal':
      return foldToolLabel(t, 'petal');
    case 'fold.toolRabbitEar':
      return foldToolLabel(t, 'rabbit-ear');
    case 'fold.toolSwivel':
      return foldToolLabel(t, 'swivel');
    case 'fold.toolDivideLine':
      return foldToolLabel(t, 'divide-line');
    case 'fold.toolOpenSink':
      return foldToolLabel(t, 'open-sink');
    case 'fold.toolClosedSink':
      return foldToolLabel(t, 'closed-sink');
    case 'fold.toolUnsink':
      return foldToolLabel(t, 'unsink');
    case 'fold.turnOver':
      return foldModelVerbLabel(t, 'turn-over');
    case 'fold.rotate':
      return foldToolLabel(t, 'rotate');
    case 'fold.toolAdjustOrder':
      return foldToolLabel(t, 'adjust-order');
    case 'fold.toolCollapse':
      return foldToolLabel(t, 'collapse');
    case 'fold.toolUnfoldTo':
      return foldToolLabel(t, 'unfold-to');
    case 'fold.toolRepeat':
      return foldToolLabel(t, 'repeat');
    case 'fold.lineAxiom1':
      return lineModeLabel(t, 'axiom-1');
    case 'fold.lineAxiom2':
      return lineModeLabel(t, 'axiom-2');
    case 'fold.lineAxiom3':
      return lineModeLabel(t, 'axiom-3');
    case 'fold.lineAxiom4':
      return lineModeLabel(t, 'axiom-4');
    case 'fold.lineAxiom5':
      return lineModeLabel(t, 'axiom-5');
    case 'fold.lineAxiom6':
      return lineModeLabel(t, 'axiom-6');
    case 'fold.lineAxiom7':
      return lineModeLabel(t, 'axiom-7');
    case 'fold.lineFree':
      return lineModeLabel(t, 'free');
    case 'fold.lineCrease':
      return lineModeLabel(t, 'crease');
    case 'fold.swapSide':
      return t('tools:fold.key.swapSide', 'Swap moving side');
    case 'fold.cycleExtent':
      return t('tools:fold.key.cycleExtent', 'Next precrease extent');
    case 'fold.previousCandidate':
      return t('tools:fold.key.previousRoot', 'Previous root');
    case 'fold.nextCandidate':
      return t('tools:fold.key.nextRoot', 'Next root');
    case 'fold.commit':
      return t('tools:fold.key.commit', 'Commit fold');
    // The folded pane's 3D views.
    case 'fold.topView':
      return t('tools:fold.keys.topView', 'Top View');
    case 'fold.resetView':
      return t('tools:fold.keys.resetView', 'Reset 3D View');
    case 'fold.facePaper':
      return t('tools:fold.keys.facePaper', 'Face This Paper');
    // The 3D Rotate window's button, in Edit's words.
    case 'fold.setUpright':
      return t('panels:simulator.setUpright', 'Set upright');
    // The Pages view's placement keys.
    case 'diagram.nudgePlacementLeft':
      return t('tools:diagram.nudgePlacementLeft', 'Nudge Placement Left');
    case 'diagram.nudgePlacementRight':
      return t('tools:diagram.nudgePlacementRight', 'Nudge Placement Right');
    case 'diagram.nudgePlacementUp':
      return t('tools:diagram.nudgePlacementUp', 'Nudge Placement Up');
    case 'diagram.nudgePlacementDown':
      return t('tools:diagram.nudgePlacementDown', 'Nudge Placement Down');
    case 'diagram.nudgePlacementLeftLarge':
      return t('tools:diagram.nudgePlacementLeftLarge', 'Nudge Placement Left (Large)');
    case 'diagram.nudgePlacementRightLarge':
      return t('tools:diagram.nudgePlacementRightLarge', 'Nudge Placement Right (Large)');
    case 'diagram.nudgePlacementUpLarge':
      return t('tools:diagram.nudgePlacementUpLarge', 'Nudge Placement Up (Large)');
    case 'diagram.nudgePlacementDownLarge':
      return t('tools:diagram.nudgePlacementDownLarge', 'Nudge Placement Down (Large)');
    case 'diagram.placementUndo':
      return t('tools:diagram.placementUndo', 'Cancel Page Placement');
    default:
      return definition.label;
  }
}

export function shortcutScopeLabel(t: TFunction, scope: ShortcutScope): string {
  switch (scope) {
    case 'global':
      return t('dialogs:settings.shortcuts.scopeGlobal', 'global');
    case 'crease-pattern':
      return t('dialogs:settings.shortcuts.scopeCreasePattern', 'crease-pattern');
    case 'viewport':
      return t('dialogs:settings.shortcuts.scopeViewport', 'viewport');
    case 'references':
      return t('tools:references.scopeLabel', 'references');
    case 'diagram':
      return t('tools:diagram.scopeLabel', 'diagram');
    case 'diagram-path':
      return t('tools:diagram.pathScopeLabel', 'edit path');
    case 'fold':
      return t('tools:fold.scopeLabel', 'fold');
    case 'diagram-place':
      return t('tools:diagram.placeScopeLabel', 'place on page');
    default:
      return scope;
  }
}

/** Category headings used by the shortcut list (menu, viewport, and CP tool groups). */
export function shortcutCategoryLabel(t: TFunction, category: string): string {
  switch (category) {
    case 'File':
      return t('dialogs:settings.shortcuts.categoryFile', 'File');
    case 'Edit':
      return t('dialogs:settings.shortcuts.categoryEdit', 'Edit');
    case 'Design':
      return t('dialogs:settings.shortcuts.categoryDesign', 'Design');
    case 'Crease Pattern':
      return t('dialogs:settings.shortcuts.categoryCreasePattern', 'Crease Pattern');
    case 'Help':
      return t('dialogs:settings.shortcuts.categoryHelp', 'Help');
    case 'Viewport':
      return t('dialogs:settings.shortcuts.categoryViewport', 'Viewport');
    case 'Line Type':
      return t('dialogs:settings.shortcuts.categoryLineType', 'Line Type');
    case 'Select And Edit':
      return t('dialogs:settings.shortcuts.categorySelectAndEdit', 'Select And Edit');
    case 'Draw':
      return t('dialogs:settings.shortcuts.categoryDraw', 'Draw');
    case 'Construct':
      return t('dialogs:settings.shortcuts.categoryConstruct', 'Construct');
    case 'Transform':
      return t('dialogs:settings.shortcuts.categoryTransform', 'Transform');
    case 'Color':
      return t('dialogs:settings.shortcuts.categoryColor', 'Color');
    case 'Annotations':
      return t('dialogs:settings.shortcuts.categoryAnnotations', 'Annotations');
    case 'Generators':
      return t('dialogs:settings.shortcuts.categoryGenerators', 'Generators');
    case 'Measure':
      return t('dialogs:settings.shortcuts.categoryMeasure', 'Measure');
    case 'Check And Fix':
      return t('dialogs:settings.shortcuts.categoryCheckAndFix', 'Check And Fix');
    case 'Fold':
      return t('dialogs:settings.shortcuts.categoryFold', 'Fold');
    case 'References':
      return t('tools:references.categoryLabel', 'References');
    case 'Diagram':
      return t('tools:diagram.categoryLabel', 'Diagram');
    case 'Fold Workspace':
      return t('tools:fold.categoryLabel', 'Fold workspace');
    default:
      return category;
  }
}
