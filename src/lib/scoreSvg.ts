/**
 * Lightweight quality scoring for traced SVGs.
 *
 * The score blends three cheap, explainable signals:
 *  - fidelity: how closely the rasterized SVG matches the source bitmap
 *  - compactness: fewer paths / smaller files are more editable
 *  - emptiness guard: near-blank results are rejected outright
 */

export type SvgScore = {
  score: number;
  fidelity: number;
  paths: number;
  bytes: number;
  coverage: number;
};

const SIZE = 192;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not load image for scoring"));
    img.src = src;
  });
}

async function toPixels(src: string): Promise<Uint8ClampedArray> {
  const img = await loadImage(src);
  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.drawImage(img, 0, 0, SIZE, SIZE);
  return ctx.getImageData(0, 0, SIZE, SIZE).data;
}

function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** Scores one SVG against the source raster. Higher is better (0–1). */
export async function scoreSvg(rasterDataUrl: string, svg: string): Promise<SvgScore> {
  const paths = (svg.match(/<path/g) ?? []).length;
  const bytes = new TextEncoder().encode(svg).length;

  const [a, b] = await Promise.all([toPixels(rasterDataUrl), toPixels(svgToDataUrl(svg))]);

  let diff = 0;
  let inked = 0;
  for (let i = 0; i < a.length; i += 4) {
    const dr = Math.abs((a[i] ?? 0) - (b[i] ?? 0));
    const dg = Math.abs((a[i + 1] ?? 0) - (b[i + 1] ?? 0));
    const db = Math.abs((a[i + 2] ?? 0) - (b[i + 2] ?? 0));
    diff += (dr + dg + db) / 3;
    const lum = ((b[i] ?? 0) + (b[i + 1] ?? 0) + (b[i + 2] ?? 0)) / 3;
    if (lum < 245) inked++;
  }
  const pixels = a.length / 4;
  const fidelity = Math.max(0, 1 - diff / pixels / 255);
  const coverage = inked / pixels;

  // Editability: sweet spot is a modest number of paths and a small file.
  const pathPenalty = Math.min(1, Math.log10(Math.max(paths, 1)) / 3.2);
  const sizePenalty = Math.min(1, bytes / 900_000);
  const compactness = 1 - 0.65 * pathPenalty - 0.35 * sizePenalty;

  // A result that renders almost nothing can't win on fidelity alone.
  const blankGuard = coverage < 0.01 ? 0.15 : 1;

  const score = Math.max(0, (0.75 * fidelity + 0.25 * compactness) * blankGuard);
  return { score, fidelity, paths, bytes, coverage };
}
