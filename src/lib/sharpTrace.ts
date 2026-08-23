/**
 * Sharp trace engine — a from-scratch raster→vector tracer built for clean output on
 * flat art, logos and generated images.
 *
 * Pipeline: k-means color quantization → majority despeckle → connected components →
 * exact boundary extraction (crack following, holes included) → Douglas-Peucker
 * simplification → corner-aware bezier smoothing.
 *
 * Unlike a per-pixel tracer this produces a handful of large, editable paths instead of
 * thousands of speckle shapes.
 */

export type SharpSettings = {
  colors: number; // palette size
  detail: number; // simplification tolerance in px (lower = more detail)
  smooth: number; // 0..1 curve smoothing amount
  corners: number; // 0..1 corner preservation strength (0 = smoother, 1 = crisper corners)
  minArea: number; // drop shapes smaller than this many px
  despeckle: number; // majority-filter passes
  grayscale: boolean;
  posterize: boolean; // snap palette to pure black/white steps
};

export const defaultSharpSettings: SharpSettings = {
  colors: 8,
  detail: 0.9,
  smooth: 0.8,
  corners: 0.65,
  minArea: 28,
  despeckle: 2,
  grayscale: false,
  posterize: false,
};

type RGB = [number, number, number];
const TRANSPARENT_LABEL = 255;

/* ------------------------------------------------------------------ raster */

export async function loadImageData(dataUrl: string, working = 1024): Promise<ImageData> {
  const img = new Image();
  img.crossOrigin = "anonymous";
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("Could not read that image"));
    img.src = dataUrl;
  });
  const ratio = Math.min(1, working / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * ratio));
  const h = Math.max(1, Math.round(img.height * ratio));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas is unavailable in this browser");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

/* -------------------------------------------------------------- quantizing */

function samplePixels(data: Uint8ClampedArray, max = 20000, mask?: Uint8Array): RGB[] {
  const total = data.length / 4;
  const step = Math.max(1, Math.floor(total / max));
  const out: RGB[] = [];
  for (let i = 0; i < total; i += step) {
    if (mask && !mask[i]) continue;
    const o = i * 4;
    out.push([data[o]!, data[o + 1]!, data[o + 2]!]);
  }
  if (out.length === 0 && mask) return samplePixels(data, max);
  return out;
}

function luminance(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function percentileFromHistogram(hist: number[], total: number, percentile: number): number {
  const target = Math.max(1, Math.ceil(total * percentile));
  let seen = 0;
  for (let i = 0; i < hist.length; i++) {
    seen += hist[i]!;
    if (seen >= target) return i;
  }
  return hist.length - 1;
}

/**
 * Keep barely-visible black-on-black artwork from collapsing into one flat region.
 *
 * The boosted copy is used only for palette assignment. Final SVG fills are still
 * averaged from the original pixels, so this preserves subtle text/shape layers
 * without making the exported art look artificially contrast-stretched.
 */
function boostSubtleDarkDetail(data: Uint8ClampedArray, mask?: Uint8Array): Uint8ClampedArray {
  const darkLimit = 72;
  const hist = new Array(256).fill(0) as number[];
  let darkTotal = 0;

  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    if (mask && !mask[p]) continue;
    const y = Math.round(luminance(data[i]!, data[i + 1]!, data[i + 2]!));
    if (y <= darkLimit) {
      hist[y]!++;
      darkTotal++;
    }
  }

  const pixels = mask ? mask.reduce((sum, value) => sum + value, 0) : data.length / 4;
  if (pixels === 0 || darkTotal < pixels * 0.04) return data;

  const low = percentileFromHistogram(hist, darkTotal, 0.02);
  const high = percentileFromHistogram(hist, darkTotal, 0.96);
  const span = high - low;
  if (span < 2 || high > darkLimit) return data;

  const out = new Uint8ClampedArray(data);
  const targetSpan = high <= 24 ? 92 : 64;
  const boost = Math.min(14, Math.max(2.5, targetSpan / span));
  const ceiling = Math.min(118, high * boost + 20);

  for (let i = 0, p = 0; i < out.length; i += 4, p++) {
    if (mask && !mask[p]) continue;
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    const y = luminance(r, g, b);
    if (y > darkLimit || y <= low) continue;

    const nextY = Math.min(ceiling, (y - low) * boost);
    const scale = nextY / Math.max(1, y);
    out[i] = Math.min(255, Math.round(r * scale));
    out[i + 1] = Math.min(255, Math.round(g * scale));
    out[i + 2] = Math.min(255, Math.round(b * scale));
  }

  return out;
}

function averagePalette(
  source: Uint8ClampedArray,
  labels: Uint8Array,
  colorCount: number,
  fallback: RGB[],
): RGB[] {
  const sums = Array.from({ length: colorCount }, () => [0, 0, 0, 0]);
  for (let p = 0, i = 0; p < labels.length; p++, i += 4) {
    const label = labels[p]!;
    if (label >= colorCount) continue;
    const acc = sums[label]!;
    acc[0]! += source[i]!;
    acc[1]! += source[i + 1]!;
    acc[2]! += source[i + 2]!;
    acc[3]! += 1;
  }

  return sums.map((acc, i) =>
    acc[3]
      ? [
          Math.round(acc[0]! / acc[3]!),
          Math.round(acc[1]! / acc[3]!),
          Math.round(acc[2]! / acc[3]!),
        ]
      : (fallback[i] ?? [0, 0, 0]),
  ) as RGB[];
}

function kmeans(samples: RGB[], k: number, iterations = 10): RGB[] {
  if (samples.length === 0) return [[0, 0, 0]];
  // k-means++ style seeding, deterministic stride to stay stable between runs.
  const centers: RGB[] = [samples[0]!];
  while (centers.length < k) {
    let best: RGB = samples[0]!;
    let bestDist = -1;
    for (let i = 0; i < samples.length; i += 7) {
      const s = samples[i]!;
      let d = Infinity;
      for (const c of centers) d = Math.min(d, dist2(s, c));
      if (d > bestDist) {
        bestDist = d;
        best = s;
      }
    }
    if (bestDist <= 0) break;
    centers.push(best);
  }

  for (let it = 0; it < iterations; it++) {
    const sums = centers.map(() => [0, 0, 0, 0]);
    for (const s of samples) {
      let bi = 0;
      let bd = Infinity;
      for (let c = 0; c < centers.length; c++) {
        const d = dist2(s, centers[c]!);
        if (d < bd) {
          bd = d;
          bi = c;
        }
      }
      const acc = sums[bi]!;
      acc[0]! += s[0];
      acc[1]! += s[1];
      acc[2]! += s[2];
      acc[3]! += 1;
    }
    for (let c = 0; c < centers.length; c++) {
      const acc = sums[c]!;
      if (acc[3]! > 0) {
        centers[c] = [
          Math.round(acc[0]! / acc[3]!),
          Math.round(acc[1]! / acc[3]!),
          Math.round(acc[2]! / acc[3]!),
        ];
      }
    }
  }
  return centers;
}

function dist2(a: RGB, b: RGB): number {
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return dr * dr + dg * dg + db * db;
}

/* ------------------------------------------------------------ label passes */

function majorityFilter(labels: Uint8Array, w: number, h: number, passes: number) {
  for (let p = 0; p < passes; p++) {
    const src = labels.slice();
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (src[y * w + x] === TRANSPARENT_LABEL) continue;
        const counts = new Map<number, number>();
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            const v = src[ny * w + nx]!;
            if (v === TRANSPARENT_LABEL) continue;
            counts.set(v, (counts.get(v) ?? 0) + 1);
          }
        }
        let bestV = src[y * w + x]!;
        let bestC = 0;
        for (const [v, c] of counts) {
          if (c > bestC) {
            bestC = c;
            bestV = v;
          }
        }
        if (bestC >= 5) labels[y * w + x] = bestV;
      }
    }
  }
}

/* -------------------------------------------------------------- boundaries */

type Pt = { x: number; y: number };

/**
 * Extract every closed boundary loop of a binary mask by walking the "cracks"
 * between inside and outside pixels. Outer loops and holes both come out closed.
 */
function maskContours(inside: (x: number, y: number) => boolean, w: number, h: number): Pt[][] {
  // directed unit edges keyed by start point
  const edges = new Map<string, Pt[]>();
  const key = (x: number, y: number) => `${x},${y}`;
  const push = (a: Pt, b: Pt) => {
    const k = key(a.x, a.y);
    const list = edges.get(k);
    if (list) list.push(b);
    else edges.set(k, [b]);
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!inside(x, y)) continue;
      if (!inside(x, y - 1)) push({ x, y }, { x: x + 1, y });
      if (!inside(x + 1, y)) push({ x: x + 1, y }, { x: x + 1, y: y + 1 });
      if (!inside(x, y + 1)) push({ x: x + 1, y: y + 1 }, { x, y: y + 1 });
      if (!inside(x - 1, y)) push({ x, y: y + 1 }, { x, y });
    }
  }

  const loops: Pt[][] = [];
  for (const [startKey, targets] of edges) {
    while (targets.length) {
      const start = parseKey(startKey);
      let current = targets.pop()!;
      const loop: Pt[] = [start, current];
      let guard = 0;
      while (!(current.x === start.x && current.y === start.y) && guard++ < w * h * 4) {
        const next = edges.get(key(current.x, current.y));
        if (!next || next.length === 0) break;
        const step = next.pop()!;
        current = step;
        loop.push(step);
      }
      if (loop.length > 3) loops.push(dedupeCollinear(loop));
    }
  }
  return loops;
}

function parseKey(k: string): Pt {
  const [x, y] = k.split(",");
  return { x: Number(x), y: Number(y) };
}

function dedupeCollinear(pts: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of pts) {
    const n = out.length;
    if (n >= 2) {
      const a = out[n - 2]!;
      const b = out[n - 1]!;
      const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
      if (cross === 0) {
        out[n - 1] = p;
        continue;
      }
    }
    out.push(p);
  }
  return out;
}

/* --------------------------------------------- staircase removal + corners */

/** Otsu threshold on a luminance histogram — beats a fixed 128 cut for line art. */
function otsu(data: Uint8ClampedArray): number {
  const hist = new Array(256).fill(0) as number[];
  let total = 0;
  for (let i = 0; i < data.length; i += 4) {
    const g = Math.round(0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!);
    hist[g]!++;
    total++;
  }
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t]!;
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let bestVar = -1;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]!;
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t]!;
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > bestVar) {
      bestVar = between;
      best = t;
    }
  }
  return best;
}

/**
 * Corner flags computed over arc length, so a 45° pixel staircase reads as a
 * straight run while a real corner (letterforms, logo joints) is preserved.
 * `strength` 0..1: lower keeps only sharp corners, higher flags more angles as corners.
 */
function cornerFlags(pts: Pt[], strength: number, span = 3): boolean[] {
  const cosLimit = 0.35 + 0.45 * Math.min(1, Math.max(0, strength)); // 0.35 -> 0.80
  const n = pts.length;
  const at = (i: number) => pts[((i % n) + n) % n]!;
  const ahead = (i: number, dir: number) => {
    let acc = 0;
    let j = i;
    while (acc < span) {
      const a = at(j);
      const b = at(j + dir);
      acc += Math.hypot(b.x - a.x, b.y - a.y);
      j += dir;
      if (Math.abs(j - i) > n) break;
    }
    return at(j);
  };
  const flags: boolean[] = [];
  for (let i = 0; i < n; i++) {
    const p = at(i);
    const a = ahead(i, -1);
    const b = ahead(i, 1);
    const v1x = p.x - a.x;
    const v1y = p.y - a.y;
    const v2x = b.x - p.x;
    const v2y = b.y - p.y;
    const l1 = Math.hypot(v1x, v1y);
    const l2 = Math.hypot(v2x, v2y);
    const cos = l1 && l2 ? (v1x * v2x + v1y * v2y) / (l1 * l2) : -1;
    flags.push(cos < cosLimit);
  }
  return flags;
}

/** Weighted-average relaxation of a closed loop; corners are pinned in place. */
function relaxLoop(pts: Pt[], corners: boolean[], passes: number): Pt[] {
  const n = pts.length;
  if (n < 5 || passes <= 0) return pts;
  let cur = pts;
  for (let p = 0; p < passes; p++) {
    const next: Pt[] = new Array(n);
    for (let i = 0; i < n; i++) {
      if (corners[i]) {
        next[i] = cur[i]!;
        continue;
      }
      const a = cur[(i - 1 + n) % n]!;
      const c = cur[i]!;
      const b = cur[(i + 1) % n]!;
      next[i] = { x: a.x * 0.25 + c.x * 0.5 + b.x * 0.25, y: a.y * 0.25 + c.y * 0.5 + b.y * 0.25 };
    }
    cur = next;
  }
  return cur;
}

/** Resample a unit-step crack loop so relaxation and RDP see even spacing. */
function densify(loop: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < loop.length - 1; i++) {
    const a = loop[i]!;
    const b = loop[i + 1]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const steps = Math.max(1, Math.round(len));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  return out;
}

/* ------------------------------------------------- simplify + curve fitting */

function rdp(points: Pt[], eps: number): Pt[] {
  if (points.length < 3) return points;
  let index = -1;
  let maxDist = 0;
  const first = points[0]!;
  const last = points[points.length - 1]!;
  for (let i = 1; i < points.length - 1; i++) {
    const d = perpDist(points[i]!, first, last);
    if (d > maxDist) {
      maxDist = d;
      index = i;
    }
  }
  if (maxDist > eps && index > 0) {
    const left = rdp(points.slice(0, index + 1), eps);
    const right = rdp(points.slice(index), eps);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

/** RDP for a closed ring: split at the two extreme points so no endpoint is pinned wrongly. */
function rdpClosed(pts: Pt[], eps: number): Pt[] {
  const n = pts.length;
  if (n < 6) return pts;
  let far = 1;
  let farD = -1;
  for (let i = 1; i < n; i++) {
    const d = Math.hypot(pts[i]!.x - pts[0]!.x, pts[i]!.y - pts[0]!.y);
    if (d > farD) {
      farD = d;
      far = i;
    }
  }
  const a = rdp(pts.slice(0, far + 1), eps);
  const b = rdp([...pts.slice(far), pts[0]!], eps);
  return [...a.slice(0, -1), ...b.slice(0, -1)];
}

function perpDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  return Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / len;
}

const f = (n: number) => Math.round(n * 100) / 100;

/**
 * Convert a closed polygon to a path, smoothing gentle vertices into cubic
 * beziers while keeping sharp corners crisp.
 * `cornerStrength` 0..1 controls how aggressively corners are preserved.
 */
function loopToPath(loop: Pt[], smooth: number, cornerStrength: number): string {
  const pts = loop.slice(0, -1); // closed: drop repeated last point
  const n = pts.length;
  if (n < 3) return "";
  if (smooth <= 0.01) {
    return `M${pts.map((p) => `${f(p.x)} ${f(p.y)}`).join("L")}Z`;
  }
  const cornerThreshold = 0.25 + 0.6 * Math.min(1, Math.max(0, cornerStrength)); // 0.25 -> 0.85
  const at = (i: number) => pts[((i % n) + n) % n]!;
  const isCorner = (i: number) => {
    const p = at(i);
    const a = at(i - 1);
    const b = at(i + 1);
    const v1x = p.x - a.x;
    const v1y = p.y - a.y;
    const v2x = b.x - p.x;
    const v2y = b.y - p.y;
    const l1 = Math.hypot(v1x, v1y);
    const l2 = Math.hypot(v2x, v2y);
    if (l1 === 0 || l2 === 0) return true;
    const cos = (v1x * v2x + v1y * v2y) / (l1 * l2);
    return cos < cornerThreshold; // smaller angle = corner
  };

  const t = 0.36 * Math.min(1, Math.max(0, smooth));
  // clamp a control handle so long straight runs can't balloon past their segment
  const handle = (from: Pt, dx: number, dy: number, seg: number): Pt => {
    const len = Math.hypot(dx, dy);
    if (len === 0) return { x: from.x, y: from.y };
    const max = seg * 0.38;
    const scale = Math.min(len, max) / len;
    return { x: from.x + dx * scale, y: from.y + dy * scale };
  };

  let d = `M${f(at(0).x)} ${f(at(0).y)}`;
  for (let i = 0; i < n; i++) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    if (isCorner(i) && isCorner(i + 1)) {
      d += `L${f(p2.x)} ${f(p2.y)}`;
      continue;
    }
    const seg = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const c1 = isCorner(i)
      ? { x: p1.x, y: p1.y }
      : handle(p1, (p2.x - p0.x) * t, (p2.y - p0.y) * t, seg);
    const c2 = isCorner(i + 1)
      ? { x: p2.x, y: p2.y }
      : handle(p2, -(p3.x - p1.x) * t, -(p3.y - p1.y) * t, seg);
    d += `C${f(c1.x)} ${f(c1.y)} ${f(c2.x)} ${f(c2.y)} ${f(p2.x)} ${f(p2.y)}`;
  }

  return d + "Z";
}

/* ------------------------------------------------------- components + merge */

type Comp = {
  label: number;
  pixels: Int32Array;
  area: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
};

function components(labels: Uint8Array, w: number, h: number): Comp[] {
  const comps: Comp[] = [];
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  for (let start = 0; start < labels.length; start++) {
    if (seen[start]) continue;
    const label = labels[start]!;
    const collected: number[] = [];
    let x0 = w;
    let y0 = h;
    let x1 = 0;
    let y1 = 0;
    stack.length = 0;
    stack.push(start);
    seen[start] = 1;
    while (stack.length) {
      const idx = stack.pop()!;
      collected.push(idx);
      const x = idx % w;
      const y = (idx - x) / w;
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (x > x1) x1 = x;
      if (y > y1) y1 = y;
      const neigh = [
        x > 0 ? idx - 1 : -1,
        x < w - 1 ? idx + 1 : -1,
        y > 0 ? idx - w : -1,
        y < h - 1 ? idx + w : -1,
      ];
      for (const nb of neigh) {
        if (nb < 0 || seen[nb] || labels[nb] !== label) continue;
        seen[nb] = 1;
        stack.push(nb);
      }
    }
    comps.push({
      label,
      pixels: Int32Array.from(collected),
      area: collected.length,
      x0,
      y0,
      x1,
      y1,
    });
  }
  return comps;
}

/**
 * Absorb sub-threshold blobs into the neighbouring region that borders them most,
 * instead of deleting them. Deleting punches holes and shreds thin strokes; merging
 * removes speckle paths while keeping silhouettes intact.
 */
function mergeSmall(labels: Uint8Array, w: number, h: number, minArea: number) {
  const comps = components(labels, w, h).filter(
    (c) => c.label !== TRANSPARENT_LABEL && c.area < minArea,
  );
  comps.sort((a, b) => a.area - b.area);
  for (const comp of comps) {
    const votes = new Map<number, number>();
    for (const idx of comp.pixels) {
      const x = idx % w;
      const y = (idx - x) / w;
      const neigh = [
        x > 0 ? idx - 1 : -1,
        x < w - 1 ? idx + 1 : -1,
        y > 0 ? idx - w : -1,
        y < h - 1 ? idx + w : -1,
      ];
      for (const nb of neigh) {
        if (nb < 0) continue;
        const nl = labels[nb]!;
        if (nl === comp.label || nl === TRANSPARENT_LABEL) continue;
        votes.set(nl, (votes.get(nl) ?? 0) + 1);
      }
    }
    let bestLabel = -1;
    let bestVotes = 0;
    for (const [l, v] of votes) {
      if (v > bestVotes) {
        bestVotes = v;
        bestLabel = l;
      }
    }
    if (bestLabel < 0) continue;
    for (const idx of comp.pixels) labels[idx] = bestLabel;
  }
}

/* ------------------------------------------------------------------- public */

export function sharpTrace(imageData: ImageData, s: SharpSettings): string {
  const { width: w, height: h, data } = imageData;
  const source = new Uint8ClampedArray(data);
  const opaque = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < source.length; i += 4, p++) {
    opaque[p] = source[i + 3]! >= 16 ? 1 : 0;
  }

  if (s.grayscale || s.posterize) {
    const cut = s.posterize ? otsu(source) : 0;
    for (let i = 0; i < source.length; i += 4) {
      let g = luminance(source[i]!, source[i + 1]!, source[i + 2]!);
      if (s.posterize) g = g > cut ? 255 : 0;
      source[i] = g;
      source[i + 1] = g;
      source[i + 2] = g;
    }
  }

  const quantData = s.posterize ? source : boostSubtleDarkDetail(source, opaque);
  const k = Math.max(2, Math.min(32, Math.round(s.colors)));
  const quantPalette = s.posterize
    ? ([
        [0, 0, 0],
        [255, 255, 255],
      ] as RGB[])
    : kmeans(samplePixels(quantData, 20000, opaque), k);

  const labels = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < quantData.length; i += 4, p++) {
    if (!opaque[p]) {
      labels[p] = TRANSPARENT_LABEL;
      continue;
    }
    const px: RGB = [quantData[i]!, quantData[i + 1]!, quantData[i + 2]!];
    let bi = 0;
    let bd = Infinity;
    for (let c = 0; c < quantPalette.length; c++) {
      const d = dist2(px, quantPalette[c]!);
      if (d < bd) {
        bd = d;
        bi = c;
      }
    }
    labels[p] = bi;
  }

  majorityFilter(labels, w, h, Math.max(0, Math.round(s.despeckle)));

  // settings are authored against a 640px working size; scale area/detail to the real raster
  const res = Math.max(w, h) / 640;
  const minArea = Math.max(1, Math.round(s.minArea * res * res));
  mergeSmall(labels, w, h, minArea);
  const palette = averagePalette(source, labels, quantPalette.length, quantPalette);

  const kept = components(labels, w, h)
    .filter((c) => c.label !== TRANSPARENT_LABEL && c.area >= Math.max(2, minArea / 3))
    .sort((a, b) => b.area - a.area);

  const eps = Math.max(0.05, s.detail * res);
  const relaxPasses = Math.round(2 + 10 * Math.min(1, Math.max(0, s.smooth)) * res);
  const member = new Uint8Array(w * h);
  const byLabel = new Map<number, string>();

  for (const comp of kept) {
    for (const idx of comp.pixels) member[idx] = 1;
    const inside = (x: number, y: number) =>
      x >= comp.x0 && y >= comp.y0 && x <= comp.x1 && y <= comp.y1 && member[y * w + x] === 1;
    // only scan the component's bounding box (+1 crack margin)
    const bw = comp.x1 - comp.x0 + 2;
    const bh = comp.y1 - comp.y0 + 2;
    const localInside = (x: number, y: number) => inside(x + comp.x0, y + comp.y0);
    const loops = maskContours(localInside, bw, bh).map((loop) =>
      loop.map((p) => ({ x: p.x + comp.x0, y: p.y + comp.y0 })),
    );
    let d = "";
    for (const loop of loops) {
      const dense = densify(loop);
      if (dense.length < 6) continue;
      const relaxed = relaxLoop(dense, cornerFlags(dense, s.corners, 2.5 * res), relaxPasses);
      const simple = rdpClosed(relaxed, eps);
      if (simple.length < 3) continue;
      d += loopToPath([...simple, simple[0]!], s.smooth, s.corners);
    }
    for (const idx of comp.pixels) member[idx] = 0;
    if (!d) continue;
    byLabel.set(comp.label, (byLabel.get(comp.label) ?? "") + d);
  }

  // one path per palette colour keeps the layer list short and easy to edit
  const paths = [...byLabel.entries()].map(([label, d]) => {
    const [r, g, b] = palette[label] ?? [0, 0, 0];
    return `<path fill="${rgbHex(r, g, b)}" fill-rule="evenodd" d="${d}"/>`;
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" shape-rendering="geometricPrecision">${paths.join("")}</svg>`;
}

function rgbHex(r: number, g: number, b: number): string {
  const hx = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, "0");
  return `#${hx(r)}${hx(g)}${hx(b)}`;
}

export async function sharpTraceDataUrl(dataUrl: string, s: SharpSettings): Promise<string> {
  const imageData = await loadImageData(dataUrl);
  return sharpTrace(imageData, s);
}

export type SharpPreset = { id: string; label: string; hint: string; settings: SharpSettings };

export const sharpPresets: SharpPreset[] = [
  {
    id: "flat",
    label: "Flat color",
    hint: "Logos, icons, flat illustration",
    settings: { ...defaultSharpSettings },
  },
  {
    id: "bw",
    label: "Black & white",
    hint: "Two-tone silhouette, crisp edges",
    settings: {
      ...defaultSharpSettings,
      colors: 2,
      posterize: true,
      minArea: 40,
      detail: 0.8,
      smooth: 0.85,
      corners: 0.85,
    },
  },
  {
    id: "lineart",
    label: "Line art",
    hint: "Keeps thin strokes and outlines",
    settings: {
      ...defaultSharpSettings,
      colors: 2,
      posterize: true,
      detail: 0.4,
      smooth: 0.7,
      corners: 0.9,
      minArea: 6,
      despeckle: 0,
    },
  },
  {
    id: "grayscale",
    label: "Grayscale",
    hint: "Tonal shading, no color",
    settings: { ...defaultSharpSettings, colors: 6, grayscale: true },
  },
  {
    id: "poster",
    label: "Poster",
    hint: "Bold chunky shapes, few colors",
    settings: {
      ...defaultSharpSettings,
      colors: 4,
      minArea: 90,
      detail: 1.8,
      despeckle: 3,
      corners: 0.5,
    },
  },
  {
    id: "detailed",
    label: "Detailed",
    hint: "Rich palette, keeps small shapes",
    settings: {
      ...defaultSharpSettings,
      colors: 16,
      detail: 0.55,
      minArea: 12,
      despeckle: 1,
      corners: 0.75,
    },
  },
];
