import React, { useState, useMemo, useEffect, useRef } from 'react';
import Tesseract from 'tesseract.js';
import * as S from './studyStore.js';
import Visual from './Visual.jsx';
import { aiReady, aiChat, splitPages, batches, asSource, retrieve, offlineSummary, offlineCards, parseJSONLoose, isArabic } from './studyAI.js';

const tr = (lang, en, ar) => (lang === 'ar' ? ar : en);

// ---------- read aloud ----------
function speak(text, onEnd) {
  if (!('speechSynthesis' in window)) return false;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.slice(0, 3500));
  u.lang = isArabic(text) ? 'ar-EG' : 'en-US'; u.rate = 0.95; u.onend = onEnd; u.onerror = onEnd;
  window.speechSynthesis.speak(u); return true;
}
function ReadAloud({ text, lang }) {
  const [on, setOn] = useState(false);
  useEffect(() => () => window.speechSynthesis && window.speechSynthesis.cancel(), []);
  if (!text || !('speechSynthesis' in window)) return null;
  return (
    <button type="button" onClick={() => { if (on) { window.speechSynthesis.cancel(); setOn(false); } else { setOn(true); speak(text, () => setOn(false)); S.logActivity(1); } }}
      className="samir-btn-ghost rounded-xl px-3 py-2 text-xs font-bold">
      {on ? '⏹ ' + tr(lang, 'Stop', 'إيقاف') : '🔊 ' + tr(lang, 'Read aloud', 'اقرأ بصوت عالي')}
    </button>
  );
}
const Note = ({ children }) => <p className="text-xs text-amber-200/90 bg-amber-300/10 border border-amber-300/25 rounded-xl p-3 leading-snug">{children}</p>;
const aiMsg = (lang) => tr(lang, 'AI is not connected yet. This works in basic mode now and gets smarter when the AI keys are added.', 'الذكاء الاصطناعي لسه مش متوصل. دلوقتي بيشتغل بشكل أساسي وهيبقى أذكى لما نضيف المفاتيح.');

// ---------- goal + streak ----------
export function GoalCard({ lang }) {
  const [p, setP] = useState(S.getProgress());
  useEffect(() => { const f = () => setP(S.getProgress()); window.addEventListener('samir-study-update', f); return () => window.removeEventListener('samir-study-update', f); }, []);
  const pct = Math.min(100, Math.round((p.done / p.goal) * 100));
  return (
    <div className="samir-card rounded-2xl p-4">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-xs text-white/60">{tr(lang, 'Daily goal', 'هدف اليوم')}</div>
          <div className="text-lg font-extrabold text-white">{p.done} / {p.goal} <span className="text-xs font-normal text-white/60">{tr(lang, 'study actions', 'نشاط مذاكرة')}</span></div>
        </div>
        <div className="text-center"><div className="text-2xl">🔥</div><div className="text-sm font-extrabold text-amber-300">{p.streak} {tr(lang, 'day streak', 'يوم متتالي')}</div></div>
      </div>
      <div className="h-2 rounded-full bg-white/10 mt-3 overflow-hidden"><div className="h-full samir-btn-gold" style={{ width: pct + '%' }} /></div>
      <div className="flex items-center gap-2 mt-3 text-xs text-white/70">
        {tr(lang, 'Goal:', 'الهدف:')}
        {[5, 10, 20].map((n) => (
          <button key={n} type="button" onClick={() => { S.setGoal(n); setP(S.getProgress()); }} className={`px-3 py-1 rounded-lg ${p.goal === n ? 'samir-btn-gold font-bold' : 'samir-btn-ghost'}`}>{n}</button>
        ))}
        {p.reached && <span className="text-emerald-300 font-bold ms-auto">✓ {tr(lang, 'Done today!', 'خلصت هدف النهارده!')}</span>}
      </div>
    </div>
  );
}

// ---------- summary ----------
function Summary({ lang, pages, lessonName }) {
  const [res, setRes] = useState(() => S.getSummary(lessonName));
  const [busy, setBusy] = useState(false); const [note, setNote] = useState('');
  const run = async () => {
    setBusy(true); setNote('');
    try {
      let points = [];
      if (aiReady) {
        for (const b of batches(pages)) {
          const arabic = isArabic(b[0].text);
          const out = await aiChat([
            { role: 'system', content: 'You summarise lessons. Use ONLY the text given. Output 3-6 short bullet points per batch, each starting with "- " and ending with the page like (p. 3). Never add facts not in the text. Write in the same language as the text.' },
            { role: 'user', content: asSource(b) },
          ], { arabic, max: 900 });
          out.split('\n').map((l) => l.trim()).filter((l) => /^[-•*]/.test(l)).forEach((l) => {
            const pg = (l.match(/p\.?\s*(\d+)/i) || [])[1];
            points.push({ page: pg ? Number(pg) : b[0].page, text: l.replace(/^[-•*]\s*/, '') });
          });
        }
      } else {
        offlineSummary(pages).forEach((x) => x.points.forEach((t) => points.push({ page: x.page, text: t })));
        setNote(aiMsg(lang));
      }
      const r = { points, ai: aiReady, ts: Date.now() }; setRes(r); S.saveSummary(lessonName, r); S.logActivity(1);
    } catch (e) { setNote(e.message === 'AI_NOT_CONNECTED' ? aiMsg(lang) : tr(lang, 'Could not summarise right now. Try again.', 'مقدرتش ألخص دلوقتي. جرب تاني.')); }
    setBusy(false);
  };
  const all = res?.points?.map((p) => p.text).join('. ') || '';
  return (
    <div className="space-y-3">
      <button type="button" disabled={busy} onClick={run} className="samir-btn-gold rounded-2xl w-full py-3 font-bold text-sm">{busy ? '…' : '📝 ' + tr(lang, res ? 'Summarise again' : 'Summarise this lesson', res ? 'لخّص تاني' : 'لخّص الدرس')}</button>
      {note && <Note>{note}</Note>}
      {res && (
        <div className="samir-card rounded-2xl p-4">
          <div className="flex justify-between items-center mb-2"><h4 className="font-bold text-white text-sm">{lessonName}</h4><ReadAloud text={all} lang={lang} /></div>
          <ul className="space-y-2">
            {res.points.map((p, i) => (
              <li key={i} className="text-sm text-white/85 flex gap-2"><span className="text-amber-300">•</span><span>{p.text} <span className="text-[11px] text-amber-300/90 whitespace-nowrap">({tr(lang, 'p.', 'ص')} {p.page})</span></span></li>
            ))}
          </ul>
          {!res.ai && <p className="text-[11px] text-white/45 mt-3">{tr(lang, 'Basic summary (key sentences). AI summary will be clearer.', 'ملخص أساسي (جمل رئيسية). الملخص بالذكاء الاصطناعي هيبقى أوضح.')}</p>}
        </div>
      )}
    </div>
  );
}

// ---------- flashcards ----------
function Cards({ lang, pages, lessonName, addCoins }) {
  const [tick, setTick] = useState(0); const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false); const [note, setNote] = useState('');
  const due = useMemo(() => S.dueCards(), [tick]); const total = S.getCards().length;
  const make = async () => {
    setBusy(true); setNote('');
    try {
      let cards = [];
      if (aiReady) {
        for (const b of batches(pages, 4500).slice(0, 4)) {
          const out = await aiChat([
            { role: 'system', content: 'Make study flashcards ONLY from the text. Reply with a JSON array only: [{"q":"question","a":"short answer","page":N}]. 4-6 cards. Same language as the text. Do not invent facts.' },
            { role: 'user', content: asSource(b) },
          ], { arabic: isArabic(b[0].text), max: 900 });
          (parseJSONLoose(out) || []).forEach((c) => cards.push(c));
        }
      } else { cards = offlineCards(pages); setNote(aiMsg(lang)); }
      const n = S.addCards(cards, lessonName); setNote((p) => (p ? p + ' ' : '') + tr(lang, `${n} new cards added.`, `اتضافت ${n} كروت.`)); setTick((x) => x + 1);
    } catch (e) { setNote(e.message === 'AI_NOT_CONNECTED' ? aiMsg(lang) : tr(lang, 'Could not make cards. Try again.', 'مقدرتش أعمل كروت. جرب تاني.')); }
    setBusy(false);
  };
  const card = due[0];
  const rate = (g) => { S.rateCard(card.id, g); if (g > 0) addCoins && addCoins(1); setShow(false); setTick((x) => x + 1); };
  return (
    <div className="space-y-3">
      {pages.length > 0 && <button type="button" disabled={busy} onClick={make} className="samir-btn-gold rounded-2xl w-full py-3 font-bold text-sm">{busy ? '…' : '🃏 ' + tr(lang, 'Make flashcards from this lesson', 'اعمل كروت من الدرس')}</button>}
      {note && <Note>{note}</Note>}
      <div className="text-xs text-white/60">{tr(lang, `${due.length} due today · ${total} cards total`, `${due.length} مستحقة النهارده · ${total} كارت إجمالي`)}</div>
      {card ? (
        <div className="samir-card rounded-2xl p-5">
          <div className="text-[11px] text-white/45 mb-2">{card.lesson}{card.page ? ` · ${tr(lang, 'p.', 'ص')} ${card.page}` : ''}</div>
          <div className="text-base font-bold text-white leading-relaxed min-h-[70px]">{card.q}</div>
          {show ? (
            <>
              <div className="mt-3 p-3 rounded-xl bg-emerald-400/10 border border-emerald-300/30 text-emerald-100 text-sm">{card.a}</div>
              <div className="grid grid-cols-3 gap-2 mt-4">
                <button type="button" onClick={() => rate(0)} className="samir-btn-ghost rounded-xl py-3 text-xs font-bold">{tr(lang, 'Again', 'تاني')}</button>
                <button type="button" onClick={() => rate(1)} className="samir-btn-ghost rounded-xl py-3 text-xs font-bold">{tr(lang, 'Good', 'كويس')}</button>
                <button type="button" onClick={() => rate(2)} className="samir-btn-gold rounded-xl py-3 text-xs font-bold">{tr(lang, 'Easy', 'سهل')}</button>
              </div>
            </>
          ) : <button type="button" onClick={() => setShow(true)} className="samir-btn-gold rounded-xl w-full py-3 mt-4 text-sm font-bold">{tr(lang, 'Show answer', 'اعرض الإجابة')}</button>}
        </div>
      ) : <div className="samir-card rounded-2xl p-5 text-center text-sm text-white/70">{total ? '🎉 ' + tr(lang, 'All done for today. Cards come back when they are due.', 'خلصت كل الكروت النهارده. هترجع لك في ميعادها.') : tr(lang, 'No cards yet. Make some from your lesson.', 'مفيش كروت لسه. اعمل كروت من درسك.')}</div>}
    </div>
  );
}

// ---------- mistake notebook ----------
function Mistakes({ lang }) {
  const [list, setList] = useState(S.getMistakes()); const [open, setOpen] = useState({});
  const save = (l) => { S.saveMistakes(l); setList(l); };
  const open_ = list.filter((m) => (m.right || 0) < 2);
  const done = list.length - open_.length;
  const grade = (m, ok) => { const l = list.map((x) => (x.id === m.id ? { ...x, right: ok ? (x.right || 0) + 1 : 0, wrong: ok ? x.wrong : x.wrong + 1 } : x)); save(l); setOpen((o) => ({ ...o, [m.id]: false })); S.logActivity(1); };
  return (
    <div className="space-y-3">
      <div className="text-xs text-white/60">{tr(lang, `${open_.length} to review · ${done} mastered (right twice in a row)`, `${open_.length} للمراجعة · ${done} اتقنتها (صح مرتين ورا بعض)`)}</div>
      {open_.length === 0 && <div className="samir-card rounded-2xl p-5 text-center text-sm text-white/70">{tr(lang, 'No mistakes yet. Wrong quiz answers are collected here automatically.', 'مفيش أخطاء لسه. إجابات الكويز الغلط بتتجمع هنا لوحدها.')}</div>}
      {open_.map((m) => (
        <div key={m.id} className="samir-card rounded-2xl p-4">
          <div className="text-[11px] text-white/45 mb-1">{m.lesson} · {tr(lang, 'wrong', 'غلط')} ×{m.wrong}</div>
          <div className="text-sm font-bold text-white">{m.q}</div>
          {open[m.id] ? (
            <>
              <div className="text-xs text-rose-200 mt-2">{tr(lang, 'Your answer:', 'إجابتك:')} {String(m.mine)}</div>
              <div className="text-sm text-emerald-200 mt-1">{tr(lang, 'Correct:', 'الصح:')} {String(m.a)}</div>
              <div className="grid grid-cols-2 gap-2 mt-3">
                <button type="button" onClick={() => grade(m, false)} className="samir-btn-ghost rounded-xl py-2 text-xs font-bold">{tr(lang, 'Still wrong', 'لسه غلط')}</button>
                <button type="button" onClick={() => grade(m, true)} className="samir-btn-gold rounded-xl py-2 text-xs font-bold">{tr(lang, 'I knew it', 'كنت عارفها')}</button>
              </div>
            </>
          ) : <button type="button" onClick={() => setOpen((o) => ({ ...o, [m.id]: true }))} className="samir-btn-gold rounded-xl w-full py-2 mt-3 text-xs font-bold">{tr(lang, 'Try, then reveal', 'جرب وبعدين اعرض')}</button>}
        </div>
      ))}
    </div>
  );
}

// ---------- ask (levels + photo + cited answers) ----------
const LEVELS = [
  ['kid', 'Like I\'m 10', 'زي ما أنا عندي 10 سنين', 'Explain like I am 10 years old: very simple words, short sentences, one easy example.'],
  ['simple', 'Simple', 'بسيط', 'Explain simply in plain words with a short example.'],
  ['normal', 'Normal', 'عادي', 'Explain clearly at a normal school level.'],
  ['deep', 'Detailed', 'بالتفصيل', 'Explain in detail at an advanced level, step by step.'],
];
function Ask({ lang, pages }) {
  const [level, setLevel] = useState('simple'); const [q, setQ] = useState('');
  const [photo, setPhoto] = useState(null); const [ocrBusy, setOcrBusy] = useState(false);
  const [ans, setAns] = useState(null); const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  const onPhoto = async (e) => {
    const f = e.target.files?.[0]; if (!f) return; setOcrBusy(true); setAns(null);
    try { const { data: { text } } = await Tesseract.recognize(f, 'eng+ara'); setPhoto({ text: text.trim(), url: URL.createObjectURL(f) }); S.logActivity(1); }
    catch { setAns({ err: tr(lang, 'Could not read the photo. Try a clearer, closer picture.', 'معرفتش أقرأ الصورة. جرب صورة أوضح وأقرب.') }); }
    setOcrBusy(false); e.target.value = '';
  };
  const src = photo ? [{ page: 1, text: photo.text }] : pages;
  const ask = async () => {
    if (!q.trim()) return; setBusy(true); setAns(null);
    const hits = photo && photo.text.length < 3500 ? [{ page: 1, text: photo.text }] : retrieve(src, q, 3);
    if (!hits.length) { setAns({ refuse: true }); setBusy(false); return; }
    try {
      if (!aiReady) throw new Error('AI_NOT_CONNECTED');
      const lv = LEVELS.find((l) => l[0] === level)[3];
      const out = await aiChat([
        { role: 'system', content: `You are Samir, a teacher. Answer ONLY from the excerpts. ${lv} Cite the page like (p. 3) after each claim. If the excerpts do not contain the answer, reply exactly: NOT_FOUND. Never use outside knowledge. Answer in the language of the question.` },
        { role: 'user', content: `Excerpts:\n${hits.map((h) => `[Page ${h.page}] ${h.text}`).join('\n\n')}\n\nQuestion: ${q}` },
      ], { arabic: isArabic(q), max: 700 });
      if (/NOT_FOUND/.test(out)) setAns({ refuse: true }); else { setAns({ text: out }); S.logActivity(1); }
    } catch (e) {
      if (e.message === 'AI_NOT_CONNECTED') { setAns({ basic: hits }); S.logActivity(1); } else setAns({ err: tr(lang, 'Something went wrong. Try again.', 'حصلت مشكلة. جرب تاني.') });
    }
    setBusy(false);
  };
  return (
    <div className="space-y-3">
      <div className="flex gap-2 overflow-x-auto pb-1">
        {LEVELS.map((l) => <button key={l[0]} type="button" onClick={() => setLevel(l[0])} className={`whitespace-nowrap px-3 py-2 rounded-xl text-xs font-bold ${level === l[0] ? 'samir-btn-gold' : 'samir-btn-ghost'}`}>{tr(lang, l[1], l[2])}</button>)}
      </div>
      <div className="samir-card rounded-2xl p-3">
        <textarea value={q} onChange={(e) => setQ(e.target.value)} rows={3} placeholder={tr(lang, 'Ask about your lesson or your photo…', 'اسأل عن درسك أو صورتك…')} className="w-full bg-transparent text-white text-sm outline-none resize-none placeholder-white/40" />
        <div className="flex gap-2 mt-2">
          <button type="button" onClick={() => fileRef.current.click()} className="samir-btn-ghost rounded-xl px-3 py-2 text-xs font-bold">{ocrBusy ? '…' : '📷 ' + tr(lang, 'Photo of a page', 'صورة صفحة')}</button>
          <button type="button" disabled={busy} onClick={ask} className="samir-btn-gold rounded-xl px-4 py-2 text-xs font-bold ms-auto">{busy ? '…' : tr(lang, 'Ask Samir', 'اسأل سمير')}</button>
        </div>
        <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={onPhoto} />
      </div>
      {photo && (
        <div className="samir-card rounded-2xl p-3">
          <div className="flex gap-3"><img src={photo.url} alt="" className="w-16 h-16 object-cover rounded-lg" />
            <div className="text-xs text-white/70 flex-1"><b className="text-white">{tr(lang, 'Photo read:', 'اتقرت الصورة:')}</b> {photo.text.slice(0, 120) || tr(lang, '(no text found)', '(مفيش نص)')}…</div>
            <button type="button" onClick={() => setPhoto(null)} className="text-white/60 text-lg">✕</button></div>
        </div>
      )}
      {ans?.refuse && <Note>🤔 {tr(lang, "I can't find this in your lesson, so I won't guess. Try other words, or check you uploaded the right lesson.", 'مش لاقي ده في درسك، فمش هخمّن. جرب كلمات تانية أو اتأكد إنك رفعت الدرس الصح.')}</Note>}
      {ans?.err && <Note>{ans.err}</Note>}
      {ans?.text && <div className="samir-card rounded-2xl p-4"><div className="text-sm text-white/90 whitespace-pre-wrap leading-relaxed">{ans.text}</div><div className="mt-3"><ReadAloud text={ans.text} lang={lang} /></div></div>}
      {ans?.basic && (
        <div className="space-y-2">
          <Note>{aiMsg(lang)} {tr(lang, 'Here is what your lesson says:', 'ده اللي درسك بيقوله:')}</Note>
          {ans.basic.map((h, i) => <div key={i} className="samir-card rounded-2xl p-3 text-sm text-white/85">“{h.text.slice(0, 400)}” <span className="text-[11px] text-amber-300">({tr(lang, 'p.', 'ص')} {h.page})</span></div>)}
        </div>
      )}
    </div>
  );
}

// ---------- hub ----------
export default function Study({ lang, lessonText, lessonName, setMode, addCoins, initialTab }) {
  const [tab, setTab] = useState(initialTab || 'ask');
  const pages = useMemo(() => splitPages(lessonText), [lessonText]);
  const tabs = [['summary', '📝', tr(lang, 'Summary', 'ملخص')], ['cards', '🃏', tr(lang, 'Cards', 'كروت')], ['mistakes', '📕', tr(lang, 'Mistakes', 'أخطائي')], ['ask', '💡', tr(lang, 'Ask', 'اسأل')], ['visual', '🗺️', tr(lang, 'Visual', 'مرئي')]];
  const needsLesson = (tab === 'summary' || tab === 'cards' || tab === 'visual') && !pages.length;
  return (
    <div className="w-full max-w-xl mx-auto space-y-4 pb-4">
      <h2 className="text-xl font-extrabold text-white px-1">{tr(lang, 'Study Tools', 'أدوات المذاكرة')}</h2>
      <GoalCard lang={lang} />
      <div className="grid grid-cols-5 gap-2">
        {tabs.map(([k, i, l]) => <button key={k} type="button" onClick={() => setTab(k)} className={`rounded-xl py-2 text-[10px] font-bold flex flex-col items-center ${tab === k ? 'samir-btn-gold' : 'samir-card text-white/80'}`}><span className="text-lg leading-none">{i}</span>{l}</button>)}
      </div>
      <div className="text-[11px] text-white/50 px-1">{pages.length ? `📄 ${lessonName} · ${pages.length} ${tr(lang, 'pages', 'صفحة')}` : tr(lang, 'No lesson loaded.', 'مفيش درس متحمل.')}</div>
      {needsLesson && (
        <div className="samir-card rounded-2xl p-5 text-center">
          <p className="text-sm text-white/75 mb-3">{tr(lang, 'Upload a lesson first, then come back here.', 'ارفع درس الأول وبعدين ارجع هنا.')}</p>
          <button type="button" onClick={() => setMode('tutor')} className="samir-btn-gold rounded-xl px-5 py-3 text-sm font-bold">📄 {tr(lang, 'Upload a lesson', 'ارفع درس')}</button>
        </div>
      )}
      {!needsLesson && tab === 'summary' && <Summary lang={lang} pages={pages} lessonName={lessonName || 'lesson'} />}
      {!needsLesson && tab === 'cards' && <Cards lang={lang} pages={pages} lessonName={lessonName || ''} addCoins={addCoins} />}
      {!needsLesson && tab === 'visual' && <Visual lang={lang} pages={pages} lessonName={lessonName || 'lesson'} />}
      {tab === 'mistakes' && <Mistakes lang={lang} />}
      {tab === 'ask' && <Ask lang={lang} pages={pages} />}
    </div>
  );
}
