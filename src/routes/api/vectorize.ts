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
        const { image, notes } = (await request.json()) as { image?: string; notes?: string };
        if (!image) return new Response("Missing image", { status: 400 });

        const key = process.env["LOVABLE_API_KEY"];
        if (!key) return new Response("Missing LOVABLE_API_KEY", { status: 500 });

        const upstream = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
          method: "POST",
          headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model: "google/gemini-3.6-flash",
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
        const raw = json.choices?.[0]?.message?.content ?? "";
        const match = raw.match(/<svg[\s\S]*<\/svg>/i);
        if (!match) return new Response("The model did not return SVG", { status: 502 });

        return new Response(JSON.stringify({ svg: match[0] }), {
          headers: { "Content-Type": "application/json" },
        });
      },
    },
  },
});
