import React, { useEffect, useState } from 'react';
import { loadReport } from '../lib/dailyReport.js';

// The weekly view: the same rows the daily report uses, summarised. It shows real study even when no
// quiz has been taken yet, which is the case that used to leave the Tracker screen empty.

const COPY = {
  ar: {
    title: 'ملخص الأسبوع',
    days: 'أيام مذاكرة',
    minutes: 'دقيقة',
    questions: 'سؤال',
    pages: 'صفحة',
    lessons: 'دروس',
    weak: 'أضعف درس في الاختبارات',
    noQuiz: 'لا توجد اختبارات هذا الأسبوع. يُظهر لك الاختبار نقاط ضعفك بدقة.',
    perLesson: 'دروس الأسبوع',
    stale: 'منذ {n} يومًا',
    thin: 'لم تُسجَّل أي مذاكرة هذا الأسبوع بعد.',
  },
  en: {
    title: 'This week',
    days: 'study days',
    minutes: 'minutes',
    questions: 'questions',
    pages: 'pages',
    lessons: 'lessons',
    weak: 'Weakest quiz lesson',
    noQuiz: 'No quizzes this week. A quiz is what shows your weak spots precisely.',
    perLesson: 'Lessons this week',
    stale: '{n} days ago',
    thin: 'No study recorded this week yet.',
  },
  es: {
    title: 'Esta semana',
    days: 'días de estudio',
    minutes: 'minutos',
    questions: 'preguntas',
    pages: 'páginas',
    lessons: 'lecciones',
    weak: 'Lección más floja',
    noQuiz: 'Sin cuestionarios esta semana. El cuestionario muestra tus puntos débiles.',
    perLesson: 'Lecciones de la semana',
    stale: 'hace {n} días',
    thin: 'Aún no hay estudio registrado esta semana.',
  },
};

export default function WeeklySummary({ lang = 'en', userId = null }) {
  const c = COPY[lang] || COPY.en;
  const [r, setR] = useState(null);
  const [state, setState] = useState('loading');

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const data = await loadReport({ userId, days: 7 });
        if (!alive) return;
        setR(data);
        setState(data ? 'ready' : 'guest');
      } catch { if (alive) setState('guest'); }
    })();
    return () => { alive = false; };
  }, [userId]);

  if (state === 'guest') return null;
  if (!r || r.daysActive === 0) {
    return (
      <div className="samir-card rounded-2xl p-4">
        <div className="text-sm font-bold text-white">📊 {c.title}</div>
        <p className="text-xs text-white/60 mt-1">{c.thin}</p>
      </div>
    );
  }

  const top = (r.lessons || []).slice(0, 4);
  return (
    <div className="samir-card rounded-2xl p-4">
      <div className="text-sm font-bold text-white">📊 {c.title}</div>
      <div className="mt-3 grid grid-cols-4 gap-2 text-center">
        <div><div className="text-base font-extrabold text-white">{r.daysActive}</div><div className="text-[10px] text-white/60">{c.days}</div></div>
        <div><div className="text-base font-extrabold text-white">{r.week.minutes}</div><div className="text-[10px] text-white/60">{c.minutes}</div></div>
        <div><div className="text-base font-extrabold text-white">{r.week.questions}</div><div className="text-[10px] text-white/60">{c.questions}</div></div>
        <div><div className="text-base font-extrabold text-white">{r.week.pages}</div><div className="text-[10px] text-white/60">{c.pages}</div></div>
      </div>

      {top.length > 0 && (
        <div className="mt-3 border-t border-white/10 pt-2">
          <div className="text-[10px] text-white/45 mb-1">{c.perLesson}</div>
          <ul className="space-y-1">
            {top.map((l) => (
              <li key={l.label} className="flex items-center justify-between gap-2 text-[11px] text-white/75">
                <span className="truncate">{l.label}</span>
                <span className="flex-shrink-0 text-white/45">{l.pages} · {l.questions}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-2 text-[11px]">
        {r.weakest
          ? <span className="text-rose-200/90">{c.weak}: {r.weakest.tag} ({Math.round(r.weakest.acc * 100)}%)</span>
          : <span className="text-white/50">{c.noQuiz}</span>}
      </div>
    </div>
  );
}
