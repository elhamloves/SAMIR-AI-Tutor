/**
 * PDF Backend Service
 * Communicates with Python backend for PDF processing
 */

const STORE_KEY = 'samir_pdf_backend_url';
const DEFAULT_URL = import.meta.env.VITE_PDF_BACKEND_URL || '';

// The fast PDF server (Python, PyMuPDF + pytesseract). Set from the app (saved in this browser),
// or with VITE_PDF_BACKEND_URL at build time. On a computer running the app locally, localhost:5001 is tried.
export function getBackendUrl() {
    let u = '';
    try { u = (localStorage.getItem(STORE_KEY) || '').trim(); } catch (e) { /* ignore */ }
    if (!u) u = DEFAULT_URL;
    if (!u && typeof location !== 'undefined' && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) u = 'http://localhost:5001';
    return u.replace(/\/+$/, '');
}
export function hasCustomBackendUrl() {
    try { return !!(localStorage.getItem(STORE_KEY) || '').trim(); } catch (e) { return false; }
}
export function setBackendUrl(u) {
    try { if (u) localStorage.setItem(STORE_KEY, u.trim()); else localStorage.removeItem(STORE_KEY); } catch (e) { /* ignore */ }
}
export function configureBackendUrl(lang) {
    const cur = getBackendUrl();
    const msg = lang === 'ar'
        ? 'عنوان سيرفر PDF السريع (مثلًا https://xxxx.trycloudflare.com). اتركيه فارغًا إن لم ترغبي في استخدامه:'
        : 'Fast PDF server address (for example https://xxxx.trycloudflare.com). Leave empty to turn it off:';
    const v = window.prompt(msg, cur);
    if (v === null) return null;
    const t = v.trim();
    if (t && !/^https?:\/\//i.test(t)) { window.alert(lang === 'ar' ? 'العنوان لازم يبدأ بـ http:// أو https://' : 'The address must start with http:// or https://'); return null; }
    setBackendUrl(t);
    return t;
}
const PDF_BACKEND_URL_GETTER = getBackendUrl;

/**
 * Process PDF using Python backend
 * @param {File} file - PDF file
 * @returns {Promise<Object>} Processed PDF data
 */
export async function processPDFWithBackend(file) {
    try {
        const formData = new FormData();
        formData.append('file', file);
        formData.append('filename', file.name);

        console.log(`📤 Sending PDF to backend: ${file.name} (${file.size} bytes)`);

        const response = await fetch(`${PDF_BACKEND_URL_GETTER()}/process-pdf`, {
            method: 'POST',
            body: formData
        });

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({ error: 'Unknown error' }));
            throw new Error(errorData.error || `HTTP ${response.status}: ${response.statusText}`);
        }

        const result = await response.json();

        if (!result.success) {
            throw new Error(result.error || 'PDF processing failed');
        }

        console.log('✅ PDF processed successfully by backend');
        console.log(`  - PDF ID: ${result.data.pdf_id}`);
        console.log(`  - Pages: ${result.data.total_pages}`);
        console.log(`  - Title: ${result.data.metadata.detected_title || result.data.metadata.title || 'N/A'}`);
        console.log(`  - Authors: ${result.data.metadata.detected_authors?.join(', ') || result.data.metadata.author || 'N/A'}`);
        console.log(`  - Chunks: ${result.data.chunks.length}`);
        console.log(`  - Text length: ${result.data.full_text.length}`);

        return result.data;
    } catch (error) {
        console.error('❌ Error processing PDF with backend:', error);
        throw error;
    }
}

/**
 * Check if backend is available
 * @returns {Promise<boolean>}
 */
export async function checkBackendHealth() {
    if (!getBackendUrl()) return false;
    try {
        const response = await fetch(`${PDF_BACKEND_URL_GETTER()}/health`, {
            method: 'GET',
            signal: AbortSignal.timeout(3000) // 3 second timeout
        });
        return response.ok;
    } catch (error) {
        console.warn('Backend health check failed:', error);
        return false;
    }
}

