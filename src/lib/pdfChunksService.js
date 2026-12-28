// PDF Chunks Service - Handles PDF chunking and storage in Supabase
import { supabase } from './supabaseClient';

// Chunk size: Smaller for WebLLM/TinyLlama compatibility
// Default: 1000 chars (~250 tokens) - good balance for small models
// WebLLM/TinyLlama needs smaller chunks, API models can handle larger
const CHUNK_SIZE = 800; // Reduced from 1500 for better WebLLM support (800 chars ≈ 200 tokens)
const CHUNK_OVERLAP = 100; // Overlap between chunks for better context

/**
 * Split PDF text into chunks optimized for RAG
 */
export function splitIntoChunks(text, chunkSize = CHUNK_SIZE, overlap = CHUNK_OVERLAP) {
    const chunks = [];
    const words = text.split(/\s+/);
    
    for (let i = 0; i < words.length; i += chunkSize - overlap) {
        const chunk = words.slice(i, i + chunkSize).join(' ').trim();
        if (chunk.length > 0) {
            chunks.push({
                chunkId: chunks.length,
                text: chunk,
                startIndex: i,
                endIndex: Math.min(i + chunkSize, words.length),
                wordCount: chunk.split(/\s+/).length
            });
        }
    }
    
    return chunks;
}

/**
 * Store PDF chunks in Supabase
 */
// Replace a book's chunks outright. Used when the stored chunks were built from text the tutor
// must not trust any more (a text layer that reads as garbage, before the pages were read as pictures).
export async function replacePDFChunks(userId, pdfId, chunks) {
    if (!userId || userId.startsWith('guest-') || !pdfId) return { success: false, reason: 'no-user' };
    try {
        await supabase.from('pdf_chunks').delete().eq('user_id', userId).eq('pdf_id', pdfId);
    } catch (e) {
        console.warn('Clearing old chunks failed:', e?.message || e);
    }
    return storePDFChunks(userId, pdfId, chunks);
}

export async function storePDFChunks(userId, pdfId, chunks) {
    if (!userId || userId.startsWith('guest-')) {
        // Store in IndexedDB for guest users
        return storePDFChunksLocal(pdfId, chunks);
    }
    
    try {
        // PDF text extraction can leave NUL and other control characters; Postgres rejects the whole
        // batch with 22P05 ("unsupported Unicode escape sequence") when one chunk carries them.
        const cleanText = (t) => String(t || '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, ' ');

        const chunksToInsert = chunks.map(chunk => ({
            user_id: userId,
            pdf_id: pdfId,
            chunk_id: chunk.chunkId,
            chunk_text: cleanText(chunk.text),
            word_count: chunk.wordCount,
            start_index: chunk.startIndex,
            end_index: chunk.endIndex,
            created_at: new Date().toISOString()
        }));
        
        // Insert in batches of 100 to avoid Supabase limits
        const batchSize = 100;
        for (let i = 0; i < chunksToInsert.length; i += batchSize) {
            const batch = chunksToInsert.slice(i, i + batchSize);
            // Upsert: re-uploading the same file reuses its content-hash pdf_id, and a plain insert
            // then fails with 23505 duplicate key on (user_id, pdf_id, chunk_id).
            const { error } = await supabase
                .from('pdf_chunks')
                .upsert(batch, { onConflict: 'user_id,pdf_id,chunk_id' });
            
            if (error) {
                console.error(`Error inserting chunk batch ${i / batchSize + 1}:`, error);
                // Continue with next batch even if one fails
            }
        }
        
        return { success: true, chunksCount: chunks.length };
    } catch (error) {
        console.error('Error storing PDF chunks:', error);
        // Fallback to local storage
        return storePDFChunksLocal(pdfId, chunks);
    }
}

/**
 * Store PDF chunks in IndexedDB (for guest users or fallback)
 */
async function storePDFChunksLocal(pdfId, chunks) {
    try {
        const dbName = 'samir_pdf_chunks';
        const request = indexedDB.open(dbName, 1);
        
        request.onupgradeneeded = (event) => {
            const db = event.target.result;
            if (!db.objectStoreNames.contains('chunks')) {
                const objectStore = db.createObjectStore('chunks', { keyPath: ['pdfId', 'chunkId'] });
                objectStore.createIndex('pdfId', 'pdfId', { unique: false });
            }
        };
        
        return new Promise((resolve, reject) => {
            request.onsuccess = (event) => {
                const db = event.target.result;
                const transaction = db.transaction(['chunks'], 'readwrite');
                const store = transaction.objectStore('chunks');
                
                chunks.forEach(chunk => {
                    store.put({
                        pdfId,
                        chunkId: chunk.chunkId,
                        text: chunk.text,
                        wordCount: chunk.wordCount,
                        startIndex: chunk.startIndex,
                        endIndex: chunk.endIndex
                    });
                });
                
                transaction.oncomplete = () => resolve({ success: true, chunksCount: chunks.length });
                transaction.onerror = () => reject(transaction.error);
            };
            
            request.onerror = () => reject(request.error);
        });
    } catch (error) {
        console.error('Error storing PDF chunks locally:', error);
        return { success: false, error: error.message };
    }
}

/**
 * Retrieve PDF chunks from Supabase (for RAG)
 */
export async function retrievePDFChunks(userId, pdfId, limit = 50) {
    if (!userId || userId.startsWith('guest-')) {
        // Retrieve from IndexedDB for guest users
        return retrievePDFChunksLocal(pdfId, limit);
    }
    
    try {
        const { data, error } = await supabase
            .from('pdf_chunks')
            .select('chunk_id, chunk_text, word_count')
            .eq('user_id', userId)
            .eq('pdf_id', pdfId)
            .order('chunk_id', { ascending: true })
            .limit(limit);
        
        if (error) throw error;
        
        return data.map(chunk => ({
            chunkId: chunk.chunk_id,
            text: chunk.chunk_text,
            wordCount: chunk.word_count
        }));
    } catch (error) {
        console.error('Error retrieving PDF chunks:', error);
        // Fallback to local storage
        return retrievePDFChunksLocal(pdfId, limit);
    }
}

/**
 * Retrieve PDF chunks from IndexedDB
 */
async function retrievePDFChunksLocal(pdfId, limit) {
    try {
        const dbName = 'samir_pdf_chunks';
        const request = indexedDB.open(dbName, 1);
        // If this read runs before any save, create the store here too (an empty database without it breaks later saves).
        request.onupgradeneeded = (event) => {
            const db = event.target.result;
            if (!db.objectStoreNames.contains('chunks')) {
                const objectStore = db.createObjectStore('chunks', { keyPath: ['pdfId', 'chunkId'] });
                objectStore.createIndex('pdfId', 'pdfId', { unique: false });
            }
        };
        
        return new Promise((resolve, reject) => {
            request.onsuccess = (event) => {
                const db = event.target.result;
                if (!db.objectStoreNames.contains('chunks')) { db.close(); resolve([]); return; }
                const transaction = db.transaction(['chunks'], 'readonly');
                const store = transaction.objectStore('chunks');
                const index = store.index('pdfId');
                const query = index.getAll(pdfId);
                
                query.onsuccess = () => {
                    const chunks = query.result
                        .slice(0, limit)
                        .map(chunk => ({
                            chunkId: chunk.chunkId,
                            text: chunk.text,
                            wordCount: chunk.wordCount
                        }));
                    resolve(chunks);
                };
                
                query.onerror = () => reject(query.error);
            };
            
            request.onerror = () => reject(request.error);
        });
    } catch (error) {
        console.error('Error retrieving PDF chunks locally:', error);
        return [];
    }
}

/**
 * Search the book for a question.
 * Signed-in students: Arabic full-text search inside Postgres (match_chunks) over the WHOLE book.
 * Guests: the same scoring in the browser over their own IndexedDB chunks.
 * Returns [] when nothing matches, so the caller can retry with rewritten search terms.
 */
/**
 * Search the book's own page rows with Postgres Arabic full-text search.
 * This is the search the tutor answers from: the pages are the truth, so there is no stored
 * copy that can lag behind them. Same scoring and same synonym expansion as match_chunks.
 */
export async function searchBookPages(userId, pdfId, query, topK = 5) {
    if (!userId || !pdfId || !query || !String(query).trim() || userId.startsWith('guest-')) return [];
    const limit = Math.max(1, Math.min(Number(topK) || 5, 20));
    try {
        const { data, error } = await supabase.rpc('match_pages', { p_pdf: pdfId, p_query: query, p_limit: limit });
        if (error) throw error;
        return (data || []).map((row) => ({
            text: `--- Page ${row.page_no} ---\n${row.page_text || ''}`,
            page: row.page_no,
            chunkId: row.page_no,
            score: row.score,
            matched: row.matched,
            bestScore: row.best_score,
        }));
    } catch (e) {
        console.warn('Page search failed:', e?.message || e);
        return [];
    }
}

export async function searchPDFChunks(userId, pdfId, query, topK = 5) {
    if (!pdfId || !query || !query.trim()) return [];
    const limit = Math.max(1, Math.min(Number(topK) || 5, 20));

    if (userId && !userId.startsWith('guest-')) {
        try {
            const { data, error } = await supabase.rpc('match_chunks', {
                p_pdf: pdfId,
                p_query: query,
                p_limit: limit,
            });
            if (error) throw error;
            return (data || []).map((row) => ({
                text: row.chunk_text,
                chunkId: row.chunk_id,
                score: row.score,
            }));
        } catch (error) {
            console.warn('Book search failed:', error);
            return [];
        }
    }

    return searchLocalChunks(pdfId, query, limit);
}

const ARABIC_DIACRITICS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;

function normalizeArabic(text) {
    return String(text || '')
        .replace(ARABIC_DIACRITICS, '')
        .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627')
        .replace(/\u0649/g, '\u064A')
        .replace(/\u0624/g, '\u0648')
        .replace(/\u0626/g, '\u064A')
        .replace(/\u0629/g, '\u0647')
        .replace(/[^\u0621-\u064Aa-zA-Z0-9\s]/g, ' ')
        .toLowerCase();
}

function queryTerms(query) {
    return [...new Set(normalizeArabic(query).split(/\s+/).filter((w) => w.length > 2))];
}

/** Guest search: every chunk the guest has stored, scored in the browser. */
async function searchLocalChunks(pdfId, query, limit) {
    try {
        const chunks = await retrievePDFChunksLocal(pdfId, 100000);
        if (!chunks.length) return [];
        const terms = queryTerms(query);
        if (!terms.length) return [];
        return chunks
            .map((chunk) => {
                const text = normalizeArabic(chunk.text);
                const matched = terms.filter((t) => text.includes(t)).length;
                const hits = terms.reduce((sum, t) => sum + (text.split(t).length - 1), 0);
                return { text: chunk.text, chunkId: chunk.chunkId, matched, hits };
            })
            .filter((c) => c.matched > 0)
            .sort((a, b) => b.matched - a.matched || b.hits - a.hits || a.chunkId - b.chunkId)
            .slice(0, limit)
            .map((c) => ({ text: c.text, chunkId: c.chunkId, score: c.matched }));
    } catch (error) {
        console.warn('Local book search failed:', error);
        return [];
    }
}
