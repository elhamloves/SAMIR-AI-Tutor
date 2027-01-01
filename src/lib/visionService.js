// Looks at page images with a vision model, only when a question needs it.
// Text questions never come here. Hard cap: MAX_VISION_PAGES pages per question.
import { supabase } from './supabaseClient';
import SAMIR_DEVICE_ID from './deviceId';

export const MAX_VISION_PAGES = 3;
const MAX_EDGE = 1400; // px, keeps each image small (about 150-300 KB as JPEG)

const PICTURE_WORDS = /(\bimage|\bimages|\bpicture|\bpictures|\bphoto|\bphotos|\bfigure|\bdiagram|\bchart|\bgraph|\bdrawing|\blogo|\billustrat|\bscreenshot|\bequation|\bformula|\btable|\bwhat does (it|the page) look|\bshow me|صور|صوره|الصور|رسم|شكل|اشكال|أشكال|مخطط|شعار|لوجو|فوتو|بيان|جدول|معادل|معادلة|مسأل|مسئل|تفاضل|تكامل)/i;
const PAGE_REF = /(?:\bpages?\b|\bp\.|صفح[ةه]|ص)\s*(\d{1,4})(?:\s*(?:-|to|الى|إلى|و)\s*(\d{1,4}))?/gi;
// Asking for a copy of the page is asking for the picture: the words of a photographed page
// never come through the text reader, so «انسخ الصفحة» must open the picture path on its own.
const TRANSFER_VERB = /(انسخ|انقل|اكتب|اكتبى|اكتبي|اكتبلى|اكتبلي|فرغ|فرّغ|استخرج|نسخ|نقل|تفريغ|كتابه|كتابة|transcribe|copy out|extract)/i;

export const wantsImages = (q) => PICTURE_WORDS.test(q || '') || /(?:\bpages?\b|صفح[ةه])\s*\d/i.test(q || '');

// A page number alone is not a reason to pay for a picture: the page's own text answers it.
// Only a question about a picture, a figure or an equation goes to the paid path up front.
export const wantsPicture = (q) => PICTURE_WORDS.test(q || '') || TRANSFER_VERB.test(q || '');

export const pagesFromQuestion = (q) => {
    const out = [];
    let m; PAGE_REF.lastIndex = 0;
    while ((m = PAGE_REF.exec(q || '')) !== null) {
        const a = parseInt(m[1], 10), b = m[2] ? parseInt(m[2], 10) : a;
        for (let p = Math.min(a, b); p <= Math.max(a, b) && out.length < 50; p++) out.push(p);
    }
    return [...new Set(out)];
};

// A model saying the information is not there: only then is a picture worth paying for.
const NOT_FOUND = /(غير موجود|غير موجودة|مش موجود|مش موجودة|لا يوجد|لا توجد|لم أجد|لم اجد|لم أعثر|لم اعثر|مش لاقي|لا يمكن العثور|لا يحتوي|لا تحتوي|لا يتضمن|لا تتضمن|لم يذكر|لم تذكر|لم يرد ذكر|لا توجد معلومات|does not contain|doesn't contain|no information|not in the document|not (?:present|found|mentioned)|could not find|couldn't find|cannot find|can't find|no mention|not mentioned|not specified)/i;

export const looksLikeNotFound = (t) => NOT_FOUND.test(t || '');

const canvasToJpeg = (canvas) => canvas.toDataURL('image/jpeg', 0.8);

const imageFileToDataUrl = async (file) => {
    const bmp = await createImageBitmap(file);
    const s = Math.min(1, MAX_EDGE / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(32, Math.round(bmp.width * s)); c.height = Math.max(32, Math.round(bmp.height * s));
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return canvasToJpeg(c);
};

// Returns { images: [dataUrl], pages: [n] } for a PDF or image file.
export const renderForQuestion = async (file, question, loadPdfJs, workerUrl, opts = {}) => {
    if (file.type && file.type.startsWith('image/')) {
        return { images: [await imageFileToDataUrl(file)], pages: [1] };
    }
    const pdfjs = await loadPdfJs();
    // Other reader code may have left a one-time (already released) worker address on the shared library: reset it.
    if (workerUrl) pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
    const buf = await file.arrayBuffer();
    const pdf = await pdfjs.getDocument({ data: buf }).promise;
    try {
        const total = pdf.numPages;
        // Pages chosen by the caller win: a file whose text cannot be read is read from its first pages.
        const preferred = (Array.isArray(opts) ? opts : (opts.pages || [])).filter((p) => p >= 1 && p <= total);
        let pages = preferred.length ? preferred : pagesFromQuestion(question).filter((p) => p >= 1 && p <= total);
        if (pages.length === 0) {
            // No page named: use the first pages that actually contain pictures (scan at most 12 pages).
            const OPS = pdfjs.OPS;
            const withImg = [];
            for (let p = 1; p <= Math.min(total, 12) && withImg.length < MAX_VISION_PAGES; p++) {
                const page = await pdf.getPage(p);
                // A page whose drawing list never arrives must not hang the whole answer.
                const ops = await Promise.race([page.getOperatorList(), new Promise((res) => setTimeout(() => res(null), 3000))]);
                if (ops && ops.fnArray && ops.fnArray.some((f) => f === OPS.paintImageXObject || f === OPS.paintInlineImageXObject || f === OPS.paintImageMaskXObject)) withImg.push(p);
            }
            pages = withImg.length ? withImg : [1];
        }
        pages = pages.slice(0, MAX_VISION_PAGES);
        const images = [];
        for (const p of pages) {
            const page = await pdf.getPage(p);
            const base = page.getViewport({ scale: 1 });
            const scale = Math.min(2, MAX_EDGE / Math.max(base.width, base.height));
            const vp = page.getViewport({ scale });
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(vp.width); canvas.height = Math.round(vp.height);
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
            await page.render({ canvasContext: ctx, viewport: vp }).promise;
            images.push(canvasToJpeg(canvas));
        }
        return { images, pages };
    } finally {
        try { await pdf.destroy(); } catch (_) { /* ignore */ }
    }
};

// One attempt only (no retries): a failure shows immediately.
// Asking for the page text is a transcription job, not a tutoring answer: it gets its own prompt.
const TRANSCRIBE_VERB = /(اكتب|اكتبلي|اكتبي|اكتبى|انقل|انسخ|استخرج|فرغ|فرّغ|transcribe|copy out|extract)/i;
const TEXT_NOUN = /(نص|النص|الصفحة|صفحة|الموجود|اللي في|كل الكلام|text|page)/i;
export const wantsTranscription = (q) => TRANSCRIBE_VERB.test(q || '') && TEXT_NOUN.test(q || '');

const transcribeSystem = (images, pages, fileName) =>
    `You are a careful copier. You are copying the text of ${images.length} page image(s) from the student's file "${fileName}" (page${pages.length > 1 ? 's' : ''} ${pages.join(', ')}). ` +
    `Copy the page exactly as printed, in reading order, and nothing else. ` +
    `RULE 1, before every other rule: copy every word and every character, including negation («لا»، «غير»، «مش»، «بلا») and question marks. Never delete, shorten or summarise a line, and never skip a line. ` +
    `RULE 2, and this is the whole job: this is a copy, not a rewrite. Never paraphrase, never modernise, never reword and never add a sentence that is not printed on the page. If a sentence reads oddly, or if it contains «لا يقل عن» or «لا يزيد عن»، copy it exactly as printed, with the «لا» where the page puts it. Nothing may be marked as a rewrite because nothing is rewritten. ` +
    `RULE 3: if a line has «يقل عن» or «يزيد عن» and you cannot tell whether «لا» was printed in it, do not guess and do not reword: copy the line as you read it and add «[راجع السطر: نفي غير واضح]» at its end. ` +
    `RULE 4: keep every term exactly as printed («المعكوس الجمعي»، «م.م.أ»، «جيجا بايت»، «سنتيمترًا»). ` +
    `RULE 5: write the number of each question in parentheses, like «(13)», at the start of that question, and put the printed question and its options first, each option on its own line with its printed letter (أ) (ب) (ج) (د) in front of it. ` +
    `RULE 6: copy equations and symbols exactly, and keep their direction as on the page: + − × ÷ = < > ≥ ≤. A fraction stays written as a fraction (1/4). ` +

    `If a symbol or a word is not clear, copy the part you can read and put «[غير واضح]» next to it instead of guessing. ` +
    `Do not solve, do not compute a result, and do not write an equals value that is not printed on the page. ` +
    `Do not add any introduction, comment, answer or explanation.`;

// Her rule, decided 31 Dec, in three cases. The photo upload stays open and Samir may search
// for the answer even when it is not in the uploaded book - but then the screen must say so,
// in the page's language, in its own notice, so a student cannot miss it and a teacher is not
// alarmed. A verdict with no source behind it is what marked Joudy's answer wrong.
export const BEYOND_MARK = '[[BEYOND_BOOK]]';

const GRADING_RULE = `ANSWER RULES, in three cases, and they outrank everything else here:
CASE 1 - the answer is grounded in the student's uploaded book or the teacher's file (the page images or the excerpts below): answer it, cite the page like (p. 12), and mark right or wrong as you normally would.
CASE 2 - the answer is NOT in that material: you may still reason and give your best answer, but it counts as beyond the book.
CASE 3 - you genuinely cannot tell: say plainly that you are not sure and do not guess either way.
Never mark an answer wrong only because it differs from what you would work out yourself. The uploaded material is the source of truth; your own working is not.

FORMAT, and it is not optional: the very first line of your reply is one token on its own, either [GROUNDED] or [BEYOND].
[GROUNDED] means the correct answer is written in the student's uploaded material and you are citing it.
[BEYOND] means it is not, so you are reasoning beyond what was uploaded.
Then a blank line, then the answer itself. Nothing before the token.`;

const tutorSystem = (images, pages, fileName, excerpts) => {
    const hasBook = Array.isArray(excerpts) && excerpts.length > 0;
    const bookBlock = hasBook
        ? `\n\nEXCERPTS FROM THE STUDENT'S OWN UPLOADED BOOK (this is the material you may cite; page numbers are given):\n` +
          excerpts.map((e) => `[Page ${e.page}] ${String(e.text || '').slice(0, 900)}`).join('\n\n')
        : `\n\nNo text from the student's uploaded book came through for this question, so the page image(s) are all you have.`;
    return `You are Samir, a friendly tutor. You are looking at ${images.length} page image(s) from the student's file "${fileName}" (page${pages.length > 1 ? 's' : ''} ${pages.join(', ')}). ` +
    `Answer the student's question from what you can actually see in the image(s) and in the excerpts. If something is unclear or not visible, say so. Do not invent details. ` +
    `When you use words from the page, quote them exactly as printed: keep every word, and never drop negation such as «لا» or «غير» (if the page says «يجب أن لا يقل عن 180»، your answer must keep the «لا»). ` +
    `Never rename a term: keep «المعكوس الجمعي»، «م.م.أ»، «جيجا بايت» exactly as printed. ` +
    `Keep every symbol in the direction printed on the page: < > ≥ ≤ stay as they are. ` +
    `Write a question's number in parentheses, like «(13)»، and never treat it as a result or an equals value. ` +
    GRADING_RULE + bookBlock + ` ` +
    `Reply in the same language as the question: Modern Standard Arabic when the question is Arabic, never a dialect. Keep it short and clear.`;
};

export const splitBeyond = (text) => {
    const raw = String(text || '');
    const m = raw.match(/^\s*\[\s*(GROUNDED|BEYOND)\s*\]/i);
    if (m) {
        return { text: raw.slice(m[0].length).replace(/^[\s:—-]+/, '').trim(), beyond: m[1].toUpperCase() === 'BEYOND' };
    }
    // No token: the model did not say where the answer came from, so the honest reading is that it
    // may have gone beyond the book. A stray trailing marker from an older reply still counts.
    const beyond = raw.includes(BEYOND_MARK) || !/\[\s*GROUNDED\s*\]/i.test(raw);
    return { text: raw.split(BEYOND_MARK).join('').trim(), beyond };
};

// A second, separate call whose only job is the numbers. The photo reader once wrote
// «3x = 15, so x = 3» and called the answer correct; a verdict built on that must not be shown.
// It runs only when the answer actually contains an equation, so ordinary answers pay nothing.
const HAS_MATH = /\d\s*[xX]\b|[xX]\s*=|=\s*-?\d/i;

export const containsMath = (t) => HAS_MATH.test(String(t || ''));

// Any sentence that judges an answer right or wrong. A verdict is the one thing a student will act
// on, so a verdict is only allowed through when the numbers check has explicitly confirmed it.
const VERDICT = /(إجابتك\s+(صحيحة|غير صحيحة|خاطئة|خطأ)|إجابة\s+(صحيحة|خاطئة)|(^|[\s(])صحيحة(\s|$|،|\.)|(^|[\s(])خاطئة(\s|$|،|\.)|(^|[\s(])خطأ(\s|$|،|\.)|(^|[\s(])صح(\s|$|،|\.)|\b(is|are)\s+(correct|wrong|incorrect)\b|\b(correct|wrong|incorrect)\s+answer\b|\bthat is (right|wrong)\b|\bes correcta\b|\bes incorrecta\b|\bcorrecto\b|\bincorrecto\b)/i;
export const hasVerdict = (t) => VERDICT.test(String(t || ''));

export const verifyNumbers = async ({ answer, question }) => {
    const { data: { session } = {} } = await supabase.auth.getSession();
    const apiUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/${session?.access_token ? 'ai-chat' : 'guest-vision'}`;
    const token = session?.access_token || import.meta.env.VITE_SUPABASE_ANON_KEY;
    if (!token) return { status: 'error' };
    const system = 'You check arithmetic and algebra only. You are given a tutor reply and the question it answers. '
        + 'Recompute every equation, every substitution and every final value yourself, step by step. '
        + 'Reply with exactly one line and nothing else: "VERIFIED" if every number in the reply is correct, '
        + 'or "MISMATCH: <the correct value of the final answer>" if any number is wrong. '
        + 'Do not comment, do not explain, do not rewrite the answer.';
    try {
        const res = await fetch(apiUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, apikey: import.meta.env.VITE_SUPABASE_ANON_KEY, 'x-device-id': SAMIR_DEVICE_ID },
            // The verifier model thinks before it answers, and its reasoning counts against max_tokens:
            // at 60 the content came back empty and the check silently passed. 400 leaves room for both.
            body: JSON.stringify({ verify: true, messages: [{ role: 'system', content: system }, { role: 'user', content: `Question: ${question}\n\nTutor reply:\n${answer}` }], max_tokens: 400, temperature: 0 }),
        });
        if (!res.ok) return { status: 'error', detail: `http ${res.status}` };
        const j = await res.json();
        const out = String(j?.choices?.[0]?.message?.content || '').trim();
        if (/^VERIFIED/i.test(out)) return { status: 'verified' };
        if (/^MISMATCH/i.test(out)) return { status: 'mismatch', detail: out.slice(0, 120) };
        // Neither word back: the check did not confirm anything, so no verdict may pass.
        return { status: 'unclear' };
    } catch (e) {
        return { status: 'error', detail: String(e?.message || 'error') };
    }
};

// The page a sentence came from is the one claim this app makes, so the code owns it and the
// model does not. A page the model writes is replaced, in place and in the same form it used,
// with the page the app actually read: cutting it out would leave a seam the student can see.
const PAGE_WORD = '(?:p\\.|pp\\.|page|pages|صفحة|صفحات|الصفحة|الصفحات|ص|pág\\.|página)';
const REF_IN_PARENS = new RegExp('\\(\\s*(' + PAGE_WORD + ')\\s*\\d+(?:\\s*[-–,]\\s*\\d+)*\\s*\\)', 'gi');
const REF_PLAIN = new RegExp('(^|[\\s،,؛;:.\\-–—])(' + PAGE_WORD + ')\\s*\\d+(?:\\s*[-–,]\\s*\\d+)*', 'gi');
// «رقم الصفحة: 123» and «page number: 12» put the label first and the number after a colon.
const REF_LABELLED = /(رقم\s*ال)?(صفحة|صفحات|page\s*number|page\s*no\.?|página)\s*[:：]?\s*\d+(?:\s*[-–,]\s*\d+)*/gi;
// «الصفحة رقم 123» / «page number 12» put a word between the page and the number.
const REF_WORD_NUMBER = /((?:ال)?صفحة|صفحات|page)\s*(رقم|number|no\.?)\s*[:：]?\s*\d+(?:\s*[-–,]\s*\d+)*/gi;

export const stripPageRefs = (text, page) => {
    const raw = String(text || '');
    const label = page == null ? '' : String(page).trim();
    if (!label) {
        // No page known: a reference the model invented is worse than none, so take it out.
        return raw
            .replace(REF_WORD_NUMBER, '')
            .replace(REF_LABELLED, '')
            .replace(REF_IN_PARENS, '')
            .replace(REF_PLAIN, (m, sep) => sep)
            .replace(/\s{2,}/g, ' ')
            .replace(/\s+([.,;:،])/g, '$1')
            .replace(/\n{3,}/g, '\n\n')
            .trim();
    }
    return raw
        .replace(REF_WORD_NUMBER, (m, w, k) => `${w} ${k} ${label}`)
        .replace(REF_LABELLED, (m) => {
            const head = m.match(/^((?:رقم\s*ال)?(?:صفحة|صفحات|page\s*number|page\s*no\.?|página))\s*[:：]?/i);
            const lead = head ? head[1] : 'صفحة';
            const sep = /[:：]/.test(m) ? ': ' : ' ';
            return `${lead}${sep}${label}`;
        })
        .replace(REF_IN_PARENS, (m, w) => `(${w} ${label})`)
        .replace(REF_PLAIN, (m, sep, w) => `${sep}${w} ${label}`)
        .replace(/[ \t]{2,}/g, ' ')
        .trim();
};

export const askVision = async ({ question, images, pages, fileName, lang, subject, excerpts }) => {
    const { data: { session } = {} } = await supabase.auth.getSession();
    // A visitor who is not signed in is read a page or two by the guest function: three pages a
    // network a day, on the site's own key, so someone testing on a phone can see it work.
    const apiUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/${session?.access_token ? 'ai-chat' : 'guest-vision'}`;
    // Signed out: the guest function reads the page on the site's own key, up to its daily cap.
    const token = session?.access_token || import.meta.env.VITE_SUPABASE_ANON_KEY;
    if (!token) { const e = new Error('Unauthorized (401): Please sign in again.'); e.status = 401; throw e; }
    const system = wantsTranscription(question)
        ? transcribeSystem(images, pages, fileName)
        : tutorSystem(images, pages, fileName, excerpts);
    const content = [{ type: 'text', text: question }, ...images.map((u) => ({ type: 'image_url', image_url: { url: u } }))];
    const send = () => fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, apikey: import.meta.env.VITE_SUPABASE_ANON_KEY, 'x-device-id': SAMIR_DEVICE_ID },
        // The subject tab decides which model reads the page (see modelRoutes.ts in the function).
        body: JSON.stringify({ vision: true, subject: subject || 'other', messages: [{ role: 'system', content: system }, { role: 'user', content }], max_tokens: 1024, temperature: 0.3 }),
    });
    // One retry only, after a short wait: a slow answer is its own problem, and a second failure
    // must show the honest "could not read this page" line rather than pretending.
    let res = await send();
    // No retry when the answer is "you need an account" or "not allowed": those will not change.
    if (!res.ok && res.status !== 401 && res.status !== 403) {
        await new Promise((r) => setTimeout(r, 1500));
        res = await send();
    }
    if (!res.ok) {
        let detail = '';
        try { const j = await res.clone().json(); detail = String(j?.error || j?.message || ''); } catch (e) { /* not json */ }
        const capped = res.status === 429 && /guest_cap/i.test(detail);
        const e = new Error(capped
            ? `guest_cap: ${detail || 'A guest can have three pages read a day.'}`
            : res.status === 401 || res.status === 403
                ? `sign_in_required: ${detail || 'Sign in to read pages from a photo.'}`
                : `AI request error (${res.status})`);
        e.status = res.status; e.detail = detail; throw e;
    }
    const j = await res.json();
    let text = j?.choices?.[0]?.message?.content || '';
    text = text.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    if (!text) throw new Error('No response from the AI.');
    // Any page the model typed is replaced here with the page that was actually read; the caller
    // prints that same page above the answer.
    const known = Array.isArray(pages) && pages.length
        ? (pages.length > 1 ? `${pages[0]}-${pages[pages.length - 1]}` : String(pages[0]))
        : '';
    return stripPageRefs(text, known);
};
