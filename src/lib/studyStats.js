// The three writes that make the report real: a question asked, the pages Samir showed, and the
// minutes the student actually spent with the page open. They call the RPCs that already exist in the
// database (log_question, add_study_pages, log_study_time), which take the student from the session and
// never accept a user id. Guests are skipped: the RPCs would refuse them anyway.
import { supabase } from './supabaseClient';

const isReal = (userId) => !!userId && !String(userId).startsWith('guest-');

// One question asked. Counts the student's day and puts the file on today's report.
export async function logQuestion({ userId, fileKey = null, label = null } = {}) {
  if (!isReal(userId)) return;
  try {
    await supabase.rpc('log_question', { p_file_key: fileKey || null, p_label: label || null });
  } catch { /* the chat must never fail because of the counter */ }
}

// Pages of a file Samir actually showed this student. Repeated pages count once, in the database.
export async function logPages({ userId, fileKey = null, label = null, pages = [] } = {}) {
  if (!isReal(userId) || !fileKey || !Array.isArray(pages) || pages.length === 0) return;
  const clean = [...new Set(pages.map(Number).filter((n) => Number.isFinite(n) && n > 0))].slice(0, 40);
  if (!clean.length) return;
  try {
    await supabase.rpc('add_study_pages', { p_file_key: String(fileKey).slice(0, 200), p_label: label || null, p_pages: clean });
  } catch { /* ignore */ }
}

// Time spent: about one minute at a time, only while the page is open and visible.
let clockStarted = false;
let currentUserId = null;
export function setStudyClockUser(userId) { currentUserId = isReal(userId) ? userId : null; }

export function startStudyClock() {
  if (clockStarted || typeof window === 'undefined' || typeof document === 'undefined') return;
  clockStarted = true;
  let last = Date.now();
  let visible = document.visibilityState === 'visible';

  const tick = async () => {
    const now = Date.now();
    const seconds = Math.round((now - last) / 1000);
    last = now;
    if (!visible || seconds < 15 || !isReal(currentUserId)) return;
    try { await supabase.rpc('log_study_time', { p_seconds: Math.min(seconds, 300) }); } catch { /* ignore */ }
  };

  setInterval(tick, 60000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { visible = true; last = Date.now(); }
    else { tick(); visible = false; }
  });
  window.addEventListener('pagehide', () => { if (visible) tick(); });
}

// The pages an answer cites, so "pages" on the report means pages Samir actually showed.
export function citedPages(text) {
  const out = [];
  const re = /\(\s*(?:p\.|ص\.?|p)\s*(\d{1,5})\s*\)/g;
  let m;
  while ((m = re.exec(String(text || '')))) out.push(Number(m[1]));
  return out.slice(0, 20);
}
