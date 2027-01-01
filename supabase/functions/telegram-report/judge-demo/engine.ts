// The demo's answer engine: deterministic, offline, no model and no database.
//
// A judge's question is matched against the sample book in seed.js and answered from that page, with
// the page number cited. Nothing is generated, so the demo cannot invent a fact, cannot be slow and
// cannot hit a daily limit. The same file runs on the site and inside the Telegram bot
// (sync-to-bot.sh copies it), so a judge sees the same answer in both places.

const AR_DIACRITICS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;

const STOP = new Set([
  // Arabic
  'ما', 'ماذا', 'هو', 'هي', 'في', 'من', 'على', 'عن', 'الى', 'مع', 'هل', 'كيف', 'لماذا',
  'اين', 'متى', 'التي', 'الذي', 'و', 'او', 'ثم', 'هذا', 'هذه', 'ذلك', 'تلك', 'كان',
  'يكون', 'ان', 'قد', 'كل', 'بعض', 'بين', 'عند', 'حتى', 'لكن', 'لم', 'لا', 'بعد',
  'قبل', 'اي', 'وضح', 'اشرح', 'اذكر', 'عدد', 'مثال', 'سؤال', 'لي', 'عني', 'شرح', 'هيا', 'هيا',
  // English
  'what', 'whats', 'is', 'are', 'the', 'a', 'an', 'of', 'in', 'on', 'to', 'for', 'and', 'or',
  'how', 'why', 'when', 'where', 'which', 'does', 'do', 'did', 'can', 'could', 'you', 'me',
  'tell', 'explain', 'describe', 'give', 'list', 'please', 'about', 'with', 'that', 'this',
  'it', 'its', 'be', 'was', 'were', 'there', 'their', 'my', 'i'
]);

export function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(AR_DIACRITICS, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[ؤئ]/g, 'ء')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Arabic attaches the article to the word, so "الغذاء" and "غذاء" must compare equal.
function bare(word) {
  return word.replace(/^(وال|بال|كال|فال|لل|ال)/, '');
}

function words(text) {
  return normalize(text)
    .split(' ')
    .map(bare)
    .filter(Boolean);
}

function terms(text) {
  return words(text).filter((w) => w.length > 1 && !STOP.has(w));
}

// Scores every page of the sample book against the question and returns the best page, if any page
// really matches. Matching is word by word: a short word like "دم" must not score just because it
// sits inside another word. A question nothing matches is answered honestly, not guessed.
export function searchBook(book, query) {
  const q = terms(query);
  if (!q.length) return null;
  let best = null;
  for (const page of book.pages) {
    const body = new Set(words(page.text + ' ' + page.answer));
    const title = new Set(words(page.title));
    const keys = new Set((page.keys || []).flatMap((k) => words(k)));
    let score = 0;
    for (const t of q) {
      let s = 0;
      if (title.has(t) || keys.has(t)) s += 4;
      if (body.has(t)) s += 3;
      else if (t.length >= 3 && [...body].some((w) => w.startsWith(t))) s += 2;
      else if (t.length >= 4 && normalize(page.text).includes(t)) s += 1;
      score += s;
    }
    if (!best || score > best.score) best = { page, score };
  }
  return best && best.score >= 3 ? best : null;
}

export function classify(text) {
  const n = normalize(text);
  if (!n) return 'help';
  if (/(^|\s)(خطه|خطط|نظم|جدول|plan|schedule|organi[sz]e)(\s|$)/.test(n)) return 'plan';
  if (/(^|\s)(تقرير|report|احصائ|stats|summary)(\s|$)/.test(n)) return 'report';
  if (/(^|\s)(تذكير|ذكرني|فكرني|remind|reminder)(\s|$)/.test(n)) return 'reminder';
  if (/(^|\s)(مساعده|help|اوامر|commands)(\s|$)/.test(n)) return 'help';
  return 'question';
}

const L = (lang, ar, en) => (lang === 'ar' ? ar : en);

// Arabic screens use Arabic-Indic digits, so a sentence never mixes ١٢ and 12.
const AR_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
export function num(n, lang) {
  const s = String(n);
  return lang === 'ar' ? s.replace(/\d/g, (d) => AR_DIGITS[Number(d)]) : s;
}

// Arabic counts a noun differently for 1, 2, 3–10 and 11+.
const AR_FORMS = {
  minute: ['دقيقة', 'دقيقتان', 'دقائق', 'دقيقة'],
  day: ['يوم', 'يومان', 'أيام', 'يومًا'],
  page: ['صفحة', 'صفحتان', 'صفحات', 'صفحة'],
  question: ['سؤال', 'سؤالان', 'أسئلة', 'سؤالًا'],
  mistake: ['خطأ', 'خطآن', 'أخطاء', 'خطأً']
};
export function count(n, lang, kind) {
  if (lang !== 'ar') {
    const en = { minute: 'min', day: 'days', page: 'pages', question: 'questions', mistake: 'mistakes' };
    const one = { minute: 'min', day: 'day', page: 'page', question: 'question', mistake: 'mistake' };
    return `${num(n, lang)} ${n === 1 ? one[kind] : en[kind]}`;
  }
  const [one, two, few, many] = AR_FORMS[kind];
  // Arabic says "دقيقتان" for two, so the digit would only repeat it.
  if (n === 2) return two;
  const word = n === 1 ? one : n >= 3 && n <= 10 ? few : many;
  return `${num(n, lang)} ${word}`;
}

const MONTHS = {
  ar: ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
};

function dateIn(days, lang) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const m = MONTHS[lang === 'ar' ? 'ar' : 'en'][d.getMonth()];
  return `${num(d.getDate(), lang)} ${m}`;
}

export function welcomeText(seed, lang) {
  const s = seed[lang === 'ar' ? 'ar' : 'en'];
  const pages = count(s.book.pagesCount, lang, 'page');
  return [
    L(lang, 'مرحبًا بك في العرض التجريبي لسمير 👋', 'Welcome to the Samir judge demo 👋'),
    L(lang,
      'هذه جلسة خاصة بك وحدك، بكتاب تجريبي ونتائج مذاكرة تجريبية. لا يوجد حساب حقيقي، ولا تُقرأ بيانات أي طالب، ولا يُستخدم نموذج ذكاء اصطناعي في هذا العرض.',
      'This is your own session, with a sample book and sample study results. There is no real account, no student data is read, and no AI model is called in this demo.'),
    L(lang, `الكتاب التجريبي: ${s.book.title} (${pages}).`, `Sample book: ${s.book.title} (${pages}).`),
    L(lang,
      'جرّب: «خطة مذاكرة» أو اسأل سؤالًا من الكتاب، أو اطلب «تقرير تجريبي» أو «تذكير تجريبي».',
      'Try “study plan”, ask a question from the book, or ask for a “demo report” or a “demo reminder”.')
  ].join('\n');
}

export function bookIntroText(seed, lang) {
  const s = seed[lang === 'ar' ? 'ar' : 'en'];
  const pages = count(s.book.pagesCount, lang, 'page');
  const covers = s.book.pages.map((p) => p.title).slice(0, 6).join(' · ');
  return L(lang,
    `📘 ${s.book.title} · ${s.book.kind} · ${pages}\nيغطي: ${covers}…`,
    `📘 ${s.book.title} · ${s.book.kind} · ${pages}\nCovers: ${covers}…`);
}

export function planText(seed, lang) {
  const s = seed[lang === 'ar' ? 'ar' : 'en'];
  const dayName = (d) =>
    L(lang,
      d === 'today' ? 'اليوم' : d === 'tomorrow' ? 'غدًا' : 'بعد غد',
      d === 'today' ? 'Today' : d === 'tomorrow' ? 'Tomorrow' : 'The day after');
  const total = s.plan.reduce((n, d) => n + d.items.reduce((m, i) => m + i.minutes, 0), 0);
  const lines = [
    L(lang, '🗓 خطة مذاكرة تجريبية', '🗓 Demo study plan'),
    L(lang, `مبنية على الكتاب التجريبي: ${s.book.title}.`, `Built from the sample book: ${s.book.title}.`)
  ];
  for (const d of s.plan) {
    lines.push(`${dayName(d.day)}:`);
    for (const i of d.items) lines.push(`• ${i.title} — ${count(i.minutes, lang, 'minute')}`);
  }
  lines.push(L(lang, `الإجمالي ${count(total, lang, 'minute')} على ثلاثة أيام.`, `Total ${count(total, lang, 'minute')} over three days.`));
  return lines.join('\n');
}

export function reportText(seed, lang) {
  const s = seed[lang === 'ar' ? 'ar' : 'en'];
  const st = s.stats;
  const left = Math.max(0, st.goalMinutes - st.minutesToday);
  const lines = [
    L(lang, '📊 تقرير مذاكرة تجريبي · اليوم', '📊 Demo study report · today'),
    L(lang,
      `أُنجز: ${count(st.minutesToday, lang, 'minute')} · ${count(st.questionsToday, lang, 'question')} · ${count(st.pagesToday, lang, 'page')}`,
      `Done: ${count(st.minutesToday, lang, 'minute')} · ${count(st.questionsToday, lang, 'question')} · ${count(st.pagesToday, lang, 'page')}`),
    L(lang,
      `السلسلة: ${count(st.streakDays, lang, 'day')} · العملات: ${num(st.coins, lang)} (+${num(st.coinsToday, lang)} اليوم)`,
      `Streak: ${count(st.streakDays, lang, 'day')} · Coins: ${num(st.coins, lang)} (+${num(st.coinsToday, lang)} today)`),
    L(lang,
      `هدف اليوم: ${count(st.goalMinutes, lang, 'minute')} · المتبقي ${count(left, lang, 'minute')}`,
      `Today's target: ${count(st.goalMinutes, lang, 'minute')} · ${count(left, lang, 'minute')} left`),
    L(lang,
      `أقرب امتحان: ${s.book.subject} — ${dateIn(st.examInDays, lang)} (بعد ${count(st.examInDays, lang, 'day')})`,
      `Next exam: ${s.book.subject} — ${dateIn(st.examInDays, lang)} (in ${count(st.examInDays, lang, 'day')})`),
    L(lang,
      `مفتوح للمراجعة: ${count(st.openMistakes.length, lang, 'mistake')} — «${st.openMistakes[0].question}»`,
      `Open for review: ${count(st.openMistakes.length, lang, 'mistake')} — “${st.openMistakes[0].question}”`)
  ];
  return lines.join('\n');
}

export function reminderText(seed, lang) {
  const s = seed[lang === 'ar' ? 'ar' : 'en'];
  return L(lang,
    `🔔 تذكير تجريبي\n${s.reminder.text}\n(هذه رسالة نموذجية أُرسلت الآن؛ في حساب حقيقي تصل في موعدها.)`,
    `🔔 Demo reminder\n${s.reminder.text}\n(This is a sample message sent now; on a real account it arrives at its time.)`);
}

export function answerText(seed, lang, query) {
  const s = seed[lang === 'ar' ? 'ar' : 'en'];
  const hit = searchBook(s.book, query);
  if (!hit) {
    const covers = s.book.pages.map((p) => p.title);
    return {
      text: L(lang,
        `هذا الكتاب التجريبي لا يغطي هذا السؤال، ولن أخمّن إجابة.\nيغطي الكتاب: ${covers.slice(0, 5).join(' · ')}.\nاسأل عن أحد هذه الموضوعات وسأجيب من صفحته.`,
        `The sample book does not cover that question, and I will not guess an answer.\nIt covers: ${covers.slice(0, 5).join(' · ')}.\nAsk about one of these and I will answer from its page.`),
      page: null
    };
  }
  return {
    text: `${hit.page.answer}\n${L(lang, `📖 المصدر: صفحة ${num(hit.page.n, lang)} — ${hit.page.title}`, `📖 Source: page ${num(hit.page.n, lang)} — ${hit.page.title}`)}`,
    page: hit.page.n
  };
}

// One entry point for both surfaces: what the demo says back to a judge's message.
export function reply(seed, lang, text) {
  const kind = classify(text);
  if (kind === 'plan') return { kind, text: planText(seed, lang), page: null };
  if (kind === 'report') return { kind, text: reportText(seed, lang), page: null };
  if (kind === 'reminder') return { kind, text: reminderText(seed, lang), page: null };
  if (kind === 'help') return { kind, text: welcomeText(seed, lang), page: null };
  const a = answerText(seed, lang, text);
  return { kind: 'answer', text: a.text, page: a.page };
}
