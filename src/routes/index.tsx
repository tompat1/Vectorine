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

import { streamImage } from "@/lib/streamImage";
import { defaultTraceSettings, traceToSvg, type TraceSettings } from "@/lib/vectorize";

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
  const [svg, setSvg] = useState<string>("");
  const [settings, setSettings] = useState<TraceSettings>(defaultTraceSettings);
  const [presetId, setPresetId] = useState<string | null>("flat");
  const traceToken = useRef(0);

  const runTrace = useCallback(async (source: string, next: TraceSettings) => {
    const token = ++traceToken.current;
    setTracing(true);
    try {
      const out = await traceToSvg(source, next);
      if (token === traceToken.current) setSvg(out);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Tracing failed");
    } finally {
      if (token === traceToken.current) setTracing(false);
    }
  }, []);

  // Re-trace whenever the final image or the settings change.
  useEffect(() => {
    if (!raster || !isFinalFrame) return;
    const id = setTimeout(() => void runTrace(raster, settings), 180);
    return () => clearTimeout(id);
  }, [raster, isFinalFrame, settings, runTrace]);

  async function generate() {
    if (!prompt.trim() || generating) return;
    setGenerating(true);
    setSvg("");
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
          <span className="font-mono-token hidden text-xs text-muted-foreground sm:block">
            paths {pathCount} · {svgSize}
          </span>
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
                  <TabsTrigger value="raster">Source</TabsTrigger>
                  <TabsTrigger value="code">SVG code</TabsTrigger>
                </TabsList>
                <div className="flex items-center gap-2">
                  {tracing && <span className="text-xs text-muted-foreground">tracing…</span>}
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
                      {generating ? "Generating your image…" : "Your traced vector appears here."}
                    </p>
                  )}
                </div>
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
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-sm font-semibold">Trace settings</h2>
                <button
                  onClick={() => {
                    setSettings(defaultTraceSettings);
                    setPresetId("flat");
                  }}
                  className="text-xs text-muted-foreground transition-colors hover:text-primary"
                >
                  Reset
                </button>
              </div>
              <div className="mb-5">
                <TracePresets
                  activeId={presetId}
                  disabled={!raster || !isFinalFrame}
                  onSelect={(id, next) => {
                    setPresetId(id);
                    setSettings(next);
                  }}
                />
              </div>
              <TraceControls
                settings={settings}
                onChange={(next) => {
                  setPresetId(null);
                  setSettings(next);
                }}
                disabled={!raster || !isFinalFrame}
              />
            </section>

          </aside>
        </div>
      </main>
    </div>
  );
}
