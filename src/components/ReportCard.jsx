import React, { useEffect, useState } from 'react';
import { loadReport } from '../lib/dailyReport.js';
import { pushState, subscribeToNudges } from '../lib/push.js';

// The student's daily report: what they did today, what needs more work, and how long that looks
// like at their own pace. Every number comes from their own rows; when there is not enough of their
// data the card says so rather than inventing a figure.

const COPY = {
  ar: {
    title: 'تقرير النهارده',
    sub: 'من مذاكرتك إنت، مش من أرقام عامة.',
    minutes: 'دقيقة',
    questions: 'سؤال',
    pages: 'صفحة',
    todayLessons: 'اللي ذاكرته النهارده',
    focus: 'الأولوية بكره',
    noFocus: 'مفيش حاجة متأخرة عنك. كمّل على نفس اللي إنت فيه.',
    need: 'محتاجة شغل',
    est: 'حوالي {h} ساعة على وتيرتك إنت',
    estShort: 'حوالي {m} دقيقة على وتيرتك إنت',
    week: 'الأسبوع: {d} أيام مذاكرة · {q} سؤال · {min} دقيقة',
    thin: 'لسه مفيش بيانات كفاية لعمل تقرير. ابدأ بدرس واحد أو كويز وهتلاقي التقرير هنا.',
    weak: 'أضعف درس في الكويزات: {tag} ({p}%)',
    whyPages: 'فتحت {n} صفحة منها',
    whyFew: 'وسألت {n} سؤال بس',
    whyStale: 'وبقالك {n} يوم ما رجعتهاش',
    whyQuiz: 'وجبت {p}% في الكويز',
    loading: 'بنجهّز التقرير…',
    planTitle: 'خطة بكره',
    planMistake: 'غلطة متكررة',
    planLesson: 'لسه محتاج مراجعة',
    planWhyQuiz: 'جبت {p}% في الكويز',
    planWhyStale: 'بقالك {n} يوم ما رجعتهاش',
    planWhyFew: 'سألت {n} سؤال بس',
    planWhyPages: 'فتحت {n} صفحة',
    nudge: 'بتذاكر عادة الساعة {h}.',
    pushAsk: 'شغّل تنبيه المذاكرة',
    pushBusy: 'بنجهّز…',
    pushOn: 'التنبيه شغال، هيوصلك على الساعة {h}.',
    pushOnNoHour: 'التنبيه شغال.',
    pushBlocked: 'الإشعارات مقفولة في المتصفح. افتحها من إعدادات الموقع عشان التنبيه يوصلك.',
    pushFailed: 'مش قادر أشغّل التنبيه دلوقتي.',
  },
  en: {
    title: "Today's report",
    sub: 'From your own studying, not from general numbers.',
    minutes: 'minutes',
    questions: 'questions',
    pages: 'pages',
    todayLessons: 'What you studied today',
    focus: "Tomorrow's first job",
    noFocus: 'Nothing is behind. Keep going on what you are on.',
    need: 'needs work',
    est: 'about {h}h at your own pace',
    estShort: 'about {m} min at your own pace',
    week: 'This week: {d} {dayWord} · {q} {qWord} · {min} {mWord}',
    thin: 'Not enough data for a report yet. Start one lesson or one quiz and the report appears here.',
    weak: 'Weakest quiz lesson: {tag} ({p}%)',
    whyPages: 'you opened {n} pages',
    whyFew: 'and asked only {n} question(s)',
    whyStale: 'not touched for {n} days',
    whyQuiz: 'you scored {p}% on the quiz',
    loading: 'Preparing your report…',
    planTitle: "Tomorrow's plan",
    planMistake: 'a repeated mistake',
    planLesson: 'still needs a review',
    planWhyQuiz: 'you scored {p}% on the quiz',
    planWhyStale: 'not opened for {n} days',
    planWhyFew: 'only {n} question(s)',
    planWhyPages: 'you opened {n} pages',
    nudge: 'You usually study around {h}.',
    pushAsk: 'Turn on the study reminder',
    pushBusy: 'Setting up…',
    pushOn: 'The reminder is on for {h}.',
    pushOnNoHour: 'The reminder is on.',
    pushBlocked: 'Notifications are blocked in this browser. Allow them in the site settings to get the reminder.',
    pushFailed: "Couldn't turn the reminder on right now.",
  },
  es: {
    title: 'Informe de hoy',
    sub: 'De tu propio estudio, no de cifras generales.',
    minutes: 'minutos',
    questions: 'preguntas',
    pages: 'páginas',
    todayLessons: 'Lo que estudiaste hoy',
    focus: 'Primera tarea de mañana',
    noFocus: 'No hay nada atrasado. Sigue con lo que estás.',
    need: 'necesita trabajo',
    est: 'unas {h} h a tu ritmo',
    estShort: 'unos {m} min a tu ritmo',
    week: 'Esta semana: {d} días de estudio · {q} preguntas · {min} minutos',
    thin: 'Aún no hay datos suficientes. Empieza una lección o un cuestionario y el informe aparece aquí.',
    weak: 'Lección más floja en el cuestionario: {tag} ({p}%)',
    whyPages: 'abriste {n} páginas',
    whyFew: 'y preguntaste solo {n}',
    whyStale: 'sin tocarlo desde hace {n} días',
    whyQuiz: 'sacaste {p}% en el cuestionario',
    loading: 'Preparando tu informe…',
    planTitle: 'Plan de mañana',
    planMistake: 'un error repetido',
    planLesson: 'aún necesita repaso',
    planWhyQuiz: 'sacaste {p}% en el cuestionario',
    planWhyStale: 'sin abrir desde hace {n} días',
    planWhyFew: 'solo {n} pregunta(s)',
    planWhyPages: 'abriste {n} páginas',
    nudge: 'Sueles estudiar sobre las {h}.',
    pushAsk: 'Activar el recordatorio',
    pushBusy: 'Preparando…',
    pushOn: 'El recordatorio está activo a las {h}.',
    pushOnNoHour: 'El recordatorio está activo.',
    pushBlocked: 'Las notificaciones están bloqueadas en este navegador. Permítelas en los ajustes del sitio.',
    pushFailed: 'No se pudo activar el recordatorio ahora.',
  },
};

export default function ReportCard({ lang = 'en', onOpen, userId = null }) {
  const c = COPY[lang] || COPY.en;
  const [r, setR] = useState(null);
  const [state, setState] = useState('loading');
  const [push, setPush] = useState({ state: pushState(), busy: false, err: '' });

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

  // Permission already given on an earlier visit: make sure this browser still has a live
  // subscription stored for the student, without asking them anything again.
  useEffect(() => {
    if (!userId || pushState() !== 'on') return undefined;
    let alive = true;
    subscribeToNudges(userId).then((res) => {
      if (!alive) return;
      if (!res.ok && res.reason === 'blocked') setPush((p) => ({ ...p, state: 'blocked' }));
    }).catch(() => {});
    return () => { alive = false; };
  }, [userId]);

  const turnOnPush = async () => {
    setPush((p) => ({ ...p, busy: true, err: '' }));
    try {
      const res = await subscribeToNudges(userId);
      if (res.ok) { setPush({ state: 'on', busy: false, err: '' }); return; }
      setPush({
        state: res.reason === 'blocked' ? 'blocked' : pushState(),
        busy: false,
        err: res.reason === 'declined' || res.reason === 'unsupported' ? '' : c.pushFailed,
      });
    } catch {
      setPush((p) => ({ ...p, busy: false, err: c.pushFailed }));
    }
  };

  if (state === 'guest') return null;
  if (state === 'loading') {
    return <div className="samir-card rounded-2xl mt-4 p-4 text-xs text-white/60">{c.loading}</div>;
  }
  if (!r || !r.enoughData) {
    return (
      <div className="samir-card rounded-2xl mt-4 p-4">
        <div className="text-sm font-bold text-white">📋 {c.title}</div>
        <p className="text-xs text-white/60 mt-1 leading-snug">{c.thin}</p>
      </div>
    );
  }

  const hourLabel = typeof r.nudgeHour === 'number'
    ? new Date(2020, 0, 1, r.nudgeHour).toLocaleTimeString(lang === 'ar' ? 'ar-EG' : lang === 'es' ? 'es-ES' : 'en-GB', { hour: 'numeric' })
    : null;
  const f = r.focus;
  const whys = [];
  if (f) {
    for (const w of f.why) {
      if (w.kind === 'pages') whys.push(c.whyPages.replace('{n}', w.n));
      if (w.kind === 'fewQuestions') whys.push(c.whyFew.replace('{n}', w.n));
      if (w.kind === 'stale') whys.push(c.whyStale.replace('{n}', w.n));
      if (w.kind === 'lowQuiz') whys.push(c.whyQuiz.replace('{p}', Math.round(w.acc * 100)));
    }
  }

  return (
    <div className="samir-card rounded-2xl mt-4 p-4">
      <div className="flex items-baseline justify-between gap-2">
        <div className="text-sm font-bold text-white">📋 {c.title}</div>
        <div className="text-[10px] text-white/40">{r.date ? new Date(r.date + 'T00:00:00').toLocaleDateString(lang === 'ar' ? 'ar-EG' : lang === 'es' ? 'es-ES' : 'en-GB', { day: 'numeric', month: 'short' }) : ''}</div>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2 text-center">
        <div><div className="text-lg font-extrabold text-white">{r.today.minutes}</div><div className="text-[11px] text-white/60">{r.today.minutes === 1 ? (lang === 'ar' ? 'دقيقة' : lang === 'es' ? 'minuto' : 'minute') : c.minutes}</div></div>
        <div><div className="text-lg font-extrabold text-white">{r.today.questions}</div><div className="text-[11px] text-white/60">{r.today.questions === 1 ? (lang === 'ar' ? 'سؤال' : lang === 'es' ? 'pregunta' : 'question') : c.questions}</div></div>
        <div><div className="text-lg font-extrabold text-white">{r.today.pages}</div><div className="text-[11px] text-white/60">{c.pages}</div></div>
      </div>

      {r.today.lessons.length > 0 && (
        <div className="mt-2 text-[11px] text-white/55 leading-snug">
          {c.todayLessons}: {r.today.lessons.join(' · ')}
        </div>
      )}

      {(!Array.isArray(r.plan) || r.plan.length === 0) && (
      <div className="mt-3 rounded-xl border border-amber-300/25 bg-amber-300/5 p-3">
        <div className="text-[11px] font-bold text-amber-300">{c.focus}</div>
        {f ? (
          <>
            <div className="text-sm font-bold text-white mt-1 leading-snug">{f.label}</div>
            <div className="text-[11px] text-white/70 mt-1 leading-snug">{whys.join(' · ')}</div>
            {r.estimateHours && (
              <div className="text-[11px] text-emerald-200/90 mt-1">
                {r.estimateHours >= 1
                  ? c.est.replace('{h}', r.estimateHours.toFixed(1))
                  : c.estShort.replace('{m}', Math.round(r.estimateHours * 60))}
              </div>
            )}
            {onOpen && (
              <button type="button" onClick={() => onOpen('study')} className="samir-btn-gold rounded-lg px-3 py-1.5 text-[11px] font-bold mt-2">
                {lang === 'ar' ? 'افتح أدوات المذاكرة' : lang === 'es' ? 'Abrir herramientas' : 'Open study tools'}
              </button>
            )}
          </>
        ) : (
          <p className="text-[11px] text-white/70 mt-1">{c.noFocus}</p>
        )}
      </div>
      )}

      {Array.isArray(r.plan) && r.plan.length > 0 && (
        <div className="mt-3 rounded-xl border border-white/10 p-3">
          <div className="text-[11px] font-bold text-white/80">{c.planTitle}</div>
          <ol className="mt-1 space-y-1.5">
            {r.plan.map((it, i) => {
              const w = it.reason || {};
              const hasArabic = /[\u0600-\u06FF]/.test(String(w.text || ''));
              const wantArabic = lang === 'ar';
              const keepText = w.kind === 'text' && String(w.text || '').trim() && (hasArabic === wantArabic);
              const kindLine = it.kind === 'mistake' ? c.planMistake : it.kind === 'lesson' ? c.planLesson : '';
              const localLine = kindLine ? (it.detail ? `${kindLine} · ${it.detail}` : kindLine) : '';
              const why = keepText ? w.text
                : localLine ? localLine
                : w.kind === 'text' ? String(w.text || '')
                : w.kind === 'lowQuiz' ? c.planWhyQuiz.replace('{p}', Math.round((w.acc || 0) * 100))
                : w.kind === 'stale' ? c.planWhyStale.replace('{n}', w.n)
                : w.kind === 'fewQuestions' ? c.planWhyFew.replace('{n}', w.n)
                : w.kind === 'pages' ? c.planWhyPages.replace('{n}', w.n)
                : '';
              return (
                <li key={i} className="flex gap-2 items-start">
                  <span className="text-[11px] font-bold text-amber-300 mt-[1px]">{i + 1}.</span>
                  <span className="min-w-0">
                    <span className="block text-[12px] font-bold text-white leading-snug truncate">{it.label}</span>
                    {why && <span className="block text-[11px] text-white/60 leading-snug">{why}</span>}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
      )}

      {(hourLabel || push.state === 'on' || push.state === 'ask' || push.state === 'blocked') && (
        <div className="mt-3 rounded-xl border border-white/10 p-3">
          {hourLabel && (
            <div className="text-[11px] text-emerald-200/90">{c.nudge.replace('{h}', hourLabel)}</div>
          )}
          {push.state === 'on' ? (
            <div className="text-[11px] text-emerald-200/90 mt-1">
              {hourLabel ? c.pushOn.replace('{h}', hourLabel) : c.pushOnNoHour}
            </div>
          ) : push.state === 'blocked' || push.state === 'unsupported' ? (
            <div className="text-[11px] text-white/50 mt-1 leading-snug">{c.pushBlocked}</div>
          ) : (
            <button type="button" onClick={turnOnPush} disabled={push.busy} className="samir-btn-gold rounded-lg px-3 py-1.5 text-[11px] font-bold mt-2 disabled:opacity-60">
              {push.busy ? c.pushBusy : c.pushAsk}
            </button>
          )}
          {push.err && <div className="text-[11px] text-amber-300/80 mt-1 leading-snug">{push.err}</div>}
        </div>
      )}

      {r.weakest && (
        <div className="text-[11px] text-white/55 mt-2">
          {c.weak.replace('{tag}', r.weakest.tag).replace('{p}', Math.round(r.weakest.acc * 100))}
        </div>
      )}

      <div className="text-[10px] text-white/40 mt-2 border-t border-white/10 pt-2">
        {c.week.replace('{d}', r.daysActive).replace('{q}', r.week.questions).replace('{qWord}', r.week.questions === 1 ? (lang === 'ar' ? 'سؤال' : lang === 'es' ? 'pregunta' : 'question') : (lang === 'ar' ? 'أسئلة' : lang === 'es' ? 'preguntas' : 'questions')).replace('{min}', r.week.minutes).replace('{mWord}', r.week.minutes === 1 ? (lang === 'ar' ? 'دقيقة' : lang === 'es' ? 'minuto' : 'minute') : (lang === 'ar' ? 'دقائق' : lang === 'es' ? 'minutos' : 'minutes')).replace('{dayWord}', r.daysActive === 1 ? (lang === 'ar' ? 'يوم' : lang === 'es' ? 'día' : 'day') : (lang === 'ar' ? 'أيام' : lang === 'es' ? 'días' : 'days'))}
      </div>
    </div>
  );
}
