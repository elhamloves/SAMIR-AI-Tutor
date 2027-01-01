// Secure AI proxy: the provider keys stay here (server secrets), never in the website.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { resolveVisionProviders, visionBodyFor, cleanModelText, isMathRequest, isCopyRequest } from "./visionProvider.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-device-id",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

const DAILY_LIMIT = Number(Deno.env.get("AI_DAILY_LIMIT") ?? "300");
const GUEST_DAILY_LIMIT = Number(Deno.env.get("GUEST_DAILY_LIMIT") ?? "15");
type Provider = { name: string; base_url: string; api_key: string; model?: string; vision_model?: string; timeout_ms?: number };
// Provider chain from the server setting AI_PROVIDERS (JSON array, first = preferred), for example:
// [{"name":"ifm","base_url":"https://api.ifm.ai/v1","api_key":"...","model":"IFM/Jais-3-MoVA-36B-A4B"},
//  {"name":"groq","base_url":"https://api.groq.com/openai/v1","api_key":"...","model":"openai/gpt-oss-120b"}]
// One account per provider. Only add providers that do not train on prompts (these are students' questions).
// AI_PROVIDERS is the only source of providers. If it is missing or invalid the function answers
// "AI is not configured" instead of quietly switching to some other provider.
// Which app is calling, for usage accounting and for an app-specific provider set.
// The browser always sends Origin on a cross-origin call to this function; a server-side caller can
// send x-app instead. An unknown caller is counted as "unknown" and uses the shared providers.
const APP_BY_ORIGIN: Record<string, string> = {
  "samir-tutor-sigma.vercel.app": "samir",
  "samir-tutor-elhambarymeshmesh-1291.vercel.app": "samir",
  "nuswa.vercel.app": "nuswa",
  "nuswa-agent.vercel.app": "nuswa",
  "samir-care.vercel.app": "care",
};
function appName(req: Request): string {
  const explicit = (req.headers.get("x-app") ?? "").trim().toLowerCase();
  if (explicit) return explicit.slice(0, 32);
  const origin = (req.headers.get("origin") ?? "").trim();
  try {
    const host = new URL(origin).hostname.replace(/^www\./, "");
    if (APP_BY_ORIGIN[host]) return APP_BY_ORIGIN[host];
  } catch (_) { /* no origin header */ }
  return "unknown";
}

function loadProviders(envKey = "AI_PROVIDERS"): Provider[] {
  const raw = Deno.env.get(envKey);
  if (raw) {
    try {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) return arr.filter((p) => p?.name && p?.base_url && p?.api_key);
    } catch (_) { /* fall through */ }
    return [];
  }
  return [];
}
const forcedModel = Deno.env.get("AI_MODEL");
const ALLOWED_MODEL_PREFIXES = ["meta-llama/", "jais-ai/", "Qwen/", "google/", "mistralai/", "deepseek-ai/"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const app = appName(req);
  // Samir can run on its own provider set: set the secret AI_PROVIDERS_SAMIR (same JSON shape as
  // AI_PROVIDERS) and only calls from Samir use it. Until that secret exists this is exactly the
  // old single-chain behaviour. A separate Groq project key gives Samir its own usage and its own
  // rate-limit share; a second key on the same account would not.
  const appProviders = app === "samir" ? loadProviders("AI_PROVIDERS_SAMIR") : [];
  const providers = appProviders.length ? appProviders : loadProviders();
  if (providers.length === 0) return json({ error: "AI is not configured" }, 503);
  // Samir's own Groq project key: set the secret GROQ_API_KEY_SAMIR and only Samir's calls use it.
  // Only the credential changes; the models, the vision routing and every other provider stay as
  // they are, so a Samir request falls back exactly as before. A second key on the same Groq account
  // would not have given a separate quota - a key inside its own project does.
  const samirKey = app === "samir" ? (Deno.env.get("GROQ_API_KEY_SAMIR") ?? "").trim() : "";
  // Match by the Groq endpoint, not by the entry's name: the chain holds several Groq entries with
  // different models (gpt-oss-120b, gpt-oss-20b, qwen vision) and every one of them must move.
  if (samirKey) for (const p of providers) if (String(p.base_url ?? "").includes("api.groq.com")) p.api_key = samirKey;

  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const userClient = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${token}` } } });
  // A visitor without an account can still ask questions: text only, and only a small daily
  // allowance per device. Signed-in students keep their own limit.
  let authUser: any = null;
  if (token && token !== anon) {
    const { data: u } = await userClient.auth.getUser(token);
    authUser = u?.user ?? null;
  }
  const isGuest = !authUser;
  const deviceId = (req.headers.get("x-device-id") ?? "").trim();
  if (isGuest && !deviceId) return json({ error: "device_required", message: "This browser did not send a device id." }, 400);
  const sha256hex = async (v: string) =>
    Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v))))
      .map((b) => b.toString(16).padStart(2, "0")).join("");
  // A guest is counted by a hash of the device id (the guest_quota table she set up on 10 Dec):
  // 15 questions a day per device, plus a global daily ceiling so the free quota cannot run away.
  const userId: string = authUser?.id ?? "";
  const guestHash = isGuest ? await sha256hex("guest-device:" + deviceId) : "";

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
  const { model, messages, max_tokens, temperature } = body ?? {};
  // Vision requests (page images) go to the vision model. Hard caps: 3 images, 1024 output tokens.
  const vision = body?.vision === true;
  if (vision && isGuest) return json({ error: "vision_requires_sign_in", message: "Sign in to read pages from a photo." }, 403);
  const VISION_MODEL = Deno.env.get("AI_VISION_MODEL") ?? "qwen/qwen3.8-27b";
  const MAX_IMAGES = 3;
  // Each provider uses its own model from the server settings; the model sent by the website is ignored
  // when AI_PROVIDERS is set. In the old single-provider mode it must still look like a known model.
  if (!Deno.env.get("AI_PROVIDERS") && !Deno.env.get("AI_MODEL") &&
      (typeof model !== "string" || !ALLOWED_MODEL_PREFIXES.some((p) => model.startsWith(p)))) {
    return json({ error: "Model not allowed" }, 400);
  }
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > 60) return json({ error: "Bad messages" }, 400);
  let providersToUse = providers;
  if (vision) {
    let images = 0;
    for (const m of messages) {
      if (m?.role === "user" && Array.isArray(m.content)) {
        for (const part of m.content) {
          if (part?.type === "image_url") {
            const u = part?.image_url?.url;
            if (typeof u !== "string" || !/^data:image\/(jpeg|png|webp);base64,/.test(u)) return json({ error: "Bad image" }, 400);
            images++;
          } else if (part?.type !== "text" || typeof part.text !== "string") return json({ error: "Bad messages" }, 400);
        }
      } else if (typeof m?.content !== "string") return json({ error: "Bad messages" }, 400);
    }
    if (images < 1 || images > MAX_IMAGES) return json({ error: "Between 1 and 3 images are allowed" }, 400);
    if (JSON.stringify(messages).length > 3500000) return json({ error: "Message too large" }, 413);
    // Who reads the page images: VISION_PROVIDER decides ("groq" by default, "gemini" as the other
    // option). Unset means exactly what this function did before, so the default path is unchanged.
    // Maths goes to Gemini, everything else stays where it is; a Gemini refusal falls back to the
    // normal chain inside this same request.
    providersToUse = resolveVisionProviders((k) => Deno.env.get(k), providers, isMathRequest(body, messages), isCopyRequest(body, messages), (body as { subject?: unknown })?.subject);
    if (providersToUse.length === 0) return json({ error: "Vision is not configured" }, 503);
  } else {
    if (messages.some((m: any) => typeof m?.content !== "string")) return json({ error: "Bad messages" }, 400);
    const size = JSON.stringify(messages).length;
    if (size > 120000) return json({ error: "Message too large" }, 413);
  }

  const admin = createClient(url, service);

  // Free-trial rules (prepared, OFF until the secret TRIAL_ENFORCE=1 is set):
  // email confirmed AND phone verified, a question allowance per trial, and a soft per-network cap.
  if (!isGuest && Deno.env.get("TRIAL_ENFORCE") === "1") {
    const usr: any = authUser;
    const need: string[] = [];
    if (!usr.email_confirmed_at) need.push("email");
    if (!usr.phone_confirmed_at) need.push("phone");
    if (need.length) return json({ error: "verify_required", need }, 403);
    const salt = Deno.env.get("TRIAL_HASH_SALT") ?? "";
    const sha = async (v: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(salt + v))))
      .map((b) => b.toString(16).padStart(2, "0")).join("");
    const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim();
    const dev = req.headers.get("x-device-id") ?? "";
    const { data: tr, error: trErr } = await admin.rpc("use_trial_question", {
      p_user: userId,
      p_device: dev ? await sha(dev) : null,
      p_ip: ip ? await sha(ip) : null,
      p_max: Number(Deno.env.get("TRIAL_MAX_QUESTIONS") ?? "5"),
      p_ip_soft: Number(Deno.env.get("TRIAL_IP_SOFT") ?? "5"),
      p_ip_hard: Number(Deno.env.get("TRIAL_IP_HARD") ?? "60"),
    });
    if (trErr) return json({ error: "Usage check failed" }, 500);
    if (tr === "trial_over") return json({ error: "trial_over" }, 402);
    if (tr === "network_busy") return json({ error: "trial_check" }, 429);
  }

  // Per-user daily limit (protects the free quota).
  if (isGuest) {
    const { data: q, error: qErr } = await admin.rpc("bump_guest_quota", {
      p_guest: guestHash, p_limit: GUEST_DAILY_LIMIT, p_global_limit: 400,
    });
    if (qErr) return json({ error: "Usage check failed" }, 500);
    if (!(q as any)?.allowed) {
      if ((q as any)?.reason === "global") {
        return json({ error: "busy", message: "The free tutor is busy right now. Try again in a few minutes, or sign in." }, 429);
      }
      return json({ error: "guest_daily_limit", message: "Today's free questions are used up. Sign in to keep going." }, 429);
    }
  } else {
    const { data: used, error: lErr } = await admin.rpc("bump_ai_usage", { p_user: userId });
    if (lErr) return json({ error: "Usage check failed" }, 500);
    if ((used as number) > DAILY_LIMIT) return json({ error: "Daily AI limit reached. Try again tomorrow." }, 429);
  }

  const reqBody = (p: any, m: string) => JSON.stringify({
    model: m,
    messages,
    // Gemini needs its thinking switched off and a bigger cap (thinking is counted in max_tokens);
    // for every other provider this is exactly the old max_tokens.
    ...visionBodyFor(p, Math.min(Number(max_tokens) || 1024, vision ? 1024 : 2048)),
    temperature: typeof temperature === "number" ? temperature : 0.2,
    stream: false,
  });

  // Try providers in order. Move to the next one only when this one is out of quota, busy or broken
  // (429, 402, 408, 5xx, network error, timeout, or a bad/expired server key 401/403/404).
  // A bad request (400, 413, 422) is our problem, not the provider's: return it, do not try others.
  const SKIP = new Set([401, 402, 403, 404, 408, 425, 429]);
  let lastStatus = 503;
  for (const p of providersToUse) {
    let r: Response | null = null;
    let text = "";
    try {
      r = await fetch(`${p.base_url.replace(/\/+$/, "")}/chat/completions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${p.api_key}`, "Content-Type": "application/json" },
        body: reqBody(p, vision ? ((p as any).vision_model ?? VISION_MODEL) : (p.model ?? forcedModel ?? model)),
        signal: AbortSignal.timeout(p.timeout_ms ?? 50000),
      });
      text = await r.text();
    } catch (_) {
      r = null; // network error or timeout
    }
    if (r && r.ok) {
      let pin = 0, pout = 0;
      try {
        const usage = JSON.parse(text)?.usage;
        pin = usage?.prompt_tokens ?? 0; pout = usage?.completion_tokens ?? 0;
      } catch (_) { /* ignore */ }
      try {
        if (!isGuest && (pin || pout)) await admin.rpc("log_ai_tokens", { p_user: userId, p_in: pin, p_out: pout });
        await admin.rpc("log_ai_provider_app", { p_app: app, p_provider: vision ? p.name + "-vision" : p.name, p_in: pin, p_out: pout, p_failed: false });
      } catch (_) { /* counting must never break an answer */ }
      // Models answer maths in LaTeX (Gemini and qwen both do); turn it back into plain symbols
      // before the student sees it. Every provider goes through this, not only Gemini.
      let payload = text;
      try {
        const j = JSON.parse(text);
        const msg = j?.choices?.[0]?.message;
        if (typeof msg?.content === "string") { msg.content = cleanModelText(msg.content); payload = JSON.stringify(j); }
      } catch (_) { /* leave the answer as it came */ }
      return new Response(payload, { status: 200, headers: { ...cors, "Content-Type": "application/json", "X-AI-Provider": vision ? p.name + "-vision" : p.name } });
    }
    const status = r ? r.status : 503;
    lastStatus = status;
    if (r && !SKIP.has(status) && status < 500) {
      // bad request: do not fall through
      return new Response(text, { status, headers: { ...cors, "Content-Type": "application/json" } });
    }
    try { await admin.rpc("log_ai_provider_app", { p_app: app, p_provider: p.name, p_in: 0, p_out: 0, p_failed: true }); } catch (_) { /* ignore */ }
  }
  return json({ error: "The AI tutor is busy right now. Please try again in a minute." }, lastStatus === 429 ? 429 : 503);
});
