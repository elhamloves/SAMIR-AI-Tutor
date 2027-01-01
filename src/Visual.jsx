import React, { useState, useMemo, useEffect } from 'react';
import * as S from './studyStore.js';
import { aiReady, aiChat, batches, asSource, parseJSONLoose, isArabic } from './studyAI.js';
import { es } from './lib/es';

const tr = (lang, en, ar) => (lang === 'ar' ? ar : lang === 'es' ? es(en) : en);

// ---- accessibility preferences (saved on the device, applied to the whole app) ----
export const A11Y_KEY = 'samir_a11y';
export const getA11y = () => { try { return JSON.parse(localStorage.getItem(A11Y_KEY)) || {}; } catch { return {}; } };
export function applyA11y(p = getA11y()) {
  const c = document.documentElement.classList;
  c.toggle('a11y-dyslexia', !!p.dyslexia); c.toggle('a11y-contrast', !!p.contrast);
  c.toggle('a11y-large', !!p.large); c.toggle('a11y-focus', !!p.focus);
}

export function A11yPanel({ lang }) {
  const [p, setP] = useState(getA11y());
  const set = (k) => { const n = { ...p, [k]: !p[k] }; setP(n); localStorage.setItem(A11Y_KEY, JSON.stringify(n)); applyA11y(n); };
  const items = [
    ['dyslexia', tr(lang, 'Easy-read font', 'خط سهل القراءة')], ['contrast', tr(lang, 'High contrast', 'تباين عالي')],
    ['large', tr(lang, 'Bigger text', 'خط أكبر')], ['focus', tr(lang, 'Focus mode', 'وضع التركيز')],
  ];
  return (
    <div className="samir-card rounded-2xl p-4">
      <div className="text-sm font-bold text-white mb-1">♿ {tr(lang, 'Reading comfort', 'راحة القراءة')}</div>
      <p className="text-[11px] text-white/55 mb-3">{tr(lang, 'Helps with dyslexia, ADHD and autism. Focus mode hides extra clutter.', 'بيساعد مع عسر القراءة وفرط الحركة والتوحد. وضع التركيز بيخفي الزحمة.')}</p>
      <div className="grid grid-cols-2 gap-2">
        {items.map(([k, l]) => <button key={k} type="button" onClick={() => set(k)} className={`rounded-xl py-2.5 text-xs font-bold ${p[k] ? 'samir-btn-gold' : 'samir-btn-ghost'}`}>{p[k] ? '✓ ' : ''}{l}</button>)}
      </div>
    </div>
  );
}

const sentences = (t) => (t.match(/[^.!?؟\n]{20,200}[.!?؟]?/g) || []).map((s) => s.trim());

export default function Visual({ lang, pages, lessonName }) {
  const [view, setView] = useState('steps'); const [busy, setBusy] = useState(false); const [note, setNote] = useState('');
  const key = 'samir_visual_' + lessonName;
  const [data, setData] = useState(() => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } });
  const [i, setI] = useState(0);

  const build = async () => {
    setBusy(true); setNote('');
    try {
      let map = [];
      if (aiReady) {
        for (const b of batches(pages, 4500).slice(0, 4)) {
          const out = await aiChat([
            { role: 'system', content: 'Turn the text into a mind map. Use ONLY the text. Reply with a JSON array only: [{"title":"short topic (max 4 words)","icon":"one emoji","points":["very short point (max 10 words)", "..."],"page":N}]. 2-4 topics, 2-3 points each. Same language as the text. If the language is Arabic, write in Modern Standard Arabic only, never Egyptian dialect.' },
            { role: 'user', content: asSource(b) },
          ], { arabic: isArabic(b[0].text), max: 900 });
          (parseJSONLoose(out) || []).forEach((x) => x && x.title && map.push({ ...x, points: (x.points || []).slice(0, 3) }));
        }
      } else {
        pages.slice(0, 8).forEach((pg) => { const s = sentences(pg.text); if (s.length) map.push({ title: `${tr(lang, 'Page', 'صفحة')} ${pg.page}`, icon: '📄', points: s.slice(0, 2).map((x) => x.slice(0, 90)), page: pg.page }); });
        setNote(tr(lang, 'AI is not connected yet. This is the basic version; AI will make shorter, smarter maps.', 'الذكاء الاصطناعي غير متصل بعد. هذه هي النسخة الأساسية، وسيُنشئ الذكاء الاصطناعي خرائط أقصر وأذكى.'));
      }
      const steps = pages.flatMap((pg) => sentences(pg.text).slice(0, 4).map((s) => ({ text: s.slice(0, 160), page: pg.page }))).slice(0, 40);
      const d = { map, steps }; setData(d); localStorage.setItem(key, JSON.stringify(d)); setI(0); S.logActivity(1);
    } catch (e) { setNote(e.message === 'AI_NOT_CONNECTED' ? tr(lang, 'AI is not connected yet.', 'الذكاء الاصطناعي غير متصل بعد.') : tr(lang, 'Could not build it. Try again.', 'لم أتمكن من إنشائها. حاول مرة أخرى.')); }
    setBusy(false);
  };
  const stepsFromPages = useMemo(() => pages.flatMap((pg) => sentences(pg.text).slice(0, 4).map((s) => ({ text: s.slice(0, 160), page: pg.page }))).slice(0, 40), [pages]);
  const steps = data?.steps?.length ? data.steps : stepsFromPages;

  return (
    <div className="space-y-3">
      <A11yPanel lang={lang} />
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => setView('steps')} className={`rounded-xl py-2.5 text-xs font-bold ${view === 'steps' ? 'samir-btn-gold' : 'samir-card text-white/80'}`}>👣 {tr(lang, 'Step cards', 'بطاقات خطوة بخطوة')}</button>
        <button type="button" onClick={() => setView('map')} className={`rounded-xl py-2.5 text-xs font-bold ${view === 'map' ? 'samir-btn-gold' : 'samir-card text-white/80'}`}>🗺️ {tr(lang, 'Mind map', 'خريطة ذهنية')}</button>
      </div>
      {view === 'map' && <button type="button" disabled={busy} onClick={build} className="samir-btn-gold rounded-2xl w-full py-3 font-bold text-sm">{busy ? '…' : tr(lang, data?.map?.length ? 'Rebuild the map' : 'Make a mind map', data?.map?.length ? 'أنشئ الخريطة مرة أخرى' : 'أنشئ خريطة ذهنية')}</button>}
      {note && <p className="text-xs text-amber-200/90 bg-amber-300/10 border border-amber-300/25 rounded-xl p-3">{note}</p>}
      {view === 'steps' && (steps.length ? (
        <div className="samir-card rounded-2xl p-5">
          <div className="text-[11px] text-white/50 mb-2">{tr(lang, 'Step', 'خطوة')} {i + 1} / {steps.length} · {tr(lang, 'p.', 'ص')} {steps[i].page}</div>
          <div className="h-1.5 rounded-full bg-white/10 mb-4 overflow-hidden"><div className="h-full samir-btn-gold" style={{ width: ((i + 1) / steps.length) * 100 + '%' }} /></div>
          <div className="text-lg font-bold text-white leading-relaxed min-h-[110px]">{steps[i].text}</div>
          <div className="grid grid-cols-2 gap-2 mt-4">
            <button type="button" disabled={i === 0} onClick={() => setI(i - 1)} className="samir-btn-ghost rounded-xl py-3 text-sm font-bold disabled:opacity-40">{tr(lang, 'Back', 'رجوع')}</button>
            <button type="button" disabled={i === steps.length - 1} onClick={() => { setI(i + 1); S.logActivity(1); }} className="samir-btn-gold rounded-xl py-3 text-sm font-bold disabled:opacity-40">{tr(lang, 'Next', 'التالي')}</button>
          </div>
        </div>
      ) : <div className="samir-card rounded-2xl p-5 text-sm text-white/70 text-center">{tr(lang, 'Upload a file first.', 'ارفع ملفًا أولًا.')}</div>)}
      {view === 'map' && data?.map?.length > 0 && (
        <div className="samir-card rounded-2xl p-4">
          <div className="mx-auto w-fit max-w-full text-center px-4 py-2 rounded-2xl samir-btn-gold font-extrabold text-sm mb-3">🎓 {lessonName}</div>
          <div className="border-s-2 border-amber-300/40 ms-4 ps-4 space-y-4">
            {data.map.map((b, k) => (
              <div key={k} className="relative">
                <span className="absolute -start-[22px] top-3 w-4 border-t-2 border-amber-300/40" />
                <div className="rounded-xl bg-teal-400/15 border border-teal-300/30 px-3 py-2 inline-block text-sm font-bold text-teal-100">{b.icon || '📌'} {b.title}{b.page ? <span className="text-[10px] text-white/50 ms-1">({tr(lang, 'p.', 'ص')} {b.page})</span> : null}</div>
                <ul className="mt-2 ms-3 space-y-1">{b.points.map((pt, j) => <li key={j} className="text-xs text-white/80 border-s border-white/20 ps-2">{pt}</li>)}</ul>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
