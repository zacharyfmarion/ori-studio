import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../components/ui/Select';

/**
 * A tool option that picks one value from a list: the app's own dropdown on
 * the context panel's label-left / control-right row (`SegmentedToolOption`
 * explains the row).
 *
 * Not a native `<select>`. The desktop build on Linux renders a native
 * select's list as a WebKitGTK popup menu, which closes the moment the mouse
 * button that opened it comes up, and which is not kept on screen, so options
 * near the bottom of the window fall off it. The Radix list is ours: it stays
 * open until a choice or an outside press, and flips and clamps to the window.
 *
 * A `div` rather than a `label`: a label around the trigger would forward a
 * click on its text to a button that already opens on press. The trigger
 * carries its own `aria-label`.
 */
export function SelectToolOption<T extends string>({
  label,
  ariaLabel,
  value,
  options,
  onChange,
}: {
  label: string;
  ariaLabel: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="cp-context-panel__field">
      <span>{label}</span>
      <Select value={value} onValueChange={(next) => onChange(next as T)}>
        <SelectTrigger aria-label={ariaLabel}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
