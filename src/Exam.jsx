import React from 'react';
import { isTeacherSide } from './accountTypes.js';
import { es } from './lib/es';

const tr = (lang, en, ar) => (lang === 'ar' ? ar : lang === 'es' ? es(en) : en);

// Placeholder page for the exam-marking add-on. The marking itself is not built yet.
export default function Exam({ lang, accountType, setMode }) {
  const allowed = isTeacherSide(accountType);
  return (
    <div className="max-w-2xl mx-auto w-full pb-10" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      <h1 className="text-2xl font-extrabold text-white mb-1">{tr(lang, 'Exam-marking assistant', 'مساعد تصحيح الامتحانات')}</h1>
      <p className="text-xs text-amber-300 mb-4">{tr(lang, 'Add-on for teachers and centers: $112.10 per year, $59.35 for 6 months, or $31.32 for 3 months. Coming soon.', 'إضافة للمعلمين والمراكز: 112.10 دولار سنويًا، أو 59.35 دولار لكل 6 شهور، أو 31.32 دولار لكل 3 شهور. قريبًا.')}</p>
      {!allowed ? (
        <section className="samir-card rounded-2xl p-4 text-sm text-white/85">{tr(lang, 'The exam-marking assistant is for Teacher and Center / School accounts.', 'مساعد تصحيح الامتحانات متاح لحسابات المعلم والمركز / المدرسة فقط.')}</section>
      ) : (
        <>
          <section className="samir-card rounded-2xl p-4 mb-3">
            <h2 className="text-amber-300 font-bold mb-2">{tr(lang, 'How it will work', 'كيف يعمل')}</h2>
            <ul className="space-y-1 text-sm text-white/85 list-disc ps-5">
              <li>{tr(lang, 'You upload the exam and the answer key.', 'ترفع الامتحان ونموذج الإجابة.')}</li>
              <li>{tr(lang, 'You upload photos or scans of students\u2019 answer sheets.', 'ترفع صور أو مسح ضوئي لأوراق إجابات الطلاب.')}</li>
              <li>{tr(lang, 'Samir reads the answers and suggests marks.', 'سمير يقرأ الإجابات ويقترح الدرجات.')}</li>
              <li>{tr(lang, 'You check every answer and approve the marks.', 'أنت تراجع كل إجابة وتعتمد الدرجات.')}</li>
            </ul>
          </section>
          <section className="rounded-2xl p-4 border border-amber-300/50 bg-amber-950/20">
            <h2 className="text-amber-300 font-bold mb-1">{tr(lang, 'Please note', 'تنبيه')}</h2>
            <p className="text-sm text-white/90 leading-relaxed">{tr(lang,
              'The assistant uses artificial intelligence to read students\u2019 answer sheets and suggest marks. It can make mistakes. It may misread handwriting, especially Arabic handwriting that is unclear, and it may give a mark that is too high or too low. Suggested marks are not final. The teacher must check every answer, correct any error, and approve the marks before they are final. Samir never sends marks to students or parents until the teacher presses "Finalize". The teacher is responsible for the final marks.',
              'مساعد تصحيح الامتحانات يستخدم الذكاء الاصطناعي لقراءة أوراق إجابات الطلاب واقتراح الدرجات. قد يخطئ. قد يسيء قراءة الخط اليدوي، خصوصاً الخط العربي غير الواضح، وقد يقترح درجة أعلى أو أقل من اللازم. الدرجات المقترحة ليست نهائية. على المعلم مراجعة كل إجابة وتصحيح أي خطأ واعتماد الدرجات قبل أن تصبح نهائية. سمير لا يرسل الدرجات للطلاب أو أولياء الأمور إلا بعد أن يضغط المعلم "اعتماد نهائي". المعلم هو المسؤول عن الدرجات النهائية.')}</p>
          </section>
        </>
      )}
      <button type="button" onClick={() => setMode('pricing')} className="mt-4 text-sm text-amber-300 underline">{tr(lang, 'See plans and pricing', 'اطّلع على الخطط والأسعار')}</button>
    </div>
  );
}
