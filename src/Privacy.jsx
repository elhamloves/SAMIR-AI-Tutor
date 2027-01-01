import React, { useState } from 'react';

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
      ['AI services', [
        'To answer you, the app sends your question and the few most relevant lesson passages to third-party AI services, which process it to produce the answer.',
      ]],
      ['Telegram reports', [
        'If you link a Telegram account, we store that chat\'s id with your Samir account, so the daily report goes to the same account you use on the site.',
        'The report carries your numbers for the day, your plan for tomorrow and a link to the app. It goes out once a day, at your study hour.',
        'To stop it and remove the stored chat id, send /stop to the bot, or unlink the chat in the app. Deleting your account removes it too.',
      ]],
      ['Children', [
        'Many Samir users are children. If you are under 18, please use Samir with a parent, guardian or teacher.',
        'A parent or guardian can contact us from the About page at samir-tutor-sigma.vercel.app/about.html to ask what data we hold about their child, or to have it deleted.',
        'We do not use students\' questions or files to show advertising, and we do not sell personal data.',
      ]],
      ['Exam-marking assistant (for teachers and centers)', [
        'We process the exam, answer key and students\' answer sheets only to read them and suggest marks for you.',
        'Answer sheets may contain children\'s names and handwriting. Upload only sheets you are allowed to share, and get consent from the school or parents where it is required. We recommend student numbers or initials instead of full names.',
        'To read the sheets, images are sent to an AI service provider. Sheet images are deleted automatically 3 days after upload. Marks, your corrections and reports stay in your account until you delete them.',
        'You can delete an exam, its sheets and results at any time. Only you can see your exams and results.',
      ]],
      ['Payments', [
        'When payments open, your card details will be handled by our payment provider. We will not store your full card number.',
      ]],
      ['Delete your data', [
        'Use the red button below to delete your chat history. This removes your saved chats and saved answers from our server and from this device. It cannot be undone.',
        'To delete your whole account (including your lesson text and quiz results), contact us from the About page at samir-tutor-sigma.vercel.app/about.html and we will remove it.',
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
};

export default function Privacy({ lang, onDelete, isGuest, onOpenTerms }) {
  // Privacy statement is English only (owner decision, 2026-11-27).
  const c = COPY.en;
  const [ask, setAsk] = useState(false);
  const [state, setState] = useState('idle'); // idle | working | done | fail
  const run = async () => {
    setState('working');
    try { const ok = await onDelete(); setState(ok === false ? 'fail' : 'done'); } catch { setState('fail'); }
    setAsk(false);
  };
  return (
    <div className="max-w-2xl mx-auto w-full pb-10" dir="ltr">
      <h1 className="text-2xl font-extrabold text-white mb-1">{c.title}</h1>
      <p className="text-xs text-white/50 mb-5">{c.updated}</p>
      {c.sections.map(([h, items], idx) => (
        <details key={h} open={idx === 0} className="samir-card rounded-2xl mb-2 group">
          <summary className="cursor-pointer select-none list-none flex items-center justify-between px-4 py-3 text-amber-300 font-bold text-base">
            <span>{h}</span><span className="text-white/50 group-open:rotate-180 transition-transform">&#9662;</span>
          </summary>
          <ul className="space-y-2 text-base text-white/90 leading-relaxed list-disc ps-9 pe-4 pb-4">
            {items.map((t, k) => <li key={k}>{t}</li>)}
          </ul>
        </details>
      ))}
      <p className="text-xs text-white/60 mt-2 mb-3">Billing and subscription terms are in the <button type="button" onClick={() => { onOpenTerms && onOpenTerms(); window.scrollTo(0, 0); }} className="text-amber-300 underline">Terms of Service</button>.</p>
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
          <div className="samir-sheet relative rounded-2xl p-5 max-w-sm w-full" dir="ltr">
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
