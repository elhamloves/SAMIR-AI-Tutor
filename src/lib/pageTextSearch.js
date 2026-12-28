// Answers are built from the book's own page text: split it into passages, score each one
// against the student's question, and pick the best window inside a long page.

const DIACRITICS = /[\u064B-\u0652\u0670\u0640]/g;

export function normalizeArabic(text) {
    // Arabic PDFs often store the letters in presentation forms (U+FE70..U+FEFF), which are
    // different code points from the letters a student types. NFKC folds them back before the
    // rest of the cleanup, so a word from the page still matches the same word in the question.
    return String(text || '')
        .normalize('NFKC')
        .toLowerCase()
        .replace(DIACRITICS, '')
        .replace(/[\u0623\u0625\u0622\u0671]/g, 'ا')
        .replace(/\u0649/g, 'ي')
        .replace(/\u0629/g, 'ه')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
}

const STOP = new Set('مين.من.ما.ماذا.هو.هي.في.علي.عن.اللي.التي.الذي.كتب.كاتب.كاتبة.مؤلف.صاحب.قال.يقول.ايه.إيه.هل.يا.the.a.an.who.what.is.are.of.in.and.to.did.wrote'.split('.'));

function queryTerms(query) {
    const terms = normalizeArabic(query).split(' ').filter(Boolean);
    const kept = terms.filter((t) => t.length > 1 && !STOP.has(t));
    return kept.length ? kept : terms;
}

// Splits the book text into page-sized passages and returns the topK that best match the query.
export function passagesFromBookText(bookText, query, topK = 5, passageChars = 900) {
    let text = String(bookText || '');
    if (!text.trim()) return [];
    // The document header (metadata, book structure, navigation guide) is not book text. It used
    // to be scored and shown as a passage, and the model answered by echoing "[DOCUMENT_METADATA]"
    // back to the student. Passages start at the first page marker.
    const firstPage = text.search(/--- Page \d+/);
    if (firstPage > 0) text = text.slice(firstPage);
    const terms = queryTerms(query);
    const phrases = [];
    for (let i = 0; i < terms.length - 1; i += 1) phrases.push(`${terms[i]} ${terms[i + 1]}`);

    const parts = text.split(/(?=--- Page \d+)/g).filter((p) => p.trim());
    const passages = [];
    for (const part of parts) {
        const m = part.match(/--- Page (\d+)/);
        const page = m ? Number(m[1]) : null;
        const body = part.replace(/--- Page \d+[^-]*---/g, ' ').trim();
        if (!body) continue;
        const step = Math.max(200, passageChars - 150);
        for (let i = 0; i < body.length; i += step) {
            const slice = body.slice(i, i + passageChars);
            if (slice.trim().length < 40) continue;
            passages.push({ page, text: slice, offset: i });
            if (i + passageChars >= body.length) break;
        }
    }

    const hits = passages.map((p) => {
        const hay = normalizeArabic(p.text);
        let score = 0;
        for (const t of terms) {
            const n = hay.split(' ').filter((w) => w === t || w.startsWith(t)).length;
            if (n) score += n * (1 + Math.min(t.length, 8) / 10);
        }
        for (const ph of phrases) if (hay.includes(ph)) score += 4;
        return { ...p, score };
    }).filter((p) => p.score > 0).sort((a, b) => b.score - a.score);

    const chosen = [];
    for (const hit of hits) {
        if (chosen.length >= topK) break;
        if (chosen.some((c) => c.page === hit.page && Math.abs(c.offset - hit.offset) < 400)) continue;
        chosen.push(hit);
    }
    if (!chosen.length) {
        const first = passages[0];
        if (first) chosen.push({ ...first, score: 0 });
    }
    return chosen.map((c) => ({
        text: c.page ? `--- Page ${c.page} ---\n${c.text}` : c.text,
        page: c.page,
        score: c.score,
        chunkId: c.page || 0,
    }));
}

// The best passage inside one page: a long page must not bury the part the question is about.
export function bestWindowForPage(pageText, query, windowChars = 1200) {
    const text = String(pageText || '');
    if (text.length <= windowChars) return text;
    const terms = queryTerms(query);
    const step = Math.max(200, Math.floor(windowChars / 2));
    let best = { start: 0, score: -1 };
    for (let i = 0; i < text.length; i += step) {
        const slice = text.slice(i, i + windowChars);
        const hay = normalizeArabic(slice);
        let score = 0;
        for (const t of terms) score += hay.split(' ').filter((w) => w === t || w.startsWith(t)).length;
        if (score > best.score) best = { start: i, score };
        if (i + windowChars >= text.length) break;
    }
    const start = best.start;
    return (start > 0 ? '…' : '') + text.slice(start, start + windowChars);
}
