// Looks at page images with a vision model, only when a question needs it.
// Text questions never come here. Hard cap: MAX_VISION_PAGES pages per question.
import { supabase } from './supabaseClient';

export const MAX_VISION_PAGES = 3;
const MAX_EDGE = 1400; // px, keeps each image small (about 150-300 KB as JPEG)

const PICTURE_WORDS = /(\bimage|\bimages|\bpicture|\bpictures|\bphoto|\bphotos|\bfigure|\bdiagram|\bchart|\bgraph|\bdrawing|\blogo|\billustrat|\bscreenshot|\bwhat does (it|the page) look|\bshow me|صور|صوره|الصور|رسم|شكل|اشكال|أشكال|مخطط|شعار|لوجو|فوتو|بيان|جدول)/i;
const PAGE_REF = /(?:\bpages?\b|\bp\.|صفح[ةه]|ص)\s*(\d{1,4})(?:\s*(?:-|to|الى|إلى|و)\s*(\d{1,4}))?/gi;

export const wantsImages = (q) => PICTURE_WORDS.test(q || '') || /(?:\bpages?\b|صفح[ةه])\s*\d/i.test(q || '');

export const pagesFromQuestion = (q) => {
    const out = [];
    let m; PAGE_REF.lastIndex = 0;
    while ((m = PAGE_REF.exec(q || '')) !== null) {
        const a = parseInt(m[1], 10), b = m[2] ? parseInt(m[2], 10) : a;
        for (let p = Math.min(a, b); p <= Math.max(a, b) && out.length < 50; p++) out.push(p);
    }
    return [...new Set(out)];
};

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
export const renderForQuestion = async (file, question, loadPdfJs, workerUrl) => {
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
        let pages = pagesFromQuestion(question).filter((p) => p >= 1 && p <= total);
        if (pages.length === 0) {
            // No page named: use the first pages that actually contain pictures (scan at most 40 pages).
            const OPS = pdfjs.OPS;
            const withImg = [];
            for (let p = 1; p <= Math.min(total, 40) && withImg.length < MAX_VISION_PAGES; p++) {
                const page = await pdf.getPage(p);
                const ops = await page.getOperatorList();
                if (ops.fnArray.some((f) => f === OPS.paintImageXObject || f === OPS.paintInlineImageXObject || f === OPS.paintImageMaskXObject)) withImg.push(p);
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
export const askVision = async ({ question, images, pages, fileName, lang }) => {
    const apiUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/ai-chat`;
    const { data: { session } = {} } = await supabase.auth.getSession();
    if (!session?.access_token) { const e = new Error('Unauthorized (401): Please sign in again.'); e.status = 401; throw e; }
    const system = `You are Samir, a friendly tutor. You are looking at ${images.length} page image(s) from the student's file "${fileName}" (page${pages.length > 1 ? 's' : ''} ${pages.join(', ')}). ` +
        `Answer the student's question from what you can actually see in the image(s). If something is unclear or not visible, say so. Do not invent details. ` +
        `Reply in the same language as the question (Egyptian Arabic if the question is Arabic). Keep it short and clear.`;
    const content = [{ type: 'text', text: question }, ...images.map((u) => ({ type: 'image_url', image_url: { url: u } }))];
    const res = await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}`, apikey: import.meta.env.VITE_SUPABASE_ANON_KEY },
        body: JSON.stringify({ vision: true, messages: [{ role: 'system', content: system }, { role: 'user', content }], max_tokens: 1024, temperature: 0.3 }),
    });
    if (!res.ok) {
        const e = new Error(res.status === 401 ? 'Unauthorized (401): Please sign in again.' : `AI request error (${res.status})`);
        e.status = res.status; throw e;
    }
    const j = await res.json();
    let text = j?.choices?.[0]?.message?.content || '';
    text = text.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    if (!text) throw new Error('No response from the AI.');
    return text;
};
