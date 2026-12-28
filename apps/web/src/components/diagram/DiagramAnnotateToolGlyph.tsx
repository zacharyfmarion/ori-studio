import type { ReactElement } from 'react';
import { MousePointer2, RotateCw, SplinePointer, Type } from 'lucide-react';
import {
  TURN_OVER_BOX,
  TURN_OVER_HEAD_PATH,
  TURN_OVER_PATH,
  fishtailPushOutline,
  fishtailPushSize,
  polygonPathData,
  starPoints,
} from '../../lib/stepDiagram/stepDiagramGeometry';
import { DIAGRAM_FISHTAIL_PUSH_INK } from '../../lib/stepDiagram/diagramInk';
import {
  ANGLE_BISECTOR,
  EDIT_PATH,
  ENLARGE,
  ENLARGE_FRAME,
  LINE_TOOL,
  SOLID_ARROW,
  type AnnotateTool,
} from '../../diagram/annotate/annotateTools';
import { lineKindOf, type DiagramLineType } from '../../diagram/annotate/lineTypes';
import type { DiagramStarFill } from '../../diagram/annotate/starFill';
import type { DiagramPushShape } from '../../diagram/annotate/pushShape';
import type {
  DiagramAnnotationKind,
  DiagramZoomShape,
} from '../../diagram/document/diagramDocument';
import { FoldKindMark } from '../fold/FoldKindMark';

const SIZE = 20;

/** Each line type's dash in a glyph, as its line glyph draws it: none for a solid line. */
const LINE_DASH: Readonly<Record<DiagramLineType, string | undefined>> = {
  valley: '3.2 2.2',
  mountain: '4 1.6 0.8 1.6',
  hidden: '0.9 1.9',
  solid: undefined,
};

/** The shaft every fold arrow's icon shares: a 60° arc, left to right. */
const ARC = 'M3 14 A10.5 10.5 0 0 1 15.2 8.4';

/** Each push shape's icon, 15 long, pointing right: Lang's fishtail, and the straight arrow every push was before it. */
const PUSH_ICON: Readonly<Record<DiagramPushShape, string>> = {
  fishtail: polygonPathData(
    fishtailPushOutline(
      { x: 2.5, y: 10 },
      { x: 17.5, y: 10 },
      fishtailPushSize(15 / DIAGRAM_FISHTAIL_PUSH_INK.length)
    ) ?? []
  ),
  straight: 'M2.5 7.5 L10 7.5 L10 4 L17.5 10 L10 16 L10 12.5 L2.5 12.5 L5 10 Z',
};

/** One stroke, in the rail's ink or a colour of its own, for an icon drawn here. */
function Glyph({ children, color }: { children: React.ReactNode; color?: string }) {
  return (
    <svg
      width={SIZE}
      height={SIZE}
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      fill="none"
      stroke={color ?? 'currentColor'}
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

/**
 * Each Annotate tool's icon: Select's and Edit Path's are the app's own; the
 * Line tool's is a line in the type it draws in now; every other tool's is
 * the mark it draws ({@link DiagramAnnotationGlyph}).
 */
export function DiagramAnnotateToolGlyph({
  tool,
  lineType,
  starFill = 'black',
  pushShape = 'fishtail',
}: {
  tool: AnnotateTool;
  /** The type the Line tool draws in. */
  lineType: DiagramLineType;
  /** The fill the Star tool lays (Revision 3): its icon is the star it lays, as the Line tool's is its line. */
  starFill?: DiagramStarFill;
  /** The shape the Push Arrow tool draws in: its icon is the push it lays. */
  pushShape?: DiagramPushShape;
}): ReactElement {
  if (tool === null) return <MousePointer2 size={17} aria-hidden="true" />;
  if (tool === EDIT_PATH) return <SplinePointer size={17} aria-hidden="true" />;
  if (tool === ANGLE_BISECTOR) {
    // Two arms, and the line halving them in the type it draws in.
    return (
      <Glyph>
        <path d="M3 16.5 L17.5 16.5 M3 16.5 L14 4.5" strokeWidth={1} />
        <path d="M3 16.5 L16.7 10.5" strokeDasharray={LINE_DASH[lineType]} strokeLinecap="butt" />
      </Glyph>
    );
  }
  if (tool === SOLID_ARROW) return <SolidArrowGlyph />;
  if (tool === ENLARGE) return <EnlargeGlyph shape="circle" />;
  if (tool === ENLARGE_FRAME) return <EnlargeGlyph shape="rounded" />;
  if (tool === 'star') return <StarGlyph fill={starFill} />;
  if (tool === 'push-arrow') return <PushShapeGlyph shape={pushShape} />;
  return <DiagramAnnotationGlyph kind={tool === LINE_TOOL ? lineKindOf(lineType) : tool} />;
}

/** A star's corners in a glyph, one point up: the regular star the mark draws (`starPoints`). */
const STAR_GLYPH_PATH = polygonPathData(starPoints({ x: 10, y: 10.6 }, 8.4, 0));

/**
 * A star's icon (Revision 3): filled, or an outline — the Star tool's in the
 * fill it lays, the rail's Fill's two options, and the list's for a star in
 * its own fill. Mitred, as the mark's outline is.
 */
export function StarGlyph({ fill }: { fill: DiagramStarFill }): ReactElement {
  return (
    <Glyph>
      <path
        d={STAR_GLYPH_PATH}
        fill={fill === 'black' ? 'currentColor' : 'none'}
        strokeWidth={fill === 'black' ? 1 : 1.25}
        strokeLinejoin="miter"
        data-glyph-fill={fill}
      />
    </Glyph>
  );
}

/**
 * A push arrow's icon, in its shape: Lang's fishtail, its tail's points
 * bevelled at this size, or the straight arrow. The Push Arrow tool's in the
 * shape it lays, the tool hint’s Shape's and the Layers row's two options,
 * and the list's for a push in its own shape.
 */
export function PushShapeGlyph({ shape }: { shape: DiagramPushShape }): ReactElement {
  return (
    <Glyph>
      <path d={PUSH_ICON[shape]} strokeLinejoin="miter" data-glyph-shape={shape} />
    </Glyph>
  );
}

/**
 * An enlarge area's icon (Revision 2), in the shape it is drawn: a circle —
 * Enlarge's — or a rounded rectangle — Enlarge in Frame's, and the list's for
 * any area — its corners pushed outward: what a later step shows larger. Not
 * a ring with an arrow off it, which reads as ♂, nor Close-Up's two rings.
 */
export function EnlargeGlyph({ shape }: { shape: DiagramZoomShape }): ReactElement {
  return (
    <Glyph>
      {shape === 'circle' ? (
        <circle cx={10} cy={10} r={5.2} />
      ) : (
        <rect x={5.5} y={5.5} width={9} height={9} rx={2} />
      )}
      <path d="M4.2 4.2 L2 2 M15.8 4.2 L18 2 M15.8 15.8 L18 18 M4.2 15.8 L2 18" />
    </Glyph>
  );
}

/**
 * A solid arrow's icon (15d): the push arrow's straight outline with its tail
 * cut square, filled — the Solid Arrow tool's, and the list's for one.
 */
export function SolidArrowGlyph(): ReactElement {
  return (
    <Glyph>
      <path
        d="M2.5 7.5 L10 7.5 L10 4 L17.5 10 L10 16 L10 12.5 L2.5 12.5 Z"
        fill="currentColor"
        strokeLinejoin="miter"
      />
    </Glyph>
  );
}

/**
 * Each kind's icon: the mark, small — the rail's tools and the Step pane's
 * list both show it. The fold, push and white arrows are the arrows
 * themselves, the repeat arrow the Fold workspace's repeat glyph; the lines
 * are their dash; the circle its ring; the right angle
 * its ∟ and square inside the two lines it marks; equal divisions the
 * template's |\|\| symbol; the callout its line and box; the star, the oval,
 * the rectangle and the x-ray the marks they draw, the eye an eye from the front, the shade an area toned; Rotate and Label are the app's own icons for
 * those verbs. Every kind
 * has one: the return type makes a kind left out a compile error, not a
 * blank button.
 *
 * `color` is a mark's own colour: a solid line's glyph is drawn in it — a label's too (17b), and a shade's
 * area filled with it — so the Layers list tells one line from the next (17a). None is the icon's ink.
 */
export function DiagramAnnotationGlyph({
  kind,
  color,
  fill,
  pushShape,
}: {
  kind: DiagramAnnotationKind;
  color?: string;
  /** A star's own fill (Revision 3); unsaid, an outline, as a star with none is. */
  fill?: DiagramStarFill;
  /** A push arrow's own shape; unsaid, straight, as a push with no look is. */
  pushShape?: DiagramPushShape;
}): ReactElement {
  switch (kind) {
    case 'valley-arrow':
      return (
        <Glyph>
          <path d={ARC} />
          <path d="M17.6 9.6 L12.4 10.6 L14.4 5.6 Z" fill="currentColor" strokeWidth={1} />
        </Glyph>
      );
    case 'mountain-arrow':
      return (
        <Glyph>
          <path d={ARC} />
          <path d="M16.6 9.4 L12.4 4.6 L13.4 7.6" strokeLinejoin="miter" />
        </Glyph>
      );
    case 'fold-unfold-arrow':
      // One arc, a head at each end: there and back (Zach, 2026-10-18).
      return (
        <Glyph>
          <path d="M4.2 12.6 C5.8 5.5 14.2 5.5 15.8 12.6" />
          <path d="M15.8 12.6 L12.8 11.3 M15.8 12.6 L16.1 9.35" />
          <path d="M4.2 12.6 L7.2 11.3 M4.2 12.6 L3.9 9.35" />
        </Glyph>
      );
    case 'pleat-arrow':
      // A lightning bolt with one Z — `pleatBolt` at this size — and a valley arrow's head.
      return (
        <Glyph>
          <path d="M2.5 14.5 L9.8 8.4 L10.3 12.3 L14.3 9" strokeLinejoin="miter" />
          <path d="M17.6 6.2 L14.1 10.6 L12 6.8 Z" fill="currentColor" strokeWidth={1} />
        </Glyph>
      );
    case 'push-arrow':
      return <PushShapeGlyph shape={pushShape ?? 'straight'} />;
    case 'repeat-arrow':
      // The Fold workspace's repeat glyph, one concept with one icon, at this rail's weight (1.5 at 20 px).
      return <FoldKindMark kind="repeat" size={SIZE} strokeWidth={1.8} />;
    case 'white-arrow':
      // Hollow, curving up into a straight-backed head from a pointed tail: a new one's look.
      return (
        <Glyph>
          <path
            d="M17.8 7.1 L13.3 12.5 L12.9 10 C9 10 5 11.5 2.7 15.5 C3.3 10.5 7 6.4 12.3 5.6 L11.9 3 Z"
            strokeLinejoin="miter"
            strokeMiterlimit={1.5}
          />
        </Glyph>
      );
    case 'turn-over': {
      const scale = 17 / TURN_OVER_BOX.width;
      return (
        <Glyph>
          <g
            transform={`translate(${(SIZE - TURN_OVER_BOX.width * scale) / 2} ${(SIZE - TURN_OVER_BOX.height * scale) / 2}) scale(${scale})`}
          >
            <path d={TURN_OVER_PATH} strokeWidth={1.5 / scale} />
            <path d={TURN_OVER_HEAD_PATH} fill="currentColor" stroke="none" />
          </g>
        </Glyph>
      );
    }
    case 'rotate':
      return <RotateCw size={17} aria-hidden="true" />;
    case 'valley-line':
      return (
        <Glyph>
          <path d="M3 17 L17 3" strokeDasharray="3.2 2.2" strokeLinecap="butt" />
        </Glyph>
      );
    case 'mountain-line':
      return (
        <Glyph>
          <path d="M3 17 L17 3" strokeDasharray="4 1.6 0.8 1.6" strokeLinecap="butt" />
        </Glyph>
      );
    case 'hidden-line':
    case 'uncreased-line':
      return (
        <Glyph>
          <path d="M3 17 L17 3" strokeDasharray="0.9 1.9" strokeLinecap="butt" />
        </Glyph>
      );
    case 'solid-line':
      // A plain stroke, round at its ends as the line is (17a), in the line's colour when it has one.
      return (
        <Glyph color={color}>
          <path d="M3 17 L17 3" />
        </Glyph>
      );
    case 'label':
      // In the label's colour when it has one (17b), as a solid line's glyph is.
      return <Type size={17} color={color} aria-hidden="true" />;
    case 'circle':
      // The ring, round the point it marks.
      return (
        <Glyph>
          <circle cx={10} cy={10} r={6.5} />
          <circle cx={10} cy={10} r={1.3} fill="currentColor" stroke="none" />
        </Glyph>
      );
    case 'right-angle':
      // Two lines meeting square, in a hairline, and the mark set into their
      // corner (RA7): its ∟ and the square in the ∟'s corner, clear of them.
      return (
        <Glyph>
          <path d="M3 2.5 L3 17 L17.5 17" strokeWidth={1} data-glyph-part="lines" />
          <path
            d="M6.5 3.5 L6.5 13.5 L16.5 13.5 M11 13.5 L11 9 L6.5 9"
            strokeLinecap="butt"
            strokeLinejoin="miter"
            data-glyph-part="mark"
          />
        </Glyph>
      );
    case 'angle-mark':
      // Two arms, an arc across them, a tick across each half.
      return (
        <Glyph>
          <path d="M3 16.5 L17.5 16.5 M3 16.5 L14 4.5" strokeWidth={1} />
          <path d="M12 16.5 A9 9 0 0 0 9.1 9.9" />
          <path
            d="M10.4 14.9 L13.2 14.4 M9.2 12.1 L11.5 10.5"
            strokeWidth={1.1}
            strokeLinecap="butt"
          />
        </Glyph>
      );
    case 'divisions':
      // The template's |\|\| symbol (Revision 2): a line cut in two by three
      // dividers straddling it, a tick leaning across each part, 20° off
      // square as a backslash does.
      return (
        <Glyph>
          <path d="M3 10 L17 10" strokeWidth={1} data-glyph-part="line" />
          <path
            d="M3 5.5 L3 14.5 M10 5.5 L10 14.5 M17 5.5 L17 14.5"
            strokeLinecap="butt"
            data-glyph-part="dividers"
          />
          <path
            d="M5.63 7.6 L7.37 12.4 M12.63 7.6 L14.37 12.4"
            strokeLinecap="butt"
            data-glyph-part="ticks"
          />
        </Glyph>
      );
    case 'callout':
      // A line from the point it marks up to a box of words: two lines of text in it.
      return (
        <Glyph>
          <circle cx={4} cy={16.5} r={1.3} fill="currentColor" stroke="none" />
          <path d="M4 16.5 L8.5 11.5" />
          <rect x={7.5} y={3.5} width={10} height={8} strokeLinejoin="miter" />
          <path d="M10 6.5 H15 M10 8.75 H13.5" strokeWidth={1.1} />
        </Glyph>
      );
    case 'close-up':
      // A ring round an area, and a larger one beside it, joined rim to rim.
      return (
        <Glyph>
          <circle cx={4.6} cy={15.4} r={2.4} />
          <path d="M6.3 13.7 L9.1 10.9" />
          <circle cx={13} cy={7} r={5.5} />
        </Glyph>
      );
    case 'zoom':
      return <EnlargeGlyph shape="rounded" />;
    case 'star':
      return <StarGlyph fill={fill ?? 'white'} />;
    case 'eye':
      return <EyeGlyph />;
    case 'oval':
      // Upright, about three quarters as wide as it is high, as the turtle's ovals are (Revision 3).
      return (
        <Glyph>
          <ellipse cx={10} cy={10} rx={5.6} ry={7.6} />
        </Glyph>
      );
    case 'rectangle':
      // Its corners square, as the mark's are (R3-11b A): not Enlarge in Frame's rounded ones.
      return (
        <Glyph>
          <rect x={3} y={5} width={14} height={10} strokeLinejoin="miter" />
        </Glyph>
      );
    case 'shade':
      // An area's corners, toned: in its own colour where it has one (the Layers row), else the icon's ink, light.
      return (
        <Glyph>
          <path
            d="M3 15.5 L9.5 3.5 L17 8.5 L13 16.5 Z"
            fill={color ?? 'currentColor'}
            fillOpacity={color ? 1 : 0.4}
            strokeWidth={1.25}
          />
        </Glyph>
      );
    case 'x-ray':
      return (
        <Glyph>
          <circle cx={10} cy={10} r={8.5} strokeWidth={1.3} />
          <circle cx={10} cy={10} r={6.8} strokeWidth={0.65} />
          <g fill="currentColor" stroke="none" data-glyph-part="radiation">
            <circle cx={10} cy={10} r={1.1} />
            <path d="M4.8 10 A5.2 5.2 0 0 1 7.4 5.497 L9.1 8.441 A1.8 1.8 0 0 0 8.2 10 Z" />
            <path d="M12.6 5.497 A5.2 5.2 0 0 1 15.2 10 L11.8 10 A1.8 1.8 0 0 0 10.9 8.441 Z" />
            <path d="M12.6 14.503 A5.2 5.2 0 0 1 7.4 14.503 L9.1 11.559 A1.8 1.8 0 0 0 10.9 11.559 Z" />
          </g>
        </Glyph>
      );
  }
}

/**
 * The eye's icon: the Eye tool's and the list's. An eye from the front, as the
 * common eye icon draws it (Zach's reference, 2026-12-17): almond lids,
 * pointed at the corners, an iris ring that meets them top and bottom, and a
 * solid pupil with a highlight bitten out of its upper left. Not the mark's
 * profile, which at this size read as an angle's measure.
 */
export function EyeGlyph(): ReactElement {
  return (
    <Glyph>
      <g strokeWidth={1.25}>
        <path
          d="M2 10 Q10 1.5 18 10 Q10 18.5 2 10 Z"
          strokeLinejoin="miter"
          data-glyph-part="lids"
        />
        <circle cx={10} cy={10} r={3.6} data-glyph-part="iris" />
      </g>
      <path
        d="M9.516 8.163 A1.9 1.9 0 1 1 8.217 9.344 A0.9 0.9 0 1 0 9.516 8.163 Z"
        fill="currentColor"
        stroke="none"
        data-glyph-part="pupil"
      />
    </Glyph>
  );
}
