// Judge demo mode, Telegram side (competition judging only).
//
// A judge opens https://t.me/Samir_Tutor_AIbot?start=judge_demo and presses Start. This module gives
// that chat its own demo session: a sample book, sample study results, a sample plan, report and
// reminder, all from ./seed.ts. It reads no student row, calls no model, and never links the chat to
// an account, so nothing here can touch a real student and nothing can be empty during judging.
//
// It is one self-contained module behind one switch (JUDGE_DEMO_ENABLED). With the switch off,
// index.ts does not call it and /start judge_demo falls through to the ordinary code path.
// Removing the feature: delete this folder, the import and the guarded block in index.ts, and drop
// the judge_demo_sessions table.
import seed from "./seed.ts";
import { reply, welcomeText, bookIntroText } from "./engine.ts";

export const JUDGE_DEMO_ENABLED = true;
const PAYLOAD = "judge_demo";

// The two ways in: the deep link, and the plain /demo command.
export function isJudgeDemoStart(cmd: string, arg: string): boolean {
  const a = String(arg ?? "").trim().toLowerCase();
  if (cmd === "/demo") return true;
  return cmd === "/start" && (a === PAYLOAD || a.startsWith(PAYLOAD + "_"));
}

function newToken(): string {
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  return Array.from(b).map((x) => x.toString(16).padStart(2, "0")).join("");
}

const esc = (s: any) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

type Ctx = {
  db: any;
  chatId: string;
  text: string;
  tgLang: string;
  preview: boolean;
  outbox: string[];
  send: (chat_id: string, text: string, markup?: any) => Promise<{ ok: boolean; error?: string }>;
  appUrl: string;
};

// The buttons a judge uses in the demo chat. Plain reply-keyboard buttons, so a tap arrives as the
// text of the button and goes through the same matcher as a typed question.
function demoKeyboard(lang: string) {
  const ar = lang === "ar";
  return {
    keyboard: [
      [{ text: ar ? "خطة مذاكرة" : "Study plan" }, { text: ar ? "تقرير تجريبي" : "Demo report" }],
      [{ text: ar ? "تذكير تجريبي" : "Demo reminder" }, { text: ar ? "ما هو البناء الضوئي؟" : "What is photosynthesis?" }]
    ],
    resize_keyboard: true,
    is_persistent: true
  };
}

function dashboardButton(appUrl: string, token: string, lang: string) {
  const ar = lang === "ar";
  return {
    inline_keyboard: [[{ text: ar ? "🖥 افتح لوحة العرض على الموقع" : "🖥 Open the dashboard", url: `${appUrl}/?demo=${token}` }]]
  };
}

export async function handleJudgeDemo(c: Ctx): Promise<any | null> {
  // The command and its argument are read here, so the caller only hands over the raw message.
  const raw = String(c.text ?? "").trim();
  const [cmdRaw, ...rest] = raw.split(/\s+/);
  const cmd = (cmdRaw || "").toLowerCase().replace(/@[\w_]+$/, "");
  const arg = rest.join(" ").trim();
  const start = isJudgeDemoStart(cmd, arg);
  let row: any = null;
  try {
    const { data } = await c.db.from("judge_demo_sessions").select("token,lang,turns,questions").eq("chat_id", c.chatId).maybeSingle();
    row = data ?? null;
  } catch (_) {
    // No demo table: stay out of the way and let the ordinary bot answer.
    if (!start) return null;
  }
  if (!start && !row) return null;

  const lang = /[\u0600-\u06FF]/.test(raw) ? "ar" : (row?.lang ?? c.tgLang) === "ar" ? "ar" : "en";
  const s = seed[lang === "ar" ? "ar" : "en"];

  // A photo, sticker or file in a demo chat: say what the demo takes, rather than going quiet.
  if (!raw && row) {
    await c.send(c.chatId, lang === "ar"
      ? "في هذا العرض التجريبي اكتب سؤالك كنص، وسأجيب من الكتاب التجريبي مع رقم الصفحة."
      : "In this demo, type your question as text and I will answer from the sample book with its page number.");
    return { ok: true, demo: true, kind: "nontext" };
  }

  // ---- 1. The deep link: create (or reuse) this judge's own session ----
  if (start) {
    const token = row?.token ?? newToken();
    try {
      if (row) {
        await c.db.from("judge_demo_sessions").update({ last_seen_at: new Date().toISOString(), lang }).eq("chat_id", c.chatId);
      } else {
        await c.db.from("judge_demo_sessions").insert({ chat_id: c.chatId, token, lang, questions: [] });
      }
    } catch (_) {
      // The session row is a convenience, not a dependency: the demo still answers below.
    }
    await c.send(c.chatId, esc(welcomeText(seed, lang)), dashboardButton(c.appUrl, token, lang));
    await c.send(c.chatId, esc(bookIntroText(seed, lang)), demoKeyboard(lang));
    return { ok: true, demo: true, started: true, token };
  }

  // A bare /start or /help in a demo chat shows the demo home again, not a book answer.
  if (cmd === "/start" || cmd === "/help") {
    await c.send(c.chatId, esc(welcomeText(seed, lang)), dashboardButton(c.appUrl, row.token, lang));
    await c.send(c.chatId, esc(bookIntroText(seed, lang)), demoKeyboard(lang));
    return { ok: true, demo: true, home: true };
  }

  // ---- 2. Anything else in a demo chat is answered from the sample data ----
  const out = reply(seed, lang, c.text);
  await c.send(c.chatId, esc(out.text));
  try {
    const prev = Array.isArray(row?.questions) ? row.questions : [];
    const questions = out.kind === "answer" && out.page
      ? [...prev, { q: String(c.text).slice(0, 200), page: out.page, at: new Date().toISOString() }].slice(-20)
      : prev;
    await c.db.from("judge_demo_sessions")
      .update({ last_seen_at: new Date().toISOString(), turns: Number(row?.turns ?? 0) + 1, lang, questions })
      .eq("chat_id", c.chatId);
  } catch (_) {}
  return { ok: true, demo: true, kind: out.kind, page: out.page };
}
