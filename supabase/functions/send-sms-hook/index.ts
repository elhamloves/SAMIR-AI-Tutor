// Supabase "Send SMS" auth hook: delivers the phone code by WhatsApp first, SMS second.
// PREPARED, NOT ACTIVE: nothing is sent until the hook is enabled in Supabase (Auth > Hooks) and the secrets below are set.
// Secrets: SEND_SMS_HOOK_SECRET (v1,whsec_...), OTP_CHANNELS (default "whatsapp,twilio"),
//   WhatsApp Cloud API: WA_PHONE_NUMBER_ID, WA_ACCESS_TOKEN, WA_TEMPLATE (authentication template name), WA_LANG (default "ar")
//   Twilio SMS (fallback): TWILIO_SID, TWILIO_TOKEN, TWILIO_FROM
// The request format of each provider below follows the providers' public docs and has NOT been tested with real accounts.
import { Webhook } from "https://esm.sh/standardwebhooks@1.0.0";

const env = (k: string) => Deno.env.get(k) ?? "";

async function viaWhatsApp(phone: string, otp: string): Promise<boolean> {
  if (!env("WA_PHONE_NUMBER_ID") || !env("WA_ACCESS_TOKEN") || !env("WA_TEMPLATE")) return false;
  const r = await fetch(`https://graph.facebook.com/v21.0/${env("WA_PHONE_NUMBER_ID")}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env("WA_ACCESS_TOKEN")}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: phone.replace(/^\+/, ""),
      type: "template",
      template: {
        name: env("WA_TEMPLATE"),
        language: { code: env("WA_LANG") || "ar" },
        components: [
          { type: "body", parameters: [{ type: "text", text: otp }] },
          { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: otp }] },
        ],
      },
    }),
    signal: AbortSignal.timeout(15000),
  });
  return r.ok;
}

async function viaTwilioSms(phone: string, otp: string): Promise<boolean> {
  if (!env("TWILIO_SID") || !env("TWILIO_TOKEN") || !env("TWILIO_FROM")) return false;
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${env("TWILIO_SID")}/Messages.json`, {
    method: "POST",
    headers: { Authorization: "Basic " + btoa(`${env("TWILIO_SID")}:${env("TWILIO_TOKEN")}`), "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ To: phone, From: env("TWILIO_FROM"), Body: `Samir code: ${otp}` }),
    signal: AbortSignal.timeout(15000),
  });
  return r.ok;
}

const channels: Record<string, (p: string, o: string) => Promise<boolean>> = { whatsapp: viaWhatsApp, twilio: viaTwilioSms };

Deno.serve(async (req) => {
  const payload = await req.text();
  let data: any;
  try {
    const secret = env("SEND_SMS_HOOK_SECRET").replace(/^v1,whsec_/, "");
    data = new Webhook(secret).verify(payload, Object.fromEntries(req.headers));
  } catch {
    return new Response(JSON.stringify({ error: { http_code: 401, message: "bad signature" } }), { status: 401 });
  }
  const phone: string = data?.user?.phone ?? "";
  const otp: string = data?.sms?.otp ?? "";
  if (!phone || !otp) return new Response(JSON.stringify({ error: { http_code: 400, message: "bad payload" } }), { status: 400 });
  for (const name of (env("OTP_CHANNELS") || "whatsapp,twilio").split(",").map((s) => s.trim())) {
    try { if (await channels[name]?.(phone, otp)) return new Response("{}", { status: 200 }); } catch (_) { /* try next */ }
  }
  return new Response(JSON.stringify({ error: { http_code: 503, message: "could not send the code" } }), { status: 503 });
});
