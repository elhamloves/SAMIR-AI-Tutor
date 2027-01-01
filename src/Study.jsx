import React, { useState, useMemo, useEffect, useRef } from 'react';
import * as S from './studyStore.js';
import { printCards } from './printCards.js';
import { renderRich } from './lib/markdownLite.jsx';
import { askVision, renderForQuestion, splitBeyond, containsMath, hasVerdict, verifyNumbers } from './lib/visionService';
import { formatMath } from './lib/mathText';
import Visual from './Visual.jsx';
import Panels from './Panels.jsx';
import { aiReady, aiChat, splitPages, batches, asSource, retrieve, offlineSummary, offlineCards, parseJSONLoose, isArabic } from './studyAI.js';
import { es } from './lib/es';

const tr = (lang, en, ar, esStr) => (lang === 'ar' ? ar : (lang === 'es' ? (esStr ?? es(en)) : en));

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
      {on ? '⏹ ' + tr(lang, 'Stop', 'إيقاف') : '🔊 ' + tr(lang, 'Read aloud', 'اقرأ بصوت عالٍ')}
    </button>
  );
}
const Note = ({ children }) => <p className="text-xs text-amber-200/90 bg-amber-300/10 border border-amber-300/25 rounded-xl p-3 leading-snug">{children}</p>;
const aiMsg = (lang) => tr(lang, 'AI is not connected yet. This works in basic mode now and gets smarter when the AI keys are added.', 'الذكاء الاصطناعي غير متصل بعد. يعمل حاليًا بالوضع الأساسي وسيصبح أدق عند إضافة المفاتيح.');

// ---------- goal + streak ----------
export function GoalCard({ lang }) {
  const [p, setP] = useState(S.getProgressLocal());
  useEffect(() => {
    let alive = true;
    const load = async () => { const r = await S.getProgress(); if (alive) setP(r); };
    load();
    const f = () => load();
    window.addEventListener('samir-study-update', f);
    return () => { alive = false; window.removeEventListener('samir-study-update', f); };
  }, []);
  const pct = Math.min(100, Math.round((p.done / p.goal) * 100));
  return (
    <div className="samir-card rounded-2xl p-4">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-xs text-white/60">{tr(lang, 'Daily goal', 'هدف اليوم', 'Objetivo diario')}</div>
          <div className="text-lg font-extrabold text-white">{p.done} / {p.goal} <span className="text-xs font-normal text-white/60">{tr(lang, 'study actions', 'نشاط مذاكرة', 'acciones de estudio')}</span></div>
        </div>
        <div className="text-center"><div className="text-2xl">🔥</div><div className="text-sm font-extrabold text-amber-300">{p.streak} {tr(lang, 'day streak', 'يوم متتالي', 'días seguidos')}</div></div>
      </div>
      <div className="h-2 rounded-full bg-white/10 mt-3 overflow-hidden"><div className="h-full samir-btn-gold" style={{ width: pct + '%' }} /></div>
      <div className="flex items-center gap-2 mt-3 text-xs text-white/70">
        {tr(lang, 'Goal:', 'الهدف:', 'Meta:')}
        {[5, 10, 20].map((n) => (
          <button key={n} type="button" onClick={async () => { setP(await S.setGoal(n)); }} className={`px-3 py-1 rounded-lg ${p.goal === n ? 'samir-btn-gold font-bold' : 'samir-btn-ghost'}`}>{n}</button>
        ))}
        {p.reached && <span className="text-emerald-300 font-bold ms-auto">✓ {tr(lang, 'Done today!', 'أنجزت هدف اليوم!', '¡Meta de hoy cumplida!')}</span>}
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
            { role: 'system', content: 'You summarise lessons. Use ONLY the text given. Output 3-6 short bullet points per batch, each starting with "- " and ending with the page like (p. 3). Never add facts not in the text. Write in the same language as the text. If the language is Arabic, write in Modern Standard Arabic only, never Egyptian dialect.' },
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
    } catch (e) { setNote(e.message === 'AI_NOT_CONNECTED' ? aiMsg(lang) : tr(lang, 'Could not summarise right now. Try again.', 'تعذّر التلخيص الآن. حاول مرة أخرى.')); }
    setBusy(false);
  };
  const all = res?.points?.map((p) => p.text).join('. ') || '';
  return (
    <div className="space-y-3">
      <button type="button" disabled={busy} onClick={run} className="samir-btn-gold rounded-2xl w-full py-3 font-bold text-sm">{busy ? '…' : '📝 ' + tr(lang, res ? 'Summarise again' : 'Summarise this lesson', res ? 'لخّص مرة أخرى' : 'لخّص الدرس')}</button>
      {note && <Note>{note}</Note>}
      {res && (
        <div className="samir-card rounded-2xl p-4">
          <div className="flex justify-between items-center mb-2"><h4 className="font-bold text-white text-sm">{lessonName}</h4><ReadAloud text={all} lang={lang} /></div>
          <ul className="space-y-2">
            {res.points.map((p, i) => (
              <li key={i} className="text-sm text-white/85 flex gap-2"><span className="text-amber-300">•</span><span>{p.text} <span className="text-[11px] text-amber-300/90 whitespace-nowrap">({tr(lang, 'p.', 'ص')} {p.page})</span></span></li>
            ))}
          </ul>
          {!res.ai && <p className="text-[11px] text-white/45 mt-3">{tr(lang, 'Basic summary (key sentences). AI summary will be clearer.', 'ملخص أساسي (الجمل الرئيسية). سيكون ملخص الذكاء الاصطناعي أوضح.')}</p>}
        </div>
      )}
    </div>
  );
}

// ---------- flashcards ----------
function Cards({ lang, pages, lessonName, addCoins }) {
  const [tick, setTick] = useState(0); const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false); const [note, setNote] = useState('');
  const due = useMemo(() => S.dueCards(), [tick]); const allCards = useMemo(() => S.getCards(), [tick]); const total = allCards.length;
  const make = async () => {
    setBusy(true); setNote('');
    try {
      let cards = [];
      if (aiReady) {
        for (const b of batches(pages, 4500).slice(0, 4)) {
          const out = await aiChat([
            { role: 'system', content: 'Make study flashcards ONLY from the text. Reply with a JSON array only: [{"q":"question","a":"short answer","page":N}]. 4-6 cards. Same language as the text. If the language is Arabic, write in Modern Standard Arabic only, never Egyptian dialect. Do not invent facts.' },
            { role: 'user', content: asSource(b) },
          ], { arabic: isArabic(b[0].text), max: 900 });
          (parseJSONLoose(out) || []).forEach((c) => cards.push(c));
        }
      } else { cards = offlineCards(pages); setNote(aiMsg(lang)); }
      const n = S.addCards(cards, lessonName); setNote((p) => (p ? p + ' ' : '') + tr(lang, `${n} new cards added.`, `أُضيفت ${n} بطاقات.`)); setTick((x) => x + 1);
    } catch (e) { setNote(e.message === 'AI_NOT_CONNECTED' ? aiMsg(lang) : tr(lang, 'Could not make cards. Try again.', 'لم أتمكن من إنشاء البطاقات. حاول مرة أخرى.')); }
    setBusy(false);
  };
  const card = due[0];
  const rate = (g) => { S.rateCard(card.id, g); if (g > 0) addCoins && addCoins(1); setShow(false); setTick((x) => x + 1); };
  return (
    <div className="space-y-3">
      {pages.length > 0 && <button type="button" disabled={busy} onClick={make} className="samir-btn-gold rounded-2xl w-full py-3 font-bold text-sm">{busy ? '…' : '🃏 ' + tr(lang, 'Make flashcards from this lesson', 'أنشئ بطاقات من هذا الدرس')}</button>}
      {total > 0 && <button type="button" onClick={() => printCards({ cards: allCards, lang, lesson: lessonName })} className="samir-btn-ghost rounded-2xl w-full py-3 font-bold text-sm">{'🖨️ ' + tr(lang, 'Print the cards', 'اطبع البطاقات')}</button>}
      {note && <Note>{note}</Note>}
      <div className="text-xs text-white/60">{tr(lang, `${due.length} due today · ${total} cards total`, `${due.length} مستحقة اليوم · ${total} بطاقة إجمالًا`)}</div>
      {card ? (
        <div className="samir-card rounded-2xl p-5">
          <div className="text-[11px] text-white/45 mb-2">{card.lesson}{card.page ? ` · ${tr(lang, 'p.', 'ص')} ${card.page}` : ''}</div>
          <div className="text-base font-bold text-white leading-relaxed min-h-[70px]">{card.q}</div>
          {show ? (
            <>
              <div className="mt-3 p-3 rounded-xl bg-emerald-400/10 border border-emerald-300/30 text-emerald-100 text-sm">{card.a}</div>
              <div className="grid grid-cols-3 gap-2 mt-4">
                <button type="button" onClick={() => rate(0)} className="samir-btn-ghost rounded-xl py-3 text-xs font-bold">{tr(lang, 'Again', 'مرة أخرى')}</button>
                <button type="button" onClick={() => rate(1)} className="samir-btn-ghost rounded-xl py-3 text-xs font-bold">{tr(lang, 'Good', 'جيد')}</button>
                <button type="button" onClick={() => rate(2)} className="samir-btn-gold rounded-xl py-3 text-xs font-bold">{tr(lang, 'Easy', 'سهل')}</button>
              </div>
            </>
          ) : <button type="button" onClick={() => setShow(true)} className="samir-btn-gold rounded-xl w-full py-3 mt-4 text-sm font-bold">{tr(lang, 'Show answer', 'اعرض الإجابة')}</button>}
        </div>
      ) : <div className="samir-card rounded-2xl p-5 text-center text-sm text-white/70">{total ? '🎉 ' + tr(lang, 'All done for today. Cards come back when they are due.', 'أتممت كل البطاقات اليوم. ستعود إليك في موعدها.') : tr(lang, 'No cards yet. Make some from your lesson.', 'لا توجد بطاقات بعد. أنشئ بطاقات من درسك.')}</div>}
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
      <div className="text-xs text-white/60">{tr(lang, `${open_.length} to review · ${done} mastered (right twice in a row)`, `${open_.length} للمراجعة · ${done} أتقنتها (إجابتان صحيحتان متتاليتان)`)}</div>
      {open_.length === 0 && <div className="samir-card rounded-2xl p-5 text-center text-sm text-white/70">{tr(lang, 'No mistakes yet. Wrong quiz answers are collected here automatically.', 'لا توجد أخطاء بعد. تُجمع إجابات الاختبار الخاطئة هنا تلقائيًا.')}</div>}
      {open_.map((m) => (
        <div key={m.id} className="samir-card rounded-2xl p-4">
          <div className="text-[11px] text-white/45 mb-1">{m.lesson} · {tr(lang, 'wrong', 'خطأ')} ×{m.wrong}</div>
          <div className="text-sm font-bold text-white">{m.q}</div>
          {open[m.id] ? (
            <>
              <div className="text-xs text-rose-200 mt-2">{tr(lang, 'Your answer:', 'إجابتك:')} {String(m.mine)}</div>
              <div className="text-sm text-emerald-200 mt-1">{tr(lang, 'Correct:', 'الصحيح:')} {String(m.a)}</div>
              <div className="grid grid-cols-2 gap-2 mt-3">
                <button type="button" onClick={() => grade(m, false)} className="samir-btn-ghost rounded-xl py-2 text-xs font-bold">{tr(lang, 'Still wrong', 'لا تزال خاطئة')}</button>
                <button type="button" onClick={() => grade(m, true)} className="samir-btn-gold rounded-xl py-2 text-xs font-bold">{tr(lang, 'I knew it', 'كنت أعرفها')}</button>
              </div>
            </>
          ) : <button type="button" onClick={() => setOpen((o) => ({ ...o, [m.id]: true }))} className="samir-btn-gold rounded-xl w-full py-2 mt-3 text-xs font-bold">{tr(lang, 'Try, then reveal', 'جرّب ثم اعرض')}</button>}
        </div>
      ))}
    </div>
  );
}

// ---------- ask (levels + photo + cited answers) ----------
const LEVELS = [
  ['kid', 'Like I\'m 10', 'كما لو كان عمري 10 سنوات', 'Explain like I am 10 years old: very simple words, short sentences, one easy example.', 'Como si tuviera 10'],
  ['simple', 'Simple', 'بسيط', 'Explain simply in plain words with a short example.', 'Sencillo'],
  ['normal', 'Normal', 'عادي', 'Explain clearly at a normal school level.', 'Normal'],
  ['deep', 'Detailed', 'بالتفصيل', 'Explain in detail at an advanced level, step by step.', 'Detallado'],
];
function Ask({ lang, pages, fileName }) {
  const [level, setLevel] = useState('simple'); const [q, setQ] = useState('');
  const [photo, setPhoto] = useState(null);
  const [ans, setAns] = useState(null); const [busy, setBusy] = useState(false);
  const askedSteps = useRef(false);
  const fileRef = useRef(null);
  // The photo is not read by the local OCR any more: it goes to the vision model as it is,
  // which reads Arabic handwriting and printed pages far better than Tesseract does.
  const onPhoto = (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    setAns(null);
    setPhoto({ file: f, url: URL.createObjectURL(f) });
    S.logActivity(1);
    e.target.value = '';
  };
  const ask = async () => {
    if (!q.trim()) return; setBusy(true); setAns(null);
    // A photo goes straight to the vision model: it reads the page itself and corrects or
    // answers from what it sees. No OCR, no document extraction, no text-only model.
    if (photo) {
      try {
        const { images, pages: used } = await renderForQuestion(photo.file, q);
        // The uploaded lesson is the material a verdict may lean on: search it first and hand the
        // best pages to the picture model, so a correction can cite the page it came from.
        const hits = pages && pages.length ? retrieve(pages, q, 3).map((h) => ({ page: h.page, text: h.text })) : [];
        const raw = await askVision({ question: q, images, pages: used, fileName: fileName || 'photo', lang, excerpts: hits });
        if (!raw || !String(raw).trim()) throw new Error('empty answer');
        const { text, beyond } = splitBeyond(raw);
        // A verdict is only shown when the independent check confirmed it on an answer that carries
        // readable equations. Anything else - a verdict with no numbers, a check that failed, a
        // mismatch - never reaches the student as a judgement.
        const verdict = hasVerdict(text);
        const chk = (verdict || containsMath(text)) ? await verifyNumbers({ answer: text, question: q }) : { status: 'verified' };
        // A verdict needs both: readable working in the answer, and the check confirming it.
        const blocked = verdict ? !(containsMath(text) && chk.status === 'verified') : chk.status === 'mismatch';
        if (blocked) {
            // No readable working behind the verdict: ask for it once, then stop asking.
            const needsSteps = verdict && !containsMath(text);
            if (needsSteps && !askedSteps.current) { askedSteps.current = true; setAns({ askSteps: true }); }
            else if (needsSteps) { askedSteps.current = false; setAns({ noSteps: true }); }
            else setAns({ unverified: true, beyond: true });
        } else {
            askedSteps.current = false;
            setAns({ text, beyond });
        }
        S.logActivity(1);
      } catch (e) {
        const m = String(e?.message || '');
        setAns({ err: /sign_in_required|403|401|sign in/i.test(m)
          ? tr(lang, 'Reading a photo needs an account. Sign in (free) and ask again: Samir reads the picture itself.', 'قراءة الصورة تتطلب حسابًا. سجّل الدخول (مجانًا) واسأل مرة أخرى: سمير يقرأ الصورة نفسها.')
          : /429|busy|limit|quota|rate/i.test(m)
            ? tr(lang, 'The picture model is busy or out of quota right now. Try again in a minute.', 'نموذج الصور مشغول أو استُنفد الحد الآن. حاول بعد دقيقة.')
            : tr(lang, 'I could not read this photo. Take a clearer, closer picture and try again.', 'تعذّرت قراءة هذه الصورة. التقط صورة أوضح وأقرب وحاول مرة أخرى.') });
      }
      setBusy(false);
      return;
    }
    const hits = retrieve(pages, q, 3);
    if (!hits.length) { setAns({ refuse: true }); setBusy(false); return; }
    try {
      if (!aiReady) throw new Error('AI_NOT_CONNECTED');
      const lv = LEVELS.find((l) => l[0] === level)[3];
      const out = await aiChat([
        { role: 'system', content: `You are Samir, a teacher. Answer ONLY from the excerpts. ${lv} Cite the page like (p. 3) after each claim. If the excerpts do not contain the answer, reply exactly: NOT_FOUND. Never use outside knowledge. Answer in the language of the question. If the answer is in Arabic, use Modern Standard Arabic only, never Egyptian dialect.` },
        { role: 'user', content: `Excerpts:\n${hits.map((h) => `[Page ${h.page}] ${h.text}`).join('\n\n')}\n\nQuestion: ${q}` },
      ], { arabic: isArabic(q), max: 700 });
      if (/NOT_FOUND/.test(out)) setAns({ refuse: true }); else { setAns({ text: out }); S.logActivity(1); }
    } catch (e) {
      if (e.message === 'AI_NOT_CONNECTED') { setAns({ basic: hits }); S.logActivity(1); } else setAns({ err: tr(lang, 'Something went wrong. Try again.', 'حدث خطأ. حاول مرة أخرى.') });
    }
    setBusy(false);
  };
  return (
    <div className="space-y-3">
      <div className="flex gap-2 overflow-x-auto pb-1">
        {LEVELS.map((l) => <button key={l[0]} type="button" onClick={() => setLevel(l[0])} className={`whitespace-nowrap px-3 py-2 rounded-xl text-xs font-bold ${level === l[0] ? 'samir-btn-gold' : 'samir-btn-ghost'}`}>{lang === 'es' ? (l[4] || l[1]) : tr(lang, l[1], l[2])}</button>)}
      </div>
      <div className="samir-card rounded-2xl p-3">
        <textarea value={q} onChange={(e) => setQ(e.target.value)} rows={3} placeholder={tr(lang, 'Ask about your lesson or your photo…', 'اسأل عن درسك أو صورتك…')} className="w-full bg-transparent text-white text-sm outline-none resize-none placeholder-white/40" />
        <div className="flex gap-2 mt-2">
          <button type="button" onClick={() => fileRef.current.click()} className="samir-btn-ghost rounded-xl px-3 py-2 text-xs font-bold">{'📷 ' + tr(lang, 'Photo of a page', 'صورة صفحة')}</button>
          <button type="button" disabled={busy} onClick={ask} className="samir-btn-gold rounded-xl px-4 py-2 text-xs font-bold ms-auto">{busy ? '…' : tr(lang, 'Ask Samir', 'اسأل سمير')}</button>
        </div>
        <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={onPhoto} />
      </div>
      {photo && (
        <div className="samir-card rounded-2xl p-3">
          <div className="flex gap-3"><img src={photo.url} alt="" className="w-16 h-16 object-cover rounded-lg" />
            <div className="text-xs text-white/70 flex-1"><b className="text-white">{tr(lang, 'Photo ready:', 'الصورة جاهزة:')}</b> {tr(lang, 'Samir reads the picture itself when you ask.', 'سمير يقرأ الصورة نفسها عندما تسأل.')}</div>
            <button type="button" onClick={() => setPhoto(null)} className="text-white/60 text-lg">✕</button></div>
        </div>
      )}
      {ans?.refuse && <Note>🤔 {tr(lang, "I can't find this in your lesson, so I won't guess. Try other words, or check you uploaded the right lesson.", 'لا أجد هذا في درسك، ولن أخمّن. جرّب كلمات أخرى أو تأكد من أنك رفعت الدرس الصحيح.')}</Note>}
      {ans?.err && <Note>{ans.err}</Note>}
      {ans?.askSteps && (
        <div className="rounded-2xl border-2 border-amber-300 bg-amber-300/15 p-4">
          <div className="text-sm font-extrabold text-amber-200 mb-1">{'📝 ' + tr(lang, 'Show me your steps', 'اكتب خطواتك')}</div>
          <p className="text-[12px] text-amber-100 leading-relaxed">{tr(lang, 'Write your steps, or photograph the page where you wrote them, and I will mark your answer once I see them.', 'اكتب خطوات الحل، أو صوّر الصفحة التي كتبت فيها الخطوات، وأنا أصحح إجابتك بعد أن أراها.', 'Escribe tus pasos, o fotografía la página donde los escribiste, y te corregiré la respuesta cuando los vea.')}</p>
        </div>
      )}
      {ans?.noSteps && (
        <div className="rounded-2xl border-2 border-amber-300 bg-amber-300/15 p-4">
          <div className="text-sm font-extrabold text-amber-200 mb-1">{'⚠️ ' + tr(lang, 'No steps, no verdict', 'بلا خطوات لا حكم')}</div>
          <p className="text-[12px] text-amber-100 leading-relaxed">{tr(lang, 'Without the written steps I cannot judge the answer. Check it with your teacher or the book.', 'بلا خطوات مكتوبة لا أستطيع الحكم على الإجابة. راجعها مع مدرّسك أو الكتاب.', 'Sin los pasos escritos no puedo juzgar la respuesta. Revísala con tu profesor o el libro.')}</p>
        </div>
      )}
      {ans?.unverified && (
        <div className="rounded-2xl border-2 border-amber-300 bg-amber-300/15 p-4">
          <div className="text-sm font-extrabold text-amber-200 mb-1">{'⚠️ ' + tr(lang, 'Working not verified', 'لم أتحقق من الحساب')}</div>
          <p className="text-[12px] text-amber-100 leading-relaxed">{tr(lang, 'I could not verify the arithmetic in this answer, so I am not judging it right or wrong. Check it with your teacher or the book.', 'لم أستطع التحقق من الحساب في هذا الحل، ولن أحكم على الإجابة. راجعها مع مدرّسك أو الكتاب.', 'No he podido comprobar la aritmética de esta respuesta, así que no la voy a juzgar. Revísala con tu profesor o el libro.')}</p>
        </div>
      )}
      {ans?.beyond && !ans?.unverified && (
        <div className="rounded-2xl border-2 border-amber-300 bg-amber-300/15 p-4">
          <div className="text-sm font-extrabold text-amber-200 mb-1">{'⚠️ ' + tr(lang, 'Beyond the book', 'خارج حدود الكتاب')}</div>
          <p className="text-[12px] text-amber-100 leading-relaxed">{tr(lang, 'Samir has gone beyond what it was built to do here - check this answer with your teacher or the book before you rely on it.', 'سمير هنا خرج عن حدوده المبرمجة — راجع الإجابة مع مدرّسك أو الكتاب قبل أن تعتمد عليها.', 'Samir se ha salido de lo que está hecho para hacer: revisa esta respuesta con tu profesor o el libro antes de fiarte de ella.')}</p>
        </div>
      )}
      {ans?.text && <div className="samir-card rounded-2xl p-4"><div className="text-sm text-white/90 leading-relaxed">{renderRich(formatMath(ans.text))}</div><div className="mt-3"><ReadAloud text={ans.text} lang={lang} /></div></div>}
      {ans?.basic && (
        <div className="space-y-2">
          <Note>{aiMsg(lang)} {tr(lang, 'Here is what your lesson says:', 'هذا ما يقوله درسك:')}</Note>
          {ans.basic.map((h, i) => <div key={i} className="samir-card rounded-2xl p-3 text-sm text-white/85">“{h.text.slice(0, 400)}” <span className="text-[11px] text-amber-300">({tr(lang, 'p.', 'ص')} {h.page})</span></div>)}
        </div>
      )}
    </div>
  );
}

// ---------- hub ----------
export default function Study({ lang, lessonText, lessonName, setMode, addCoins, initialTab, pdfId }) {
  const [tab, setTab] = useState(initialTab || 'ask');
  const pages = useMemo(() => splitPages(lessonText), [lessonText]);
  const tabs = [['summary', '📝', tr(lang, 'Summary', 'ملخص')], ['cards', '🃏', tr(lang, 'Cards', 'بطاقات')], ['mistakes', '📕', tr(lang, 'Mistakes', 'أخطائي')], ['ask', '💡', tr(lang, 'Ask', 'اسأل')], ['visual', '🖼️', tr(lang, 'Pictures', 'صور')]];
  const needsLesson = (tab === 'summary' || tab === 'cards' || tab === 'visual') && !pages.length;
  return (
    <div className="w-full max-w-xl mx-auto space-y-4 pb-4">
      <h2 className="text-xl font-extrabold text-white px-1">{tr(lang, 'Study Tools', 'أدوات المذاكرة')}</h2>
      <GoalCard lang={lang} />
      <div className="grid grid-cols-5 gap-2">
        {tabs.map(([k, i, l]) => <button key={k} type="button" onClick={() => setTab(k)} className={`rounded-xl py-2 text-[10px] font-bold flex flex-col items-center ${tab === k ? 'samir-btn-gold' : 'samir-card text-white/80'}`}><span className="text-lg leading-none">{i}</span>{l}</button>)}
      </div>
      <div className="text-[11px] text-white/50 px-1">{pages.length ? `📄 ${lessonName} · ${pages.length} ${tr(lang, 'pages', 'صفحة')}` : tr(lang, 'No lesson loaded.', 'لا يوجد درس محمّل.')}</div>
      {needsLesson && (
        <div className="samir-card rounded-2xl p-5 text-center">
          <p className="text-sm text-white/75 mb-3">{tr(lang, 'Upload a file first, then come back here.', 'ارفع ملفًا أولًا ثم عُد إلى هنا.')}</p>
          <button type="button" onClick={() => setMode('tutor')} className="samir-btn-gold rounded-xl px-5 py-3 text-sm font-bold">📄 {tr(lang, 'Upload a file', 'ارفع ملف')}</button>
        </div>
      )}
      {!needsLesson && tab === 'summary' && <Summary lang={lang} pages={pages} lessonName={lessonName || 'lesson'} />}
      {!needsLesson && tab === 'cards' && <Cards lang={lang} pages={pages} lessonName={lessonName || ''} addCoins={addCoins} />}
      {!needsLesson && tab === 'visual' && <Panels lang={lang} pages={pages} lessonName={lessonName || 'lesson'} pdfId={pdfId || ''} />}
      {tab === 'mistakes' && <Mistakes lang={lang} />}
      {tab === 'ask' && <Ask lang={lang} pages={pages} fileName={lessonName} />}
    </div>
  );
}
