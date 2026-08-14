import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Toaster } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TraceControls } from "@/components/vector/TraceControls";
import { TracePresets } from "@/components/vector/TracePresets";
import { UploadPanel } from "@/components/vector/UploadPanel";
import { ComparePreview } from "@/components/vector/ComparePreview";

import { ApiSettingsModal } from "@/components/ApiSettingsModal";
import { SharpControls, SharpPresetPicker } from "@/components/vector/SharpControls";
import { streamImage } from "@/lib/streamImage";
import { aiVectorize } from "@/lib/aiVectorize";
import {
  defaultSharpSettings,
  sharpTraceDataUrl,
  type SharpSettings,
} from "@/lib/sharpTrace";
import { defaultTraceSettings, traceToSvg, type TraceSettings } from "@/lib/vectorize";
import { scoreSvg, type SvgScore } from "@/lib/scoreSvg";

type Engine = "sharp" | "ai" | "classic";

const ENGINE_NAMES: Record<Engine, string> = {
  sharp: "Sharp trace",
  ai: "AI vector",
  classic: "Classic",
};

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Vectorine — AI Image to SVG Editor" },
      {
        name: "description",
        content:
          "Describe an image, generate it with AI, then trace it into clean editable SVG vectors you can tune and download.",
      },
      { property: "og:title", content: "Vectorine — AI Image to SVG Editor" },
      {
        property: "og:description",
        content:
          "Generate an image from a prompt and instantly convert it into an editable, downloadable SVG.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

const PRESETS = [
  "A minimal fox head logo, bold flat shapes, three colors",
  "Retro sun and mountain badge, thick outlines, poster style",
  "Geometric hummingbird icon, flat vector, high contrast",
];

function Index() {
  const [prompt, setPrompt] = useState<string>(PRESETS[0] ?? "");
  const [raster, setRaster] = useState<string | null>(null);
  const [uploadName, setUploadName] = useState<string | null>(null);
  const [isFinalFrame, setIsFinalFrame] = useState(false);

  const [generating, setGenerating] = useState(false);
  const [tracing, setTracing] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [results, setResults] = useState<Record<Engine, string>>({
    sharp: "",
    ai: "",
    classic: "",
  });
  const [settings, setSettings] = useState<TraceSettings>(defaultTraceSettings);
  const [sharp, setSharp] = useState<SharpSettings>(defaultSharpSettings);
  const [presetId, setPresetId] = useState<string | null>("flat");
  const [engine, setEngine] = useState<Engine>("sharp");
  const [autoPicking, setAutoPicking] = useState(false);
  const [scores, setScores] = useState<Partial<Record<Engine, SvgScore>>>({});
  const traceToken = useRef(0);

  const svg = results[engine];
  const setSvg = useCallback(
    (value: string) => setResults((prev) => ({ ...prev, [engine]: value })),
    [engine],
  );

  const runTrace = useCallback(
    async (source: string, mode: Engine, classic: TraceSettings, sharpCfg: SharpSettings) => {
      if (mode === "ai") return;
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

  const runAiVector = useCallback(async () => {
    if (!raster || aiBusy) return;
    setAiBusy(true);
    const pending = toast.loading("Redrawing as vector with AI…");
    try {
      const out = await aiVectorize(raster, prompt.trim() || undefined);
      setResults((prev) => ({ ...prev, ai: out }));
      toast.success("AI vector ready", { id: pending });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "AI vectorize failed", { id: pending });
    } finally {
      setAiBusy(false);
    }
  }, [raster, aiBusy, prompt]);

  // Selecting the AI engine kicks off a redraw automatically when we have none yet.
  useEffect(() => {
    if (engine !== "ai" || !raster || !isFinalFrame || results.ai || aiBusy) return;
    void runAiVector();
  }, [engine, raster, isFinalFrame, results.ai, aiBusy, runAiVector]);

  /**
   * Traces with every non-AI engine, scores each result against the source
   * bitmap and switches to the winner. An existing AI result joins the contest
   * but is never generated here (that costs a model call).
   */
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
      if (results.ai) candidates.push(["ai", results.ai]);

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



  async function generate() {
    if (!prompt.trim() || generating) return;
    setGenerating(true);
    setResults({ sharp: "", ai: "", classic: "" });
    setRaster(null);
    setIsFinalFrame(false);
    setUploadName(null);

    try {
      await streamImage("/api/generate-image", prompt.trim(), (dataUrl, isFinal) => {
        setRaster(dataUrl);
        if (isFinal) setIsFinalFrame(true);
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Image generation failed");
    } finally {
      setGenerating(false);
    }
  }

  const svgSize = useMemo(() => (svg ? `${(svg.length / 1024).toFixed(1)} KB` : "—"), [svg]);
  const pathCount = useMemo(() => (svg.match(/<path/g) ?? []).length, [svg]);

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
            <span className="flex h-8 w-8 items-center justify-center rounded-md bg-primary font-display text-sm font-bold text-primary-foreground">
              V
            </span>
            <div>
              <p className="text-sm font-semibold tracking-tight">Vectorine</p>
              <p className="text-xs text-muted-foreground">AI image → editable SVG</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="font-mono-token hidden text-xs text-muted-foreground sm:block">
              paths {pathCount} · {svgSize}
            </span>
            <ApiSettingsModal />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-6 py-10">
        <h1 className="max-w-3xl text-4xl font-bold leading-[1.05] sm:text-5xl">
          Describe it, generate it,{" "}
          <span className="text-primary">trace it into clean vectors.</span>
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
                  {(tracing || aiBusy) && (
                    <span className="text-xs text-muted-foreground">
                      {aiBusy ? "AI redrawing…" : "tracing…"}
                    </span>
                  )}
                  <Button size="sm" variant="secondary" disabled={!svg} onClick={download}>
                    Download SVG
                  </Button>
                </div>
              </div>

              <TabsContent value="vector" className="mt-4">
                <div className="checker flex aspect-square items-center justify-center overflow-hidden rounded-lg border border-border">
                  {svg ? (
                    <div
                      className="h-full w-full [&>svg]:h-full [&>svg]:w-full"
                      dangerouslySetInnerHTML={{ __html: svg }}
                    />
                  ) : (
                    <p className="px-8 text-center text-sm text-muted-foreground">
                      {generating
                        ? "Generating your image…"
                        : aiBusy
                          ? "The AI illustrator is redrawing your image…"
                          : "Your traced vector appears here."}
                    </p>
                  )}
                </div>
              </TabsContent>

              <TabsContent value="compare" className="mt-4">
                <ComparePreview
                  raster={raster}
                  rasterAlt={
                    uploadName ? `Uploaded source image ${uploadName}` : "AI generated source image"
                  }
                  results={results}
                  engine={engine}
                  busy={tracing || aiBusy || autoPicking}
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
                      alt={uploadName ? `Uploaded source image ${uploadName}` : "AI generated source image"}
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
              <Tabs defaultValue="prompt">
                <TabsList>
                  <TabsTrigger value="prompt">Prompt</TabsTrigger>
                  <TabsTrigger value="upload">Upload</TabsTrigger>
                </TabsList>

                <TabsContent value="prompt" className="mt-4">
                  <Textarea
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    rows={4}
                    className="resize-none text-sm"
                    placeholder="A minimal mountain badge, flat shapes…"
                  />
                  <div className="mt-3 flex flex-wrap gap-2">
                    {PRESETS.map((p) => (
                      <button
                        key={p}
                        onClick={() => setPrompt(p)}
                        className="rounded-full border border-border px-3 py-1 text-xs text-muted-foreground transition-colors hover:border-primary hover:text-primary"
                      >
                        {p.split(",")[0]}
                      </button>
                    ))}
                  </div>
                  <Button className="mt-4 w-full" onClick={generate} disabled={generating}>
                    {generating ? "Generating…" : "Generate & vectorize"}
                  </Button>
                </TabsContent>

                <TabsContent value="upload" className="mt-4">
                  <UploadPanel
                    fileName={uploadName}
                    onError={(m) => toast.error(m)}
                    onImage={(dataUrl, name) => {
                      setUploadName(name);
                      setSvg("");
                      setRaster(dataUrl);
                      setIsFinalFrame(true);
                    }}
                  />
                </TabsContent>
              </Tabs>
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

              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ["sharp", "Sharp trace", "Curve tracer built for clean flat shapes"],
                    ["ai", "AI vector", "A model redraws the image as hand-made SVG"],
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


              {engine === "ai" ? (
                <div className="mt-4 space-y-3">
                  <p className="text-xs text-muted-foreground">
                    Sends the source image to an AI illustrator that redraws it with a handful of
                    smooth, editable shapes — best for logos, icons and simple scenes.
                  </p>
                  <Button
                    className="w-full"
                    onClick={() => void runAiVector()}
                    disabled={!raster || !isFinalFrame || aiBusy}
                  >
                    {aiBusy ? "Redrawing…" : results.ai ? "Redraw with AI" : "Vectorize with AI"}
                  </Button>
                </div>
              ) : engine === "sharp" ? (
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
