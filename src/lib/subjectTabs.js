// Books are grouped into tabs by subject.
// The subject is guessed from the book's name when the book is added, and the student can
// change it afterwards; the choice is stored on the book itself so it never gets re-guessed.
//
// The four tab names live here and nowhere else: renaming a tab is a one-line change below.
export const SUBJECTS = [
    { id: 'maths', ar: 'رياضيات', en: 'Maths', es: 'Matemáticas', words: /رياض|حساب|جبر|هندسة|إحصاء|احصاء|تفاضل|تكامل|math|algebra|geometry|calculus/i },
    { id: 'science', ar: 'علوم', en: 'Science', es: 'Ciencias', words: /فيزياء|فيزيا|كيمياء|كيميا|أحياء|احياء|علوم|physics|chemistry|biology|science/i },
    { id: 'languages', ar: 'لغات', en: 'Languages', es: 'Idiomas', words: /عربي|عربى|لغة عربية|نحو|بلاغة|أدب|ادب|إنجليزي|انجليزي|فرنساوي|فرنسي|ألماني|الماني|arabic|english|french|german|language/i },
    { id: 'other', ar: 'أخرى', en: 'Other', es: 'Otros', words: /$^/ },
];

export const guessSubject = (name) => {
    const s = SUBJECTS.find((x) => x.words.test(String(name || '')));
    return s ? s.id : 'other';
};

// One label per language: 'ar' | 'en' | 'es'. Nothing falls back to English inside an Arabic screen.
export const subjectLabel = (id, lang) => {
    const s = SUBJECTS.find((x) => x.id === id) || SUBJECTS[SUBJECTS.length - 1];
    if (lang === 'ar') return s.ar;
    if (lang === 'es') return s.es;
    return s.en;
};

// The tabs shown above the list: "All" plus all four subjects, always, in the fixed order above.
// A visitor with no books yet must still see the tabs (with (0)), not an empty strip.
export const subjectTabsFor = (_books) => SUBJECTS.map((s) => s.id);
