import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";

interface UploadPanelProps {
  onImage: (dataUrl: string, name: string) => void;
  onError: (message: string) => void;
  fileName: string | null;
}

const MAX_BYTES = 10 * 1024 * 1024;

export function UploadPanel({ onImage, onError, fileName }: UploadPanelProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  function handleFile(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/") || file.type === "image/svg+xml") {
      onError("Please choose a raster image (PNG, JPG, WEBP or GIF).");
      return;
    }
    if (file.size > MAX_BYTES) {
      onError("That image is larger than 10 MB — try a smaller one.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => onImage(String(reader.result), file.name);
    reader.onerror = () => onError("Could not read that file.");
    reader.readAsDataURL(file);
  }

  return (
    <div>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          handleFile(e.dataTransfer.files?.[0]);
        }}
        onClick={() => inputRef.current?.click()}
        className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed px-4 py-10 text-center transition-colors ${
          dragging ? "border-primary bg-primary/5" : "border-border hover:border-primary/60"
        }`}
      >
        <p className="text-sm font-medium">Drop an image here</p>
        <p className="text-xs text-muted-foreground">PNG, JPG, WEBP or GIF · up to 10 MB</p>
        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          className="hidden"
          onChange={(e) => {
            handleFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>
      <div className="mt-3 flex items-center justify-between gap-3">
        <span className="truncate text-xs text-muted-foreground">
          {fileName ?? "No file selected"}
        </span>
        <Button size="sm" variant="secondary" onClick={() => inputRef.current?.click()}>
          Choose file
        </Button>
      </div>
    </div>
  );
}
