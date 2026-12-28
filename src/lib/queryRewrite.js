// Turns a student's question into textbook search terms, but only when the plain search found nothing.
// Never blocks the answer: any failure or slowness returns '' and the caller keeps the plain search.
import { supabase } from './supabaseClient';

const REWRITE_TIMEOUT_MS = 4000;
const MAX_TERMS = 12;

const META_WORDS = new Set([
    'كلمات', 'البحث', 'الكلمات', 'المفتاحية', 'ملاحظة', 'الإجابة', 'الجواب',
    'search', 'terms', 'keywords', 'note', 'answer',
]);

/** Keep only the search terms: drop the model's chatter, bullets, quotes and duplicates. */
export function cleanSearchTerms(raw) {
    let text = String(raw || '').trim();
    if (!text) return '';
    // The model sometimes prefixes "كلمات البحث:" - keep what follows the last colon.
    const colon = text.lastIndexOf(':');
    if (colon >= 0 && text.length - colon > 3) text = text.slice(colon + 1);
    const words = text
        .replace(/[^\u0621-\u064Aa-zA-Z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length > 1 && !META_WORDS.has(w));
    return [...new Set(words)].slice(0, MAX_TERMS).join(' ');
}

export async function rewriteQuery(question) {
    if (!question || !question.trim()) return '';
    try {
        const { data: { session } = {} } = await supabase.auth.getSession();
        if (!session?.access_token) return ''; // guests search their own chunks locally
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), REWRITE_TIMEOUT_MS);
        try {
            const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/ai-chat`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${session.access_token}`,
                    'apikey': import.meta.env.VITE_SUPABASE_ANON_KEY,
                },
                body: JSON.stringify({ mode: 'rewrite', messages: [{ role: 'user', content: question }] }),
                signal: controller.signal,
            });
            if (!response.ok) return '';
            const data = await response.json();
            return cleanSearchTerms(data?.terms);
        } finally {
            clearTimeout(timer);
        }
    } catch (error) {
        console.warn('Search-term rewrite skipped:', error?.message || error);
        return '';
    }
}
