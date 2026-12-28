// Fingerprints used to recognise a file we have already processed.
//
// Two layers, on purpose:
//   1. fileSha256  - SHA-256 of the whole file. Catches the same file uploaded again, even renamed.
//   2. textPrint   - fingerprint of the normalised text of the first pages. Catches the same book
//                    exported again (different bytes, same content), which the file hash misses.
//
// The text print is compared with a similarity score, never for exact equality: a re-export can
// change page numbers, headers, spacing and punctuation.

const MIN_FINGERPRINT_CHARS = 120; // below this the page carries too little text to be trusted

// Arabic + Latin normalisation for comparison only. Nothing here is shown to a student.
export function normaliseForPrint(text) {
    return String(text || '')
        .normalize('NFKC')
        .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, '') // harakat
        .replace(/\u0640/g, '')                              // tatweel
        .replace(/[إأآا]/g, 'ا')
        .replace(/[ىي]/g, 'ي')
        .replace(/ة/g, 'ه')
        .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))) // Arabic-Indic digits
        .replace(/[0-9]+/g, ' ')                             // page numbers, exercise numbers, years
        .replace(/[^\p{L}\s]/gu, ' ')                        // punctuation and symbols
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
}

export function tokensOf(text) {
    const n = normaliseForPrint(text);
    if (!n) return [];
    return [...new Set(n.split(' ').filter((w) => w.length > 2))];
}

// Character trigram multiset, used as a second opinion when word order matters.
function trigrams(normalised) {
    const s = ' ' + normalised.replace(/ /g, ' ') + ' ';
    const out = new Map();
    for (let i = 0; i + 3 <= s.length; i++) {
        const g = s.slice(i, i + 3);
        out.set(g, (out.get(g) || 0) + 1);
    }
    return out;
}

// Jaccard over word sets: 1 means the same words, 0 means nothing in common.
export function similarity(a, b) {
    const A = tokensOf(a), B = tokensOf(b);
    if (!A.length || !B.length) return 0;
    const setB = new Set(B);
    let inter = 0;
    for (const w of A) if (setB.has(w)) inter++;
    return inter / (A.length + B.length - inter);
}

// Cosine over character trigrams: tolerant to word order and to small edits.
export function trigramSimilarity(a, b) {
    const A = trigrams(normaliseForPrint(a)), B = trigrams(normaliseForPrint(b));
    if (!A.size || !B.size) return 0;
    let dot = 0, na = 0, nb = 0;
    for (const [g, c] of A) { na += c * c; const d = B.get(g); if (d) dot += c * d; }
    for (const c of B.values()) nb += c * c;
    return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

export async function sha256Hex(input) {
    const bytes = input instanceof Uint8Array ? input : new TextEncoder().encode(String(input));
    const buf = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function fileSha256(file) {
    const buf = await file.arrayBuffer();
    return sha256Hex(new Uint8Array(buf));
}

// A short, stable print of the first pages. Returns null when there is too little text to trust,
// so a cover page or a blank scan never becomes a fingerprint.
export async function textPrint(sampleText) {
    const normalised = normaliseForPrint(sampleText);
    if (normalised.length < MIN_FINGERPRINT_CHARS) return null;
    return sha256Hex(normalised);
}

// How close two documents must be to count as the same book.
// Chosen from the real pages of her book: two different pages of the same book share the page
// header, the footer and the section words, and land far below this; a re-export keeps almost every
// word and lands far above it.
export const SAME_DOCUMENT_WORDS = 0.85;   // Jaccard over words
export const SAME_DOCUMENT_TRIGRAMS = 0.92; // cosine over character trigrams

export function isSameDocument(a, b) {
    if (!a || !b) return false;
    if (normaliseForPrint(a).length < MIN_FINGERPRINT_CHARS) return false;
    if (normaliseForPrint(b).length < MIN_FINGERPRINT_CHARS) return false;
    return similarity(a, b) >= SAME_DOCUMENT_WORDS && trigramSimilarity(a, b) >= SAME_DOCUMENT_TRIGRAMS;
}
