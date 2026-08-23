import { tracePresets, type TraceSettings } from "@/lib/vectorize";

export function TracePresets({
  activeId,
  onSelect,
  disabled = false,
}: {
  activeId: string | null;
  onSelect: (id: string, settings: TraceSettings) => void;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        {tracePresets.map((p) => {
          const active = p.id === activeId;
          return (
            <button
              key={p.id}
              type="button"
              disabled={disabled}
              title={p.hint}
              onClick={() => onSelect(p.id, { ...p.settings })}
              className={`rounded-md border px-3 py-2 text-left text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                active
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border text-muted-foreground hover:border-primary/60 hover:text-foreground"
              }`}
            >
              <span className="block font-medium">{p.label}</span>
            </button>
          );
        })}
      </div>
      <p className="text-xs text-muted-foreground">
        {tracePresets.find((p) => p.id === activeId)?.hint ??
          "Pick a starting point, then fine-tune."}
      </p>
    </div>
  );
}
