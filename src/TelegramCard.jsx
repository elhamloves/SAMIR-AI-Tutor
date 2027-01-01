import React, { useEffect, useState } from 'react';
import { supabase } from './lib/supabaseClient.js';

// One language per screen, as she asked: Arabic, English or Spanish, never mixed.
const TXT = {
  en: {
    title: 'Study report on Telegram',
    desc: 'Samir sends you a short report every day: what you did, what is left, your plan, and your coins.',
    self: 'Link my account',
    parent: 'Code for a parent',
    parentNote: 'A parent gets your report only with a code you make here and give them. Nothing is sent to anyone without the account owner saying yes.',
    codeLabel: 'Send this code to the Samir bot on Telegram:',
    how: 'Open Telegram, start the bot, and send /start then the code.',
    open: 'Open the bot',
    expiry: 'The code works for 15 minutes.',
    notReady: 'The bot is not switched on yet. The code below works, and the bot link appears here as soon as it is live.',
    another: 'Make another code',
    error: 'Could not make a code. Try again.',
  },
  ar: {
    title: 'تقرير المذاكرة على تليجرام',
    desc: 'يرسل لك سمير تقريرًا قصيرًا كل يوم: ما أنجزته، وما تبقّى، وخطتك، وعملاتك.',
    self: 'اربط حسابي',
    parent: 'كود لولي الأمر',
    parentNote: 'يصل إلى ولي الأمر تقريرك عبر كود تنشئه أنت هنا وترسله إليه. لا يصل أي شيء إلى أي شخص دون موافقة صاحب الحساب.',
    codeLabel: 'أرسل هذا الكود إلى بوت سمير على تليجرام:',
    how: 'افتح تليجرام، وابدأ البوت، ثم أرسل /start ثم الكود.',
    open: 'افتح البوت',
    expiry: 'الكود صالح 15 دقيقة.',
    notReady: 'البوت غير مُفعَّل بعد. الكود أدناه صالح، وسيظهر رابط البوت هنا بمجرد تشغيله.',
    another: 'أنشئ كودًا آخر',
    error: 'لم أتمكن من إنشاء كود. حاول مرة أخرى.',
  },
  es: {
    title: 'Informe de estudio en Telegram',
    desc: 'Samir te envía cada día un informe corto: qué hiciste, qué falta, tu plan y tus monedas.',
    self: 'Vincular mi cuenta',
    parent: 'Código para un padre',
    parentNote: 'Un padre recibe tu informe solo con un código que creas aquí y le das. Nada se envía a nadie sin el permiso del dueño de la cuenta.',
    codeLabel: 'Envía este código al bot de Samir en Telegram:',
    how: 'Abre Telegram, inicia el bot y envía /start y luego el código.',
    open: 'Abrir el bot',
    expiry: 'El código funciona 15 minutos.',
    notReady: 'El bot aún no está activo. El código de abajo funciona y el enlace aparece aquí en cuanto esté listo.',
    another: 'Crear otro código',
    error: 'No se pudo crear el código. Inténtalo otra vez.',
  },
};

export default function TelegramCard({ lang }) {
  const L = TXT[lang] || TXT.en;
  const [bot, setBot] = useState(null);
  const [code, setCode] = useState('');
  const [relation, setRelation] = useState('self');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    let alive = true;
    (async () => {
      const { data } = await supabase.rpc('tg_bot_info');
      if (alive && data) setBot(data);
    })();
    return () => { alive = false; };
  }, []);

  const make = async (rel) => {
    setBusy(true); setErr('');
    const { data, error } = await supabase.rpc('tg_create_code', { p_relation: rel });
    if (error || !data?.code) setErr(L.error);
    else { setCode(data.code); setRelation(rel); }
    setBusy(false);
  };

  const link = bot?.username ? `https://t.me/${bot.username}?start=${code}` : '';

  return (
    <section className="samir-card rounded-2xl p-4 mt-3" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      <h2 className="text-amber-300 font-bold mb-1">📊 {L.title}</h2>
      <p className="text-xs text-white/70 mb-2">{L.desc}</p>
      {bot?.username && (
        <a href={`https://t.me/${bot.username}`} target="_blank" rel="noreferrer"
          className="inline-block text-xs text-amber-300 underline mb-3">✈️ {L.open}</a>
      )}

      {!code ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => make('self')} className="samir-btn-gold rounded-xl py-2 px-4 text-sm font-bold disabled:opacity-60">{L.self}</button>
          <button type="button" disabled={busy} onClick={() => make('parent')} className="samir-btn-ghost rounded-xl py-2 px-4 text-sm">{L.parent}</button>
        </div>
      ) : (
        <div>
          <p className="text-xs text-white/80 mb-1">{L.codeLabel}</p>
          <div className="rounded-xl bg-black/40 border border-amber-300/40 py-3 text-center mb-2" dir="ltr">
            <span className="text-3xl font-extrabold tracking-[0.35em] text-amber-300">{code}</span>
          </div>
          {relation === 'parent' && <p className="text-[11px] text-white/60 mb-2">{L.parentNote}</p>}
          <p className="text-xs text-white/75">{L.how}</p>
          <p className="text-[11px] text-white/50 mt-1">{L.expiry}</p>
          {link ? (
            <a href={link} target="_blank" rel="noreferrer" className="inline-block samir-btn-gold rounded-xl py-2 px-4 text-sm font-bold mt-3">{L.open}</a>
          ) : (
            <p className="text-[11px] text-amber-200/80 mt-2">{L.notReady}</p>
          )}
          <button type="button" onClick={() => { setCode(''); setErr(''); }} className="block mt-3 text-xs text-amber-300 underline">{L.another}</button>
        </div>
      )}
      {err && <p role="alert" className="mt-2 text-sm text-red-300">{err}</p>}
    </section>
  );
}
