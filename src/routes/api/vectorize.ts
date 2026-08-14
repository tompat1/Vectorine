import { createFileRoute } from "@tanstack/react-router";

const SYSTEM = `You are a master vector illustrator. You convert a raster image into clean, hand-crafted-looking SVG.

Rules:
- Output ONLY raw SVG markup. No markdown fences, no commentary.
- Root element: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">.
- Redraw the subject as deliberate geometry: a small number of large, smooth paths, ellipses, rects and polygons. Never emit thousands of tiny path segments.
- Flat fills (and simple linearGradient where it clearly helps). Keep the palette under 12 colors sampled from the image.
- Preserve composition, proportions, silhouette and colors so it reads as the same artwork.
- Aim for 10-80 shapes total. Valid, self-contained, renders standalone.`;

export const Route = createFileRoute("/api/vectorize")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { image, notes, apiKey: bodyKey, provider: bodyProvider } =
          (await request.json()) as {
            image?: string;
            notes?: string;
            apiKey?: string;
            provider?: string;
          };

        if (!image) return new Response("Missing image", { status: 400 });

        const headerKey = request.headers.get("x-api-key");
        const headerProvider = request.headers.get("x-api-provider");

        const apiKey =
          headerKey ||
          bodyKey ||
          process.env["GEMINI_API_KEY"] ||
          process.env["GOOGLE_API_KEY"] ||
          process.env["OPENROUTER_API_KEY"] ||
          process.env["OPENAI_API_KEY"] ||
          process.env["LOVABLE_API_KEY"];

        if (!apiKey) {
          return new Response(
            "Missing API key. Please set GEMINI_API_KEY, OPENROUTER_API_KEY, OPENAI_API_KEY, or LOVABLE_API_KEY in your .env file, or configure your API key in the app settings (⚙️ icon in header).",
            { status: 400 }
          );
        }

        let provider = headerProvider || bodyProvider || "auto";
        if (provider === "auto") {
          if (
            process.env["GEMINI_API_KEY"] ||
            process.env["GOOGLE_API_KEY"] ||
            apiKey.startsWith("AIza")
          ) {
            provider = "gemini";
          } else if (process.env["OPENROUTER_API_KEY"] || apiKey.startsWith("sk-or-")) {
            provider = "openrouter";
          } else if (process.env["OPENAI_API_KEY"] || apiKey.startsWith("sk-")) {
            provider = "openai";
          } else if (process.env["LOVABLE_API_KEY"]) {
            provider = "lovable";
          } else {
            provider = "gemini";
          }
        }

        let raw = "";

        if (provider === "gemini") {
          const parts = image.split(",");
          const headerPart = parts[0] || "";
          const base64Data = parts[1] || parts[0];
          const mimeTypeMatch = headerPart.match(/:(.*?);/);
          const mimeType = mimeTypeMatch ? mimeTypeMatch[1] : "image/png";

          const upstream = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                systemInstruction: { parts: [{ text: SYSTEM }] },
                contents: [
                  {
                    parts: [
                      {
                        text: `Recreate this image as clean editable SVG.${notes ? ` Extra direction: ${notes}` : ""}`,
                      },
                      { inlineData: { mimeType, data: base64Data } },
                    ],
                  },
                ],
              }),
            }
          );

          if (!upstream.ok) {
            const errText = await upstream.text().catch(() => "");
            return new Response(`Gemini API error (${upstream.status}): ${errText}`, {
              status: upstream.status,
            });
          }

          const json = (await upstream.json()) as {
            candidates?: { content?: { parts?: { text?: string }[] } }[];
          };
          raw = json.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
        } else {
          let targetUrl = "https://ai.gateway.lovable.dev/v1/chat/completions";
          let modelName = "google/gemini-2.5-flash";

          if (provider === "openrouter") {
            targetUrl = "https://openrouter.ai/api/v1/chat/completions";
            modelName = "google/gemini-2.5-flash";
          } else if (provider === "openai") {
            targetUrl = "https://api.openai.com/v1/chat/completions";
            modelName = "gpt-4o-mini";
          }

          const upstream = await fetch(targetUrl, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${apiKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              model: modelName,
              messages: [
                { role: "system", content: SYSTEM },
                {
                  role: "user",
                  content: [
                    {
                      type: "text",
                      text: `Recreate this image as clean editable SVG.${notes ? ` Extra direction: ${notes}` : ""}`,
                    },
                    { type: "image_url", image_url: { url: image } },
                  ],
                },
              ],
            }),
          });

          if (!upstream.ok) {
            const text = await upstream.text().catch(() => "");
            return new Response(text || "Vectorization failed", { status: upstream.status });
          }

          const json = (await upstream.json()) as {
            choices?: { message?: { content?: string } }[];
          };
          raw = json.choices?.[0]?.message?.content ?? "";
        }

        const match = raw.match(/<svg[\s\S]*<\/svg>/i);
        if (!match) return new Response("The model did not return SVG markup", { status: 502 });

        return new Response(JSON.stringify({ svg: match[0] }), {
          headers: { "Content-Type": "application/json" },
        });
      },
    },
  },
});
