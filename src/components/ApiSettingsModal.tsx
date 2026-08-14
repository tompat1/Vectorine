import { useState, useEffect } from "react";
import { Settings, Key, Check, Eye, EyeOff } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { getApiConfig, saveApiConfig, type ApiProvider } from "@/lib/apiConfig";

export function ApiSettingsModal() {
  const [open, setOpen] = useState(false);
  const [provider, setProvider] = useState<ApiProvider>("auto");
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [hasCustomKey, setHasCustomKey] = useState(false);

  useEffect(() => {
    if (open) {
      const cfg = getApiConfig();
      setProvider(cfg.provider);
      setApiKey(cfg.apiKey);
      setHasCustomKey(!!cfg.apiKey.trim());
    }
  }, [open]);

  useEffect(() => {
    const cfg = getApiConfig();
    setHasCustomKey(!!cfg.apiKey.trim());
  }, []);

  const handleSave = () => {
    saveApiConfig({ provider, apiKey: apiKey.trim() });
    setHasCustomKey(!!apiKey.trim());
    toast.success("API settings saved");
    setOpen(false);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="relative gap-2 border-border/80 bg-background/50 hover:bg-accent"
        >
          <Settings className="h-4 w-4 text-muted-foreground" />
          <span className="hidden sm:inline">API Settings</span>
          {hasCustomKey && (
            <span className="h-2 w-2 rounded-full bg-emerald-500 ring-2 ring-emerald-500/20" />
          )}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg font-bold">
            <Key className="h-5 w-5 text-primary" />
            AI Engine API Settings
          </DialogTitle>
          <DialogDescription>
            Provide your API key to enable AI Vectorization and AI Image Generation. You can also configure keys in your <code className="rounded bg-muted px-1.5 py-0.5 text-xs">.env</code> file.
          </DialogDescription>
        </DialogHeader>

        <div className="mt-2 space-y-4">
          <div className="space-y-2">
            <Label htmlFor="provider-select">Provider</Label>
            <Select
              value={provider}
              onValueChange={(val) => setProvider(val as ApiProvider)}
            >
              <SelectTrigger id="provider-select">
                <SelectValue placeholder="Select provider" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="auto">Auto-detect from key format / .env</SelectItem>
                <SelectItem value="gemini">Google Gemini (Recommended)</SelectItem>
                <SelectItem value="openrouter">OpenRouter</SelectItem>
                <SelectItem value="openai">OpenAI</SelectItem>
                <SelectItem value="lovable">Lovable Gateway</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="api-key-input">API Key</Label>
            <div className="relative">
              <Input
                id="api-key-input"
                type={showKey ? "text" : "password"}
                placeholder="AIzaSy... / sk-or-... / sk-..."
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                className="pr-10 font-mono text-xs"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="absolute right-0 top-0 h-full px-3 text-muted-foreground hover:text-foreground"
                onClick={() => setShowKey(!showKey)}
              >
                {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </Button>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Don&apos;t have a key? Get a free Google Gemini key at{" "}
              <a
                href="https://aistudio.google.com/app/apikey"
                target="_blank"
                rel="noreferrer"
                className="text-primary underline hover:text-primary/80"
              >
                aistudio.google.com
              </a>
            </p>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" onClick={handleSave} className="gap-1.5">
              <Check className="h-4 w-4" />
              Save Settings
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
