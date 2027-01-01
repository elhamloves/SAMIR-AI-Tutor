// Daily reminder sender.
// Runs on a schedule (pg_cron in this database calls it every 10 minutes with a shared secret).
// It picks the students whose own local clock has reached their nudge hour, decides the message from
// what they actually did today, sends one web push each, and records the result.
// No AI call, so the loop costs nothing. The VAPID private key stays here as a function secret.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import * as webpush from "jsr:@negrel/webpush@0.5.0";

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

type Candidate = {
  user_id: string;
  local_date: string;
  timezone: string;
  local_hour: number;
  questions_today: number;
  pages_today: number;
  streak: number;
  last_label: string | null;
  lang: string | null;
  nudge_source: string | null;
  nudge_events: number | null;
  plan_first: string | null;
  plan_count: number | null;
  plan_day: string | null;
};

type Copy = { kind: string; title: string; body: string };

// The nudge is written in the language the student uses in the app.
function decide(c: Candidate): Copy {
  const ar = c.lang === "ar";
  const label = (c.last_label || "").trim();
  const subject = label ? (label.length > 40 ? `${label.slice(0, 40)}…` : label) : (ar ? "درسك" : "your lesson");
  const streak = Math.max(0, c.streak | 0);
  const q = Math.max(0, c.questions_today | 0);
  const pages = Math.max(0, c.pages_today | 0);
  // Samir already decided this student's plan for today. Say the first step instead of a generic
  // line: the reminder then points at a decision, not at the app in general.
  const planFirst = (c.plan_first || "").trim();
  const planCount = Math.max(0, c.plan_count | 0);
  if (planFirst) {
    const first = planFirst.length > 70 ? `${planFirst.slice(0, 69)}…` : planFirst;
    const more = planCount > 1 ? (ar ? ` (+${planCount - 1} كمان في الخطة)` : ` (+${planCount - 1} more in the plan)`) : "";
    // A plan Samir made for tomorrow is announced as tomorrow's, never as today's.
    const forTomorrow = !!c.plan_day && c.plan_day !== c.local_date;
    return {
      kind: forTomorrow ? "plan_tomorrow" : "plan",
      title: forTomorrow
        ? (ar ? "خطتك لبكره جاهزة" : "Tomorrow's plan is ready")
        : (ar ? "خطتك النهارده" : "Your plan for today"),
      body: `${first}${more}`,
    };
  }

  if (q === 0 && streak > 0) {
    return {
      kind: "streak_risk",
      title: ar ? `🔥 ${streak} يوم متتالي` : `🔥 ${streak}-day streak`,
      body: ar
        ? "سلسلتك هتخلص بعد نص الليل. اسأل سمير سؤال واحد وكمّلها."
        : "Your streak ends at midnight. Ask Samir one question to keep it going.",
    };
  }
  if (q === 0) {
    return {
      kind: "comeback",
      title: ar ? "سمير مستني" : "Samir is ready",
      body: ar
        ? `اسأل سؤال واحد عن ${subject} وابدأ سلسلة جديدة.`
        : `Ask one question about ${subject} and start a new streak.`,
    };
  }
  return {
    kind: "challenge",
    title: ar ? "كمّل النهارده" : "Keep going today",
    body: ar
      ? `${q} سؤال و${pages} صفحة النهارده. جرّب سؤال أصعب قبل ما تسيب المذاكرة.`
      : `${q} question${q === 1 ? "" : "s"} and ${pages} page${pages === 1 ? "" : "s"} today. Try one harder question before you stop.`,
  };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const secret = Deno.env.get("NUDGE_SECRET") ?? "";
  const given = req.headers.get("x-nudge-secret") ?? "";
  if (!secret || given !== secret) return json({ error: "Unauthorized" }, 401);

  const url = Deno.env.get("SUPABASE_URL")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const dryRun = new URL(req.url).searchParams.get("dry") === "1";
  const db = createClient(url, service, { auth: { persistSession: false } });

  let appServer: webpush.ApplicationServer | null = null;
  try {
    const vapidKeys = await webpush.importVapidKeys(
      JSON.parse(Deno.env.get("VAPID_KEYS") ?? "{}"),
      { extractable: false },
    );
    appServer = await webpush.ApplicationServer.new({
      contactInformation: Deno.env.get("VAPID_CONTACT") ?? "mailto:support@example.com",
      vapidKeys,
    });
  } catch (e) {
    console.error("VAPID keys missing or invalid", e);
    return json({ error: "VAPID keys missing or invalid" }, 500);
  }

  const { data: due, error } = await db.rpc("nudge_candidates");
  if (error) return json({ error: error.message }, 500);
  const candidates = (due ?? []) as Candidate[];

  const results: Array<Record<string, unknown>> = [];
  for (const c of candidates) {
    const copy = decide(c);

    // Claim the day first, so two overlapping runs can never send twice. The row exists from here on,
    // and a retry of this student's local day is skipped by nudge_candidates.
    const { error: claimErr } = await db.from("nudge_log").insert({
      user_id: c.user_id,
      local_date: c.local_date,
      kind: copy.kind,
      title: copy.title,
      body: copy.body,
      ok: false,
      error: "sending",
    });
    if (claimErr) {
      results.push({ user_id: c.user_id, skipped: true, reason: claimErr.message });
      continue;
    }

    const { data: subs, error: subErr } = await db
      .from("push_subscriptions")
      .select("id,endpoint,p256dh,auth")
      .eq("user_id", c.user_id)
      .eq("disabled", false);

    if (subErr || !subs || subs.length === 0) {
      const why = subErr?.message ?? "no subscription";
      await db.from("nudge_log").update({ error: why }).eq("user_id", c.user_id).eq("local_date", c.local_date);
      results.push({ user_id: c.user_id, ok: false, error: why });
      continue;
    }
    if (dryRun) {
      results.push({ user_id: c.user_id, ok: true, dry: true, kind: copy.kind, subscriptions: subs.length });
      continue;
    }

    let sent = 0;
    const errors: string[] = [];
    for (const s of subs) {
      try {
        const subscriber = appServer.subscribe({
          endpoint: s.endpoint,
          keys: { p256dh: s.p256dh, auth: s.auth },
        });
        await subscriber.pushTextMessage(
          JSON.stringify({ title: copy.title, body: copy.body, url: "/", tag: "samir-daily" }),
          { urgency: webpush.Urgency.High, ttl: 6 * 3600 },
        );
        sent++;
        await db.from("push_subscriptions").update({ last_ok_at: new Date().toISOString(), failures: 0 }).eq("id", s.id);
      } catch (e) {
        const status = e instanceof webpush.PushMessageError ? e.response.status : undefined;
        errors.push(String(status ?? (e as Error)?.message ?? e));
        // 404 / 410 means the browser dropped this subscription; stop using it.
        if (status === 404 || status === 410) {
          await db.from("push_subscriptions").update({ disabled: true, failures: 99 }).eq("id", s.id);
        } else {
          await db.from("push_subscriptions").update({ failures: 1 }).eq("id", s.id);
        }
      }
    }

    await db.from("nudge_log").update({
      ok: sent > 0,
      error: errors.length ? errors.join("; ").slice(0, 300) : null,
    }).eq("user_id", c.user_id).eq("local_date", c.local_date);
    results.push({ user_id: c.user_id, ok: sent > 0, sent, kind: copy.kind });
  }

  return json({ checked: candidates.length, results });
});
