// Faster in-browser OCR: a small pool of Tesseract workers (several pages at once)
// plus a per-page cache in IndexedDB so a big scan can resume after a reload.
import Tesseract from 'tesseract.js';

let scheduler = null;
let schedulerLang = '';
let size = 0;

export function ocrWorkerCount() {
    const cores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 2;
    const mem = (typeof navigator !== 'undefined' && navigator.deviceMemory) || 4;
    return Math.max(1, Math.min(4, cores - 1, mem >= 4 ? 4 : 2));
}

async function getScheduler(lang) {
    if (scheduler && schedulerLang === lang) return scheduler;
    if (scheduler) { try { await scheduler.terminate(); } catch (e) { /* ignore */ } scheduler = null; }
    const s = Tesseract.createScheduler();
    size = ocrWorkerCount();
    const workers = await Promise.all(Array.from({ length: size }, () => Tesseract.createWorker(lang)));
    workers.forEach(w => s.addWorker(w));
    scheduler = s; schedulerLang = lang;
    return s;
}

export async function ocrBlob(blob, lang = 'eng+ara') {
    const s = await getScheduler(lang);
    const { data } = await s.addJob('recognize', blob);
    return data.text || '';
}

export async function closeOcrPool() {
    if (scheduler) { try { await scheduler.terminate(); } catch (e) { /* ignore */ } }
    scheduler = null; schedulerLang = '';
}

// ---- tiny IndexedDB cache (key = file name + size + page) ----
function openDb() {
    return new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') return reject(new Error('no idb'));
        const r = indexedDB.open('samir-ocr', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('pages');
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
    });
}
export async function cacheGet(key) {
    try {
        const db = await openDb();
        return await new Promise(res => { const q = db.transaction('pages').objectStore('pages').get(key); q.onsuccess = () => res(q.result); q.onerror = () => res(undefined); });
    } catch (e) { return undefined; }
}
export async function cacheSet(key, text) {
    try {
        const db = await openDb();
        await new Promise(res => { const t = db.transaction('pages', 'readwrite'); t.objectStore('pages').put(text, key); t.oncomplete = () => res(); t.onerror = () => res(); });
    } catch (e) { /* ignore */ }
}
