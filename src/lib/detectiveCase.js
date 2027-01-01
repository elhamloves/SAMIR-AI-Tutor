// Detective cases are cut from the student's own book. Every quote a puzzle shows is a real
// stretch of text from a real page, and every answer names the page it came from, so the
// student can open the book and check it. Nothing here asks a model, so a case costs no
// AI calls and cannot invent a fact.
import { normalizeArabic } from './pageTextSearch';

export const DET_TEXT = {
    en: {
        screenTitle: 'Detective',
        screenTag: 'Solve cases from your book',
        intro: 'Every case is built from the pages of your own book. Read the clue, pick the answer, and see the exact page it came from.',
        bookLabel: 'Your book',
        pagesRead: (read, total) => total ? `Pages ready: ${read} of ${total}` : '',
        start: 'Start a case',
        newCase: 'New case',
        again: 'Play again',
        building: 'Building a case from your book...',
        noBook: 'Open one of your books first. A case is made from the book you are reading.',
        openBook: 'Choose a book',
        uploadBook: 'Upload a book',
        tooSmall: 'This book has too little text to build a case. Open a book with more pages.',
        buildFailed: 'I could not build a case from this book. Try another book with more text.',
        of: 'of',
        caseWord: 'Case',
        next: 'Next puzzle',
        finish: 'Finish the case',
        correct: 'Right',
        wrong: 'Not quite',
        answerPage: (p) => `Page ${p}`,
        whyPage: (p) => `This is on page ${p}.`,
        whyWrong: (p) => `This sentence is not in your book. The real one is on page ${p}:`,
        whyTerm: (p) => `The definition in your book is on page ${p}.`,
        done: 'Case closed',
        score: (right, total) => `${right} of ${total} right`,
        scorePerfect: 'Perfect case.',
        scoreGood: 'Good work. Read the pages you missed and try a new case.',
        quoteIntro: 'Which page is this from?',
        wrongIntro: 'Three of these sentences are from your book. Which one is not?',
        termIntro: (term) => `Which definition belongs to "${term}"?`,
        pickOne: 'Pick one answer.',
        tryOther: 'Open another book',
    },
    ar: {
        screenTitle: 'المحقق',
        screenTag: 'حلّ قضايا من كتابك',
        intro: 'كل قضية مبنية على صفحات كتابك أنت. اقرأ الدليل، واختر الإجابة، واطّلع على الصفحة التي جاء منها الجواب بالضبط.',
        bookLabel: 'كتابك',
        pagesRead: (read, total) => total ? `الصفحات الجاهزة: ${read} من ${total}` : '',
        start: 'ابدأ قضية',
        newCase: 'قضية جديدة',
        again: 'العب مرة أخرى',
        building: 'أُجهّز القضية من كتابك...',
        noBook: 'افتح كتابًا من كتبك أولًا. تُبنى القضية من الكتاب الذي تقرأه.',
        openBook: 'اختر كتابًا',
        uploadBook: 'ارفع كتاب',
        tooSmall: 'نص هذا الكتاب قليل جدًا لإنشاء قضية منه. افتح كتابًا يحتوي على صفحات أكثر.',
        buildFailed: 'تعذّر إنشاء قضية من هذا الكتاب. جرّب كتابًا آخر يحتوي على نص أكثر.',
        of: 'من',
        caseWord: 'قضية',
        next: 'الدليل التالي',
        finish: 'أنهِ القضية',
        correct: 'صح',
        wrong: 'إجابة غير صحيحة',
        answerPage: (p) => `صفحة ${p}`,
        whyPage: (p) => `هذا الكلام في صفحة ${p}.`,
        whyWrong: (p) => `هذه الجملة ليست في كتابك. أصلها في صفحة ${p}:`,
        whyTerm: (p) => `التعريف في كتابك موجود في صفحة ${p}.`,
        done: 'أُغلقت القضية',
        score: (right, total) => `${right} من ${total} صح`,
        scorePerfect: 'قضية كاملة صح.',
        scoreGood: 'أداء جيد. اقرأ الصفحات التي أخطأت فيها وجرّب قضية جديدة.',
        quoteIntro: 'من أي صفحة هذا الاقتباس؟',
        wrongIntro: 'ثلاث جمل من هذه في كتابك. أيّها غير موجود؟',
        termIntro: (term) => `أي تعريف يخص «${term}»؟`,
        pickOne: 'اختر إجابة واحدة.',
        tryOther: 'افتح كتابًا آخر',
    },
    es: {
        screenTitle: 'Detective',
        screenTag: 'Resuelve casos de tu libro',
        intro: 'Cada caso se construye con las páginas de tu propio libro. Lee la pista, elige la respuesta y mira la página exacta de donde sale.',
        bookLabel: 'Tu libro',
        pagesRead: (read, total) => total ? `Páginas listas: ${read} de ${total}` : '',
        start: 'Empezar un caso',
        newCase: 'Caso nuevo',
        again: 'Jugar otra vez',
        building: 'Preparando un caso de tu libro...',
        noBook: 'Abre primero uno de tus libros. El caso se hace del libro que estás leyendo.',
        openBook: 'Elegir un libro',
        uploadBook: 'Subir un libro',
        tooSmall: 'Este libro tiene muy poco texto para un caso. Abre un libro con más páginas.',
        buildFailed: 'No pude crear un caso de este libro. Prueba otro libro con más texto.',
        of: 'de',
        caseWord: 'Caso',
        next: 'Siguiente pista',
        finish: 'Terminar el caso',
        correct: 'Correcto',
        wrong: 'Casi',
        answerPage: (p) => `Página ${p}`,
        whyPage: (p) => `Esto está en la página ${p}.`,
        whyWrong: (p) => `Esta frase no está en tu libro. La verdadera está en la página ${p}:`,
        whyTerm: (p) => `La definición de tu libro está en la página ${p}.`,
        done: 'Caso cerrado',
        score: (right, total) => `${right} de ${total} bien`,
        scorePerfect: 'Caso perfecto.',
        scoreGood: 'Buen trabajo. Lee las páginas que fallaste y prueba un caso nuevo.',
        quoteIntro: '¿De qué página es esto?',
        wrongIntro: 'Tres de estas frases son de tu libro. ¿Cuál no está?',
        termIntro: (term) => `¿Qué definición corresponde a "${term}"?`,
        pickOne: 'Elige una respuesta.',
        tryOther: 'Abrir otro libro',
    },
};

export function detText(lang) {
    return DET_TEXT[lang] || DET_TEXT.en;
}

// The book text the app already trusts, page by page. Pages the app knows it could not read
// are skipped: a puzzle must never quote a page that came through as garbage.
export function parseBookPages(bookText) {
    const text = String(bookText || '');
    const parts = text.split(/(?=--- Page \d+)/g);
    const pages = [];
    for (const part of parts) {
        const m = part.match(/--- Page (\d+)([^-]*)---/);
        if (!m) continue;
        const page = Number(m[1]);
        if (!Number.isFinite(page) || page <= 0) continue;
        if (/unreliable|unreadable/i.test(m[2] || '')) continue;
        let body = part
            .replace(/--- Page \d+[^-]*---/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        // A printed page number is navigation, not the lesson. Left in, a clue would hand the
        // student the answer inside the quote itself.
        body = body
            .replace(/^(?:صفحة|صفحه|page|página|pagina)\s*\d+\s*/i, '')
            .replace(/\s*(?:صفحة|صفحه|page|página|pagina)\s*\d+$/i, '')
            .trim();
        if (body.length < 80) continue;
        pages.push({ page, text: body });
    }
    return pages.sort((a, b) => a.page - b.page);
}

function mulberry32(seed) {
    let a = seed >>> 0;
    return function rng() {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function shuffle(list, rng) {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i -= 1) {
        const j = Math.floor(rng() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

function lettersRatio(s) {
    const letters = (String(s).match(/[\p{L}]/gu) || []).length;
    const total = String(s).replace(/\s+/g, '').length || 1;
    return letters / total;
}

function wordList(text) {
    return normalizeArabic(text).split(' ').filter(Boolean);
}

// A quote the student can actually hunt for: whole sentences, in the book's own order, short
// enough to read in a glance, with real words in it (not a table of numbers or a run of symbols).
// Only a stretch that is literally in the page text is allowed through.
function bestQuoteInPage(pageText, freq, rng) {
    // A decimal point inside a number is not the end of a sentence: 9.8 must not become "9.".
    const DOT = '\u0001';
    const guarded = pageText.replace(/(\d)\.(\d)/g, `$1${DOT}$2`);
    const units = [];
    const re = /[^.!?؟]+[.!?؟]*/g;
    let m;
    while ((m = re.exec(guarded))) {
        const text = m[0].trim().split(DOT).join('.');
        if (text) units.push(text);
    }
    if (!units.length) return null;
    let best = null;
    for (let i = 0; i < units.length; i += 1) {
        for (let n = 1; n <= 3 && i + n <= units.length; n += 1) {
            const quote = units.slice(i, i + n).join(' ');
            if (quote.length < 55 || quote.length > 150) continue;
            if (!pageText.includes(quote)) continue; // must be a real stretch of the page
            if (lettersRatio(quote) < 0.68) continue;
            if ((quote.match(/\d/g) || []).length > 8) continue;
            if (/[|_=]{2,}/.test(quote)) continue;
            const words = quote.split(/\s+/);
            if (words.length < 6) continue;
            const ws = normalizeArabic(quote).split(' ').filter((w) => w.length > 3);
            if (ws.length < 4) continue;
            let score = 0;
            for (const w of ws) score += 1 / Math.max(1, freq.get(w) || 1);
            score += Math.min(1, (quote.length - 55) / 95) * 0.6; // a fuller clue reads better
            if (/\d/.test(quote)) score += 0.25;
            score += rng() * 0.05; // a little spread, so two cases are not identical
            if (!best || score > best.score) best = { quote, score };
        }
    }
    if (best) return best;

    // Some scanned pages lose their punctuation altogether. A stretch of words is still a real
    // quote from that page, so a case can be built from those pages too.
    const words = pageText.split(/\s+/).filter(Boolean);
    const span = Math.min(18, Math.max(9, Math.floor(words.length / 3)));
    for (let i = 0; i + span <= words.length; i += 1) {
        const quote = words.slice(i, i + span).join(' ');
        if (quote.length < 55 || quote.length > 150) continue;
        if (!pageText.includes(quote)) continue;
        if (lettersRatio(quote) < 0.68) continue;
        if ((quote.match(/\d/g) || []).length > 8) continue;
        const ws = normalizeArabic(quote).split(' ').filter((w) => w.length > 3);
        if (ws.length < 4) continue;
        let score = 0;
        for (const w of ws) score += 1 / Math.max(1, freq.get(w) || 1);
        score += rng() * 0.05;
        if (!best || score > best.score) best = { quote, score };
    }
    return best;
}

function findDefinitions(pages) {
    const defs = [];
    const arPattern = /^(.{4,45}?)\s(?:هو|هي|هم)\s(.{25,160})$/;
    const arKnown = /^(.{4,45}?)\s(?:يعرف|تعرف|تعريف|يُعرف|تُعرف)\s(.{20,160})$/;
    const enPattern = /^([A-Za-z][\w\s'’-]{3,40}?)\s(?:is|are|refers to|means)\s(.{20,160})$/;
    const colonPattern = /^([^:：]{4,40})[:：]\s(.{25,160})$/;
    for (const pg of pages) {
        // No lookbehind here: an older phone browser must still be able to build a case.
        const chunks = pg.text.match(/[^.!?؟]{20,220}[.!?؟]?/g) || [pg.text];
        for (const raw of chunks) {
            const s = String(raw || '').trim().replace(/\s+/g, ' ');
            if (s.length < 40 || s.length > 200) continue;
            if (lettersRatio(s) < 0.6) continue;
            const m = s.match(arPattern) || s.match(arKnown) || s.match(enPattern) || s.match(colonPattern);
            if (!m) continue;
            const term = m[1].replace(/^[«"'(\[]+|[»"')\]]+$/g, '').trim();
            if (term.length < 3 || term.length > 40) continue;
            if (term.split(' ').length > 5) continue;
            if (normalizeArabic(term).length < 3) continue;
            defs.push({ term, definition: s.slice(0, 170), page: pg.page });
        }
    }
    // One definition per term, and never two options that are the same sentence.
    const seenTerm = new Set();
    const out = [];
    for (const d of defs) {
        const key = normalizeArabic(d.term);
        if (seenTerm.has(key)) continue;
        seenTerm.add(key);
        out.push(d);
    }
    return out;
}

function falsify(quote, otherWords, wholeBookNorm) {
    const variants = [];
    const numMatch = quote.match(/\d+/);
    if (numMatch) {
        const n = Number(numMatch[0]);
        const changed = String(n >= 10 ? n + 7 : n + 3);
        variants.push(quote.replace(numMatch[0], changed));
    }
    const words = quote.split(/\s+/);
    const candidates = words
        .map((w, i) => ({ w, i }))
        .filter(({ w }) => w.length > 4 && /^[\p{L}]+$/u.test(w));
    for (const { w, i } of shuffle(candidates, mulberry32(7)).slice(0, 6)) {
        const replacement = otherWords.find((x) => x.length > 3 && normalizeArabic(x) !== normalizeArabic(w));
        if (!replacement) continue;
        const copy = [...words];
        copy[i] = replacement;
        variants.push(copy.join(' '));
    }
    for (const v of variants) {
        if (v === quote) continue;
        if (wholeBookNorm.includes(normalizeArabic(v))) continue; // it must not be in the book
        if (lettersRatio(v) < 0.6) continue;
        return v;
    }
    return null;
}

// Builds one case: a handful of short puzzles, each with its own page and its own answer.
export function buildCase({ bookText, seed = Date.now(), count = 5, lang = 'en' } = {}) {
    const T = detText(lang);
    const pages = parseBookPages(bookText);
    if (pages.length < 2) return { error: 'too-small' };

    const rng = mulberry32(seed);
    const freq = new Map();
    for (const pg of pages) for (const w of wordList(pg.text)) freq.set(w, (freq.get(w) || 0) + 1);
    const wholeBookNorm = normalizeArabic(pages.map((p) => p.text).join(' '));
    const otherWords = [...freq.entries()]
        .filter(([w, n]) => w.length > 4 && n >= 1 && n <= 6)
        .map(([w]) => w);

    // One strong clue per page. A quote that also appears on another page cannot have one right
    // answer, so those are dropped.
    const candidates = [];
    for (const pg of pages) {
        const q = bestQuoteInPage(pg.text, freq, rng);
        if (!q) continue;
        const norm = normalizeArabic(q.quote);
        const occurrences = pages.filter((p) => normalizeArabic(p.text).includes(norm)).length;
        if (occurrences !== 1) continue;
        candidates.push({ page: pg.page, quote: q.quote, score: q.score });
    }
    if (candidates.length < 2) return { error: 'too-small' };

    const ranked = [...candidates].sort((a, b) => b.score - a.score);
    const allPageNumbers = pages.map((p) => p.page);
    const definitions = findDefinitions(pages);

    const usedPages = new Set();
    const usedTerms = new Set();
    const puzzles = [];

    const pageOptions = (correct) => {
        const near = allPageNumbers.filter((p) => p !== correct);
        const close = near.filter((p) => Math.abs(p - correct) <= Math.max(12, Math.round(allPageNumbers.length / 4)));
        const pickFrom = close.length >= 3 ? close : near;
        const others = shuffle(pickFrom, rng).slice(0, 3);
        return shuffle([correct, ...others], rng).map(String);
    };

    const nextCandidate = () => ranked.find((c) => !usedPages.has(c.page)) || null;

    const makeQuote = (cand) => {
        const options = pageOptions(cand.page);
        puzzles.push({
            kind: 'quote',
            title: lang === 'ar' ? 'دور على الصفحة' : lang === 'es' ? 'Busca la página' : 'Find the page',
            question: T.quoteIntro,
            quote: cand.quote,
            options,
            answerIndex: options.findIndex((o) => Number(o) === cand.page),
            answerPage: cand.page,
            page: cand.page,
            why: T.whyPage(cand.page),
        });
        usedPages.add(cand.page);
    };

    const makeWrong = (cand) => {
        const others = ranked.filter((r) => r.page !== cand.page);
        if (others.length < 3) return false;
        const realThree = shuffle(others, rng).slice(0, 3);
        const fake = falsify(cand.quote, otherWords, wholeBookNorm);
        if (!fake) return false;
        const options = shuffle([fake, ...realThree.map((r) => r.quote)], rng);
        puzzles.push({
            kind: 'wrong',
            title: lang === 'ar' ? 'حدّد الجملة الخاطئة' : lang === 'es' ? 'Encuentra la frase falsa' : 'Spot the wrong sentence',
            question: T.wrongIntro,
            options,
            answerIndex: options.indexOf(fake),
            page: cand.page,
            quote: cand.quote,
            why: T.whyWrong(cand.page),
        });
        usedPages.add(cand.page);
        return true;
    };

    const makeTerm = () => {
        const def = definitions.find((d) => !usedPages.has(d.page) && !usedTerms.has(normalizeArabic(d.term)));
        if (!def) return false;
        const others = definitions.filter((d) => d.definition !== def.definition && normalizeArabic(d.term) !== normalizeArabic(def.term));
        if (others.length < 2) return false;
        const wrongDefs = shuffle(others, rng).slice(0, 2);
        const options = shuffle([def.definition, ...wrongDefs.map((d) => d.definition)], rng);
        puzzles.push({
            kind: 'term',
            title: lang === 'ar' ? 'طابق المصطلح' : lang === 'es' ? 'Une el término' : 'Match the term',
            question: T.termIntro(def.term),
            options,
            answerIndex: options.indexOf(def.definition),
            page: def.page,
            quote: def.definition,
            why: T.whyTerm(def.page),
        });
        usedPages.add(def.page);
        usedTerms.add(normalizeArabic(def.term));
        return true;
    };

    // A mix, so a case is not five copies of the same puzzle.
    const plan = ['quote', 'wrong', 'term', 'quote', 'wrong', 'term', 'quote', 'wrong'];
    for (const kind of plan) {
        if (puzzles.length >= count) break;
        let made = false;
        if (kind === 'quote') {
            const cand = nextCandidate();
            if (cand) { makeQuote(cand); made = true; }
        } else if (kind === 'wrong') {
            const cand = nextCandidate();
            if (cand) made = makeWrong(cand);
        } else {
            made = makeTerm();
        }
        if (!made && kind !== 'quote') {
            const cand = nextCandidate();
            if (cand) makeQuote(cand);
        }
    }
    // Still short: use whatever pages are left.
    while (puzzles.length < count) {
        const cand = nextCandidate();
        if (!cand) break;
        makeQuote(cand);
    }

    if (!puzzles.length) return { error: 'too-small' };
    const titled = puzzles.slice(0, count).map((p, i) => ({ ...p, number: i + 1 }));
    return { puzzles: titled, pageCount: pages.length };
}
