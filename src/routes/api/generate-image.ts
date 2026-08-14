import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/generate-image")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { prompt, stream = true, apiKey: bodyKey, provider: bodyProvider } =
          (await request.json()) as {
            prompt: string;
            stream?: boolean;
            apiKey?: string;
            provider?: string;
          };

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
            provider = "openai";
          }
        }

        if (provider === "gemini") {
          const upstream = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/imagen-3.0-generate-002:generateImages?key=${apiKey}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                prompt: { text: prompt },
                config: { numberOfImages: 1, aspectRatio: "1:1", outputMimeType: "image/png" },
              }),
            }
          );
          if (!upstream.ok) {
            const errText = await upstream.text().catch(() => "");
            return new Response(`Gemini Imagen error (${upstream.status}): ${errText}`, {
              status: upstream.status,
            });
          }
          const json = (await upstream.json()) as {
            generatedImages?: { image?: { imageBytes?: string } }[];
          };
          const b64 = json.generatedImages?.[0]?.image?.imageBytes;
          if (!b64) return new Response("No image returned from Gemini", { status: 502 });

          return new Response(JSON.stringify({ data: [{ b64_json: b64 }] }), {
            headers: { "Content-Type": "application/json" },
          });
        }

        if (provider === "openai") {
          const upstream = await fetch("https://api.openai.com/v1/images/generations", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${apiKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              model: "dall-e-3",
              prompt,
              size: "1024x1024",
              n: 1,
              response_format: "b64_json",
            }),
          });
          if (!upstream.ok) {
            return new Response(await upstream.text(), { status: upstream.status });
          }
          return new Response(upstream.body, {
            headers: { "Content-Type": "application/json" },
          });
        }

        const targetUrl =
          provider === "openrouter"
            ? "https://openrouter.ai/api/v1/images/generations"
            : "https://ai.gateway.lovable.dev/v1/images/generations";

        const upstream = await fetch(targetUrl, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: provider === "openrouter" ? "recraft-ai/recraft-v3" : "openai/gpt-image-2",
            prompt,
            quality: "low",
            size: "1024x1024",
            n: 1,
            ...(stream && provider === "lovable" ? { stream: true, partial_images: 1 } : {}),
          }),
        });

        if (!upstream.ok || !upstream.body) {
          return new Response(await upstream.text(), { status: upstream.status });
        }

        if (!stream || provider !== "lovable") {
          return new Response(upstream.body, {
            headers: { "Content-Type": "application/json" },
          });
        }

        return new Response(upstream.body, {
          headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" },
        });
      },
    },
  },
});
