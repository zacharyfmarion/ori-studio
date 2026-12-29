/**
 * The view transform, written once and concatenated into every program.
 *
 * Every shader here used to expand the yaw/pitch products itself, and the face
 * and edge programs each carried their own copy of the perspective divide with
 * a comment asking whoever changed one to change the other. `u_view` arrives
 * already composed by `camera.ts`'s `viewRotation`, so there is no camera
 * trigonometry in GLSL at all and no second statement of the projection.
 *
 * `toView` is a plain matrix multiply because `u_view` is uploaded transposed —
 * GLSL's `mat3` is column-major and `Mat3` is row-major.
 */
export const VIEW_GLSL = `
uniform vec3 u_center;
uniform mat3 u_view;
uniform float u_scale;
uniform vec2 u_viewport;
uniform float u_depthRange;
uniform float u_camDist;
uniform float u_perspectiveDepth;
uniform float u_displacementScale;
// CameraUniforms.principal: where the eye's axis meets the frame, in device px
// from its centre, x right and y down. Zero is the centre.
uniform vec2 u_principal;

vec3 toView(vec3 world){
  return u_view * (world - u_center);
}

// The principal point in NDC, whose y is up.
vec2 principalNdc(){
  return vec2(u_principal.x, -u_principal.y) / (u_viewport * 0.5);
}

// One-point perspective: eye at +camDist along the view axis, so nearer points
// (larger depth) magnify and farther ones shrink -> parallels converge.
vec2 toNdc(vec3 view){
  float persp = u_camDist / max(u_camDist - view.z, 0.001);
  vec2 ndc = vec2(
    view.x*persp*u_scale/(u_viewport.x*0.5),
    view.y*persp*u_scale/(u_viewport.y*0.5)
  );
  // Chosen rather than always added, so a centred frame computes exactly what
  // it did before the principal point existed.
  return u_principal == vec2(0.0) ? ndc : ndc + principalNdc();
}

float toNdcDepth(float depth){
  if (u_perspectiveDepth > 0.5) {
    float near = u_camDist * 0.1;
    float far = u_camDist + 2.0 * u_depthRange;
    return (far + near) / (far - near) - 2.0 * far * near / ((far - near) * max(u_camDist - depth, 0.001));
  }
  return clamp(-depth/u_depthRange, -1.0, 1.0);
}
`;

/** Where the solver has put a node of the mesh. After {@link VIEW_GLSL}, in either stage. */
export const NODES_GLSL = `
uniform highp sampler2D u_lastPosition;
uniform highp sampler2D u_originalPosition;
uniform int u_textureDim;

vec3 nodePosition(int index){
  ivec2 texel = ivec2(index % u_textureDim, index / u_textureDim);
  return u_displacementScale * texelFetch(u_lastPosition, texel, 0).xyz + texelFetch(u_originalPosition, texel, 0).xyz;
}
`;
