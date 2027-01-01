// Samir decides what this student should revise tomorrow.
//
// Called by the app with the student's own session token. It reads only that student's rows
// (their mistakes notebook, the lessons they opened, their study days), asks the free model
// already configured in AI_PROVIDERS to choose and order at most three things with a short
// reason each, and writes the plan into study_plans for that student only.
//
// Cost control: one small call per student per local day, cached in the database. Rebuilding is
// allowed up to MAX_GENERATIONS times a day; after that, or when the model is unavailable, the
// plan comes from fixed rules with the same shape. No paid provider, no GPU.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

const MAX_ITEMS = 3;
const MAX_GENERATIONS = 3;
const LOOKBACK_DAYS = 21;

// The app already routes every AI call through the ai-chat function, which owns the free provider
// chain, the daily cap and the token accounting. The plan asks that function, so there is one place
// where a model is chosen and nothing extra to pay for.
const PLAN_MODELS = ["openai/gpt-oss-120b", "qwen/qwen3.8-27b"];

type Candidate = {
  id: string;
  kind: "mistake" | "lesson";
  title: string;
  detail: string;
  action: "mistakes" | "lesson";
  // facts used by the rules fallback, never sent to the model
  wrong: number;
  right: number;
  lastAt: string | null;
  pages: number;
  questions: number;
  lastDay: string | null;
};

type PlanItem = { id: string; kind: string; title: string; detail: string; reason: string; action: string };

const L = {
  ar: {
    mistakeReason: (w: number, days: number) =>
      days <= 1 ? `غلطتها امبارح، لسه محتاجة تثبيت.` : `غلطتها ${w} مرة وآخر مرة ${days} يوم.`,
    lessonPages: (p: number) => `فتحت ${p} صفحة منها وأسئلتك عنها قليلة.`,
    lessonStale: (d: number) => `بقالك ${d} يوم ما رجعتهاش.`,
    lessonFresh: () => `لسه بدأت فيها، كمّلها.`,
    note: "خطة بكره",
  },
  en: {
    mistakeReason: (w: number, days: number) =>
      days <= 1 ? `You got this wrong yesterday, it needs one more pass.` : `Wrong ${w} time${w === 1 ? "" : "s"}, last seen ${days} day${days === 1 ? "" : "s"} ago.`,
    lessonPages: (p: number) => `You opened ${p} pages and asked little about them.`,
    lessonStale: (d: number) => `Not touched for ${d} days.`,
    lessonFresh: () => `You just started this one, finish it.`,
    note: "Tomorrow's plan",
  },
  es: {
    mistakeReason: (w: number, days: number) =>
      days <= 1 ? `Lo fallaste ayer, necesita otro repaso.` : `Fallado ${w} ve${w === 1 ? "z" : "ces"}, la última hace ${days} día${days === 1 ? "" : "s"}.`,
    lessonPages: (p: number) => `Abriste ${p} páginas y preguntaste poco sobre ellas.`,
    lessonStale: (d: number) => `Sin tocarlo desde hace ${d} días.`,
    lessonFresh: () => `Acabas de empezar, termínalo.`,
    note: "Plan de mañana",
  },
};

const dayDiff = (from: string | null, toDay: string) => {
  if (!from) return 0;
  const a = Date.parse(from.length <= 10 ? `${from}T00:00:00Z` : from);
  const b = Date.parse(`${toDay}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.max(0, Math.round((b - a) / 86400000));
};
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const localDay = (tz: string, offsetDays = 0) => {
  try {
    const now = new Date(Date.now() + offsetDays * 86400000);
    return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  } catch {
    const now = new Date(Date.now() + offsetDays * 86400000);
    return now.toISOString().slice(0, 10);
  }
};

// Fixed rules: the same decision shape, decided without the model. Used when there is no model,
// when the model's answer does not check out, or when the day's rebuilds are used up.
function rulesPlan(cands: Candidate[], lang: string, today: string): PlanItem[] {
  const t = L[(lang in L ? lang : "en") as keyof typeof L];
  const out: PlanItem[] = [];
  const mistakes = cands.filter((c) => c.kind === "mistake")
    .sort((a, b) => (b.wrong - a.wrong) || (Date.parse(a.lastAt || "0") - Date.parse(b.lastAt || "0")));
  for (const m of mistakes.slice(0, 2)) {
    out.push({
      id: m.id, kind: m.kind, title: m.title, detail: m.detail, action: m.action,
      reason: cut(t.mistakeReason(Math.max(1, m.wrong), dayDiff(m.lastAt, today)), 110),
    });
  }
  // One lesson: the one opened most with the fewest questions, else the one left alone longest.
  const lessons = cands.filter((c) => c.kind === "lesson")
    .sort((a, b) => (b.pages - b.questions * 2) - (a.pages - a.questions * 2));
  const stale = [...lessons].sort((a, b) => dayDiff(b.lastDay, today) - dayDiff(a.lastDay, today))[0];
  const lesson = lessons[0] && dayDiff(lessons[0].lastDay, today) <= 2 ? lessons[0] : (stale || lessons[0]);
  if (lesson && out.length < MAX_ITEMS && !out.some((i) => i.id === lesson.id)) {
    const gap = dayDiff(lesson.lastDay, today);
    out.push({
      id: lesson.id, kind: lesson.kind, title: lesson.title, detail: lesson.detail, action: lesson.action,
      reason: cut(gap >= 5 ? t.lessonStale(gap) : (lesson.pages > 0 ? t.lessonPages(lesson.pages) : t.lessonFresh()), 110),
    });
  }
  for (const m of mistakes.slice(2)) {
    if (out.length >= MAX_ITEMS) break;
    if (out.some((i) => i.id === m.id)) continue;
    out.push({
      id: m.id, kind: m.kind, title: m.title, detail: m.detail, action: m.action,
      reason: cut(t.mistakeReason(Math.max(1, m.wrong), dayDiff(m.lastAt, today)), 110),
    });
  }
  return out.slice(0, MAX_ITEMS);
}

function parseModelJSON(s: string): { items?: Array<{ id?: string; reason?: string }>; note?: string } | null {
  const m = s.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try { return JSON.parse(m[0]); } catch { return null; }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");

  const userClient = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data: u, error: uErr } = await userClient.auth.getUser(token);
  if (uErr || !u?.user) return json({ error: "Please sign in first." }, 401);
  const uid = u.user.id;

  let body: any = {};
  try { body = await req.json(); } catch { /* empty body is fine */ }
  const force = body?.force === true;

  const db = createClient(url, service, { auth: { persistSession: false } });

  const { data: prof } = await db.from("samir_profiles").select("lang,timezone").eq("user_id", uid).maybeSingle();
  const tz = (prof?.timezone as string) || "UTC";
  const lang = (prof?.lang as string) || "en";
  const today = localDay(tz);
  const tomorrow = localDay(tz, 1);

  const hourInfo = await db.rpc("study_hour_pattern", { p_uid: uid, p_tz: tz, p_days: 30 }).then(
    (r) => r.data as { hour?: number; source?: string; events?: number; days?: number } | null,
    () => null,
  );

  const { data: existing } = await db.from("study_plans")
    .select("plan_date,items,source,generations,note,updated_at")
    .eq("user_id", uid).eq("plan_date", tomorrow).maybeSingle();

  const respond = (row: { items: PlanItem[]; source: string; note?: string | null; generations?: number }, state = "ok") =>
    json({
      plan_date: tomorrow,
      items: row.items ?? [],
      source: row.source,
      note: row.note ?? null,
      state,
      generations: row.generations ?? 1,
      hour: hourInfo?.hour ?? 19,
      hour_source: hourInfo?.source ?? "default",
      history_events: hourInfo?.events ?? 0,
      history_days: hourInfo?.days ?? 0,
      can_rebuild: (row.generations ?? 1) < MAX_GENERATIONS,
    });

  if (existing && !force) return respond(existing as any);

  // ---- what this student actually did ----
  const fromDay = localDay(tz, -LOOKBACK_DAYS);
  const [{ data: mistakes }, { data: files }, { data: days }] = await Promise.all([
    db.from("mistakes")
      .select("qkey,lesson,question,wrong_count,right_count,last_at")
      .eq("user_id", uid).lt("right_count", 2)
      .order("wrong_count", { ascending: false }).order("last_at", { ascending: true })
      .limit(10),
    db.from("study_day_files")
      .select("file_key,label,pages,questions,day")
      .eq("user_id", uid).gte("day", fromDay)
      .order("day", { ascending: false }).limit(80),
    db.from("study_days").select("day,questions,seconds").eq("user_id", uid).gte("day", fromDay),
  ]);

  const byFile = new Map<string, Candidate>();
  for (const f of files ?? []) {
    const key = String(f.file_key || "").slice(0, 200);
    if (!key) continue;
    const pages = Array.isArray(f.pages) ? f.pages.length : 0;
    const prev = byFile.get(key);
    if (prev) {
      prev.pages += pages;
      prev.questions += Number(f.questions || 0);
      if (!prev.lastDay || String(f.day) > prev.lastDay) { prev.lastDay = String(f.day); prev.detail = String(f.label || key); }
    } else {
      byFile.set(key, {
        id: `f:${key}`, kind: "lesson", title: cut(String(f.label || key), 90), detail: "",
        action: "lesson", wrong: 0, right: 0, lastAt: null,
        pages, questions: Number(f.questions || 0), lastDay: String(f.day || "") || null,
      });
    }
  }

  const cands: Candidate[] = [];
  for (const m of mistakes ?? []) {
    cands.push({
      id: `m:${m.qkey}`, kind: "mistake",
      title: cut(String(m.question || ""), 120),
      detail: cut(String(m.lesson || ""), 60),
      action: "mistakes", wrong: Number(m.wrong_count || 0), right: Number(m.right_count || 0),
      lastAt: m.last_at ? String(m.last_at) : null, pages: 0, questions: 0, lastDay: null,
    });
  }
  for (const f of [...byFile.values()].sort((a, b) => (b.pages - b.questions) - (a.pages - a.questions)).slice(0, 4)) cands.push(f);

  const activeDays = new Set((days ?? []).filter((d) => Number(d.questions) > 0).map((d) => String(d.day))).size;
  const questionsRecent = (days ?? []).reduce((s, d) => s + Number(d.questions || 0), 0);

  if (cands.length === 0) {
    return json({
      plan_date: tomorrow, items: [], source: "none", state: "empty", generations: 0,
      hour: hourInfo?.hour ?? 19, hour_source: hourInfo?.source ?? "default",
      history_events: hourInfo?.events ?? 0, history_days: hourInfo?.days ?? 0, can_rebuild: true,
    });
  }

  const generations = Number(existing?.generations ?? 0);
  const rules = () => rulesPlan(cands, lang, today);
  const noModel = !Deno.env.get("AI_PROVIDERS");

  // Rebuilds for the day are used up, or no model is configured: decide with the fixed rules.
  if ((force && generations >= MAX_GENERATIONS) || noModel) {
    const items = rules();
    const row = { items, source: "rules", note: null, generations: Math.max(1, generations + (force ? 1 : 0)) };
    await db.from("study_plans").upsert({
      user_id: uid, plan_date: tomorrow, items, source: "rules", note: null,
      generations: Math.min(MAX_GENERATIONS, row.generations), updated_at: new Date().toISOString(),
    }, { onConflict: "user_id,plan_date" });
    return respond(row, noModel ? "no_model" : "rules");
  }

  // ---- ask the app's own AI path to choose and order ----
  const list = cands.map((c) => ({
    id: c.id,
    type: c.kind,
    text: c.title,
    lesson: c.detail || undefined,
    wrong: c.kind === "mistake" ? c.wrong : undefined,
    pages: c.kind === "lesson" ? c.pages : undefined,
    questions: c.kind === "lesson" ? c.questions : undefined,
    last: c.lastAt ? c.lastAt.slice(0, 10) : (c.lastDay || undefined),
  }));
  const langName = lang === "ar" ? "Arabic" : lang === "es" ? "Spanish" : "English";
  const sys = [
    "You are Samir, a study coach for one student. You choose what that student revises tomorrow.",
    `Reply in ${langName}. Use only the facts in the list: never invent questions, lessons or numbers.`,
    `Pick at most ${MAX_ITEMS} items and order them, the most important first.`,
    "Prefer the mistakes they got wrong most, and a lesson they opened but barely asked about.",
    "One short reason per item (max 90 characters), concrete, second person, no praise, no emoji.",
    'Reply with JSON only: {"items":[{"id":"<id from the list>","reason":"<why tomorrow>"}]}',
  ].join(" ");
  const usr = JSON.stringify({
    today, plan_for: tomorrow, app_language: lang,
    student: { active_days_last_3_weeks: activeDays, questions_last_3_weeks: questionsRecent },
    candidates: list,
  });

  let text = "";
  let usedModel: string | null = null;
  for (const model of PLAN_MODELS) {
    try {
      const r = await fetch(`${url}/functions/v1/ai-chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, apikey: anon },
        body: JSON.stringify({
          model,
          messages: [{ role: "system", content: sys }, { role: "user", content: usr }],
          max_tokens: 700, temperature: 0.2,
        }),
        signal: AbortSignal.timeout(30000),
      });
      if (!r.ok) continue;
      const j = await r.json().catch(() => null);
      const got = j?.choices?.[0]?.message?.content ?? "";
      if (got.trim()) { text = got; usedModel = model; break; }
    } catch (e) {
      console.error("plan ai-chat call failed", model, (e as Error)?.message);
    }
  }

  let items: PlanItem[] | null = null;
  let parsed: { items?: Array<{ id?: string; reason?: string }>; note?: string } | null = null;
  if (text) parsed = parseModelJSON(text);
  if (parsed && Array.isArray(parsed.items)) {
    const seen = new Set<string>();
    const picked: PlanItem[] = [];
    for (const it of parsed.items) {
      const c = cands.find((x) => x.id === String(it?.id ?? ""));
      if (!c || seen.has(c.id)) continue;
      seen.add(c.id);
      const reason = cut(String(it?.reason ?? "").replace(/\s+/g, " ").trim(), 110);
      picked.push({ id: c.id, kind: c.kind, title: c.title, detail: c.detail, action: c.action, reason });
      if (picked.length >= MAX_ITEMS) break;
    }
    // A reason is the point of the plan: an item without one takes the rules' wording.
    if (picked.length > 0) {
      const fallback = rulesPlan(cands, lang, today);
      items = picked.map((p) => ({
        ...p,
        reason: p.reason || fallback.find((f) => f.id === p.id)?.reason || "",
      }));
    }
  }

  const source = items ? "ai" : "rules";
  const finalItems = items ?? rules();
  const nextGen = Math.min(MAX_GENERATIONS, Math.max(1, generations + (force ? 1 : 0)));
  await db.from("study_plans").upsert({
    user_id: uid, plan_date: tomorrow, items: finalItems, source,
    model: items ? usedModel : null,
    generations: nextGen, note: parsed?.note ? cut(String(parsed.note), 200) : null,
    updated_at: new Date().toISOString(),
  }, { onConflict: "user_id,plan_date" });

  return respond({ items: finalItems, source, note: parsed?.note ?? null, generations: nextGen },
    items ? "ok" : "rules_fallback");
});
