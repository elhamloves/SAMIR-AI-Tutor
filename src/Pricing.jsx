import React, { useState } from 'react';
import { TYPES, isTeacherSide } from './accountTypes.js';

// Display only. No payments exist yet. Prices in US dollars. All totals are computed from the monthly price in cents.
// Plan names stay in English letters on purpose (her rule: technical and product names keep their letters).
// Everything a person reads as a sentence is translated into the app language.
const PERIODS = [
  { key: 'q', en: '3 months', ar: '3 شهور', es: '3 meses', months: 3, unit: { en: '3 months', ar: '3 شهور', es: '3 meses' } },
  { key: 's', en: '6 months', ar: '6 شهور', es: '6 meses', months: 6, unit: { en: '6 months', ar: '6 شهور', es: '6 meses' } },
  { key: 'y', en: 'Yearly', ar: 'سنوي', es: 'Anual', months: 12, unit: { en: 'year', ar: 'سنة', es: 'año' } },
];
const DISCOUNT_INDIVIDUAL = { q: 5, s: 10, y: 15 };
const DISCOUNT_GROUP = { y: 10 }; // Teacher and Center: quarterly and 6-month discounts are not decided yet

const PLANS = [
    {
        key: 'trial', name: 'Free trial', cents: 0,
        note: {
            en: 'One book, up to 2 readable pages, 5 questions. Needs a confirmed email and one verified phone number.',
            ar: 'كتاب واحد، وحتى صفحتين مقروءتين، و5 أسئلة. يتطلب بريدًا إلكترونيًا مؤكدًا ورقم هاتف متحققًا منه.',
            es: 'Un libro, hasta 2 páginas legibles y 5 preguntas. Necesita un correo confirmado y un número de teléfono verificado.',
        },
        items: {
            en: ['Try Samir with one book'],
            ar: ['جرّب سمير بكتاب واحد'],
            es: ['Prueba Samir con un libro'],
        },
    },
    {
        key: 'basic', name: 'Basic', cents: 299,
        items: {
            en: ['Samir tutor chat', 'Study tools', 'Upload PDF files'],
            ar: ['محادثة سمير المعلم', 'أدوات المذاكرة', 'رفع ملفات PDF'],
            es: ['Chat con el tutor Samir', 'Herramientas de estudio', 'Subir archivos PDF'],
        },
    },
    {
        key: 'learning', name: 'Learning difficulties', cents: 599,
        items: {
            en: ['Everything in Basic', 'Learning-difficulties support option'],
            ar: ['كل ما في Basic', 'خيار دعم صعوبات التعلم'],
            es: ['Todo lo de Basic', 'Opción de apoyo para dificultades de aprendizaje'],
        },
    },
    {
        key: 'pro', name: 'Pro', cents: 799, best: true,
        items: {
            en: ['Everything in the plans above', 'Contests (planned: not available yet)'],
            ar: ['كل ما في الخطط أعلاه', 'المسابقات (مخططة: غير متاحة بعد)'],
            es: ['Todo lo de los planes anteriores', 'Concursos (planificados: aún no disponibles)'],
        },
    },
];
const ADDON = {
    key: 'addon', name: 'Exam-marking assistant', cents: 1099,
    items: {
        en: ['For teachers: AI suggests marks for students\u2019 exam sheets', 'The teacher reviews and approves every mark before it is final', 'Separate subscription, can be added to any plan'],
        ar: ['للمعلمين: الذكاء الاصطناعي يقترح درجات لأوراق امتحانات الطلبة', 'يراجع المعلم كل درجة ويعتمدها قبل أن تصبح نهائية', 'اشتراك منفصل، يمكن إضافته إلى أي خطة'],
        es: ['Para docentes: la IA sugiere notas para los exámenes de los estudiantes', 'El docente revisa y aprueba cada nota antes de que sea definitiva', 'Suscripción aparte, se puede añadir a cualquier plan'],
    },
};
const TEACHER_PLAN = {
    key: 'tplan', name: 'Teacher plan', cents: 649, group: true, min: 10,
    per: { en: 'per student', ar: 'لكل طالب', es: 'por estudiante' },
    items: {
        en: ['Your students get access under your teacher account', 'Exam-marking assistant available as an add-on'],
        ar: ['يدخل طلابك من خلال حساب المعلم الخاص بك', 'مساعد تصحيح الامتحانات متاح كإضافة'],
        es: ['Tus estudiantes acceden con tu cuenta de docente', 'El asistente de corrección disponible como complemento'],
    },
};
const CENTER_SEATS = {
    key: 'seats', name: 'Center / School plan', cents: 599, group: true, min: 50, combined: true,
    per: { en: 'per student', ar: 'لكل طالب', es: 'por estudiante' },
    items: {
        en: ['Your students get access under the center account', 'Exam-marking assistant available as an add-on'],
        ar: ['يدخل طلابك من خلال حساب المركز', 'مساعد تصحيح الامتحانات متاح كإضافة'],
        es: ['Tus estudiantes acceden con la cuenta del centro', 'El asistente de corrección disponible como complemento'],
    },
};
const SHOW = { student: ['trial', 'basic', 'pro'], learning: ['trial', 'learning', 'pro'], teacher: ['trial', 'tplan'], center: ['trial', 'seats'] };

const T = {
    en: {
        title: 'Plans and pricing',
        sub: 'Prices in US dollars. Payments are not open yet, so nothing can be bought right now.',
        allPlans: 'Showing all plans.',
        showingFor: 'Showing plans for:',
        onlyMine: 'Show only mine',
        seeAll: 'See all plans',
        accountType: 'Account type',
        period: 'Billing period',
        discounts: 'Plans are billed every 3 months (5% off), every 6 months (10% off) or yearly (15% off). Teacher and Center plans: yearly only for now, 10% off.',
        addonTitle: 'Add-on for teachers and centers',
        addonNote: 'The exam-marking assistant can make mistakes, for example when it reads handwriting. Marks it suggests are not final until the teacher has checked and approved them.',
        refund: 'Subscriptions are non-refundable (except where required by law or by the payment provider\u2019s policy) and can be set not to renew at any time. See the',
        terms: 'Terms of Service',
        refundPolicy: 'Refund Policy',
        and: 'and',
        mostComplete: 'Most complete',
        free: 'Free',
        notSet: 'prices for this plan are not set yet. Yearly only for now.',
        billed: (m, d, list, per) => `Billed every ${m} months. ${d}% off the list price (${list}${per ? ' ' + per : ''} per month x ${m}).`,
        minimum: (n, y, combined) => `Minimum ${n} students: ${y} per year.${combined ? ' One combined charge to the center.' : ''}`,
        minimumNoYear: (n, y, combined) => `Minimum ${n} students. Yearly: ${y} per year.${combined ? ' One combined charge to the center.' : ''}`,
    },
    ar: {
        title: 'الخطط والأسعار',
        sub: 'الأسعار بالدولار الأمريكي. الدفع غير متاح بعد، ولا يمكن شراء أي شيء حاليًا.',
        allPlans: 'تُعرض كل الخطط.',
        showingFor: 'تُعرض خطط:',
        onlyMine: 'اعرض خططي فقط',
        seeAll: 'اطّلع على جميع الخطط',
        accountType: 'نوع الحساب',
        period: 'مدة الدفع',
        discounts: 'تُحسب الخطط كل 3 أشهر (خصم 5%)، أو كل 6 أشهر (خصم 10%)، أو سنويًا (خصم 15%). خطط المعلم والمركز: سنوي فقط حاليًا، بخصم 10%.',
        addonTitle: 'إضافة للمعلمين والمراكز',
        addonNote: 'قد يخطئ مساعد تصحيح الامتحانات، مثلًا عند قراءة خط اليد. والدرجات التي يقترحها ليست نهائية حتى يراجعها المعلم ويعتمدها.',
        refund: 'الاشتراكات غير قابلة للاسترداد (إلا إذا كان القانون أو سياسة مزود الدفع تفرض غير ذلك)، ويمكنك إيقاف التجديد في أي وقت. اطّلع على',
        terms: 'شروط الخدمة',
        refundPolicy: 'سياسة الاسترجاع',
        and: 'و',
        mostComplete: 'الأكمل',
        free: 'مجاني',
        notSet: 'أسعار هذه الخطة لم تُحدد بعد. الخطة السنوية فقط متاحة حاليًا.',
        billed: (m, d, list, per) => `تُحسب كل ${m} أشهر. خصم ${d}% من سعر القائمة (${list}${per ? ' ' + per : ''} في الشهر × ${m}).`,
        minimum: (n, y, combined) => `الحد الأدنى ${n} طالبًا: ${y} في السنة.${combined ? ' دفعة واحدة على المركز.' : ''}`,
        minimumNoYear: (n, y, combined) => `الحد الأدنى ${n} طالبًا. سنوي: ${y} في السنة.${combined ? ' دفعة واحدة على المركز.' : ''}`,
    },
    es: {
        title: 'Planes y precios',
        sub: 'Precios en dólares estadounidenses. Los pagos aún no están abiertos, así que ahora no se puede comprar nada.',
        allPlans: 'Mostrando todos los planes.',
        showingFor: 'Mostrando planes para:',
        onlyMine: 'Mostrar solo los míos',
        seeAll: 'Ver todos los planes',
        accountType: 'Tipo de cuenta',
        period: 'Periodo de facturación',
        discounts: 'Los planes se facturan cada 3 meses (5% de descuento), cada 6 meses (10%) o al año (15%). Planes de docente y centro: solo anual por ahora, 10% de descuento.',
        addonTitle: 'Complemento para docentes y centros',
        addonNote: 'El asistente de corrección puede equivocarse, por ejemplo al leer la letra escrita. Las notas que sugiere no son definitivas hasta que el docente las revisa y las aprueba.',
        refund: 'Las suscripciones no son reembolsables (salvo cuando lo exija la ley o la política del proveedor de pagos) y se puede desactivar la renovación en cualquier momento. Consulta los',
        terms: 'Términos del servicio',
        refundPolicy: 'Política de reembolso',
        and: 'y',
        mostComplete: 'El más completo',
        free: 'Gratis',
        notSet: 'los precios de este plan aún no están definidos. Solo anual por ahora.',
        billed: (m, d, list, per) => `Se factura cada ${m} meses. ${d}% menos que el precio de lista (${list}${per ? ' ' + per : ''} al mes × ${m}).`,
        minimum: (n, y, combined) => `Mínimo ${n} estudiantes: ${y} al año.${combined ? ' Un solo cargo al centro.' : ''}`,
        minimumNoYear: (n, y, combined) => `Mínimo ${n} estudiantes. Anual: ${y} al año.${combined ? ' Un solo cargo al centro.' : ''}`,
    },
};

const fmt = (c) => '$' + (c % 100 === 0 ? String(c / 100) : (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const fmt2 = (c) => '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const total = (cents, months, disc) => Math.round((cents * months * (100 - disc)) / 100);

function Card({ p, period, lang }) {
    const t = T[lang] || T.en;
    const table = p.group ? DISCOUNT_GROUP : DISCOUNT_INDIVIDUAL;
    const free = p.cents === 0;
    const offered = free || table[period.key] !== undefined;
    const disc = free ? 0 : (table[period.key] || 0);
    const price = total(p.cents, period.months, disc);
    const yearMin = p.min ? total(p.cents * p.min, 12, DISCOUNT_GROUP.y) : 0;
    const per = p.per ? (p.per[lang] || p.per.en) : '';
    const note = p.note ? (p.note[lang] || p.note.en) : '';
    const items = (p.items && (p.items[lang] || p.items.en)) || [];
    return (
        <section className={`samir-card rounded-2xl p-4 mb-3 ${p.best ? 'ring-2 ring-amber-300/70' : ''}`}>
            <div className="flex items-baseline justify-between gap-2">
                <h2 className="text-amber-300 font-bold text-lg" dir="ltr">{p.name}</h2>
                {p.best && <span className="text-xs text-amber-200">{t.mostComplete}</span>}
            </div>
            {offered ? (
                <p style={{ color: '#fff' }} className="text-3xl font-extrabold mt-1">
                    {free ? t.free : (p.min ? fmt2(price) : fmt(price))}
                    {!free && <span className="text-sm font-normal text-white/60"> {per ? per + ' ' : ''}/ {period.unit[lang] || period.unit.en}</span>}
                </p>
            ) : (
                <p className="text-sm text-amber-300 mt-2">{period[lang] || period.en} {t.notSet}</p>
            )}
            {offered && disc > 0 && <p className="text-xs text-emerald-300 mt-1">{t.billed(period.months, disc, p.min ? fmt2(p.cents) : fmt(p.cents), per)}</p>}
            {note && <p className="text-sm text-white/80 mt-2">{note}</p>}
            {p.min && offered && <p className="text-sm text-white/80 mt-2">{t.minimum(p.min, fmt2(yearMin), p.combined)}</p>}
            {p.min && !offered && <p className="text-sm text-white/80 mt-2">{t.minimumNoYear(p.min, fmt2(yearMin), p.combined)}</p>}
            <ul className="space-y-1 text-sm text-white/85 list-disc ps-5 mt-2">{items.map((x) => <li key={x}>{x}</li>)}</ul>
        </section>
    );
}

export default function Pricing({ accountType = 'student', setMode, lang = 'en' }) {
    const t = T[lang] || T.en;
    const [pk, setPk] = useState('y');
    const [all, setAll] = useState(false);
    const base = [...PLANS, TEACHER_PLAN, CENTER_SEATS];
    const plans = all ? base : base.filter((p) => SHOW[accountType]?.includes(p.key));
    const teacher = isTeacherSide(accountType);
    const period = PERIODS.find((x) => x.key === pk);
    const typeName = lang === 'ar' ? TYPES[accountType]?.ar : lang === 'es' ? (TYPES[accountType]?.es || TYPES[accountType]?.en) : TYPES[accountType]?.en;
    return (
        <div className="max-w-2xl mx-auto w-full pb-10" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
            <h1 className="text-2xl font-extrabold text-white mb-1">{t.title}</h1>
            <p className="text-xs text-white/50 mb-2">{t.sub}</p>
            <p className="text-sm text-white/80 mb-4">
                {all ? t.allPlans : <>{t.showingFor} <b>{typeName}</b>.</>}{' '}
                <button type="button" onClick={() => setAll(!all)} className="text-amber-300 underline">{all ? t.onlyMine : t.seeAll}</button>
                {setMode && <>{' '}<button type="button" onClick={() => setMode('account')} className="text-amber-300 underline">{t.accountType}</button></>}
            </p>
            <div className="grid grid-cols-3 gap-2 mb-2" role="group" aria-label={t.period}>
                {PERIODS.map((x) => (
                    <button type="button" key={x.key} onClick={() => setPk(x.key)} aria-pressed={pk === x.key}
                        className={`rounded-xl py-3 text-xs font-semibold ${pk === x.key ? 'samir-btn-gold' : 'samir-card text-white/85'}`}>{x[lang] || x.en}</button>
                ))}
            </div>
            <p className="text-xs text-white/60 mb-3">{t.discounts}</p>
            {plans.map((p) => <Card key={p.name} p={p} period={period} lang={lang} />)}
            {(teacher || all) && (
                <>
                    <h2 className="text-white font-bold mt-5 mb-2">{t.addonTitle}</h2>
                    <Card p={ADDON} period={period} lang={lang} />
                    <p className="text-xs text-white/60 mt-2 leading-relaxed">{t.addonNote}</p>
                </>
            )}
            <p className="text-xs text-white/60 mt-4">{t.refund}{' '}
                {setMode ? <><button type="button" onClick={() => { setMode('terms'); window.scrollTo(0, 0); }} className="text-amber-300 underline">{t.terms}</button> {t.and} <button type="button" onClick={() => { setMode('refund'); window.scrollTo(0, 0); }} className="text-amber-300 underline">{t.refundPolicy}</button></> : t.terms}.</p>
        </div>
    );
}
