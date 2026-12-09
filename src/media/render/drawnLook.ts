/**
 * The drawn filters on the CPU for the filter swatches: the same maths as
 * the compositor's style pass (and Android DrawnLook.kt). [style] 1 drawing,
 * 2 cartoon, 3 smooth, 4 painting, 5 watercolour, 6 comic, 7 neon. Works in
 * place on RGBA bytes; samples at least 1 px apart.
 */
type RGB = [number, number, number];

const DIRS: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [0.7071, 0.7071],
  [-0.7071, 0.7071],
  [0.7071, -0.7071],
  [-0.7071, -0.7071],
];
const QUADS: readonly [number, number, number, number][] = [
  [-2, 0, -2, 0],
  [0, 2, -2, 0],
  [-2, 0, 0, 2],
  [0, 2, 0, 2],
];

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
const lum = (c: RGB): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const fract = (v: number): number => v - Math.floor(v);
const hash = (x: number, y: number): number =>
  fract(Math.sin(x * 12.9898 + y * 78.233) * 43758.5453);
/** Smooth value noise (the shader's paper grain). */
const noise = (x: number, y: number): number => {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  let u = x - xi;
  let v = y - yi;
  u = u * u * (3 - 2 * u);
  v = v * v * (3 - 2 * v);
  const top = hash(xi, yi) * (1 - u) + hash(xi + 1, yi) * u;
  const bot = hash(xi, yi + 1) * (1 - u) + hash(xi + 1, yi + 1) * u;
  return top * (1 - v) + bot * v;
};
const dist2 = (a: RGB, b: RGB): number =>
  (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

export function drawnPixels(
  px: Uint8ClampedArray,
  w: number,
  h: number,
  style: number,
): void {
  const src = new Float32Array(w * h * 3);
  for (let i = 0; i < w * h; i += 1) {
    src[i * 3] = px[i * 4] / 255;
    src[i * 3 + 1] = px[i * 4 + 1] / 255;
    src[i * 3 + 2] = px[i * 4 + 2] / 255;
  }
  const step = Math.max(1, h / 720);
  const sample = (fx: number, fy: number): RGB => {
    const x = Math.min(Math.max(fx, 0), w - 1);
    const y = Math.min(Math.max(fy, 0), h - 1);
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const x1 = Math.min(x0 + 1, w - 1);
    const y1 = Math.min(y0 + 1, h - 1);
    const tx = x - x0;
    const ty = y - y0;
    const out: RGB = [0, 0, 0];
    for (let k = 0; k < 3; k += 1) {
      const top =
        src[(y0 * w + x0) * 3 + k] * (1 - tx) + src[(y0 * w + x1) * 3 + k] * tx;
      const bot =
        src[(y1 * w + x0) * 3 + k] * (1 - tx) + src[(y1 * w + x1) * 3 + k] * tx;
      out[k] = top * (1 - ty) + bot * ty;
    }
    return out;
  };

  /** Soft Kuwahara on a 5x5 grid [sp] px apart: the calmest quadrant wins. */
  const kuwahara = (x: number, y: number, sp: number): [RGB, RGB[][]] => {
    const s = (i: number, j: number): RGB =>
      sample(x + i * sp * step, y + j * sp * step);
    const grid: RGB[][] = [];
    for (let i = -2; i <= 2; i += 1) {
      grid.push([]);
      for (let j = -2; j <= 2; j += 1) grid[i + 2].push(s(i, j));
    }
    const acc: RGB = [0, 0, 0];
    let wsum = 0;
    for (const [i0, i1, j0, j1] of QUADS) {
      const m: RGB = [0, 0, 0];
      let m2 = 0;
      for (let i = i0; i <= i1; i += 1) {
        for (let j = j0; j <= j1; j += 1) {
          const c = grid[i + 2][j + 2];
          for (let k = 0; k < 3; k += 1) m[k] += c[k] / 9;
          m2 += (lum(c) * lum(c)) / 9;
        }
      }
      const v = Math.max(m2 - lum(m) * lum(m), 0);
      const wgt = 1 / ((0.0001 + v) * (0.0001 + v));
      for (let k = 0; k < 3; k += 1) acc[k] += m[k] * wgt;
      wsum += wgt;
    }
    return [acc.map(v => v / wsum) as RGB, grid];
  };

  const painting = (x: number, y: number): RGB => {
    const [kw, grid] = kuwahara(x, y, 3.5);
    // Acrylic: vivid flat colour, brighter mid-tones, soft painted contours.
    const lk = lum(kw);
    const gx = lum(grid[3][2]) - lum(grid[1][2]);
    const gy = lum(grid[2][3]) - lum(grid[2][1]);
    const contour =
      1 - 0.35 * smoothstep(0.12, 0.4, Math.abs(gx) + Math.abs(gy));
    const shade = (1 - 0.5 * (gx + gy)) * contour;
    return kw.map(v =>
      clamp01(clamp01(lk + (v - lk) * 1.75) ** 0.85 * shade),
    ) as RGB;
  };

  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 3;
      const c0: RGB = [src[i], src[i + 1], src[i + 2]];
      const l0 = lum(c0);
      let res: RGB;
      if (style === 4) {
        res = painting(x, y);
      } else {
        const acc: RGB = [...c0];
        let ws = 1;
        let r1 = 0;
        let r2 = 0;
        for (const [dx, dy] of DIRS) {
          const a = sample(x + dx * 1.5 * step, y + dy * 1.5 * step);
          const b = sample(x + dx * 3.5 * step, y + dy * 3.5 * step);
          r1 += lum(a);
          r2 += lum(b);
          const wa = Math.exp(-dist2(a, c0) * 40);
          const wb = 0.6 * Math.exp(-dist2(b, c0) * 40);
          for (let k = 0; k < 3; k += 1) acc[k] += a[k] * wa + b[k] * wb;
          ws += wa + wb;
        }
        const sm = acc.map(v => v / ws) as RGB;
        const dog = (l0 + r1) / 9 - (l0 + r1 + r2) / 17;
        const lsm = Math.max(lum(sm), 0.02);
        const mixSat = (s: number): RGB =>
          sm.map(v => lsm + (v - lsm) * s) as RGB;
        if (style === 1) {
          // Pencil: dark where the picture is darker than around it.
          const ratio = clamp01(lsm / Math.max((l0 + r1 + r2) / 17, 0.02));
          const line = 1 - 0.7 * smoothstep(0.02, 0.35, 1 - ratio ** 3);
          const tone = line * (0.82 + 0.18 * smoothstep(0.05, 0.8, lsm));
          res = [0.97 * tone, 0.95 * tone, 0.9 * tone];
        } else if (style === 2) {
          const b4 = lsm * 4;
          const q =
            0.12 +
            (0.88 *
              (Math.floor(b4) + smoothstep(0.42, 0.58, b4 - Math.floor(b4)))) /
              4;
          const ink = 1 - 0.52 * smoothstep(0.02, 0.05, -dog);
          res = sm.map(
            v => clamp01(q + ((v * q) / lsm - q) * 1.45) * ink,
          ) as RGB;
        } else if (style === 3) {
          const tint = [1.04, 1.02, 1];
          res = c0.map((v, k) =>
            clamp01((v * 0.15 + sm[k] * 0.85) * tint[k] + 0.015),
          ) as RGB;
        } else if (style === 5) {
          // Flat washes in soft layers, paper grain, uneven wash, highlights left as paper.
          const paper = [0.97, 0.95, 0.9];
          const [kw] = kuwahara(x, y, 4.5);
          const p0 = kw.map((v, k) => v * 0.7 + sm[k] * 0.3) as RGB;
          const l0p = lum(p0);
          let pig = p0.map(v => l0p + (v - l0p) * 1.1);
          const pl = Math.max(lum(pig as RGB), 0.02);
          const b4 = pl * 4;
          const layer =
            (Math.floor(b4) + smoothstep(0.35, 0.65, b4 - Math.floor(b4))) / 4;
          pig = pig.map(v => (v * (0.35 * pl + 0.65 * layer)) / pl);
          const wx = x / step;
          const wy = y / step;
          const grain =
            0.6 * noise(wx / 3, wy / 3) + 0.4 * noise(wx / 11, wy / 11);
          const dens =
            0.62 *
            (0.9 + 0.2 * noise(wx / 60, wy / 60)) *
            (0.92 + 0.16 * grain);
          const toPaper = smoothstep(0.7, 0.93, lum(pig as RGB));
          res = pig.map((v, k) => {
            const wash = paper[k] + (v - paper[k]) * dens;
            return clamp01(wash + (paper[k] - wash) * toPaper);
          }) as RGB;
        } else if (style === 6) {
          const ppx = x / step;
          const ppy = y / step;
          const rx = ((ppx + ppy) * 0.7071) / 7;
          const ry = ((ppy - ppx) * 0.7071) / 7;
          const fx = rx - Math.floor(rx) - 0.5;
          const fy = ry - Math.floor(ry) - 0.5;
          const d = Math.hypot(fx, fy) * 7;
          const r = 7 * 0.62 * Math.sqrt(clamp01(1 - lsm * 1.15));
          const dot = 1 - smoothstep(r - 0.6, r + 0.6, d);
          const ink = 1 - 0.55 * smoothstep(0.02, 0.05, -dog);
          res = mixSat(1.5).map(
            v => clamp01(v * 1.12) * (1 - 0.65 * dot) * ink,
          ) as RGB;
        } else {
          const e = smoothstep(0.003, 0.025, Math.abs(dog));
          const neon = mixSat(2);
          res = c0.map((v, k) => clamp01(v * 0.12 + neon[k] * e * 1.9)) as RGB;
        }
      }
      const o = (y * w + x) * 4;
      px[o] = clamp01(res[0]) * 255;
      px[o + 1] = clamp01(res[1]) * 255;
      px[o + 2] = clamp01(res[2]) * 255;
    }
  }
}
