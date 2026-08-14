import ImageTracer from "imagetracerjs";

export type TraceSettings = {
  numberofcolors: number;
  pathomit: number;
  ltres: number;
  qtres: number;
  blurradius: number;
  strokewidth: number;
  scale: number;
};

export const defaultTraceSettings: TraceSettings = {
  numberofcolors: 8,
  pathomit: 24,
  ltres: 1.5,
  qtres: 1.5,
  blurradius: 3,
  strokewidth: 0,
  scale: 1,
};

/** Rasterize a data URL into ImageData at a bounded working size. */
async function toImageData(dataUrl: string, maxSize = 640): Promise<ImageData> {
  const img = new Image();
  img.crossOrigin = "anonymous";
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("Could not read the generated image"));
    img.src = dataUrl;
  });
  const ratio = Math.min(1, maxSize / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * ratio));
  const h = Math.max(1, Math.round(img.height * ratio));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable in this browser");
  ctx.drawImage(img, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

export async function traceToSvg(dataUrl: string, settings: TraceSettings): Promise<string> {
  const imageData = await toImageData(dataUrl);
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
