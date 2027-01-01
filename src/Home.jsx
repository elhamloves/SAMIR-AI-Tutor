import React from 'react';
import { GoalCard } from './Study.jsx';
import ReportCard from './components/ReportCard.jsx';

const COPY = {
  en: {
    hello: 'Hello', guest: 'Guest', tag: 'Your personal tutor',
    title: 'Study smarter with Samir',
    sub: 'Upload your file, ask anything, and get clear answers taken only from your own material.',
    upload: 'Upload a file (PDF, TXT, MD)', photo: 'Photo or scan of a page', ask: 'Ask Samir', coins: 'Samir coins',
    dropHint: 'Tap here to upload your book or file',
    features: 'What Samir can do',
    f: [
      ['tutor', '📖', 'Tutor', 'Clear explanations from your lesson'],
      ['detective', '🕵️', 'Detective', 'Solve cases from your book'],
      ['study', '🎓', 'Study tools', 'Summary, flashcards, mistakes, ask'],
      ['quiz', '📝', 'Quiz', 'Test yourself and earn coins'],
      ['tracker', '📊', 'Tracker', 'See your progress and weak topics'],
      ['schedule', '🗓️', 'Schedule', 'Plan study time and exams'],
          ],
    quote: '“Ask me anything about your lesson. I only answer from what you give me.”',
  },
  ar: {
    hello: 'أهلاً', guest: 'بيك', tag: 'معلمك الخصوصي',
    title: 'ذاكر بذكاء مع سمير',
    sub: 'ارفع ملفك واسأل عن أي شيء، وستحصل على إجابات واضحة من مادتك أنت فقط.',
    upload: 'ارفع ملف (PDF, TXT, MD)', photo: 'صورة أو سكان لصفحة', ask: 'اسأل سمير', coins: 'عملات سمير',
    dropHint: 'اضغط هنا لرفع كتابك أو ملفك',
    features: 'ما يستطيع سمير أن يفعله',
    f: [
      ['tutor', '📖', 'المعلم', 'شرح واضح من درسك'],
      ['detective', '🕵️', 'المحقق', 'حل قضايا من كتابك'],
      ['study', '🎓', 'أدوات المذاكرة', 'ملخص وكروت وأخطاء وأسئلة'],
      ['quiz', '📝', 'اختبار', 'اختبر نفسك واكسب عملات'],
      ['tracker', '📊', 'المتابعة', 'تقدمك ونقاط ضعفك'],
      ['schedule', '🗓️', 'الجدول', 'نظّم مذاكرتك وامتحاناتك'],
          ],
    quote: '«اسألني عن أي شيء في درسك. أجيب فقط مما تعطيني إياه.»',
  },
  es: {
    hello: 'Hola', guest: 'invitado', tag: 'Tu tutor personal',
    title: 'Estudia mejor con Samir',
    sub: 'Sube tu archivo, pregunta lo que quieras y recibe respuestas claras solo de tu propio material.',
    upload: 'Subir un archivo (PDF, TXT, MD)', photo: 'Foto o escaneo de una página', ask: 'Preguntar a Samir', coins: 'Monedas Samir',
    dropHint: 'Toca aquí para subir tu libro o archivo',
    features: 'Lo que Samir puede hacer',
    f: [
      ['tutor', '📖', 'Tutor', 'Explicaciones claras de tu lección'],
      ['detective', '🕵️', 'Detective', 'Resuelve casos de tu libro'],
      ['study', '🎓', 'Herramientas de estudio', 'Resumen, tarjetas, errores, preguntas'],
      ['quiz', '📝', 'Cuestionario', 'Ponte a prueba y gana monedas'],
      ['tracker', '📊', 'Seguimiento', 'Tu progreso y temas débiles'],
      ['schedule', '🗓️', 'Horario', 'Organiza tu estudio y tus exámenes'],
          ],
    quote: '«Pregúntame lo que quieras sobre tu lección. Solo respondo con lo que me das.»',
  },
};

export default function Home({ lang, setMode, coins, name, onFile, booksPanel = null, userId = null }) {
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
          <h2 className="text-2xl font-extrabold leading-tight text-white">{name && !/^guest$/i.test(name) ? `${c.hello} ${name} 👋` : c.hello}</h2>
          <p className="text-lg font-bold text-white mt-1">{c.title}</p>
        </div>
      </section>

      <div className="mt-4">{booksPanel}</div>

      <div className="mt-4"><GoalCard lang={lang} /></div>
      <ReportCard lang={lang} onOpen={setMode} userId={userId} />
      <div className="samir-card rounded-2xl mt-4 px-4 py-3 flex items-center justify-between">
        <span className="text-sm text-white/80">🪙 {c.coins}</span>
        <span className="text-xl font-extrabold text-amber-300">{coins}</span>
      </div>

      <div className="samir-card rounded-2xl mt-6 p-4 flex gap-3 items-center">
        <img src="/samir-avatar.jpg" alt="" className="w-12 h-12 rounded-full object-cover flex-shrink-0 border-2 border-amber-300/60" />
        <p className="text-sm text-white/80 italic leading-snug">{c.quote}</p>
      </div>
    </div>
  );
}
