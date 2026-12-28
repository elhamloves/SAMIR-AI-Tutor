// Reads the pages of a scanned book in batches, in the browser, and records each page
// as it completes. Used twice: for the first batch (so the student can start asking)
// and for the rest of the book in the background.
import { ocrBlob, ocrWorkerCount } from './ocrPool';
import { savePageResults } from './pdfPageState';
import { pageImageRegions, choosePageText } from './arabicTextQuality';

const DEFAULT_SCALE = 4.1667;
// A page that yields less than this from the cheap pass is read again with psm 6.
const THIN_PAGE_CHARS = 500; // 300 dpi equivalent, measured as good for Arabic

async function ocrOnePage(pdf, pageNo, scale, lang) {
    const page = await pdf.getPage(pageNo);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    canvas.height = viewport.height;
    canvas.width = viewport.width;
    try {
        await page.render({ canvasContext: context, viewport: viewport }).promise;
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        if (!blob) return { pageNo, text: '', status: 'unreadable' };
        // Cheap pass first; only pages that come back thin are re-read with psm 6, which
        // measured best for Arabic textbook pages but costs about twice as much per page.
        let text = (await ocrBlob(blob, lang, '3')) || '';
        if (text.trim().length < THIN_PAGE_CHARS) {
            const second = (await ocrBlob(blob, lang, '6')) || '';
            if (second.trim().length > text.trim().length) text = second;
        }
        return { pageNo, text: text.trim(), status: text.trim() ? 'read' : 'unreadable' };
    } catch (e) {
        console.warn(`Page ${pageNo} could not be read:`, e?.message || e);
        return { pageNo, text: '', status: 'unreadable' };
    } finally {
        canvas.width = 0;
        canvas.height = 0;
        try { page.cleanup(); } catch (e) { /* ignore */ }
    }
}

/**
 * Read the given pages, saving progress in batches.
 * onPage(pageNo, text, status) fires as each page lands, so the caller can grow the
 * searchable text without waiting for the whole batch.
 */
export async function readPagesInBatches({
    pdf,
    pageNumbers,
    pdfId,
    lang = 'ara',
    scale = DEFAULT_SCALE,
    concurrency = Math.max(1, ocrWorkerCount()),
    saveEvery = 5,
    onProgress,
    onPage,
    shouldStop,
    baseTextFor,
}) {
    const queue = [...pageNumbers];
    const done = [];
    let pending = [];
    let stopped = false;

    while (queue.length) {
        if (shouldStop && shouldStop()) { stopped = true; break; }
        const slice = queue.splice(0, concurrency);
        const results = await Promise.all(slice.map(p => {
            // An English scanned page must not be read with the Arabic model and the other way round.
            const base = baseTextFor ? (baseTextFor(p) || '') : '';
            const arabicChars = (base.match(/[\u0600-\u06FF]/g) || []).length;
            const pageLang = arabicChars >= 20 ? lang : 'eng+ara';
            return ocrOnePage(pdf, p, scale, pageLang);
        }));
        for (const r of results) {
            // The text layer wins when it is cleaner than what OCR read: a designed cover
            // reads properly from the file, and OCR of that same cover is noise.
            const base = baseTextFor ? (baseTextFor(r.pageNo) || '') : '';
            const chosen = choosePageText(base, r.text);
            const unreadable = chosen.source === 'unreadable' || (r.status === 'unreadable' && !chosen.text);
            pending.push({
                page_no: r.pageNo,
                status: unreadable ? 'unreadable' : 'read',
                page_text: unreadable ? '' : chosen.text,
                source: unreadable ? 'unreadable' : chosen.source,
            });
            done.push(r);
            if (onPage) { try { onPage(r.pageNo, chosen.text, unreadable ? 'unreadable' : chosen.source); } catch (e) { /* ignore */ } }
        }
        if (onProgress) {
            const lastPage = results.length ? results[results.length - 1].pageNo : null;
            try { onProgress(done.length, pageNumbers.length, lastPage); } catch (e) { /* ignore */ }
        }
        if (pending.length >= saveEvery || !queue.length) {
            await savePageResults(pdfId, pending);
            pending = [];
        }
    }
    if (pending.length) await savePageResults(pdfId, pending);
    return { done, stopped };
}

// ---- text inside pictures on otherwise readable pages ----
// Runs in the background, after the pages a student needs to start. Crops the image
// regions out of the rendered page instead of reading the whole page again, and drops
// anything that is already in the page's text layer.

const normalizeForCompare = (s) => (s || '')
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .toLowerCase();

export async function readImageText({ pdf, pages, pdfId, lang = 'ara', scale = 3.0, maxPages = 120, onProgress, shouldStop, ops }) {
    const list = (pages || []).slice(0, maxPages);
    if (!list.length) return { pages: 0, added: 0 };
    const pending = [];
    let done = 0;
    let added = 0;
    for (const item of list) {
        if (shouldStop && shouldStop()) break;
        let row = { page_no: item.pageNo, status: 'read', page_text: item.baseText, source: 'text' };
        try {
            const page = await pdf.getPage(item.pageNo);
            const info = await pageImageRegions(page, ops);
            const regions = info.regions || [];
            if (regions.length) {
                const viewport = page.getViewport({ scale });
                const canvas = document.createElement('canvas');
                canvas.width = Math.ceil(viewport.width);
                canvas.height = Math.ceil(viewport.height);
                const ctx = canvas.getContext('2d');
                await page.render({ canvasContext: ctx, viewport }).promise;
                const baseNorm = normalizeForCompare(item.baseText);
                const found = [];
                for (const r of regions) {
                    const sx = Math.max(0, Math.floor(r.x * scale) - 4);
                    const sy = Math.max(0, Math.floor(r.y * scale) - 4);
                    const sw = Math.min(canvas.width - sx, Math.ceil(r.w * scale) + 8);
                    const sh = Math.min(canvas.height - sy, Math.ceil(r.h * scale) + 8);
                    if (sw < 24 || sh < 24) continue;
                    const crop = document.createElement('canvas');
                    crop.width = sw; crop.height = sh;
                    crop.getContext('2d').drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
                    const blob = await new Promise(res => crop.toBlob(res, 'image/png'));
                    crop.width = 0; crop.height = 0;
                    if (!blob) continue;
                    let text = '';
                    try { text = await ocrBlob(blob, lang); } catch (e) { continue; }
                    for (const line of (text || '').split(/\n+/)) {
                        const t = line.trim();
                        if (t.length < 4) continue;
                        const n = normalizeForCompare(t);
                        if (n.length < 4) continue;
                        if (baseNorm.includes(n)) continue;
                        if (found.some(f => normalizeForCompare(f) === n)) continue;
                        found.push(t);
                    }
                }
                canvas.width = 0; canvas.height = 0;
                if (found.length) {
                    added += found.length;
                    row = {
                        page_no: item.pageNo,
                        status: 'read',
                        page_text: `${item.baseText}\n\n[نص داخل الصور]\n${found.join('\n')}`,
                        source: 'text+image',
                    };
                }
            }
            try { page.cleanup(); } catch (e) { /* ignore */ }
        } catch (e) {
            console.warn(`Image text on page ${item.pageNo} failed:`, e?.message || e);
        }
        pending.push(row);
        done += 1;
        if (onProgress) { try { onProgress(done, list.length); } catch (e) { /* ignore */ } }
        if (pending.length >= 10) await savePageResults(pdfId, pending.splice(0, pending.length));
    }
    if (pending.length) await savePageResults(pdfId, pending);
    return { pages: done, added };
}
