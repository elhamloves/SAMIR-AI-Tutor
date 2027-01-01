// Guest picture reads: a visitor who has not signed in may have a page or two read,
// three pages per network per day, on the site's own key. Enough for a judge or a
// mentor on a phone to see that it works; not enough to be worth abusing.
//
// It speaks the same JSON as ai-chat (OpenAI-shaped), so the website can use it
// without knowing anything else changed.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-device-id",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

const GUEST_PAGES_PER_DAY = 3;
const MAX_IMAGES = 3;

type Provider = { name: string; base_url: string; api_key: string; model?: string; vision_model?: string; timeout_ms?: number };

function loadProviders(): Provider[] {
  const raw = Deno.env.get("AI_PROVIDERS");
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    if (Array.isArray(arr)) return arr.filter((p) => p?.name && p?.base_url && p?.api_key);
  } catch (_) { /* ignore */ }
  return [];
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const providers = loadProviders();
  if (providers.length === 0) return json({ error: "AI is not configured" }, 503);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
  const { messages, max_tokens, temperature } = body ?? {};
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > 60) return json({ error: "Bad messages" }, 400);

  // Count the page images in the request. A request with no images is only allowed
  // as the arithmetic check the tutor runs before it gives a verdict: two messages,
  // a few hundred tokens, nothing else.
  let images = 0;
  for (const m of messages) {
    if (m?.role === "user" && Array.isArray(m.content)) {
      for (const part of m.content) if (part?.type === "image_url") images++;
    }
  }
  const isVerifier = images === 0 && body?.verify === true && messages.length <= 2 && (Number(max_tokens) || 0) <= 400;
  if (images === 0 && !isVerifier) return json({ error: "Bad request" }, 400);
  if (images > MAX_IMAGES) return json({ error: "guest_cap", message: "A guest can have three pages read a day. Sign in (free) to read more." }, 429);

  // The network the request came from. Supabase sits behind a proxy, so the first
  // entry of x-forwarded-for is the caller.
  // Supabase's edge appends its own hops to x-forwarded-for, so the caller is the FIRST
  // entry; the later entries are the proxy, and keying on those would give every request
  // a different bucket and no cap at all. A caller can rewrite the first entry, which is
  // why this is a speed bump for casual overuse rather than a wall.
  const chain = String(req.headers.get("x-forwarded-for") || "").split(",").map((x) => x.trim()).filter(Boolean);
  const ip = chain[0]
    || String(req.headers.get("cf-connecting-ip") || "").trim()
    || String(req.headers.get("x-real-ip") || "").trim()
    || "unknown";

  const admin = createClient(url, service);
  const { data: total, error: cErr } = await admin.rpc("bump_guest_vision", { p_ip: ip, p_pages: images });
  if (cErr) return json({ error: "Usage check failed" }, 500);
  if ((Number(total) || 0) > GUEST_PAGES_PER_DAY) {
    return json({ error: "guest_cap", message: "A guest can have three pages read a day. Sign in (free) to read more." }, 429);
  }

  const VISION_MODEL = Deno.env.get("AI_VISION_MODEL") ?? "qwen/qwen3.8-27b";
  const reqBody = (m: string) => JSON.stringify({
    model: m,
    messages,
    max_tokens: Math.min(Number(max_tokens) || 1024, 1024),
    temperature: typeof temperature === "number" ? temperature : 0.2,
    stream: false,
  });

  const SKIP = new Set([401, 402, 403, 404, 408, 425, 429]);
  let lastStatus = 503;
  for (const p of providers) {
    if (!isVerifier && !(p.vision_model || p.name === "groq")) continue;
    let r: Response | null = null;
    let text = "";
    try {
      r = await fetch(`${p.base_url.replace(/\/+$/, "")}/chat/completions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${p.api_key}`, "Content-Type": "application/json" },
        body: reqBody(isVerifier ? (p.model ?? "openai/gpt-oss-120b") : ((p as any).vision_model ?? VISION_MODEL)),
        signal: AbortSignal.timeout(p.timeout_ms ?? 50000),
      });
      text = await r.text();
    } catch (_) { r = null; }
    if (r && r.ok) {
      try { await admin.rpc("log_ai_provider", { p_provider: (isVerifier ? p.name : p.name + "-guest-vision"), p_in: 0, p_out: 0, p_failed: false }); } catch (_) { /* counting never breaks an answer */ }
      return new Response(text, { status: 200, headers: { ...cors, "Content-Type": "application/json", "X-AI-Provider": (isVerifier ? p.name : p.name + "-guest-vision") } });
    }
    const status = r ? r.status : 503;
    lastStatus = status;
    if (r && !SKIP.has(status) && status < 500) return new Response(text, { status, headers: { ...cors, "Content-Type": "application/json" } });
  }
  return json({ error: "No provider available", detail: lastStatus }, lastStatus === 503 ? 503 : 429);
});
