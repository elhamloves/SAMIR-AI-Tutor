// Secure AI proxy: the Hugging Face key stays here (secret HF_TOKEN), never in the website.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

const DAILY_LIMIT = Number(Deno.env.get("AI_DAILY_LIMIT") ?? "300");
const ALLOWED_MODEL_PREFIXES = ["meta-llama/", "jais-ai/", "Qwen/", "google/", "mistralai/", "deepseek-ai/"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const hf = Deno.env.get("AI_API_KEY") ?? Deno.env.get("HF_TOKEN");
  const baseUrl = Deno.env.get("AI_BASE_URL") ?? "https://router.huggingface.co/v1";
  const forcedModel = Deno.env.get("AI_MODEL");
  if (!hf) return json({ error: "AI is not configured" }, 503);

  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const userClient = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data: u, error: uErr } = await userClient.auth.getUser(token);
  if (uErr || !u?.user) return json({ error: "Please sign in to use the AI tutor." }, 401);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
  const { model, messages, max_tokens, temperature } = body ?? {};
  if (typeof model !== "string" || !ALLOWED_MODEL_PREFIXES.some((p) => model.startsWith(p)) && !forcedModel) {
    return json({ error: "Model not allowed" }, 400);
  }
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > 60) return json({ error: "Bad messages" }, 400);
  const size = JSON.stringify(messages).length;
  if (size > 120000) return json({ error: "Message too large" }, 413);

  // Per-user daily limit (protects the free quota).
  const admin = createClient(url, service);
  const { data: used, error: lErr } = await admin.rpc("bump_ai_usage", { p_user: u.user.id });
  if (lErr) return json({ error: "Usage check failed" }, 500);
  if ((used as number) > DAILY_LIMIT) return json({ error: "Daily AI limit reached. Try again tomorrow." }, 429);

  const r = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${hf}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: forcedModel ?? model,
      messages,
      max_tokens: Math.min(Number(max_tokens) || 1024, 2048),
      temperature: typeof temperature === "number" ? temperature : 0.2,
      stream: false,
    }),
  });
  const text = await r.text();
  if (r.ok) {
    try {
      const usage = JSON.parse(text)?.usage;
      if (usage) await admin.rpc("log_ai_tokens", { p_user: u.user.id, p_in: usage.prompt_tokens ?? 0, p_out: usage.completion_tokens ?? 0 });
    } catch (_) { /* counting must never break an answer */ }
  }
  return new Response(text, { status: r.status, headers: { ...cors, "Content-Type": "application/json" } });
});
