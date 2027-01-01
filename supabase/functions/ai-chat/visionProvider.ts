// Which provider reads the page images. One setting decides it, and nothing else changes:
// the prompt, the request body, the answer shape and the usage logging all stay as they are,
// because Gemini is called through its OpenAI-compatible endpoint (/chat/completions).
//
//   VISION_PROVIDER = "groq"    (default, today's behaviour: the provider chain, unchanged)
//   VISION_PROVIDER = "gemini"  (page images go to Gemini, text stays on the normal chain)
//
// An unknown or empty value falls back to "groq": a typo must never quietly move students'
// pages to a provider that was not chosen.

export type VisionProvider = {
  name: string;
  base_url: string;
  api_key: string;
  model?: string;
  vision_model?: string;
  timeout_ms?: number;
  gemini?: boolean;
  openrouter?: boolean;
};

export type Env = (key: string) => string | undefined;

export const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai";
// Strongest vision model that is available on the free tier; Gemini 4 Carbon and 4 Neon are
// paid-tier only. Override with GEMINI_VISION_MODEL without touching code.
export const GEMINI_DEFAULT_VISION_MODEL = "gemini-3.5-flash";
// If the strong model is overloaded (Gemini answers 503 UNAVAILABLE under load) the function moves
// down the chain by itself, the same way it already moves between providers.
export const GEMINI_FALLBACK_VISION_MODEL = "gemini-2.5-flash";
// Gemini 4 and 3.8 models think before answering, and thinking is counted inside max_tokens: with
// the app's 1024-token cap the answer comes back empty. Thinking is turned off and the cap is
// raised for this provider only. Groq is untouched.
export const GEMINI_VISION_MAX_TOKENS = 4096;

// Copying a page is a different job from answering a maths question, and it goes to a different
// model: OpenRouter's free multimodal model, with qwen as the fallback.
export const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";
import { primaryFor, normaliseRoute, type RouteId } from "./modelRoutes.ts";

export const OPENROUTER_COPY_MODEL = "meta/muse-ember-1.1:free";
// This model thinks before it writes: with a small cap it spends the whole budget thinking and
// returns nothing. Measured: 2,048 tokens -> empty answer; 8,192 -> the full page.
export const OPENROUTER_COPY_MAX_TOKENS = 8192;

export function visionProviderName(env: Env): "groq" | "gemini" {
  const raw = (env("VISION_PROVIDER") ?? "").trim().toLowerCase();
  if (raw === "gemini") return "gemini";
  return "groq";
}

// Same filter the function used before, kept in one place so the default path cannot drift.
export function visionCapableProviders(providers: VisionProvider[]): VisionProvider[] {
  return providers.filter((p) => p.vision_model || p.name === "groq");
}

function geminiChain(env: Env): VisionProvider[] {
  const key = env("GEMINI_API_KEY");
  if (!key) return [];
  const base = env("GEMINI_BASE_URL") ?? GEMINI_BASE_URL;
  const primary = env("GEMINI_VISION_MODEL") ?? GEMINI_DEFAULT_VISION_MODEL;
  const fallback = env("GEMINI_VISION_FALLBACK") ?? GEMINI_FALLBACK_VISION_MODEL;
  const chain: VisionProvider[] = [{ name: "gemini", base_url: base, api_key: key, vision_model: primary, gemini: true }];
  if (fallback && fallback !== primary) {
    chain.push({ name: "gemini-fallback", base_url: base, api_key: key, vision_model: fallback, gemini: true });
  }
  return chain;
}

// Maths questions go to Gemini; everything else stays on the normal chain. The page itself cannot be
// read here, so the browser may send `math: true|false` for a page it already knows; when it does not,
// the wording of the question decides.
const MATH_WORDS = /(معادل|متباين|صيغة|قانون|احسب|أوجد|اوجد|ناتج|قيمة|جبر|هندس|مساحة|حجم|نسبة|تفاضل|تكامل|رياض|أعداد|اعداد|كسور|equation|formula|solve|compute|derivative|integral|algebra|[=<>≤≥√×÷±^])/;

// "Copy this page" requests: the app sends its transcription prompt as the system message, and this
// book is maths, so those pages go to Gemini first as well.
const COPY_PAGE = /careful copier|اكتب كل النص|انسخ|فرّغ|فرغ الصفحة/i;

function textOf(messages: any[]): { text: string; system: string } {
  let text = "", system = "";
  for (const m of messages ?? []) {
    const chunk = typeof m?.content === "string" ? m.content
      : Array.isArray(m?.content) ? m.content.filter((part: any) => part?.type === "text" && typeof part.text === "string").map((part: any) => part.text).join(" ")
      : "";
    if (m?.role === "system") system += " " + chunk;
    text += " " + chunk;
  }
  return { text, system };
}

// "Copy this page": the app sends its transcription prompt as the system message.
export function isCopyRequest(body: any, messages: any[]): boolean {
  if (body?.copy === true) return true;
  if (body?.copy === false) return false;
  const { text, system } = textOf(messages);
  return COPY_PAGE.test(system) || COPY_PAGE.test(text);
}

export function isMathRequest(body: any, messages: any[]): boolean {
  if (typeof body?.math === "boolean") return body.math;
  const { text } = textOf(messages);
  if (COPY_PAGE.test(text)) return true;
  return MATH_WORDS.test(text.slice(0, 4000));
}

// The route (which subject tab the book is in) picks the model. OPENROUTER_COPY_MODEL still
// overrides everything, so an emergency model swap stays a one-secret change.
function copyChain(env: Env, route: RouteId = "other"): VisionProvider[] {
  const key = env("OPENROUTER_API_KEY");
  if (!key) return [];
  return [{
    name: `openrouter-copy-${route}`,
    base_url: env("OPENROUTER_BASE_URL") ?? OPENROUTER_BASE_URL,
    api_key: key,
    vision_model: env("OPENROUTER_COPY_MODEL") ?? primaryFor(env, route),
    openrouter: true,
  }];
}

export function resolveVisionProviders(env: Env, providers: VisionProvider[], math = false, copy = false, subject?: unknown): VisionProvider[] {
  const route = normaliseRoute(subject);
  const normal = visionCapableProviders(providers);
  // An explicit VISION_PROVIDER=gemini still forces every picture to Gemini, for testing.
  if (visionProviderName(env) === "gemini") return geminiChain(env);
  // Copying a page: the free multimodal model first, then the normal chain (qwen) so a refusal or a
  // rate limit is answered by qwen inside the same request and the student never sees an error.
  // Copying a page: the subject tab's model first, then the cheap model, so a withdrawn model or
  // an exhausted quota is answered by the next one inside the same request.
  // Copying a page now goes to Gemini first: the free OpenRouter model behind copyChain was withdrawn
  // and every free vision model OpenRouter lists was unavailable when this was checked on 21 Dec 2026,
  // while Gemini copied the same page in full. The OpenRouter chain stays behind it as a fallback.
  if (copy) return [...geminiChain(env), ...copyChain(env, route), ...normal];
  // Maths questions: Gemini first, then the normal chain.
  if (math) return [...geminiChain(env), ...normal];
  return normal;
}

// Extra fields the Gemini OpenAI-compatible endpoint needs, and nothing for Groq.
export function visionBodyFor(provider: VisionProvider, maxTokens: number): Record<string, unknown> {
  if (provider?.openrouter) return { max_tokens: Math.max(maxTokens, OPENROUTER_COPY_MAX_TOKENS) };
  if (!provider?.gemini) return { max_tokens: maxTokens };
  return {
    max_tokens: Math.max(maxTokens, GEMINI_VISION_MAX_TOKENS),
    extra_body: { google: { thinking_config: { thinking_budget: 0 } } },
  };
}

// Gemini writes maths in LaTeX («$n \ge 180$»). Students should see «n ≥ 180», so the provider's
// text is turned back into plain symbols before it leaves the function. Only the Gemini path uses
// this; the Groq answer is returned exactly as before.
export function cleanModelText(input: string): string {
  let s = String(input ?? "");
  s = s.replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, "$1/$2");
  s = s.replace(/\\(?:ge|geq)\b/g, "≥").replace(/\\(?:le|leq)\b/g, "≤");
  s = s.replace(/\\times\b/g, "×").replace(/\\div\b/g, "÷").replace(/\\cdot\b/g, "·");
  // Set notation, which is most of this book: ⊂ ⊄ ∈ ∉ ∅ ∪ ∩, and the escaped braces around a set.
  s = s.replace(/\\not\\subset\b/g, "⊄").replace(/\\nsubset\b/g, "⊄");
  s = s.replace(/\\subseteq\b/g, "⊆").replace(/\\subset\b/g, "⊂");
  s = s.replace(/\\notin\b/g, "∉").replace(/\\in\b/g, "∈");
  s = s.replace(/\\emptyset\b/g, "∅").replace(/\\varnothing\b/g, "∅");
  s = s.replace(/\\cup\b/g, "∪").replace(/\\cap\b/g, "∩");
  s = s.replace(/\\\{/g, "{").replace(/\\\}/g, "}");
  s = s.replace(/\\lt\b/g, "<").replace(/\\gt\b/g, ">");
  s = s.replace(/\\neq\b/g, "≠").replace(/\\approx\b/g, "≈");
  s = s.replace(/\\left|\\right/g, "");
  // LaTeX spacing commands («\;» «\,» «\!» «\:») and markdown bold are shown to students as junk.
  s = s.replace(/\\[;,:!]/g, " ");
  s = s.replace(/\*\*/g, "");
  s = s.replace(/\\text\{([^{}]*)\}/g, "$1");
  s = s.replace(/\$+/g, "");
  s = s.replace(/\\\(|\\\)|\\\[|\\\]/g, "");
  s = s.replace(/\\[a-zA-Z]+\{([^{}]*)\}/g, "$1");
  s = s.replace(/\\[a-zA-Z]+/g, "");
  return s;
}
