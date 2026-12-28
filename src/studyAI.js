import { supabase, backendConfigured } from './lib/supabaseClient.js';
import SAMIR_DEVICE_ID from './lib/deviceId.js';

export const aiReady = backendConfigured;
const MODEL_EN = 'meta-llama/Llama-3.1-8B-Instruct';
const MODEL_AR = 'jais-ai/jais-30b-chat-v3';
export const isArabic = (s) => /[\u0600-\u06FF]/.test(s || '');

// Calls the secure server function. Throws a friendly error when AI is not connected.
export async function aiChat(messages, { arabic = false, max = 1200, temp = 0.2 } = {}) {
  if (!backendConfigured) throw new Error('AI_NOT_CONNECTED');
  const { data: { session } = {} } = await supabase.auth.getSession();
  const token = session?.access_token || import.meta.env.VITE_SUPABASE_ANON_KEY;
  const model = (arabic ? MODEL_AR : MODEL_EN);
  const r = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/ai-chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, apikey: import.meta.env.VITE_SUPABASE_ANON_KEY, 'x-device-id': SAMIR_DEVICE_ID },
    body: JSON.stringify({ model, messages, max_tokens: max, temperature: temp }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error?.message || j?.error || `AI error ${r.status}`);
  return j?.choices?.[0]?.message?.content?.trim() || '';
}

// ---- lesson helpers ----
export function splitPages(text) {
  if (!text) return [];
  const re = /---\s*Page\s+(\d+)[^-]*---/g; const marks = []; let m;
  while ((m = re.exec(text))) marks.push({ page: Number(m[1]), start: m.index, end: re.lastIndex });
  if (!marks.length) {
    const out = []; const size = 1800;
    for (let i = 0, p = 1; i < text.length; i += size, p++) out.push({ page: p, text: text.slice(i, i + size).trim() });
    return out.filter((x) => x.text);
  }
  return marks.map((mk, i) => ({ page: mk.page, text: text.slice(mk.end, i + 1 < marks.length ? marks[i + 1].start : undefined).trim() })).filter((x) => x.text);
}
export const batches = (pages, max = 5500) => {
  const out = []; let cur = []; let len = 0;
  for (const p of pages) { if (len + p.text.length > max && cur.length) { out.push(cur); cur = []; len = 0; } cur.push(p); len += p.text.length; }
  if (cur.length) out.push(cur); return out;
};
export const asSource = (pages) => pages.map((p) => `[Page ${p.page}]\n${p.text.slice(0, 5500)}`).join('\n\n');

const words = (s) => (s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []);
const STOP = new Set('the and for with that this what are was were from have has how why when who which does into your about like explain tell give من في على عن ما هو هي هل كيف لماذا إلى الى هذا هذه'.split(' '));
export function retrieve(pages, question, k = 3) {
  const qw = [...new Set(words(question).filter((w) => !STOP.has(w)))];
  if (!qw.length) return [];
  return pages.flatMap((p) => {
    // score paragraphs/windows inside each page
    const parts = p.text.split(/\n{2,}|(?<=[.!?؟])\s+(?=[A-Z\u0600-\u06FF])/).filter(Boolean);
    const wins = []; for (let i = 0; i < parts.length; i += 2) wins.push(parts.slice(i, i + 3).join(' '));
    return wins.map((w) => { const ws = new Set(words(w)); const hit = qw.filter((q) => ws.has(q)).length; return { page: p.page, text: w, score: hit / qw.length, hit }; });
  }).filter((x) => x.hit > 0).sort((a, b) => b.score - a.score).slice(0, k);
}

// offline fallbacks (no AI needed)
export function offlineSummary(pages) {
  return pages.map((p) => {
    const s = (p.text.match(/[^.!?؟\n]{35,220}[.!?؟]/g) || []).slice(0, 3);
    return s.length ? { page: p.page, points: s.map((x) => x.trim()) } : null;
  }).filter(Boolean);
}
export function offlineCards(pages, max = 12) {
  const cards = [];
  for (const p of pages) {
    let n = 0;
    for (const s of (p.text.match(/[^.!?؟\n]{40,200}[.!?؟]/g) || [])) {
      const cand = (s.match(/[\p{L}\p{N}]{5,}/gu) || []).sort((a, b) => b.length - a.length)[0];
      if (!cand) continue;
      cards.push({ q: s.trim().replace(cand, '_____'), a: cand, page: p.page });
      if (++n >= 3) break;
    }
    if (cards.length >= max) break;
  }
  return cards;
}
export function parseJSONLoose(s) {
  const m = s.match(/\[[\s\S]*\]/); if (!m) return null; try { return JSON.parse(m[0]); } catch { return null; }
}
