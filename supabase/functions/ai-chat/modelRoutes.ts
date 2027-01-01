// Which model reads a page depends on the subject tab the book sits in.
// Every model id the app can call lives in this one file, so swapping a model is a one-line change.
//
// The paid maths model is OFF until the switch below is turned on. Nothing here spends money while
// MATHS_STRONG_ENABLED is "false": the maths route then uses the free model, and every route falls
// back to the cheap model the app already pays for through Groq.
//
// One change turns the paid maths model on: set the function secret
//   MATHS_STRONG_ENABLED = "true"
// That is the whole switch. With it on, the maths tab goes to MATHS_STRONG first and drops back to
// the free model, then to the cheap model, if it fails or runs out of quota.

export type RouteId = "maths" | "science" | "languages" | "other";

export const MODELS = {
  // Strong model for equations. Paid: needs OpenRouter credit. Only used when the switch is on.
  MATHS_STRONG: "meta/muse-ember-1.1",
  // The free multimodal model. Withdrawn by OpenRouter on 18 Dec 2026; kept here so the check below
  // can report it, and so switching back is one line when it returns.
  FREE_VISION: "meta/muse-ember-1.1:free",
  // Cheap model the app already uses through Groq; the last fallback on every route.
  CHEAP: "qwen/qwen3.8-27b",
} as const;

export const ROUTES: Record<RouteId, { primary: string; fallback: string }> = {
  maths: { primary: MODELS.MATHS_STRONG, fallback: MODELS.CHEAP },
  science: { primary: MODELS.FREE_VISION, fallback: MODELS.CHEAP },
  languages: { primary: MODELS.FREE_VISION, fallback: MODELS.CHEAP },
  other: { primary: MODELS.FREE_VISION, fallback: MODELS.CHEAP },
};

export const mathsStrongEnabled = (env: (k: string) => string | undefined): boolean =>
  (env("MATHS_STRONG_ENABLED") ?? "").trim().toLowerCase() === "true";

// What the maths route really uses right now: the paid model only when the switch is on.
export const primaryFor = (env: (k: string) => string | undefined, route: RouteId): string => {
  if (route === "maths" && !mathsStrongEnabled(env)) return MODELS.FREE_VISION;
  return ROUTES[route]?.primary ?? MODELS.FREE_VISION;
};

// Anything that is not one of the four tabs is treated as "other", so a new tab can never leave a
// request without a route.
export const normaliseRoute = (raw: unknown): RouteId => {
  const s = String(raw ?? "").trim().toLowerCase();
  return s === "maths" || s === "math" || s === "science" || s === "languages" || s === "other"
    ? (s === "math" ? "maths" : (s as RouteId))
    : "other";
};

// Every model id in the file, for the periodic existence check.
export const ALL_MODEL_IDS = (): string[] => Array.from(new Set(Object.values(MODELS)));
