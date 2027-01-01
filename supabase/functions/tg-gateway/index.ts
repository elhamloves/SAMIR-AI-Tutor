// Samir on Telegram: the agent's gateway, one message a day.
//
// It goes out at each student's own learned study hour and carries, in order: the numbers they were
// already getting (today's questions, minutes and pages, the streak, the coins), the plan for
// tomorrow, and the app's address as a tap. Same account as the site (tg_links.user_id -> auth user),
// so plan, mistakes and coins are the same rows in both places.
//
// Separate from telegram-report (bot conversation, /report on demand) and daily-nudge (browser push,
// dormant). Nothing here overwrites them.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

type Candidate = {
  chat_id: string;
  user_id: string;
  lang: string | null;
  timezone: string | null;
  local_hour: number;
  learned_hour: number;
  hour_source: string | null;
  learned_days: number | null;
  plan_day: string | null;
  plan_items: Array<Record<string, unknown>> | null;
};

type Report = {
  lang?: string | null;
  streak?: number;
  local_date?: string | null;
  today?: { questions?: number; minutes?: number; pages?: number };
  coins?: { balance?: number; today?: number };
  plan?: { count?: number; items?: Array<Record<string, unknown>> };
};

const APP_URL = "https://samir-tutor-sigma.vercel.app";
const V2_URL = "https://samir-v2.vercel.app";
const V2_SHOWN = "samir-v2.vercel.app";

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

function escapeHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function hourLabel(hour: number, lang: string) {
  const locale = lang === "ar" ? "ar-EG" : lang === "es" ? "es-ES" : "en-US";
  try {
    return new Intl.DateTimeFormat(locale, { hour: "numeric", hour12: true, timeZone: "UTC" })
      .format(new Date(Date.UTC(2020, 0, 1, hour, 0, 0)));
  } catch {
    return `${hour}:00`;
  }
}

function dateLabel(day: string | null | undefined, lang: string) {
  if (!day) return "";
  const locale = lang === "ar" ? "ar-EG" : lang === "es" ? "es-ES" : "en-GB";
  try {
    return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" })
      .format(new Date(`${day}T12:00:00Z`));
  } catch {
    return day;
  }
}

function compose(c: Candidate, rep: Report | null) {
  const planItems = Array.isArray(rep?.plan?.items) && rep!.plan!.items!.length
    ? rep!.plan!.items!
    : (Array.isArray(c.plan_items) ? c.plan_items : []);
  const rawTitles = planItems
    .map((it) => String((it as Record<string, unknown>)?.title ?? (it as Record<string, unknown>)?.detail ?? "").trim())
    .filter(Boolean);

  // One language in the message: if the plan itself is Arabic, write Arabic whatever is stored.
  const planIsArabic = rawTitles.some((t) => /[\u0600-\u06FF]/.test(t));
  const lang = planIsArabic ? "ar" : (c.lang ?? rep?.lang ?? "en").toLowerCase();
  const ar = lang === "ar";
  const es = lang === "es";

  const nf = new Intl.NumberFormat(ar ? "ar-EG" : es ? "es-ES" : "en-GB");
  const num = (n: number) => {
    try { return nf.format(n); } catch { return String(n); }
  };
  const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
  // Arabic counts in four forms: 1, 2, 3-10, and 0 or 11+.
  const arWord = (n: number, one: string, two: string, few: string, many: string) => {
    const m = n % 100;
    if (n === 1) return one;
    if (n === 2) return two;
    if (m >= 3 && m <= 10) return few;
    return many;
  };
  const countWord = (n: number, arForms: [string, string, string, string], enOne: string, enMany: string, esOne: string, esMany: string) =>
    ar ? arWord(n, ...arForms) : es ? plural(n, esOne, esMany) : plural(n, enOne, enMany);

  const minutes = Number(rep?.today?.minutes ?? 0);
  const questions = Number(rep?.today?.questions ?? 0);
  const pages = Number(rep?.today?.pages ?? 0);
  const streak = Number(rep?.streak ?? 0);
  const coins = Number(rep?.coins?.balance ?? 0);
  const day = dateLabel(rep?.local_date ?? c.plan_day, lang);

  const lines: string[] = [];
  // 1. The numbers she was already getting.
  const head = ar ? `📊 تقرير النهارده${day ? ` · ${day}` : ""}` : es ? `📊 Informe de hoy${day ? ` · ${day}` : ""}` : `📊 Today's report${day ? ` · ${day}` : ""}`;
  lines.push(head);
  lines.push(
    ar
      ? `${num(questions)} ${countWord(questions, ["سؤال", "سؤالين", "أسئلة", "سؤال"], "", "", "", "")} · ${num(minutes)} ${countWord(minutes, ["دقيقة", "دقيقتين", "دقائق", "دقيقة"], "", "", "", "")} · ${num(pages)} ${countWord(pages, ["صفحة", "صفحتين", "صفحات", "صفحة"], "", "", "", "")}`
      : es
        ? `${num(questions)} ${plural(questions, "pregunta", "preguntas")} · ${num(minutes)} ${plural(minutes, "minuto", "minutos")} · ${num(pages)} ${plural(pages, "página", "páginas")}`
        : `${num(questions)} ${plural(questions, "question", "questions")} · ${num(minutes)} ${plural(minutes, "minute", "minutes")} · ${num(pages)} ${plural(pages, "page", "pages")}`,
  );
  const badges: string[] = [];
  if (streak > 0) {
    badges.push(
      ar ? `🔥 ${num(streak)} ${countWord(streak, ["يوم", "يومين", "أيام", "يوم"], "", "", "", "")} متتالي`
        : es ? `🔥 racha de ${num(streak)} ${plural(streak, "día", "días")}`
        : `🔥 ${num(streak)} ${plural(streak, "day", "days")} streak`,
    );
  }
  badges.push(ar ? `🪙 ${num(coins)} ${countWord(coins, ["عملة", "عملتين", "عملات", "عملة"], "", "", "", "")}` : es ? `🪙 ${num(coins)} ${plural(coins, "moneda", "monedas")}` : `🪙 ${num(coins)} ${plural(coins, "coin", "coins")}`);
  lines.push(badges.join(" · "));

  // 2. Tomorrow's plan.
  lines.push("");
  lines.push(ar ? "📋 خطة بكره" : es ? "📋 El plan de mañana" : "📋 Tomorrow's plan");
  if (rawTitles.length) {
    rawTitles.slice(0, 3).forEach((t, i) => lines.push(`${i + 1}. ${escapeHtml(t)}`));
  } else {
    lines.push(
      ar ? "لسه مفيش خطة لبكره. افتح سمير وأنا أجهزهالك."
        : es ? "Todavía no hay plan para mañana. Abre Samir y te lo preparo."
        : "No plan for tomorrow yet. Open Samir and I'll build it.",
    );
  }

  // 3. The hour, only when it is really theirs, then the door.
  // A time the student set with /hour is theirs too, even with no history yet.
  const solid = c.hour_source === "set" || (c.hour_source === "history" && (c.learned_days ?? 0) >= 4);
  const h = hourLabel(c.learned_hour, lang);
  lines.push("");
  lines.push(
    solid
      ? (ar ? `⏰ بتبعتلك هنا الساعة ${h}، وقت مذاكرتك.`
        : es ? `⏰ Te escribo aquí a las ${h}, tu hora de estudio.`
        : `⏰ I'll send this here at ${h}, your study time.`)
      : (ar ? "⏰ هبعتلك خطتك هنا كل يوم."
        : es ? "⏰ Te mando tu plan aquí cada día."
        : "⏰ I'll send your plan here every day."),
  );
  const shown = APP_URL.replace("https://", "");
  lines.push(
    ar ? `👉 افتح سمير: <a href="${APP_URL}">${shown}</a>`
      : es ? `👉 Abre Samir: <a href="${APP_URL}">${shown}</a>`
      : `👉 Open Samir: <a href="${APP_URL}">${shown}</a>`,
  );

  const title = ar ? "خطة بكره" : es ? "El plan de mañana" : "Tomorrow's plan";
  return { title, text: lines.join("\n") };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const token = Deno.env.get("TG_BOT_TOKEN") ?? "";
  const db = createClient(url, service, { auth: { persistSession: false } });

  const reqUrl = new URL(req.url);
  const dry = reqUrl.searchParams.get("dry") === "1";
  const onlyUser = reqUrl.searchParams.get("user");

  const { data: cfg } = await db.from("app_config").select("value").eq("key", "tg_gateway_secret").maybeSingle();
  const secret = cfg?.value ?? "";
  if (!secret || (req.headers.get("x-gw-secret") ?? "") !== secret) {
    return json({ error: "Unauthorized" }, 401);
  }

  const send = async (chatId: string, text: string) => {
    if (!token) return { ok: false, error: "no_bot_token" };
    try {
      const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, text, parse_mode: "HTML", disable_web_page_preview: true }),
        signal: AbortSignal.timeout(15000),
      });
      const j = await r.json().catch(() => ({}));
      return {
        ok: r.ok && (j as Record<string, unknown>)?.ok !== false,
        error: r.ok ? undefined : String((j as Record<string, unknown>)?.description ?? r.status),
      };
    } catch (e) {
      // A network failure must never leave a row saying "sending".
      return { ok: false, error: (e as Error)?.name === "TimeoutError" ? "timeout" : String((e as Error)?.message ?? e) };
    }
  };

  const { data: due, error } = await db.rpc("tg_gateway_candidates");
  if (error) return json({ error: error.message }, 500);
  let candidates = (due ?? []) as Candidate[];
  if (onlyUser) candidates = candidates.filter((c) => c.user_id === onlyUser);

  const results: Array<Record<string, unknown>> = [];
  for (const c of candidates) {
    // The message follows the language the student actually uses in the app, not the one that was
    // frozen when the chat was linked. A student who switched to English gets English.
    const { data: prof } = await db.from("samir_profiles").select("lang").eq("user_id", c.user_id).maybeSingle();
    const appLang = String((prof as { lang?: string } | null)?.lang ?? "").toLowerCase();
    const row = (appLang === "ar" || appLang === "es" || appLang === "en") ? { ...c, lang: appLang } : c;
    const { data: rep } = await db.rpc("tg_report", { p_user: c.user_id, p_lang: row.lang ?? null });
    const copy = compose(row, (rep ?? null) as Report | null);

    if (dry) {
      results.push({
        user_id: c.user_id, dry: true, local_hour: c.local_hour, learned_hour: c.learned_hour,
        hour_source: c.hour_source, text: copy.text,
      });
      continue;
    }

    // The log is keyed by the student's own local date, not the server's.
    const localDate = new Intl.DateTimeFormat("en-CA", {
      timeZone: c.timezone ?? "UTC", year: "numeric", month: "2-digit", day: "2-digit",
    }).format(new Date());

    const { error: claimErr } = await db.from("tg_gateway_log").insert({
      chat_id: c.chat_id, user_id: c.user_id, local_date: localDate,
      kind: "daily", ok: false, error: "sending", title: copy.title,
    });
    if (claimErr) {
      results.push({ user_id: c.user_id, skipped: true, reason: claimErr.message });
      continue;
    }
    const out = await send(c.chat_id, copy.text);
    await db.from("tg_gateway_log").update({ ok: out.ok, error: out.error ?? null })
      .eq("chat_id", c.chat_id).eq("local_date", localDate);
    results.push({ user_id: c.user_id, ok: out.ok, error: out.error, learned_hour: c.learned_hour });
  }

  // Samir 2: the v2 app's own reminder, its own table. A failure here must never affect the
  // report pass above, so it runs last and inside a try.
  const v2: Array<Record<string, unknown>> = [];
  try {
    const { data: due2, error: e2 } = await db.rpc("samir_v2_due");
    if (e2) v2.push({ error: e2.message });
    for (const r of (due2 ?? []) as Array<{ session_id: string; chat_id: string; hour: number; lang: string | null }>) {
      const v2ar = String(r.lang ?? "ar").toLowerCase() !== "en";
      const text = v2ar
        ? `سمير ٢ — حان وقت مذاكرتك المعتاد.\nافتح التطبيق لتجد خطة اليوم: <a href="${V2_URL}">${V2_SHOWN}</a>`
        : `Samir 2 — this is your usual study time.\nOpen the app for today's plan: <a href="${V2_URL}">${V2_SHOWN}</a>`;
      if (dry) { v2.push({ session_id: r.session_id, dry: true, text }); continue; }
      const out = await send(r.chat_id, text);
      if (out.ok) await db.rpc("samir_v2_mark_sent", { p_session: r.session_id });
      v2.push({ session_id: r.session_id, ok: out.ok, error: out.error });
    }
  } catch (e) {
    v2.push({ error: String((e as Error)?.message ?? e) });
  }

  return json({ ok: true, dry, checked: candidates.length, results, v2 });
});
