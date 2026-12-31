// Contact form for Samir.
//
// Stores the message, then tells Elham on Telegram through her own bot, which is already linked.
// Email is the intended destination once the support mailbox exists; until then this is the channel,
// and the sender gets a plain confirmation either way. No captcha: a honeypot field and a per-IP
// rate limit are enough for a form this size.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

const MAX_PER_HOUR = 5;

function clean(v: unknown, max: number) {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "method" }, 405);

  const db = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    { auth: { persistSession: false } },
  );
  const token = Deno.env.get("TG_BOT_TOKEN") ?? "";

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { return json({ ok: false, error: "body" }, 400); }

  // Honeypot: a real person never fills a field they cannot see. Answer as if it worked.
  if (clean(body.website, 50)) return json({ ok: true });

  const name = clean(body.name, 80);
  const email = clean(body.email, 120);
  const message = String(body.message ?? "").trim().slice(0, 2000);
  if (name.length < 2) return json({ ok: false, error: "name" }, 400);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ ok: false, error: "email" }, 400);
  if (message.length < 5) return json({ ok: false, error: "message" }, 400);

  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim().slice(0, 60) || null;
  if (ip) {
    const since = new Date(Date.now() - 3600_000).toISOString();
    const { count } = await db.from("contact_messages")
      .select("id", { count: "exact", head: true })
      .eq("ip", ip).gte("created_at", since);
    if ((count ?? 0) >= MAX_PER_HOUR) return json({ ok: false, error: "rate" }, 429);
  }

  const { data: row, error } = await db.from("contact_messages").insert({
    name, email, message, ip, user_agent: (req.headers.get("user-agent") ?? "").slice(0, 200),
  }).select("id").single();
  if (error) return json({ ok: false, error: "store" }, 500);

  // Her own linked Telegram chat is the destination today.
  let chatId: string | null = null;
  const { data: link } = await db.from("tg_links")
    .select("chat_id").eq("active", true).eq("relation", "self")
    .order("created_at").limit(1).maybeSingle();
  chatId = link?.chat_id ?? null;
  if (!chatId) {
    const { data: cfg } = await db.from("app_config").select("value").eq("key", "contact_chat_id").maybeSingle();
    chatId = cfg?.value ?? null;
  }

  let notifyError: string | null = null;
  if (chatId && token) {
    const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    // Labelled so it can never be mistaken for something she wrote herself.
    const text = `🌐 رسالة من زائر على موقع سمير — نموذج التواصل\n\nمن: ${esc(name)}\nالبريد: ${esc(email)}\n\n${esc(message)}\n\n— أُرسلت من صفحة التواصل، وليست من محادثتك. الرد يذهب إلى بريد المُرسل.`;
    try {
      const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
        signal: AbortSignal.timeout(15000),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || (j as Record<string, unknown>)?.ok === false) {
        notifyError = String((j as Record<string, unknown>)?.description ?? r.status);
      }
    } catch (e) {
      notifyError = String((e as Error)?.message ?? e);
    }
    await db.from("contact_messages").update({ notified: !notifyError, notify_error: notifyError }).eq("id", row.id);
  } else {
    notifyError = "no_destination";
    await db.from("contact_messages").update({ notified: false, notify_error: notifyError }).eq("id", row.id);
  }

  return json({ ok: true });
});
