import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Minus, Plus, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Toaster } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TraceControls } from "@/components/vector/TraceControls";
import { TracePresets } from "@/components/vector/TracePresets";
import { UploadPanel } from "@/components/vector/UploadPanel";
import { ComparePreview } from "@/components/vector/ComparePreview";

import { SharpControls, SharpPresetPicker } from "@/components/vector/SharpControls";
import { defaultSharpSettings, sharpTraceDataUrl, type SharpSettings } from "@/lib/sharpTrace";
import { defaultTraceSettings, traceToSvg, type TraceSettings } from "@/lib/vectorize";
import { scoreSvg, type SvgScore } from "@/lib/scoreSvg";

type Engine = "sharp" | "classic";

const ENGINE_NAMES: Record<Engine, string> = {
  sharp: "Sharp trace",
  classic: "Classic",
};

export function App() {
  const [raster, setRaster] = useState<string | null>(null);
  const [uploadName, setUploadName] = useState<string | null>(null);
  const [isFinalFrame, setIsFinalFrame] = useState(false);

  const [tracing, setTracing] = useState(false);
  const [results, setResults] = useState<Record<Engine, string>>({
    sharp: "",
    classic: "",
  });
  const [settings, setSettings] = useState<TraceSettings>(defaultTraceSettings);
  const [sharp, setSharp] = useState<SharpSettings>(defaultSharpSettings);
  const [presetId, setPresetId] = useState<string | null>("flat");
  const [engine, setEngine] = useState<Engine>("sharp");
  const [autoPicking, setAutoPicking] = useState(false);
  const [scores, setScores] = useState<Partial<Record<Engine, SvgScore>>>({});
  const [vectorZoom, setVectorZoom] = useState(1);
  const [isVectorDragging, setIsVectorDragging] = useState(false);
  const traceToken = useRef(0);
  const vectorPreviewRef = useRef<HTMLDivElement | null>(null);
  const vectorDragRef = useRef({
    pointerId: -1,
    x: 0,
    y: 0,
    scrollLeft: 0,
    scrollTop: 0,
  });

  const svg = results[engine];
  const setSvg = useCallback(
    (value: string) => setResults((prev) => ({ ...prev, [engine]: value })),
    [engine],
  );

  const runTrace = useCallback(
    async (source: string, mode: Engine, classic: TraceSettings, sharpCfg: SharpSettings) => {
      const token = ++traceToken.current;
      setTracing(true);
      try {
        const out =
          mode === "sharp"
            ? await sharpTraceDataUrl(source, sharpCfg)
            : await traceToSvg(source, classic);
        if (token === traceToken.current) setResults((prev) => ({ ...prev, [mode]: out }));
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Tracing failed");
      } finally {
        if (token === traceToken.current) setTracing(false);
      }
    },
    [],
  );

  // Re-trace whenever the final image, engine or the settings change.
  useEffect(() => {
    if (!raster || !isFinalFrame) return;
    const id = setTimeout(() => void runTrace(raster, engine, settings, sharp), 180);
    return () => clearTimeout(id);
  }, [raster, isFinalFrame, engine, settings, sharp, runTrace]);

  // Traces with every engine, scores each result against the source bitmap and switches to the winner.
  async function autoPick() {
    if (!raster || !isFinalFrame || autoPicking) return;
    setAutoPicking(true);
    setScores({});
    try {
      const [sharpSvg, classicSvg] = await Promise.all([
        sharpTraceDataUrl(raster, sharp),
        traceToSvg(raster, settings),
      ]);
      const candidates: [Engine, string][] = [
        ["sharp", sharpSvg],
        ["classic", classicSvg],
      ];

      setResults((prev) => ({ ...prev, sharp: sharpSvg, classic: classicSvg }));

      const scored = await Promise.all(
        candidates.map(async ([id, markup]) => [id, await scoreSvg(raster, markup)] as const),
      );
      const next: Partial<Record<Engine, SvgScore>> = {};
      for (const [id, s] of scored) next[id] = s;
      setScores(next);

      const winner = scored.reduce((best, cur) => (cur[1].score > best[1].score ? cur : best));
      setEngine(winner[0]);
      toast.success(
        `Auto-picked ${ENGINE_NAMES[winner[0]]} — quality ${(winner[1].score * 100).toFixed(0)}%`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Auto-pick failed");
    } finally {
      setAutoPicking(false);
    }
  }

  const svgSize = useMemo(() => (svg ? `${(svg.length / 1024).toFixed(1)} KB` : "—"), [svg]);
  const pathCount = useMemo(() => (svg.match(/<path/g) ?? []).length, [svg]);
  const zoomPercent = Math.round(vectorZoom * 100);
  const canDragVector = Boolean(svg && vectorZoom > 1);
  const zoomSurfaceSize = `${Math.max(vectorZoom, 1) * 100}%`;

  useEffect(() => {
    const preview = vectorPreviewRef.current;
    if (!preview || !svg) return;

    requestAnimationFrame(() => {
      preview.scrollLeft = (preview.scrollWidth - preview.clientWidth) / 2;
      preview.scrollTop = (preview.scrollHeight - preview.clientHeight) / 2;
    });
  }, [svg, vectorZoom]);

  const startVectorDrag = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (!canDragVector || event.button !== 0) return;
      const preview = vectorPreviewRef.current;
      if (!preview) return;
      event.preventDefault();
      vectorDragRef.current = {
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        scrollLeft: preview.scrollLeft,
        scrollTop: preview.scrollTop,
      };
      preview.setPointerCapture(event.pointerId);
      setIsVectorDragging(true);
    },
    [canDragVector],
  );

  const dragVector = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (!isVectorDragging || event.pointerId !== vectorDragRef.current.pointerId) return;
      const preview = vectorPreviewRef.current;
      if (!preview) return;
      const dx = event.clientX - vectorDragRef.current.x;
      const dy = event.clientY - vectorDragRef.current.y;
      preview.scrollLeft = vectorDragRef.current.scrollLeft - dx;
      preview.scrollTop = vectorDragRef.current.scrollTop - dy;
    },
    [isVectorDragging],
  );

  const stopVectorDrag = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    const preview = vectorPreviewRef.current;
    if (preview?.hasPointerCapture(event.pointerId)) {
      preview.releasePointerCapture(event.pointerId);
    }
    setIsVectorDragging(false);
    vectorDragRef.current.pointerId = -1;
  }, []);

  function download() {
    const blob = new Blob([svg], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "vectorine.svg";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="min-h-screen surface-glow">
      <Toaster />
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-6 py-5">
          <div className="flex items-center gap-3">
            <img
              src="/vectorine_logo_dark.webp"
              alt="Vectorine"
              className="h-14 sm:h-16 w-auto object-contain transition-opacity hover:opacity-90"
            />
          </div>
          <div className="flex items-center gap-3">
            <span className="font-mono-token hidden text-xs text-muted-foreground sm:block">
              paths {pathCount} · {svgSize}
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-6 py-10">
        <h1 className="max-w-3xl text-4xl font-bold leading-[1.05] sm:text-5xl">
          Upload an image, <span className="text-primary">trace it into clean vectors.</span>
        </h1>
        <p className="mt-4 max-w-xl text-sm text-muted-foreground">
          Every shape becomes a real SVG path — tune the tracer, edit the markup, download the file.
        </p>

        <div className="mt-8 grid gap-6 lg:grid-cols-[1.4fr_1fr]">
          <section className="panel p-5">
            <Tabs defaultValue="vector">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <TabsList>
                  <TabsTrigger value="vector">Vector</TabsTrigger>
                  <TabsTrigger value="compare">Compare</TabsTrigger>
                  <TabsTrigger value="raster">Source</TabsTrigger>
                  <TabsTrigger value="code">SVG code</TabsTrigger>
                </TabsList>
                <div className="flex items-center gap-2">
                  {tracing && <span className="text-xs text-muted-foreground">tracing…</span>}
                  <div className="hidden items-center gap-1 rounded-md border border-border bg-background/60 p-1 sm:flex">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7"
                      title="Zoom out"
                      aria-label="Zoom out"
                      disabled={vectorZoom <= 0.5}
                      onClick={() =>
                        setVectorZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))
                      }
                    >
                      <Minus className="h-4 w-4" />
                    </Button>
                    <span className="font-mono-token min-w-12 text-center text-[11px] text-muted-foreground">
                      {zoomPercent}%
                    </span>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7"
                      title="Zoom in"
                      aria-label="Zoom in"
                      disabled={vectorZoom >= 4}
                      onClick={() =>
                        setVectorZoom((z) => Math.min(4, Number((z + 0.25).toFixed(2))))
                      }
                    >
                      <Plus className="h-4 w-4" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7"
                      title="Reset zoom"
                      aria-label="Reset zoom"
                      disabled={vectorZoom === 1}
                      onClick={() => setVectorZoom(1)}
                    >
                      <RotateCcw className="h-4 w-4" />
                    </Button>
                  </div>
                  <Button size="sm" variant="secondary" disabled={!svg} onClick={download}>
                    Download SVG
                  </Button>
                </div>
              </div>

              <TabsContent value="vector" className="mt-4">
                <div
                  ref={vectorPreviewRef}
                  className={`checker aspect-square overflow-auto rounded-lg border border-border ${
                    canDragVector
                      ? isVectorDragging
                        ? "cursor-grabbing select-none"
                        : "cursor-grab"
                      : ""
                  }`}
                  onPointerDown={startVectorDrag}
                  onPointerMove={dragVector}
                  onPointerUp={stopVectorDrag}
                  onPointerCancel={stopVectorDrag}
                  onLostPointerCapture={() => setIsVectorDragging(false)}
                >
                  {svg ? (
                    <div
                      className="relative h-full w-full shrink-0 touch-none"
                      style={{
                        width: zoomSurfaceSize,
                        height: zoomSurfaceSize,
                      }}
                    >
                      <div
                        className="h-full w-full [&>svg]:h-full [&>svg]:w-full"
                        style={
                          vectorZoom < 1
                            ? {
                                position: "absolute",
                                left: "50%",
                                top: "50%",
                                width: `${vectorZoom * 100}%`,
                                height: `${vectorZoom * 100}%`,
                                transform: "translate(-50%, -50%)",
                              }
                            : undefined
                        }
                        dangerouslySetInnerHTML={{ __html: svg }}
                      />
                    </div>
                  ) : (
                    <p className="px-8 text-center text-sm text-muted-foreground">
                      Your traced vector appears here.
                    </p>
                  )}
                </div>
                <div className="mt-3 flex items-center justify-center gap-1 rounded-md border border-border bg-background/60 p-1 sm:hidden">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8"
                    title="Zoom out"
                    aria-label="Zoom out"
                    disabled={vectorZoom <= 0.5}
                    onClick={() =>
                      setVectorZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))
                    }
                  >
                    <Minus className="h-4 w-4" />
                  </Button>
                  <span className="font-mono-token min-w-14 text-center text-xs text-muted-foreground">
                    {zoomPercent}%
                  </span>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8"
                    title="Zoom in"
                    aria-label="Zoom in"
                    disabled={vectorZoom >= 4}
                    onClick={() => setVectorZoom((z) => Math.min(4, Number((z + 0.25).toFixed(2))))}
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8"
                    title="Reset zoom"
                    aria-label="Reset zoom"
                    disabled={vectorZoom === 1}
                    onClick={() => setVectorZoom(1)}
                  >
                    <RotateCcw className="h-4 w-4" />
                  </Button>
                </div>
              </TabsContent>

              <TabsContent value="compare" className="mt-4">
                <ComparePreview
                  raster={raster}
                  rasterAlt={uploadName ? `Uploaded source image ${uploadName}` : "Source image"}
                  results={results}
                  engine={engine}
                  busy={tracing || autoPicking}
                  onSelectEngine={setEngine}
                  scores={scores}
                  autoPicking={autoPicking}
                  onAutoPick={autoPick}
                  canAutoPick={Boolean(raster && isFinalFrame)}
                />
              </TabsContent>

              <TabsContent value="raster" className="mt-4">
                <div className="checker flex aspect-square items-center justify-center overflow-hidden rounded-lg border border-border">
                  {raster ? (
                    <img
                      src={raster}
                      alt={uploadName ? `Uploaded source image ${uploadName}` : "Source image"}
                      className={
                        isFinalFrame
                          ? "h-full w-full object-contain blur-0 transition-[filter] duration-500"
                          : "h-full w-full object-contain blur-2xl transition-[filter] duration-500"
                      }
                    />
                  ) : (
                    <p className="text-sm text-muted-foreground">No image yet.</p>
                  )}
                </div>
              </TabsContent>

              <TabsContent value="code" className="mt-4">
                <Textarea
                  value={svg}
                  onChange={(e) => setSvg(e.target.value)}
                  spellCheck={false}
                  placeholder="SVG markup will show up here — edit it and the preview updates."
                  className="font-mono-token h-[420px] resize-none text-xs leading-relaxed"
                />
              </TabsContent>
            </Tabs>
          </section>

          <aside className="space-y-6">
            <section className="panel p-5">
              <h2 className="mb-3 text-sm font-semibold">Source Image</h2>
              <UploadPanel
                fileName={uploadName}
                onError={(m) => toast.error(m)}
                onImage={(dataUrl, name) => {
                  setUploadName(name);
                  setResults({ sharp: "", classic: "" });
                  setSvg("");
                  setRaster(dataUrl);
                  setIsFinalFrame(true);
                  setScores({});
                }}
              />
              <div className="mt-4 rounded-md border border-border bg-muted/20 p-3 text-xs leading-relaxed text-muted-foreground">
                <p className="font-medium text-foreground">Source quality matters</p>
                <p className="mt-1">
                  Vector tracing can only follow detail that exists in the pixels. For fine lines,
                  lettering, small icons, or texture, start with a large, sharp image. Around
                  1000-2000 px on the shortest side gives the tracer enough information to separate
                  edges cleanly.
                </p>
                <p className="mt-2">
                  Tiny or blurry images still trace, but small details may merge, wobble, or
                  disappear. If that happens, upload a higher-resolution source or simplify the
                  image before tracing.
                </p>
              </div>
            </section>

            <section className="panel p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold">Engine</h2>
                <button
                  onClick={() => {
                    setSettings(defaultTraceSettings);
                    setSharp(defaultSharpSettings);
                    setPresetId("flat");
                  }}
                  className="text-xs text-muted-foreground transition-colors hover:text-primary"
                >
                  Reset
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ["sharp", "Sharp trace", "Curve tracer built for clean flat shapes"],
                    ["classic", "Classic", "Original pixel tracer"],
                  ] as [Engine, string, string][]
                ).map(([id, label, hint]) => (
                  <button
                    key={id}
                    type="button"
                    title={hint}
                    onClick={() => setEngine(id)}
                    className={`rounded-md border px-2 py-2 text-xs transition-colors ${
                      engine === id
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border text-muted-foreground hover:border-primary/60 hover:text-foreground"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="mt-3 flex items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  className="flex-1"
                  disabled={!raster || !isFinalFrame || autoPicking}
                  onClick={autoPick}
                >
                  {autoPicking ? "Comparing engines…" : "Auto-pick best"}
                </Button>
                {scores[engine] && (
                  <span className="font-mono-token text-xs text-muted-foreground">
                    {(scores[engine]!.score * 100).toFixed(0)}%
                  </span>
                )}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Traces with every engine, scores each result against the source image (fidelity plus
                path/file compactness) and switches to the winner.
              </p>

              {engine === "sharp" ? (
                <div className="mt-5 space-y-5">
                  <SharpPresetPicker
                    activeId={presetId}
                    disabled={!raster || !isFinalFrame}
                    onSelect={(id, next) => {
                      setPresetId(id);
                      setSharp(next);
                    }}
                  />
                  <SharpControls
                    settings={sharp}
                    disabled={!raster || !isFinalFrame}
                    onChange={(next) => {
                      setPresetId(null);
                      setSharp(next);
                    }}
                  />
                </div>
              ) : (
                <div className="mt-5 space-y-5">
                  <TracePresets
                    activeId={presetId}
                    disabled={!raster || !isFinalFrame}
                    onSelect={(id, next) => {
                      setPresetId(id);
                      setSettings(next);
                    }}
                  />
                  <TraceControls
                    settings={settings}
                    onChange={(next) => {
                      setPresetId(null);
                      setSettings(next);
                    }}
                    disabled={!raster || !isFinalFrame}
                  />
                </div>
              )}
            </section>
          </aside>
        </div>
      </main>
    </div>
  );
}
