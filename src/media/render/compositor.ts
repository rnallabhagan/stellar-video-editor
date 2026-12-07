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
