/**
 * PDF RAG Service - Retrieves and formats PDF chunks for LLM prompts
 * Ensures accurate, non-hallucinated responses by using only PDF content
 */

import { retrievePDFChunks, searchPDFChunks } from './pdfChunksService';
import { rewriteQuery } from './queryRewrite';

/**
 * Retrieve the passages that answer a question.
 * Signed-in students search the whole book with Postgres Arabic full-text search.
 * If the student's own words match nothing, the question is rewritten into textbook terms once and searched again.
 * Always includes the first chunk (cover and metadata) for questions about the document itself.
 */
export async function getRelevantChunksForQuery(userId, pdfId, query, topK = 5) {
    if (!userId || !pdfId || !query) {
        console.warn('Missing required parameters for chunk retrieval');
        return [];
    }

    let chunks = [];
    try {
        chunks = await searchPDFChunks(userId, pdfId, query, topK);
    } catch (error) {
        console.warn('Book search failed:', error);
    }

    if (!chunks || chunks.length === 0) {
        const terms = await rewriteQuery(query);
        if (terms) {
            try {
                chunks = await searchPDFChunks(userId, pdfId, terms, topK);
                if (chunks && chunks.length) console.log('Book search matched after rewriting the question');
            } catch (error) {
                console.warn('Book search failed after rewriting:', error);
            }
        }
    }

    let firstChunk = null;
    try {
        const first = await retrievePDFChunks(userId, pdfId, 1);
        if (first && first.length && (first[0].chunkId === 0 || first[0].chunk_id === 0)) {
            firstChunk = { text: first[0].text || first[0].chunk_text || '', chunkId: 0 };
        }
    } catch (error) {
        console.warn('Could not retrieve first chunk:', error);
    }

    if (firstChunk && !(chunks || []).some((c) => c.chunkId === 0)) {
        chunks = [firstChunk, ...(chunks || [])];
    }

    if (!chunks || chunks.length === 0) {
        try {
            chunks = await retrievePDFChunks(userId, pdfId, topK);
        } catch (error) {
            console.warn('Could not retrieve any chunks:', error);
            chunks = [];
        }
    }

    return chunks || [];
}

export function buildPDFPrompt(chunks, userQuery, pdfFileName, mode = 'tutor') {
    if (!chunks || chunks.length === 0) {
        return `I cannot answer your question because no relevant content was found in the uploaded document "${pdfFileName}". Please try rephrasing your question or upload a document that contains relevant information.`;
    }
    
    // Format chunks with clear section markers
    const chunksText = chunks.map((chunk, idx) => {
        return `[SECTION ${idx + 1}]\n${chunk.text.trim()}\n`;
    }).join('\n');
    
    // Strict instructions to prevent hallucinations
    const baseInstructions = `You are an AI assistant helping a student understand a document. 

CRITICAL RULES:
1. You MUST ONLY use information from the PDF sections provided below.
2. If the answer is not in the provided sections, say "I cannot find this information in the document. Please rephrase your question or check if the relevant section was uploaded."
3. DO NOT make up information, dates, numbers, or facts not explicitly stated in the PDF.
4. DO NOT use general knowledge unless it's directly related to clarifying the PDF content.
5. If asked about something not in the PDF, clearly state that it's not in the provided sections.

DOCUMENT: "${pdfFileName}"
USER QUESTION: "${userQuery}"

RELEVANT PDF SECTIONS:
${chunksText}

INSTRUCTIONS:
- Answer the user's question using ONLY the information from the sections above.
- Be accurate and factual.
- If the question cannot be answered from the provided sections, say so explicitly.
- Provide specific quotes or references from the sections when relevant.`;
    
    if (mode === 'detective') {
        return baseInstructions + `\n\n[GAME MODE] You are giving clues for a "Hidden Item Search" game. Guide the student to find specific information in the document without directly stating it.`;
    }
    
    return baseInstructions;
}

/**
 * Format chunks for WebLLM message format
 */
export function formatChunksForWebLLM(chunks, maxTokens = 3000) {
    if (!chunks || chunks.length === 0) return '';
    
    // Estimate tokens (roughly 4 characters per token)
    let formattedText = '';
    const maxChars = maxTokens * 4;
    
    for (const chunk of chunks) {
        const chunkText = `[Section]\n${chunk.text.trim()}\n\n`;
        if ((formattedText + chunkText).length > maxChars) {
            break; // Stop if adding this chunk would exceed token limit
        }
        formattedText += chunkText;
    }
    
    return formattedText.trim();
}

/**
 * Validate that response is based on provided chunks
 * Simple check - can be enhanced with more sophisticated validation
 */
export function validateResponseUsesChunks(response, chunks) {
    if (!chunks || chunks.length === 0) return false;
    
    // Check if response contains phrases that indicate it's not using the PDF
    const rejectionPhrases = [
        'i cannot find',
        'not in the document',
        'not provided',
        'not available in'
    ];
    
    const lowerResponse = response.toLowerCase();
    const hasRejectionPhrase = rejectionPhrases.some(phrase => 
        lowerResponse.includes(phrase)
    );
    
    // If response explicitly says it can't find info, that's actually good (honest)
    if (hasRejectionPhrase) return true;
    
    // Simple validation: Check if response contains words from chunks
    // This is a basic check - can be improved
    const chunkWords = new Set();
    chunks.forEach(chunk => {
        const words = chunk.text.toLowerCase().split(/\s+/);
        words.forEach(w => {
            if (w.length > 4) chunkWords.add(w); // Only longer words to reduce false positives
        });
    });
    
    const responseWords = new Set(response.toLowerCase().split(/\s+/));
    const overlap = Array.from(chunkWords).filter(w => responseWords.has(w));
    
    // If at least 5% of chunk words appear in response, consider it valid
    return overlap.length > chunkWords.size * 0.05;
}

