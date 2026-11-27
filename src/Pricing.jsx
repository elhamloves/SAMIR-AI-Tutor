import React, { useState } from 'react';
import { TYPES, isTeacherSide } from './accountTypes.js';

// Display only. No payments exist yet. Prices in US dollars.
const PLANS = [
  { key: 'trial', name: 'Free trial', monthly: 0, yearly: null, note: 'One book, up to 2 readable pages, 5 questions. Needs a confirmed email and one verified phone number.', items: ['Try Samir with one book'] },
  { key: 'basic', name: 'Basic', monthly: 2, yearly: 20.4, items: ['Samir tutor chat', 'Study tools', 'Upload PDF files'] },
  { key: 'learning', name: 'Learning difficulties', monthly: 5, yearly: 51, items: ['Everything in Basic', 'Learning-difficulties support option'] },
  { key: 'pro', name: 'Pro', monthly: 7, yearly: 71.4, items: ['Everything in the plans above', 'Contests'], best: true },
];
const ADDON = { name: 'Exam-marking assistant', monthly: 10, yearly: 102, items: ['For teachers: AI suggests marks for students\u2019 exam sheets', 'The teacher reviews and approves every mark before it is final', 'Separate subscription, can be added to any plan'] };
const CENTER_SEATS = { key: 'seats', name: 'Center / School plan', monthly: 5, yearly: 54, discount: 10, unit: 'per student', note: 'Minimum 50 students ($250 per month, or $2,700 per year if paid yearly). One combined charge to the center.', items: ['Your students get access under the center account', 'Exam-marking assistant available as an add-on'] };
const TEACHER_PLAN = { key: 'tplan', name: 'Teacher plan', monthly: 5.5, yearly: 59.4, discount: 10, unit: 'per student', note: 'Minimum 10 students ($55 per month, or $594 per year if paid yearly).', items: ['Your students get access under your teacher account', 'Exam-marking assistant available as an add-on'] };
const SHOW = { student: ['trial', 'basic', 'pro'], learning: ['trial', 'learning', 'pro'], teacher: ['trial', 'tplan'], center: ['trial', 'seats'] };
const money = (n) => '$' + (Number.isInteger(n) ? n : n.toFixed(2));

function Card({ p, yearly }) {
  const price = yearly && p.yearly != null ? p.yearly : p.monthly;
  return (
    <section className={`samir-card rounded-2xl p-4 mb-3 ${p.best ? 'ring-2 ring-amber-300/70' : ''}`}>
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-amber-300 font-bold text-lg">{p.name}</h2>
        {p.best && <span className="text-xs text-amber-200">Most complete</span>}
      </div>
      <p style={{ color: "#fff" }} className="text-3xl font-extrabold mt-1">
        {price === 0 ? 'Free' : money(price)}
        {price !== 0 && <span className="text-sm font-normal text-white/60"> {p.unit ? p.unit + ' ' : ''}/ {yearly && p.yearly != null ? 'year' : 'month'}</span>}
      </p>
      {yearly && p.yearly != null && <p className="text-xs text-emerald-300 mt-1">{p.discount || 15}% off compared with paying {money(p.monthly)}{p.unit ? ' ' + p.unit : ''} for 12 months</p>}
      {p.note && <p className="text-sm text-white/80 mt-2">{p.note}</p>}
      <ul className="space-y-1 text-sm text-white/85 list-disc ps-5 mt-2">{p.items.map((t) => <li key={t}>{t}</li>)}</ul>
    </section>
  );
}

export default function Pricing({ accountType = 'student', setMode }) {
  const [yearly, setYearly] = useState(false);
  const [all, setAll] = useState(false);
  const base = [...PLANS, TEACHER_PLAN, CENTER_SEATS];
  const plans = all ? base : base.filter((p) => SHOW[accountType]?.includes(p.key));
  const teacher = isTeacherSide(accountType);
  return (
    <div className="max-w-2xl mx-auto w-full pb-10" dir="ltr">
      <h1 className="text-2xl font-extrabold text-white mb-1">Plans and pricing</h1>
      <p className="text-xs text-white/50 mb-2">Prices in US dollars. Payments are not open yet, so nothing can be bought right now.</p>
      <p className="text-sm text-white/80 mb-4">
        {all ? 'Showing all plans.' : <>Showing plans for: <b>{TYPES[accountType]?.en}</b>.</>}{' '}
        <button type="button" onClick={() => setAll(!all)} className="text-amber-300 underline">{all ? 'Show only mine' : 'See all plans'}</button>
        {setMode && <>{' '}<button type="button" onClick={() => setMode('account')} className="text-amber-300 underline">Account type</button></>}
      </p>
      <div className="grid grid-cols-2 gap-2 mb-4" role="group" aria-label="Billing period">
        <button type="button" onClick={() => setYearly(false)} aria-pressed={!yearly} className={`rounded-xl py-3 text-sm font-semibold ${!yearly ? 'samir-btn-gold' : 'samir-card text-white/85'}`}>Monthly</button>
        <button type="button" onClick={() => setYearly(true)} aria-pressed={yearly} className={`rounded-xl py-3 text-sm font-semibold ${yearly ? 'samir-btn-gold' : 'samir-card text-white/85'}`}>Yearly (save 10-15%)</button>
      </div>
      {yearly && <p className="text-xs text-white/60 mb-3">Yearly discount: 15% on student plans and the add-on, 10% on Teacher and Center plans.</p>}
      {plans.map((p) => <Card key={p.name} p={p} yearly={yearly} />)}
      {(teacher || all) && (
        <>
          <h2 className="text-white font-bold mt-5 mb-2">Add-on for teachers and centers</h2>
          <Card p={ADDON} yearly={yearly} />
          <p className="text-xs text-white/60 mt-2 leading-relaxed">The exam-marking assistant can make mistakes, for example when it reads handwriting. Marks it suggests are not final until the teacher has checked and approved them.</p>
        </>
      )}
    </div>
  );
}
