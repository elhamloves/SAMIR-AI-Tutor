import React, { useState } from 'react';
import { TYPES, isTeacherSide } from './accountTypes.js';

// Display only. No payments exist yet. Prices in US dollars. All totals are computed from the monthly price in cents.
const PERIODS = [
  { key: 'q', label: '3 months', months: 3, unit: '3 months' },
  { key: 's', label: '6 months', months: 6, unit: '6 months' },
  { key: 'y', label: 'Yearly', months: 12, unit: 'year' },
];
const DISCOUNT_INDIVIDUAL = { q: 5, s: 10, y: 15 };
const DISCOUNT_GROUP = { y: 10 }; // Teacher and Center: quarterly and 6-month discounts are not decided yet

const PLANS = [
  { key: 'trial', name: 'Free trial', cents: 0, note: 'One book, up to 2 readable pages, 5 questions. Needs a confirmed email and one verified phone number.', items: ['Try Samir with one book'] },
  { key: 'basic', name: 'Basic', cents: 299, items: ['Samir tutor chat', 'Study tools', 'Upload PDF files'] },
  { key: 'learning', name: 'Learning difficulties', cents: 599, items: ['Everything in Basic', 'Learning-difficulties support option'] },
  { key: 'pro', name: 'Pro', cents: 799, items: ['Everything in the plans above', 'Contests'], best: true },
];
const ADDON = { key: 'addon', name: 'Exam-marking assistant', cents: 1099, items: ['For teachers: AI suggests marks for students\u2019 exam sheets', 'The teacher reviews and approves every mark before it is final', 'Separate subscription, can be added to any plan'] };
const TEACHER_PLAN = { key: 'tplan', name: 'Teacher plan', cents: 649, group: true, min: 10, per: 'per student', items: ['Your students get access under your teacher account', 'Exam-marking assistant available as an add-on'] };
const CENTER_SEATS = { key: 'seats', name: 'Center / School plan', cents: 599, group: true, min: 50, per: 'per student', combined: true, items: ['Your students get access under the center account', 'Exam-marking assistant available as an add-on'] };
const SHOW = { student: ['trial', 'basic', 'pro'], learning: ['trial', 'learning', 'pro'], teacher: ['trial', 'tplan'], center: ['trial', 'seats'] };

const fmt = (c) => '$' + (c % 100 === 0 ? String(c / 100) : (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const fmt2 = (c) => '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const total = (cents, months, disc) => Math.round((cents * months * (100 - disc)) / 100);

function Card({ p, period }) {
  const table = p.group ? DISCOUNT_GROUP : DISCOUNT_INDIVIDUAL;
  const free = p.cents === 0;
  const offered = free || table[period.key] !== undefined;
  const disc = free ? 0 : (table[period.key] || 0);
  const price = total(p.cents, period.months, disc);
  const yearMin = p.min ? total(p.cents * p.min, 12, DISCOUNT_GROUP.y) : 0;
  return (
    <section className={`samir-card rounded-2xl p-4 mb-3 ${p.best ? 'ring-2 ring-amber-300/70' : ''}`}>
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-amber-300 font-bold text-lg">{p.name}</h2>
        {p.best && <span className="text-xs text-amber-200">Most complete</span>}
      </div>
      {offered ? (
        <p style={{ color: '#fff' }} className="text-3xl font-extrabold mt-1">
          {free ? 'Free' : (p.min ? fmt2(price) : fmt(price))}
          {!free && <span className="text-sm font-normal text-white/60"> {p.per ? p.per + ' ' : ''}/ {period.unit}</span>}
        </p>
      ) : (
        <p className="text-sm text-amber-300 mt-2">{period.label} prices for this plan are not set yet. Yearly only for now.</p>
      )}
      {offered && disc > 0 && <p className="text-xs text-emerald-300 mt-1">Billed every {period.months} months. {disc}% off the list price ({p.min ? fmt2(p.cents) : fmt(p.cents)}{p.per ? ' ' + p.per : ''} per month x {period.months}).</p>}
      {p.note && <p className="text-sm text-white/80 mt-2">{p.note}</p>}
      {p.min && offered && <p className="text-sm text-white/80 mt-2">Minimum {p.min} students: {fmt2(yearMin)} per year.{p.combined ? ' One combined charge to the center.' : ''}</p>}
      {p.min && !offered && <p className="text-sm text-white/80 mt-2">Minimum {p.min} students. Yearly: {fmt2(yearMin)} per year.{p.combined ? ' One combined charge to the center.' : ''}</p>}
      <ul className="space-y-1 text-sm text-white/85 list-disc ps-5 mt-2">{p.items.map((t) => <li key={t}>{t}</li>)}</ul>
    </section>
  );
}

export default function Pricing({ accountType = 'student', setMode }) {
  const [pk, setPk] = useState('y');
  const [all, setAll] = useState(false);
  const base = [...PLANS, TEACHER_PLAN, CENTER_SEATS];
  const plans = all ? base : base.filter((p) => SHOW[accountType]?.includes(p.key));
  const teacher = isTeacherSide(accountType);
  const period = PERIODS.find((x) => x.key === pk);
  return (
    <div className="max-w-2xl mx-auto w-full pb-10" dir="ltr">
      <h1 className="text-2xl font-extrabold text-white mb-1">Plans and pricing</h1>
      <p className="text-xs text-white/50 mb-2">Prices in US dollars. Payments are not open yet, so nothing can be bought right now.</p>
      <p className="text-sm text-white/80 mb-4">
        {all ? 'Showing all plans.' : <>Showing plans for: <b>{TYPES[accountType]?.en}</b>.</>}{' '}
        <button type="button" onClick={() => setAll(!all)} className="text-amber-300 underline">{all ? 'Show only mine' : 'See all plans'}</button>
        {setMode && <>{' '}<button type="button" onClick={() => setMode('account')} className="text-amber-300 underline">Account type</button></>}
      </p>
      <div className="grid grid-cols-3 gap-2 mb-2" role="group" aria-label="Billing period">
        {PERIODS.map((x) => (
          <button type="button" key={x.key} onClick={() => setPk(x.key)} aria-pressed={pk === x.key}
            className={`rounded-xl py-3 text-xs font-semibold ${pk === x.key ? 'samir-btn-gold' : 'samir-card text-white/85'}`}>{x.label}</button>
        ))}
      </div>
      <p className="text-xs text-white/60 mb-3">Plans are billed every 3 months (5% off), every 6 months (10% off) or yearly (15% off). Teacher and Center plans: yearly only for now, 10% off.</p>
      {plans.map((p) => <Card key={p.name} p={p} period={period} />)}
      {(teacher || all) && (
        <>
          <h2 className="text-white font-bold mt-5 mb-2">Add-on for teachers and centers</h2>
          <Card p={ADDON} period={period} />
          <p className="text-xs text-white/60 mt-2 leading-relaxed">The exam-marking assistant can make mistakes, for example when it reads handwriting. Marks it suggests are not final until the teacher has checked and approved them.</p>
        </>
      )}
      <p className="text-xs text-white/60 mt-4">Subscriptions are non-refundable (except where required by law or by the payment provider&rsquo;s policy) and can be set not to renew at any time. See the{' '}
        {setMode ? <><button type="button" onClick={() => { setMode('terms'); window.scrollTo(0, 0); }} className="text-amber-300 underline">Terms of Service</button> and <button type="button" onClick={() => { setMode('refund'); window.scrollTo(0, 0); }} className="text-amber-300 underline">Refund Policy</button></> : 'Terms of Service'}.</p>
    </div>
  );
}
