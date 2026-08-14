import { Slider } from "@/components/ui/slider";
import { Label } from "@/components/ui/label";
import type { TraceSettings } from "@/lib/vectorize";

type NumericKey = "numberofcolors" | "pathomit" | "ltres" | "qtres" | "blurradius" | "strokewidth";

type Field = {
  key: NumericKey;
  label: string;
  min: number;
  max: number;
  step: number;
  hint: string;
};

const FIELDS: Field[] = [
  { key: "numberofcolors", label: "Colors", min: 2, max: 48, step: 1, hint: "Palette size" },
  { key: "pathomit", label: "Detail", min: 0, max: 40, step: 1, hint: "Drop tiny shapes" },
  { key: "ltres", label: "Line fit", min: 0.01, max: 4, step: 0.01, hint: "Straight tolerance" },
  { key: "qtres", label: "Curve fit", min: 0.01, max: 4, step: 0.01, hint: "Curve tolerance" },
  { key: "blurradius", label: "Smoothing", min: 0, max: 5, step: 1, hint: "Pre-blur" },
  { key: "strokewidth", label: "Outline", min: 0, max: 3, step: 0.25, hint: "Stroke width" },
];

export function TraceControls({
  settings,
  onChange,
  disabled = false,
}: {
  settings: TraceSettings;
  onChange: (next: TraceSettings) => void;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-5">
      {FIELDS.map((f) => (
        <div key={f.key} className="space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <Label className="text-sm font-medium">{f.label}</Label>
            <span className="font-mono-token text-xs text-primary">{settings[f.key]}</span>
          </div>
          <Slider
            disabled={disabled}
            value={[settings[f.key]]}
            min={f.min}
            max={f.max}
            step={f.step}
            onValueChange={([v]) => onChange({ ...settings, [f.key]: v })}
          />
          <p className="text-xs text-muted-foreground">{f.hint}</p>
        </div>
      ))}
    </div>
  );
}
