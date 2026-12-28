// Per-page Arabic text quality, and the choice between the PDF text layer and OCR.
// A page whose embedded fonts carry no usable Unicode mapping decodes to wrong code
// points (Latin letters, digits and symbols standing in for Arabic letters). That is
// common in InDesign exports, and no joining or normalization can recover it: the
// letters are not in the file. Those pages get OCR'd; clean pages keep the text layer.

const ARABIC = /[\u0600-\u06FF\uFB50-\uFDFF\uFE70-\uFEFF]/g;
const JUNK = /[A-Za-z0-9!`*+&^$#@%~|<>{}[\]\\/]/g;

// Above this share of wrong characters a page is treated as suspect and OCR'd.
export const SUSPECT_THRESHOLD = 0.12;
// 300 dpi measured as good on a designed Arabic page (45% wrong -> 2% wrong).
export const OCR_RENDER_SCALE = 4.1667;
export const OCR_LANG = 'ara';
// A page with little text but a large picture is read too: that is a scanned cover,
// a logo page or an advert, and it is exactly the page a student asks about.
export const SHORT_TEXT_CHARS = 250;
export const IMAGE_COVERAGE_THRESHOLD = 0.35;
// If even the better of the two readings is mostly wrong characters, the page is recorded
// as unreadable rather than stored as text nobody can trust.
export const MAX_ACCEPT_SCORE = 0.5;

export function suspectScore(text) {
    if (!text) return 0;
    const ar = (text.match(ARABIC) || []).length;
    // Not an Arabic page (an English PDF, a cover with a few words): never suspect.
    if (ar < 20) return 0;
    const junk = (text.match(JUNK) || []).length;
    return junk / (junk + ar);
}

// Image regions drawn on a page, in page units, plus the share of the page they cover.
// Tracks the graphics transform while walking the operator list; pdf.js does not hand
// the matrix over with the image op itself.
export async function pageImageRegions(page, OPS, timeoutMs = 4000) {
    try {
        if (!OPS) return { coverage: 0, regions: [], pageArea: 1 };
        // Never let the drawing walk hang the upload: a missing or unconfigured worker
        // leaves getOperatorList pending forever, which used to freeze the whole extraction.
        const ops = await Promise.race([
            page.getOperatorList(),
            new Promise((resolve) => setTimeout(() => resolve(null), timeoutMs)),
        ]);
        if (!ops) return { coverage: 0, regions: [], pageArea: 1 };
        const viewport = page.getViewport({ scale: 1 });
        const pageArea = Math.abs(viewport.width * viewport.height) || 1;
        const stack = [];
        let m = [1, 0, 0, 1, 0, 0];
        let area = 0;
        const regions = [];
        const mul = (a, b) => [
            a[0] * b[0] + a[2] * b[1],
            a[1] * b[0] + a[3] * b[1],
            a[0] * b[2] + a[2] * b[3],
            a[1] * b[2] + a[3] * b[3],
            a[0] * b[4] + a[2] * b[5] + a[4],
            a[1] * b[4] + a[3] * b[5] + a[5],
        ];
        for (let i = 0; i < ops.fnArray.length; i += 1) {
            const fn = ops.fnArray[i];
            const args = ops.argsArray[i];
            if (fn === OPS.save) stack.push(m.slice());
            else if (fn === OPS.restore) { if (stack.length) m = stack.pop(); }
            else if (fn === OPS.transform) m = mul(m, args);
            else if (fn === OPS.paintImageXObject || fn === OPS.paintJpegXObject || fn === OPS.paintInlineImageXObject) {
                const w = Math.abs(Math.hypot(m[0], m[1]));
                const h = Math.abs(Math.hypot(m[2], m[3]));
                const x = Math.min(m[4], m[4] + m[0]);
                const y = Math.min(m[5], m[5] + m[3]);
                area += w * h;
                // ignore hairlines, rules and icons; keep pictures a student can read
                if (w * h > pageArea * 0.02) regions.push({ x, y, w, h });
            }
        }
        return { coverage: Math.min(1, area / pageArea), regions, pageArea };
    } catch (e) {
        return { coverage: 0, regions: [], pageArea: 1 };
    }
}

export async function imageCoverage(page, OPS) {
    const info = await pageImageRegions(page, OPS);
    return info.coverage;
}

export function isSuspect(text) {
    return suspectScore(text) > SUSPECT_THRESHOLD;
}

// Pick the better of the two readings for one page. Never throws a page away:
// if nothing readable came back, the page is reported as unreadable.
export function choosePageText(textLayer, ocrText) {
    const tl = (textLayer || '').trim();
    const oc = (ocrText || '').trim();
    if (!oc) return { text: tl, source: tl ? 'text' : 'unreadable', score: suspectScore(tl) };
    if (!tl) return { text: oc, source: 'ocr', score: suspectScore(oc) };
    const tlScore = suspectScore(tl);
    const ocScore = suspectScore(oc);
    const ocArabic = (oc.match(ARABIC) || []).length;
    // OCR replaces the text layer only when it is clearly cleaner and carries real Arabic.
    const pick = (ocArabic >= 20 && ocScore < tlScore - 0.05)
        ? { text: oc, source: 'ocr', score: ocScore }
        : { text: tl, source: 'text', score: tlScore };
    if (pick.score > MAX_ACCEPT_SCORE) return { text: '', source: 'unreadable', score: pick.score };
    return pick;
}


// ---- Latin-script junk ----
// A broken font mapping does not only hit Arabic: a designed Arabic PDF can decode to
// runs of isolated Latin letters, digits and symbols ("a b c 1 2 # x"). Those pages
// carry no Arabic at all, so suspectScore cannot see them, and they are not English
// either. Real text has words; this has almost none.
const LATIN_LETTER = /[A-Za-z\u00C0-\u024F]/g;
const SCAFFOLD = [
    /\[DOCUMENT_METADATA\][\s\S]*?\[\/DOCUMENT_METADATA\]/gi,
    /\[BOOK_STRUCTURE\][\s\S]*?\[\/BOOK_STRUCTURE\]/gi,
    /\[NAVIGATION_GUIDE\][\s\S]*?\[\/NAVIGATION_GUIDE\]/gi,
    /---\s*Page\s*\d+[^\n]*---/gi,
];
// The reader's own headers and page markers are not the document's text.
export function stripReaderScaffold(text) {
    let body = String(text || '');
    for (const re of SCAFFOLD) body = body.replace(re, ' ');
    return body;
}

// 0 = looks like real text, 1 = soup. Too little text to judge is 0.
export function latinJunkScore(text) {
    const body = stripReaderScaffold(text);
    const visible = (body.match(/[^\s]/g) || []).length;
    if (visible < 200) return 0; // too little to judge
    const tokens = body.split(/\s+/).filter(Boolean);
    if (!tokens.length) return 0;
    const words = tokens.filter((w) => (w.match(LATIN_LETTER) || []).length >= 3).length;
    const longWords = tokens.filter((w) => (w.match(LATIN_LETTER) || []).length >= 4).length;
    // A handful of real words is enough: an equations page still says "Solve", "Find", "Answer".
    if (longWords >= 5) return 0;
    if (words / tokens.length >= 0.15) return 0;
    // Nothing but isolated letters, digits and symbols.
    return 1;
}

// ---- Arabic laid out as positioned fragments ----
// Illustrator and similar design tools write Arabic as hundreds of tiny text runs, each wrapped
// in bidi control marks, with words cut apart and punctuation dropped between them. The letters
// are there and the text is technically extractable, but it cannot be read or answered from.
const BIDI_CONTROL = /[\u200E\u200F\u202A-\u202E\u2066-\u2069\u061C]/g;
const BIDI_ONE = /[\u200E\u200F\u202A-\u202E\u2066-\u2069\u061C]/;

// 0 = laid out as sentences, 1 = scattered fragments. Too little text to judge is 0.
export function arabicLayoutScore(text) {
    const body = stripReaderScaffold(text);
    const visible = (body.match(/[^\s]/g) || []).length;
    if (visible < 200) return 0;
    const ar = (body.match(ARABIC) || []).length;
    if (ar < 20) return 0;
    const tokens = body.split(/\s+/).filter(Boolean);
    if (!tokens.length) return 0;
    const bidi = (body.match(BIDI_CONTROL) || []).length;
    const tokensWithBidi = tokens.filter((w) => BIDI_ONE.test(w)).length;
    const shortTokens = tokens.filter((w) => (w.match(ARABIC) || []).length <= 2).length;
    const lettersShare = ar / visible;
    if (tokensWithBidi / tokens.length > 0.25) return 1; // every word is a positioned run
    if (bidi / visible > 0.03) return 1;                 // bidi marks are not content
    if (lettersShare < 0.55 && shortTokens / tokens.length > 0.4) return 1; // fragments, not words
    return 0;
}

// One question for the upload path: is this text worth answering from at all?
export function looksUnreadable(text) {
    const body = stripReaderScaffold(text);
    const ar = (body.match(ARABIC) || []).length;
    if (ar >= 20) return suspectScore(body) > SUSPECT_THRESHOLD || arabicLayoutScore(body) > 0;
    return latinJunkScore(body) > 0;
}
