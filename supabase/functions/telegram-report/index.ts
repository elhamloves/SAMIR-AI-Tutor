// Telegram study report for Samir.
//
// One function, two entry points:
//   1. The scheduled run. pg_cron calls it every 10 minutes with the x-tg-secret header. It sends
//      every linked student the report for their own local day, once a day.
//   2. The bot conversation. Telegram posts updates to ?h=<webhook secret>. /start CODE links an
//      account, /report sends the report now, /goal sets the daily minutes, /lang switches the
//      language, /stop turns the report off.
//
// Every number in the message comes from public.tg_report(), which reads that student's own rows.
// A value the database does not hold is printed as "not recorded" - never estimated.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
// Judge demo mode (competition judging only). One module, one switch: see judge-demo/demo.ts.
import { JUDGE_DEMO_ENABLED, handleJudgeDemo } from "./judge-demo/demo.ts";
const json = (b, status = 200)=>new Response(JSON.stringify(b), {
    status,
    headers: {
      "Content-Type": "application/json"
    }
  });
const APP_URL = "https://samir-tutor-sigma.vercel.app";
const MONTHS = {
  en: [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec"
  ],
  ar: [
    "يناير",
    "فبراير",
    "مارس",
    "أبريل",
    "مايو",
    "يونيو",
    "يوليو",
    "أغسطس",
    "سبتمبر",
    "أكتوبر",
    "نوفمبر",
    "ديسمبر"
  ],
  es: [
    "ene",
    "feb",
    "mar",
    "abr",
    "may",
    "jun",
    "jul",
    "ago",
    "sep",
    "oct",
    "nov",
    "dic"
  ]
};
function fmtDate(iso, lang) {
  const [y, m, d] = (iso || "").split("-").map(Number);
  if (!y || !m || !d) return iso;
  return lang === "en" ? `${d} ${MONTHS.en[m - 1]}` : `${d} ${MONTHS[lang][m - 1]}`;
}
// Telegram HTML mode: only these three characters need escaping.
const esc = (s)=>String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const clip = (s, n)=>{
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n - 1) + "…" : t;
};
// Arabic counts a noun differently for 1, 2, 3-10 and 11+; English and Spanish only for 1.
const AR_NOUN = {
  question: [
    "سؤال",
    "سؤالين",
    "أسئلة",
    "سؤال"
  ],
  minute: [
    "دقيقة",
    "دقيقتين",
    "دقايق",
    "دقيقة"
  ],
  page: [
    "صفحة",
    "صفحتين",
    "صفحات",
    "صفحة"
  ],
  day: [
    "يوم",
    "يومين",
    "أيام",
    "يوم"
  ],
  mistake: [
    "خطأ",
    "خطأين",
    "أخطاء",
    "خطأ"
  ],
  step: [
    "خطوة",
    "خطوتين",
    "خطوات",
    "خطوة"
  ]
};
const LATIN_NOUN = {
  question: [
    "question",
    "questions",
    "pregunta",
    "preguntas"
  ],
  minute: [
    "min",
    "min",
    "min",
    "min"
  ],
  page: [
    "page",
    "pages",
    "página",
    "páginas"
  ],
  day: [
    "day",
    "days",
    "día",
    "días"
  ],
  mistake: [
    "mistake",
    "mistakes",
    "error",
    "errores"
  ],
  step: [
    "step",
    "steps",
    "paso",
    "pasos"
  ]
};
function noun(n, lang, k) {
  if (lang === "ar") {
    const [one, two, few, many] = AR_NOUN[k];
    if (n === 1) return one;
    if (n === 2) return two;
    if (n >= 3 && n <= 10) return few;
    return many;
  }
  const [en1, enN, es1, esN] = LATIN_NOUN[k];
  return n === 1 ? lang === "es" ? es1 : en1 : lang === "es" ? esN : enN;
}
export function reportText(r, lang, exams) {
  const L = (ar, en, es)=>lang === "ar" ? ar : lang === "es" ? es : en;
  const t = r.today;
  const lines = [];
  lines.push(`📊 <b>${L("تقرير المذاكرة", "Study report", "Informe de estudio")} · ${fmtDate(r.local_date, lang)}</b>`);
  // 1. What was done today.
  if (t.questions > 0 || t.minutes > 0 || t.pages > 0) {
    const bits = [
      `${t.questions} ${noun(t.questions, lang, "question")}`,
      `${t.minutes} ${noun(t.minutes, lang, "minute")}`,
      `${t.pages} ${noun(t.pages, lang, "page")}`
    ];
    lines.push(`${L("اليوم", "Done today", "Hoy")}: ${bits.join(" · ")}`);
  } else {
    lines.push(`${L("اليوم", "Done today", "Hoy")}: ${L("لا توجد مذاكرة مسجّلة", "nothing recorded yet", "nada registrado aún")}`);
  }
  if (t.files?.length) {
    lines.push(`${L("الملفات", "Files", "Archivos")}: ${esc(t.files.slice(0, 3).map((f)=>clip(f.label, 40)).join(" · "))}`);
  }
  if (r.streak > 0) {
    lines.push(`${L("السلسلة", "Streak", "Racha")}: ${r.streak} ${noun(r.streak, lang, "day")}`);
  }
  // 2. The plan for today (Samir's own steps) and 3. what is still open.
  if (r.plan?.count > 0 && r.plan.items?.length) {
    lines.push(`${L("خطة اليوم", "Plan for today", "Plan de hoy")}: ${r.plan.count} ${noun(r.plan.count, lang, "step")}`);
    for (const it of r.plan.items.slice(0, 4))lines.push(`• ${esc(clip(it.title, 70))}`);
    if (r.plan.count > 4) lines.push(`• +${r.plan.count - 4}`);
  } else {
    lines.push(`${L("خطة اليوم", "Plan for today", "Plan de hoy")}: ${L("لا توجد خطة محفوظة", "no plan saved", "sin plan guardado")}`);
  }
  if (r.mistakes?.open > 0) {
    const worst = r.mistakes.top?.[0];
    lines.push(`${L("يحتاج إلى مراجعة", "Still open", "Pendiente")}: ${r.mistakes.open} ${noun(r.mistakes.open, lang, "mistake")}` + (worst ? ` — ${esc(clip(worst.question, 60))}` : ""));
  } else {
    lines.push(`${L("يحتاج إلى مراجعة", "Still open", "Pendiente")}: ${L("لا توجد أخطاء مسجّلة", "no mistakes recorded", "sin errores registrados")}`);
  }
  // 4. Exams: the ones the student gave Samir, else say none are recorded.
  if (Array.isArray(exams) && exams.length) {
    const ex = exams[0];
    const dleft = Number(ex.days_left ?? 0);
    const when = fmtDate(ex.date, lang);
    const leftTxt = dleft <= 0 ? L("اليوم", "today", "hoy") : dleft === 1 ? L("غدًا", "tomorrow", "mañana") : L(`المتبقي ${dleft} ${noun(dleft, lang, "day")}`, `in ${dleft} ${noun(dleft, lang, "day")}`, `en ${dleft} ${noun(dleft, lang, "day")}`);
    lines.push(`${L("أقرب امتحان", "Next exam", "Próximo examen")}: ${esc(clip(ex.subject, 40))} — ${when} (${leftTxt})`);
  } else {
    lines.push(`${L("المواعيد", "Appointments", "Citas")}: ${L("غير مسجّلة في سمير", "not recorded in Samir", "no registradas en Samir")}`);
  }
  // 5. The study target: real minutes when the student set one, otherwise say it is not set.
  if (r.goal_minutes && r.goal_minutes > 0) {
    const left = Math.max(0, r.goal_minutes - t.minutes);
    lines.push(`${L("هدف اليوم", "Today's target", "Meta de hoy")}: ${r.goal_minutes} ${L("دقيقة", "min", "min")} · ` + (left > 0 ? `${L("المتبقي", "left", "quedan")} ${left} ${L("دقيقة", "min", "min")}` : L("تم ✅", "done ✅", "cumplida ✅")));
  } else {
    lines.push(`${L("هدف اليوم", "Today's target", "Meta de hoy")}: ${L("غير مسجّل — أرسل", "not set — send", "sin definir — envía")} /goal 30`);
  }
  // 6. Coins, as recorded.
  lines.push(`${L("العملات", "Coins", "Monedas")}: ${r.coins.balance}${r.coins.today ? ` (+${r.coins.today} ${L("اليوم", "today", "hoy")})` : ""}`);
  return lines.join("\n");
}
function helpText(lang, linked, st) {
  const L = (ar, en, es)=>lang === "ar" ? ar : lang === "es" ? es : en;
  const hour = Number(st?.hour ?? 19);
  const hh = `${String(hour).padStart(2, "0")}:00`;
  if (!linked) {
    return [
      L("مرحبًا 👋 أنا بوت سمير للمذاكرة.", "Hi 👋 I am Samir's study bot.", "Hola 👋 Soy el bot de estudio de Samir."),
      L("لفتح تقريرك، اضغط على الزر أدناه وأرسل لي رقم هاتفك 👇 — إذا كان الرقم مسجّلًا في سمير، تُربط المحادثة بحسابك مباشرةً دون كود.", "To open your report, tap the button below and send me your phone number 👇 — if that number is on a Samir account, this chat links to it straight away, no code.", "Para abrir tu informe, toca el botón de abajo y envíame tu número 👇 — si ese número está en una cuenta de Samir, este chat se vincula al instante, sin código."),
      L("وإذا كنت لا ترغب في إرسال رقمك: يُنشأ كود الربط من التطبيق — سمير ← حسابي ← ربط تليجرام ← «اربط حسابي»، ثم أرسله لي هكذا:", "If you would rather not share your number: the link code is made in the app — Samir → Account → Connect Telegram → “Link my account”, then send it to me like this:", "Si prefieres no compartir tu número: el código se crea en la app — Samir → Cuenta → Conectar Telegram → “Vincular mi cuenta”, y envíamelo así:"),
      "/start 123456",
      APP_URL
    ].join("\n");
  }
  const lines = [];
  lines.push(L(`✅ التقرير اليومي شغّال، وبيوصلك هنا كل يوم الساعة ${hh} بتوقيتك من غير ما تطلبه.`, `✅ The daily report is on: it arrives here every day at ${hh} your time, without you asking.`, `✅ El informe diario está activo: llega aquí cada día a las ${hh}, sin que lo pidas.`));
  lines.push(L("اكتب لي أي شيء بكلماتك العادية — مثل «عندي امتحان علوم الخميس، نظّم لي المذاكرة» — وسأرد وأضع الخطة.", "Just write to me in plain words — like “I have a science exam on Thursday, plan my study” — and I will answer and make the plan.", "Escríbeme en palabras normales — por ejemplo “tengo un examen de ciencias el jueves, organízame el estudio” — y te respondo y hago el plan."));
  if (st?.last_report_on) {
    const failed = st.last_report_ok === false;
    lines.push(L(`آخر تقرير اتبعت: ${st.last_report_on}${failed ? " (فشل إرساله وستُعاد المحاولة)" : ""}`, `Last report sent: ${st.last_report_on}${failed ? " (it failed to send and will be retried)" : ""}`, `Último informe enviado: ${st.last_report_on}${failed ? " (falló el envío y se reintentará)" : ""}`));
  }
  if (st?.goal_minutes) {
    lines.push(L(`هدف المذاكرة: ${st.goal_minutes} دقيقة في اليوم.`, `Study target: ${st.goal_minutes} minutes a day.`, `Meta de estudio: ${st.goal_minutes} minutos al día.`));
  }
  lines.push(L("يُنشأ كود الربط من التطبيق لا من البوت: سمير ← حسابي ← ربط تليجرام ← «اربط حسابي».", "The link code is made in the app, not in the bot: Samir → Account → Connect Telegram → “Link my account”.", "El código se crea en la app, no en el bot: Samir → Cuenta → Conectar Telegram → “Vincular mi cuenta”."));
  lines.push(L("هل تريد أن يكون رقمك هو الدخول بدلًا من الكود؟ اضغط على الزر أدناه وأرسله، وسيُسجَّل على حسابك — وبعدها تُربط أي محادثة أخرى ترسل الرقم نفسه تلقائيًا.", "Want your number to be the login instead of the code? Tap the button below and send it: it is saved on your account, and after that any other chat that shares the same number links on its own.", "¿Quieres que tu número sea el acceso en vez del código? Toca el botón de abajo y envíalo: se guarda en tu cuenta y después cualquier otro chat que envíe el mismo número se vincula solo."));
  lines.push(L("لتجربة حساب أو رقم آخر: خُذ كودًا من الحساب الآخر في سمير، وأرسله من تليجرام الآخر هكذا /start 123456. ستبقى هذه المحادثة مرتبطة بحسابك.", "To try another account or phone number: get a code from the other Samir account and send it from the other Telegram as /start 123456. This chat stays on your account.", "Para probar otra cuenta u otro número: saca un código de la otra cuenta de Samir y envíalo desde el otro Telegram así /start 123456. Este chat sigue con tu cuenta."));
  lines.push("");
  lines.push(L("الأوامر:", "Commands:", "Comandos:"));
  lines.push("/report — " + L("تقرير اليوم الآن", "today's report now", "el informe de hoy"));
  lines.push("/status — " + L("الربط والموعد وحالة التقرير", "the link, the time, and whether the report is on", "el vínculo, la hora y si el informe está activo"));
  lines.push("/hour 19 — " + L("ميعاد التقرير اليومي", "time of the daily report", "hora del informe diario"));
  lines.push("/goal 30 — " + L("هدف المذاكرة بالدقائق", "daily study minutes", "minutos de estudio al día"));
  lines.push("/lang ar | en | es — " + L("لغة التقرير", "report language", "idioma del informe"));
  lines.push("/stop — " + L("إيقاف التقرير", "stop the report", "detener el informe"));
  return lines.join("\n");
}
// ---- The assistant: free text on Telegram, answered from the student's own data ----
type Provider = { name: string; base_url: string; api_key: string; model?: string; timeout_ms?: number };

function loadProviders(): Provider[] {
  const raw = Deno.env.get("AI_PROVIDERS");
  let arr: Provider[] = [];
  if (raw) {
    try {
      const p = JSON.parse(raw);
      if (Array.isArray(p)) arr = p.filter((x)=>x?.name && x?.base_url && x?.api_key);
    } catch (_) {}
  }
  const samirKey = (Deno.env.get("GROQ_API_KEY_SAMIR") ?? "").trim();
  if (samirKey) for (const p of arr) if (String(p.base_url ?? "").includes("api.groq.com")) p.api_key = samirKey;
  return arr;
}

type LlmOut = { text: string; toolCalls: any[]; provider: string; mode: string };

const TOOL_SPECS = [
  { type: "function", function: { name: "search_book", description: "Search the student's uploaded books for passages matching a query.", parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } } },
  { type: "function", function: { name: "set_exam", description: "Save an exam date the student mentions.", parameters: { type: "object", properties: { subject: { type: "string" }, date: { type: "string", description: "YYYY-MM-DD" } }, required: ["subject", "date"] } } },
  { type: "function", function: { name: "save_plan", description: "Save a study plan for one day.", parameters: { type: "object", properties: { day: { type: "string", description: "YYYY-MM-DD" }, items: { type: "array", items: { type: "object", properties: { title: { type: "string" }, minutes: { type: "integer" } }, required: ["title"] } } }, required: ["day", "items"] } } },
  { type: "function", function: { name: "set_goal", description: "Set the student's daily study minutes.", parameters: { type: "object", properties: { minutes: { type: "integer" } }, required: ["minutes"] } } },
  { type: "function", function: { name: "set_hour", description: "Set the hour of the daily report (0-23).", parameters: { type: "object", properties: { hour: { type: "integer" } }, required: ["hour"] } } }
];

async function llmCall(providers: Provider[], messages: any[], maxTokens: number, useTools: boolean): Promise<LlmOut | null> {
  for (const p of providers){
    try {
      const payload: any = {
        model: p.model,
        messages,
        max_tokens: maxTokens,
        temperature: 0.2,
        stream: false
      };
      if (useTools) {
        payload.tools = TOOL_SPECS;
        payload.tool_choice = "auto";
      }
      const r = await fetch(`${p.base_url.replace(/\/+$/, "")}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${p.api_key}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(p.timeout_ms ?? 30000)
      });
      if (!r.ok) continue;
      const j = await r.json().catch(()=>null);
      const m = j?.choices?.[0]?.message ?? {};
      const text = String(m?.content ?? "").trim();
      const toolCalls = Array.isArray(m?.tool_calls) ? m.tool_calls : [];
      if (text || toolCalls.length) return { text, toolCalls, provider: p.name, mode: useTools ? "tools" : "plain" };
    } catch (_) {}
  }
  return null;
}

function parseJsonObject(s: string): any | null {
  const t = String(s ?? "").replace(/```json|```/g, "").trim();
  const a = t.indexOf("{");
  const b = t.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try {
    const j = JSON.parse(t.slice(a, b + 1));
    return j && typeof j === "object" ? j : null;
  } catch (_) {
    return null;
  }
}

function tzToday(tz: string, offsetDays = 0): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(new Date(Date.now() + offsetDays * 86400000));
  } catch (_) {
    return new Date(Date.now() + offsetDays * 86400000).toISOString().slice(0, 10);
  }
}

function weekdayEn(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" }).format(new Date(`${iso}T12:00:00Z`));
  } catch (_) {
    return "";
  }
}

function weekdayNames(iso: string): string {
  try {
    const d = new Date(`${iso}T12:00:00Z`);
    const en = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" }).format(d);
    const ar = new Intl.DateTimeFormat("ar-EG", { weekday: "long", timeZone: "UTC" }).format(d);
    const es = new Intl.DateTimeFormat("es-ES", { weekday: "long", timeZone: "UTC" }).format(d);
    return `${en} / ${ar} / ${es}`;
  } catch (_) {
    return weekdayEn(iso);
  }
}

function assistantSystem(lang: string, ctx: any): string {
  const langName = lang === "ar" ? "Arabic (simple Modern Standard, friendly Egyptian tone is fine)" : lang === "es" ? "Spanish" : "English";
  const tz = String(ctx?.timezone ?? "Africa/Cairo");
  const today = tzToday(tz);
  const days: string[] = [];
  for (let i = 0; i <= 8; i++){
    const d = tzToday(tz, i);
    days.push(`${d} (${weekdayNames(d)})`);
  }
  const state = { ...ctx };
  delete state.user_id;
  return [
    "You are Samir, a personal study assistant for a school student, chatting on Telegram.",
    "You are warm, brief and concrete, like a tutor who knows the student. Reply in " + langName + " only.",
    `Today is ${today} (${weekdayEn(today)}). Student timezone: ${tz}.`,
    "Upcoming dates: " + days.join(", ") + ".",
    "RULES:",
    "- At most 4 short lines. Plain text only: no markdown headings, no **, no code blocks. Bullets with • are fine.",
    "- Use ONLY facts from STUDENT STATE or from search_book results. Never invent page numbers, scores, minutes or dates. If something is not recorded, say it is not recorded.",
    "- Never claim you did something unless a tool result confirmed it.",
    "- If you cannot ground the answer in STUDENT STATE or a tool result, say plainly that it is not recorded in Samir and ask ONE short question to get it. Never invent, and never print a menu of commands.",
    "- When the student mentions an exam or deadline, record it with set_exam. The date must be YYYY-MM-DD copied from the upcoming dates list: when the student names a weekday (e.g. الخميس / Thursday / jueves), pick the upcoming date whose name matches that weekday exactly.",
    "- When the student asks you to organise study, or gives you an exam, write a concrete day plan with save_plan. Default day: tomorrow. Plan items: title + minutes, 2 to 4 items.",
    "- To answer from the student's book, call search_book first, then answer from the passages and cite the page when page_start exists.",
    "TOOLS: use the tools provided to you. To answer from the books, call search_book first. To record an exam or a study plan, call set_exam / save_plan; never claim you saved something unless the tool result says ok.",
    "When you have what you need, write the final message to the student as plain text (no JSON).",
    "STUDENT STATE: " + JSON.stringify(state)
  ].join("\n");
}

function assistantFallback(lang: string): string {
  return lang === "ar" ? "لا أستطيع الوصول إلى النموذج الآن. أعد المحاولة بعد قليل، أو أرسل /report لتقرير اليوم." : lang === "es" ? "No puedo llegar al modelo ahora mismo. Prueba otra vez en un rato, o envía /report para el informe de hoy." : "I can't reach the model right now. Try again in a bit, or send /report for today's report.";
}

async function assistantTurn(db: any, providers: Provider[], chatId: string, userId: string, lang: string, text: string, trace?: any[]): Promise<string> {
  const { data: ctxRaw } = await db.rpc("tg_assistant_context", { p_user: userId });
  const ctx: any = { user_id: userId, ...(ctxRaw ?? {}) };
  const { data: histRaw } = await db.rpc("tg_assistant_history", { p_chat_id: chatId, p_limit: 10 });
  const history: any[] = Array.isArray(histRaw) ? histRaw.filter((m)=>m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string") : [];
  await db.rpc("tg_assistant_log", { p_chat_id: chatId, p_user: userId, p_role: "user", p_content: text });
  const finish = async (reply: string)=>{
    const out = String(reply ?? "").replace(/^```\w*\s*|\s*```$/g, "").trim().slice(0, 3800) || assistantFallback(lang);
    await db.rpc("tg_assistant_log", { p_chat_id: chatId, p_user: userId, p_role: "assistant", p_content: out });
    return out;
  };
  if (providers.length === 0) return finish(assistantFallback(lang));
  const messages: any[] = [
    { role: "system", content: assistantSystem(lang, ctx) },
    ...history,
    { role: "user", content: text }
  ];
  let final = "";
  for (let step = 0; step < 4; step++){
    const out = await llmCall(providers, messages, step === 0 ? 550 : 420, true);
    if (!out) break;
    if (trace) trace.push({ step, provider: out.provider, mode: out.mode, text: out.text.slice(0, 400), toolCalls: out.toolCalls.map((c)=>c?.function?.name) });
    if (out.toolCalls.length) {
      messages.push({ role: "assistant", content: out.text || null, tool_calls: out.toolCalls });
      for (const tc of out.toolCalls){
        const name = String(tc?.function?.name ?? "");
        let args: any = {};
        try {
          args = JSON.parse(String(tc?.function?.arguments ?? "{}"));
        } catch (_) {}
        const result = await runTool(db, chatId, userId, name, args);
        if (trace) trace.push({ step, tool: name, args, result: JSON.stringify(result).slice(0, 300) });
        messages.push({ role: "tool", tool_call_id: tc.id, content: JSON.stringify(result).slice(0, 2400) });
      }
      continue;
    }
    // No tool call: the model's own text is the reply.
    final = out.text;
    break;
  }
  if (!final) final = assistantFallback(lang);
  return finish(final);
}

async function runTool(db: any, chatId: string, userId: string, name: string, args: any): Promise<any> {
  if (name === "search_book") {
    const { data } = await db.rpc("tg_assistant_search", { p_user: userId, p_query: String(args?.query ?? ""), p_limit: 3 });
    return { ok: true, passages: Array.isArray(data) ? data : [] };
  }
  if (name === "set_exam") {
    const { data } = await db.rpc("tg_set_exam", { p_chat_id: chatId, p_subject: String(args?.subject ?? ""), p_date: String(args?.date ?? ""), p_note: args?.note ? String(args.note) : null });
    return data ?? { ok: false, error: "rpc_failed" };
  }
  if (name === "save_plan") {
    const { data } = await db.rpc("tg_save_plan", { p_chat_id: chatId, p_day: String(args?.day ?? ""), p_items: args?.items ?? [], p_note: args?.note ? String(args.note) : null });
    return data ?? { ok: false, error: "rpc_failed" };
  }
  if (name === "set_goal") {
    const n = Number(args?.minutes);
    const { data } = await db.rpc("tg_set_link", { p_chat_id: chatId, p_lang: null, p_hour: null, p_goal: Number.isFinite(n) ? Math.round(n) : null });
    return data ?? { ok: false, error: "rpc_failed" };
  }
  if (name === "set_hour") {
    const n = Number(args?.hour);
    const { data } = await db.rpc("tg_set_link", { p_chat_id: chatId, p_lang: null, p_hour: Number.isFinite(n) ? Math.round(n) : null, p_goal: null });
    return data ?? { ok: false, error: "rpc_failed" };
  }
  return { ok: false, error: "unknown_tool" };
}

Deno.serve(async (req)=>{
  if (req.method !== "POST") return json({
    error: "Method not allowed"
  }, 405);
  const url = Deno.env.get("SUPABASE_URL");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const db = createClient(url, service, {
    auth: {
      persistSession: false
    }
  });
  const token = Deno.env.get("TG_BOT_TOKEN") ?? "";
  const reqUrl = new URL(req.url);
  const preview = reqUrl.searchParams.get("preview") === "1";
  const outbox = [];
  const examsFor = async (uid)=>{
    const { data } = await db.rpc("tg_exams_upcoming", { p_user: uid });
    return Array.isArray(data) ? data : [];
  };
  const send = async (chat_id, text, markup)=>{
    if (preview) {
      // A preview must show the button it would have sent, or the test cannot tell it apart.
      outbox.push(markup ? `${text}\n[reply_markup: ${JSON.stringify(markup)}]` : text);
      return {
        ok: true,
        error: undefined
      };
    }
    if (!token) return {
      ok: false,
      error: "no_token"
    };
    const payload = {
      chat_id,
      text,
      parse_mode: "HTML",
      disable_web_page_preview: true
    };
    if (markup) payload.reply_markup = markup;
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload)
    });
    const j = await r.json().catch(()=>({}));
    return {
      ok: r.ok && j?.ok !== false,
      error: r.ok ? undefined : String(j?.description ?? r.status)
    };
  };
  // One tap on this button sends the person's own number: Telegram fills contact.user_id only
  // when the contact is the sender's own, which is the proof the bot checks.
  const shareKeyboard = (l)=>({
      keyboard: [
        [
          {
            text: l === "ar" ? "📱 أرسل رقمي" : l === "es" ? "📱 Enviar mi número" : "📱 Share my number",
            request_contact: true
          }
        ]
      ],
      resize_keyboard: true,
      one_time_keyboard: true
    });
  const body = await req.json().catch(()=>({}));
  // ---- 1. The bot conversation (Telegram webhook) ----
  if (body?.update_id !== undefined || body?.message !== undefined) {
    const { data: cfg } = await db.from("app_config").select("value").eq("key", "tg_webhook_secret").maybeSingle();
    const expected = cfg?.value ?? "";
    const given = reqUrl.searchParams.get("h") ?? "";
    if (!expected || given !== expected) return json({
      ok: false,
      error: "unauthorized"
    }, 401);
    const msg = body.message ?? body.edited_message ?? {};
    const chatId = String(msg?.chat?.id ?? "");
    const text = String(msg?.text ?? "").trim();
    const username = msg?.from?.username ? "@" + msg.from.username : null;
    // ---- Judge demo (competition judging only) ----
    // Handles the ?start=judge_demo deep link and the chat it creates. Returns null for every other
    // chat, so the ordinary bot below is untouched; with the switch off this block does nothing.
    if (JUDGE_DEMO_ENABLED && chatId) {
      let demo: any = null;
      try {
        demo = await handleJudgeDemo({
          db,
          chatId,
          text,
          tgLang: String(msg?.from?.language_code ?? "").slice(0, 2),
          preview,
          outbox,
          send,
          appUrl: APP_URL
        });
      } catch (e) {
        // A demo failure must never take the ordinary bot down with it: log it and carry on below.
        console.error("judge demo failed:", String(e));
      }
      if (demo) return json({
        ...demo,
        ...preview ? {
          preview: outbox
        } : {}
      });
    }
    if (!chatId || !text && !msg?.contact) return json({
      ok: true,
      ...preview ? {
        preview: outbox
      } : {}
    });
    const [cmdRaw, ...rest] = text.split(/\s+/);
    const cmd = cmdRaw.toLowerCase().replace(/@[\w_]+$/, "");
    const arg = rest.join(" ").trim();
    await db.from("tg_links").update({
      last_seen_at: new Date().toISOString()
    }).eq("chat_id", chatId);
    const { data: link } = await db.from("tg_links").select("user_id,relation,lang,active").eq("chat_id", chatId).eq("active", true).maybeSingle();
    // An unlinked chat has no stored language yet: take it from Telegram, so the first reply
    // is in the language the person already reads.
    const tgLang = String(msg?.from?.language_code ?? "").slice(0, 2);
    const guess = tgLang === "ar" ? "ar" : tgLang === "es" ? "es" : "en";
    const lang = link?.lang ?? guess;
    const { data: stRaw } = await db.rpc("tg_status", {
      p_chat_id: chatId
    });
    const st = stRaw ?? null;
    // ---- 2a. Phone-number login: the person taps "share my number" ----
    const contact = msg?.contact;
    const fromId = String(msg?.from?.id ?? "");
    const chatType = String(msg?.chat?.type ?? "");
    // The share button only exists in a private chat. Telegram always sends chat.type; a test
    // payload may not, so fall back to chat id == sender id, which is true for every private chat.
    const isPrivate = chatType ? chatType === "private" : !!fromId && chatId === fromId;
    if (contact) {
      // Telegram sets contact.user_id only when the sender shared their OWN number. A contact
      // forwarded from someone else arrives with no user_id, or with a different one.
      const verified = !!fromId && contact.user_id !== undefined && contact.user_id !== null && String(contact.user_id) === fromId;
      const phone = String(contact.phone_number ?? "");
      if (!verified) {
        await send(chatId, lang === "ar" ? "لا أستطيع التحقق من أن هذا الرقم رقمك، لذلك لن أربط به أي حساب. يمكنك الربط بكود من التطبيق:" : lang === "es" ? "No puedo verificar que este número sea tuyo, así que no vincularé ninguna cuenta con él. Puedes vincular con un código de la app:" : "I can't verify that this number is yours, so I won't link any account with it. You can link with a code from the app:", isPrivate ? shareKeyboard(lang) : null);
        await send(chatId, helpText(lang, false, null), isPrivate ? shareKeyboard(lang) : null);
        return json({
          ok: true,
          phone: "unverified",
          ...preview ? {
            preview: outbox
          } : {}
        });
      }
      if (link) {
        // Already linked: keep the number on that account, so the number alone can log this
        // person in from another Telegram next time.
        const { data: saved } = await db.rpc("tg_save_phone", {
          p_chat_id: chatId,
          p_phone: phone
        });
        const okSaved = saved?.ok === true;
        await send(chatId, okSaved ? lang === "ar" ? "تم ✅ سجّلت الرقم على حسابك. من الآن، أي محادثة أخرى ترسل هذا الرقم ستُربط تلقائيًا." : lang === "es" ? "Listo ✅ Guardé el número en tu cuenta. Cualquier otro chat que envíe este número se vinculará solo." : "Saved ✅ The number is on your account. Any other chat that shares it will link on its own." : lang === "ar" ? "هذا الرقم مسجّل على حساب آخر، لذلك لن أضعه على حسابك. استخدم كود الربط." : lang === "es" ? "Ese número ya está en otra cuenta, así que no lo pondré en la tuya. Usa el código de vínculo." : "That number already belongs to another account, so I won't put it on yours. Use the link code.");
        return json({
          ok: true,
          phone: okSaved ? "saved" : "other_account",
          ...preview ? {
            preview: outbox
          } : {}
        });
      }
      const { data: res } = await db.rpc("tg_link_by_phone", {
        p_phone: phone,
        p_chat_id: chatId,
        p_username: username
      });
      const r = res ?? null;
      if (r?.ok && r.user_id) {
        const plang = r.lang ?? lang;
        const { data: stNew } = await db.rpc("tg_status", {
          p_chat_id: chatId
        });
        const nHour = Number(stNew?.hour ?? 19);
        const nHH = `${String(nHour).padStart(2, "0")}:00`;
        await send(chatId, plang === "ar" ? `تم الربط ✅ سيصلك التقرير هنا كل يوم الساعة ${nHH} بتوقيتك دون أن تطلبه. وهذا تقرير اليوم:` : plang === "es" ? `Vinculado ✅ El informe llegará aquí cada día a las ${nHH}, sin que lo pidas. Este es el de hoy:` : `Linked ✅ The report will arrive here every day at ${nHH} your time, without you asking. Here is today's:`);
        const { data: rep } = await db.rpc("tg_report", {
          p_user: r.user_id,
          p_lang: r.lang ?? null
        });
        if (rep) {
          await send(chatId, reportText(rep, r.lang ?? "en", await examsFor(r.user_id)));
          // Same as the code path: mark the day delivered so the scheduled run does not repeat it.
          await db.from("tg_report_log").insert({
            chat_id: chatId,
            user_id: r.user_id,
            local_date: rep.local_date,
            kind: "phone",
            ok: true,
            error: null
          });
        }
        return json({
          ok: true,
          linked: true,
          via: "phone",
          ...preview ? {
            preview: outbox
          } : {}
        });
      }
      const why = r?.error ?? "no_match";
      if (why === "not_registered") {
        await send(chatId, lang === "ar" ? `هذا الرقم غير مسجّل في سمير.\nأنشئ حسابًا على الموقع أولًا: ${APP_URL}\nوإذا كان لديك حساب بالفعل، اربط بكود مرة واحدة وبعدها يكفي رقمك للدخول.` : lang === "es" ? `Este número no está registrado en Samir.\nCrea una cuenta primero en: ${APP_URL}\nSi ya tienes cuenta, vincula una vez con un código y después tu número bastará.` : `This number is not registered in Samir.\nCreate an account first at: ${APP_URL}\nIf you already have an account, link once with a code and after that your number is enough.`, isPrivate ? shareKeyboard(lang) : null);
      } else {
        await send(chatId, lang === "ar" ? "لا أستطيع ربط المحادثة بهذا الرقم. اربط بكود من التطبيق:" : lang === "es" ? "No puedo vincular el chat con este número. Vincula con un código de la app:" : "I can't link the chat with this number. Link with a code from the app:");
        await send(chatId, helpText(lang, false, null), isPrivate ? shareKeyboard(lang) : null);
      }
      return json({
        ok: true,
        phone: why,
        ...preview ? {
          preview: outbox
        } : {}
      });
    }
    if (cmd === "/start") {
      if (arg) {
        const { data: res, error } = await db.rpc("tg_link", {
          p_code: arg.replace(/\D/g, ""),
          p_chat_id: chatId,
          p_username: username
        });
        if (error) {
          await send(chatId, "⚠️ " + error.message);
          return json({
            ok: false
          });
        }
        // Samir 2 pairs through the same /start CODE: its own table, its own code, no account.
        if (!res?.ok) {
          const { data: v2 } = await db.rpc("samir_v2_pair_claim", {
            p_code: arg.trim(),
            p_chat_id: chatId,
            p_lang: lang
          });
          if (v2?.ok) {
            const v2ar = lang !== "en";
            await send(chatId, v2ar ? "تم ربط سمير ٢ بهذا الشات. سينبّهك في ساعتَك." : "Samir 2 is linked to this chat. It will remind you at your hour.");
            return json({
              ok: true,
              linked: true,
              v2: true,
              ...preview ? {
                preview: outbox
              } : {}
            });
          }
        }
        if (!res?.ok) {
          await send(chatId, lang === "ar" ? "الكود غير صحيح أو انتهت صلاحيته. اطلب كودًا جديدًا من التطبيق." : lang === "es" ? "El código no es válido o ha caducado. Pide uno nuevo en la app." : "That code is wrong or expired. Make a new one in the app.");
          return json({
            ok: true,
            ...preview ? {
              preview: outbox
            } : {}
          });
        }
        const { data: rep } = await db.rpc("tg_report", {
          p_user: res.user_id,
          p_lang: res.lang ?? null
        });
        const linkLang = res.lang ?? lang;
        const { data: stNew } = await db.rpc("tg_status", {
          p_chat_id: chatId
        });
        const nHour = Number(stNew?.hour ?? 19);
        const nHH = `${String(nHour).padStart(2, "0")}:00`;
        await send(chatId, linkLang === "ar" ? `تم الربط ✅ سيصلك التقرير هنا كل يوم الساعة ${nHH} بتوقيتك دون أن تطلبه. وهذا تقرير اليوم:` : linkLang === "es" ? `Vinculado ✅ El informe llegará aquí cada día a las ${nHH}, sin que lo pidas. Este es el de hoy:` : `Linked ✅ The report will arrive here every day at ${nHH} your time, without you asking. Here is today's:`);
        if (rep) {
          await send(chatId, reportText(rep, res.lang ?? "en", await examsFor(res.user_id)));
          // Mark the day as delivered, so the scheduled run does not send the same report again an
          // hour later on the day the student links. /report still answers on demand.
          await db.from("tg_report_log").insert({
            chat_id: chatId,
            user_id: res.user_id,
            local_date: rep.local_date,
            kind: "link",
            ok: true,
            error: null
          });
        }
        return json({
          ok: true,
          linked: true,
          ...preview ? {
            preview: outbox
          } : {}
        });
      }
      await send(chatId, helpText(lang, !!link, st), isPrivate ? shareKeyboard(lang) : null);
      return json({
        ok: true,
        ...preview ? {
          preview: outbox
        } : {}
      });
    }
    if (cmd === "/report" || cmd === "/hoy") {
      if (!link) {
        await send(chatId, helpText(lang, false, null), isPrivate ? shareKeyboard(lang) : null);
        return json({
          ok: true,
          ...preview ? {
            preview: outbox
          } : {}
        });
      }
      const { data: rep } = await db.rpc("tg_report", {
        p_user: link.user_id,
        p_lang: link.lang ?? null
      });
      if (rep) await send(chatId, reportText(rep, lang, await examsFor(link.user_id)));
      return json({
        ok: true,
        ...preview ? {
          preview: outbox
        } : {}
      });
    }
    if (cmd === "/goal") {
      if (!link) {
        await send(chatId, helpText(lang, false, null), isPrivate ? shareKeyboard(lang) : null);
        return json({
          ok: true,
          ...preview ? {
            preview: outbox
          } : {}
        });
      }
      const n = Number((arg.match(/\d+/) ?? [])[0]);
      if (!n) {
        await send(chatId, lang === "ar" ? "أرسل عدد الدقائق، مثال: /goal 30" : lang === "es" ? "Envía los minutos, por ejemplo: /goal 30" : "Send the minutes, for example: /goal 30");
        return json({
          ok: true,
          ...preview ? {
            preview: outbox
          } : {}
        });
      }
      const { data: res } = await db.rpc("tg_set_link", {
        p_chat_id: chatId,
        p_lang: null,
        p_hour: null,
        p_goal: n
      });
      await send(chatId, res?.ok ? lang === "ar" ? `تم ✅ هدف المذاكرة ${n} دقيقة في اليوم.` : lang === "es" ? `Listo ✅ Meta de ${n} minutos al día.` : `Saved ✅ Study target is ${n} minutes a day.` : lang === "ar" ? "يجب أن تكون الدقائق بين 5 و 720." : "Minutes must be between 5 and 720.");
      return json({
        ok: true,
        ...preview ? {
          preview: outbox
        } : {}
      });
    }
    if (cmd === "/hour") {
      if (!link) {
        await send(chatId, helpText(lang, false, null), isPrivate ? shareKeyboard(lang) : null);
        return json({
          ok: true,
          ...preview ? {
            preview: outbox
          } : {}
        });
      }
      const n = Number((arg.match(/\d+/) ?? [])[0]);
      if (!(n >= 0 && n <= 23)) {
        await send(chatId, "0–23");
        return json({
          ok: true,
          ...preview ? {
            preview: outbox
          } : {}
        });
      }
      await db.rpc("tg_set_link", {
        p_chat_id: chatId,
        p_lang: null,
        p_hour: n,
        p_goal: null
      });
      await send(chatId, lang === "ar" ? `تم ✅ التقرير هيوصلك الساعة ${n}:00 بتوقيتك.` : lang === "es" ? `Listo ✅ Informe a las ${n}:00.` : `Saved ✅ The report arrives at ${n}:00 your time.`);
      return json({
        ok: true,
        ...preview ? {
          preview: outbox
        } : {}
      });
    }
    if (cmd === "/lang") {
      const l = arg.toLowerCase().slice(0, 2);
      if (![
        "ar",
        "en",
        "es"
      ].includes(l)) {
        await send(chatId, "/lang ar | en | es");
        return json({
          ok: true,
          ...preview ? {
            preview: outbox
          } : {}
        });
      }
      if (link) await db.rpc("tg_set_link", {
        p_chat_id: chatId,
        p_lang: l,
        p_hour: null,
        p_goal: null
      });
      await send(chatId, helpText(l, !!link, st), isPrivate ? shareKeyboard(lang) : null);
      return json({
        ok: true,
        ...preview ? {
          preview: outbox
        } : {}
      });
    }
    if (cmd === "/stop") {
      await db.rpc("tg_unlink", {
        p_chat_id: chatId
      });
      await send(chatId, lang === "ar" ? "تم إيقاف التقرير. إذا أردت العودة، أرسل كودًا جديدًا." : lang === "es" ? "Informe detenido. Si vuelves, envía un código nuevo." : "Report stopped. If you come back, send a new code.");
      return json({
        ok: true,
        ...preview ? {
          preview: outbox
        } : {}
      });
    }
    if (cmd === "/status") {
      if (!link) {
        await send(chatId, helpText(lang, false, null), isPrivate ? shareKeyboard(lang) : null);
        return json({
          ok: true,
          ...preview ? {
            preview: outbox
          } : {}
        });
      }
      await send(chatId, helpText(lang, true, st), isPrivate ? shareKeyboard(lang) : null);
      return json({
        ok: true,
        ...preview ? {
          preview: outbox
        } : {}
      });
    }
    if (cmd === "/link" || cmd === "/code" || cmd === "/start_code") {
      await send(chatId, helpText(lang, !!link, st), isPrivate ? shareKeyboard(lang) : null);
      return json({
        ok: true,
        ...preview ? {
          preview: outbox
        } : {}
      });
    }
    if (link) {
      // Free text from a linked chat: the assistant answers from the student's own data.
      const providers = loadProviders();
      const trace: any[] = [];
      const reply = await assistantTurn(db, providers, chatId, link.user_id, lang, text, preview ? trace : undefined);
      await send(chatId, esc(reply));
      return json({
        ok: true,
        assistant: true,
        ...preview ? {
          preview: outbox,
          trace
        } : {}
      });
    }
    await send(chatId, helpText(lang, false, null), isPrivate ? shareKeyboard(lang) : null);
    return json({
      ok: true,
      ...preview ? {
        preview: outbox
      } : {}
    });
  }
  // ---- 2. The scheduled run ----
  const { data: cfg } = await db.from("app_config").select("value").eq("key", "tg_secret").maybeSingle();
  const secret = cfg?.value ?? "";
  if (!secret || (req.headers.get("x-tg-secret") ?? "") !== secret) return json({
    error: "Unauthorized"
  }, 401);
  // A dry run needs no bot token: it returns the composed messages without sending, so the numbers
  // can be checked before a bot exists.
  const dry = reqUrl.searchParams.get("dry") === "1";
  if (!token && !dry) return json({
    ok: true,
    skipped: "no_bot_token"
  });
  const { data: due, error } = await db.rpc("tg_candidates");
  if (error) return json({
    error: error.message
  }, 500);
  const results = [];
  for (const c of due ?? []){
    const { data: rep } = await db.rpc("tg_report", {
      p_user: c.user_id,
      p_lang: c.lang ?? null
    });
    if (!rep) continue;
    const text = reportText(rep, c.lang ?? "en", await examsFor(c.user_id));
    if (dry) {
      results.push({
        chat_id: c.chat_id,
        relation: c.relation,
        text
      });
      continue;
    }
    // Claim the day before sending, so two overlapping runs can never send twice.
    const { error: claimErr } = await db.from("tg_report_log").insert({
      chat_id: c.chat_id,
      user_id: c.user_id,
      local_date: c.local_date,
      kind: "daily",
      ok: false,
      error: "sending"
    });
    if (claimErr) {
      results.push({
        chat_id: c.chat_id,
        skipped: true,
        reason: claimErr.message
      });
      continue;
    }
    const out = await send(c.chat_id, text);
    await db.from("tg_report_log").update({
      ok: out.ok,
      error: out.error ?? null
    }).eq("chat_id", c.chat_id).eq("user_id", c.user_id).eq("local_date", c.local_date);
    results.push({
      chat_id: c.chat_id,
      ok: out.ok,
      error: out.error
    });
  }
  return json({
    ok: true,
    checked: (due ?? []).length,
    results
  });
});
