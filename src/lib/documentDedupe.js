// Recognising a document we have already read, for this user only.
//
// Two layers, and both must agree before anything is skipped:
//   1. file_sha256   - the same file, even with a different name.
//   2. text_print    - the same book exported again (different bytes, same first pages).
//
// Every query here is scoped to one user_id. Nothing is shared between accounts.
// If the fingerprint columns are missing (the migration has not been applied yet) every function
// returns null and the app simply processes the file as it does today. Nothing breaks.

import { fileSha256, textPrint, isSameDocument } from './pdfFingerprint.js';

const MISSING_COLUMN = '42703';

function missingColumn(error) {
    return !!error && (error.code === MISSING_COLUMN || /column .* does not exist/i.test(error.message || ''));
}

// 1) Same bytes: ask for the document this user already has under this exact file hash.
export async function findByFileHash(supabase, userId, fileSha) {
    if (!supabase || !userId || !fileSha) return null;
    const { data, error } = await supabase
        .from('pdf_metadata')
        .select('pdf_id, filename, file_sha256, text_print, total_pages')
        .eq('user_id', userId)
        .eq('file_sha256', fileSha)
        .limit(1);
    if (error) {
        if (!missingColumn(error)) console.warn('file-hash lookup failed:', error.message);
        return null;
    }
    return data && data[0] ? data[0] : null;
}

// 2) Same book, different bytes: compare the print of the first pages with this user's documents.
//    Only documents that actually have a print are compared, so a blank cover never becomes a match.
export async function findByTextSample(supabase, userId, sampleText, opts = {}) {
    if (!supabase || !userId || !sampleText) return null;
    const limit = opts.limit || 40;
    const { data, error } = await supabase
        .from('pdf_metadata')
        .select('pdf_id, filename, text_sample, text_print, total_pages')
        .eq('user_id', userId)
        .not('text_print', 'is', null)
        .order('uploaded_at', { ascending: false })
        .limit(limit);
    if (error) {
        if (!missingColumn(error)) console.warn('text-print lookup failed:', error.message);
        return null;
    }
    for (const row of data || []) {
        if (row.text_sample && isSameDocument(sampleText, row.text_sample)) return row;
    }
    return null;
}

// Store what we learned, so the next upload of this book can be recognised.
// text_sample is kept because the comparison needs the words, not only the hash.
export async function recordFingerprint(supabase, userId, { pdfId, filename, fileSize, fileSha, sampleText, totalPages }) {
    if (!supabase || !userId || !pdfId) return false;
    const print = sampleText ? await textPrint(sampleText) : null;
    const row = {
        user_id: userId,
        pdf_id: pdfId,
        filename: filename || 'file',
        file_size: fileSize || null,
        file_sha256: fileSha || null,
        text_print: print,
        text_sample: print ? String(sampleText).slice(0, 4000) : null,
        total_pages: totalPages || 0,
        uploaded_at: new Date().toISOString(),
    };
    const { error } = await supabase.from('pdf_metadata').upsert(row, { onConflict: 'user_id,pdf_id' });
    if (error) {
        if (!missingColumn(error)) console.warn('recording the fingerprint failed:', error.message);
        return false;
    }
    return true;
}

// The one call the upload flow makes. Returns the document to reuse, or null to process normally.
export async function findAlreadyProcessed(supabase, userId, file, sampleText) {
    if (!supabase || !userId || !file) return null;
    let sha = null;
    try { sha = await fileSha256(file); } catch (e) { console.warn('could not hash the file:', e?.message || e); }
    if (sha) {
        const byHash = await findByFileHash(supabase, userId, sha);
        if (byHash) return { ...byHash, matchedBy: 'file_sha256', fileSha: sha };
    }
    if (sampleText) {
        const byText = await findByTextSample(supabase, userId, sampleText);
        if (byText) return { ...byText, matchedBy: 'text_print', fileSha: sha };
    }
    return null;
}
