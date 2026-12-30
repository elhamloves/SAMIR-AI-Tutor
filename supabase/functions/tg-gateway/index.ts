// Samir on Telegram: the agent's gateway.
//
// Telegram is the one place a student hears from Samir. This function is the daily message: at the
// student's own learned study hour it sends tomorrow's plan and the hour it will write at, using the
// same account they signed in with (tg_links.user_id -> auth user, so plan, mistakes and coins match).
//
// It is separate from telegram-report and daily-nudge on purpose: those keep working untouched.
// Called by pg_cron with the shared secret, or by hand with ?dry=1 to see the exact message without
// sending anything.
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

// Every message that tells the student to open the app carries the app's address, as a tap.
const APP_URL = "https://samir-tutor-sigma.vercel.app";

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

function compose(c: Candidate) {
  const items = Array.isArray(c.plan_items) ? c.plan_items : [];
  const rawTitles = items
    .map((it) => String((it as Record<string, unknown>)?.title ?? (it as Record<string, unknown>)?.detail ?? "").trim())
    .filter(Boolean);
  // One language in the message: if the plan itself is Arabic, write in Arabic whatever the stored
  // preference says, because a half-Arabic, half-English message is worse than either.
  const planIsArabic = rawTitles.some((t) => /[\u0600-\u06FF]/.test(t));
  const lang = planIsArabic ? "ar" : (c.lang ?? "en").toLowerCase();
  const ar = lang === "ar";
  const es = lang === "es";
  const titles = rawTitles.slice(0, 3).map(escapeHtml);

  const head = ar ? "📋 خطة بكره" : es ? "📋 El plan de mañana" : "📋 Tomorrow's plan";
  const empty = ar
    ? "لسه مفيش خطة لبكره. افتح سمير وأنا أجهزهالك."
    : es
      ? "Todavía no hay plan para mañana. Abre Samir y te lo preparo."
      : "No plan for tomorrow yet. Open Samir and I'll build it.";
  const body = titles.length ? titles.map((t, i) => `${i + 1}. ${t}`).join("\n") : empty;
  // The same floor the app's card uses: an hour from a few days of data is not "your study time".
  const solid = c.hour_source === "history" && (c.learned_days ?? 0) >= 4;
  const h = hourLabel(c.learned_hour, lang);
  const foot = solid
    ? (ar
      ? `⏰ بتبعتلك هنا الساعة ${h}، وقت مذاكرتك.`
      : es
        ? `⏰ Te escribo aquí a las ${h}, tu hora de estudio.`
        : `⏰ I'll send this here at ${h}, your study time.`)
    : (ar
      ? "⏰ هبعتلك خطتك هنا كل يوم."
      : es
        ? "⏰ Te mando tu plan aquí cada día."
        : "⏰ I'll send your plan here every day.");
  // Same place in every variant: the last line, so a student always knows where the door is.
  const linkLine = ar
    ? `👉 افتح سمير: <a href="${APP_URL}">${APP_URL.replace("https://", "")}</a>`
    : es
      ? `👉 Abre Samir: <a href="${APP_URL}">${APP_URL.replace("https://", "")}</a>`
      : `👉 Open Samir: <a href="${APP_URL}">${APP_URL.replace("https://", "")}</a>`;
  return { title: head, text: `${head}\n${body}\n\n${foot}\n${linkLine}` };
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
      return { ok: r.ok && (j as Record<string, unknown>)?.ok !== false, error: r.ok ? undefined : String((j as Record<string, unknown>)?.description ?? r.status) };
    } catch (e) {
      // A network failure must never leave a row saying "sending".
      return { ok: false, error: String((e as Error)?.name === "TimeoutError" ? "timeout" : (e as Error)?.message ?? e) };
    }
  };

  const { data: due, error } = await db.rpc("tg_gateway_candidates");
  if (error) return json({ error: error.message }, 500);
  let candidates = (due ?? []) as Candidate[];
  if (onlyUser) candidates = candidates.filter((c) => c.user_id === onlyUser);

  const results: Array<Record<string, unknown>> = [];
  for (const c of candidates) {
    const copy = compose(c);
    if (dry) {
      results.push({ user_id: c.user_id, dry: true, local_hour: c.local_hour, learned_hour: c.learned_hour, hour_source: c.hour_source, text: copy.text });
      continue;
    }
    // The log is keyed by the student's own local date, not the server's.
    const localDate = new Intl.DateTimeFormat("en-CA", {
      timeZone: c.timezone ?? "UTC", year: "numeric", month: "2-digit", day: "2-digit",
    }).format(new Date());
    const { error: claimErr } = await db.from("tg_gateway_log").insert({
      chat_id: c.chat_id,
      user_id: c.user_id,
      local_date: localDate,
      kind: "plan",
      ok: false,
      error: "sending",
      title: copy.title,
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

  return json({ ok: true, dry, checked: candidates.length, results });
});
