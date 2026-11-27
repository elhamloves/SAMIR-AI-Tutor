import React, { useState } from 'react';

// Providers that may receive a student's question. Keep this list in step with the server setting AI_PROVIDERS.
const PROVIDERS = ['IFM (Jais 3)', 'Groq'];

const COPY = {
  en: {
    title: 'Privacy and your data',
    updated: 'Last updated: November 2026',
    sections: [
      ['What we store', [
        'Your account: your email and a profile (name, coins).',
        'Your chats with Samir: the messages you and Samir write, with the time.',
        'Your lesson text: when you upload a PDF, we keep only the text taken out of it (and its page numbers, figures list and table of contents). We never store the PDF file itself.',
        'Saved answers (so repeated questions are quicker) and your quiz results.',
        'A usage counter: how many AI questions you asked each day and how big they were. It holds no text of your questions.',
        'On your own phone or computer only (never on our server): your flashcards, mistakes list, goal and streak in the Study tab.',
      ]],
      ['Who can see it', [
        'Other students cannot see your data. The database only lets each signed-in student read and change their own rows.',
        'The app owner and the technical team can see stored data when managing the service.',
      ]],
      ['Which AI companies get your questions', [
        'To answer you, the app sends your question and the few most relevant lesson passages to an AI company. Right now the services we use are: ' + PROVIDERS.join(' and ') + '. If one is busy, the next one answers.',
        'We choose services that say they do not train their models on customer questions. Each company has its own privacy terms, and we do not control how they handle data.',
        'Please do not type passwords, ID numbers or private details about other people in the chat.',
      ]],
      ['Delete your data', [
        'Use the red button below to delete your chat history. This removes your saved chats and saved answers from our server and from this device. It cannot be undone.',
        'To delete your whole account (including your lesson text and quiz results), contact us on +20 109 889 9101 and we will remove it.',
      ]],
    ],
    delTitle: 'Delete my chat history',
    delText: 'This deletes all your chats with Samir and your saved answers, on our server and on this device.',
    delBtn: 'Delete my chat history',
    guest: 'You are not signed in, so only chats saved on this device will be deleted.',
    confirmTitle: 'Delete all your chats?',
    confirmBody: 'Deleted chats cannot be recovered. This cannot be undone.',
    cancel: 'Cancel', confirm: 'Yes, delete everything',
    working: 'Deleting…', done: 'Done. Your chat history was deleted.', fail: 'Something went wrong, so not everything was deleted. Please try again.',
  },
  ar: {
    title: 'الخصوصية وبياناتك',
    updated: 'آخر تحديث: نوفمبر 2026',
    sections: [
      ['ما الذي نحفظه', [
        'حسابك: بريدك الإلكتروني وملفك الشخصي (الاسم والعملات).',
        'محادثاتك مع سمير: الرسائل التي كتبتها أنت وسمير مع وقتها.',
        'نص دروسك: عند رفع ملف PDF نحفظ فقط النص المستخرج منه (مع أرقام الصفحات وقائمة الأشكال وفهرس المحتويات). لا نحفظ ملف PDF نفسه أبدًا.',
        'الإجابات المحفوظة (لتسريع الأسئلة المتكررة) ونتائج اختباراتك.',
        'عدّاد استخدام: كم سؤالًا للذكاء الاصطناعي سألت كل يوم وحجمها. لا يحتوي على نص أسئلتك.',
        'على هاتفك أو جهازك فقط (وليس على خادمنا): البطاقات التعليمية وقائمة الأخطاء والهدف والمواظبة في تبويب مذاكرة.',
      ]],
      ['من يستطيع رؤيتها', [
        'لا يستطيع الطلاب الآخرون رؤية بياناتك. قاعدة البيانات تسمح لكل طالب مسجّل بقراءة وتعديل بياناته فقط.',
        'صاحبة التطبيق والفريق التقني يمكنهم رؤية البيانات المخزّنة عند إدارة الخدمة.',
      ]],
      ['أي شركات ذكاء اصطناعي تصلها أسئلتك', [
        'للإجابة عنك يرسل التطبيق سؤالك ومقاطع الدرس الأكثر صلة (عدد قليل) إلى شركة ذكاء اصطناعي. الخدمات المستخدمة الآن: ' + PROVIDERS.map((n) => '\u2066' + n + '\u2069').join(' و ') + '. إذا كانت إحداها مشغولة تجيب التي بعدها.',
        'نختار خدمات تقول إنها لا تدرّب نماذجها على أسئلة العملاء. لكل شركة شروط خصوصية خاصة بها ولا نتحكم في طريقة تعاملها مع البيانات.',
        'من فضلك لا تكتب كلمات مرور أو أرقام هوية أو معلومات خاصة عن أشخاص آخرين في المحادثة.',
      ]],
      ['احذف بياناتك', [
        'استخدم الزر الأحمر بالأسفل لحذف سجل محادثاتك. يزيل هذا محادثاتك وإجاباتك المحفوظة من خادمنا ومن هذا الجهاز. ولا يمكن التراجع عنه.',
        'لحذف حسابك بالكامل (بما فيه نص دروسك ونتائج اختباراتك) تواصل معنا على \u2066+20 109 889 9101\u2069 وسنحذفه.',
      ]],
    ],
    delTitle: 'احذف سجل محادثاتي',
    delText: 'يحذف كل محادثاتك مع سمير وإجاباتك المحفوظة، من خادمنا ومن هذا الجهاز.',
    delBtn: 'احذف سجل محادثاتي',
    guest: 'أنت غير مسجّل الدخول، لذلك سيُحذف فقط ما هو محفوظ على هذا الجهاز.',
    confirmTitle: 'حذف كل محادثاتك؟',
    confirmBody: 'المحادثات المحذوفة لا يمكن استرجاعها. لا يمكن التراجع عن هذا.',
    cancel: 'إلغاء', confirm: 'نعم، احذف كل شيء',
    working: 'جارٍ الحذف…', done: 'تم. حُذف سجل محادثاتك.', fail: 'حدث خطأ ولم يُحذف كل شيء. حاول مرة أخرى.',
  },
};

export default function Privacy({ lang, onDelete, isGuest }) {
  const c = COPY[lang === 'ar' ? 'ar' : 'en'];
  const [ask, setAsk] = useState(false);
  const [state, setState] = useState('idle'); // idle | working | done | fail
  const run = async () => {
    setState('working');
    try { const ok = await onDelete(); setState(ok === false ? 'fail' : 'done'); } catch { setState('fail'); }
    setAsk(false);
  };
  return (
    <div className="max-w-2xl mx-auto w-full pb-10" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      <h1 className="text-2xl font-extrabold text-white mb-1">{c.title}</h1>
      <p className="text-xs text-white/50 mb-5">{c.updated}</p>
      {c.sections.map(([h, items]) => (
        <section key={h} className="samir-card rounded-2xl p-4 mb-3">
          <h2 className="text-amber-300 font-bold mb-2">{h}</h2>
          <ul className="space-y-2 text-sm text-white/85 leading-relaxed list-disc ps-5">
            {items.map((t, i) => <li key={i}>{t}</li>)}
          </ul>
        </section>
      ))}
      <section className="rounded-2xl p-4 mt-4 border border-red-400/40 bg-red-950/30">
        <h2 className="text-red-300 font-bold mb-1">{c.delTitle}</h2>
        <p className="text-sm text-white/80 mb-1">{c.delText}</p>
        {isGuest && <p className="text-xs text-white/55 mb-2">{c.guest}</p>}
        <button type="button" disabled={state === 'working'} onClick={() => { setState('idle'); setAsk(true); }}
          style={{ background: "#dc2626", color: "#fff" }} className="mt-2 rounded-xl px-4 py-3 text-sm font-bold disabled:opacity-60">{state === 'working' ? c.working : c.delBtn}</button>
        {state === 'done' && <p role="status" className="mt-3 text-sm text-emerald-300">{c.done}</p>}
        {state === 'fail' && <p role="alert" className="mt-3 text-sm text-red-300">{c.fail}</p>}
      </section>
      {ask && (
        <div className="fixed inset-0 z-[20000] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="del-title">
          <div className="absolute inset-0 bg-black/70" onClick={() => setAsk(false)} />
          <div className="samir-sheet relative rounded-2xl p-5 max-w-sm w-full" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
            <h3 id="del-title" className="text-lg font-extrabold text-white mb-2">{c.confirmTitle}</h3>
            <p className="text-sm text-white/85 mb-4">{c.confirmBody}</p>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setAsk(false)} className="samir-btn-ghost rounded-xl py-3 text-sm font-semibold">{c.cancel}</button>
              <button type="button" onClick={run} style={{ background: "#dc2626", color: "#fff" }} className="rounded-xl py-3 text-sm font-bold">{c.confirm}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
