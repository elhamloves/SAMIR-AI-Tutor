// Judge demo mode, site side (competition judging only).
//
// One self-contained page. It reads nothing from Supabase except a read-only summary of the judge's
// own Telegram demo session, signs nobody in, and answers from the sample book in seed.js through the
// same engine the bot uses. Turning the switch off (JUDGE_DEMO_ENABLED in ./index.jsx) removes the
// entry from the site and leaves the student app exactly as it was.
//
// Every message the demo says is composed at render time from the current language, so a judge who
// switches language gets one language on the whole screen: the greeting, the book card, the plan, the
// report, the reminder and the answers. Only the judge's own typed words stay as they typed them.
import { useEffect, useMemo, useRef, useState } from 'react';
import seed from './seed.js';
import { reply, welcomeText, bookIntroText, reportText, reminderText, planText, answerText, num } from './engine.js';
import { supabase, backendConfigured } from '../lib/supabaseClient.js';
import './judgeDemo.css';

const T = {
  ar: {
    brand: 'سمير',
    badge: 'عرض تجريبي للجنة التحكيم',
    session: 'جلسة',
    note: 'بيانات تجريبية: كتاب تجريبي ونتائج مذاكرة تجريبية. لا يوجد حساب حقيقي، ولا تُقرأ بيانات أي طالب، ولا يُستخدم نموذج ذكاء اصطناعي في هذا العرض.',
    chatTitle: 'اسأل سمير عن الكتاب التجريبي',
    placeholder: 'اكتب سؤالًا من الكتاب…',
    send: 'إرسال',
    suggestions: 'جرّب أحد هذه الأسئلة',
    sideTitle: 'نتائج المذاكرة التجريبية',
    planTitle: 'خطة المذاكرة',
    planHint: 'علّم ما أنجزته لتجربة المتابعة.',
    statMinutes: 'دقائق اليوم',
    statQuestions: 'أسئلة',
    statPages: 'صفحات',
    statStreak: 'السلسلة',
    statCoins: 'العملات',
    statGoal: 'هدف اليوم',
    statExam: 'أقرب امتحان',
    statMistakes: 'للمراجعة',
    day: 'يوم',
    min: 'دقيقة',
    reportBtn: 'تقرير تجريبي',
    reminderBtn: 'تذكير تجريبي',
    fromTelegram: 'من محادثتك في تليجرام',
    langLabel: 'اللغة',
    backToApp: 'العودة إلى سمير',
    progress: 'أنجزت',
    of: 'من',
    today: 'اليوم',
    tomorrow: 'غدًا',
    after: 'بعد غد',
    pages: 'صفحات',
    goalLine: 'هدف اليوم',
    goalDone: 'أتممت هدف اليوم',
    goalNow: 'أصبحت السلسلة',
    rewardRule: 'كل نشاط مذاكرة يضيف ٥ عملات، وإتمام هدف اليوم يزيد السلسلة يومًا.',
    planned: 'اقتراح مجموعات الدراسة والمسابقات حسب مستوى الطالب: ميزة مخططة، وليست متاحة في هذا العرض.',
    coinsEarned: 'عملات هذا العرض'
  },
  en: {
    brand: 'Samir',
    badge: 'Judge demo',
    session: 'Session',
    note: 'Sample data: a sample book and sample study results. No real account, no student data is read, and no AI model is called in this demo.',
    chatTitle: 'Ask Samir about the sample book',
    placeholder: 'Ask a question from the book…',
    send: 'Send',
    suggestions: 'Try one of these',
    sideTitle: 'Sample study results',
    planTitle: 'Study plan',
    planHint: 'Tick what you finished to see it track.',
    statMinutes: 'Minutes today',
    statQuestions: 'Questions',
    statPages: 'Pages',
    statStreak: 'Streak',
    statCoins: 'Coins',
    statGoal: "Today's target",
    statExam: 'Next exam',
    statMistakes: 'To review',
    day: 'days',
    min: 'min',
    reportBtn: 'Demo report',
    reminderBtn: 'Demo reminder',
    fromTelegram: 'From your Telegram chat',
    langLabel: 'Language',
    backToApp: 'Back to Samir',
    progress: 'Done',
    of: 'of',
    today: 'Today',
    tomorrow: 'Tomorrow',
    after: 'Day after',
    pages: 'pages',
    goalLine: "Today's target",
    goalDone: 'Target reached',
    goalNow: 'Streak is now',
    rewardRule: 'Each study action adds 5 coins, and reaching the daily target adds a day to the streak.',
    planned: 'Study groups and competitions recommended from a student\u2019s level: a planned feature, not available in this demo.',
    coinsEarned: 'coins in this demo'
  }
};

const KEY = (token) => `samir_judge_demo_v3:${token}`;

function randomToken() {
  const b = new Uint8Array(6);
  crypto.getRandomValues(b);
  return Array.from(b).map((x) => x.toString(16).padStart(2, '0')).join('');
}

function loadState(token) {
  try {
    const raw = localStorage.getItem(KEY(token));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveState(token, state) {
  try {
    localStorage.setItem(KEY(token), JSON.stringify(state));
  } catch {
    /* a judge with storage turned off still gets the whole demo */
  }
}

// Every line the demo says, in the language on screen right now.
function textOf(m, lang) {
  switch (m.kind) {
    case 'greet': return welcomeText(seed, lang);
    case 'book': return bookIntroText(seed, lang);
    case 'plan': return planText(seed, lang);
    case 'report': return reportText(seed, lang);
    case 'reminder': return reminderText(seed, lang);
    // An answer belongs to the question it answered, so it keeps that question's language: the
    // screen's language moves the demo's own lines, never the pair of a judge's words and its reply.
    case 'answer': return answerText(seed, m.lang || lang, m.q).text;
    default: return m.text || '';
  }
}

export default function JudgeDemo({ initialToken }) {
  const [lang, setLang] = useState(() => {
    const saved = localStorage.getItem('samir_lang');
    if (saved === 'ar' || saved === 'en') return saved;
    return String(navigator.language || 'ar').toLowerCase().startsWith('en') ? 'en' : 'ar';
  });
  const t = T[lang];
  const s = seed[lang];
  const [token] = useState(() => initialToken || randomToken());
  const fromTelegram = Boolean(initialToken);

  const [messages, setMessages] = useState(() => {
    const saved = loadState(token);
    if (saved?.messages?.length) return saved.messages;
    return [
      { id: 'greet', role: 'samir', kind: 'greet' },
      { id: 'book', role: 'samir', kind: 'book' }
    ];
  });
  const [checked, setChecked] = useState(() => loadState(token)?.checked || {});
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const [tg, setTg] = useState(null);
  const listRef = useRef(null);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    localStorage.setItem('samir_lang', lang);
  }, [lang]);

  useEffect(() => {
    saveState(token, { messages, checked });
  }, [token, messages, checked]);

  // Only a session opened from the bot's dashboard button has anything to show here, and only once
  // the judge has asked something in Telegram. A site-only judge never sees this panel at all.
  useEffect(() => {
    if (!fromTelegram || !backendConfigured) return undefined;
    let alive = true;
    supabase
      .rpc('judge_demo_public', { p_token: initialToken })
      .then(({ data }) => {
        if (alive && data && data.ok) setTg(data);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [fromTelegram, initialToken]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, thinking]);

  const planTotal = useMemo(() => s.plan.reduce((n, d) => n + d.items.length, 0), [s]);
  const planDone = useMemo(() => Object.values(checked).filter(Boolean).length, [checked]);

  // The reward loop the student app already runs, on the demo's sample numbers: a study action adds
  // 5 coins, the minutes it took count towards the daily target, and meeting the target adds a day
  // to the streak. Ticking a plan item is the action here, so a judge can watch all three move.
  const reward = useMemo(() => {
    const items = [];
    s.plan.forEach((d, di) => d.items.forEach((it, ii) => { if (checked[`${di}-${ii}`]) items.push(it); }));
    const questions = messages.filter((m) => m.role === 'judge').length;
    const actions = items.length + questions;
    const minutes = s.stats.minutesToday + items.reduce((n, it) => n + (it.minutes || 0), 0);
    const reached = minutes >= s.stats.goalMinutes;
    return {
      coins: s.stats.coins + actions * 5,
      minutes,
      reached,
      streak: s.stats.streakDays + (reached ? 1 : 0),
      pct: Math.min(100, Math.round((minutes / s.stats.goalMinutes) * 100)),
    };
  }, [s, checked, messages]);

  function ask(text) {
    const q = String(text || '').trim();
    if (!q) return;
    setInput('');
    setMessages((prev) => [...prev, { id: `q-${Date.now()}`, role: 'judge', text: q }]);
    // The answer is already known: the pause is only so the reply reads as a reply, not as a jump.
    setThinking(true);
    setTimeout(() => {
      setMessages((prev) => [...prev, { id: `a-${Date.now()}`, role: 'samir', kind: 'answer', q, lang }]);
      setThinking(false);
    }, 200);
  }

  function pushAction(kind) {
    setMessages((prev) => [...prev, { id: `a-${Date.now()}`, role: 'samir', kind }]);
  }

  const examDate = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() + s.stats.examInDays);
    const months = lang === 'ar'
      ? ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر']
      : ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${num(d.getDate(), lang)} ${months[d.getMonth()]}`;
  }, [s, lang]);

  const dayLabel = (i) => (i === 0 ? t.today : i === 1 ? t.tomorrow : t.after);

  return (
    <div className="jd-root" dir={lang === 'ar' ? 'rtl' : 'ltr'} data-lang={lang}>
      <header className="jd-top">
        <div className="jd-brand">
          <img src="/samir-avatar.jpg" alt="" />
          <span>{t.brand}</span>
          <em className="jd-badge">{t.badge}</em>
        </div>
        <div className="jd-top-right">
          <span className="jd-session" title={token}>
            {t.session} #{token.slice(0, 6)}
          </span>
          <div className="jd-lang" role="group" aria-label={t.langLabel}>
            <button type="button" className={lang === 'ar' ? 'on' : ''} onClick={() => setLang('ar')}>العربية</button>
            <button type="button" className={lang === 'en' ? 'on' : ''} onClick={() => setLang('en')}>English</button>
          </div>
          <a className="jd-back" href="/">{t.backToApp}</a>
        </div>
      </header>

      <p className="jd-note">{t.note}</p>

      <main className="jd-grid">
        <section className="jd-chat" aria-label={t.chatTitle}>
          <div className="jd-chat-head">
            <div>
              <strong>{s.book.title}</strong>
              <span>{s.book.kind} · {num(s.book.pagesCount, lang)} {t.pages}</span>
            </div>
            <em>{s.book.subject}</em>
          </div>

          <div className="jd-messages" ref={listRef}>
            {messages.map((m) => (
              <div key={m.id} className={`jd-msg ${m.role === 'judge' ? 'me' : 'samir'}${m.kind === 'book' ? ' book' : ''}`}>
                {m.role === 'samir' && <img src="/samir-avatar.jpg" alt="" className="jd-av" />}
                <div className="jd-bubble">
                  <span className="jd-text" dir="auto">{textOf(m, lang)}</span>
                </div>
              </div>
            ))}
            {thinking && (
              <div className="jd-msg samir">
                <img src="/samir-avatar.jpg" alt="" className="jd-av" />
                <div className="jd-bubble jd-typing"><i /><i /><i /></div>
              </div>
            )}
          </div>

          {messages.length <= 3 && (
            <div className="jd-suggest">
              <span>{t.suggestions}</span>
              <div>
                {s.suggestions.map((q) => (
                  <button type="button" key={q} onClick={() => ask(q)}>{q}</button>
                ))}
              </div>
            </div>
          )}

          <form
            className="jd-compose"
            onSubmit={(e) => {
              e.preventDefault();
              ask(input);
            }}
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={t.placeholder}
              aria-label={t.placeholder}
            />
            <button type="submit" className="jd-send" disabled={!input.trim()}>{t.send}</button>
          </form>
          <div className="jd-quick">
            <button type="button" onClick={() => pushAction('plan')}>🗓 {t.planTitle}</button>
            <button type="button" onClick={() => pushAction('report')}>📊 {t.reportBtn}</button>
            <button type="button" onClick={() => pushAction('reminder')}>🔔 {t.reminderBtn}</button>
          </div>
        </section>

        <aside className="jd-side">
          <h2>{t.sideTitle}</h2>
          <div className="jd-stats">
            <div><b>{num(reward.minutes, lang)}</b><span>{t.statMinutes}</span></div>
            <div><b>{num(s.stats.questionsToday, lang)}</b><span>{t.statQuestions}</span></div>
            <div><b>{num(s.stats.pagesToday, lang)}</b><span>{t.statPages}</span></div>
            <div><b>{num(reward.streak, lang)}</b><span>{t.statStreak}</span></div>
            <div><b>{num(reward.coins, lang)}</b><span>{t.statCoins}</span></div>
            <div><b>{num(s.stats.goalMinutes, lang)}</b><span>{t.statGoal}</span></div>
            <div className="wide"><b>{s.book.subject} — {examDate}</b><span>{t.statExam}</span></div>
            <div className="wide"><b>{s.stats.openMistakes[0].question}</b><span>{t.statMistakes} · {num(s.stats.openMistakes.length, lang)}</span></div>
          </div>

          <div className="jd-reward">
            <div className="jd-reward-head">
              <span>{t.goalLine} · {num(reward.minutes, lang)} / {num(s.stats.goalMinutes, lang)} {t.min}</span>
              <em>{reward.reached ? `${t.goalDone} · ${t.goalNow} ${num(reward.streak, lang)} ${t.day}` : `${num(reward.pct, lang)}%`}</em>
            </div>
            <div className="jd-bar"><i style={{ width: `${reward.pct}%` }} /></div>
            <p className="jd-hint">{t.rewardRule}</p>
            <p className="jd-hint jd-planned">{t.planned}</p>
          </div>

          <div className="jd-plan">
            <div className="jd-plan-head">
              <h3>{t.planTitle}</h3>
              <span>{t.progress} {num(planDone, lang)} {t.of} {num(planTotal, lang)}</span>
            </div>
            <div className="jd-bar"><i style={{ width: `${planTotal ? (planDone / planTotal) * 100 : 0}%` }} /></div>
            {s.plan.map((d, di) => (
              <div className="jd-day" key={d.day}>
                <em>{dayLabel(di)}</em>
                {d.items.map((it, ii) => {
                  const id = `${di}-${ii}`;
                  return (
                    <label key={id} className={checked[id] ? 'done' : ''}>
                      <input
                        type="checkbox"
                        checked={Boolean(checked[id])}
                        onChange={(e) => setChecked((prev) => ({ ...prev, [id]: e.target.checked }))}
                      />
                      <span>{it.title}</span>
                      <b>{num(it.minutes, lang)} {t.min}</b>
                    </label>
                  );
                })}
              </div>
            ))}
            <p className="jd-hint">{t.planHint}</p>
          </div>

          {fromTelegram && tg?.questions?.length ? (
            <div className="jd-tg">
              <h3>{t.fromTelegram}</h3>
              <ul>
                {tg.questions.slice(-5).map((q, i) => (
                  <li key={i}>{q.q}{q.page ? <em> · 📖 {num(q.page, lang)}</em> : null}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </aside>
      </main>
    </div>
  );
}
