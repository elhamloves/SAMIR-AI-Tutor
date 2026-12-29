import { supabase } from './lib/supabaseClient';

// Device-local study data (works in guest mode; no server needed).
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));
export const dayKey = (d = new Date()) => {
  const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
const addDays = (key, n) => { const [y, m, d] = key.split('-').map(Number); return dayKey(new Date(y, m - 1, d + n)); };

// ---- daily goal + streak ----
// The goal and the streak belong to the student, not to the device: signed in, they are read from and
// written to the database through my_study_progress / log_study_action / set_study_goal, so the numbers
// are the same on any browser. Guests (no account) keep the device-local copy below.
let storeUser = null;
export const setStoreUser = (id) => {
  const next = id && !String(id).startsWith('guest-') ? id : null;
  if (next === storeUser) return;
  storeUser = next;
  // a card already on screen was showing the guest copy; reload it from the account
  setTimeout(() => { try { window.dispatchEvent(new Event('samir-study-update')); } catch { /* ignore */ } }, 0);
};
const bump = () => { try { window.dispatchEvent(new Event('samir-study-update')); } catch { /* ignore */ } };
const norm = (j) => ({ goal: Number(j?.goal ?? 10), done: Number(j?.done ?? 0), streak: Number(j?.streak ?? 0), reached: !!j?.reached });

export const getGoal = () => read('samir_goal', 10);
export const getActivity = () => read('samir_activity', {}); // { 'YYYY-MM-DD': count }
export function logActivityLocal(n = 1) {
  const a = getActivity(); const k = dayKey(); a[k] = (a[k] || 0) + n; write('samir_activity', a);
  bump();
}
export function getProgressLocal() {
  const goal = getGoal(); const a = getActivity(); const today = dayKey(); const done = a[today] || 0;
  // streak = consecutive days (ending today, or yesterday if today not done yet) that met the goal
  let k = done >= goal ? today : addDays(today, -1); let streak = 0;
  while ((a[k] || 0) >= goal && goal > 0) { streak++; k = addDays(k, -1); }
  return { goal, done, streak, reached: done >= goal };
}

export async function getProgress() {
  if (storeUser) {
    try {
      const { data, error } = await supabase.rpc('my_study_progress');
      if (!error && data) return norm(data);
    } catch { /* fall back to the device copy */ }
  }
  return getProgressLocal();
}

export async function setGoal(n) {
  if (storeUser) {
    try {
      const { data, error } = await supabase.rpc('set_study_goal', { p_goal: n });
      if (!error && data) { bump(); return norm(data); }
    } catch { /* fall back */ }
  }
  write('samir_goal', n); bump(); return getProgressLocal();
}

export async function logActivity(n = 1) {
  if (storeUser) {
    try {
      const { data, error } = await supabase.rpc('log_study_action', { p_n: n });
      if (!error) { bump(); return data ? norm(data) : null; }
    } catch { /* fall back */ }
  }
  logActivityLocal(n);
  return getProgressLocal();
}

// ---- mistake notebook ----
export const getMistakes = () => read('samir_mistakes', []);
export function recordQuiz(details, lesson) {
  const list = getMistakes();
  (details || []).forEach((r) => {
    if (!r || !r.question) return;
    const i = list.findIndex((m) => m.q === r.question);
    if (r.correct) { if (i >= 0) { list[i].right = (list[i].right || 0); } return; }
    if (i >= 0) { list[i].wrong = (list[i].wrong || 0) + 1; list[i].right = 0; list[i].mine = r.selected; }
    else list.unshift({ id: `m${Date.now()}${Math.random().toString(36).slice(2, 6)}`, q: r.question, a: r.correctAnswer, mine: r.selected, lesson: lesson || '', wrong: 1, right: 0, ts: Date.now() });
  });
  write('samir_mistakes', list); logActivity(1);
}
export const saveMistakes = (l) => write('samir_mistakes', l);

// ---- flashcards, Leitner-style spaced repetition ----
const INTERVALS = [0, 1, 2, 4, 7, 15, 30]; // days per box
export const getCards = () => read('samir_cards', []);
export const saveCards = (c) => write('samir_cards', c);
export function addCards(newCards, lesson) {
  const have = getCards(); const seen = new Set(have.map((c) => c.q));
  const add = newCards.filter((c) => c.q && c.a && !seen.has(c.q)).map((c, i) => ({
    id: `c${Date.now()}${i}`, q: c.q, a: c.a, page: c.page || null, lesson: lesson || '', box: 0, due: dayKey(),
  }));
  saveCards([...add, ...have]); return add.length;
}
export function rateCard(id, grade) { // grade: 0 again, 1 good, 2 easy
  const cards = getCards(); const c = cards.find((x) => x.id === id); if (!c) return;
  c.box = grade === 0 ? 0 : Math.min(INTERVALS.length - 1, c.box + (grade === 2 ? 2 : 1));
  c.due = addDays(dayKey(), INTERVALS[c.box] || 0);
  saveCards(cards); logActivity(1);
}
export const dueCards = () => getCards().filter((c) => c.due <= dayKey());

// ---- saved lesson summaries ----
export const getSummary = (name) => read('samir_sum_' + name, null);
export const saveSummary = (name, s) => write('samir_sum_' + name, s);
