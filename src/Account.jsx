import React, { useState } from 'react';
import { supabase } from './lib/supabaseClient.js';
import { TYPES, TYPE_KEYS } from './accountTypes.js';
import TelegramCard from './TelegramCard.jsx';
import { es } from './lib/es';

const tr = (lang, en, ar) => (lang === 'ar' ? ar : lang === 'es' ? es(en) : en);

function TypePicker({ lang, value, onChange }) {
  return (
    <div className="grid gap-2" role="radiogroup" aria-label={tr(lang, 'Account type', 'نوع الحساب')}>
      {TYPE_KEYS.map((k) => (
        <button type="button" key={k} role="radio" aria-checked={value === k} onClick={() => onChange(k)}
          className={`text-start rounded-xl p-3 border ${value === k ? 'border-amber-300 bg-amber-300/10' : 'border-white/15 samir-card'}`}>
          <div className="text-white font-bold text-sm">{TYPES[k].icon} {lang === 'ar' ? TYPES[k].ar : lang === 'es' ? (TYPES[k].es || TYPES[k].en) : TYPES[k].en}</div>
          <div className="text-xs text-white/70 mt-0.5">{lang === 'ar' ? TYPES[k].descAr : lang === 'es' ? (TYPES[k].descEs || TYPES[k].descEn) : TYPES[k].descEn}</div>
        </button>
      ))}
    </div>
  );
}

// Sign up (with account type), sign in, and "choose your type" for older accounts.
export default function Account({ lang, signedIn, email, accountType, typeChosen, onTypeSaved, onDone }) {
  const [reg, setReg] = useState(true);
  const [em, setEm] = useState('');
  const [pw, setPw] = useState('');
  const [type, setType] = useState(accountType || 'student');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr(''); setMsg('');
    try {
      if (reg) {
        const cleanPhone = phone.trim();
        const { data, error } = await supabase.auth.signUp({ email: em, password: pw, options: { data: { account_type: type, phone: cleanPhone || undefined } } });
        if (error) throw error;
        // The number is saved straight away when the account is live; when the account still
        // needs the email confirmed, the number travels in the account metadata and is saved
        // at the first sign-in.
        if (data?.session && cleanPhone) {
          const { error: pErr } = await supabase.rpc('set_profile_phone', { p_phone: cleanPhone });
          if (pErr) {
            const m = String(pErr.message || '');
            setErr(/phone_taken/.test(m)
              ? tr(lang, 'This number is already on another Samir account. Your account was created; add a different number in My account.', 'هذا الرقم مسجّل على حساب آخر في سمير. تم إنشاء حسابك؛ أضف رقمًا آخر من «حسابي».')
              : /phone_invalid/.test(m)
                ? tr(lang, 'That does not look like a phone number. Your account was created; add it again in My account.', 'هذا لا يبدو رقم هاتف. تم إنشاء حسابك؛ أضفه مرة أخرى من «حسابي».')
                : m);
          }
        }
        if (data?.session) { onDone?.(); }
        else { setMsg(tr(lang, 'Almost done. We sent you an email: open it and confirm, then sign in here.', 'أوشكنا على الانتهاء. أرسلنا إليك رسالة بريد إلكتروني: افتحها وأكّد حسابك، ثم سجّل الدخول من هنا.')); setReg(false); setPw(''); }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: em, password: pw });
        if (error) throw error;
        // A number given at sign-up while the email was still unconfirmed is applied here.
        try {
          const { data: u } = await supabase.auth.getUser();
          const meta = u?.user?.user_metadata?.phone;
          if (u?.user?.id && meta) {
            const { data: row } = await supabase.from('samir_profiles').select('phone').eq('user_id', u.user.id).maybeSingle();
            if (!row?.phone) await supabase.rpc('set_profile_phone', { p_phone: meta });
          }
        } catch (_) { /* the account still works without the number */ }
        onDone?.();
      }
    } catch (x) { setErr(x.message || tr(lang, 'Something went wrong.', 'حصل خطأ.')); }
    setBusy(false);
  };

  const saveType = async () => {
    setBusy(true); setErr('');
    const { error } = await supabase.rpc('set_account_type', { p_type: type });
    if (error) setErr(error.message); else { onTypeSaved?.(type); setMsg(tr(lang, 'Saved.', 'تم الحفظ.')); }
    setBusy(false);
  };

  const input = 'block w-full rounded-xl p-3 text-sm text-white bg-white/10 border border-white/20 outline-none focus:border-amber-300';
  return (
    <div className="max-w-md mx-auto w-full pb-10" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      {signedIn ? (
        <>
          <h1 className="text-2xl font-extrabold text-white mb-1">{tr(lang, 'My account', 'حسابي')}</h1>
          <p className="text-xs text-white/60 mb-4" dir="ltr">{email}</p>
          <section className="samir-card rounded-2xl p-4">
            <h2 className="text-amber-300 font-bold mb-2">{tr(lang, 'Account type', 'نوع الحساب')}</h2>
            {typeChosen ? (
              <p className="text-white text-sm">{TYPES[accountType]?.icon} {lang === 'ar' ? TYPES[accountType]?.ar : TYPES[accountType]?.en}
                <span className="block text-xs text-white/60 mt-1">{tr(lang, 'To change your account type, contact us from the About Samir page.', 'لتغيير نوع حسابك، تواصل معنا من صفحة عن سمير.')} <a href="/about.html" className="underline">{tr(lang, 'About Samir', 'صفحة عن سمير')}</a></span></p>
            ) : (
              <>
                <p className="text-sm text-white/80 mb-3">{tr(lang, 'Choose your account type. You can choose once.', 'اختر نوع حسابك. يمكنك الاختيار مرة واحدة فقط.')}</p>
                <TypePicker lang={lang} value={type} onChange={setType} />
                <button type="button" disabled={busy} onClick={saveType} className="samir-btn-gold rounded-xl py-3 px-5 text-sm font-bold mt-3 disabled:opacity-60">{tr(lang, 'Save', 'حفظ')}</button>
              </>
            )}
            {msg && <p role="status" className="mt-3 text-sm text-emerald-300">{msg}</p>}
            {err && <p role="alert" className="mt-3 text-sm text-red-300">{err}</p>}
          </section>
          <TelegramCard lang={lang} />
        </>
      ) : (
        <>
          <h1 className="text-2xl font-extrabold text-white mb-4">{reg ? tr(lang, 'Create your account', 'إنشاء حساب') : tr(lang, 'Sign in', 'تسجيل الدخول')}</h1>
          {msg && <p role="status" className="mb-3 text-sm text-emerald-300">{msg}</p>}
          {err && <p role="alert" className="mb-3 text-sm text-red-300">{err}</p>}
          <form onSubmit={submit} className="space-y-3">
            {reg && (<div><p className="text-sm text-white/85 mb-2">{tr(lang, 'I am a:', 'أنا:')}</p><TypePicker lang={lang} value={type} onChange={setType} /></div>)}
            <input type="email" required value={em} onChange={(e) => setEm(e.target.value)} placeholder={tr(lang, 'Email', 'البريد الإلكتروني')} autoComplete="email" dir="ltr" className={input} />
            <input type="password" required minLength={6} value={pw} onChange={(e) => setPw(e.target.value)} placeholder={tr(lang, 'Password (at least 6 characters)', 'كلمة المرور (6 أحرف على الأقل)')} autoComplete={reg ? 'new-password' : 'current-password'} dir="ltr" className={input} />
            {reg && (<div>
              <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" dir="ltr" autoComplete="tel" placeholder={tr(lang, 'Phone number (optional) - for the Telegram report', 'رقم الهاتف (اختياري) - لتقرير تيليجرام')} className={input} />
              <p className="text-[11px] text-white/55 mt-1">{tr(lang, 'One number, one account. You can add or change it later in My account.', 'رقم واحد، حساب واحد. يمكنك إضافته أو تغييره لاحقًا من «حسابي».')}</p>
            </div>)}
            <button type="submit" disabled={busy || !em || !pw} className="w-full samir-btn-gold rounded-xl py-3 text-sm font-bold disabled:opacity-60">{busy ? '…' : reg ? tr(lang, 'Sign up', 'إنشاء الحساب') : tr(lang, 'Sign in', 'دخول')}</button>
          </form>
          <button type="button" onClick={() => { setReg(!reg); setErr(''); setMsg(''); }} className="mt-4 text-sm text-amber-300 underline">
            {reg ? tr(lang, 'I already have an account', 'لديّ حساب بالفعل') : tr(lang, 'Create a new account', 'إنشاء حساب جديد')}
          </button>
        </>
      )}
    </div>
  );
}
