import type {
  CropRect,
  Focus,
  TransitionType,
} from 'stellar-core/types/timeline';
import { outputToSource, type Affine } from './framing';
import {
  LUMA_SOFT,
  previewLookAt,
  previewMoment,
  type TransitionLook,
} from './transitionLook';

/**
 * Clip A's two stills (≈1.4 s before its end, its last frame) and clip B's
 * (its first frame, ≈1.4 s in): what a transition preview blends (web
 * design 07: "two decoded frames per clip blended on a canvas").
 */
export type PreviewFrames = {
  a: readonly [TexImageSource, TexImageSource];
  b: readonly [TexImageSource, TexImageSource];
  /** How each clip sits in the frame (as the player and export draw it). */
  framingA?: StillFraming;
  framingB?: StillFraming;
};

/**
 * A clip's own framing for its upright stills: Fit / Fill around its focus,
 * crop, turn and mirror (the clip's fields; the stills are already upright).
 */
export type StillFraming = {
  fill: boolean;
  focus?: Focus;
  crop?: CropRect;
  turn?: number;
  flipH?: boolean;
  flipV?: boolean;
};

export type TransitionPreview = {
  /**
   * Draws loop time [loopSec] of a [type] transition [durationSec] long
   * into [canvas] (its own size; the frames cover it, centre-cropped).
   */
  draw: (
    canvas: HTMLCanvasElement,
    frames: PreviewFrames,
    type: TransitionType,
    durationSec: number,
    loopSec: number,
  ) => void;
  dispose: () => void;
};

const VERTEX = `#version 300 es
in vec2 position;
out vec2 outPoint; // 0–1 of the output, y down
void main() {
  outPoint = vec2(position.x * 0.5 + 0.5, 0.5 - position.y * 0.5);
  gl_Position = vec4(position, 0.0, 1.0);
}`;

/**
 * The transitions as the phone draws them (iOS TransitionPlan, Android
 * render/*): A and B placed (zoom, slide), B over A by its mix or, for the
 * luma wipe, by its own brightness; then blur / whip smear over the whole
 * picture and the dip's brightness.
 */
export const TRANSITION_FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D a0;
uniform sampler2D a1;
uniform sampler2D b0;
uniform sampler2D b1;
uniform float aFrame;
uniform float bFrame;
// Cover fit per clip: uv = offset + point * size.
uniform mat3 toA; // output 0–1 → still 0–1 (the clip's framing)
uniform mat3 toB;
uniform float mixB;
uniform float brightness;
uniform float scale;
uniform float aX;
uniform float bX;
uniform float smear;   // of the width, sideways
uniform float blur;    // of the height, round
uniform float aspect;  // width / height
uniform float lumaThreshold; // < 0: no wipe
uniform float lumaSoft;
in vec2 outPoint;
out vec4 color;

bool inside(vec2 p) {
  return all(greaterThanEqual(p, vec2(0.0))) && all(lessThanEqual(p, vec2(1.0)));
}

// Black around a fitted picture, as the player and export draw it.
vec3 clipA(vec2 p) {
  vec2 uv = (toA * vec3(p, 1.0)).xy;
  if (!inside(uv)) return vec3(0.0);
  return mix(texture(a0, uv).rgb, texture(a1, uv).rgb, aFrame);
}

vec3 clipB(vec2 p) {
  vec2 uv = (toB * vec3(p, 1.0)).xy;
  if (!inside(uv)) return vec3(0.0);
  return mix(texture(b0, uv).rgb, texture(b1, uv).rgb, bFrame);
}

vec3 picture(vec2 point) {
  vec2 p = vec2(0.5) + (point - vec2(0.5)) / scale;
  vec2 pa = p - vec2(aX, 0.0);
  vec2 pb = p - vec2(bX, 0.0);
  vec3 a = inside(pa) ? clipA(pa) : vec3(0.0);
  if (!inside(pb)) return a;
  vec3 b = clipB(pb);
  float alpha = mixB;
  if (lumaThreshold >= 0.0) {
    float luma = dot(b, vec3(0.2126, 0.7152, 0.0722));
    alpha = clamp((lumaThreshold - luma) / lumaSoft, 0.0, 1.0);
  }
  return mix(a, b, alpha);
}

void main() {
  vec3 sum = vec3(0.0);
  if (smear > 0.0) {
    // A line of samples across the push (Android TransitionBlur: 17).
    for (int i = -8; i <= 8; i++) {
      sum += picture(outPoint + vec2(smear * float(i) / 8.0, 0.0));
    }
    sum /= 17.0;
  } else if (blur > 0.0) {
    // A disc of samples (Android TransitionBlur: 24), golden-angle spaced.
    for (int i = 0; i < 24; i++) {
      float r = sqrt((float(i) + 0.5) / 24.0) * blur;
      float angle = float(i) * 2.39996;
      sum += picture(outPoint + vec2(cos(angle) * r / aspect, sin(angle) * r));
    }
    sum /= 24.0;
  } else {
    sum = picture(outPoint);
  }
  color = vec4(sum * brightness, 1.0);
}`;

type GL = WebGL2RenderingContext;

/** Textures kept for recent stills (a tile's four, the viewer's four, …). */
const TEXTURE_CACHE = 24;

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

/** A frame's size in pixels (images, bitmaps, canvases, video frames). */
function sizeOf(frame: TexImageSource): { w: number; h: number } {
  if ('naturalWidth' in frame) {
    return { w: frame.naturalWidth, h: frame.naturalHeight };
  }
  if ('videoWidth' in frame)
    return { w: frame.videoWidth, h: frame.videoHeight };
  if ('displayWidth' in frame) {
    return { w: frame.displayWidth, h: frame.displayHeight };
  }
  return { w: frame.width, h: frame.height };
}

/**
 * Where an output point of the preview (0–1) samples a clip's still (0–1):
 * the clip's own framing (Fit / Fill around its focus, crop, turn, mirror),
 * the same map the player and export use. No framing: filled, centred.
 */
export function stillToSource(
  frame: { w: number; h: number },
  w: number,
  h: number,
  framing: StillFraming = { fill: true },
): Affine {
  if (frame.w <= 0 || frame.h <= 0 || w <= 0 || h <= 0) {
    return [1, 0, 0, 1, 0, 0];
  }
  return outputToSource(
    {
      frameWidth: frame.w,
      frameHeight: frame.h,
      fileRotation: 0,
      ...framing,
    },
    w,
    h,
  );
}

/** An affine map as a column-major GLSL mat3. */
const mat3Of = (m: Affine): Float32Array =>
  new Float32Array([m[0], m[1], 0, m[2], m[3], 0, m[4], m[5], 1]);

/**
 * The Transition inspector's previews (web design 07): one WebGL2 context
 * draws every tile and the viewer's big preview, each copied into its own
 * canvas (browsers allow few contexts). Null where WebGL2 is missing: the
 * screen then shows a plain still.
 */
export function createTransitionPreview(): TransitionPreview | null {
  const glCanvas: OffscreenCanvas | HTMLCanvasElement | null =
    typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(1, 1)
      : typeof document !== 'undefined'
      ? document.createElement('canvas')
      : null;
  let gl: GL | null;
  try {
    gl = (glCanvas?.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      preserveDrawingBuffer: true,
    }) ?? null) as GL | null;
  } catch {
    gl = null;
  }
  if (!glCanvas || !gl) return null;
  const g = gl;

  const program = g.createProgram();
  g.attachShader(program, compile(g, g.VERTEX_SHADER, VERTEX));
  g.attachShader(program, compile(g, g.FRAGMENT_SHADER, TRANSITION_FRAGMENT));
  g.linkProgram(program);
  if (!g.getProgramParameter(program, g.LINK_STATUS)) {
    throw new Error(`WebGL program: ${g.getProgramInfoLog(program) ?? ''}`);
  }
  g.useProgram(program);

  const quad = g.createBuffer();
  g.bindBuffer(g.ARRAY_BUFFER, quad);
  g.bufferData(
    g.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
    g.STATIC_DRAW,
  );
  const position = g.getAttribLocation(program, 'position');
  g.enableVertexAttribArray(position);
  g.vertexAttribPointer(position, 2, g.FLOAT, false, 0, 0);

  const at = (name: string): WebGLUniformLocation | null =>
    g.getUniformLocation(program, name);
  const units = ['a0', 'a1', 'b0', 'b1'] as const;
  units.forEach((name, i) => g.uniform1i(at(name), i));

  // Stills don't change: each is uploaded once (oldest dropped first).
  const textures = new Map<TexImageSource, WebGLTexture>();
  const textureOf = (frame: TexImageSource): WebGLTexture => {
    const known = textures.get(frame);
    if (known) {
      textures.delete(frame);
      textures.set(frame, known);
      return known;
    }
    const texture = g.createTexture();
    g.bindTexture(g.TEXTURE_2D, texture);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, frame);
    textures.set(frame, texture);
    if (textures.size > TEXTURE_CACHE) {
      const [oldest, gone] = textures.entries().next().value as [
        TexImageSource,
        WebGLTexture,
      ];
      textures.delete(oldest);
      g.deleteTexture(gone);
    }
    return texture;
  };

  const setLook = (look: TransitionLook): void => {
    g.uniform1f(at('mixB'), look.mix);
    g.uniform1f(at('brightness'), look.brightness);
    g.uniform1f(at('scale'), look.scale);
    g.uniform1f(at('aX'), look.aX);
    g.uniform1f(at('bX'), look.bX);
    g.uniform1f(at('smear'), look.smear);
    g.uniform1f(at('blur'), look.blur);
    g.uniform1f(at('lumaThreshold'), look.lumaThreshold ?? -1);
    g.uniform1f(at('lumaSoft'), LUMA_SOFT);
  };

  return {
    draw(canvas, frames, type, durationSec, loopSec) {
      const w = Math.max(1, canvas.width);
      const h = Math.max(1, canvas.height);
      if (glCanvas.width !== w) glCanvas.width = w;
      if (glCanvas.height !== h) glCanvas.height = h;
      g.viewport(0, 0, w, h);
      [...frames.a, ...frames.b].forEach((frame, i) => {
        g.activeTexture(g.TEXTURE0 + i);
        g.bindTexture(g.TEXTURE_2D, textureOf(frame));
      });
      const moment = previewMoment(loopSec, durationSec);
      g.uniform1f(at('aFrame'), moment.aFrame);
      g.uniform1f(at('bFrame'), moment.bFrame);
      g.uniformMatrix3fv(
        at('toA'),
        false,
        mat3Of(stillToSource(sizeOf(frames.a[0]), w, h, frames.framingA)),
      );
      g.uniformMatrix3fv(
        at('toB'),
        false,
        mat3Of(stillToSource(sizeOf(frames.b[0]), w, h, frames.framingB)),
      );
      g.uniform1f(at('aspect'), w / h);
      setLook(previewLookAt(type, loopSec, durationSec));
      g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(glCanvas, 0, 0, w, h);
    },
    dispose() {
      for (const texture of textures.values()) g.deleteTexture(texture);
      textures.clear();
      g.deleteBuffer(quad);
      g.deleteProgram(program);
      g.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
