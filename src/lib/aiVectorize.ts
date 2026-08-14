import { getApiHeaders } from "./apiConfig";

export async function aiVectorize(image: string, notes?: string): Promise<string> {
  const res = await fetch("/api/vectorize", {
    method: "POST",
    headers: getApiHeaders(),
    body: JSON.stringify({ image, notes }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(text || `AI vectorize failed (${res.status})`);
  }
  const json = (await res.json()) as { svg?: string };
  if (!json.svg) throw new Error("AI vectorize returned no SVG");
  return json.svg;
}
