import React from 'react';
import { GoalCard } from './Study.jsx';

const COPY = {
  en: {
    hello: 'Hello', tag: 'Your personal tutor',
    title: 'Study smarter with Samir',
    sub: 'Upload your file, ask anything, and get clear answers taken only from your own material.',
    upload: 'Upload a file (PDF, TXT, MD)', photo: 'Photo or scan of a page', ask: 'Ask Samir', coins: 'Samir coins',
    features: 'What Samir can do',
    f: [
      ['tutor', '📖', 'Tutor', 'Clear explanations from your lesson'],
      ['detective', '🕵️', 'Detective', 'Find hidden answers with clues'],
      ['study', '🎓', 'Study tools', 'Summary, flashcards, mistakes, ask'],
      ['quiz', '📝', 'Quiz', 'Test yourself and earn coins'],
      ['tracker', '📊', 'Tracker', 'See your progress and weak topics'],
      ['schedule', '🗓️', 'Schedule', 'Plan study time and exams'],
          ],
    quote: '“Ask me anything about your lesson. I only answer from what you give me.”',
  },
  ar: {
    hello: 'أهلاً', tag: 'معلمك الخصوصي',
    title: 'ذاكر بذكاء مع سمير',
    sub: 'ارفع ملفك واسأل عن أي حاجة، وهتاخد إجابات واضحة من مادتك إنت بس.',
    upload: 'ارفع ملف (PDF, TXT, MD)', photo: 'صورة أو سكان لصفحة', ask: 'اسأل سمير', coins: 'عملات سمير',
    features: 'سمير يقدر يعمل إيه',
    f: [
      ['tutor', '📖', 'المعلم', 'شرح واضح من درسك'],
      ['detective', '🕵️', 'المحقق', 'اكتشف الإجابات بالتلميحات'],
      ['study', '🎓', 'أدوات المذاكرة', 'ملخص وكروت وأخطاء وأسئلة'],
      ['quiz', '📝', 'اختبار', 'اختبر نفسك واكسب عملات'],
      ['tracker', '📊', 'المتابعة', 'تقدمك ونقاط ضعفك'],
      ['schedule', '🗓️', 'الجدول', 'نظّم مذاكرتك وامتحاناتك'],
          ],
    quote: '«اسألني عن أي حاجة في درسك. بجاوب بس من اللي تديهولي.»',
  },
};

export default function Home({ lang, setMode, coins, name, onFile }) {
  const c = COPY[lang] || COPY.en;
  const fileRef = React.useRef(null);
  const photoRef = React.useRef(null);
  return (
    <div className="samir-home w-full max-w-xl mx-auto pb-4">
      <section className="samir-hero relative overflow-hidden rounded-3xl">
        <img src="/samir.jpg" alt="Samir" className="w-full h-[340px] object-cover object-top" />
        <div className="absolute inset-0 samir-hero-shade" />
        <div className="absolute bottom-0 inset-x-0 p-5">
          <span className="inline-block text-[11px] font-bold tracking-wider uppercase text-amber-300 mb-1">{c.tag}</span>
          <h2 className="text-2xl font-extrabold leading-tight text-white">{name ? `${c.hello} ${name} 👋` : c.hello}</h2>
          <p className="text-lg font-bold text-white mt-1">{c.title}</p>
        </div>
      </section>

      <p className="text-sm text-white/75 mt-4 px-1 leading-relaxed">{c.sub}</p>

      <div className="grid grid-cols-2 gap-3 mt-4">
        <button type="button" onClick={() => fileRef.current && fileRef.current.click()} className="samir-btn-gold rounded-2xl py-3.5 font-bold text-sm">📄 {c.upload}</button>
        <button type="button" onClick={() => setMode('tutor')} className="samir-btn-ghost rounded-2xl py-3.5 font-bold text-sm">💬 {c.ask}</button>
      </div>
      <button type="button" onClick={() => photoRef.current && photoRef.current.click()} className="samir-btn-ghost rounded-2xl py-3 font-bold text-sm w-full mt-3">📷 {c.photo}</button>
      {/* Documents only (no image/* here) so Android opens the Files picker, not just Camera/Photos */}
      <input ref={fileRef} type="file" accept=".pdf,application/pdf,.txt,text/plain,.md,.markdown,text/markdown,.csv,text/csv" className="hidden"
        onChange={(e) => { onFile && onFile(e); setMode('tutor'); }} />
      <input ref={photoRef} type="file" accept="image/*" className="hidden"
        onChange={(e) => { onFile && onFile(e); setMode('tutor'); }} />

      <div className="mt-4"><GoalCard lang={lang} /></div>
      <div className="samir-card rounded-2xl mt-4 px-4 py-3 flex items-center justify-between">
        <span className="text-sm text-white/80">🪙 {c.coins}</span>
        <span className="text-xl font-extrabold text-amber-300">{coins}</span>
      </div>

      <h3 className="text-base font-bold text-white mt-6 mb-3 px-1">{c.features}</h3>
      <div className="grid grid-cols-2 gap-3">
        {c.f.map(([k, icon, title, desc]) => (
          <button type="button" key={k} onClick={() => setMode(k)} className="samir-card rounded-2xl p-4 text-start active:scale-95 transition">
            <div className="text-2xl mb-2">{icon}</div>
            <div className="font-bold text-sm text-white">{title}</div>
            <div className="text-xs text-white/60 mt-0.5 leading-snug">{desc}</div>
          </button>
        ))}
      </div>

      <div className="samir-card rounded-2xl mt-6 p-4 flex gap-3 items-center">
        <img src="/samir-avatar.jpg" alt="" className="w-12 h-12 rounded-full object-cover flex-shrink-0 border-2 border-amber-300/60" />
        <p className="text-sm text-white/80 italic leading-snug">{c.quote}</p>
      </div>
    </div>
  );
}
