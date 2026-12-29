// Which lines on simulated paper show, asked of the paper itself.
//
// A line lies on the edge of what hides it as often as not, so its own depth cannot say
// whether it shows. The frame's paper is drawn once beforehand, for the triangle that
// shows at each pixel, and each pixel of a line looks up the paper in front of the line's
// middle: the rule the saved picture works out exactly (`shownSpans`, `shownPaper.ts`).
import { COVER_GLSL, STACKED_GLSL, texture, TRIANGLES_GLSL } from './paperTable.js';
import { NODES_GLSL, VIEW_GLSL } from './viewGlsl.js';

/** Triangles as they lie on the frame, and which the finished fold has on top. */
const PAPER_GLSL = `
${TRIANGLES_GLSL}
${STACKED_GLSL}
// A bit for each two faces, set where the first lies over the second.
uniform highp sampler2D u_over;
uniform int u_overDim;
uniform int u_faces;

struct Paper {
  float triangle;  // counted from 1, 0 for none
  vec3 a;          // its corners: px from the middle of the frame, y up, and their depths
  vec3 b;
  vec3 c;
  float layer;     // its face, counted from 1 and less than 0 where the eye sees it from below; 0 for none
};

const Paper NO_PAPER = Paper(0.0, vec3(0.0), vec3(0.0), vec3(0.0), 0.0);

float turn(vec2 a, vec2 b){
  return a.x * b.y - a.y * b.x;
}

vec3 onFrame(float node){
  vec3 view = toView(nodePosition(int(node + 0.5)));
  return vec3(toNdc(view) * (u_viewport * 0.5), toNdcDepth(view.z));
}

Paper paperOf(float triangle){
  if (triangle < 0.5) return NO_PAPER;
  vec4 nodes = triangleNodes(int(triangle + 0.5) - 1);
  Paper paper = Paper(triangle, onFrame(nodes.x), onFrame(nodes.y), onFrame(nodes.z), nodes.w);
  if (turn(paper.b.xy - paper.a.xy, paper.c.xy - paper.a.xy) < 0.0) paper.layer = -nodes.w;
  return paper;
}

// Whether one layer is drawn over another whatever their depths (\`coveringTriangles\`). The
// fold says nothing of two seen from different sides.
bool liesOver(float over, float under){
  if (over * under <= 0.0) return false;
  // Seen from below, what is on top is the lower of the two.
  int upper = int(abs(over > 0.0 ? over : under) + 0.5) - 1;
  int lower = int(abs(over > 0.0 ? under : over) + 0.5) - 1;
  int bit = upper * u_faces + lower;
  vec4 bits = texelFetch(u_over, ivec2((bit >> 5) % u_overDim, (bit >> 5) / u_overDim), 0);
  bool stacked = ((int(bits[(bit >> 3) & 3] * 255.0 + 0.5) >> (bit & 7)) & 1) == 1;
  return stacked && alreadyStacked(upper, lower);
}
`;

/** Draws a mesh's triangles by number: every vertex is a corner, three to a triangle. */
export const LOOK_VERT = `#version 300 es
precision highp float;
precision highp int;
${VIEW_GLSL}
${NODES_GLSL}
${COVER_GLSL}
out float v_triangle;

void main(){
  int triangle = gl_VertexID / 3;
  vec4 nodes = triangleNodes(triangle);
  vec3 view = toView(nodePosition(int(nodes[gl_VertexID % 3] + 0.5)));
  v_triangle = float(triangle + 1);
  gl_Position = vec4(toNdc(view), toNdcDepth(view.z), 1.0);
  if (coversNothing(nodes.w)) gl_Position = NOWHERE;
}`;

export const LOOK_FRAG = `#version 300 es
precision highp float;
in float v_triangle;
out vec4 seen;

void main(){
  seen = vec4(floor(v_triangle + 0.5), 0.0, 0.0, 1.0);
}`;

/** What the edge program adds, stage by stage, to draw a line only where it shows. */
export const SEEN_LINES = {
  vertex: {
    declares: `
${PAPER_GLSL}
in vec2 a_own;       // the triangles the line lies on, counted from 1; 0 for none

// The first and the last two are the same at every corner.
out vec2 v_own;
out vec4 v_line;     // the line's middle here: px from the middle of the frame, its depth, how far along it
out vec4 v_along;    // its way on the frame, how much deeper it gets per px, its length
out vec4 v_left;     // the paper on the ribbon's + side: see paperOn
out vec4 v_right;    // and on the other

// A triangle's paper on one side of a line: how far along the line its farthest corner there is
// and how far off it, how much deeper it gets per px off it, and its number. 0 where it has none.
vec4 stripOn(float side, Paper paper, vec3 start, vec4 along){
  vec4 strip = vec4(0.0);
  if (paper.triangle < 0.5) return strip;
  vec3 corners[3] = vec3[3](paper.a, paper.b, paper.c);
  // Two of them can be the line's own ends, off it by a rounding error.
  float farthest = max(1e-4, 1e-6 * along.w);
  for (int k = 0; k < 3; k++){
    vec2 to = corners[k].xy - start.xy;
    float x = dot(to, along.xy);
    float off = side * turn(along.xy, to);
    if (off <= farthest) continue;
    farthest = off;
    strip = vec4(x, off, (corners[k].z - start.z - x * along.z) / off, paper.triangle);
  }
  return strip;
}

// How far a triangle's paper reaches off a line, to either side.
float reachOf(Paper paper, vec3 start, vec4 along){
  return max(stripOn(1.0, paper, start, along).y, stripOn(-1.0, paper, start, along).y);
}

// The paper a line has on one side of it: of two, the one on top.
vec4 paperOn(float side, Paper own, Paper other, vec3 start, vec4 along){
  vec4 first = stripOn(side, own, start, along);
  vec4 second = stripOn(side, other, start, along);
  if (second.y == 0.0) return first;
  if (first.y == 0.0) return second;
  if (liesOver(own.layer, other.layer)) return first;
  if (liesOver(other.layer, own.layer)) return second;
  return first.z <= second.z ? first : second;
}
`,
    places: `
  vec3 start = vec3(pxA, depthA);
  v_own = a_own;
  v_line = vec4(pxThis, depth, t * len);
  v_along = vec4(vec3(dirPx, depthB - depthA) / max(len, 0.0001), len);
  Paper own = paperOf(a_own.x);
  Paper other = paperOf(a_own.y);
  // Paper seen edge on says nothing of a line that has wider paper. How wide that is, is as
  // in the saved picture (\`EDGE_ON\`), in a frame 512 px across.
  float edgeOn = min(u_viewport.x, u_viewport.y) / 2048.0;
  bool thin = reachOf(own, start, v_along) < edgeOn;
  bool otherThin = reachOf(other, start, v_along) < edgeOn;
  if (thin && !otherThin) own = NO_PAPER;
  if (otherThin && !thin) other = NO_PAPER;
  v_left = paperOn(1.0, own, other, start, v_along);
  v_right = paperOn(-1.0, own, other, start, v_along);
  // Past the edge of its paper, a line is of the layer that ends there.
  if (v_left.y == 0.0) v_left.w = v_right.w;
  if (v_right.y == 0.0) v_right.w = v_left.w;
  // In front of all paper: what hides it is asked pixel by pixel, and here only lines hide lines.
  depth -= 1.0;
`,
  },
  fragment: {
    declares: `
${VIEW_GLSL}
${NODES_GLSL}
${PAPER_GLSL}
uniform highp sampler2D u_seen;  // the triangle that shows at each pixel, counted from 1; 0 for none
uniform float u_looked;          // 0 where the paper hides nothing, and nothing was looked at
// Where the run of the triangles over each layer starts and ends, then the runs themselves,
// four numbers to a texel. A face seen from above comes before the same face seen from below.
uniform highp sampler2D u_covering;
uniform int u_coveringDim;
in vec2 v_own;
in vec4 v_line;
in vec4 v_along;
in vec4 v_left;
in vec4 v_right;

// How far inside a triangle a point is, in px; less than 0 outside it.
float insideBy(Paper paper, vec2 at){
  vec2 a = paper.a.xy - at;
  vec2 b = paper.b.xy - at;
  vec2 c = paper.c.xy - at;
  vec3 off = vec3(turn(a, b) / distance(a, b), turn(b, c) / distance(b, c), turn(c, a) / distance(c, a));
  if (turn(b - a, c - a) < 0.0) off = -off;
  return min(min(off.x, off.y), off.z);
}

float depthAt(Paper paper, vec2 at){
  vec2 a = paper.a.xy - at;
  vec2 b = paper.b.xy - at;
  vec2 c = paper.c.xy - at;
  vec3 shares = vec3(turn(b, c), turn(c, a), turn(a, b));
  return dot(shares, vec3(paper.a.z, paper.b.z, paper.c.z)) / (shares.x + shares.y + shares.z);
}

float covering(int i){
  return texelFetch(u_covering, ivec2((i >> 2) % u_coveringDim, (i >> 2) / u_coveringDim), 0)[i & 3];
}

// Whether it is the line's own paper, which hides nothing of the line.
bool isOwn(Paper paper){
  return paper.triangle == v_own.x || paper.triangle == v_own.y;
}

// The paper on top of all that lies over a layer at a point, in sight or behind what is;
// or any of it.
Paper topOver(float layer, vec2 at, bool any){
  Paper top = NO_PAPER;
  int run = 4 * (int(abs(layer) + 0.5) - 1) + (layer > 0.0 ? 0 : 2);
  int end = int(covering(run + 1) + 0.5);
  for (int i = int(covering(run) + 0.5); i < end; i++){
    Paper paper = paperOf(covering(i));
    if (isOwn(paper) || insideBy(paper, at) < 0.0 || !liesOver(paper.layer, layer)) continue;
    if (any) return paper;
    if (top.triangle == 0.0 || liesOver(paper.layer, top.layer) ||
      (!liesOver(top.layer, paper.layer) && depthAt(paper, at) < depthAt(top, at))) top = paper;
  }
  return top;
}

// What shows at the four pixels round a point, each triangle once, and their middles.
Paper seen[4];
vec2 pixels[4];

void lookRound(vec2 at){
  ivec2 last = ivec2(u_viewport) - 1;
  ivec2 corner = ivec2(floor(at + 0.5 * u_viewport - 0.5));
  for (int k = 0; k < 4; k++){
    ivec2 pixel = clamp(corner + ivec2(k & 1, k >> 1), ivec2(0), last);
    float triangle = texelFetch(u_seen, pixel, 0).r;
    for (int j = 0; j < k; j++) if (seen[j].triangle == triangle) triangle = 0.0;
    seen[k] = paperOf(triangle);
    pixels[k] = vec2(pixel) + 0.5 - 0.5 * u_viewport;
  }
}

// Whether paper is missing at a pixel for no reason that shows there: other paper does,
// that is not over it.
bool isMissed(Paper paper, Paper other, vec2 pixel){
  if (insideBy(paper, pixel) < 0.0 || liesOver(other.layer, paper.layer)) return false;
  return liesOver(paper.layer, other.layer) || depthAt(paper, pixel) < depthAt(other, pixel);
}

// What is on top at the point itself of paper that shows at one of those pixels: the paper,
// or what lies over it. All of that is gone through only where the paper is missing at
// another of the pixels for no reason that shows there. No paper where that shows itself.
Paper topBeside(Paper paper, vec2 at){
  bool missed = false;
  for (int k = 0; k < 4; k++){
    Paper other = seen[k];
    if (other.triangle == 0.0 || other.layer == paper.layer || isOwn(other)) continue;
    if (insideBy(other, at) >= 0.0 && liesOver(other.layer, paper.layer)) return NO_PAPER;
    missed = missed || isMissed(paper, other, pixels[k]);
  }
  if (!missed) return paper;
  Paper top = topOver(paper.layer, at, false);
  if (top.triangle == 0.0) return paper;
  return top;
}

// Whether other paper hides the line's middle here, looked at a hair to one side of it.
bool hiddenOn(float side, vec4 strip){
  // The middle of a pixel at an end of the line can be past it.
  float x = clamp(v_line.w, 0.0, v_along.w);
  // As far off the line as the saved picture looks at it, in a frame 512 px across; nearer
  // where the paper it lies on narrows to a corner.
  float away = min(u_viewport.x, u_viewport.y) / 10240.0;
  if (strip.y > 0.0) {
    float wide = 1.0;
    if (strip.x > 0.0) wide = min(wide, x / strip.x);
    if (strip.x < v_along.w) wide = min(wide, (v_along.w - x) / (v_along.w - strip.x));
    away = min(away, strip.y * min(0.25, 0.5 * wide));
  }
  vec2 middle = v_line.xy + (x - v_line.w) * v_along.xy;
  vec2 at = middle + side * away * vec2(-v_along.y, v_along.x);
  float depth = v_line.z + (x - v_line.w) * v_along.z + away * strip.z;
  Paper own = paperOf(u_faces > 0 ? strip.w : 0.0);

  // Its own layer is there: nothing is over it.
  bool shows = own.layer == 0.0;
  bool missed = false;
  bool nearer[4];
  lookRound(at);
  for (int k = 0; k < 4; k++){
    nearer[k] = false;
    Paper paper = seen[k];
    if (paper.triangle == 0.0) continue;
    if (paper.layer == own.layer) shows = true;
    else if (own.layer != 0.0) missed = missed || isMissed(own, paper, pixels[k]);
    if (isOwn(paper) || insideBy(paper, at) < 0.0) continue;
    if (liesOver(paper.layer, own.layer)) return true;
    if (liesOver(own.layer, paper.layer)) continue;
    // Past the edge of its paper a line is compared at the line itself, or paper that slopes
    // away from it there would seem to be behind it.
    nearer[k] = depthAt(paper, strip.y > 0.0 ? at : middle) < depth;
    if (nearer[k] && paper.layer == 0.0) return true;
  }
  // What shows a pixel away can be covered here, by what hides the line or does not.
  for (int k = 0; k < 4; k++) {
    if (!nearer[k]) continue;
    Paper top = topBeside(seen[k], at);
    if (top.triangle == 0.0 || liesOver(own.layer, top.layer)) continue;
    if (liesOver(top.layer, own.layer) || depthAt(top, strip.y > 0.0 ? at : middle) < depth) return true;
  }
  // What is over it can itself be behind what shows.
  return (missed || !shows) && topOver(own.layer, at, true).triangle > 0.0;
}
`,
    discards: `
  // A line shows, full width, where its middle does on either side.
  if (u_looked > 0.5 && hiddenOn(1.0, v_left) && hiddenOn(-1.0, v_right)) discard;
`,
  },
};

/**
 * Where the frames of a context are looked at before their lines are drawn: one target for
 * all its meshes, as large as the largest frame yet.
 */
export class SeenPaper {
  /** Holds no buffer: a look by depth alone counts its vertices. */
  readonly vao: WebGLVertexArrayObject;
  private target: {
    framebuffer: WebGLFramebuffer;
    triangles: WebGLTexture;
    depth: WebGLRenderbuffer;
    width: number;
    height: number;
  } | null = null;

  constructor(private readonly gl: WebGL2RenderingContext) {
    const vao = gl.createVertexArray();
    if (!vao) throw new Error('Unable to create a VAO to look at the paper with');
    this.vao = vao;
  }

  /** The triangle that shows at each pixel, for `u_seen`; null before the first look. */
  get triangles(): WebGLTexture | null {
    return this.target?.triangles ?? null;
  }

  /** Make an empty frame current, to draw its paper into by depth. */
  begin(width: number, height: number): void {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fitting(width, height));
    gl.viewport(0, 0, width, height);
    gl.colorMask(true, true, true, true);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.STENCIL_TEST);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
    // The target can be larger than the frame, as the canvas can.
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, 0, width, height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.SCISSOR_TEST);
  }

  dispose(): void {
    this.drop();
    this.gl.deleteVertexArray(this.vao);
  }

  private fitting(width: number, height: number): WebGLFramebuffer {
    const { gl } = this;
    const held = this.target;
    if (held && held.width >= width && held.height >= height) return held.framebuffer;
    const wide = Math.max(width, held?.width ?? 0);
    const high = Math.max(height, held?.height ?? 0);
    this.drop();
    const triangles = texture(gl, () =>
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, wide, high, 0, gl.RED, gl.FLOAT, null)
    );
    const depth = gl.createRenderbuffer();
    const framebuffer = gl.createFramebuffer();
    if (!depth || !framebuffer) throw new Error('Unable to create a target to look at paper in');
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    // Paper in the order of its finished fold is painted through the stencil (`orderedDraw.ts`).
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH24_STENCIL8, wide, high);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, triangles, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, depth);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error('The target to look at paper in is incomplete');
    }
    this.target = { framebuffer, triangles, depth, width: wide, height: high };
    return framebuffer;
  }

  private drop(): void {
    const { gl, target } = this;
    if (!target) return;
    gl.deleteFramebuffer(target.framebuffer);
    gl.deleteTexture(target.triangles);
    gl.deleteRenderbuffer(target.depth);
    this.target = null;
  }
}
