// The student's own report: what they did, what needs more work, and how long that looks like.
// Everything here comes from rows the signed-in student can already read (row level security gives
// them their own study_days, study_day_files and quiz_results). Nothing is estimated from a constant:
// the hours figure is computed from that student's own pace, and when there is not enough of their
// data the report says so instead of inventing a number.
import { supabase } from './supabaseClient';

const pad = (n) => String(n).padStart(2, '0');
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (key, n) => {
  const [y, m, d] = key.split('-').map(Number);
  return dayKey(new Date(y, m - 1, d + n));
};

const pagesOf = (row) => (Array.isArray(row?.pages) ? row.pages.length : 0);

export async function currentUserId() {
  try { const { data: { session } = {} } = await supabase.auth.getSession(); return session?.user?.id || null; } catch { return null; }
}

const withTimeout = (promise, ms) => Promise.race([
  promise,
  new Promise((resolve) => setTimeout(() => resolve({ timedOut: true }), ms)),
]);

export async function loadReport({ userId = null, days = 7 } = {}) {
  // The signed-in id comes from the app; falling back to the session here can wait forever on a
  // browser whose auth lock is busy, and the card must never sit on "preparing" because of that.
  const uid = userId || await withTimeout(currentUserId(), 4000);
  if (!uid || uid.timedOut) return null;
  const today = dayKey();
  const from = addDays(today, -(days - 1));

  let dayRows = [], fileRows = [], quizRows = [];
  try {
    const [a, b, c] = await withTimeout(Promise.all([
      supabase.from('study_days').select('day,questions,seconds').gte('day', from).order('day'),
      supabase.from('study_day_files').select('day,file_key,label,pages,questions').gte('day', from),
      supabase.from('quiz_results').select('timestamp,score,total_questions,detailed_results,tags').gte('timestamp', `${from}T00:00:00`).order('timestamp', { ascending: false }).limit(40),
    ]), 8000);
    if (a && !a.timedOut) {
      dayRows = a.data || [];
      fileRows = b.data || [];
      quizRows = c.data || [];
    }
  } catch { /* offline: the card shows nothing rather than a wrong number */ }

  const dayMap = new Map(dayRows.map((r) => [String(r.day), r]));
  const todayRow = dayMap.get(today) || { questions: 0, seconds: 0 };
  const todayFiles = fileRows.filter((f) => String(f.day) === today);
  const todayPages = todayFiles.reduce((s, f) => s + pagesOf(f), 0);

  // ---- per lesson over the window ----
  const lessons = new Map();
  for (const f of fileRows) {
    const key = f.label || f.file_key;
    if (!key) continue;
    const l = lessons.get(key) || { label: key, pages: 0, questions: 0, lastDay: null, days: new Set() };
    l.pages += pagesOf(f);
    l.questions += Number(f.questions || 0);
    l.days.add(String(f.day));
    if (!l.lastDay || String(f.day) > l.lastDay) l.lastDay = String(f.day);
    lessons.set(key, l);
  }

  // ---- quiz accuracy per lesson (the tag is the file name) ----
  const quizByTag = new Map();
  for (const q of quizRows) {
    const tag = String(q.tags || 'General Study');
    const cur = quizByTag.get(tag) || { attempts: 0, right: 0, total: 0 };
    cur.attempts += 1;
    cur.right += Number(q.score || 0);
    cur.total += Number(q.total_questions || 0);
    quizByTag.set(tag, cur);
  }

  const daysActive = dayRows.filter((r) => Number(r.questions) > 0 || Number(r.seconds) > 0).length;
  const weekSeconds = dayRows.reduce((s, r) => s + Number(r.seconds || 0), 0);
  const weekQuestions = dayRows.reduce((s, r) => s + Number(r.questions || 0), 0);
  const weekPages = fileRows.reduce((s, f) => s + pagesOf(f), 0);

  // Their own pace, not a constant: minutes they actually spend per page they open.
  const minutesPerPage = weekPages > 0 && weekSeconds > 0 ? (weekSeconds / 60) / weekPages : null;

  // ---- what needs more work ----
  // A lesson they opened but barely asked about, or have not returned to, or scored low on.
  const scored = [...lessons.values()].map((l) => {
    const quiz = quizByTag.get(l.label);
    const daysSince = l.lastDay ? Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${l.lastDay}T00:00:00Z`)) / 86400000) : 30;
    let score = 0;
    const why = [];
    if (l.pages >= 3) { score += Math.min(l.pages, 12) * 0.6; why.push({ kind: 'pages', n: l.pages }); }
    if (l.questions <= 1 && l.pages > 0) { score += 4; why.push({ kind: 'fewQuestions', n: l.questions }); }
    if (quiz && quiz.total > 0) {
      const acc = quiz.right / quiz.total;
      if (acc < 0.7) { score += (1 - acc) * 8; why.push({ kind: 'lowQuiz', acc, attempts: quiz.attempts }); }
    }
    if (daysSince >= 3 && l.pages > 0) { score += Math.min(daysSince, 10) * 0.3; why.push({ kind: 'stale', n: daysSince }); }
    return { ...l, quiz, daysSince, score, why };
  }).sort((a, b) => b.score - a.score);

  const focus = scored.length && scored[0].score > 0 ? scored[0] : null;

  // Tomorrow's plan: the lessons that need work, strongest reason first, at most three, and only
  // lessons with a reason. Each item carries one short reason taken from that lesson's own rows.
  const reasonOf = (l) => {
    const kinds = (l.why || []).map((w) => w.kind);
    if (kinds.includes('lowQuiz')) return (l.why.find((w) => w.kind === 'lowQuiz'));
    if (kinds.includes('stale')) return (l.why.find((w) => w.kind === 'stale'));
    if (kinds.includes('fewQuestions')) return (l.why.find((w) => w.kind === 'fewQuestions'));
    if (kinds.includes('pages')) return (l.why.find((w) => w.kind === 'pages'));
    return null;
  };
  const plan = scored
    .filter((l) => l.score > 0 && reasonOf(l))
    .slice(0, 3)
    .map((l) => ({ label: l.label, reason: reasonOf(l), score: Math.round(l.score) }));

  // If Samir has already decided this student's plan on the server (study_plans, written by the
  // planner from their own mistakes and lessons), that is the plan to show: it is the decision, not a
  // guess made in the browser. The computed one above stays as the fallback when no plan is stored.
  let storedPlan = [];
  let planSource = 'computed';
  try {
    const { data: rows } = await withTimeout(
      supabase.from('study_plans').select('plan_date,items,source').gte('plan_date', today).order('plan_date').limit(1),
      5000,
    );
    const row = Array.isArray(rows) ? rows[0] : null;
    const items = row && Array.isArray(row.items) ? row.items : [];
    if (items.length) {
      storedPlan = items.slice(0, 3).map((it) => ({
        label: String(it.title || it.detail || '').slice(0, 120),
        reason: it.reason ? { kind: 'text', text: String(it.reason).slice(0, 140) } : null,
        kind: it.kind || null,
        action: it.action || null,
        detail: String(it.detail || '').slice(0, 80),
        date: row.plan_date,
      })).filter((it) => it.label);
      if (storedPlan.length) planSource = row.source || 'server';
    }
  } catch { /* no stored plan: the computed one is used */ }

  // The hour this student actually studies, from their own last 30 days of activity.
  let nudgeHour = null;
  try {
    const { data: h } = await withTimeout(supabase.rpc('my_nudge_hour'), 4000);
    // The RPC answers with the whole pattern ({"hour": 21, "events": 58, "source": "history"}), and
    // an older shape is a bare hour, so both are accepted.
    const raw = typeof h === 'string' ? (() => { try { return JSON.parse(h); } catch { return h; } })() : h;
    const hour = typeof raw === 'number' ? raw : Number(raw?.hour);
    // Only an hour their own history supports is stated as a fact. A 'default' hour is a guess
    // (19:00 unless they set one), and three days of data is not "usually", so neither is shown.
    const fromHistory = typeof raw === 'number' ? true : raw?.source === 'history';
    const seenDays = typeof raw === 'number' ? null : Number(raw?.days);
    const solid = fromHistory && (seenDays === null || !Number.isFinite(seenDays) || seenDays >= 4);
    if (solid && Number.isFinite(hour) && hour >= 0 && hour <= 23) nudgeHour = Math.round(hour);
  } catch { /* no pattern yet: the card simply does not promise an hour */ }
  const pagesToReview = focus ? Math.min(focus.pages || 0, 12) : 0;
  const estimateHours = focus && minutesPerPage && pagesToReview >= 2
    ? Math.max(0.25, (pagesToReview * minutesPerPage) / 60)
    : null;

  // ---- weakest lesson by quiz result, if any ----
  let weakest = null;
  for (const [tag, q] of quizByTag) {
    if (!q.total) continue;
    const acc = q.right / q.total;
    if (!weakest || acc < weakest.acc) weakest = { tag, acc, attempts: q.attempts, right: q.right, total: q.total };
  }

  return {
    date: today,
    from,
    daysActive,
    windowDays: days,
    today: {
      questions: Number(todayRow.questions || 0),
      minutes: Math.round(Number(todayRow.seconds || 0) / 60),
      pages: todayPages,
      lessons: [...new Set(todayFiles.map((f) => f.label || f.file_key))].slice(0, 3),
    },
    week: {
      minutes: Math.round(weekSeconds / 60),
      questions: weekQuestions,
      pages: weekPages,
      lessons: lessons.size,
    },
    lessons: scored,
    plan: storedPlan.length ? storedPlan : plan,
    planSource,
    nudgeHour,
    focus,
    estimateHours,
    minutesPerPage,
    weakest,
    // One day of real study is enough for a report; the card never invents a figure beyond it.
    // A quiz is real work too: a student who only quizzed still gets a report.
    enoughData: quizRows.length > 0 || (daysActive >= 1 && (weekQuestions + weekPages + (Number(todayRow.seconds || 0) > 0 ? 1 : 0)) > 0),
  };
}
