export type ApiProvider = "auto" | "gemini" | "openrouter" | "openai" | "lovable";

export interface ApiConfig {
  provider: ApiProvider;
  apiKey: string;
}

const STORAGE_KEY = "vectorine_api_config";

export function getApiConfig(): ApiConfig {
  if (typeof window === "undefined") {
    return { provider: "auto", apiKey: "" };
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        provider: parsed.provider || "auto",
        apiKey: parsed.apiKey || "",
      };
    }
  } catch {
    /* fallback */
  }
  return { provider: "auto", apiKey: "" };
}

export function saveApiConfig(config: ApiConfig) {
  if (typeof window === "undefined") return;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
}

export function getApiHeaders(): Record<string, string> {
  const config = getApiConfig();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (config.apiKey.trim()) {
    headers["x-api-key"] = config.apiKey.trim();
  }
  if (config.provider && config.provider !== "auto") {
    headers["x-api-provider"] = config.provider;
  }
  return headers;
}
