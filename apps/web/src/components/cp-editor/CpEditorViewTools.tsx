import { useTranslation } from 'react-i18next';
import { useCpEditor, useCpEditorController } from '../../cp-editor/CpEditorContext';
import { normalizeOrieditaGridSize } from '../../lib/creasePatternViewport';
import { Button } from '../ui/Button';
import { NumberField } from '../ui/NumberField';
import styles from './CpEditorViewTools.module.css';

/** The title bar's view tools, for the pattern of the editor it is in: its grid, and whether a point is drawn on what is near it. */
export function CpEditorViewTools({ disabled }: { disabled: boolean }) {
  const { t } = useTranslation();
  const { setGridSize, setViewOption } = useCpEditorController();
  const { gridVisible, snapToGrid, snapToVertices, snapToLines } = useCpEditor(
    (state) => state.viewOptions
  );
  const gridSize = useCpEditor(
    ({ document }) => document?.document.crease_pattern.grid.grid_size ?? null
  );
  const snapping = snapToGrid || snapToVertices || snapToLines;
  const sizeLabel = t('panels:cpViewControls.gridSize', 'Grid size');
  return (
    <div className={styles.tools}>
      <Button
        size="sm"
        variant="secondary"
        aria-pressed={gridVisible}
        isActive={gridVisible}
        disabled={disabled}
        onClick={() => setViewOption('gridVisible', !gridVisible)}
      >
        {t('panels:cpViewControls.grid', 'Grid')}
      </Button>
      <div className={styles.size}>
        <span className={styles.label} aria-hidden="true">
          {sizeLabel}
        </span>
        <NumberField
          label={sizeLabel}
          value={gridSize === null ? null : normalizeOrieditaGridSize(gridSize)}
          min={1}
          normalize={normalizeOrieditaGridSize}
          disabled={disabled}
          onCommit={(size) => void setGridSize(size)}
        />
      </div>
      <Button
        size="sm"
        variant="secondary"
        aria-pressed={snapping}
        isActive={snapping}
        disabled={disabled}
        onClick={() => {
          setViewOption('snapToGrid', !snapping);
          setViewOption('snapToVertices', !snapping);
          setViewOption('snapToLines', !snapping);
        }}
      >
        {t('panels:cpViewControls.snapping', 'Snapping')}
      </Button>
    </div>
  );
}
