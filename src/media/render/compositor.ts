import type { EffectParams } from './clipEffects';
import type { Affine } from './framing';
import { LUMA_SOFT, type TransitionLook } from './transitionLook';
import { TRANSITION_FRAGMENT } from './transitionPreview';

/** A clip's look and effects for one frame (render/lookLut, render/clipEffects). */
export type DrawFx = {
  /** The look's 3D LUT (bakeLut), cached by [key]; null = colours unchanged. */
  lut: { key: string; data: Uint8Array; size: number } | null;
  vignette: number;
  /** Look grain (0–1); an effect's grain adds to it. */
  grain: number;
  /** Drawn filter (DRAWN_FILTERS index + 1, 0 = none) and its strength 0–1. */
  style?: number;
  amount?: number;
  effects: EffectParams;
  /** Grain pattern of this frame (grainSeed). */
  seed: number;
};

/**
 * Draws the edit's frames with WebGL2 (the phone's compositor: Media3 GL
 * effects on Android, Core Image on iOS): the clip picture placed by its
 * framing matrix over black (zoom punch scales it), its look (LUT,
 * vignette, grain), the effects (glow, light leak, RGB split, grain), and
 * the end fade. Transitions and text join as their steps are ported.
 */
export type Compositor = {
  /** Output size in pixels (the edit's shape at the preview quality). */
  resize: (width: number, height: number) => void;
  /** [frame] through [toSource] (output 0–1 → frame 0–1) at [brightness]. */
  draw: (
    frame: TexImageSource,
    toSource: Affine,
    brightness: number,
    fx?: DrawFx,
  ) => void;
  /**
   * A transition (two layers): clip A's or B's picture, framed and with its
   * look and effects, drawn into layer [layer] (not the screen).
   */
  drawLayer: (
    layer: 0 | 1,
    frame: TexImageSource,
    toSource: Affine,
    fx?: DrawFx,
  ) => void;
  /** The two layers onto the screen as [look] has them (mix, push, zoom, blur, wipe), at [brightness]. */
  mixLayers: (look: TransitionLook, brightness: number) => void;
  /** All black (nothing to show at this time). */
  clear: () => void;
  dispose: () => void;
};

const VERTEX = `#version 300 es
in vec2 position;
out vec2 outPoint; // 0–1 of the output, y down
void main() {
  outPoint = vec2(position.x * 0.5 + 0.5, 0.5 - position.y * 0.5);
  gl_Position = vec4(position, 0.0, 1.0);
}`;

// Same maths as the phone's shaders (Android VignetteSharpen and
// ClipEffects, iOS kernels); y is flipped where they use y up.
const FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler3D;
uniform sampler2D frame;
uniform sampler3D lut;
uniform float lutOn;
uniform mat3 toSource;
uniform float brightness;
uniform float zoom;
uniform float vignette;
uniform float grain;
// Drawn filter (render/lookLut DRAWN_FILTERS): 1 drawing, 2 cartoon, 3 smooth,
// 4 painting, 5 watercolour, 6 comic, 7 neon; mixed in by [amount].
uniform float style;
uniform float amount;
uniform float seed;
uniform vec2 cells;
uniform float leak;
uniform float leakX;
uniform float glow;
uniform float split;
uniform float aspect;
uniform float lutSize;
in vec2 outPoint;
out vec4 color;
float hash(vec2 p) {
  p = fract(p * vec2(0.1031, 0.1030));
  p += dot(p, p.yx + 33.33);
  return fract((p.x + p.y) * p.x);
}
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
// The clip's picture at an output point (zoom punch about the centre),
// black outside it, its look applied.
vec3 pic(vec2 o) {
  vec2 z = vec2(0.5) + (o - vec2(0.5)) / zoom;
  vec2 uv = (toSource * vec3(z, 1.0)).xy;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) {
    return vec3(0.0);
  }
  vec3 c = texture(frame, uv).rgb;
  if (lutOn > 0.5) {
    float s = lutSize;
    c = texture(lut, (c * (s - 1.0) + 0.5) / s).rgb;
  }
  return c;
}
void main() {
  vec3 c = pic(outPoint);
  if (style > 0.5) {
    vec3 k = vec3(0.2126, 0.7152, 0.0722);
    vec3 c0 = c;
    float l0 = dot(c0, k);
    vec3 res = c0;
    vec3 kw = c0;
    if (style > 3.5 && style < 5.5) {
      // Soft Kuwahara on a 5x5 grid (calmest quadrant wins): painting 3.5 px apart, watercolour 4.5.
      float sp = style < 4.5 ? 3.5 : 4.5;
      vec3 p00 = pic(outPoint + vec2(-2.0 * sp, -2.0 * sp) / cells);
      vec3 p01 = pic(outPoint + vec2(-2.0 * sp, -1.0 * sp) / cells);
      vec3 p02 = pic(outPoint + vec2(-2.0 * sp, 0.0 * sp) / cells);
      vec3 p03 = pic(outPoint + vec2(-2.0 * sp, 1.0 * sp) / cells);
      vec3 p04 = pic(outPoint + vec2(-2.0 * sp, 2.0 * sp) / cells);
      vec3 p10 = pic(outPoint + vec2(-1.0 * sp, -2.0 * sp) / cells);
      vec3 p11 = pic(outPoint + vec2(-1.0 * sp, -1.0 * sp) / cells);
      vec3 p12 = pic(outPoint + vec2(-1.0 * sp, 0.0 * sp) / cells);
      vec3 p13 = pic(outPoint + vec2(-1.0 * sp, 1.0 * sp) / cells);
      vec3 p14 = pic(outPoint + vec2(-1.0 * sp, 2.0 * sp) / cells);
      vec3 p20 = pic(outPoint + vec2(0.0 * sp, -2.0 * sp) / cells);
      vec3 p21 = pic(outPoint + vec2(0.0 * sp, -1.0 * sp) / cells);
      vec3 p22 = pic(outPoint + vec2(0.0 * sp, 0.0 * sp) / cells);
      vec3 p23 = pic(outPoint + vec2(0.0 * sp, 1.0 * sp) / cells);
      vec3 p24 = pic(outPoint + vec2(0.0 * sp, 2.0 * sp) / cells);
      vec3 p30 = pic(outPoint + vec2(1.0 * sp, -2.0 * sp) / cells);
      vec3 p31 = pic(outPoint + vec2(1.0 * sp, -1.0 * sp) / cells);
      vec3 p32 = pic(outPoint + vec2(1.0 * sp, 0.0 * sp) / cells);
      vec3 p33 = pic(outPoint + vec2(1.0 * sp, 1.0 * sp) / cells);
      vec3 p34 = pic(outPoint + vec2(1.0 * sp, 2.0 * sp) / cells);
      vec3 p40 = pic(outPoint + vec2(2.0 * sp, -2.0 * sp) / cells);
      vec3 p41 = pic(outPoint + vec2(2.0 * sp, -1.0 * sp) / cells);
      vec3 p42 = pic(outPoint + vec2(2.0 * sp, 0.0 * sp) / cells);
      vec3 p43 = pic(outPoint + vec2(2.0 * sp, 1.0 * sp) / cells);
      vec3 p44 = pic(outPoint + vec2(2.0 * sp, 2.0 * sp) / cells);
      vec3 acc = vec3(0.0); float wsum = 0.0; vec3 m; float m2; float v; float w;
      m = (p00 + p01 + p02 + p10 + p11 + p12 + p20 + p21 + p22) / 9.0;
      m2 = (dot(p00, k) * dot(p00, k) + dot(p01, k) * dot(p01, k) + dot(p02, k) * dot(p02, k) + dot(p10, k) * dot(p10, k) + dot(p11, k) * dot(p11, k) + dot(p12, k) * dot(p12, k) + dot(p20, k) * dot(p20, k) + dot(p21, k) * dot(p21, k) + dot(p22, k) * dot(p22, k)) / 9.0;
      v = max(m2 - dot(m, k) * dot(m, k), 0.0);
      w = 1.0 / ((0.0001 + v) * (0.0001 + v));
      acc += m * w; wsum += w;
      m = (p20 + p21 + p22 + p30 + p31 + p32 + p40 + p41 + p42) / 9.0;
      m2 = (dot(p20, k) * dot(p20, k) + dot(p21, k) * dot(p21, k) + dot(p22, k) * dot(p22, k) + dot(p30, k) * dot(p30, k) + dot(p31, k) * dot(p31, k) + dot(p32, k) * dot(p32, k) + dot(p40, k) * dot(p40, k) + dot(p41, k) * dot(p41, k) + dot(p42, k) * dot(p42, k)) / 9.0;
      v = max(m2 - dot(m, k) * dot(m, k), 0.0);
      w = 1.0 / ((0.0001 + v) * (0.0001 + v));
      acc += m * w; wsum += w;
      m = (p02 + p03 + p04 + p12 + p13 + p14 + p22 + p23 + p24) / 9.0;
      m2 = (dot(p02, k) * dot(p02, k) + dot(p03, k) * dot(p03, k) + dot(p04, k) * dot(p04, k) + dot(p12, k) * dot(p12, k) + dot(p13, k) * dot(p13, k) + dot(p14, k) * dot(p14, k) + dot(p22, k) * dot(p22, k) + dot(p23, k) * dot(p23, k) + dot(p24, k) * dot(p24, k)) / 9.0;
      v = max(m2 - dot(m, k) * dot(m, k), 0.0);
      w = 1.0 / ((0.0001 + v) * (0.0001 + v));
      acc += m * w; wsum += w;
      m = (p22 + p23 + p24 + p32 + p33 + p34 + p42 + p43 + p44) / 9.0;
      m2 = (dot(p22, k) * dot(p22, k) + dot(p23, k) * dot(p23, k) + dot(p24, k) * dot(p24, k) + dot(p32, k) * dot(p32, k) + dot(p33, k) * dot(p33, k) + dot(p34, k) * dot(p34, k) + dot(p42, k) * dot(p42, k) + dot(p43, k) * dot(p43, k) + dot(p44, k) * dot(p44, k)) / 9.0;
      v = max(m2 - dot(m, k) * dot(m, k), 0.0);
      w = 1.0 / ((0.0001 + v) * (0.0001 + v));
      acc += m * w; wsum += w;
      kw = acc / wsum;
      float gx = dot(p32, k) - dot(p12, k); float gy = dot(p23, k) - dot(p21, k);
      float contour = 1.0 - 0.35 * smoothstep(0.12, 0.4, abs(gx) + abs(gy));
      vec3 vivid = pow(clamp(mix(vec3(dot(kw, k)), kw, 1.75), 0.0, 1.0), vec3(0.85));
      res = clamp(vivid * (1.0 - 0.5 * (gx + gy)) * contour, 0.0, 1.0);
    }
    if (style < 3.5 || style > 4.5) {
      vec3 acc = c0; float ws = 1.0; float r1 = 0.0; float r2 = 0.0;
      vec3 a; vec3 b; vec3 da; vec3 db; float wa; float wb;
      a = pic(outPoint + vec2(1.5, 0.0) / cells); b = pic(outPoint + vec2(3.5, 0.0) / cells);
      r1 += dot(a, k); r2 += dot(b, k); da = a - c0; db = b - c0;
      wa = exp(-dot(da, da) * 40.0); wb = 0.6 * exp(-dot(db, db) * 40.0);
      acc += a * wa + b * wb; ws += wa + wb;
      a = pic(outPoint + vec2(-1.5, 0.0) / cells); b = pic(outPoint + vec2(-3.5, 0.0) / cells);
      r1 += dot(a, k); r2 += dot(b, k); da = a - c0; db = b - c0;
      wa = exp(-dot(da, da) * 40.0); wb = 0.6 * exp(-dot(db, db) * 40.0);
      acc += a * wa + b * wb; ws += wa + wb;
      a = pic(outPoint + vec2(0.0, 1.5) / cells); b = pic(outPoint + vec2(0.0, 3.5) / cells);
      r1 += dot(a, k); r2 += dot(b, k); da = a - c0; db = b - c0;
      wa = exp(-dot(da, da) * 40.0); wb = 0.6 * exp(-dot(db, db) * 40.0);
      acc += a * wa + b * wb; ws += wa + wb;
      a = pic(outPoint + vec2(0.0, -1.5) / cells); b = pic(outPoint + vec2(0.0, -3.5) / cells);
      r1 += dot(a, k); r2 += dot(b, k); da = a - c0; db = b - c0;
      wa = exp(-dot(da, da) * 40.0); wb = 0.6 * exp(-dot(db, db) * 40.0);
      acc += a * wa + b * wb; ws += wa + wb;
      a = pic(outPoint + vec2(1.0606, 1.0606) / cells); b = pic(outPoint + vec2(2.4748, 2.4748) / cells);
      r1 += dot(a, k); r2 += dot(b, k); da = a - c0; db = b - c0;
      wa = exp(-dot(da, da) * 40.0); wb = 0.6 * exp(-dot(db, db) * 40.0);
      acc += a * wa + b * wb; ws += wa + wb;
      a = pic(outPoint + vec2(-1.0606, 1.0606) / cells); b = pic(outPoint + vec2(-2.4748, 2.4748) / cells);
      r1 += dot(a, k); r2 += dot(b, k); da = a - c0; db = b - c0;
      wa = exp(-dot(da, da) * 40.0); wb = 0.6 * exp(-dot(db, db) * 40.0);
      acc += a * wa + b * wb; ws += wa + wb;
      a = pic(outPoint + vec2(1.0606, -1.0606) / cells); b = pic(outPoint + vec2(2.4748, -2.4748) / cells);
      r1 += dot(a, k); r2 += dot(b, k); da = a - c0; db = b - c0;
      wa = exp(-dot(da, da) * 40.0); wb = 0.6 * exp(-dot(db, db) * 40.0);
      acc += a * wa + b * wb; ws += wa + wb;
      a = pic(outPoint + vec2(-1.0606, -1.0606) / cells); b = pic(outPoint + vec2(-2.4748, -2.4748) / cells);
      r1 += dot(a, k); r2 += dot(b, k); da = a - c0; db = b - c0;
      wa = exp(-dot(da, da) * 40.0); wb = 0.6 * exp(-dot(db, db) * 40.0);
      acc += a * wa + b * wb; ws += wa + wb;
      vec3 sm = acc / ws;
      float dog = (l0 + r1) / 9.0 - (l0 + r1 + r2) / 17.0;
      float lsm = max(dot(sm, k), 0.02);
      if (style < 1.5) {
        float line = 1.0 - 0.7 * smoothstep(0.02, 0.35, 1.0 - pow(clamp(lsm / max((l0 + r1 + r2) / 17.0, 0.02), 0.0, 1.0), 3.0));
        res = vec3(0.97, 0.95, 0.90) * line * (0.82 + 0.18 * smoothstep(0.05, 0.8, lsm));
      } else if (style < 2.5) {
        float b4 = lsm * 4.0;
        float q = 0.12 + 0.88 * (floor(b4) + smoothstep(0.42, 0.58, fract(b4))) / 4.0;
        vec3 toon = clamp(mix(vec3(q), sm * (q / lsm), 1.45), 0.0, 1.0);
        res = toon * (1.0 - 0.52 * smoothstep(0.02, 0.05, -dog));
      } else if (style < 3.5) {
        res = clamp((c0 * 0.15 + sm * 0.85) * vec3(1.04, 1.02, 1.0) + 0.015, 0.0, 1.0);
      } else if (style < 5.5) {
        // Watercolour: flat washes in soft layers, paper grain, uneven wash, highlights left as paper.
        vec2 wp = outPoint * cells;
        vec3 paper = vec3(0.97, 0.95, 0.90);
        vec2 n1p = wp / 3.0; vec2 n1i = floor(n1p); vec2 n1f = fract(n1p);
        n1f = n1f * n1f * (3.0 - 2.0 * n1f);
        float n1 = mix(mix(fract(sin(dot(n1i + vec2(0.0, 0.0), vec2(12.9898, 78.233))) * 43758.5453), fract(sin(dot(n1i + vec2(1.0, 0.0), vec2(12.9898, 78.233))) * 43758.5453), n1f.x), mix(fract(sin(dot(n1i + vec2(0.0, 1.0), vec2(12.9898, 78.233))) * 43758.5453), fract(sin(dot(n1i + vec2(1.0, 1.0), vec2(12.9898, 78.233))) * 43758.5453), n1f.x), n1f.y);
        vec2 n2p = wp / 11.0; vec2 n2i = floor(n2p); vec2 n2f = fract(n2p);
        n2f = n2f * n2f * (3.0 - 2.0 * n2f);
        float n2 = mix(mix(fract(sin(dot(n2i + vec2(0.0, 0.0), vec2(12.9898, 78.233))) * 43758.5453), fract(sin(dot(n2i + vec2(1.0, 0.0), vec2(12.9898, 78.233))) * 43758.5453), n2f.x), mix(fract(sin(dot(n2i + vec2(0.0, 1.0), vec2(12.9898, 78.233))) * 43758.5453), fract(sin(dot(n2i + vec2(1.0, 1.0), vec2(12.9898, 78.233))) * 43758.5453), n2f.x), n2f.y);
        vec2 n3p = wp / 60.0; vec2 n3i = floor(n3p); vec2 n3f = fract(n3p);
        n3f = n3f * n3f * (3.0 - 2.0 * n3f);
        float n3 = mix(mix(fract(sin(dot(n3i + vec2(0.0, 0.0), vec2(12.9898, 78.233))) * 43758.5453), fract(sin(dot(n3i + vec2(1.0, 0.0), vec2(12.9898, 78.233))) * 43758.5453), n3f.x), mix(fract(sin(dot(n3i + vec2(0.0, 1.0), vec2(12.9898, 78.233))) * 43758.5453), fract(sin(dot(n3i + vec2(1.0, 1.0), vec2(12.9898, 78.233))) * 43758.5453), n3f.x), n3f.y);
        vec3 pig0 = mix(kw, sm, 0.3);
        vec3 pig = mix(vec3(dot(pig0, k)), pig0, 1.1);
        float pl = max(dot(pig, k), 0.02);
        float b4w = pl * 4.0;
        float layer = (floor(b4w) + smoothstep(0.35, 0.65, fract(b4w))) / 4.0;
        pig *= (0.35 * pl + 0.65 * layer) / pl;
        float dens = 0.62 * (0.9 + 0.2 * n3) * (0.92 + 0.16 * (0.6 * n1 + 0.4 * n2));
        vec3 wash = paper + (pig - paper) * dens;
        res = clamp(mix(wash, paper, smoothstep(0.7, 0.93, dot(pig, k))), 0.0, 1.0);
      } else if (style < 6.5) {
        vec2 pp = outPoint * cells;
        vec2 rot = vec2(pp.x + pp.y, pp.y - pp.x) * 0.7071 / 7.0;
        vec2 f = fract(rot) - 0.5;
        float d = length(f) * 7.0;
        float r = 7.0 * 0.62 * sqrt(clamp(1.0 - lsm * 1.15, 0.0, 1.0));
        float dotv = 1.0 - smoothstep(r - 0.6, r + 0.6, d);
        vec3 base = clamp(mix(vec3(lsm), sm, 1.5) * 1.12, 0.0, 1.0);
        res = base * (1.0 - 0.65 * dotv) * (1.0 - 0.55 * smoothstep(0.02, 0.05, -dog));
      } else {
        float e = smoothstep(0.003, 0.025, abs(dog));
        res = clamp(c0 * 0.12 + mix(vec3(lsm), sm, 2.0) * e * 1.9, 0.0, 1.0);
      }
    }
    c = mix(c, res, amount);
  }
  if (split > 0.0) {
    c.r = pic(outPoint + vec2(split, 0.0)).r;
    c.b = pic(outPoint - vec2(split, 0.0)).b;
  }
  if (glow > 0.0) {
    vec3 b = vec3(0.0);
    vec2 radius = vec2(0.025 / aspect, 0.025);
    for (int i = 0; i < 16; i++) {
      float fi = float(i);
      float r = sqrt((fi + 0.5) / 16.0);
      float a = fi * 2.39996;
      vec3 s = pic(outPoint + vec2(cos(a), sin(a)) * r * radius);
      b += s * smoothstep(0.55, 1.0, luma(s));
    }
    b /= 16.0;
    c = 1.0 - (1.0 - c) * (1.0 - clamp(b * glow * 1.5, 0.0, 1.0));
  }
  vec2 up = vec2(outPoint.x, 1.0 - outPoint.y);
  if (leak > 0.0) {
    vec2 p = (up - vec2(leakX, 0.6)) * vec2(aspect, 1.0);
    float a = leak * 0.85 * exp(-dot(p, p) * 3.0);
    vec3 tint = mix(vec3(1.0, 0.35, 0.45), vec3(1.0, 0.62, 0.25), up.y);
    c = 1.0 - (1.0 - c) * (1.0 - tint * a);
  }
  if (vignette > 0.0) {
    vec2 p = (up - 0.5) * vec2(aspect, 1.0);
    float d = length(p) / length(vec2(aspect, 1.0) * 0.5);
    c *= 1.0 - vignette * 0.7 * smoothstep(0.35, 1.0, d);
  }
  if (grain > 0.0) {
    vec2 cell = floor(outPoint * cells);
    float n = hash(cell + vec2(seed * 7.13, seed * 3.71)) - 0.5;
    float l = luma(c);
    float mid = 0.4 + 0.6 * (1.0 - abs(2.0 * l - 1.0));
    c = c + n * 2.0 * 0.12 * grain * mid;
  }
  color = vec4(clamp(c, 0.0, 1.0) * brightness, 1.0);
}`;

type GL = WebGL2RenderingContext;

function compile(gl: GL, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('WebGL: no shader');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(`WebGL shader: ${gl.getShaderInfoLog(shader) ?? ''}`);
  }
  return shader;
}

export function createCompositor(
  canvas: OffscreenCanvas | HTMLCanvasElement,
): Compositor {
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    // The paused frame stays on screen (and can be read back).
    preserveDrawingBuffer: true,
  }) as GL | null;
  if (!gl) throw new Error('This browser can’t draw video with WebGL2.');

  const program = gl.createProgram();
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT));
  gl.bindAttribLocation(program, 0, 'position');
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`WebGL program: ${gl.getProgramInfoLog(program) ?? ''}`);
  }
  gl.useProgram(program);

  // One quad over the whole output.
  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
    gl.STATIC_DRAW,
  );
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.uniform1i(gl.getUniformLocation(program, 'frame'), 0);
  const toSource = gl.getUniformLocation(program, 'toSource');
  const brightness = gl.getUniformLocation(program, 'brightness');
  const u = (name: string): WebGLUniformLocation | null =>
    gl.getUniformLocation(program, name);

  // The look's LUT on unit 1, re-uploaded only when the look changes.
  const lutTexture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_3D, lutTexture);
  for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) {
    gl.texParameteri(gl.TEXTURE_3D, p, gl.LINEAR);
  }
  for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) {
    gl.texParameteri(gl.TEXTURE_3D, p, gl.CLAMP_TO_EDGE);
  }
  gl.uniform1i(u('lut'), 1);
  gl.activeTexture(gl.TEXTURE0);
  let lutKey: string | null = null;
  let width = 1;
  let height = 1;

  const clear = (): void => {
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
  };

  // Transitions: the two clips drawn into layer textures, then mixed by
  // the same shader as the Transition panel's previews (each layer is
  // already framed, so its map is the output's own, y flipped).
  const mixer = gl.createProgram();
  gl.attachShader(mixer, compile(gl, gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(mixer, compile(gl, gl.FRAGMENT_SHADER, TRANSITION_FRAGMENT));
  gl.bindAttribLocation(mixer, 0, 'position');
  gl.linkProgram(mixer);
  if (!gl.getProgramParameter(mixer, gl.LINK_STATUS)) {
    throw new Error(`WebGL program: ${gl.getProgramInfoLog(mixer) ?? ''}`);
  }
  const m = (name: string): WebGLUniformLocation | null =>
    gl.getUniformLocation(mixer, name);
  gl.useProgram(mixer);
  // a0 = a1 = layer A (unit 2), b0 = b1 = layer B (unit 3).
  gl.uniform1i(m('a0'), 2);
  gl.uniform1i(m('a1'), 2);
  gl.uniform1i(m('b0'), 3);
  gl.uniform1i(m('b1'), 3);
  gl.uniform1f(m('aFrame'), 0);
  gl.uniform1f(m('bFrame'), 0);
  const flipY = [1, 0, 0, 0, -1, 0, 0, 1, 1];
  gl.uniformMatrix3fv(m('toA'), false, flipY);
  gl.uniformMatrix3fv(m('toB'), false, flipY);
  gl.useProgram(program);
  const layers = [0, 1].map(() => ({
    texture: gl.createTexture(),
    buffer: gl.createFramebuffer(),
    w: 0,
    h: 0,
  }));
  const layerFor = (i: 0 | 1): (typeof layers)[number] => {
    const l = layers[i];
    if (l.w !== width || l.h !== height) {
      gl.activeTexture(gl.TEXTURE2 + i);
      gl.bindTexture(gl.TEXTURE_2D, l.texture);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA8,
        width,
        height,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        null,
      );
      for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) {
        gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR);
      }
      for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) {
        gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, l.buffer);
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        gl.TEXTURE_2D,
        l.texture,
        0,
      );
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.activeTexture(gl.TEXTURE0);
      l.w = width;
      l.h = height;
    }
    return l;
  };

  const self: Compositor = {
    resize(w, h) {
      // Same size: keep the shown frame (setting a canvas's size wipes it,
      // which flashed the picture on every edit reload).
      if (w === width && h === height && canvas.width === w) return;
      canvas.width = w;
      canvas.height = h;
      width = w;
      height = h;
      gl.viewport(0, 0, w, h);
      clear();
    },
    draw(frame, m, level, fx) {
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        frame,
      );
      // Column-major mat3 of x' = a·x + c·y + e, y' = b·x + d·y + f.
      gl.uniformMatrix3fv(toSource, false, [
        m[0],
        m[1],
        0,
        m[2],
        m[3],
        0,
        m[4],
        m[5],
        1,
      ]);
      gl.uniform1f(brightness, level);
      const lut = fx?.lut ?? null;
      if (lut && lut.key !== lutKey) {
        gl.activeTexture(gl.TEXTURE1);
        gl.texImage3D(
          gl.TEXTURE_3D,
          0,
          gl.RGBA8,
          lut.size,
          lut.size,
          lut.size,
          0,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          lut.data,
        );
        gl.activeTexture(gl.TEXTURE0);
        lutKey = lut.key;
      }
      const e = fx?.effects;
      gl.uniform1f(u('lutOn'), lut ? 1 : 0);
      gl.uniform1f(u('lutSize'), lut?.size ?? 2);
      gl.uniform1f(u('zoom'), e?.zoom ?? 1);
      gl.uniform1f(u('vignette'), fx?.vignette ?? 0);
      gl.uniform1f(u('grain'), Math.min(1, (fx?.grain ?? 0) + (e?.grain ?? 0)));
      gl.uniform1f(u('style'), fx?.style ?? 0);
      gl.uniform1f(u('amount'), fx?.amount ?? 0);
      gl.uniform1f(u('seed'), fx?.seed ?? 0);
      // Grain cells: 720p-sized, whatever the output size (as on the phone).
      const step = height / 720;
      gl.uniform2f(u('cells'), width / step, height / step);
      gl.uniform1f(u('leak'), e?.leak ?? 0);
      gl.uniform1f(u('leakX'), e?.leakX ?? 0);
      gl.uniform1f(u('glow'), e?.glow ?? 0);
      gl.uniform1f(u('split'), e?.split ?? 0);
      gl.uniform1f(u('aspect'), width / height);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
    drawLayer(layer, frame, toSourceMap, fx) {
      const l = layerFor(layer);
      gl.bindFramebuffer(gl.FRAMEBUFFER, l.buffer);
      self.draw(frame, toSourceMap, 1, fx);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    },
    mixLayers(look, level) {
      layerFor(0);
      layerFor(1);
      gl.useProgram(mixer);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, layers[0].texture);
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, layers[1].texture);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1f(m('mixB'), look.mix);
      gl.uniform1f(m('brightness'), look.brightness * level);
      gl.uniform1f(m('scale'), look.scale);
      gl.uniform1f(m('aX'), look.aX);
      gl.uniform1f(m('bX'), look.bX);
      gl.uniform1f(m('smear'), look.smear);
      gl.uniform1f(m('blur'), look.blur);
      gl.uniform1f(m('aspect'), width / height);
      gl.uniform1f(m('lumaThreshold'), look.lumaThreshold ?? -1);
      gl.uniform1f(m('lumaSoft'), LUMA_SOFT);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.useProgram(program);
    },
    clear,
    dispose() {
      for (const l of layers) {
        gl.deleteTexture(l.texture);
        gl.deleteFramebuffer(l.buffer);
      }
      gl.deleteProgram(mixer);
      gl.deleteTexture(texture);
      gl.deleteTexture(lutTexture);
      gl.deleteBuffer(quad);
      gl.deleteProgram(program);
    },
  };
  return self;
}
