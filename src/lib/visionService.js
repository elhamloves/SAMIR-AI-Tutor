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

const tutorSystem = (images, pages, fileName) =>
    `You are Samir, a friendly tutor. You are looking at ${images.length} page image(s) from the student's file "${fileName}" (page${pages.length > 1 ? 's' : ''} ${pages.join(', ')}). ` +
    `Answer the student's question from what you can actually see in the image(s). If something is unclear or not visible, say so. Do not invent details. ` +
    `When you use words from the page, quote them exactly as printed: keep every word, and never drop negation such as «لا» or «غير» (if the page says «يجب أن لا يقل عن 180»، your answer must keep the «لا»). ` +
    `Never rename a term: keep «المعكوس الجمعي»، «م.م.أ»، «جيجا بايت» exactly as printed. ` +
    `Keep every symbol in the direction printed on the page: < > ≥ ≤ stay as they are. ` +
    `Write a question's number in parentheses, like «(13)»، and never treat it as a result or an equals value. ` +
    `Reply in the same language as the question (Modern Standard Arabic if the question is Arabic; never Egyptian dialect). Keep it short and clear.`;

export const askVision = async ({ question, images, pages, fileName, lang, subject }) => {
    const apiUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/ai-chat`;
    const { data: { session } = {} } = await supabase.auth.getSession();
    // A visitor who is not signed in still gets the picture read: the function accepts the site's
    // own key, which is how guest text questions already work. Signing in is not a requirement
    // for asking about a photo.
    const token = session?.access_token || import.meta.env.VITE_SUPABASE_ANON_KEY;
    if (!token) { const e = new Error('Unauthorized (401): Please sign in again.'); e.status = 401; throw e; }
    const system = wantsTranscription(question)
        ? transcribeSystem(images, pages, fileName)
        : tutorSystem(images, pages, fileName);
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
        const e = new Error(res.status === 401 || res.status === 403
            ? `sign_in_required: ${detail || 'Sign in to read pages from a photo.'}`
            : `AI request error (${res.status})`);
        e.status = res.status; e.detail = detail; throw e;
    }
    const j = await res.json();
    let text = j?.choices?.[0]?.message?.content || '';
    text = text.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    if (!text) throw new Error('No response from the AI.');
    return text;
};
