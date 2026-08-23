import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { sharpPresets, type SharpSettings } from "@/lib/sharpTrace";

function Row({
  label,
  value,
  min,
  max,
  step,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  disabled: boolean;
  onChange: (v: number) => void;
}) {
  return (
    <div>
      <div className="mb-2 flex items-center justify-between text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-mono-token">{value}</span>
      </div>
      <Slider
        value={[value]}
        min={min}
        max={max}
        step={step}
        disabled={!!disabled}
        onValueChange={(v) => onChange(v[0] ?? value)}
      />
    </div>
  );
}

export function SharpPresetPicker({
  activeId,
  onSelect,
  disabled,
}: {
  activeId: string | null;
  onSelect: (id: string, settings: SharpSettings) => void;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        {sharpPresets.map((p) => {
          const active = p.id === activeId;
          return (
            <button
              key={p.id}
              type="button"
              disabled={!!disabled}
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
        {sharpPresets.find((p) => p.id === activeId)?.hint ??
          "Pick a starting point, then fine-tune."}
      </p>
    </div>
  );
}

export function SharpControls({
  settings,
  onChange,
  disabled,
}: {
  settings: SharpSettings;
  onChange: (next: SharpSettings) => void;
  disabled?: boolean;
}) {
  const set = <K extends keyof SharpSettings>(k: K, v: SharpSettings[K]) =>
    onChange({ ...settings, [k]: v });

  return (
    <div className="space-y-4">
      <Row
        label="Colors"
        value={settings.colors}
        min={2}
        max={24}
        step={1}
        disabled={!!disabled || settings.posterize}
        onChange={(v) => set("colors", v)}
      />
      <Row
        label="Detail (lower = sharper)"
        value={settings.detail}
        min={0.2}
        max={4}
        step={0.1}
        disabled={!!disabled}
        onChange={(v) => set("detail", v)}
      />
      <Row
        label="Smoothing"
        value={settings.smooth}
        min={0}
        max={1}
        step={0.05}
        disabled={!!disabled}
        onChange={(v) => set("smooth", v)}
      />
      <Row
        label="Corners"
        value={settings.corners}
        min={0}
        max={1}
        step={0.05}
        disabled={!!disabled}
        onChange={(v) => set("corners", v)}
      />
      <Row
        label="Min shape size"
        value={settings.minArea}
        min={1}
        max={400}
        step={1}
        disabled={!!disabled}
        onChange={(v) => set("minArea", v)}
      />
      <Row
        label="Noise cleanup"
        value={settings.despeckle}
        min={0}
        max={5}
        step={1}
        disabled={!!disabled}
        onChange={(v) => set("despeckle", v)}
      />
      <div className="flex items-center justify-between text-xs">
        <span className="text-muted-foreground">Grayscale</span>
        <Switch
          checked={settings.grayscale}
          disabled={!!disabled}
          onCheckedChange={(v) => set("grayscale", v)}
        />
      </div>
      <div className="flex items-center justify-between text-xs">
        <span className="text-muted-foreground">Pure black &amp; white</span>
        <Switch
          checked={settings.posterize}
          disabled={!!disabled}
          onCheckedChange={(v) => set("posterize", v)}
        />
      </div>
    </div>
  );
}
