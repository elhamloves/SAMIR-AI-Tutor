import React from 'react';

// About screen text in the three interface languages. The email address and the
// product name stay as they are.
const ABOUT_TEXT = {
    en: {
        title: 'About Us',
        intro: 'Samir helps students learn with guided chats, quizzes, and progress tracking.',
        contact: 'Contact Us',
        email: 'Email: support@samir.ai',
        copyright: 'Copyright',
        rights: (year) => `© ${year} Samir. All rights reserved.`,
    },
    ar: {
        title: 'عنّا',
        intro: 'يساعد سمير الطلاب على التعلّم من خلال محادثات موجّهة واختبارات ومتابعة للتقدم.',
        contact: 'تواصل معنا',
        email: 'البريد الإلكتروني: support@samir.ai',
        copyright: 'حقوق النشر',
        rights: (year) => `© ${year} Samir. كل الحقوق محفوظة.`,
    },
    es: {
        title: 'Acerca de',
        intro: 'Samir ayuda a los estudiantes a aprender con chats guiados, cuestionarios y seguimiento del progreso.',
        contact: 'Contacto',
        email: 'Correo: support@samir.ai',
        copyright: 'Derechos de autor',
        rights: (year) => `© ${year} Samir. Todos los derechos reservados.`,
    },
};

const AboutMode = ({ lang = 'en' }) => {
    const A = ABOUT_TEXT[lang] || ABOUT_TEXT.en;
    return (
        <div className="space-y-4 rounded-2xl p-6 shadow-[0_8px_32px_rgba(0,0,0,0.3)]" style={{ background: 'rgba(30, 41, 59, 0.5)' }}>
            <h2 className="text-2xl font-bold heading-glow">{A.title}</h2>
            <p className="text-[#94a3b8]">{A.intro}</p>
            <h3 className="text-xl font-semibold heading-glow">{A.contact}</h3>
            <p className="text-[#94a3b8]">{A.email}</p>
            <h3 className="text-xl font-semibold heading-glow">{A.copyright}</h3>
            <p className="text-[#94a3b8]">{A.rights(new Date().getFullYear())}</p>
        </div>
    );
};

export default AboutMode;
