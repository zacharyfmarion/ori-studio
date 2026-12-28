import { forwardRef } from 'react';
import type { LucideProps } from 'lucide-react';

/**
 * A crease pattern being drawn: a square sheet with its creases, and a pencil
 * at its corner. A lucide icon in everything but where it comes from (the same
 * 24 grid, props and stroke), so it goes wherever one does. Its creases are
 * lighter than its outline, which keeps them apart at 16px.
 */
export const DrawPatternIcon = forwardRef<SVGSVGElement, LucideProps>(function DrawPatternIcon(
  { size = 24, color = 'currentColor', strokeWidth = 2, absoluteStrokeWidth, ...props },
  ref
) {
  const width = absoluteStrokeWidth ? (Number(strokeWidth) * 24) / Number(size) : strokeWidth;
  return (
    <svg
      ref={ref}
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      <path d="M11 5H3.5a1.5 1.5 0 0 0-1.5 1.5v14a1.5 1.5 0 0 0 1.5 1.5h14a1.5 1.5 0 0 0 1.5-1.5V13" />
      <g strokeWidth={Number(width) * 0.75}>
        <path d="M2.44 5.44L18.56 21.56" />
        <path d="M2.44 21.56L14.24 9.76" />
        <path d="M10.5 5v17" />
        <path d="M2 13.5h17" />
      </g>
      <path d="M18.375 2.625a2.121 2.121 0 0 1 3 3L17.84 9.16L14.24 9.76L14.84 6.16Z" />
    </svg>
  );
});
