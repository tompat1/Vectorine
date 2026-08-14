import { useEffect, useState } from "react";
import type { SvgScore } from "@/lib/scoreSvg";

export type CompareEngine = "sharp" | "ai" | "classic";

const ENGINE_LABELS: Record<CompareEngine, string> = {
  sharp: "Sharp trace",
  ai: "AI vector",
  classic: "Classic",
};

type Props = {
  raster: string | null;
  rasterAlt: string;
  results: Record<CompareEngine, string>;
  engine: CompareEngine;
  busy?: boolean;
  onSelectEngine: (engine: CompareEngine) => void;
  scores?: Partial<Record<CompareEngine, SvgScore>>;
  autoPicking?: boolean;
  canAutoPick?: boolean;
  onAutoPick?: () => void;
};

/**
 * Side-by-side input vs. vector comparison with a quick A/B flip toggle
 * (button or the "C" key) and per-engine result switching.
 */
export function ComparePreview({
  raster,
  rasterAlt,
  results,
  engine,
  busy,
  onSelectEngine,
  scores = {},
  autoPicking,
  canAutoPick,
  onAutoPick,
}: Props) {
  const [mode, setMode] = useState<"split" | "flip">("split");
  const [flipSide, setFlipSide] = useState<"source" | "vector">("vector");

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement | null;
      if (el && /^(INPUT|TEXTAREA)$/.test(el.tagName)) return;
      if (e.key.toLowerCase() !== "c") return;
      e.preventDefault();
      if (mode === "split") setMode("flip");
      else setFlipSide((s) => (s === "source" ? "vector" : "source"));
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode]);

  const svg = results[engine];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(ENGINE_LABELS) as CompareEngine[]).map((id) => {
            const s = scores[id];
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectEngine(id)}
                className={`rounded-md border px-2.5 py-1 text-xs transition-colors ${
                  engine === id
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border text-muted-foreground hover:border-primary/60 hover:text-foreground"
                }`}
              >
                {ENGINE_LABELS[id]}
                {s ? (
                  <span className="font-mono-token ml-1.5 opacity-70">
                    {(s.score * 100).toFixed(0)}
                  </span>
                ) : results[id] ? (
                  ""
                ) : (
                  " ·"
                )}
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-2">
          {busy && <span className="text-xs text-muted-foreground">working…</span>}
          {onAutoPick && (
            <button
              type="button"
              onClick={onAutoPick}
              disabled={!canAutoPick || autoPicking}
              className="rounded-md border border-primary/60 bg-primary/10 px-2.5 py-1 text-xs text-primary transition-colors hover:bg-primary/20 disabled:opacity-40"
            >
              {autoPicking ? "Scoring…" : "Auto-pick best"}
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              mode === "split"
                ? setMode("flip")
                : setFlipSide((s) => (s === "source" ? "vector" : "source"))
            }
            className="rounded-md border border-border px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:border-primary/60 hover:text-foreground"
          >
            {mode === "split"
              ? "Quick toggle (C)"
              : `Showing ${flipSide === "source" ? "input" : "vector"} — flip (C)`}
          </button>
          {mode === "flip" && (
            <button
              type="button"
              onClick={() => setMode("split")}
              className="rounded-md border border-border px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:border-primary/60 hover:text-foreground"
            >
              Side by side
            </button>
          )}
        </div>
      </div>

      {mode === "split" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Frame label="Input image">
            <SourceView raster={raster} alt={rasterAlt} />
          </Frame>
          <Frame label={`${ENGINE_LABELS[engine]} SVG`}>
            <VectorView svg={svg} />
          </Frame>
        </div>
      ) : (
        <Frame label={flipSide === "source" ? "Input image" : `${ENGINE_LABELS[engine]} SVG`}>
          {flipSide === "source" ? (
            <SourceView raster={raster} alt={rasterAlt} />
          ) : (
            <VectorView svg={svg} />
          )}
        </Frame>
      )}

      {scores[engine] && (
        <p className="font-mono-token text-[11px] text-muted-foreground">
          quality {(scores[engine]!.score * 100).toFixed(0)}% · fidelity{" "}
          {(scores[engine]!.fidelity * 100).toFixed(1)}% · paths {scores[engine]!.paths} ·{" "}
          {(scores[engine]!.bytes / 1024).toFixed(1)} KB
        </p>
      )}
    </div>
  );
}

function Frame({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <p className="font-mono-token text-[11px] uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <div className="checker flex aspect-square items-center justify-center overflow-hidden rounded-lg border border-border">
        {children}
      </div>
    </div>
  );
}

function SourceView({ raster, alt }: { raster: string | null; alt: string }) {
  if (!raster) return <p className="text-sm text-muted-foreground">No image yet.</p>;
  return <img src={raster} alt={alt} className="h-full w-full object-contain" />;
}

function VectorView({ svg }: { svg: string }) {
  if (!svg)
    return (
      <p className="px-6 text-center text-sm text-muted-foreground">
        No result for this engine yet.
      </p>
    );
  return (
    <div
      className="h-full w-full [&>svg]:h-full [&>svg]:w-full"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
