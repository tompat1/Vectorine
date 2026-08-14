import ImageTracer from "imagetracerjs";

export type TraceSettings = {
  numberofcolors: number;
  pathomit: number;
  ltres: number;
  qtres: number;
  blurradius: number;
  strokewidth: number;
  scale: number;
  grayscale?: boolean;
};

export const defaultTraceSettings: TraceSettings = {
  numberofcolors: 8,
  pathomit: 24,
  ltres: 1.5,
  qtres: 1.5,
  blurradius: 3,
  strokewidth: 0,
  scale: 1,
  grayscale: false,
};

export type TracePreset = {
  id: string;
  label: string;
  hint: string;
  settings: TraceSettings;
};

export const tracePresets: TracePreset[] = [
  {
    id: "flat",
    label: "Flat color",
    hint: "Balanced default for logos and illustrations",
    settings: { ...defaultTraceSettings },
  },
  {
    id: "bw",
    label: "Black & white",
    hint: "Two-tone silhouette",
    settings: {
      ...defaultTraceSettings,
      numberofcolors: 2,
      pathomit: 12,
      blurradius: 2,
      grayscale: true,
    },
  },
  {
    id: "lineart",
    label: "Line art",
    hint: "Thin outlines, minimal fills",
    settings: {
      ...defaultTraceSettings,
      numberofcolors: 3,
      pathomit: 2,
      ltres: 0.6,
      qtres: 0.6,
      blurradius: 0,
      strokewidth: 1,
      grayscale: true,
    },
  },
  {
    id: "grayscale",
    label: "Grayscale",
    hint: "Tonal shading without color",
    settings: {
      ...defaultTraceSettings,
      numberofcolors: 6,
      pathomit: 16,
      blurradius: 2,
      grayscale: true,
    },
  },
  {
    id: "poster",
    label: "Poster",
    hint: "Bold chunky shapes, few colors",
    settings: {
      ...defaultTraceSettings,
      numberofcolors: 4,
      pathomit: 32,
      ltres: 2.5,
      qtres: 2.5,
      blurradius: 4,
    },
  },
  {
    id: "detailed",
    label: "Detailed photo",
    hint: "Rich palette, keeps fine shapes",
    settings: {
      ...defaultTraceSettings,
      numberofcolors: 24,
      pathomit: 4,
      ltres: 0.8,
      qtres: 0.8,
      blurradius: 1,
    },
  },
];


/**
 * Rasterize a data URL into ImageData. The image is first downscaled hard (which
 * averages away AI grain/noise) and then drawn back up to the working size, so the
 * tracer sees flat areas instead of thousands of speckles.
 */
async function toImageData(dataUrl: string, working = 512, denoise = 200): Promise<ImageData> {
  const img = new Image();
  img.crossOrigin = "anonymous";
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("Could not read the generated image"));
    img.src = dataUrl;
  });
  const ratio = Math.min(1, working / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * ratio));
  const h = Math.max(1, Math.round(img.height * ratio));

  const small = document.createElement("canvas");
  const smallRatio = Math.min(1, denoise / Math.max(w, h));
  small.width = Math.max(1, Math.round(w * smallRatio));
  small.height = Math.max(1, Math.round(h * smallRatio));
  const sctx = small.getContext("2d");
  if (!sctx) throw new Error("Canvas is unavailable in this browser");
  sctx.imageSmoothingEnabled = true;
  sctx.imageSmoothingQuality = "high";
  sctx.drawImage(img, 0, 0, small.width, small.height);

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable in this browser");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(small, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}


function desaturate(imageData: ImageData): ImageData {
  const d = imageData.data;
  for (let i = 0; i < d.length; i += 4) {
    const g = Math.round(0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!);
    d[i] = g;
    d[i + 1] = g;
    d[i + 2] = g;
  }
  return imageData;
}

export async function traceToSvg(dataUrl: string, settings: TraceSettings): Promise<string> {
  let imageData = await toImageData(dataUrl);
  if (settings.grayscale) imageData = desaturate(imageData);
  const svg = ImageTracer.imagedataToSVG(imageData, {
    ...settings,
    linefilter: true,
    viewbox: true,
    colorquantcycles: 4,
    blurdelta: 24,
    rightangleenhance: true,
  });
  return svg as string;
}

