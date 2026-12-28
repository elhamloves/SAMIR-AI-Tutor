// Per-page read state for a book, kept in public.pdf_pages.
// A large scanned book is read in batches; each page's result is written as the batch
// finishes, so a closed app resumes at the next unread page and an answer can say
// plainly how much of the book has been read.
import { supabase } from './supabaseClient';

async function currentUser() {
    try {
        const { data } = await supabase.auth.getSession();
        return data?.session?.user || null;
    } catch (e) {
        return null;
    }
}

// rows: [{ page_no, status: 'read'|'unreadable'|'not_read', page_text, source: 'text'|'ocr' }]
export async function savePageResults(pdfId, rows) {
    if (!pdfId || !rows || !rows.length) return { ok: false, reason: 'nothing-to-save' };
    const user = await currentUser();
    if (!user) return { ok: false, reason: 'no-user' };
    const now = new Date().toISOString();
    const payload = rows.map(r => ({
        user_id: user.id,
        pdf_id: pdfId,
        page_no: r.page_no,
        status: r.status,
        page_text: r.page_text ?? null,
        source: r.source ?? null,
        updated_at: now,
    }));
    try {
        const { error } = await supabase
            .from('pdf_pages')
            .upsert(payload, { onConflict: 'user_id,pdf_id,page_no' });
        if (error) throw error;
        return { ok: true, count: payload.length };
    } catch (e) {
        console.warn('Saving page state failed:', e?.message || e);
        return { ok: false, reason: e?.message || String(e) };
    }
}

export async function getPageStates(pdfId) {
    const user = await currentUser();
    if (!user || !pdfId) return [];
    try {
        const { data, error } = await supabase
            .from('pdf_pages')
            .select('page_no,status,page_text,source')
            .eq('user_id', user.id)
            .eq('pdf_id', pdfId)
            .order('page_no', { ascending: true });
        if (error) throw error;
        // The table has no unique key on (user, pdf, page), so a second upload of the same file
        // adds a second row per page and the coverage count ran past the page total. One row per
        // page: the newest write wins.
        const byPage = new Map();
        for (const row of data || []) byPage.set(row.page_no, row);
        return [...byPage.values()].sort((a, b) => a.page_no - b.page_no);
    } catch (e) {
        console.warn('Reading page state failed:', e?.message || e);
        return [];
    }
}

// How much of the book has actually been read. complete is only true when every page
// has a final state, which is the only case where "not in the document" is honest.
export async function getCoverage(pdfId, totalPages) {
    const states = await getPageStates(pdfId);
    const read = states.filter(s => s.status === 'read' || s.status === 'unreadable').length;
    const unread = states.filter(s => s.status === 'not_read').length;
    const total = Number(totalPages) || states.length || 0;
    return {
        total,
        read,
        unread,
        complete: total > 0 && read + unread >= total && unread === 0,
        states,
    };
}

export async function getUnreadPageNumbers(pdfId, totalPages) {
    const states = await getPageStates(pdfId);
    const done = new Set(states.filter(s => s.status === 'read' || s.status === 'unreadable').map(s => s.page_no));
    const out = [];
    for (let p = 1; p <= (Number(totalPages) || 0); p += 1) if (!done.has(p)) out.push(p);
    return out;
}

// Rebuild the book's text from what has been read so far, in page order, so the
// searchable chunks always match the pages the student can actually be answered from.
export async function rebuildBookText(pdfId, totalPages) {
    const states = await getPageStates(pdfId);
    if (!states.length) return '';
    const byPage = new Map(states.map(s => [s.page_no, s]));
    const out = [];
    for (let p = 1; p <= (Number(totalPages) || states.length); p += 1) {
        const rec = byPage.get(p);
        if (!rec) continue;
        if (rec.status === 'unreadable') {
            out.push(`\n--- Page ${p} (unreadable) ---\n[This page could not be read as text.]\n`);
        } else if (rec.page_text) {
            out.push(`\n--- Page ${p}${rec.source === 'ocr' ? ' (ocr)' : ''} ---\n${rec.page_text}\n`);
        }
    }
    return out.join('');
}

// The book's text as the tutor is allowed to trust it. A page whose text layer looked wrong and
// was not read as a picture is left out, so a confident answer can never come from a page the app
// already knows is garbage: those pages go to the picture route instead.
export async function rebuildTrustedBookText(pdfId, totalPages, isSuspectText) {
    const states = await getPageStates(pdfId);
    if (!states.length) return '';
    const byPage = new Map(states.map(s => [s.page_no, s]));
    const out = [];
    for (let p = 1; p <= (Number(totalPages) || states.length); p += 1) {
        const rec = byPage.get(p);
        if (!rec) continue;
        if (rec.status === 'unreadable' || !rec.page_text) {
            out.push(`\n--- Page ${p} (unreliable) ---\n[This page could not be read reliably as text.]\n`);
            continue;
        }
        const suspect = rec.source !== 'ocr' && typeof isSuspectText === 'function' && isSuspectText(rec.page_text);
        if (suspect) {
            out.push(`\n--- Page ${p} (unreliable) ---\n[This page's text is not readable reliably.]\n`);
            continue;
        }
        out.push(`\n--- Page ${p}${rec.source === 'ocr' ? ' (ocr)' : ''} ---\n${rec.page_text}\n`);
    }
    return out.join('');
}

export async function clearBookPages(pdfId) {
    const user = await currentUser();
    if (!user || !pdfId) return;
    try {
        await supabase.from('pdf_pages').delete().eq('user_id', user.id).eq('pdf_id', pdfId);
    } catch (e) {
        console.warn('Clearing page state failed:', e?.message || e);
    }
}

const normalise = (v) => String(v || '').toLowerCase()
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[\u0623\u0625\u0622\u0671]/g, 'ا')
    .replace(/\u0649/g, 'ي')
    .replace(/\u0629/g, 'ه')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

const STOP_WORDS = new Set('من.في.على.عن.الي.هو.هي.ما.ماذا.لماذا.كيف.الذي.التي.ايه.فين.هل.ده.دي.this.the.what.which.why.how.who.is.are.was.were.of.in.on.at.and.or.to.for.page.صفحه.صفحة.رقم'.split('.'));

// Pages worth showing as a picture when the text cannot answer: the ones whose own text
// matches the question, with pages read from pictures ranked a little higher.
export async function bestPagesForQuery(pdfId, question, limit = 3) {
    const terms = [...new Set(normalise(question).split(' ').filter((w) => w.length > 2 && !STOP_WORDS.has(w)))];
    if (!pdfId || !terms.length) return [];
    const states = await getPageStates(pdfId);
    if (!states.length) return [];
    const scored = [];
    for (const st of states) {
        const text = normalise(st.page_text);
        if (!text) continue;
        let score = 0;
        for (const t of terms) if (text.includes(t)) score += 1;
        if (score > 0 && (st.source === 'ocr' || st.source === 'text+image')) score += 0.5;
        if (score > 0) scored.push({ page: st.page_no, score });
    }
    scored.sort((a, b) => b.score - a.score || a.page - b.page);
    return scored.slice(0, Math.max(1, limit)).map((x) => x.page);
}
