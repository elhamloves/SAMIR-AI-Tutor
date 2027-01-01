import React, { useState, useEffect, useCallback, useRef, Component } from 'react';
// Judge demo mode (competition judging only). One module, one switch: see ./judgeDemo/index.jsx.
import { JUDGE_DEMO_ENABLED, isJudgeDemoEntry, JudgeDemoEntry, JudgeDemoEntryLink } from './judgeDemo/index.jsx';
import { supabase, backendConfigured } from './lib/supabaseClient';
import { wantsImages, wantsPicture, renderForQuestion, askVision, splitBeyond, containsMath, hasVerdict, verifyNumbers, MAX_VISION_PAGES, pagesFromQuestion, looksLikeNotFound } from './lib/visionService';
import { SUBJECTS, guessSubject, subjectLabel, subjectTabsFor } from './lib/subjectTabs';

// One stable id per browser, so a visitor who is not signed in still gets a per-device daily
// allowance instead of being refused. Nothing about the person is stored in it.
import SAMIR_DEVICE_ID from './lib/deviceId';

// The original uploaded file stays in memory (not saved) so page images can be rendered for picture questions.
let lastUploadedFile = null;
import { webllmService } from './lib/webllmService';
import { embeddingsService } from './lib/embeddingsService';
import { splitIntoChunks, storePDFChunks, searchPDFChunks, searchBookPages } from './lib/pdfChunksService';
import { getCachedQuery, setCachedQuery } from './lib/queryCache';
import { getRelevantChunksForQuery, buildPDFPrompt } from './lib/pdfRAGService';
import { passagesFromBookText, normalizeArabic } from './lib/pageTextSearch';
import { rewriteQuery } from './lib/queryRewrite';
import { getStrictPDFPrompt, formatForWebLLM, validatePDFChunksExist, detectMode } from './lib/strictPDFChat';
import { detectLanguage } from './lib/languageDetector';
import { logQuestion, logPages, startStudyClock, setStudyClockUser, citedPages } from './lib/studyStats';
import { setStoreUser } from './studyStore';
import Tesseract from 'tesseract.js';
import Privacy from './Privacy.jsx';
import Pricing from './Pricing.jsx';
import Terms from './Terms.jsx';
import Refund from './Refund.jsx';
import Account from './Account.jsx';
import Exam from './Exam.jsx';
import { pagesFor, bottomTabsFor } from './accountTypes.js';
import { processPDFWithBackend, checkBackendHealth, getBackendUrl, hasCustomBackendUrl } from './lib/pdfBackendService';
import { ocrBlob, ocrWorkerCount, cacheGet, cacheSet } from './lib/ocrPool';
import { isSuspect, choosePageText, pageImageRegions, OCR_RENDER_SCALE, OCR_LANG, SHORT_TEXT_CHARS, IMAGE_COVERAGE_THRESHOLD, looksUnreadable } from './lib/arabicTextQuality';
import { readPagesInBatches, readImageText } from './lib/scannedBookRunner';
import { getCoverage, rebuildBookText, rebuildTrustedBookText, savePageResults, bestPagesForQuery } from './lib/pdfPageState';
import { storePDFMetadata, getPDFMetadata } from './lib/pdfMetadataService';
import LoadingState from './components/LoadingState';
import WeeklySummary from './components/WeeklySummary.jsx';
import StatCard from './components/StatCard';
import SummaryCard from './components/SummaryCard';
import AboutMode from './components/AboutMode';
import ChatInterface from './components/ChatInterface';
import Detective from './components/Detective';
// The PDF reader's worker comes from our own build, so its address always matches the files in the
// deployment that is serving the page. A stable copy in public/ is the fallback.
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

const PDF_WORKER_URL = pdfWorkerUrl;
const PDF_WORKER_FALLBACK = '/pdf.worker.min.mjs';

// Load the PDF reader. One failed import (a flaky network or a deploy landing mid-upload) is retried
// once instead of failing the upload.
let pdfJsLoadPromise = null;
const loadPdfJs = async () => {
    if (!pdfJsLoadPromise) {
        pdfJsLoadPromise = (async () => {
            let lib;
            try {
                lib = await import('pdfjs-dist');
            } catch (firstError) {
                console.warn('PDF reader import failed once, retrying:', firstError?.message || firstError);
                await new Promise((resolve) => setTimeout(resolve, 500));
                lib = await import('pdfjs-dist');
            }
            if (!lib.GlobalWorkerOptions.workerSrc) lib.GlobalWorkerOptions.workerSrc = PDF_WORKER_URL;
            return lib;
        })().catch((e) => { pdfJsLoadPromise = null; throw e; });
    }
    return pdfJsLoadPromise;
};

// --- What the student sees for an uploaded file -----------------------------
// Some files arrive named with an opaque token instead of a name. Show the real name
// when there is one, and never a hash or an encoded string.
const RANDOM_TAIL = /^(?=.*[0-9])(?=.*[a-f])[0-9a-f]{6,}$/i;              // a4b92f12
const RANDOM_TOKEN = /^(?=.*[0-9])(?=.*[A-Z])(?=.*[a-z])[A-Za-z0-9]{8,}$/; // YnZbonBkWGtgRrID77
const prettySize = (bytes) => {
    const b = Number(bytes) || 0;
    if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
    if (b >= 1024) return `${Math.max(1, Math.round(b / 1024))} KB`;
    return `${b} B`;
};
const prettyFileName = (rawName, lang = 'en', kind = 'file') => {
    let name = String(rawName || '').split(/[\\/]/).pop().trim();
    if (/%[0-9A-Fa-f]{2}/.test(name)) { try { name = decodeURIComponent(name); } catch (e) { /* keep it as it is */ } }
    const dot = name.lastIndexOf('.');
    let stem = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : '';
    stem = stem.replace(/\s*\(\d+\)\s*$/, '').trim(); // "name (2)" is a copy marker, not a name
    // A download adds a random tail: DOC-20261222-WA0056-a4b92f12.pdf is DOC-20261222-WA0056.pdf.
    for (let i = 0; i < 4; i += 1) {
        const tail = stem.match(/[-_ .]([^-_ .]+)$/);
        if (!tail || !(RANDOM_TAIL.test(tail[1]) || RANDOM_TOKEN.test(tail[1]))) break;
        stem = stem.slice(0, stem.length - tail[0].length);
    }
    // A name that is nothing but a token is no name: say what the file is instead.
    const stillToken = !stem || RANDOM_TOKEN.test(stem) || (/^[A-Za-z0-9+/=]{18,}$/.test(stem) && !/[-_ .]/.test(stem));
    if (stillToken) {
        if (lang === 'ar') return kind === 'pdf' ? 'ملف PDF' : (kind === 'image' ? 'صورة' : 'ملفك');
        if (lang === 'es') return kind === 'pdf' ? 'Archivo PDF' : (kind === 'image' ? 'Foto' : 'Tu archivo');
        return kind === 'pdf' ? 'PDF file' : (kind === 'image' ? 'Photo' : 'Your file');
    }
    const shown = `${stem}${ext}`;
    return shown.length > 60 ? `${shown.slice(0, 57)}…` : shown;
};
const fileNameKind = (file) => {
    const n = String(file?.name || '');
    if (/pdf/i.test(file?.type || '') || /\.pdf$/i.test(n)) return 'pdf';
    if (/^image\//i.test(file?.type || '')) return 'image';
    return 'file';
};

// --- GLOBAL ERROR HANDLERS (Force all errors to show in console) ---
window.onerror = function (msg, url, line, col, error) {
    console.error('Global error:', msg, url, line, col, error);
    return false;
};

window.onunhandledrejection = function (e) {
    console.error('Unhandled promise rejection:', e.reason);
    e.preventDefault();
};

// --- Global Environment Variables ---

// Firebase removed for local-first fallback

// Ollama Model and Host (set VITE_OLLAMA_MODEL and VITE_OLLAMA_HOST in .env)
// AI calls go through the secure server function (ai-chat). No key lives in the browser.

// A signed-out visitor gets a stable id on this device, so the server can count their free
// questions and stop them at the daily limit. No student data is touched for a guest.
const guestId = () => {
    try {
        let id = localStorage.getItem('samir_guest_id');
        if (!id) {
            id = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : `g-${Date.now()}-${Math.random().toString(16).slice(2)}`;
            localStorage.setItem('samir_guest_id', id);
        }
        return id;
    } catch (_) { return ''; }
};
const SERVER_AI_READY = true; // AI runs on our secure server function; no key in the browser
// Model names the server knows about. The server picks the real model from its own settings.
// The extraction writes header blocks ([DOCUMENT_METADATA] ...) at the top of the text. A small
// model reads them as content and can echo them back as the answer, so they are removed before
// the text is chunked or shown to the model.
const stripDocHeaders = (txt) => String(txt || '')
    .replace(/\[DOCUMENT_METADATA\][\s\S]*?\[\/DOCUMENT_METADATA\]/gi, '')
    .replace(/\[BOOK_STRUCTURE\][\s\S]*?\[\/BOOK_STRUCTURE\]/gi, '')
    .replace(/\[NAVIGATION_GUIDE\][\s\S]*?\[\/NAVIGATION_GUIDE\]/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

const AI_MODEL_EN = 'openai/gpt-oss-120b';
const AI_MODEL_AR = 'openai/gpt-oss-120b';

// --- Ollama API Configuration ---
// GEMINI_MODEL is no longer used
// API_URL is no longer used, we will use specific Ollama endpoints

// --- Multilingual Support ---
const translations = {
        en: {
            app_title: "Samir",
            tab_tutor: "Tutor",
            tab_quiz: "Quiz",
            tab_tracker: "Tracker",
            tab_schedule: "Schedule",
            tab_groups: "Groups",
            tab_community: "Community",
            sign_out: "Sign Out",
            welcome_message: "Hello! I am Samir, your AI Tutor. Upload a PDF or document to begin an interactive learning session.",
            upload_file: "Upload PDF/Document",
            generate_quiz: "Generate Quiz",
            enter_message: "Enter your message...",
            loading: "Loading...",
            error_prefix: "Error:",
            success_prefix: "Success:",
            profile_editor_title: "Update Profile",
            name_label: "Name",
            detective_id_label: "Detective ID",
            save_profile: "Save Profile",
            reset_local_data: "Reset Local Data",
            quiz_title: "Quiz",
            quiz_question: "Question",
            quiz_submit: "Submit Answer",
            quiz_next: "Next Question",
            quiz_finish: "Finish Quiz",
            quiz_results: "Quiz Results",
            quiz_score: "Score",
            quiz_time: "Time Taken",
            quiz_correct: "Correct",
            quiz_incorrect: "Incorrect",
            tracker_title: "Tracker",
            tracker_last_quiz: "Last Quiz",
            tracker_weaknesses: "Top Weaknesses",
            tracker_strengths: "Top Strengths",
            schedule_title: "Schedule",
            groups_title: "Groups",
            community_title: "Community",
            language_select: "Language",
            mode_tutor: "Tutor Mode",
            mode_detective: "Hunt Mode",
            send: "Send",
            of: "of",
            quiz_ready_message: "A new structured quiz is ready! Head over to the **Quiz** tab to begin your test.",
            error_ai_communication: "Error communicating with the AI. Please try again in a moment.",
            error_quiz_json_fail: "Quiz generation failed: Invalid JSON structure returned by AI. Raw text: ",
            error_quiz_empty: "Quiz generation failed: AI returned an empty or unexpected JSON array.",
            error_quiz_invalid_response: "Failed to generate quiz: The AI returned an invalid response. Please try again or simplify your document content.",
            error_file_processing: "Error processing file: {error}",
            error_unsupported_file: "Unsupported file type. Please upload a PDF or text file.",
            error_empty_file: "The uploaded file appears to be empty.",
            error_file_unreadable: "This file could not be read. Its text came out as scattered letters and symbols, and reading the pages as images did not work either. Please upload a clearer scan or a clear photo of the pages.",
            file_read_as_images: "File '{fileName}' ({fileSize}) is ready. Its text cannot be read directly, so Samir will look at the page images to answer your questions.",
            error_photo_needs_signin: "Reading a photo or a page image needs an account. Sign in (it is free) and ask again: Samir reads the picture itself instead of guessing from text.",
            photo_ready_message: "Photo '{fileName}' ({fileSize}) is ready. Samir reads the picture itself to answer your questions.",
            error_file_too_large: "This file is over 100 MB, which is more than the app can read. Try a smaller file.",
            error_file_needs_server: "This file is over 60 MB, which is too big to read on a phone. Try a smaller file.",
            file_processed_success: "File '{fileName}' processed successfully!",
            file_loaded_message: "File '{fileName}' ({fileSize}) has been loaded. You can now ask questions about it.",
            file_pages_picked_up: "The {pages} pages you had already read are still here, so Samir carries on from where you stopped.",
            mode_label: "Mode",
        },
        ar: {
            app_title: "سمير: معلم الذكاء الاصطناعي المجاني وغير المتصل",
            tab_tutor: "معلم الذكاء الاصطناعي",
            tab_quiz: "اختبار منظم",
            tab_tracker: "متتبع التقدم",
            tab_schedule: "الجدول الزمني",
            tab_groups: "المجموعات",
            tab_community: "المجتمع",
            sign_out: "تسجيل الخروج",
            welcome_message: "مرحباً! أنا سمير، معلمك بالذكاء الاصطناعي. قم بتحميل ملف PDF أو مستند لبدء جلسة تعلم تفاعلية.",
            upload_file: "تحميل ملف PDF/مستند",
            generate_quiz: "إنشاء اختبار",
            enter_message: "أدخل رسالتك...",
            loading: "جارٍ التحميل...",
            error_prefix: "خطأ:",
            success_prefix: "نجاح:",
            profile_editor_title: "تحديث الملف الشخصي",
            name_label: "الاسم",
            detective_id_label: "معرف المحقق",
            save_profile: "حفظ الملف الشخصي",
            reset_local_data: "إعادة تعيين البيانات المحلية",
            quiz_title: "اختبار منظم",
            quiz_question: "سؤال",
            quiz_submit: "إرسال الإجابة",
            quiz_next: "السؤال التالي",
            quiz_finish: "إنهاء الاختبار",
            quiz_results: "نتائج الاختبار",
            quiz_score: "النتيجة",
            quiz_time: "الوقت المستغرق",
            quiz_correct: "صحيح",
            quiz_incorrect: "غير صحيح",
            tracker_title: "متتبع التقدم",
            tracker_last_quiz: "آخر اختبار",
            tracker_weaknesses: "نقاط الضعف الرئيسية",
            tracker_strengths: "نقاط القوة الرئيسية",
            schedule_title: "الجدول الزمني",
            groups_title: "المجموعات",
            community_title: "المجتمع",
            language_select: "اللغة",
            mode_tutor: "وضع المعلم",
            mode_detective: "وضع البحث",
            send: "إرسال",
            of: "من",
            quiz_ready_message: "اختبار منظم جديد جاهز! انتقل إلى علامة التبويب **الاختبار المنظم** لبدء الاختبار.",
            error_ai_communication: "خطأ في الاتصال بالذكاء الاصطناعي. يُرجى إعادة المحاولة بعد لحظة.",
            error_quiz_json_fail: "فشل إنشاء الاختبار: هيكل JSON غير صالح تم إرجاعه بواسطة الذكاء الاصطناعي. النص الخام: ",
            error_quiz_empty: "فشل إنشاء الاختبار: أرجع الذكاء الاصطناعي مصفوفة JSON فارغة أو غير متوقعة.",
            error_quiz_invalid_response: "فشل إنشاء الاختبار: أرجع الذكاء الاصطناعي استجابة غير صالحة. يرجى المحاولة مرة أخرى أو تبسيط محتوى المستند.",
            error_file_processing: "خطأ في معالجة الملف: {error}",
            error_unsupported_file: "نوع الملف غير مدعوم. يرجى تحميل ملف PDF أو ملف نصي.",
            error_empty_file: "يبدو أن الملف المرفوع فارغ.",
            error_file_unreadable: "لم أتمكن من قراءة هذا الملف. النص المستخرج حروف ورموز متفرقة، ولم أتمكن من قراءته من الصور أيضًا. ارفع سكانًا أوضح أو صورة واضحة للصفحات.",
            file_read_as_images: "الملف '{fileName}' ({fileSize}) جاهز. نصه غير مقروء مباشرة، لذا سينظر سمير إلى صور الصفحات للإجابة عن أسئلتك.",
            error_photo_needs_signin: "قراءة صورة أو صفحة مصوّرة تحتاج إلى حساب. سجّل الدخول (مجاني) واسأل مرة أخرى: سمير يقرأ الصورة نفسها بدلًا من التخمين من النص.",
            photo_ready_message: "الصورة '{fileName}' ({fileSize}) جاهزة. سمير يقرأ الصورة نفسها للإجابة عن أسئلتك.",
            error_file_too_large: "الملف كبير جداً. الحد الأقصى لحجم الملف هو 100 ميجابايت.",
            error_file_needs_server: "الملف أكبر من ٦٠ ميجابايت، وهو أكبر من أن يقرأه التطبيق على الهاتف. اختاري ملفًا أصغر.",
            file_processed_success: "تم معالجة الملف '{fileName}' بنجاح!",
            file_loaded_message: "تم تحميل الملف '{fileName}' ({fileSize}). يمكنك الآن طرح الأسئلة حوله.",
            file_pages_picked_up: "الصفحات التي قرأتها من قبل ({pages} صفحة) محفوظة، ويكمل سمير من حيث توقفت.",
            mode_label: "الوضع",
        },
        es: {
            app_title: "Samir: El Tutor de IA Gratuito y sin Conexión",
            tab_tutor: "Tutor de IA",
            tab_quiz: "Cuestionario Estructurado",
            tab_tracker: "Seguimiento de Progreso",
            tab_schedule: "Horario",
            tab_groups: "Grupos",
            tab_community: "Comunidad",
            sign_out: "Cerrar Sesión",
            welcome_message: "¡Hola! Soy Samir, tu Tutor de IA. Sube un PDF o documento para comenzar una sesión de aprendizaje interactiva.",
            upload_file: "Subir PDF/Documento",
            generate_quiz: "Generar Cuestionario",
            enter_message: "Escribe tu mensaje...",
            loading: "Cargando...",
            error_prefix: "Error:",
            success_prefix: "Éxito:",
            profile_editor_title: "Actualizar Perfil",
            name_label: "Nombre",
            detective_id_label: "ID de Detective",
            save_profile: "Guardar Perfil",
            reset_local_data: "Restablecer Datos Locales",
            quiz_title: "Cuestionario Estructurado",
            quiz_question: "Pregunta",
            quiz_submit: "Enviar Respuesta",
            quiz_next: "Siguiente Pregunta",
            quiz_finish: "Finalizar Cuestionario",
            quiz_results: "Resultados del Cuestionario",
            quiz_score: "Puntuación",
            quiz_time: "Tiempo Empleado",
            quiz_correct: "Correcto",
            quiz_incorrect: "Incorrecto",
            tracker_title: "Seguimiento de Progreso",
            tracker_last_quiz: "Último Cuestionario",
            tracker_weaknesses: "Principales Debilidades",
            tracker_strengths: "Principales Fortalezas",
            schedule_title: "Horario",
            groups_title: "Grupos",
            community_title: "Comunidad",
            language_select: "Idioma",
            mode_tutor: "Modo Tutor",
            mode_detective: "Modo Caza",
            send: "Enviar",
            of: "de",
            quiz_ready_message: "¡Un nuevo cuestionario estructurado está listo! Dirígete a la pestaña **Cuestionario Estructurado** para comenzar tu prueba.",
            error_ai_communication: "Error de comunicación con la IA. Inténtalo de nuevo en un momento.",
            error_quiz_json_fail: "Fallo en la generación del cuestionario: la IA devolvió una estructura JSON no válida. Texto sin procesar: ",
            error_quiz_empty: "Fallo en la generación del cuestionario: la IA devolvió una matriz JSON vacía o inesperada.",
            error_quiz_invalid_response: "Fallo en la generación del cuestionario: la IA devolvió una respuesta no válida. Inténtalo de nuevo o simplifica el contenido de tu documento.",
            error_file_processing: "Error al procesar el archivo: {error}",
            error_unsupported_file: "Tipo de archivo no compatible. Por favor, sube un archivo PDF o de texto.",
            error_empty_file: "El archivo subido parece estar vacío.",
            error_file_unreadable: "No se pudo leer este archivo. Su texto salió como letras y símbolos sueltos, y leer las páginas como imágenes tampoco funcionó. Sube un escaneo más claro o una foto clara de las páginas.",
            file_read_as_images: "El archivo '{fileName}' ({fileSize}) está listo. Su texto no se puede leer directamente, así que Samir mirará las imágenes de las páginas para responder.",
            error_photo_needs_signin: "Leer una foto o una página escaneada necesita una cuenta. Inicia sesión (es gratis) y vuelve a preguntar: Samir lee la imagen misma en vez de adivinar desde el texto.",
            photo_ready_message: "La foto '{fileName}' ({fileSize}) está lista. Samir lee la imagen para responder a tus preguntas.",
            error_file_too_large: "El archivo es demasiado grande. El tamaño máximo es de 100 MB.",
            error_file_needs_server: "Este archivo pesa más de 60 MB, demasiado para leerlo en el teléfono. Prueba con un archivo más pequeño.",
            file_processed_success: "¡Archivo '{fileName}' procesado con éxito!",
            file_loaded_message: "El archivo '{fileName}' ({fileSize}) ha sido cargado. Ahora puedes hacer preguntas sobre él.",
            file_pages_picked_up: "Las {pages} páginas que ya habías leído siguen aquí, así que Samir continúa donde lo dejaste.",
            mode_label: "Modo",
        }
};

// --- Utility Functions ---

/** Converts file data to base64 for use in the Gemini API. */
const fileToGenerativePart = (file) => {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            const base64Data = reader.result.split(',')[1];
            resolve({
                inlineData: {
                    data: base64Data,
                    mimeType: file.type,
                },
            });
        };
        reader.onerror = (error) => reject(error);
        reader.readAsDataURL(file);
    });
};

// Safe ID generator (fallback if crypto.randomUUID is unavailable)
const generateId = () => {
    try { return crypto?.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2,10)}`; } catch { return `${Date.now()}-${Math.random().toString(36).slice(2,10)}`; }
};

// Simple i18n strings (en, ar, es)
const tDict = {
    en: {
        tabs: { tutor: 'Tutor Mode', detective: 'Detective Clue Chat', quiz: 'Quiz', tracker: 'Tracker Dashboard', chats: 'Chats', schedule: 'Schedule', groups: 'Groups', community: 'Community', about: 'About/Contact' },
        schedule: { date: 'Date', importPhoto: 'Import (Photo)', subject: 'Subject', task: 'Task', start: 'Start', end: 'End', add: 'Add', checklistFor: 'Checklist for', noItems: 'No items yet.', remove: 'Remove', dailyReport: 'Daily Report', copyReport: 'Copy Report', importing: 'Importing from image...' },
        settings: { title: 'Study Preferences', schoolEnd: 'School ends at', sleepAt: 'Sleep at', save: 'Save', generate: 'Generate Plan' },
        gen: { created: 'Created', enterGroup: 'Enter a group name' }
    },
    ar: {
        tabs: { tutor: 'وضع المعلم', detective: 'دردشة الأدلة', quiz: 'اختبار منظم', tracker: 'لوحة التتبع', chats: 'الدردشات', schedule: 'الجدول', groups: 'المجموعات', community: 'المجتمع', about: 'من نحن/اتصل بنا' },
        schedule: { date: 'التاريخ', importPhoto: 'استيراد (صورة)', subject: 'المادة', task: 'المهمة', start: 'البدء', end: 'الانتهاء', add: 'إضافة', checklistFor: 'قائمة المهام لـ', noItems: 'لا توجد عناصر.', remove: 'حذف', dailyReport: 'تقرير يومي', copyReport: 'نسخ التقرير', importing: 'جارٍ الاستيراد من الصورة...' },
        settings: { title: 'تفضيلات الدراسة', schoolEnd: 'نهاية المدرسة الساعة', sleepAt: 'النوم الساعة', save: 'حفظ', generate: 'إنشاء خطة' },
        gen: { created: 'تم الإنشاء', enterGroup: 'أدخل اسم المجموعة' }
    },
    es: {
        tabs: { tutor: 'Modo Tutor', detective: 'Chat de Pistas', quiz: 'Cuestionario', tracker: 'Panel de Seguimiento', chats: 'Chats', schedule: 'Horario', groups: 'Grupos', community: 'Comunidad', about: 'Acerca de/Contacto' },
        schedule: { date: 'Fecha', importPhoto: 'Importar (Foto)', subject: 'Materia', task: 'Tarea', start: 'Inicio', end: 'Fin', add: 'Agregar', checklistFor: 'Lista para', noItems: 'Sin elementos.', remove: 'Eliminar', dailyReport: 'Informe Diario', copyReport: 'Copiar Informe', importing: 'Importando desde imagen...' },
        settings: { title: 'Preferencias de Estudio', schoolEnd: 'Termina la escuela a las', sleepAt: 'Dormir a las', save: 'Guardar', generate: 'Generar Plan' },
        gen: { created: 'Creado', enterGroup: 'Ingrese un nombre de grupo' }
    }
};

/** Retries a function with exponential backoff */
const retryFetch = async (url, options, retries = 3) => {
    for (let i = 0; i < retries; i++) {
        try {
            const response = await fetch(url, options);
            if (!response.ok) throw new Error(`HTTP error! status: ${response.status}. Response: ${await response.text()}`);
            return response;
        } catch (error) {
            if (i === retries - 1) throw error;
            const delay = Math.pow(2, i) * 1000;
            await new Promise(resolve => setTimeout(resolve, delay));
        }
    }
};

// Firestore path helper removed

// --- Standalone Component for Profile Editor ---

const ProfileEditorModal = ({ 
    show, 
    tempProfile, 
    setTempProfile, 
    handleSaveProfile, 
    setShowProfileEditor, 
    profile, 
    isLoading,
    localError
}) => {
    if (!show) return null;

    const isNewUser = !profile?.name || !profile?.detectiveId;

    return (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
            <div className="bg-white rounded-xl shadow-2xl p-6 w-full max-w-md">
                <h2 className="text-2xl font-bold text-blue-700 mb-6 text-center">
                    {isNewUser ? "Agent Registration" : "Manage Profile"}
                </h2>
                
                {localError && (
                    <div className="mb-4 p-3 bg-red-100 border border-red-400 text-red-700 rounded-lg text-sm">
                        {localError}
                    </div>
                )}

                <div className="space-y-4">
                    <div>
                        <label htmlFor="tempName" className="block text-sm font-medium text-gray-700">Name:</label>
                        <input
                            id="tempName"
                            type="text"
                            value={tempProfile.name}
                            onChange={(e) => setTempProfile(p => ({ ...p, name: e.target.value }))}
                            className="mt-1 block w-full p-3 border border-gray-300 rounded-lg shadow-sm focus:ring-indigo-500 focus:border-indigo-500"
                            placeholder="e.g., Elham"
                            autoFocus 
                        />
                    </div>
                    <div>
                        <label htmlFor="tempDetectiveId" className="block text-sm font-medium text-gray-700">Detective ID (Required for Tracker):</label>
                        <input
                            id="tempDetectiveId"
                            type="text"
                            value={tempProfile.detectiveId}
                            onChange={(e) => setTempProfile(p => ({ ...p, detectiveId: e.target.value }))}
                            className="mt-1 block w-full p-3 border border-gray-300 rounded-lg shadow-sm focus:ring-indigo-500 focus:border-indigo-500"
                            placeholder="e.g., Super1"
                        />
                    </div>
                </div>
                
                <div className="mt-6 flex justify-end space-x-3">
                    {!isNewUser && (
                        <button
                            onClick={() => setShowProfileEditor(false)}
                            className="px-4 py-2 text-gray-700 bg-gray-200 hover:bg-gray-300 rounded-lg font-medium transition duration-150"
                            disabled={isLoading}
                        >
                            Cancel
                        </button>
                    )}
                    <button
                        onClick={handleSaveProfile}
                        className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium transition duration-150 shadow-md"
                        disabled={isLoading || !tempProfile.name || !tempProfile.detectiveId}
                    >
                        {isLoading ? 'Saving...' : 'Save Profile'}
                    </button>
                </div>
            </div>
        </div>
    );
};

// --- Authentication Screen Component (Supabase) ---


// --- Locked PDFs: pdf.js stops with "No password given" when a PDF needs a password to open. ---
// We ask the user for it (3 tries) and reuse it for every step. Scanned (image-only) PDFs are a different case: they open fine and go to OCR.
let PDF_PASSWORD = '';
async function ensurePdfPassword(pdfjsLib, arrayBuffer, lang) {
    PDF_PASSWORD = '';
    for (let attempt = 0; attempt < 4; attempt++) {
        let task;
        try {
            task = pdfjsLib.getDocument({ data: arrayBuffer.slice(0), password: PDF_PASSWORD || undefined, verbosity: 0 });
            const doc = await task.promise;
            try { doc.destroy(); } catch (e) { /* ignore */ }
            return;
        } catch (e) {
            const isPwd = e && (e.name === 'PasswordException' || /password/i.test(e.message || ''));
            if (!isPwd) throw e;
            if (attempt === 3) break;
            const wrong = e.code === 2 || attempt > 0;
            const msg = lang === 'ar'
                ? (wrong ? 'كلمة السر غير صحيحة. اكتبها مرة أخرى:' : 'هذا الملف محمي بكلمة سر. اكتب كلمة السر لأفتحه:')
                : (wrong ? 'Wrong password. Try again:' : 'This PDF is locked with a password. Enter it to open the file:');
            const entered = typeof window !== 'undefined' ? window.prompt(msg) : null;
            if (entered === null || entered === '') break;
            PDF_PASSWORD = entered;
        }
    }
    const err = new Error(lang === 'ar'
        ? 'هذا الملف محمي بكلمة سر ولم أتمكن من فتحه. اكتب كلمة السر الصحيحة، أو احفظ نسخة من الملف دون كلمة سر وارفعها.'
        : 'This PDF is protected by a password and could not be opened. Enter the right password, or save a copy without a password and upload that.');
    err.name = 'PdfLockedError';
    throw err;
}

// Big books: ask which pages to read (default first 50). Stored for the OCR / text steps.
let PDF_RANGE = { from: 1, to: 50 };
// The file's real page count, not the number of pages read so far: the coverage line must be
// "10 of 60", never "10 of 10" on a book that is only partly read.
let BOOK_TOTAL_PAGES = 0;
function askPdfRange(total, lang) {
    PDF_RANGE = { from: 1, to: Math.min(total, 50) };
    if (total <= 50 || typeof window === 'undefined') { PDF_RANGE.to = total; return PDF_RANGE; }
    const msg = lang === 'ar'
        ? `هذا الملف ${total} صفحة. اكتب أرقام الصفحات التي تريد قراءتها (مثلًا 1-50 أو 120-200) أو اكتب "الكل". القراءة تستغرق وقتًا على الهاتف.`
        : `This file has ${total} pages. Which pages should I read (for example 1-50 or 120-200)? Type "all" for everything. Reading takes time on a phone.`;
    const v = (window.prompt(msg, `1-${Math.min(total, 50)}`) || '').trim().toLowerCase();
    if (v === 'all' || v === 'الكل') { PDF_RANGE = { from: 1, to: total }; return PDF_RANGE; }
    const m = v.match(/^(\d+)\s*[-–]\s*(\d+)$/) || v.match(/^(\d+)$/);
    if (m) {
        const a = Math.max(1, Math.min(total, parseInt(m[1], 10)));
        const b = Math.max(a, Math.min(total, parseInt(m[2] || m[1], 10)));
        PDF_RANGE = { from: a, to: b };
    }
    return PDF_RANGE;
}

const AuthScreen = ({ setIsAuthReady, setLoading, setUserId }) => {
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [isRegistering, setIsRegistering] = useState(true);
    const [localLoading, setLocalLoading] = useState(false);
    const [authError, setAuthError] = useState('');
    const [successMessage, setSuccessMessage] = useState('');

    const handleSubmit = async (e) => {
        e.preventDefault();
        setLocalLoading(true);
        setAuthError('');
        setSuccessMessage('');
        setLoading(true);
        try {
            if (isRegistering) {
                const { error } = await supabase.auth.signUp({ email, password });
                if (error) throw error;
                setSuccessMessage('Registration successful. Check your email to confirm.');
                setIsRegistering(false);
                setEmail('');
                setPassword('');
            } else {
                const { data, error } = await supabase.auth.signInWithPassword({ email, password });
                if (error) throw error;
                setUserId(data.user?.id || null);
                setIsAuthReady(true);
            }
        } catch (error) {
            setAuthError(error.message || 'Authentication failed.');
        } finally {
            setLocalLoading(false);
            setLoading(false);
        }
    };

    return (
        <div className="min-h-screen flex items-center justify-center bg-gray-100 p-4" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, overflow: 'auto', zIndex: 9999 }}>
            <div className="bg-white p-8 rounded-xl shadow-2xl w-full max-w-md mx-auto" style={{ maxHeight: '90vh', overflow: 'auto' }}>
                <h2 className="text-3xl font-extrabold text-blue-700 text-center mb-6">
                    {isRegistering ? 'Agent Sign Up' : 'Agent Sign In'}
                </h2>
                {authError && (
                    <div className="mb-4 p-3 bg-red-100 border border-red-400 text-red-700 rounded-lg text-sm">{authError}</div>
                )}
                {successMessage && (
                    <div className="mb-4 p-3 bg-green-100 border border-green-400 text-green-700 rounded-lg text-sm">{successMessage}</div>
                )}
                <form onSubmit={handleSubmit} className="space-y-5">
                    <div>
                        <label htmlFor="email" className="block text-sm font-medium text-gray-700 mb-1">Email Address</label>
                        <input 
                            id="email" 
                            type="email" 
                            value={email} 
                            onChange={(e) => setEmail(e.target.value)} 
                            required 
                            className="block w-full p-3 border border-gray-300 rounded-lg shadow-sm focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none" 
                            placeholder="your.email@example.com"
                            autoComplete="email"
                        />
                    </div>
                    <div>
                        <label htmlFor="password" className="block text-sm font-medium text-gray-700 mb-1">Password</label>
                        <input 
                            id="password" 
                            type="password" 
                            value={password} 
                            onChange={(e) => setPassword(e.target.value)} 
                            required 
                            minLength={6} 
                            className="block w-full p-3 border border-gray-300 rounded-lg shadow-sm focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none" 
                            placeholder="Min 6 characters"
                            autoComplete="current-password"
                        />
                    </div>
                    <button 
                        type="submit" 
                        className="w-full py-3 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg shadow-lg transition duration-150 disabled:bg-blue-300 disabled:cursor-not-allowed" 
                        disabled={localLoading || !email || !password}
                    >
                        {localLoading ? 'Processing...' : isRegistering ? 'Sign Up' : 'Sign In'}
                    </button>
                </form>
                <div className="mt-6 text-center">
                    <button 
                        onClick={() => { setIsRegistering(prev => !prev); setAuthError(''); setSuccessMessage(''); }} 
                        className="text-sm font-medium text-blue-600 hover:text-blue-800 underline"
                        type="button"
                    >
                        {isRegistering ? 'Already have an account? Sign In' : 'Need an account? Sign Up'}
                    </button>
                </div>
            </div>
        </div>
    );
};


// --- Error Boundary Component ---
class ErrorBoundary extends Component {
    constructor(props) {
        super(props);
        this.state = { hasError: false, error: null };
    }

    static getDerivedStateFromError(error) {
        return { hasError: true, error };
    }

    componentDidCatch(error, errorInfo) {
        console.error('Error caught by boundary:', error, errorInfo);
    }

    render() {
        if (this.state.hasError) {
            return (
                <div className="min-h-screen bg-gray-100 flex items-center justify-center p-4">
                    <div className="bg-white p-8 rounded-xl shadow-2xl w-full max-w-md text-center">
                        <h2 className="text-2xl font-bold text-red-600 mb-4">Something went wrong</h2>
                        <p className="text-gray-600 mb-6">
                            The app encountered an error. Please refresh the page to try again.
                        </p>
                        <button
                            onClick={() => window.location.reload()}
                            className="px-6 py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium transition duration-150"
                        >
                            Refresh Page
                        </button>
                    </div>
                </div>
            );
        }

        return this.props.children;
    }
}

// --- Main Application Component ---
import Home from './Home.jsx';
import Study from './Study.jsx';
import { applyA11y } from './Visual.jsx';
import { setBookFile } from './lib/bookFile.js';
applyA11y();
import { recordQuiz } from './studyStore.js';
// --- Quiz screen text (interface languages) ---------------------------------
// The quiz screen had its words written straight into the markup, so it stayed English
// in Arabic and Spanish. This table gives it the three languages. Numbers, question
// text and answer options come from the document and are never touched here.
const QUIZ_TEXT = {
    en: {
        progress: (n, total) => `Quiz - Q${n}/${total}`,
        complete: 'Quiz Complete!',
        scoreLine: (name) => `Agent ${name}, your score is:`,
        levelPrefix: '', levelSuffix: ' Performance',
        levels: { excellent: 'Excellent', good: 'Good', fair: 'Fair', weak: 'Weak' },
        timeTaken: 'Time Taken',
        startNew: 'Start New Quiz',
        review: 'Detailed Review',
        noReview: 'Review data is not available. Please try the quiz again.',
        yourAnswer: 'Your Answer:',
        correct: 'Correct:',
        creator: 'Quiz Creator',
        creatorNote: 'Generate a formal, score-tracked multiple-choice quiz based on your uploaded document.',
        generating: 'Generating Quiz...',
        generate: 'Generate New Quiz',
        needDoc: 'Please upload a document first to generate a quiz.',
        failPrefix: 'Failed to generate quiz: ',
    },
    ar: {
        progress: (n, total) => `اختبار - س${n}/${total}`,
        complete: 'انتهى الاختبار!',
        scoreLine: (name) => `${name}، نتيجتك:`,
        levelPrefix: 'الأداء: ', levelSuffix: '',
        levels: { excellent: 'ممتاز', good: 'جيد', fair: 'مقبول', weak: 'ضعيف' },
        timeTaken: 'الوقت المستغرق',
        startNew: 'ابدأ اختباراً جديداً',
        review: 'مراجعة تفصيلية',
        noReview: 'بيانات المراجعة غير متاحة. جرّب الاختبار مرة أخرى.',
        yourAnswer: 'إجابتك:',
        correct: 'الصحيح:',
        creator: 'منشئ الاختبار',
        creatorNote: 'أنشئ اختباراً رسمياً من متعدد الاختيارات مع تتبع الدرجات، بناءً على المستند الذي رفعته.',
        generating: 'جارٍ إنشاء الاختبار...',
        generate: 'أنشئ اختباراً جديداً',
        needDoc: 'ارفع مستنداً أولاً لإنشاء اختبار.',
        failPrefix: 'تعذّر إنشاء الاختبار: ',
    },
    es: {
        progress: (n, total) => `Cuestionario - P${n}/${total}`,
        complete: '¡Cuestionario completado!',
        scoreLine: (name) => `${name}, tu puntuación es:`,
        levelPrefix: 'Rendimiento: ', levelSuffix: '',
        levels: { excellent: 'excelente', good: 'buena', fair: 'aceptable', weak: 'débil' },
        timeTaken: 'Tiempo empleado',
        startNew: 'Empezar un cuestionario nuevo',
        review: 'Revisión detallada',
        noReview: 'Los datos de revisión no están disponibles. Intenta el cuestionario de nuevo.',
        yourAnswer: 'Tu respuesta:',
        correct: 'Correcta:',
        creator: 'Creador de cuestionarios',
        creatorNote: 'Genera un cuestionario formal de opción múltiple con puntuación, basado en el documento que subiste.',
        generating: 'Generando cuestionario...',
        generate: 'Generar cuestionario nuevo',
        needDoc: 'Sube primero un documento para generar un cuestionario.',
        failPrefix: 'No se pudo generar el cuestionario: ',
    },
};

// --- Schedule screen text ----------------------------------------------------
// The schedule screen had its words written into the markup, so it stayed English
// in Arabic and Spanish. Same pattern as QUIZ_TEXT: one table, three languages.
const SCHED_TEXT = {
    en: {
        date: 'Date', importPhoto: 'Import (Photo)', schoolEnds: 'School ends at', sleepAt: 'Sleep at',
        generatePlan: 'Generate Plan', subject: 'Subject', task: 'Task', taskPlaceholder: 'e.g., Daily quiz',
        start: 'Start', end: 'End', add: 'Add', checklist: (d) => `Checklist for ${d}`,
        importing: 'Importing from image...', noItems: 'No items yet.', remove: 'Remove',
        dailyReport: 'Daily Report', copyReport: 'Copy Report',
        importedOk: 'Schedule imported from image.', importFail: 'Failed to import from image. Try a clearer photo or higher contrast.',
        windowFail: 'Not enough time window between school end and sleep.', planGenerated: 'Plan generated',
        reportCopied: 'Daily report copied to clipboard.',
        alarmStart: (s) => `Start ${s}`, alarmFinish: (s) => `Finish ${s}`,
        reportText: (d, done, total, tasks) => `Report for ${d}: Completed ${done}/${total}. Tasks: ${tasks}`,
        doneWord: 'done', pendingWord: 'pending', fallbackSubject: 'Class', fallbackTask: 'Study',
        plan: [['Rest', 'Break'], ['Homework', 'Complete tasks'], ['Review', "Today's lessons"], ['Reading', 'Reading'], ['Practice', 'Quiz practice']],
    },
    ar: {
        date: 'التاريخ', importPhoto: 'استيراد (صورة)', schoolEnds: 'المدرسة تنتهي الساعة', sleepAt: 'النوم الساعة',
        generatePlan: 'أنشئ الخطة', subject: 'المادة', task: 'المهمة', taskPlaceholder: 'مثال: اختبار يومي',
        start: 'البداية', end: 'النهاية', add: 'أضف', checklist: (d) => `قائمة مهام ${d}`,
        importing: 'جارٍ الاستيراد من الصورة...', noItems: 'لا توجد عناصر بعد.', remove: 'احذف',
        dailyReport: 'تقرير اليوم', copyReport: 'انسخ التقرير',
        importedOk: 'تم استيراد الجدول من الصورة.', importFail: 'تعذّر الاستيراد من الصورة. جرّب صورة أوضح أو إضاءة أفضل.',
        windowFail: 'الوقت بين نهاية المدرسة والنوم غير كافٍ.', planGenerated: 'تم إنشاء الخطة',
        reportCopied: 'تم نسخ تقرير اليوم.',
        alarmStart: (s) => `بداية ${s}`, alarmFinish: (s) => `نهاية ${s}`,
        reportText: (d, done, total, tasks) => `تقرير ${d}: أنجزت ${done}/${total}. المهام: ${tasks}`,
        doneWord: 'تم', pendingWord: 'لم يتم', fallbackSubject: 'حصة', fallbackTask: 'مذاكرة',
        plan: [['استراحة', 'فاصل'], ['الواجب', 'إنهاء المهام'], ['مراجعة', 'دروس اليوم'], ['قراءة', 'قراءة'], ['تدريب', 'تدريب على الاختبار']],
    },
    es: {
        date: 'Fecha', importPhoto: 'Importar (foto)', schoolEnds: 'La escuela termina a las', sleepAt: 'Hora de dormir',
        generatePlan: 'Generar plan', subject: 'Materia', task: 'Tarea', taskPlaceholder: 'p. ej., cuestionario diario',
        start: 'Inicio', end: 'Fin', add: 'Añadir', checklist: (d) => `Lista de tareas para ${d}`,
        importing: 'Importando desde la imagen...', noItems: 'Todavía no hay elementos.', remove: 'Quitar',
        dailyReport: 'Informe diario', copyReport: 'Copiar informe',
        importedOk: 'Horario importado desde la imagen.', importFail: 'No se pudo importar desde la imagen. Prueba con una foto más clara o con más contraste.',
        windowFail: 'No hay suficiente tiempo entre el fin de la escuela y la hora de dormir.', planGenerated: 'Plan generado',
        reportCopied: 'Informe diario copiado.',
        alarmStart: (s) => `Empieza ${s}`, alarmFinish: (s) => `Termina ${s}`,
        reportText: (d, done, total, tasks) => `Informe de ${d}: completado ${done}/${total}. Tareas: ${tasks}`,
        doneWord: 'hecho', pendingWord: 'pendiente', fallbackSubject: 'Clase', fallbackTask: 'Estudio',
        plan: [['Descanso', 'Pausa'], ['Deberes', 'Completar tareas'], ['Repaso', 'Lecciones de hoy'], ['Lectura', 'Lectura'], ['Práctica', 'Práctica de cuestionario']],
    },
};

// --- Tracker screen text -----------------------------------------------------
const TRACK_TEXT = {
    en: {
        noData: 'No Tracking Data',
        noDataNote: 'Complete a quiz to start seeing your progress here!',
        analytics: 'ANALYTICS', week: 'Week', month: 'Month', year: 'Year',
        student: (name, id) => `Student ${name} (ID: ${id})`,
        performanceLevel: 'Performance Level', accuracy: (p) => `${p}% Accuracy`,
        totalStudyTime: 'Total Study Time', latestQuizScore: 'Latest Quiz Score',
        overview: 'PERFORMANCE OVERVIEW',
        overviewLabels: ['Topics', 'Strengths', 'Quizzes', 'Weaknesses'],
        quizPerf: 'QUIZ PERFORMANCE',
        levels: { excellent: 'Excellent', good: 'Good', fair: 'Fair', weak: 'Weak' },
        trends: 'RECENT QUIZ TRENDS',
        topWeak: 'Top Weakness Areas', topStrong: 'Top Strength Areas',
        noWeak: 'No weaknesses recorded yet.', noStrong: 'No strengths recorded yet.',
        recommendation: 'Recommendation:',
        recWeak: (topics) => `Focus on reviewing the topics where you missed questions, specifically: ${topics}. Try the Detective Clue Chat to work through these weak areas interactively.`,
        recStrong: 'Great progress! Your strengths are solid. Challenge yourself with a new quiz on a different subject, or upload new material.',
    },
    ar: {
        noData: 'لا توجد بيانات متابعة',
        noDataNote: 'أجرِ اختبارًا لترى تقدمك هنا!',
        analytics: 'التحليلات', week: 'أسبوع', month: 'شهر', year: 'سنة',
        student: (name, id) => `الطالب ${name} (ID: ${id})`,
        performanceLevel: 'مستوى الأداء', accuracy: (p) => `دقة ${p}%`,
        totalStudyTime: 'وقت المذاكرة الكلي', latestQuizScore: 'نتيجة آخر اختبار',
        overview: 'نظرة عامة على الأداء',
        overviewLabels: ['المواضيع', 'نقاط القوة', 'الاختبارات', 'نقاط الضعف'],
        quizPerf: 'أداء الاختبارات',
        levels: { excellent: 'ممتاز', good: 'جيد', fair: 'مقبول', weak: 'ضعيف' },
        trends: 'اتجاه الاختبارات الأخيرة',
        topWeak: 'أكثر نقاط الضعف', topStrong: 'أكثر نقاط القوة',
        noWeak: 'لا توجد نقاط ضعف مسجلة بعد.', noStrong: 'لا توجد نقاط قوة مسجلة بعد.',
        recommendation: 'التوصية:',
        recWeak: (topics) => `ركّز على مراجعة الموضوعات التي أخطأت فيها، وتحديدًا: ${topics}. استخدم المحقق (Detective Clue Chat) لتعمل عليها خطوة بخطوة.`,
        recStrong: 'تقدم ممتاز! نقاط قوتك ثابتة. تحدَّ نفسك باختبار جديد في مادة أخرى، أو ارفع مادة جديدة.',
    },
    es: {
        noData: 'Sin datos de seguimiento',
        noDataNote: '¡Completa un cuestionario para empezar a ver tu progreso aquí!',
        analytics: 'ANALÍTICAS', week: 'Semana', month: 'Mes', year: 'Año',
        student: (name, id) => `Estudiante ${name} (ID: ${id})`,
        performanceLevel: 'Nivel de rendimiento', accuracy: (p) => `${p}% de precisión`,
        totalStudyTime: 'Tiempo total de estudio', latestQuizScore: 'Última puntuación',
        overview: 'RESUMEN DE RENDIMIENTO',
        overviewLabels: ['Temas', 'Fortalezas', 'Cuestionarios', 'Debilidades'],
        quizPerf: 'RENDIMIENTO EN CUESTIONARIOS',
        levels: { excellent: 'Excelente', good: 'Bueno', fair: 'Aceptable', weak: 'Débil' },
        trends: 'TENDENCIA DE CUESTIONARIOS RECIENTES',
        topWeak: 'Principales puntos débiles', topStrong: 'Principales puntos fuertes',
        noWeak: 'Aún no hay puntos débiles registrados.', noStrong: 'Aún no hay puntos fuertes registrados.',
        recommendation: 'Recomendación:',
        recWeak: (topics) => `Céntrate en repasar los temas donde fallaste preguntas, en concreto: ${topics}. Prueba el Detective Clue Chat para trabajar esas áreas paso a paso.`,
        recStrong: '¡Buen progreso! Tus puntos fuertes son sólidos. Ponte a prueba con un cuestionario nuevo de otra materia, o sube material nuevo.',
    },
};

// --- Groups screen text ------------------------------------------------------
const GROUPS_TEXT = {
    en: { planned: 'Study groups are a planned feature: this screen is a preview.', localOnly: 'Everything here stays on this device. A group you make is not seen by anyone else, and the names and messages are not sent to Samir.', groupName: 'Group name', gradeSubject: 'Grade/Subject', create: 'Create Group', enterName: 'Enter a group name', created: 'Group created', none: 'No groups yet.', selectOrCreate: 'Select or create a group.', join: 'Join', members: (list) => `Members: ${list}`, nobody: 'None', message: 'Message', send: 'Send' },
    ar: { planned: 'مجموعات الدراسة ميزة مخططة: هذه الشاشة معاينة.', localOnly: 'كل ما هنا محفوظ على هذا الجهاز فقط. المجموعة التي تنشئها لا يراها أحد غيرك، والأسماء والرسائل لا تُرسل إلى سمير.', groupName: 'اسم المجموعة', gradeSubject: 'الصف/المادة', create: 'أنشئ مجموعة', enterName: 'اكتب اسم المجموعة', created: 'تم إنشاء المجموعة', none: 'لا توجد مجموعات بعد.', selectOrCreate: 'اختر مجموعة أو أنشئ واحدة.', join: 'انضم', members: (list) => `الأعضاء: ${list}`, nobody: 'لا أحد', message: 'رسالة', send: 'أرسل' },
    es: { planned: 'Los grupos de estudio son una función planificada: esta pantalla es una vista previa.', localOnly: 'Todo lo de esta pantalla se queda en este dispositivo. Nadie más ve el grupo que creas, y los nombres y mensajes no se envían a Samir.', groupName: 'Nombre del grupo', gradeSubject: 'Curso/Materia', create: 'Crear grupo', enterName: 'Escribe un nombre de grupo', created: 'Grupo creado', none: 'Todavía no hay grupos.', selectOrCreate: 'Selecciona o crea un grupo.', join: 'Unirse', members: (list) => `Miembros: ${list}`, nobody: 'Nadie', message: 'Mensaje', send: 'Enviar' },
};

// --- Community screen text ---------------------------------------------------
const COMM_TEXT = {
    en: { newPost: 'New Post', newAnnouncement: 'New Announcement', title: 'Title', write: 'Write something...', announcement: 'Announcement', publish: 'Publish', noPosts: 'No posts yet.', by: (a, w) => `by ${a} • ${w}` },
    ar: { newPost: 'منشور جديد', newAnnouncement: 'إعلان جديد', title: 'العنوان', write: 'اكتب شيئًا...', announcement: 'إعلان', publish: 'انشر', noPosts: 'لا توجد منشورات بعد.', by: (a, w) => `بواسطة ${a} • ${w}` },
    es: { newPost: 'Nueva publicación', newAnnouncement: 'Nuevo anuncio', title: 'Título', write: 'Escribe algo...', announcement: 'Anuncio', publish: 'Publicar', noPosts: 'Todavía no hay publicaciones.', by: (a, w) => `por ${a} • ${w}` },
};

const App = () => {
    // --- Supabase Auth State ---
    // Initialize as ready immediately - no auth blocking
    const [userId, setUserId] = useState(() => {
        const guestId = localStorage.getItem('samir_guest_id') || `guest-${Date.now()}`;
        localStorage.setItem('samir_guest_id', guestId);
        return guestId;
    });
    const [isAuthReady, setIsAuthReady] = useState(true); // Start ready
    const [loading, setLoading] = useState(false); // Start not loading 

    // --- Core App State ---
    const [mode, setMode] = useState('home');
    const [navDropdownOpen, setNavDropdownOpen] = useState(false); 
    const [userMenuOpen, setUserMenuOpen] = useState(false);
    const [input, setInput] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState('');
    const [successMessage, setSuccessMessage] = useState('');
    // Upload/reading progress shown as a visible card: { name, label, pct }
    const [upl, setUpl] = useState(null);
    // The file kept for "try again" after a stage stalls, and when the last real progress happened.
    const [retryFile, setRetryFile] = useState(null);
    const lastProgressAt = useRef(Date.now());
    const uploadStalled = useRef(false);
    // A stage with no percentage keeps the last real one, so the card never prints "NaN%".
    const setUp = (labelEn, labelAr, pct) => {
        lastProgressAt.current = Date.now();
        setUpl((prev) => {
            const n = Number(pct);
            const shown = Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : (Number.isFinite(prev?.pct) ? prev.pct : 0);
            return { name: prev?.name || '', label: { en: labelEn, ar: labelAr }, pct: shown };
        });
    };
    // A stage that stops moving must not leave the card waiting forever: 90 seconds without any
    // progress ends the upload with a plain message and a retry button, instead of an endless wait.
    // (Placed after `lang` is declared: the message follows the screen language.)

    
    // --- WebLLM State ---
    const [webllmReady, setWebllmReady] = useState(false);
    const [webllmLoading, setWebllmLoading] = useState(false);
    const [webllmProgress, setWebllmProgress] = useState(0);
    const [webllmModel, setWebllmModel] = useState(null);
    const [useWebLLM, setUseWebLLM] = useState(false); // Local in-browser AI is off by default (heavy download on phones); AI runs through the secure server
    
    // --- PDF Chunks for RAG ---
    const [pdfChunks, setPdfChunks] = useState([]);
    const [pdfChunkEmbeddings, setPdfChunkEmbeddings] = useState([]);
    const [lang, setLang] = useState(() => {
        const saved = localStorage.getItem('samir_lang');
        if (saved === 'ar' || saved === 'en' || saved === 'es') return saved;
        const b = String(navigator.language || 'ar').toLowerCase();
        if (b.startsWith('en')) return 'en';
        if (b.startsWith('es')) return 'es';
        return 'ar';
    });
    const tr = tDict[lang] || tDict.en;
    const isRTL = lang === 'ar';
    // A stage that stops moving must not leave the card waiting forever: 90 seconds without any
    // progress ends the upload with a plain message and a retry button, instead of an endless wait.
    useEffect(() => {
        if (!upl) return undefined;
        const id = setInterval(() => {
            if (Date.now() - lastProgressAt.current < 90000) return;
            uploadStalled.current = true;
            setUpl(null);
            setError(lang === 'ar'
                ? 'استغرق الملف وقتًا أطول من المعتاد دون أي تقدّم. اضغطي «أعيدي المحاولة».'
                : 'The file is taking longer than usual and nothing is moving. Press "Try again".');
            if (lastUploadedFile) setRetryFile(lastUploadedFile);
        }, 5000);
        return () => clearInterval(id);
    }, [upl, lang]);
    const [accountType, setAccountType] = useState('student');
    const [typeChosen, setTypeChosen] = useState(false);
    const [accountEmail, setAccountEmail] = useState('');
    const NAV_ALL_RAW = lang === 'ar' ? [
        { key: 'home', label: 'الرئيسية' }, { key: 'study', label: 'مذاكرة' }, { key: 'tutor', label: 'المعلم' }, { key: 'detective', label: 'المحقق' },
        { key: 'quiz', label: 'اختبار' }, { key: 'tracker', label: 'المتابعة' }, { key: 'chats', label: 'المحادثات' },
        { key: 'schedule', label: 'الجدول' }, { key: 'groups', label: 'المجموعات' }, { key: 'community', label: 'المجتمع' }, { key: 'about', label: 'عنّا' }, { key: 'exam', label: 'تصحيح الامتحانات' },
    ] : lang === 'es' ? [
        { key: 'home', label: 'Inicio' }, { key: 'study', label: 'Estudio' }, { key: 'tutor', label: 'Tutor' }, { key: 'detective', label: 'Detective' },
        { key: 'quiz', label: 'Cuestionario' }, { key: 'tracker', label: 'Seguimiento' }, { key: 'chats', label: 'Chats' },
        { key: 'schedule', label: 'Horario' }, { key: 'groups', label: 'Grupos' }, { key: 'community', label: 'Comunidad' }, { key: 'about', label: 'Acerca de' }, { key: 'exam', label: 'Corregir exámenes' },
    ] : [
        { key: 'home', label: 'Home' }, { key: 'study', label: 'Study' }, { key: 'tutor', label: 'Tutor' }, { key: 'detective', label: 'Detective' },
        { key: 'quiz', label: 'Quiz' }, { key: 'tracker', label: 'Tracker' }, { key: 'chats', label: 'Chats' },
        { key: 'schedule', label: 'Schedule' }, { key: 'groups', label: 'Groups' }, { key: 'community', label: 'Community' }, { key: 'about', label: 'About' }, { key: 'exam', label: 'Exam marking' },
    ];
    const NAV_SHOWN = NAV_ALL_RAW.filter((i) => pagesFor(accountType).includes(i.key));
    
    // Translation function
    const t = (key, params = {}) => {
        let text = translations[lang]?.[key] || translations.en?.[key] || key;
        // Simple parameter replacement
        Object.keys(params).forEach(paramKey => {
            text = text.replace(`{${paramKey}}`, params[paramKey]);
        });
        return text;
    };

    // One short sentence for a file that could not be read, in the screen's language, with the
    // retry that goes with it. Library text, stack messages and mixed languages stay in the
    // console: the student only ever sees one plain sentence.
    const UPLOAD_FAIL = {
        ar: {
            password: 'الملف محمي بكلمة سر. أزيلي كلمة السر ثم أعدي رفعه.',
            server: 'تعذّر الوصول إلى السيرفر السريع، وسيُقرأ الملف في المتصفح بدلًا منه.',
            reload: 'قارئ الملفات غير محمّل. حدّثي الصفحة ثم أعدي رفع الملف.',
            generic: 'تعذّرت قراءة الملف. أعيدي المحاولة، أو اختاري ملفًا آخر.',
        },
        en: {
            password: 'This file is password protected. Remove the password and upload it again.',
            server: 'I could not reach the fast server, so the file is read in the browser instead.',
            reload: 'The file reader is not loaded. Reload the page and upload the file again.',
            generic: 'I could not read this file. Try again, or try another file.',
        },
        es: {
            password: 'Este archivo tiene contraseña. Quita la contraseña y vuelve a subirlo.',
            server: 'No pude conectar con el servidor rápido, así que leo el archivo en el navegador.',
            reload: 'El lector de archivos no está cargado. Recarga la página y vuelve a subir el archivo.',
            generic: 'No pude leer este archivo. Inténtalo otra vez o prueba con otro archivo.',
        },
    };
    const failUpload = useCallback((kind = 'generic') => {
        const set = UPLOAD_FAIL[lang] || UPLOAD_FAIL.en;
        setError(set[kind] || set.generic);
        if (lastUploadedFile) setRetryFile(lastUploadedFile);
    }, [lang]);

    // --- User Profile State ---
    const [profile, setProfile] = useState(null);
    const [showProfileEditor, setShowProfileEditor] = useState(false);
    const [tempProfile, setTempProfile] = useState({ name: '', detectiveId: '' });
    const [profileEditorError, setProfileEditorError] = useState('');
    
    // --- PDF Conversion State ---
    const [extractedText, setExtractedText] = useState(null);
    // Books whose OCR is still running in the background, shown to the student.
    const [readingBooks, setReadingBooks] = useState([]);

    // --- Document & Chat State (Session Persistence) ---
    // Per-chat file storage: each chat session has its own file
    const [chatSessions, setChatSessions] = useState(() => {
        try {
            const stored = sessionStorage.getItem('chatSessions');
            return stored ? JSON.parse(stored) : {};
        } catch (error) {
            console.warn('Failed to parse chat sessions:', error);
            return {};
        }
    });
    const [currentChatId, setCurrentChatId] = useState(() => {
        return sessionStorage.getItem('currentChatId') || `chat-${Date.now()}`;
    });
    
    // The last file that loaded successfully in this visit. A chat can lose its file pointer when
    // sessions are restored or a new chat id is minted mid-upload; the student must never be left
    // with a composer that says "upload a file" after a file has just loaded.
    const [loadedFileFallback, setLoadedFileFallback] = useState(null);

    // Get current chat's file and messages
    const currentChat = chatSessions[currentChatId] || { messages: [], file: null, extractedContent: null };
    const fileContent = currentChat.file || loadedFileFallback;
    
    // Chat history state - synced with current chat session
    const [chatHistory, setChatHistory] = useState(() => {
        const chat = chatSessions[currentChatId];
        return chat?.messages || [];
    });
    
    // Enable chat immediately - no waiting
    const [isChatLoaded, setIsChatLoaded] = useState(true); // Always enabled
    
    // Update chat session helper
    const updateChatSession = useCallback((chatId, updates) => {
        setChatSessions(prev => {
            const updated = {
                ...prev,
                [chatId]: {
                    ...(prev[chatId] || { messages: [], file: null, extractedContent: null }),
                    ...updates
                }
            };
            sessionStorage.setItem('chatSessions', JSON.stringify(updated));
            return updated;
        });
    }, []);
    
    // Create new chat session
    const createNewChat = useCallback(() => {
        const newChatId = `chat-${Date.now()}`;
        setCurrentChatId(newChatId);
        sessionStorage.setItem('currentChatId', newChatId);
        updateChatSession(newChatId, { messages: [], file: null, extractedContent: null });
        setChatHistory([]);
        setLoadedFileFallback(null);
    }, [updateChatSession]); 

    // --- Tracker Memory State ---
    const [trackerSummary, setTrackerSummary] = useState(null); 

    // --- Offline State ---
    const [isOnline, setIsOnline] = useState(navigator.onLine);

    // --- Samir Coins (rewards: +5 per quiz finish, +5 per study message) ---
    const [samirCoins, setSamirCoins] = useState(() => parseInt(localStorage.getItem('samir_coins')) || 0);
    // Coins live in the database for signed-in students (guests keep them on the device only).
    const refreshCoins = useCallback(async () => {
        try {
            const { data: { user: u } = {} } = await supabase.auth.getUser();
            if (!u) { setAccountEmail(''); setAccountType('student'); setTypeChosen(false); return; }
            setAccountEmail(u.email || '');
            const { data, error } = await supabase.from('samir_profiles').select('coins,account_type,account_type_set').eq('user_id', u.id).maybeSingle();
            if (!error) { const c = data?.coins || 0; setSamirCoins(c); localStorage.setItem('samir_coins', String(c)); setAccountType(data?.account_type || 'student'); setTypeChosen(!!data?.account_type_set); }
        } catch (e) { console.warn('Could not load coins', e); }
    }, []);
    useEffect(() => {
        refreshCoins();
        const { data: sub } = supabase.auth.onAuthStateChange(() => { refreshCoins(); });
        return () => sub?.subscription?.unsubscribe?.();
    }, [refreshCoins]);
    // A message that offers a retry stays until the student answers it; the rest clear themselves.
    useEffect(() => { if (!error || retryFile) return; const id = setTimeout(() => setError(''), 9000); return () => clearTimeout(id); }, [error, retryFile]);
    useEffect(() => { if (!successMessage) return; const id = setTimeout(() => setSuccessMessage(''), 3000); return () => clearTimeout(id); }, [successMessage]);
    const addCoins = useCallback(async (amount) => {
        let signedIn = false;
        try {
            const { data: { user: u } = {} } = await supabase.auth.getUser();
            if (u) {
                signedIn = true;
                const { data, error } = await supabase.rpc('add_samir_coins', { amount });
                if (!error && typeof data === 'number') { setSamirCoins(data); localStorage.setItem('samir_coins', String(data)); return; }
            }
        } catch (e) { console.warn('Coins server error', e); }
        if (!signedIn) {
            setSamirCoins(prev => { const next = prev + amount; localStorage.setItem('samir_coins', String(next)); return next; });
        }
    }, []);

    // --- Tracker State (Time & Quiz) ---
    const chatEndRef = useRef(null);
    const chatInputRef = useRef(null);
    const chatContainerRef = useRef(null); // For scroll management
    const askedStepsRef = useRef(false); // asked once for the written working, not in a loop
    const [totalStudyTime, setTotalStudyTime] = useState(() => parseInt(localStorage.getItem('totalStudyTime')) || 0);
    const [prefs, setPrefs] = useState(() => {
        try { return JSON.parse(localStorage.getItem('samir_prefs') || '{"schoolEnd":"16:00","sleep":"22:00"}'); } catch { return { schoolEnd: '16:00', sleep: '22:00' }; }
    });

    // --- Local-only Features State (no API needed) ---
    // Chats (threads) stored as: [{id, title, fileName, createdAt, messages:[{role,text,timestamp}]}]
    const [threads, setThreads] = useState(() => {
        try {
            const stored = JSON.parse(localStorage.getItem('samir_threads') || '[]');
            // Books saved before the subject tabs existed have no subject: sort them the same way.
            return stored.map(t => (t.subject ? t : { ...t, subject: guessSubject(t.fileName || t.title) }));
        } catch { return []; }
    });
    const [activeThreadId, setActiveThreadId] = useState(() => localStorage.getItem('samir_active_thread') || null);
    
    // {t('tab_schedule')} with checklist
    // scheduleDays: { yyyy-mm-dd: [{id, subject, start, end, task, done:boolean}] }
    const [scheduleDays, setScheduleDays] = useState(() => {
        try { return JSON.parse(localStorage.getItem('samir_schedule_days') || '{}'); } catch { return {}; }
    });
    const [selectedDate, setSelectedDate] = useState(() => new Date().toISOString().slice(0,10));

    // Study groups and community
    // groups: [{id, name, grade, subject, members:[names], messages:[{author,text,ts}]}]
    const [groups, setGroups] = useState(() => {
        try { return JSON.parse(localStorage.getItem('samir_groups') || '[]'); } catch { return []; }
    });
    const [activeGroupId, setActiveGroupId] = useState(() => localStorage.getItem('samir_active_group') || null);
    // posts: [{id, title, body, author, ts, isAnnouncement:boolean}]
    const [posts, setPosts] = useState(() => {
        try { return JSON.parse(localStorage.getItem('samir_posts') || '[]'); } catch { return []; }
    });

    // --- Quiz State (For Quiz Mode) ---
    const [quizState, setQuizState] = useState({
        isActive: false,
        questions: [],
        currentQuestionIndex: 0,
        results: [], 
        timeStart: null,
        userAnswers: {},
        quizFinished: false,
    });
    
    // --- Logout Function ---
    const handleLogout = async () => {
        try {
            await supabase.auth.signOut();
            setUserId(null);
            setProfile(null);
            setChatHistory([]);
            setChatSessions({});
            sessionStorage.removeItem('chatSessions');
            sessionStorage.removeItem('fileContent');
            setIsChatLoaded(false);
            setMode('tutor');
        } catch (e) {
            console.error('Sign out failed:', e);
            setError('Failed to sign out.');
        }
    };


    // --- useEffect: File Content Session Storage Sync ---
    useEffect(() => {
        sessionStorage.setItem('fileContent', JSON.stringify(fileContent));
    }, [fileContent]);
    useEffect(()=>{ localStorage.setItem('samir_lang', lang); document.documentElement.dir = (lang==='ar'?'rtl':'ltr'); document.documentElement.lang = lang; },[lang]);
    useEffect(()=>{ localStorage.setItem('samir_prefs', JSON.stringify(prefs)); },[prefs]);

    // Persist local-only features
    useEffect(() => { localStorage.setItem('samir_threads', JSON.stringify(threads)); }, [threads]);
    useEffect(() => { if (activeThreadId) localStorage.setItem('samir_active_thread', activeThreadId); }, [activeThreadId]);
    useEffect(() => { localStorage.setItem('samir_schedule_days', JSON.stringify(scheduleDays)); }, [scheduleDays]);
    useEffect(() => { localStorage.setItem('samir_groups', JSON.stringify(groups)); }, [groups]);
    useEffect(() => { localStorage.setItem('samir_posts', JSON.stringify(posts)); }, [posts]);

    // --- useEffect: Network Status Tracking ---
    useEffect(() => {
        const handleOnline = () => setIsOnline(true);
        const handleOffline = () => setIsOnline(false);
        window.addEventListener('online', handleOnline);
        window.addEventListener('offline', handleOffline);
        return () => {
            window.removeEventListener('online', handleOnline);
            window.removeEventListener('offline', handleOffline);
        };
    }, []);

    // --- useEffect: Study Time Tracker ---
    useEffect(() => {
        if (!localStorage.getItem('studyStartTime')) {
            localStorage.setItem('studyStartTime', Date.now());
        }
        
        const interval = setInterval(() => {
            if (isOnline) {
                const now = Date.now();
                const lastStartTime = parseInt(localStorage.getItem('studyStartTime') || now);
                
                // Only add the interval duration (10 seconds), not the full elapsed time
                setTotalStudyTime(prevTotal => {
                    const newTotal = prevTotal + 10000; // Add 10 seconds per interval
                    localStorage.setItem('totalStudyTime', newTotal);
                    return newTotal;
                });
                
                localStorage.setItem('studyStartTime', now);
            }
        }, 10000); 

        return () => clearInterval(interval);
    }, [isOnline]);

    // Scroll management is now handled in ChatInterface component
    
    // Auto-focus chat input when file is loaded
    useEffect(() => {
        if (fileContent && chatInputRef.current && !isLoading) {
            setTimeout(() => {
                chatInputRef.current?.focus();
            }, 100);
        }
    }, [fileContent, isLoading]);

    // --- WebLLM Initialization (On App Load) - OPTIONAL, non-blocking ---
    useEffect(() => {
        const initWebLLM = async () => {
            if (webllmReady || webllmLoading) return;
            
            // Only try WebLLM if explicitly enabled and we have a good connection
            // Make it truly optional - don't block the app
            setWebllmLoading(true);
            
            // Don't show error message immediately - try silently first
            // Only show success message if it works
            
            try {
                // Add timeout for model loading (5 minutes max)
                const timeoutPromise = new Promise((_, reject) => 
                    setTimeout(() => reject(new Error('Model download timeout after 5 minutes')), 300000)
                );
                
                const initPromise = webllmService.initialize((report) => {
                    setWebllmProgress(report.progress || 0);
                    if (report.progress >= 1) {
                        setSuccessMessage('✅ Local AI model loaded! Chat is now fully offline.');
                        setTimeout(() => setSuccessMessage(''), 4000);
                    }
                });
                
                const result = await Promise.race([initPromise, timeoutPromise]);
                
                if (result.success) {
                    setWebllmReady(true);
                    setWebllmModel(result.model);
                    console.log('✅ WebLLM initialized successfully:', result);
                } else {
                    console.warn('⚠️ WebLLM initialization failed (non-critical):', result.error);
                    // Don't show error - just silently fallback to API
                    setUseWebLLM(false);
                }
            } catch (error) {
                console.warn('⚠️ WebLLM initialization error (non-critical):', error.message);
                // Silently fallback - don't show error to user
                setUseWebLLM(false);
            } finally {
                setWebllmLoading(false);
            }
        };
        
        // Initialize WebLLM in background (truly optional, won't block app)
        if (useWebLLM) {
            // Delay initialization slightly to not slow down app startup
            setTimeout(() => {
                initWebLLM().catch(err => {
                    console.warn('WebLLM init failed (non-critical):', err?.message || String(err));
                    console.log('WEBLLM_INIT_ERROR:', err?.message || String(err));
                    setUseWebLLM(false);
                });
            }, 2000); // Wait 2 seconds after app loads
        }
    }, []); // Only run once on mount
    
    // --- Supabase Auth Init & Listener ---
    // COMPLETELY SKIP AUTH - App works immediately, no waiting
    // Auth is completely optional and non-blocking
    useEffect(() => {
        // Ensure userId is always set (should already be from initial state, but double-check)
        if (!userId) {
            const guestId = localStorage.getItem('samir_guest_id') || `guest-${Date.now()}`;
            localStorage.setItem('samir_guest_id', guestId);
            setUserId(guestId);
        }
        
        // Try to get real user in background (completely non-blocking, silent)
        supabase.auth.getUser().then(({ data }) => {
            if (data?.user?.id) {
                setUserId(data.user.id);
            }
        }).catch(() => {
            // Silent - continue with guest
        });
        
        // Listen for auth changes (non-blocking)
        const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
            if (session?.user?.id) {
                setUserId(session.user.id);
            }
        });
        
        return () => {
            sub?.subscription?.unsubscribe?.();
        };
    }, []); // Only run once on mount - userId set in initial state
    
    // --- Supabase Data Helpers ---
    // Lazy-load: Fetch only last 50 messages to reduce Supabase load
    const fetchMessages = useCallback(async (uid, limit = 50) => {
        // Skip Supabase queries for guest users (they don't have valid UUIDs)
        if (uid && typeof uid === 'string' && uid.startsWith('guest-')) {
            console.log('Skipping Supabase query for guest user');
            return [];
        }
        
        try {
            const { data, error } = await supabase
                .from('messages')
                .select('role,text,created_at')
                .eq('user_id', uid)
                .order('created_at', { ascending: false }) // Get newest first
                .limit(limit); // Only fetch last 50 messages
            
            if (error) throw error;
            
            // Reverse to get chronological order
            return (data || []).reverse();
        } catch (error) {
            console.warn('Error fetching messages:', error);
            return [];
        }
    }, []);

    // ENABLED: Supabase message insertion for multi-user support
    const insertMessage = useCallback(async (uid, role, text) => {
        if (!uid) return Promise.resolve(); // Skip if no user ID
        try {
            const { error } = await supabase
                .from('messages')
                .insert([{ user_id: uid, role, text }]);
            if (error) throw error;
        } catch (e) {
            console.warn('Could not save message to Supabase (falling back to localStorage):', e);
            // Fallback: save to localStorage with user prefix
            const localKey = `samir_history_${uid}`;
            try {
                const existing = JSON.parse(localStorage.getItem(localKey) || '[]');
                existing.push({ role, parts: [{ text }] });
                localStorage.setItem(localKey, JSON.stringify(existing));
            } catch (localError) {
                console.warn('Failed to save to localStorage:', localError);
            }
        }
        return Promise.resolve();
    }, []);


    // --- Profile & Data Persistence Functions ---

    const handleSaveProfile = useCallback(async (data) => {
        // Keep profile local for now; Supabase schema not enforced here
        // Use user-specific localStorage for multi-user support
        setLoading(true);
        setProfileEditorError('');
        try {
            const newProfile = { ...data, memberSince: data?.memberSince || Date.now() };
            const profileKey = `samir_profile_${userId}`;
            localStorage.setItem(profileKey, JSON.stringify(newProfile));
            setProfile(newProfile);
            setTempProfile({ name: newProfile.name, detectiveId: newProfile.detectiveId });
            setShowProfileEditor(false);
            setSuccessMessage('Profile updated successfully!');
            setTimeout(() => setSuccessMessage(''), 5000);
        } catch (e) {
            console.error('Error saving profile locally:', e);
            setProfileEditorError(`Error saving profile: ${e.message}`);
        } finally {
            setLoading(false);
        }
    }, [userId]);
    
    /** Loads user profile, chat history, and the tracker summary (memory) in one go. */
    const loadUserData = useCallback(async () => {
        if (!userId) {
            setIsChatLoaded(false);
            return;
        }
        
        // Enable chat IMMEDIATELY - don't wait for anything
        setIsChatLoaded(true);
        
        // Don't set loading - app should stay responsive
        setProfileEditorError('');
        
        // Set default profile immediately (non-blocking)
        const profileKey = `samir_profile_${userId}`;
        const storedProfile = JSON.parse(localStorage.getItem(profileKey) || 'null');
        if (storedProfile?.name) {
            setProfile(storedProfile);
            setTempProfile({ name: storedProfile.name, detectiveId: storedProfile.detectiveId || '' });
            setShowProfileEditor(false);
        } else {
            // Don't force profile - make it optional
            setShowProfileEditor(false);
            const defaultProfile = { name: 'Guest', detectiveId: '', memberSince: Date.now() };
            setProfile(defaultProfile);
            setTempProfile({ name: 'Guest', detectiveId: '' });
        }
        
        try {
            
            // Load chat from Supabase messages (with error handling and timeout)
            const localHistoryKey = `samir_history_${userId}`;
            
            // Set initial chat history from localStorage immediately (fast)
            const localHistory = localStorage.getItem(localHistoryKey);
            let initialHistory;
            if (localHistory) {
                try {
                    initialHistory = JSON.parse(localHistory);
                } catch (e) {
                    initialHistory = [{ role: 'model', parts: [{ text: t('welcome_message') }] }];
                }
            } else {
                initialHistory = [{ role: 'model', parts: [{ text: t('welcome_message') }] }];
            }
            
            // Get current chat ID (use state getter to ensure we have latest)
            const chatId = currentChatId || `chat-${Date.now()}`;
            
            // Update both state and chat session
            setChatHistory(initialHistory);
            updateChatSession(chatId, {
                messages: initialHistory
            });
            
            // Then try to sync from Supabase in background (with timeout)
            try {
                const timeoutPromise = new Promise((_, reject) => 
                    setTimeout(() => reject(new Error('Supabase timeout')), 5000)
                );
                const messages = await Promise.race([
                    fetchMessages(userId),
                    timeoutPromise
                ]);
                
                if (messages.length === 0) {
                    // insert welcome message once
                    try {
                        if (userId && !userId.startsWith('guest-')) {
                            insertMessage(userId, 'model', t('welcome_message')).catch((err) => {
                                console.warn('Insert welcome message error (non-critical):', err?.message || String(err));
                                console.log('INSERT_MESSAGE_ERROR:', err?.message || String(err));
                            });
                        }
                    } catch (e) {
                        console.warn('Could not insert welcome message to Supabase (using localStorage fallback):', e);
                    }
                } else {
                    const formattedHistory = messages.map(m => ({ role: m.role, parts: [{ text: m.text }] }));
                    
                    // Get current chat ID
                    const chatId = currentChatId || `chat-${Date.now()}`;
                    
                    // Update both state and chat session
                    setChatHistory(formattedHistory);
                    updateChatSession(chatId, {
                        messages: formattedHistory
                    });
                    
                    // Also save to localStorage as backup
                    localStorage.setItem(localHistoryKey, JSON.stringify(formattedHistory));
                }
            } catch (error) {
                console.warn('Could not load messages from Supabase (using local storage):', error.message);
                // Already loaded from localStorage above, so continue
            }
            
            // Tracker summary from Supabase quiz_results (with error handling and timeout)
            // Load in background - don't block the UI
            (async () => {
                let timeoutId = null;
                try {
                    // Skip Supabase queries for guest users (they don't have valid UUIDs)
                    if (userId && typeof userId === 'string' && userId.startsWith('guest-')) {
                        console.log('Skipping quiz_results query for guest user');
                        setTrackerSummary(null);
                        return;
                    }
                    
                    const timeoutPromise = new Promise((_, reject) => {
                        timeoutId = setTimeout(() => {
                            reject(new Error('Tracker timeout after 5 seconds'));
                        }, 5000);
                    });
                    
                    const supabasePromise = supabase
                        .from('quiz_results')
                        .select('score,total_questions,time_taken_ms,detailed_results,timestamp')
                        .eq('user_id', userId)
                        .then(res => {
                            // Clear timeout if request succeeds
                            if (timeoutId) clearTimeout(timeoutId);
                            if (res.error) throw res.error;
                            return res;
                        });
                    
                    const result = await Promise.race([supabasePromise, timeoutPromise]);
                    
                    // Clear timeout if we got here
                    if (timeoutId) clearTimeout(timeoutId);
                    
                    // Handle timeout rejection
                    if (result instanceof Error && result.message.includes('Tracker timeout')) {
                        throw result;
                    }
                    
                    const { data: results, error } = result;
                    if (error) throw error;
                    
                    let weaknessPoints = {};
                    let strengthPoints = {};
                    let quizCount = 0;
                    (results || []).forEach(result => {
                        quizCount++;
                        if (result.detailed_results) {
                            result.detailed_results.forEach(item => {
                                const key = item.question.substring(0, 50) + '...';
                                if (item.isCorrect) {
                                    strengthPoints[key] = (strengthPoints[key] || 0) + 1;
                                } else {
                                    weaknessPoints[key] = (weaknessPoints[key] || 0) + 1;
                                }
                            });
                        }
                    });
                    if (quizCount > 0) {
                        const getTop = (obj, n) => Object.entries(obj)
                            .sort(([,a], [,b]) => b - a)
                            .slice(0, n)
                            .map(([key, count]) => ({ topic: key, count }));
                        setTrackerSummary({
                            lastQuizCount: quizCount,
                            topWeaknesses: getTop(weaknessPoints, 3),
                            topStrengths: getTop(strengthPoints, 3)
                        });
                    } else {
                        setTrackerSummary(null);
                    }
                } catch (trackerError) {
                    // Clear timeout if still set
                    if (timeoutId) clearTimeout(timeoutId);
                    
                    // Log error properly (not silently)
                    console.warn('Could not load tracker summary from Supabase (this is OK):', trackerError.message || trackerError);
                    console.log('TRACKER_ERROR:', trackerError?.message || String(trackerError));
                    
                    // Handle timeout specifically to prevent unhandled rejection
                    if (trackerError?.message?.includes('Tracker timeout')) {
                        console.log('Tracker query timed out (non-critical - continuing without tracker summary)');
                    }
                    
                    setTrackerSummary(null); // Continue without tracker summary
                }
            })().catch(err => {
                // Final catch to prevent unhandled promise rejection
                console.warn('Tracker summary async function error (non-critical):', err?.message || String(err));
                console.log('TRACKER_ASYNC_ERROR:', err?.message || String(err));
                setTrackerSummary(null);
            });
        } catch (e) {
            console.error('[CONSOLE_ERROR] Error loading user data:', e);
            setError(`Error loading user data: ${e.message}.`);
            // Even on error, make sure chat is enabled
            setIsChatLoaded(true);
        } finally {
            // Never set loading to true in loadUserData - keep app responsive
            setIsChatLoaded(true);
        }
    }, [userId, currentChatId, updateChatSession, setChatHistory, t]); // Include all dependencies

    // Data Loading Effect (Profile, Tracker Summary) - Triggered when userId changes
    // Make it non-blocking - don't wait for it
    useEffect(() => {
        if (userId) {
            // Load in background - don't block UI
            loadUserData().catch(() => {
                // Silent fail - app continues
            });
        }
    }, [userId]);
    
    // Message Listener Effect - Triggered when userId or db changes
    // Message listener removed; localStorage is the source of truth


    const handleSaveProfileClick = useCallback(() => {
        if (!tempProfile.name || !tempProfile.detectiveId) {
            setProfileEditorError('Both name and Detective ID are required.');
            return;
        }
        const newProfile = {
            ...profile,
            name: tempProfile.name, 
            detectiveId: tempProfile.detectiveId, 
            memberSince: profile?.memberSince || Date.now()
        };
        handleSaveProfile(newProfile);
    }, [tempProfile, profile, handleSaveProfile]);

    // --- Core AI Functions ---

    // Caching mechanism for AI responses
    const getCachedResponse = async (key) => {
        try {
            const cache = await caches.open('samir-ai-cache');
            const response = await cache.match(key);
            if (response) {
                console.log('Cache hit for:', key);
                return await response.json();
            }
        } catch (e) {
            console.error('Error reading from cache:', e);
        }
        return null;
    };

    const setCachedResponse = async (key, data) => {
        try {
            const cache = await caches.open('samir-ai-cache');
            const response = new Response(JSON.stringify(data), {
                headers: { 'Content-Type': 'application/json' }
            });
            await cache.put(key, response);
        } catch (e) {
            console.error('Error writing to cache:', e);
        }
    };
    
    // Generate PDF ID from filename and file size (hash for consistent ID per file)
    // IMPORTANT: This should be called with the actual file name and size, not from fileContent state
    const generatePDFId = useCallback(async (fileName, fileSize = null) => {
        if (!fileName) return 'unknown-' + Date.now();
        try {
            // Use provided fileSize, or fallback to fileContent, or use 0
            const size = fileSize !== null ? fileSize : (fileContent?.size || 0);
            const encoder = new TextEncoder();
            // Include filename + size for uniqueness (same filename different size = different file)
            // DO NOT include Date.now() - we want consistent ID for same file
            const data = encoder.encode(fileName + '-' + size);
            
            // Check if crypto.subtle is available
            if (!crypto?.subtle) {
                throw new Error('crypto.subtle not available');
            }
            
            const hashBuffer = await crypto.subtle.digest('SHA-256', data);
            const hashArray = Array.from(new Uint8Array(hashBuffer));
            return hashArray.map(b => b.toString(16).padStart(2, '0')).join('').substring(0, 16);
        } catch (error) {
            console.warn('Failed to generate PDF ID with crypto, using fallback:', error);
            // Fallback to simple hash
            const size = fileSize !== null ? fileSize : (fileContent?.size || 0);
            const simpleHash = (fileName + '-' + size).split('').reduce((acc, char) => {
                const hash = ((acc << 5) - acc) + char.charCodeAt(0);
                return hash & hash;
            }, 0);
            return Math.abs(simpleHash).toString(36).substring(0, 16);
        }
    }, [fileContent]);
    
    // --- RAG: Process PDF text into chunks and store in Supabase/IndexedDB ---
    const processPDFForRAG = useCallback(async (pdfText, fileName, fileSize = null, pdfIdOverride = null) => {
        try {
            console.log(`📚 Processing PDF for RAG: ${fileName} (${fileSize || 'unknown'} bytes)`);
            
            // Use provided PDF ID or generate one (use provided to ensure consistency)
            const pdfId = pdfIdOverride || await generatePDFId(fileName, fileSize);
            console.log(`📄 Using PDF ID: ${pdfId} for file: ${fileName}`);
            
            // Clear any old chunks first (safety check - already cleared before this is called)
            setPdfChunks([]);
            
            // Split PDF into smaller chunks (800 chars with 100 overlap) - optimized for WebLLM/TinyLlama
            // Smaller chunks work better with small models and ensure context fits within token limits
            const chunks = splitIntoChunks(stripDocHeaders(pdfText) || pdfText, 800, 100);
            console.log(`✅ Split PDF into ${chunks.length} chunks for RAG (PDF ID: ${pdfId})`);
            
            // Store chunks in memory for immediate use (linked to this PDF ID)
            setPdfChunks(chunks.map(c => ({ 
                text: c.text, 
                chunkId: c.chunkId,
                pdfId: pdfId // Store PDF ID with each chunk for verification
            })));
            
            // Store chunks in Supabase/IndexedDB (async, non-blocking)
            if (userId) {
                console.log('CHUNK_STORE user=', userId, 'pdfId=', pdfId, 'chunks=', chunks.length);
                storePDFChunks(userId, pdfId, chunks).then(result => {
                    if (result.success) {
                        console.log(`💾 Stored ${result.chunksCount} chunks in database`);
                    } else {
                        console.warn('CHUNK_STORE_FAILED:', JSON.stringify(result));
                    }
                }).catch(err => {
                    console.warn('Failed to store chunks in database (non-critical):', err);
                });
            }
            
            // Initialize embeddings service in background for better search later
            embeddingsService.initialize().catch(() => {
                console.warn('Embeddings service init failed - using keyword search only');
            });
            
            console.log('📊 PDF chunks ready for RAG.');
            
        } catch (error) {
            console.error('❌ Error processing PDF for RAG:', error);
        }
    }, [userId, generatePDFId]);

    // Keep reading the rest of a large scanned book after the student can already ask.
    // Each batch is written as it finishes, so closing the app resumes at the next unread page.
    const startBackgroundReading = useCallback(async (file, pdfId, pageNumbers, fileName, fileSize, totalPages) => {
        if (!file || !pdfId || !pageNumbers || !pageNumbers.length) return;
        setReadingBooks(prev => [
            ...prev.filter(b => b.pdfId !== pdfId),
            { pdfId, name: fileName, total: totalPages, pending: pageNumbers.length, done: 0 },
        ]);
        const storeProgress = async () => {
            const text = await rebuildBookText(pdfId, totalPages);
            if (text) await processPDFForRAG(text, fileName, fileSize, pdfId);
        };
        try {
            const pdfjsLib = await loadPdfJs();
            const buf = await file.arrayBuffer();
            const doc = await pdfjsLib.getDocument({ data: buf.slice(0), verbosity: 0 }).promise;
            await readPagesInBatches({
                pdf: doc,
                pageNumbers,
                pdfId,
                lang: OCR_LANG,
                scale: OCR_RENDER_SCALE,
                saveEvery: 5,
                onProgress: async (done, total, lastPage) => {
                    setReadingBooks(prev => prev.map(b => (b.pdfId === pdfId ? { ...b, done, pending: total } : b)));
                    if (done % 20 === 0 || done >= total) await storeProgress();
                },
            });
            await storeProgress();
            setReadingBooks(prev => prev.map(b => (b.pdfId === pdfId ? { ...b, done: b.pending || b.done, finished: true } : b)));
        } catch (e) {
            console.warn('Background reading stopped:', e?.message || e);
            setReadingBooks(prev => prev.map(b => (b.pdfId === pdfId ? { ...b, failed: true } : b)));
        }
    }, [processPDFForRAG]);

    // Read the text inside pictures on pages that already have a clean text layer.
    // Off the critical path: the text layer is searchable immediately, and whatever the
    // pictures say joins the index as it lands. Capped so an illustrated book still ends.
    const startImageTextReading = useCallback(async (file, pdfId, pages, fileName, fileSize, totalPages) => {
        if (!file || !pdfId || !pages || !pages.length) return;
        try {
            const pdfjsLib = await loadPdfJs();
            const buf = await file.arrayBuffer();
            const doc = await pdfjsLib.getDocument({ data: buf.slice(0), verbosity: 0 }).promise;
            await readImageText({
                pdf: doc,
                pages,
                pdfId,
                lang: OCR_LANG,
                maxPages: 120,
                ops: pdfjsLib.OPS,
                onProgress: async (done, total) => {
                    if (done % 10 === 0 || done >= total) {
                        const text = await rebuildBookText(pdfId, totalPages);
                        if (text) await processPDFForRAG(text, fileName, fileSize, pdfId);
                    }
                },
            });
            const text = await rebuildBookText(pdfId, totalPages);
            if (text) await processPDFForRAG(text, fileName, fileSize, pdfId);
        } catch (e) {
            console.warn('Reading text inside pictures stopped:', e?.message || e);
        }
    }, [processPDFForRAG]);
    
    // --- Retrieve relevant PDF chunks for a query (Lightweight RAG) ---
    const retrieveRelevantChunks = useCallback(async (query, topK = 5) => {
        if (!fileContent) return [];
        
        try {
            // Use stored PDF ID from fileContent (if available), otherwise generate
            // CRITICAL: Use stored PDF ID to ensure we get chunks from the CURRENT PDF only
            const pdfId = fileContent.pdfId || await generatePDFId(fileName || fileContent.name, fileContent.size);
            console.log(`📄 Using PDF ID: ${pdfId} for chunk retrieval (file: ${fileContent.name})`);
            
            // Try to use Supabase-stored chunks first (better for large PDFs)
            if (userId && !userId.startsWith('guest-')) {
                try {
                    const chunks = await searchPDFChunks(userId, pdfId, query, topK);
                    if (chunks && chunks.length > 0) {
                        console.log(`🔍 Retrieved ${chunks.length} relevant chunks from database`);
                        return chunks;
                    }
                } catch (dbError) {
                    console.warn('Database chunk search failed, using memory chunks:', dbError);
                }
            }
            
            // Fallback: Use in-memory chunks ONLY if they match current PDF ID
            if (pdfChunks && pdfChunks.length > 0) {
                // CRITICAL: Filter chunks by PDF ID to prevent mixing files
                // Use stored PDF ID from fileContent (if available) to ensure consistency
                const currentPdfId = fileContent.pdfId || await generatePDFId(fileContent.name, fileContent.size);
                const chunksForThisPdf = pdfChunks.filter(c => {
                    // Only include chunks that match the current PDF ID
                    if (c.pdfId) {
                        return c.pdfId === currentPdfId;
                    }
                    // If chunk doesn't have PDF ID, it might be from old code - exclude it to be safe
                    return false;
                });
                
                if (chunksForThisPdf.length === 0) {
                    console.warn('⚠️ In-memory chunks exist but don\'t match current PDF ID. Ignoring old chunks.');
                    return [];
                }
                
                console.log(`🔍 Using ${chunksForThisPdf.length} in-memory chunks for PDF ID: ${currentPdfId}`);
                
                // Try embeddings-based search first
                try {
                    await embeddingsService.initialize();
                    const relevantChunks = await embeddingsService.findSimilarChunks(query, chunksForThisPdf, topK);
                    if (relevantChunks && relevantChunks.length > 0) {
                        console.log(`🔍 Retrieved ${relevantChunks.length} chunks using embeddings`);
                        return relevantChunks.map(c => ({ text: c.text, chunkId: c.chunkId }));
                    }
                } catch (embedError) {
                    console.warn('Embeddings search failed, using keyword search:', embedError);
                }
                
                // Fallback to simple keyword matching
                const queryWords = query.toLowerCase().split(/\s+/).filter(w => w.length > 2);
                const scored = chunksForThisPdf.map(chunk => {
                    const chunkText = chunk.text.toLowerCase();
                    const score = queryWords.reduce((sum, word) => {
                        return sum + (chunkText.match(new RegExp(word, 'g')) || []).length;
                    }, 0);
                    return { ...chunk, score };
                });
                
                return scored
                    .filter(c => c.score > 0)
                    .sort((a, b) => b.score - a.score)
                    .slice(0, topK)
                    .map(c => ({ text: c.text, chunkId: c.chunkId || 0 }));
            }
            
            return [];
        } catch (error) {
            console.error('❌ Error retrieving relevant chunks:', error);
            return [];
        }
    }, [pdfChunks, fileContent, userId, generatePDFId]);

    // Helper function to check if text looks like a title page (has title-like structure)
    const hasTitleLikeStructure = (text) => {
        if (!text || text.length < 10) return false;
        
        const lines = text.split('\n').filter(line => line.trim().length > 0);
        if (lines.length < 2) return false;
        
        // Check for uppercase lines (common in academic papers)
        const hasUppercaseLine = lines.some(line => {
            const trimmed = line.trim();
            return trimmed.length > 5 && trimmed === trimmed.toUpperCase() && /[A-Z]/.test(trimmed);
        });
        
        // Check for common academic paper patterns
        const hasAcademicPatterns = /(abstract|introduction|keywords|author|affiliation|university|department)/i.test(text);
        
        // Check for title-like formatting (short lines at the top)
        const topLines = lines.slice(0, 5);
        const hasShortTitleLines = topLines.some(line => line.trim().length > 10 && line.trim().length < 100);
        
        return hasUppercaseLine || hasAcademicPatterns || hasShortTitleLines;
    };

    // PDF to Text - Enhanced with metadata extraction and improved page 1 handling
    // Uses pdf-lib for metadata and pdfjs-dist for text extraction
    // CRITICAL: For image-only PDFs, runs OCR FIRST

// pdf.js splits Arabic lines into many small items (one per glyph run). Joining them with a space
// shreds the words ("ك ل م ا ت"), so rebuild each line from the item geometry: new line when y moves,
// a space only when the horizontal gap between items is wider than a space.
function joinTextItems(items) {
    let out = '';
    let lastY = null, lastRight = null, lastH = 0;
    for (const it of items || []) {
        const str = it && it.str;
        if (!str) continue;
        const t = it.transform || [0, 0, 0, 10, 0, 0];
        const h = Math.abs(t[3] || t[0]) || 10;
        const x = t[4] || 0;
        const w = typeof it.width === 'number' ? it.width : 0;
        const right = x + w;
        if (lastY === null) {
            out += str;
        } else if (Math.abs(t[5] - lastY) > h * 0.5) {
            out += '\n' + str;
        } else {
            const gap = Math.abs(x - lastRight);
            if (gap > h * 0.35) out += ' ' + str;
            else out += str;
        }
        lastY = t[5]; lastRight = right; lastH = h;
    }
    // NFKC turns Arabic presentation forms (ﻳﺔ ﻫﺪ) into ordinary letters (ية هد); designed RTL
    // exports such as InDesign booklets carry them, and search can never match them.
    const normalized = out.normalize('NFKC').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ');
    return normalized.replace(/[ \t]+/g, ' ').trim();
}

    const extractTextFromPDF = async (file) => {
        try {
            const arrayBuffer = await file.arrayBuffer();
            
            // CRITICAL: For image-only PDFs, detect and run OCR FIRST
            // This ensures we extract lesson pages and structure even from scanned PDFs
            console.log('📄 Starting PDF extraction - will detect if image-only and run OCR first if needed');
            
            // Step 1: Quick check - try to load PDF and check if it has text layers
            let pdfjsLib = await loadPdfJs();
            const pdfjsVersion = pdfjsLib.version || '4.4.168';
            
            // Fetch worker with error handling
            let workerCode;
            let workerUrl = null;
            try {
                const response = await fetch(PDF_WORKER_URL, {
                    signal: AbortSignal.timeout(10000)
                });
                if (response.ok) {
                    workerCode = await response.text();
                } else {
                    throw new Error(`Worker fetch failed: ${response.status}`);
                }
            } catch (error) {
                console.warn('Worker fetch failed, using fallback:', error);
                try {
                    const fallbackResponse = await fetch(`https://cdn.jsdelivr.net/npm/pdfjs-dist@${pdfjsVersion}/build/pdf.worker.min.mjs`, {
                        signal: AbortSignal.timeout(10000)
                    });
                    if (fallbackResponse.ok) {
                        workerCode = await fallbackResponse.text();
                    }
                } catch (fallbackError) {
                    console.error('All worker fetch attempts failed');
                    pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_WORKER_FALLBACK;
                }
            }
            
            if (workerCode) {
                const workerBlob = new Blob([workerCode], { type: 'application/javascript' });
                workerUrl = URL.createObjectURL(workerBlob);
                pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;
            }
            
            await ensurePdfPassword(pdfjsLib, arrayBuffer, lang);
            // Load PDF to check if it's image-only
            const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer.slice(0), password: PDF_PASSWORD || undefined, verbosity: 0 });
            const pdf = await loadingTask.promise;
            const totalPages = pdf.numPages;
            const rangeSel = askPdfRange(pdf.numPages, lang);
            
            // Quick check: Try to extract text from first 3 pages
            let hasTextLayer = false;
            let totalTextLength = 0;
            
            for (let i = 1; i <= Math.min(3, totalPages); i++) {
                try {
                    const page = await pdf.getPage(i);
                    const textContent = await page.getTextContent();
                    const pageText = textContent.items.map(item => item.str).join(' ').trim();
                    totalTextLength += pageText.length;
                    if (pageText.length > 50) {
                        hasTextLayer = true;
                        break;
                    }
                    page.cleanup();
                } catch (e) {
                    console.warn(`Page ${i} check failed:`, e);
                }
            }
            
            // If very little text (< 50 chars per page on average), it's likely image-only
            const avgTextPerPage = totalTextLength / Math.min(3, totalPages);
            // Scanned books now go through the same per-page loop as everything else: each page
            // is classified, queued for OCR, read in batches and recorded. The old one-shot
            // "OCR every page first" branch is kept below but never taken.
            const isImageOnlyPDF = false && avgTextPerPage < 50;
            
            if (isImageOnlyPDF) {
                console.log('📸 Detected image-only PDF. Running OCR on all pages FIRST...');
                setSuccessMessage('This file is scanned. Reading all pages (this may take several minutes)...');
                
                // Run OCR on ALL pages first
                let ocrFullText = '';
                const lessonPages = []; // Store lesson page numbers
                const pageStructure = []; // Store page structure info
                
                const fileKey = `${file.name}|${file.size}`;
                const pageTexts = {};
                const queue = [];
                for (let i = rangeSel.from; i <= rangeSel.to; i++) queue.push(i);
                const rangeCount = queue.length;
                let doneCount = 0;
                let fromCache = 0;
                const report = () => setUp(
                    `Reading scanned pages: ${doneCount} of ${rangeCount} done`,
                    `قراءة الصفحات الممسوحة: ${doneCount} من ${rangeCount} تمّت`,
                    10 + 85 * doneCount / rangeCount);
                report();
                const runPage = async (i) => {
                    const ck = `${fileKey}|${i}`;
                    let t = await cacheGet(ck);
                    if (typeof t === 'string') { fromCache++; }
                    else {
                        const page = await pdf.getPage(i);
                        const viewport = page.getViewport({ scale: 2.0 }); // ~150 dpi: faster than 3.0, still good for OCR
                        const canvas = document.createElement('canvas');
                        const context = canvas.getContext('2d');
                        canvas.height = viewport.height;
                        canvas.width = viewport.width;
                        await page.render({ canvasContext: context, viewport: viewport }).promise;
                        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
                        canvas.width = 0; canvas.height = 0;
                        page.cleanup();
                        t = blob ? await ocrBlob(blob, 'eng+ara') : '';
                        await cacheSet(ck, t || '');
                    }
                    pageTexts[i] = t || '';
                    doneCount++;
                    report();
                };
                await Promise.all(Array.from({ length: ocrWorkerCount() }, async () => {
                    while (queue.length) {
                        const i = queue.shift();
                        try { await runPage(i); } catch (pageError) { console.warn(`Page ${i} OCR failed:`, pageError); doneCount++; report(); }
                    }
                }));
                if (fromCache > 0) console.log(`Resumed ${fromCache} pages from the saved cache`);
                const lessonPatterns = [
                    /الدرس\s*(?:الأول|الثاني|الثالث|الرابع|الخامس|\d+)/i,
                    /الوحدة\s*(?:الأولى|الثانية|الثالثة|الرابعة|الخامسة|\d+)/i,
                    /Unit\s+\d+/i,
                    /Chapter\s+\d+/i,
                    /Lesson\s+\d+/i
                ];
                for (let i = rangeSel.from; i <= rangeSel.to; i++) {
                    const ocrText = pageTexts[i];
                    if (ocrText && ocrText.trim().length > 0) {
                        ocrFullText += `--- Page ${i} (scan) ---\n${ocrText.trim()}\n\n`;
                        for (const pattern of lessonPatterns) {
                            if (pattern.test(ocrText)) {
                                const match = ocrText.match(pattern);
                                lessonPages.push({ page: i, marker: match[0], text: ocrText.substring(0, 200) });
                                break;
                            }
                        }
                        pageStructure.push({ page: i, hasText: true, textLength: ocrText.length, preview: ocrText.substring(0, 100) });
                    }
                }
                
                // Cleanup worker URL
                if (workerUrl) {
                    URL.revokeObjectURL(workerUrl);
                }
                
                if (ocrFullText.length > 100) {
                    console.log(`✅ OCR extraction complete: ${ocrFullText.length} characters from ${totalPages} pages`);
                    console.log(`📌 Found ${lessonPages.length} lesson markers:`, lessonPages);
                    
                    // Build metadata with lesson pages info
                    const metadataBlock = `[DOCUMENT_METADATA]
Title: Scanned document
Authors: Not found
Publisher: Not found
Total Pages: ${totalPages}
[/DOCUMENT_METADATA]

[LESSON_PAGES]
${lessonPages.length > 0 ? lessonPages.map(lp => `Page ${lp.page}: ${lp.marker}`).join('\n') : 'No lesson markers found'}
[/LESSON_PAGES]

[PAGE_STRUCTURE]
${pageStructure.map(ps => `Page ${ps.page}: ${ps.textLength} chars`).join('\n')}
[/PAGE_STRUCTURE]

${ocrFullText}`;
                    
                    return metadataBlock.trim();
                } else {
                    throw new Error('Scan reading returned too little text');
                }
            }
            
            // If PDF has text layer, continue with normal extraction
            console.log('✅ PDF has text layer, using normal extraction');
            
            // Step 1: Extract metadata using pdf-lib
            let metadata = {
                title: '',
                author: '',
                subject: '',
                keywords: ''
            };
            
            try {
                const { PDFDocument } = await import('pdf-lib');
                const pdfDoc = await PDFDocument.load(arrayBuffer);
                
                metadata.title = pdfDoc.getTitle() || '';
                metadata.author = pdfDoc.getAuthor() || '';
                metadata.subject = pdfDoc.getSubject() || '';
                metadata.keywords = pdfDoc.getKeywords() || '';
                
                console.log('📄 PDF Metadata extracted:', metadata);
            } catch (metadataError) {
                console.warn('Could not extract metadata with pdf-lib, trying pdfjs-dist:', metadataError);
                // Fallback: Try pdfjs-dist metadata
                try {
                    const pdfjsLib = await loadPdfJs();
                    const pdfjsVersion = pdfjsLib.version || '4.4.168';
                    
                    // Fetch worker with error handling
                    let workerCode;
                    try {
                        const response = await fetch(PDF_WORKER_URL, {
                            signal: AbortSignal.timeout(10000)
                        });
                        if (response.ok) {
                            workerCode = await response.text();
                        } else {
                            throw new Error(`Worker fetch failed: ${response.status}`);
                        }
                    } catch (error) {
                        console.warn('Worker fetch failed, using fallback:', error);
                        try {
                            const fallbackResponse = await fetch(`https://cdn.jsdelivr.net/npm/pdfjs-dist@${pdfjsVersion}/build/pdf.worker.min.mjs`, {
                                signal: AbortSignal.timeout(10000)
                            });
                            if (fallbackResponse.ok) {
                                workerCode = await fallbackResponse.text();
                            }
                        } catch (fallbackError) {
                            console.error('All worker fetch attempts failed');
                            pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_WORKER_FALLBACK;
                        }
                    }
                    
                    if (workerCode) {
                        const metadataWorkerBlob = new Blob([workerCode], { type: 'application/javascript' });
                        const metadataWorkerUrl = URL.createObjectURL(metadataWorkerBlob);
                        pdfjsLib.GlobalWorkerOptions.workerSrc = metadataWorkerUrl;
                        
                        const metadataLoadingTask = pdfjsLib.getDocument({ data: arrayBuffer.slice(0), password: PDF_PASSWORD || undefined, verbosity: 0 });
                        const metadataPdf = await metadataLoadingTask.promise;
                        const pdfMetadata = await metadataPdf.getMetadata();
                    
                    if (pdfMetadata?.info) {
                        metadata.title = pdfMetadata.info.Title || '';
                        metadata.author = pdfMetadata.info.Author || '';
                        metadata.subject = pdfMetadata.info.Subject || '';
                        metadata.keywords = pdfMetadata.info.Keywords || '';
                    }
                    
                        URL.revokeObjectURL(metadataWorkerUrl);
                    }
                } catch (fallbackError) {
                    console.warn('Could not extract metadata:', fallbackError);
                }
            }
            
            // Step 2: Extract text using pdfjs-dist (reuse if already loaded)
            // If we already loaded PDF for metadata, reuse it; otherwise load it
            let textPdfjsLib, textPdf, textWorkerUrl = null;
            
            if (!pdf) {
                // Need to load PDF for text extraction
                textPdfjsLib = await loadPdfJs();
                const textPdfjsVersion = textPdfjsLib.version || '4.4.168';
                
                // Fetch worker with retry logic and error handling
                let textWorkerCode;
                try {
                    const textWorkerUrlStr = `https://unpkg.com/pdfjs-dist@${textPdfjsVersion}/build/pdf.worker.min.mjs`;
                    const response = await fetch(textWorkerUrlStr, {
                        method: 'GET',
                        cache: 'default',
                        signal: AbortSignal.timeout(10000)
                    });
                    
                    if (!response.ok) {
                        throw new Error(`Worker fetch failed: ${response.status}`);
                    }
                    
                    textWorkerCode = await response.text();
                } catch (fetchError) {
                    console.warn('Worker fetch failed, using fallback:', fetchError);
                    try {
                        const fallbackResponse = await fetch(`https://cdn.jsdelivr.net/npm/pdfjs-dist@${textPdfjsVersion}/build/pdf.worker.min.mjs`, {
                            signal: AbortSignal.timeout(10000)
                        });
                        if (fallbackResponse.ok) {
                            textWorkerCode = await fallbackResponse.text();
                        }
                    } catch (fallbackError) {
                        console.error('All worker fetch attempts failed');
                        textPdfjsLib.GlobalWorkerOptions.workerSrc = PDF_WORKER_FALLBACK;
                    }
                }
                
                if (textWorkerCode) {
                    const textWorkerBlob = new Blob([textWorkerCode], { type: 'application/javascript' });
                    textWorkerUrl = URL.createObjectURL(textWorkerBlob);
                    textPdfjsLib.GlobalWorkerOptions.workerSrc = textWorkerUrl;
                }
                
                const textLoadingTask = textPdfjsLib.getDocument({ data: arrayBuffer.slice(0), password: PDF_PASSWORD || undefined, verbosity: 0 });
                textPdf = await textLoadingTask.promise;
            } else {
                // Reuse the PDF we already loaded
                textPdf = pdf;
            }
            
            // Read exactly the range the student chose. The old floor of 30 pages overrode a
            // smaller choice ("1-10" still read 30) and made the coverage line report pages the
            // student never asked for.
            const maxPages = Math.min(textPdf.numPages, PDF_RANGE.to > 0 ? PDF_RANGE.to : Math.min(textPdf.numPages, 30));
            BOOK_TOTAL_PAGES = textPdf.numPages || 0;
            
            let page1Text = '';
            let restOfDocumentText = '';
            let extractedTitle = '';
            let extractedAuthors = '';
            let extractedPublisher = '';
            
            // A book that needs OCR is read in two stages: enough pages to start asking, then the
            // rest in the background. A book with a clean text layer never comes near this.
            const BIG_BOOK_PAGES = 50;
            const FIRST_BATCH_PAGES = 20;
            const pageTexts = new Map();   // page number -> { text, source }
            const ocrQueue = [];           // pages whose letters are not in the file
            const imagePages = [];         // readable pages that also carry pictures
            let activePdfId = null;
            try { activePdfId = await generatePDFId(file.name, file.size); } catch (e) { activePdfId = null; }
            // Process each page
            for (let i = 1; i <= maxPages; i++) {
                try {
                    const page = await pdf.getPage(i);
                    
                    // Try native text extraction first (fast)
                    const textContent = await page.getTextContent();
                    const items = textContent.items; // Available for all pages
                    
                    if (i === 1) {
                        // Special handling for page 1 - Extract title, authors, and publisher
                        console.log('📄 Processing Page 1 - extracting title, authors, publisher, and full text...');
                        
                        // Extract structured information from page 1 using text positioning
                        const viewport = page.getViewport({ scale: 1.0 });
                        
                        // Group text items by Y position (lines) to identify title and authors
                        const linesByY = {};
                        items.forEach(item => {
                            const y = Math.round(item.transform[5]); // Y position
                            if (!linesByY[y]) {
                                linesByY[y] = [];
                            }
                            linesByY[y].push(item);
                        });
                        
                        // Sort lines by Y position (top to bottom)
                        const sortedLines = Object.keys(linesByY)
                            .map(y => ({
                                y: parseFloat(y),
                                items: linesByY[y].sort((a, b) => a.transform[4] - b.transform[4]) // Sort by X position
                            }))
                            .sort((a, b) => b.y - a.y); // Top to bottom
                        
                        // Extract title: First significant text block (usually at top, before authors)
                        if (sortedLines.length > 0) {
                            // Find the first substantial line (title candidates)
                            // Titles are usually at the top, before authors/abstract
                            for (let lineIdx = 0; lineIdx < Math.min(8, sortedLines.length); lineIdx++) {
                                const line = sortedLines[lineIdx];
                                const lineText = line.items.map(item => item.str).join('').trim();
                                
                                // Skip headers, page numbers, dates, empty lines
                                if (lineText.length > 8 && 
                                    !/^(page|p\.|pp\.|\d{1,2}\/\d{1,2}\/\d{4}|\d{4})$/i.test(lineText) &&
                                    !lineText.match(/^\d+$/) &&
                                    !lineText.match(/^[A-Z]{2,}$/)) { // Skip all-caps headers like "JOURNAL"
                                    
                                    // Check if this looks like a title (not author line, not abstract/keywords)
                                    const lowerText = lineText.toLowerCase();
                                    if (!lowerText.includes('abstract') &&
                                        !lowerText.includes('keywords') &&
                                        !lowerText.includes('introduction') &&
                                        !lowerText.startsWith('doi:') &&
                                        !lowerText.startsWith('received:') &&
                                        !lowerText.startsWith('accepted:')) {
                                        
                                        // Title should be substantial and not just a single name
                                        // Allow titles that are longer or have multiple words
                                        if (lineText.length > 20 || lineText.split(/\s+/).length >= 3) {
                                            extractedTitle = lineText;
                                            console.log('📌 Extracted title:', extractedTitle);
                                            break;
                                        }
                                    }
                                }
                            }
                            
                            // Extract authors: Look for lines with author patterns (names, affiliations, superscripts)
                            // Authors usually appear after title, before abstract
                            // Capture full author block including superscripts, accents, and affiliations
                            let authorLines = [];
                            for (let lineIdx = 0; lineIdx < Math.min(20, sortedLines.length); lineIdx++) {
                                const line = sortedLines[lineIdx];
                                const lineText = line.items.map(item => {
                                    // Preserve superscripts, accents, and special characters exactly as they appear
                                    return item.str;
                                }).join('').trim();
                                
                                // Skip if too short or empty
                                if (lineText.length < 3) continue;
                                
                                const lowerText = lineText.toLowerCase();
                                
                                // Stop if we hit abstract/keywords/introduction
                                if (lowerText.includes('abstract') ||
                                    lowerText.includes('keywords') ||
                                    lowerText.includes('introduction') ||
                                    lowerText.startsWith('doi:')) {
                                    break;
                                }
                                
                                // Look for author patterns: names with superscripts, affiliations, "and", commas
                                const hasAuthorPattern = 
                                    lineText.match(/[A-Z][a-z]+\s+[A-Z][a-z]+/) || // Name pattern: "John Smith"
                                    lineText.match(/[A-Z][a-z]+\s+[A-Z]\./) || // Initial pattern: "John A."
                                    lineText.match(/[A-Z][a-z]+\s+[A-Z][a-z]+\s+[A-Z][a-z]+/) || // Full name: "John A. Smith"
                                    (lineText.match(/\d+/) && lineText.match(/[A-Z][a-z]+/)) || // Superscript numbers with names
                                    lineText.includes('*') || // Affiliations
                                    lineText.includes('and') ||
                                    lineText.includes(',');
                                
                                if (hasAuthorPattern) {
                                    authorLines.push(lineText);
                                    console.log('👤 Found author line:', lineText);
                                } else if (authorLines.length > 0) {
                                    // If we already found authors, this might be an affiliation line
                                    // Include it if it contains affiliation keywords
                                    if (lowerText.includes('university') ||
                                        lowerText.includes('department') ||
                                        lowerText.includes('institute') ||
                                        lowerText.includes('college') ||
                                        lowerText.includes('@') || // Email
                                        lineText.match(/\d+/)) { // Numbers (affiliation IDs)
                                        authorLines.push(lineText);
                                    } else {
                                        // Stop if we hit non-author content after authors
                                        break;
                                    }
                                }
                            }
                            
                            // Combine all author lines, preserving formatting
                            if (authorLines.length > 0) {
                                extractedAuthors = authorLines.join(' ');
                                console.log('👤 Extracted full authors block:', extractedAuthors);
                            }
                        }
                        
                        // Build full page 1 text with the same geometry join as every other page.
                        const pageText = joinTextItems(items);
                        page1Text = pageText;
                        // Page 1 goes through the same OCR decision as every other page.
                        const p1Short = !pageText || pageText.length <= SHORT_TEXT_CHARS;
                        let p1Info = { coverage: 0, regions: [] };
                        try { p1Info = await pageImageRegions(page, pdfjsLib.OPS); } catch (e) { p1Info = { coverage: 0, regions: [] }; }
                        const p1Picture = p1Short && p1Info.coverage >= IMAGE_COVERAGE_THRESHOLD;
                        pageTexts.set(1, { text: pageText || '', source: 'text' });
                        if (!pageText || pageText.length <= 50 || isSuspect(pageText) || p1Picture) ocrQueue.push(1);
                        else if (p1Info.regions.length) imagePages.push({ pageNo: 1, baseText: pageText || '' });
                        
                        // ALWAYS perform OCR on page 1 to capture:
                        // - Publisher names in logos
                        // - Text in headers/footers
                        // - Any text missed by native extraction
                        setUp('Checking the first page', 'فحص الصفحة الأولى', 70);
                        const viewportOCR = page.getViewport({ scale: 2.5 }); // Higher scale for better OCR quality
                        const canvas = document.createElement('canvas');
                        const context = canvas.getContext('2d');
                        canvas.height = viewportOCR.height;
                        canvas.width = viewportOCR.width;
                        
                        await page.render({ canvasContext: context, viewport: viewportOCR }).promise;
                        
                        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
                        if (blob) {
                            try {
                                // OCR with English + Arabic language support for better publisher name detection
                                const { data: { text: ocrText } } = await Tesseract.recognize(blob, 'eng+ara', {
                                    logger: () => {} // Silent OCR
                                });
                                
                                if (ocrText && ocrText.trim().length > 0) {
                                    // Extract publisher from OCR (look for publisher patterns)
                                    const publisherPatterns = [
                                        /published\s+by\s+([A-Z][A-Za-z\s&]+)/i,
                                        /publisher[:\s]+([A-Z][A-Za-z\s&]+)/i,
                                        /©\s+(\d{4})\s+([A-Z][A-Za-z\s&]+)/i,
                                        /(MDPI|Springer|Elsevier|IEEE|ACM|Wiley|Taylor\s+&\s+Francis|Oxford|Cambridge)/i
                                    ];
                                    
                                    for (const pattern of publisherPatterns) {
                                        const match = ocrText.match(pattern);
                                        if (match) {
                                            extractedPublisher = match[1] || match[2] || match[0];
                                            console.log('🏢 Extracted publisher from OCR:', extractedPublisher);
                                            break;
                                        }
                                    }
                                    
                                    // Combine both native text extraction and OCR for maximum coverage
                                    const combinedText = [pageText, ocrText].filter(t => t && t.trim()).join('\n\n');
                                    
                                    // Remove exact duplicates while preserving order
                                    const allLines = combinedText.split('\n');
                                    const seen = new Set();
                                    const uniqueLines = [];
                                    
                                    for (const line of allLines) {
                                        const trimmed = line.trim();
                                        const normalized = trimmed.toLowerCase();
                                        
                                        // Skip empty lines and exact duplicates
                                        if (trimmed.length > 2 && !seen.has(normalized)) {
                                            seen.add(normalized);
                                            uniqueLines.push(line);
                                        }
                                    }
                                    
                                    // Page 1 text stays the text layer; the shared OCR stage below
                                    // decides whether OCR reads the page better.
                                    console.log('✅ Page 1 text combined from native extraction + OCR (includes logos/publisher names)');
                                    
                                    if (ocrText.trim().length > pageText.length * 1.5) {
                                        console.log('📸 OCR found significantly more text - likely captured logos/images');
                                    }
                                } else {
                                    console.log('⚠️ OCR returned no text for page 1, using native extraction only');
                                }
                            } catch (ocrError) {
                                console.warn('OCR failed for page 1, using native extraction:', ocrError);
                                // Keep the native extracted text if OCR fails
                            }
                        }
                        
                        // Cleanup canvas
                        canvas.width = 0;
                        canvas.height = 0;
                    } else {
                        // Regular processing for other pages: read the text layer now, queue the pages that
                        // only OCR can read, and let the OCR stage below decide the order.
                        const pageText = joinTextItems(items);
                        // A page is read as an image when its letters are wrong, or when it carries
                        // little text but is mostly a picture: a scanned cover, a logo page, an advert.
                        const shortText = !pageText || pageText.length <= SHORT_TEXT_CHARS;
                        let imgInfo = { coverage: 0, regions: [] };
                        try { imgInfo = await pageImageRegions(page, pdfjsLib.OPS); } catch (e) { imgInfo = { coverage: 0, regions: [] }; }
                        const mostlyPicture = shortText && imgInfo.coverage >= IMAGE_COVERAGE_THRESHOLD;
                        const needsOcr = !pageText || pageText.length <= 50 || isSuspect(pageText) || mostlyPicture;
                        pageTexts.set(i, { text: pageText || '', source: 'text' });
                        if (needsOcr) ocrQueue.push(i);
                        else if (imgInfo.regions.length) imagePages.push({ pageNo: i, baseText: pageText || '' });
                    }
                    
                    page.cleanup();
                } catch (pageError) {
                    console.warn(`Page ${i} failed:`, pageError);
                    // Continue with next page
                }
            }
            
            // Cleanup worker blob URL
            URL.revokeObjectURL(workerUrl);
            
            // ---- OCR stage ----
            // Clean text layer: nothing to do, the book is ready and no OCR runs.
            // Needs OCR and 50 pages or fewer: read it all now, with progress, no note.
            // Needs OCR and over 50 pages: read the first batch now so the student can start
            // asking, and hand the rest to the background reader.
            let backgroundPages = [];
            if (ocrQueue.length) {
                const bigBook = maxPages > BIG_BOOK_PAGES;
                const firstBatch = bigBook ? ocrQueue.slice(0, FIRST_BATCH_PAGES) : ocrQueue;
                backgroundPages = bigBook ? ocrQueue.slice(FIRST_BATCH_PAGES) : [];
                if (bigBook) {
                    setSuccessMessage('الكتاب كبير، سنبدأ بأول 20 صفحة ونكمل الباقي في الخلفية.');
                    setTimeout(() => setSuccessMessage(''), 8000);
                }
                await readPagesInBatches({
                    pdf,
                    pageNumbers: firstBatch,
                    pdfId: activePdfId,
                    lang: OCR_LANG,
                    scale: OCR_RENDER_SCALE,
                    // A real percentage for the reading stage: it fills the band from 70% to 95%,
                    // so the card shows a number instead of "NaN%".
                    onProgress: (done, total, lastPage) => {
                        const pct = total > 0 ? 70 + Math.round((25 * Math.min(done, total)) / total) : 95;
                        setUp(`Reading page ${lastPage || done} (${done} of ${total} pages)`, `قراءة الصفحة ${lastPage || done} (${done} من ${total})`, pct);
                    },
                    baseTextFor: (pageNo) => (pageTexts.get(pageNo) || {}).text || '',
                    onPage: (pageNo, chosenText, source) => {
                        pageTexts.set(pageNo, { text: source === 'unreadable' ? '' : chosenText, source });
                    },
                });
            }
            // Serialize what has been read so far, keeping every page accounted for.
            for (let p = 1; p <= maxPages; p += 1) {
                const rec = pageTexts.get(p);
                if (!rec) {
                    if (p === 1) continue;
                    restOfDocumentText += `\n--- Page ${p} (not read) ---\n[This page has not been read yet.]\n`;
                } else if (rec.source === 'unreadable') {
                    restOfDocumentText += `\n--- Page ${p} (unreadable) ---\n[This page could not be read as text.]\n`;
                } else {
                    restOfDocumentText += `\n--- Page ${p}${rec.source === 'ocr' ? ' (ocr)' : ''} ---\n${rec.text}\n`;
                }
            }
            // Every page that was read from the text layer gets a row too, so coverage is the
            // truth: a book with a clean text layer is complete the moment it finishes.
            if (activePdfId) {
                const readRows = [];
                // Page 1 is read on its own path, so it gets its own row: without it coverage
                // reports a fully read book as still being read.
                if (page1Text) readRows.push({ page_no: 1, status: 'read', page_text: page1Text, source: 'text' });
                for (let p = 1; p <= maxPages; p += 1) {
                    const rec = pageTexts.get(p);
                    if (!rec || rec.source === 'unreadable') continue;
                    readRows.push({ page_no: p, status: 'read', page_text: rec.text, source: rec.source });
                }
                if (readRows.length) {
                    // Page 1 is pushed above and again by the loop, and Postgres refuses an upsert
                    // whose payload touches the same row twice: the whole save was lost and the book
                    // looked half-read. One row per page, the last one wins.
                    const uniqueRows = [...new Map(readRows.map((r) => [r.page_no, r])).values()];
                    savePageResults(activePdfId, uniqueRows).catch(err => console.warn('Saving page coverage failed:', err));
                }
            }

            if (imagePages.length && activePdfId) {
                startImageTextReading(file, activePdfId, imagePages, file.name, file.size, maxPages)
                    .catch(err => console.warn('Reading text inside pictures failed:', err));
            }
            if (backgroundPages.length && activePdfId) {
                // Fire and forget: the student can ask about the pages already read.
                startBackgroundReading(file, activePdfId, backgroundPages, file.name, file.size, maxPages)
                    .catch(err => console.warn('Background reading failed:', err));
            }

            // CRITICAL: Check if document has weak text extraction overall
            // If average text per page is very low, this is likely a scanned PDF
            // Run OCR on ALL pages automatically
            const totalExtractedText = (page1Text || '') + restOfDocumentText;
            const avgCharsPerPage = totalExtractedText.length / maxPages;
            const WEAK_TEXT_THRESHOLD = 100; // If average < 100 chars per page, likely scanned
            
            if (avgCharsPerPage < WEAK_TEXT_THRESHOLD && maxPages > 0) {
                console.log(`⚠️ Weak text extraction detected (${avgCharsPerPage.toFixed(0)} chars/page). Running OCR on all pages...`);
                setSuccessMessage('This file is scanned. Reading all pages (this may take a minute)...');
                
                // Re-process all pages with OCR
                const pdfjsLib2 = await loadPdfJs();
                const pdfjsVersion2 = pdfjsLib2.version || '4.4.168';
                
                // Fetch worker with error handling
                let workerCode2;
                try {
                    const response = await fetch(PDF_WORKER_URL, {
                        signal: AbortSignal.timeout(10000)
                    });
                    if (response.ok) {
                        workerCode2 = await response.text();
                    } else {
                        throw new Error(`Worker fetch failed: ${response.status}`);
                    }
                } catch (error) {
                    console.warn('Worker fetch failed, using fallback:', error);
                    try {
                        const fallbackResponse = await fetch(`https://cdn.jsdelivr.net/npm/pdfjs-dist@${pdfjsVersion2}/build/pdf.worker.min.mjs`, {
                            signal: AbortSignal.timeout(10000)
                        });
                        if (fallbackResponse.ok) {
                            workerCode2 = await fallbackResponse.text();
                        }
                    } catch (fallbackError) {
                        console.error('All worker fetch attempts failed');
                        pdfjsLib2.GlobalWorkerOptions.workerSrc = PDF_WORKER_FALLBACK;
                    }
                }
                
                let workerUrl2 = null;
                if (workerCode2) {
                    const workerBlob2 = new Blob([workerCode2], { type: 'application/javascript' });
                    workerUrl2 = URL.createObjectURL(workerBlob2);
                    pdfjsLib2.GlobalWorkerOptions.workerSrc = workerUrl2;
                }
                
                const loadingTask2 = pdfjsLib2.getDocument({ data: arrayBuffer.slice(0), password: PDF_PASSWORD || undefined, verbosity: 0 });
                const pdf2 = await loadingTask2.promise;
                
                let ocrFullText = '';
                for (let i = 1; i <= Math.min(pdf2.numPages, 30); i++) {
                    try {
                        const page = await pdf2.getPage(i);
                        const viewport = page.getViewport({ scale: 2.5 });
                        const canvas = document.createElement('canvas');
                        const context = canvas.getContext('2d');
                        canvas.height = viewport.height;
                        canvas.width = viewport.width;
                        
                        await page.render({ canvasContext: context, viewport: viewport }).promise;
                        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
                        
                        if (blob) {
                            try {
                                // Use Arabic + English OCR for scanned PDFs
                                const { data: { text: ocrText } } = await Tesseract.recognize(blob, 'eng+ara', {
                                    logger: () => {}
                                });
                                
                                if (ocrText && ocrText.trim().length > 0) {
                                    ocrFullText += `\n--- Page ${i} (scan) ---\n${ocrText.trim()}\n`;
                                }
                            } catch (ocrError) {
                                console.warn(`OCR failed for page ${i}:`, ocrError);
                            }
                        }
                        
                        // Cleanup
                        canvas.width = 0;
                        canvas.height = 0;
                        page.cleanup();
                    } catch (pageError) {
                        console.warn(`Page ${i} OCR failed:`, pageError);
                    }
                }
                
                if (workerUrl2) URL.revokeObjectURL(workerUrl2);
                
                // Replace text with OCR results if OCR found more content
                if (ocrFullText.trim().length > totalExtractedText.length) {
                    console.log('✅ OCR found more text than native extraction. Using OCR results.');
                    restOfDocumentText = ocrFullText;
                    // Also update page1Text if OCR found content for page 1
                    const page1OcrMatch = ocrFullText.match(/--- Page 1 \(scan\) ---\n([\s\S]*?)(?=\n--- Page 2|$)/);
                    if (page1OcrMatch) {
                        page1Text = page1OcrMatch[1].trim();
                    }
                }
            }
            
            // Step 3: Extract comprehensive book structure and metadata
            // Analyze full text to identify structural elements
            const fullTextForAnalysis = (page1Text || '') + '\n\n' + (restOfDocumentText || '');
            
            // Extract comprehensive book metadata
            const extractBookStructure = (text) => {
                const structure = {
                    tableOfContents: [],
                    index: [],
                    introduction: '',
                    units: [],
                    chapters: [],
                    tables: [],
                    references: [],
                    pageNumbers: [],
                    publicationDate: '',
                    shapesAndBubbles: []
                };
                
                const lines = text.split('\n');
                let currentSection = '';
                let tocStart = false;
                let indexStart = false;
                let introStart = false;
                let refStart = false;
                
                lines.forEach((line, idx) => {
                    const trimmed = line.trim();
                    const lower = trimmed.toLowerCase();
                    
                    // Detect Table of Contents
                    if (/(table\s+of\s+contents|محتويات|فهرس|المحتويات)/i.test(trimmed)) {
                        tocStart = true;
                        structure.tableOfContents.push({ type: 'header', text: trimmed, page: idx });
                    } else if (tocStart && (/(introduction|chapter|unit|chapter|unit|chapter|unit)/i.test(lower) || /^\d+/.test(trimmed))) {
                        if (trimmed.length > 0 && trimmed.length < 200) {
                            structure.tableOfContents.push({ text: trimmed, page: idx });
                        }
                        if (/(chapter|unit|introduction)/i.test(lower) && idx > 10) {
                            tocStart = false; // End of TOC
                        }
                    }
                    
                    // Detect Index
                    if (/(^index$|^الفهرس$|^المسرد$)/i.test(trimmed)) {
                        indexStart = true;
                    } else if (indexStart && trimmed.length > 0 && trimmed.length < 150) {
                        structure.index.push({ text: trimmed, page: idx });
                        if (idx > 20 && !/([a-z]+\s+\d+|\d+\s+[a-z]+)/i.test(trimmed)) {
                            indexStart = false;
                        }
                    }
                    
                    // Detect Introduction
                    if (/(^introduction|^مقدمة|^تمهيد)/i.test(trimmed)) {
                        introStart = true;
                        structure.introduction = trimmed;
                    } else if (introStart && trimmed.length > 0) {
                        if (!structure.introduction.includes(trimmed.substring(0, 100))) {
                            structure.introduction += '\n' + trimmed;
                        }
                        if (/(^chapter|^unit|^chapter|^unit|^الفصل|^الوحدة)/i.test(trimmed)) {
                            introStart = false;
                        }
                    }
                    
                    // Detect Units/Chapters (Arabic and English)
                    const unitPattern = /(unit\s+\d+|الوحدة\s+\d+|chapter\s+\d+|الفصل\s+\d+|الدرس\s+\d+)/i;
                    if (unitPattern.test(trimmed)) {
                        const match = trimmed.match(unitPattern);
                        structure.units.push({ 
                            name: trimmed, 
                            number: match[0], 
                            page: idx,
                            fullText: lines.slice(idx, Math.min(idx + 50, lines.length)).join('\n').substring(0, 500)
                        });
                    }
                    
                    // Detect Tables (look for patterns like "Table 1", "جدول 1", or structured data)
                    if (/(table\s+\d+|جدول\s+\d+|^[\s]*\|.*\|[\s]*$)/i.test(trimmed)) {
                        structure.tables.push({ text: trimmed, page: idx });
                    }
                    
                    // Detect References/Bibliography
                    if (/(references|bibliography|مراجع|المصادر)/i.test(trimmed)) {
                        refStart = true;
                    } else if (refStart && trimmed.length > 0) {
                        if (/^\d+\.|^\[/.test(trimmed) || /^\w+,\s+\w+/.test(trimmed)) {
                            structure.references.push({ text: trimmed, page: idx });
                        }
                    }
                    
                    // Detect Page Numbers
                    const pageNumMatch = trimmed.match(/(?:page|صفحة|ص)\s*(\d+)/i);
                    if (pageNumMatch) {
                        structure.pageNumbers.push({ number: pageNumMatch[1], context: trimmed, page: idx });
                    }
                    
                    // Detect Shapes/Bubbles (callouts, notes, sidebars)
                    if (/(note|ملاحظة|نص|callout|sidebar|معلومة|تذكر)/i.test(trimmed) && trimmed.length < 200) {
                        structure.shapesAndBubbles.push({ text: trimmed, page: idx, type: 'note' });
                    }
                    
                    // Detect Publication Date
                    const datePattern = /(\d{4}|\d{1,2}\/\d{1,2}\/\d{4})/;
                    if (datePattern.test(trimmed) && (lower.includes('copyright') || lower.includes('©') || lower.includes('تاريخ'))) {
                        const dateMatch = trimmed.match(datePattern);
                        if (dateMatch) structure.publicationDate = dateMatch[0];
                    }
                });
                
                return structure;
            };
            
            const bookStructure = extractBookStructure(fullTextForAnalysis);
            
            // Step 4: Combine metadata + page 1 + rest of document
            // Use extracted title/authors/publisher from page 1, fallback to embedded metadata
            const title = extractedTitle || metadata.title || '';
            const authors = extractedAuthors || metadata.author || '';
            const publisher = extractedPublisher || metadata.subject || ''; // Use subject as publisher fallback
            
            // Build full text from all pages
            let fullTextFromPDF = '';
            if (page1Text) {
                fullTextFromPDF += `--- Page 1 ---\n${page1Text}\n\n`;
            }
            if (restOfDocumentText) {
                fullTextFromPDF += restOfDocumentText;
            }
            
            // Build comprehensive metadata block
            const metadataBlock = `
[DOCUMENT_METADATA]
Title: ${title || "Not found in the document"}
Authors: ${authors || "Not found in the document"}
Publisher: ${publisher || "Not found in the document"}
Publication Date: ${bookStructure.publicationDate || metadata.keywords?.match(/\d{4}/)?.[0] || "Not found in the document"}
Total Pages: ${maxPages}
[/DOCUMENT_METADATA]

[BOOK_STRUCTURE]
Table of Contents: ${bookStructure.tableOfContents.length > 0 ? bookStructure.tableOfContents.slice(0, 20).map(t => t.text || t).join(' | ') : "Not found"}
Index: ${bookStructure.index.length > 0 ? bookStructure.index.slice(0, 30).map(i => i.text).join(' | ') : "Not found"}
Introduction: ${bookStructure.introduction ? bookStructure.introduction.substring(0, 500) + '...' : "Not found"}
Units/Chapters Found: ${bookStructure.units.length} units
${bookStructure.units.length > 0 ? bookStructure.units.map(u => `  - ${u.name} (Page ${u.page})`).join('\n') : ''}
Tables Found: ${bookStructure.tables.length} tables
References Found: ${bookStructure.references.length} references
Page Numbers: ${bookStructure.pageNumbers.length > 0 ? 'Yes, page numbers detected' : 'Not explicitly marked'}
Notes/Callouts: ${bookStructure.shapesAndBubbles.length} found
[/BOOK_STRUCTURE]

[NAVIGATION_GUIDE]
This document contains:
- ${bookStructure.units.length} units/chapters that students can navigate to
- ${bookStructure.tables.length} tables for reference
- ${bookStructure.references.length} references for further reading
- Table of Contents: ${bookStructure.tableOfContents.length > 0 ? 'Available' : 'Not found'}
- Index: ${bookStructure.index.length > 0 ? 'Available' : 'Not found'}
Students should learn to use these elements to navigate the book effectively.
[/NAVIGATION_GUIDE]

${fullTextFromPDF}
`.trim();
            
            const finalExtractedText = metadataBlock;
            
            // CRITICAL: If no text extracted or very little text, run OCR on ALL pages as last resort
            // This ensures we ALWAYS have text - matching the user's example pattern exactly
            if (!finalExtractedText.trim() || finalExtractedText.length < 100) {
                console.warn('⚠️ No text extracted or very little text. Running full OCR on all pages as last resort...');
                console.log('🔄 Following pattern: extractPDFText() → if empty → performOCR()');
                setSuccessMessage('Reading all pages (this may take a few minutes)...');
                
                // Re-process with OCR on ALL pages
                const pdfjsLib3 = await loadPdfJs();
                const pdfjsVersion3 = pdfjsLib3.version || '4.4.168';
                // Fetch worker with error handling
                let workerCode3;
                try {
                    const response = await fetch(PDF_WORKER_URL, {
                        signal: AbortSignal.timeout(10000)
                    });
                    if (response.ok) {
                        workerCode3 = await response.text();
                    } else {
                        throw new Error(`Worker fetch failed: ${response.status}`);
                    }
                } catch (error) {
                    console.warn('Worker fetch failed, using fallback:', error);
                    try {
                        const fallbackResponse = await fetch(`https://cdn.jsdelivr.net/npm/pdfjs-dist@${pdfjsVersion3}/build/pdf.worker.min.mjs`, {
                            signal: AbortSignal.timeout(10000)
                        });
                        if (fallbackResponse.ok) {
                            workerCode3 = await fallbackResponse.text();
                        }
                    } catch (fallbackError) {
                        console.error('All worker fetch attempts failed');
                        pdfjsLib3.GlobalWorkerOptions.workerSrc = PDF_WORKER_FALLBACK;
                    }
                }
                
                let workerUrl3 = null;
                if (workerCode3) {
                    const workerBlob3 = new Blob([workerCode3], { type: 'application/javascript' });
                    workerUrl3 = URL.createObjectURL(workerBlob3);
                    pdfjsLib3.GlobalWorkerOptions.workerSrc = workerUrl3;
                }
                
                const loadingTask3 = pdfjsLib3.getDocument({ data: arrayBuffer.slice(0), password: PDF_PASSWORD || undefined, verbosity: 0 });
                const pdf3 = await loadingTask3.promise;
                const totalPages = Math.min(pdf3.numPages, 50); // Limit to 50 pages for performance
                
                let ocrFinalText = '[DOCUMENT_METADATA]\nTitle: Scanned document\nAuthors: Not found\nPublisher: Not found\n[/DOCUMENT_METADATA]\n\n[BOOK_STRUCTURE]\nNote: Pages were read from scans\n[/BOOK_STRUCTURE]\n\n';
                
                for (let i = 1; i <= totalPages; i++) {
                    try {
                        const page = await pdf3.getPage(i);
                        const viewport = page.getViewport({ scale: 3.0 }); // High quality
                        const canvas = document.createElement('canvas');
                        const context = canvas.getContext('2d');
                        canvas.height = viewport.height;
                        canvas.width = viewport.width;
                        
                        await page.render({ canvasContext: context, viewport: viewport }).promise;
                        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
                        
                        if (blob) {
                            try {
                                const { data: { text: ocrPageText } } = await Tesseract.recognize(blob, 'eng+ara', {
                                    logger: () => {}
                                });
                                
                                if (ocrPageText && ocrPageText.trim().length > 0) {
                                    ocrFinalText += `--- Page ${i} (scan) ---\n${ocrPageText.trim()}\n\n`;
                                }
                            } catch (ocrError) {
                                console.warn(`OCR failed for page ${i}:`, ocrError);
                            }
                        }
                        
                        canvas.width = 0;
                        canvas.height = 0;
                        page.cleanup();
                    } catch (pageError) {
                        console.warn(`Page ${i} failed:`, pageError);
                    }
                }
                
                if (workerUrl3) URL.revokeObjectURL(workerUrl3);
                
                if (ocrFinalText.length > 200) {
                    console.log('✅ OCR extraction successful. Text length:', ocrFinalText.length);
                    return ocrFinalText.trim();
                }
            }
            
            // FINAL VERIFICATION: Ensure we ALWAYS return text (never empty)
            // This matches the user's example: if extractPDFText is empty, performOCR must succeed
            if (!finalExtractedText.trim() || finalExtractedText.length < 50) {
                console.error('❌ CRITICAL: Still no text after all extraction attempts!');
                throw new Error('No text extracted from PDF even after scanning. The PDF might be corrupted, password-protected, or contain only images.');
            }
            
            console.log('✅ PDF extraction SUCCESS - Text length:', finalExtractedText.length);
            return finalExtractedText.trim();
        } catch (error) {
            // Better error handling
            const errorMsg = error?.message || error?.toString() || 'Unknown error occurred';
            if (error && (error.name === 'PdfLockedError' || error.name === 'PasswordException')) throw error;
            const detailedError = `PDF processing failed: ${errorMsg}`;
            console.error('PDF extraction error:', error);
            throw new Error(detailedError);
        }
    };
    
    // --- Parse User Question to Detect Lesson Number or Topic ---
    const parseUserQuestion = (question) => {
        if (!question) return { type: 'general', lessonNumber: null, topic: null };
        
        const lowerQuestion = question.toLowerCase();
        const arabicQuestion = question;
        
        // Detect lesson number (Arabic and English)
        const lessonNumberPatterns = [
            // English
            /(?:first|1st|one)\s+(?:lesson|unit|chapter)/i,
            /(?:second|2nd|two)\s+(?:lesson|unit|chapter)/i,
            /(?:third|3rd|three)\s+(?:lesson|unit|chapter)/i,
            /(?:fourth|4th|four)\s+(?:lesson|unit|chapter)/i,
            /(?:fifth|5th|five)\s+(?:lesson|unit|chapter)/i,
            /lesson\s+(?:1|one|first)/i,
            /lesson\s+(?:2|two|second)/i,
            /lesson\s+(?:3|three|third)/i,
            /lesson\s+(?:4|four|fourth)/i,
            /lesson\s+(?:5|five|fifth)/i,
            /unit\s+(?:1|one|first)/i,
            /unit\s+(?:2|two|second)/i,
            /unit\s+(?:3|three|third)/i,
            /unit\s+(?:4|four|fourth)/i,
            /unit\s+(?:5|five|fifth)/i,
            /chapter\s+(?:1|one|first)/i,
            /chapter\s+(?:2|two|second)/i,
            /chapter\s+(?:3|three|third)/i,
            /chapter\s+(?:4|four|fourth)/i,
            /chapter\s+(?:5|five|fifth)/i,
            // Arabic
            /الدرس\s*(?:الأول|1|واحد)/i,
            /الدرس\s*(?:الثاني|2|اثنين)/i,
            /الدرس\s*(?:الثالث|3|ثلاثة)/i,
            /الدرس\s*(?:الرابع|4|أربعة)/i,
            /الدرس\s*(?:الخامس|5|خمسة)/i,
            /الوحدة\s*(?:الأولى|1|واحد)/i,
            /الوحدة\s*(?:الثانية|2|اثنين)/i,
            /الوحدة\s*(?:الثالثة|3|ثلاثة)/i,
            /الوحدة\s*(?:الرابعة|4|أربعة)/i,
            /الوحدة\s*(?:الخامسة|5|خمسة)/i,
        ];
        
        // Extract lesson number
        let lessonNumber = null;
        for (const pattern of lessonNumberPatterns) {
            const match = question.match(pattern);
            if (match) {
                // Extract number from match
                const numMatch = match[0].match(/(\d+)|(?:first|one|الأول|واحد)|(?:second|two|الثاني|اثنين)|(?:third|three|الثالث|ثلاثة)|(?:fourth|four|الرابع|أربعة)|(?:fifth|five|الخامس|خمسة)/i);
                if (numMatch) {
                    if (numMatch[1]) {
                        lessonNumber = parseInt(numMatch[1]);
                    } else {
                        const word = numMatch[0].toLowerCase();
                        if (word.includes('first') || word.includes('one') || word.includes('الأول') || word.includes('واحد')) lessonNumber = 1;
                        else if (word.includes('second') || word.includes('two') || word.includes('الثاني') || word.includes('اثنين')) lessonNumber = 2;
                        else if (word.includes('third') || word.includes('three') || word.includes('الثالث') || word.includes('ثلاثة')) lessonNumber = 3;
                        else if (word.includes('fourth') || word.includes('four') || word.includes('الرابع') || word.includes('أربعة')) lessonNumber = 4;
                        else if (word.includes('fifth') || word.includes('five') || word.includes('الخامس') || word.includes('خمسة')) lessonNumber = 5;
                    }
                }
                if (lessonNumber) break;
            }
        }
        
        // If no lesson number detected, try to extract topic/term
        let topic = null;
        if (!lessonNumber) {
            // Look for "what is", "explain", "tell me about" patterns
            const topicPatterns = [
                /(?:what is|what's|explain|tell me about|define|ما هو|ما هي|اشرح|عرف)\s+([^?.,!]+)/i,
                /(?:overview|summary|ملخص|نظرة عامة)\s+(?:of|about|عن)\s+([^?.,!]+)/i,
            ];
            
            for (const pattern of topicPatterns) {
                const match = question.match(pattern);
                if (match && match[1]) {
                    topic = match[1].trim();
                    // Clean up topic (remove common words)
                    topic = topic.replace(/^(the|a|an|about|of|عن|في|من)\s+/i, '').trim();
                    if (topic.length > 2) break;
                }
            }
        }
        
        return {
            type: lessonNumber ? 'lesson' : (topic ? 'topic' : 'general'),
            lessonNumber: lessonNumber,
            topic: topic
        };
    };
    
    // --- Extract Specific Lesson by Number ---
    const extractLessonByNumber = (text, lessonNumber) => {
        if (!text || !lessonNumber || lessonNumber < 1) return null;
        
        // Arabic number words
        const arabicNumbers = {
            1: ['الأول', 'الأولى', 'واحد', 'واحدة'],
            2: ['الثاني', 'الثانية', 'اثنين', 'اثنتين'],
            3: ['الثالث', 'الثالثة', 'ثلاثة', 'ثلاث'],
            4: ['الرابع', 'الرابعة', 'أربعة', 'أربع'],
            5: ['الخامس', 'الخامسة', 'خمسة', 'خمس']
        };
        
        // Build patterns for this lesson number
        const lessonStartPatterns = [
            new RegExp(`الدرس\\s*(?:${arabicNumbers[lessonNumber]?.join('|') || ''}|${lessonNumber})`, 'i'),
            new RegExp(`الوحدة\\s*(?:${arabicNumbers[lessonNumber]?.join('|') || ''}|${lessonNumber})`, 'i'),
            new RegExp(`Unit\\s+${lessonNumber}`, 'i'),
            new RegExp(`Chapter\\s+${lessonNumber}`, 'i'),
            new RegExp(`Lesson\\s+${lessonNumber}`, 'i'),
        ];
        
        // Build patterns for next lesson (end marker)
        const nextLessonNumber = lessonNumber + 1;
        const lessonEndPatterns = [
            new RegExp(`الدرس\\s*(?:${arabicNumbers[nextLessonNumber]?.join('|') || ''}|${nextLessonNumber})`, 'i'),
            new RegExp(`الوحدة\\s*(?:${arabicNumbers[nextLessonNumber]?.join('|') || ''}|${nextLessonNumber})`, 'i'),
            new RegExp(`Unit\\s+${nextLessonNumber}`, 'i'),
            new RegExp(`Chapter\\s+${nextLessonNumber}`, 'i'),
            new RegExp(`Lesson\\s+${nextLessonNumber}`, 'i'),
        ];
        
        let startIndex = -1;
        let endIndex = text.length;
        
        // Find start
        for (const pattern of lessonStartPatterns) {
            const match = text.match(pattern);
            if (match) {
                startIndex = match.index;
                console.log(`✅ Found lesson ${lessonNumber} start:`, match[0]);
                break;
            }
        }
        
        // Find end
        if (startIndex !== -1) {
            for (const pattern of lessonEndPatterns) {
                const match = text.match(pattern);
                if (match && match.index > startIndex) {
                    endIndex = match.index;
                    console.log(`✅ Found lesson ${lessonNumber} end:`, match[0]);
                    break;
                }
            }
        }
        
        if (startIndex === -1) {
            console.log(`⚠️ Lesson ${lessonNumber} not found`);
            return null;
        }
        
        const lessonText = text.slice(startIndex, endIndex);
        console.log(`✅ Extracted lesson ${lessonNumber}: ${lessonText.length} characters`);
        return lessonText;
    };
    
    // --- Extract Sections Containing a Specific Topic/Term ---
    const extractTopicSections = (text, topic) => {
        if (!text || !topic || topic.length < 2) return null;
        
        const lowerTopic = topic.toLowerCase();
        const topicWords = lowerTopic.split(/\s+/).filter(w => w.length > 2);
        
        // Split text into paragraphs/sections
        const sections = text.split(/\n\n+/).filter(s => s.trim().length > 50);
        
        // Find sections containing the topic
        const relevantSections = sections.filter(section => {
            const lowerSection = section.toLowerCase();
            // Check if section contains any of the topic words
            return topicWords.some(word => lowerSection.includes(word));
        });
        
        if (relevantSections.length === 0) {
            console.log(`⚠️ No sections found containing topic: ${topic}`);
            return null;
        }
        
        // Combine relevant sections with context (add surrounding paragraphs)
        let result = '';
        const sectionIndices = new Set();
        sections.forEach((section, idx) => {
            if (relevantSections.includes(section)) {
                sectionIndices.add(idx);
                // Include previous and next section for context
                if (idx > 0) sectionIndices.add(idx - 1);
                if (idx < sections.length - 1) sectionIndices.add(idx + 1);
            }
        });
        
        Array.from(sectionIndices).sort((a, b) => a - b).forEach(idx => {
            result += sections[idx] + '\n\n';
        });
        
        console.log(`✅ Extracted ${relevantSections.length} sections containing topic "${topic}": ${result.length} characters`);
        return result.trim();
    };
    
    // --- Smart Content Extraction Based on User Question ---
    const extractRelevantContent = (text, userQuestion) => {
        if (!text || !userQuestion) return null;
        
        const parsed = parseUserQuestion(userQuestion);
        console.log('🔍 Parsed question:', parsed);
        
        if (parsed.type === 'lesson' && parsed.lessonNumber) {
            return extractLessonByNumber(text, parsed.lessonNumber);
        } else if (parsed.type === 'topic' && parsed.topic) {
            return extractTopicSections(text, parsed.topic);
        }
        
        return null; // Return null to use full text or other extraction
    };
    
    // --- Chunk Text to Respect Token Limits (helper function) ---
    const chunkTextHelper = (text, maxChars = 2000) => {
        if (!text || text.length <= maxChars) {
            return [text];
        }
        
        const chunks = [];
        // Try to split at sentence boundaries first
        const sentences = text.match(/[^.!?]+[.!?]+/g) || [text];
        let currentChunk = '';
        
        for (const sentence of sentences) {
            if ((currentChunk + sentence).length <= maxChars) {
                currentChunk += sentence;
            } else {
                if (currentChunk) {
                    chunks.push(currentChunk.trim());
                }
                // If single sentence is too long, split it
                if (sentence.length > maxChars) {
                    for (let i = 0; i < sentence.length; i += maxChars) {
                        chunks.push(sentence.slice(i, i + maxChars).trim());
                    }
                } else {
                    currentChunk = sentence;
                }
            }
        }
        
        if (currentChunk) {
            chunks.push(currentChunk.trim());
        }
        
        return chunks.filter(chunk => chunk.length > 0);
    };
    
    // Store in component for use in serverAiFetch
    const chunkText = chunkTextHelper;
    
    // --- Estimate Token Count (rough: 1 token ≈ 4 chars for English, 2-3 for Arabic) ---
    const estimateTokensHelper = (text) => {
        if (!text) return 0;
        // Rough estimation: English ~4 chars/token, Arabic ~2.5 chars/token
        // Use average of 3.5 chars per token for mixed content
        return Math.ceil(text.length / 3.5);
    };
    
    // Store in component
    const estimateTokens = estimateTokensHelper;
    
    // --- Convert Text to CSV/MD/TXT Format ---
    const convertTextToFormat = (text, format = 'txt') => {
        if (format === 'csv') {
            // Simple CSV conversion - split by lines and wrap in quotes
            const lines = text.split('\n').filter(line => line.trim());
            return lines.map(line => `"${line.replace(/"/g, '""')}"`).join('\n');
        } else if (format === 'md') {
            // Markdown format - add some structure
            return `# Document Content\n\n${text.split('\n').map(line => line.trim() ? line : '').join('\n')}`;
        } else {
            // Plain text
            return text;
        }
    };
    
    // --- Download Converted File ---
    const downloadConvertedFile = (text, originalFileName, format = 'txt') => {
        const convertedText = convertTextToFormat(text, format);
        const blob = new Blob([convertedText], { type: format === 'csv' ? 'text/csv' : format === 'md' ? 'text/markdown' : 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = originalFileName.replace(/\.pdf$/i, `.${format}`);
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        setSuccessMessage(`File downloaded as ${format.toUpperCase()}!`);
        setTimeout(() => setSuccessMessage(''), 3000);
    };

/** Calls our server function, which talks to the AI provider for us. */
const serverAiFetch = async (model, messages, retries = 3, extractRelevantContentFn = null, parseUserQuestionFn = null) => {
    if (!backendConfigured) {
        throw new Error('AI is not connected yet (preview mode).');
    }
    // CRITICAL: Ensure messages is always an array in the correct format
    if (!Array.isArray(messages)) {
        throw new Error(`AI request error: messages must be an array. Received: ${typeof messages}. Expected format: [{ role: "system", content: "..." }, { role: "user", content: "..." }]`);
    }
    
    // Validate message format
    const validMessages = messages.map((msg, idx) => {
        if (typeof msg === 'string') {
            // Convert string to user message
            return { role: 'user', content: msg };
        } else if (msg && typeof msg === 'object') {
            // Ensure role and content exist
            if (!msg.role || !msg.content) {
                throw new Error(`AI request error: Invalid message format at index ${idx}. Each message must have 'role' and 'content' properties.`);
            }
            return { role: msg.role, content: String(msg.content) };
        } else {
            throw new Error(`AI request error: Invalid message type at index ${idx}. Expected string or object with role/content.`);
        }
    });
    
    if (validMessages.length === 0) {
        throw new Error("AI request error: messages array is empty. At least one message is required.");
    }
    
    // Every AI call goes through our own server function, which holds the provider keys.
    const apiUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/ai-chat`;
    const { data: { session: aiSession } = {} } = await supabase.auth.getSession();
    const aiToken = aiSession?.access_token || import.meta.env.VITE_SUPABASE_ANON_KEY;
    
    // Determine max_tokens based on request type
    // For summaries and complex requests, allow longer responses
    const lastMessage = validMessages[validMessages.length - 1]?.content || '';
    const isComplexRequest = lastMessage.toLowerCase().includes('summar') || 
                           lastMessage.toLowerCase().includes('explain') ||
                           lastMessage.toLowerCase().includes('overview') ||
                           lastMessage.toLowerCase().includes('detail');
    const maxTokens = isComplexRequest ? 2048 : 1024; // More tokens for summaries
    
    // CRITICAL: Check token limit (8192 tokens max for most models)
    // Estimate tokens: roughly 1 token = 3.5 characters
    const MAX_CONTEXT_TOKENS = 3800; // Leave room for response (8192 - 1000 for response)
    const totalEstimatedTokens = validMessages.reduce((sum, msg) => {
        return sum + Math.ceil((msg.content?.length || 0) / 3.5);
    }, 0);
    
    // If exceeding limit, chunk the largest message
    if (totalEstimatedTokens > MAX_CONTEXT_TOKENS) {
        console.warn(`⚠️ Token limit exceeded (${totalEstimatedTokens} > ${MAX_CONTEXT_TOKENS}). Chunking content...`);
        
        // Find the largest message (usually the system prompt with PDF content)
        let largestMsgIndex = 0;
        let largestSize = 0;
        validMessages.forEach((msg, idx) => {
            const size = msg.content?.length || 0;
            if (size > largestSize) {
                largestSize = size;
                largestMsgIndex = idx;
            }
        });
        
        // Chunk the largest message
        const largestMsg = validMessages[largestMsgIndex];
        const maxCharsPerChunk = MAX_CONTEXT_TOKENS * 3.5; // Rough conversion
        
        // SMART EXTRACTION: Extract relevant content based on user's question
        let textToChunk = largestMsg.content;
        if (largestMsg.content.includes('[DOCUMENT_METADATA]') || largestMsg.content.includes('--- Page')) {
            // Get the user's question from the last message
            const userQuestion = validMessages[validMessages.length - 1]?.content || '';
            
            // Try to extract relevant content (lesson or topic)
            const relevantContent = extractRelevantContent(textToChunk, userQuestion);
            
            if (relevantContent && relevantContent.length > 0) {
                console.log('✅ Extracted relevant content based on user question');
                textToChunk = relevantContent;
            } else {
                console.log('⚠️ Could not extract specific content, using intelligent chunking');
            }
        }
        
        // Chunk the text intelligently
        const sentences = textToChunk.match(/[^.!?]+[.!?]+/g) || [textToChunk];
        let currentChunk = '';
        const chunks = [];
        
        for (const sentence of sentences) {
            if ((currentChunk + sentence).length <= maxCharsPerChunk) {
                currentChunk += sentence;
            } else {
                if (currentChunk) chunks.push(currentChunk.trim());
                if (sentence.length > maxCharsPerChunk) {
                    // Split very long sentence
                    for (let i = 0; i < sentence.length; i += maxCharsPerChunk) {
                        chunks.push(sentence.slice(i, i + maxCharsPerChunk).trim());
                    }
                    currentChunk = '';
                } else {
                    currentChunk = sentence;
                }
            }
        }
        if (currentChunk) chunks.push(currentChunk.trim());
        
        if (chunks.length > 1) {
            console.log(`📦 Split into ${chunks.length} chunks to respect token limit`);
            // Use only the first chunk for now
            validMessages[largestMsgIndex] = {
                ...largestMsg,
                content: chunks[0] + (chunks.length > 1 ? `\n\n[Note: Content truncated. Showing first chunk of ${chunks.length} total chunks to fit token limit.]` : '')
            };
        } else if (textToChunk.length > maxCharsPerChunk) {
            // Single chunk but still too large - truncate
            validMessages[largestMsgIndex] = {
                ...largestMsg,
                content: textToChunk.substring(0, maxCharsPerChunk) + '\n\n[Note: Content truncated to fit token limit.]'
            };
        } else {
            // Use the extracted first lesson
            validMessages[largestMsgIndex] = {
                ...largestMsg,
                content: textToChunk
            };
        }
        
        console.log(`✅ Reduced token count from ~${totalEstimatedTokens} to ~${Math.ceil(validMessages.reduce((sum, msg) => sum + (msg.content?.length || 0), 0) / 3.5)}`);
    }
    
    // CRITICAL: Final validation - ensure messages is definitely an array
    if (!Array.isArray(validMessages)) {
        throw new Error(`AI request error: validMessages must be an array. Got: ${typeof validMessages}`);
    }
    
    // Ensure messages array contains valid objects
    const finalMessages = validMessages.map((msg, idx) => {
        if (!msg || typeof msg !== 'object') {
            throw new Error(`AI request error: Message at index ${idx} is not an object: ${typeof msg}`);
        }
        if (!msg.role || typeof msg.content === 'undefined') {
            throw new Error(`AI request error: Message at index ${idx} missing role or content: ${JSON.stringify(msg)}`);
        }
        return {
            role: String(msg.role),
            content: String(msg.content)
        };
    });
    
    if (finalMessages.length === 0) {
        throw new Error("AI request error: No valid messages after final validation.");
    }
    
    // Always tell the model what it cannot do (it has no vision) so it never invents image content.
    const HONESTY = '\n\n[READING LIMITS]\nYou only receive the extracted TEXT of the student\'s file. You cannot see or describe images, photos, drawings or logos. If asked about them, say plainly: you can only read text from the file and cannot see images. Never speculate about what the document does or does not contain beyond the text you were given. Never mention OCR.';
    if (finalMessages.length && finalMessages[0].role === 'system') finalMessages[0] = { ...finalMessages[0], content: finalMessages[0].content + HONESTY };
    else finalMessages.unshift({ role: 'system', content: HONESTY.trim() });
    const payload = {
        model,
        messages: finalMessages, // Always an array in OpenAI format: [{role, content}]
        max_tokens: maxTokens,
        temperature: 0.7,
        // Signed out: the server counts this visitor's free questions itself.
        ...(aiSession ? {} : { guest_id: guestId() }),
    };
    
    // Final validation before sending
    if (!Array.isArray(payload.messages)) {
        throw new Error(`AI request error: payload.messages is not an array! Type: ${typeof payload.messages}`);
    }
    
    console.log(`📤 AI request:`, {
        model: payload.model,
        messagesCount: payload.messages.length,
        messageRoles: payload.messages.map(m => m.role),
        maxTokens: payload.max_tokens
    });
    
    for (let i = 0; i < retries; i++) {
        try {
            const response = await fetch(apiUrl, {
                method: 'POST',
                headers: { 
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${aiToken}`,
                    'apikey': import.meta.env.VITE_SUPABASE_ANON_KEY,
                    'x-device-id': SAMIR_DEVICE_ID
                },
                body: JSON.stringify(payload)
            });
            
            if (!response.ok) {
                const errorText = await response.text();
                let errorMessage = '';
                
                try {
                    const errorJson = JSON.parse(errorText);
                    errorMessage = errorJson.error?.message || errorJson.error || errorText;
                } catch {
                    errorMessage = errorText;
                }
                
                // More detailed error handling
                if (response.status === 401) {
                    { const e401 = new Error(`Unauthorized (401): Please sign in again.`); e401.noRetry = true; throw e401; }
                } else if (response.status === 403) {
                    throw new Error(`Access denied (403). ${errorMessage}`);
                } else if (response.status === 404) {
                    throw new Error(`The AI service did not find that model (404). ${errorMessage}`);
                } else if (response.status === 429) {
                    throw new Error(`Rate limit exceeded (429). Please wait a moment and try again.`);
                } else if (response.status >= 500) {
                    throw new Error(`AI server error (${response.status}): ${errorMessage}. Please try again later.`);
                }
                throw new Error(`AI request error (${response.status}): ${errorMessage}`);
            }
            return response;
        } catch (error) {
            if (error?.noRetry || i === retries - 1) throw error;
            await new Promise(resolve => setTimeout(resolve, Math.pow(2, i) * 1000));
        }
    }
};

    const uploadFile = useCallback(async (event) => {
        // This now uploads to the current chat session
        const file = event.target.files[0];
        if (!file) return;
        lastUploadedFile = file;
        setBookFile(file);
        // The name the student sees is the file's real name, never a hash or an encoded token.
        const shownName = prettyFileName(file.name, lang, fileNameKind(file));

        // File size validation: up to 100 MB when the fast PDF server does the work (the browser only streams the file to it);
        // over 60 MB is refused for in-browser reading because it keeps several copies of the file in memory.
        const MAX_FILE_SIZE = 100 * 1024 * 1024; // 100 MB
        const MAX_BROWSER_SIZE = 60 * 1024 * 1024; // 60 MB
        if (file.size > MAX_FILE_SIZE) {
            setError(t('error_file_too_large'));
            return;
        }
        if (file.size > MAX_BROWSER_SIZE) {
            const isPdfFile = file.type === 'application/pdf' || (file.name || '').toLowerCase().endsWith('.pdf');
            const serverOk = isPdfFile ? await checkBackendHealth() : false;
            if (!serverOk) {
                setError(t('error_file_needs_server'));
                return;
            }
        }

        setLoading(true);
        setError('');
        // Clear file from current chat session
        updateChatSession(currentChatId, { file: null });
        
        try {
            let text = '';
            let imageOnly = false;
            const fileName = file.name.toLowerCase();
            
            // REMOVED PDF SUPPORT - Too many worker errors
            // Users should convert PDFs to CSV/MD/TXT first
            
            if (file.type === 'application/pdf' || fileName.endsWith('.pdf')) {
                // PDF Processing - Use Python backend (PyMuPDF + pytesseract)
                try {
                    setError('');
                    setSuccessMessage('Reading your file on the fast server... (this may take a minute for large files).');
                    setUp('Opening the PDF', 'فتح ملف الـPDF', 8);
                    
                    // Check if backend is available
                    const backendAvailable = await checkBackendHealth();
                    if (!backendAvailable) {
                        console.warn('Backend not available, falling back to client-side processing');
                        if (hasCustomBackendUrl()) {
                            console.warn('Fast PDF server unreachable:', getBackendUrl());
                            setError((UPLOAD_FAIL[lang] || UPLOAD_FAIL.en).server);
                        }
                        // Fallback to client-side processing
                        // FOLLOWING USER'S PATTERN: extractPDFText() → if empty → performOCR()
                        text = await extractTextFromPDF(file);
                        
                        // CRITICAL: Verify text was extracted (extractTextFromPDF should never return empty)
                        if (!text || text.trim().length === 0) {
                            console.error('❌ CRITICAL: extractTextFromPDF returned empty! This should never happen - OCR should have run.');
                            throw new Error('PDF text extraction failed: no text could be read.');
                        }
                        
                        setExtractedText(text);
                        
                        // CRITICAL: Create fileContent object immediately
                        let pdfId;
                        try {
                            pdfId = await generatePDFId(file.name, file.size);
                        } catch (idError) {
                            console.warn('Failed to generate PDF ID, using fallback:', idError);
                            pdfId = `pdf-${Date.now()}-${Math.random().toString(36).substring(7)}`;
                        }
                        
                        const processedFileContent = {
                            name: shownName,
                            size: file.size,
                            text: text, // CRITICAL: This is what Samir needs!
                            type: file.type,
                            pdfId: pdfId
                        };
                        
                        console.log('✅ Client-side PDF processing complete:');
                        console.log(`  - File: ${file.name}`);
                        console.log(`  - Text length: ${text.length} characters`);
                        console.log(`  - PDF ID: ${pdfId}`);
                        console.log(`  - First 200 chars: ${text.substring(0, 200)}...`);
                        
                        // Update chat session immediately
                        updateChatSession(currentChatId, { file: processedFileContent });
                        
                        // Process chunks for RAG (non-blocking)
                        if (!looksUnreadable(text)) processPDFForRAG(text, shownName, file.size, pdfId).catch(err => {
                            console.warn('Failed to process PDF for RAG:', err);
                        });
                        
                        const pageCount = (text.match(/--- Page \d+/g) || []).length;
                        setSuccessMessage(`PDF processed successfully! Extracted ${text.length.toLocaleString()} characters from ${pageCount} page(s).`);
                        setTimeout(() => setSuccessMessage(''), 5000);
                    } else {
                        // Use Python backend for processing
                        try {
                            const processedData = await processPDFWithBackend(file);
                            
                            // Extract text from processed data
                            text = processedData.full_text || '';
                            setExtractedText(text);
                            
                            // Generate PDF ID
                            let pdfId;
                            try {
                                pdfId = processedData.pdf_id || await generatePDFId(file.name, file.size);
                            } catch (idError) {
                                console.warn('Failed to generate PDF ID, using fallback:', idError);
                                pdfId = `pdf-${Date.now()}-${Math.random().toString(36).substring(7)}`;
                            }
                            
                            // Store metadata in Supabase BEFORE Samir replies (non-blocking)
                            if (userId) {
                                storePDFMetadata(userId, processedData).catch(err => {
                                    console.warn('Failed to store PDF metadata:', err);
                                });
                            }
                            
                            // Store processed data in fileContent for later use
                            const processedFileContent = {
                                name: shownName,
                                size: file.size,
                                text: text,
                                type: file.type,
                                pdfId: pdfId,
                                metadata: processedData.metadata,
                                processedData: processedData // Store full processed data
                            };
                            // Update chat session with processed file
                            updateChatSession(currentChatId, { file: processedFileContent });
                            
                            // Process chunks from backend (already chunked)
                            if (processedData.chunks && processedData.chunks.length > 0) {
                                const chunks = processedData.chunks.map((chunk, idx) => ({
                                    chunkId: idx,
                                    text: chunk.text,
                                    pdfId: pdfId
                                }));
                                setPdfChunks(chunks);
                                
                                // Store chunks in Supabase (non-blocking)
                                if (userId) {
                                    storePDFChunks(userId, pdfId, chunks).catch(err => {
                                        console.warn('Failed to store chunks:', err);
                                    });
                                }
                            }
                            
                            const title = processedData.metadata?.detected_title || processedData.metadata?.title || file.name;
                            const authors = processedData.metadata?.detected_authors?.join(', ') || processedData.metadata?.author || 'Unknown';
                            const pageCount = processedData.total_pages || 0;
                            
                            setSuccessMessage(`PDF processed successfully! Title: "${title}" by ${authors}. Extracted ${text.length.toLocaleString()} characters from ${pageCount} page(s).`);
                            setTimeout(() => setSuccessMessage(''), 8000);
                        } catch (backendError) {
                            console.error('Backend processing error:', backendError);
                            // Fallback to client-side processing
                            console.warn('Falling back to client-side PDF processing');
                            // FOLLOWING USER'S PATTERN: extractPDFText() → if empty → performOCR()
                            text = await extractTextFromPDF(file);
                            
                            // CRITICAL: Verify text was extracted
                            if (!text || text.trim().length === 0) {
                                console.error('❌ CRITICAL: extractTextFromPDF returned empty! This should never happen.');
                                throw new Error('PDF text extraction failed: no text could be read.');
                            }
                            
                            setExtractedText(text);
                            
                            // CRITICAL: Create fileContent object for client-side processing
                            // Generate PDF ID
                            let pdfId;
                            try {
                                pdfId = await generatePDFId(file.name, file.size);
                            } catch (idError) {
                                console.warn('Failed to generate PDF ID, using fallback:', idError);
                                pdfId = `pdf-${Date.now()}-${Math.random().toString(36).substring(7)}`;
                            }
                            
                            // Create fileContent object (same structure as backend processing)
                            const processedFileContent = {
                                name: shownName,
                                size: file.size,
                                text: text, // CRITICAL: This is what Samir needs to read!
                                type: file.type,
                                pdfId: pdfId
                            };
                            
                            // Update chat session with processed file
                            updateChatSession(currentChatId, { file: processedFileContent });
                            
                            // Process chunks for RAG (non-blocking)
                            if (!looksUnreadable(text)) processPDFForRAG(text, shownName, file.size, pdfId).catch(err => {
                                console.warn('Failed to process PDF for RAG:', err);
                            });
                            
                            const pageCount = (text.match(/--- Page \d+/g) || []).length;
                            setSuccessMessage(`PDF processed successfully! Extracted ${text.length.toLocaleString()} characters from ${pageCount} page(s).`);
                            setTimeout(() => setSuccessMessage(''), 5000);
                        }
                    }
                } catch (pdfError) {
                    if (pdfError && (pdfError.name === 'PdfLockedError' || pdfError.name === 'PasswordException')) {
                        failUpload('password');
                        setLoading(false);
                        return;
                    }
                    console.error('❌ PDF processing error:', pdfError);
                    const errorMsg = pdfError?.message || pdfError?.toString() || 'Unknown error occurred';
                    
                    // LAST RESORT: Try one more time with forced OCR
                    console.warn('⚠️ Attempting last-resort OCR extraction...');
                    try {
                        setSuccessMessage('Trying to read the pages as scans (this may take several minutes)...');
                        
                        // Force OCR extraction
                        const arrayBuffer = await file.arrayBuffer();
                        const pdfjsLib = await loadPdfJs();
                        const pdfjsVersion = pdfjsLib.version || '4.4.168';
                        
                        // Fetch worker with error handling
                        let workerCode;
                        try {
                            const response = await fetch(PDF_WORKER_URL, {
                                signal: AbortSignal.timeout(10000)
                            });
                            if (response.ok) {
                                workerCode = await response.text();
                            } else {
                                throw new Error(`Worker fetch failed: ${response.status}`);
                            }
                        } catch (error) {
                            console.warn('Worker fetch failed, using fallback:', error);
                            try {
                                const fallbackResponse = await fetch(`https://cdn.jsdelivr.net/npm/pdfjs-dist@${pdfjsVersion}/build/pdf.worker.min.mjs`, {
                                    signal: AbortSignal.timeout(10000)
                                });
                                if (fallbackResponse.ok) {
                                    workerCode = await fallbackResponse.text();
                                }
                            } catch (fallbackError) {
                                console.error('All worker fetch attempts failed');
                                pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_WORKER_FALLBACK;
                            }
                        }
                        
                        if (workerCode) {
                            const workerBlob = new Blob([workerCode], { type: 'application/javascript' });
                            const workerUrl = URL.createObjectURL(workerBlob);
                            pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;
                        }
                        
                        const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer.slice(0), password: PDF_PASSWORD || undefined, verbosity: 0 });
                        const pdf = await loadingTask.promise;
                        // The fallback reads the range the student chose, not a fixed first 30 pages:
                        // a chosen "1-10" must not come back as 30 pages read.
                        const firstPageToRead = Math.max(1, Math.min(PDF_RANGE.from || 1, pdf.numPages));
                        const maxPages = Math.min(pdf.numPages, PDF_RANGE.to > 0 ? PDF_RANGE.to : 30);
                        BOOK_TOTAL_PAGES = pdf.numPages || BOOK_TOTAL_PAGES;
                        
                        let forcedOcrText = '[DOCUMENT_METADATA]\nTitle: Scanned document\nAuthors: Not found\nPublisher: Not found\n[/DOCUMENT_METADATA]\n\n';
                        
                        for (let i = firstPageToRead; i <= maxPages; i++) {
                            try {
                                const page = await pdf.getPage(i);
                                const viewport = page.getViewport({ scale: 3.0 });
                                const canvas = document.createElement('canvas');
                                const context = canvas.getContext('2d');
                                canvas.height = viewport.height;
                                canvas.width = viewport.width;
                                
                                await page.render({ canvasContext: context, viewport: viewport }).promise;
                                const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
                                
                                if (blob) {
                                    const { data: { text: ocrText } } = await Tesseract.recognize(blob, 'eng+ara', {
                                        logger: () => {}
                                    });
                                    
                                    if (ocrText && ocrText.trim().length > 0) {
                                        forcedOcrText += `--- Page ${i} (scan) ---\n${ocrText.trim()}\n\n`;
                                    }
                                }
                                
                                canvas.width = 0;
                                canvas.height = 0;
                                page.cleanup();
                            } catch (pageErr) {
                                console.warn(`Page ${i} OCR failed:`, pageErr);
                            }
                        }
                        
                        URL.revokeObjectURL(workerUrl);
                        
                        if (forcedOcrText.length > 200) {
                            text = forcedOcrText;
                            setExtractedText(text);
                            
                            // Create fileContent
                            let pdfId;
                            try {
                                pdfId = await generatePDFId(file.name, file.size);
                            } catch (idError) {
                                pdfId = `pdf-${Date.now()}-${Math.random().toString(36).substring(7)}`;
                            }
                            
                            const processedFileContent = {
                                name: shownName,
                                size: file.size,
                                text: text, // CRITICAL: Always store text
                                type: file.type,
                                pdfId: pdfId
                            };
                            
                            console.log('✅ Last-resort OCR successful:');
                            console.log(`  - Text length: ${text.length} characters`);
                            console.log(`  - First 500 chars: ${text.substring(0, 500)}...`);
                            
                            updateChatSession(currentChatId, { file: processedFileContent });
                            if (!looksUnreadable(text)) processPDFForRAG(text, shownName, file.size, pdfId).catch(() => {});
                            
                            setSuccessMessage(`File read from scans! Got ${text.length.toLocaleString()} characters.`);
                            setTimeout(() => setSuccessMessage(''), 5000);
                        } else {
                            throw new Error('Reading the scan also failed. PDF may be corrupted or password-protected.');
                        }
                    } catch (lastResortError) {
                        console.error('❌ Last resort OCR also failed:', lastResortError);
                        // A module that cannot be fetched is a site problem, not a problem with her file.
                        const moduleFailed = /dynamically imported module|Importing a module script failed|module script failed/i.test(String(errorMsg));
                        failUpload(moduleFailed ? 'reload' : 'generic');
                    setLoading(false);
                    return;
                    }
                }
            } else if (file.type.startsWith('text/') || 
                       fileName.endsWith('.txt') || 
                       fileName.endsWith('.md') || 
                       fileName.endsWith('.csv') ||
                       fileName.endsWith('.markdown')) {
                // Support TXT, MD, CSV, Markdown files
                text = await file.text();
            } else if (file.type.startsWith('image/')) {
                // A photo of a page is not read by the local OCR: it goes to the vision model as it
                // is, which reads Arabic handwriting and printed pages far better than Tesseract.
                text = '';
                imageOnly = true;
            } else {
                // Unsupported file type
                console.warn('Unsupported file type:', file.type);
                failUpload('generic');
                setLoading(false);
                return;
            }

            // --- Is the text actually readable? --------------------------------
            // Illustrator-style exports and broken font maps produce text that is really
            // fragments: words cut apart, punctuation between them, bidi control marks
            // everywhere. Samir must never answer from that. The file is kept, its pages are
            // read as images by the vision model when the student asks, and if that fails too
            // the student is told plainly that the file could not be read.
            const textIsUnreadable = imageOnly || looksUnreadable(text);
            if (textIsUnreadable) {
                console.warn('⚠️ The extracted text is not usable. The pages will be read as images instead.');
                setExtractedText('');
            }

            if (!imageOnly && text.trim().length === 0) {
                setError(t('error_empty_file'));
                setLoading(false);
                return;
            }
            
            // Generate PDF ID BEFORE creating fileContent (critical for consistency)
            // Only if not already set by backend processing
            let pdfId;
            try {
                pdfId = fileContent?.pdfId || await generatePDFId(file.name, file.size);
            } catch (idError) {
                console.warn('Failed to generate PDF ID, using fallback:', idError);
                pdfId = `file-${Date.now()}-${Math.random().toString(36).substring(7)}`;
            }
            
            // Create fileContent object - ensure it's always defined in accessible scope
            let fileContentToUse;
            
            // CRITICAL: Verify text exists before proceeding.
            // A photo of a page has no text by design: its pages go to the vision model, so the
            // missing text is the expected state and must not stop the upload.
            if (!imageOnly && (!text || text.trim().length === 0)) {
                console.error('❌ CRITICAL ERROR: No text extracted from file!');
                failUpload('generic');
                setLoading(false);
                return;
            }
            
            // Check if fileContent was already set by backend processing
            if (!textIsUnreadable && fileContent && fileContent.name === shownName && fileContent.pdfId && fileContent.text && fileContent.text.trim().length > 0) {
                // Use existing fileContent from backend processing (verify it has text)
                fileContentToUse = fileContent;
                console.log('✅ Using existing fileContent with text length:', fileContentToUse.text.length);
            } else {
                // Create new fileContent for non-PDF files or fallback cases
                // FOLLOWING USER'S PATTERN: text MUST exist here (extractPDFText → performOCR if needed)
                fileContentToUse = {
                    name: shownName,
                    sourceName: file.name,
                    size: file.size,
                    // Text that is not readable is never stored as the file's text: the pages go to
                    // the vision model instead, and the raw extraction is kept aside for diagnosis.
                    text: textIsUnreadable ? '' : text,
                    rawText: textIsUnreadable ? text : undefined,
                    textUnreadable: textIsUnreadable || undefined,
                    type: file.type,
                    pdfId: pdfId // Store PDF ID with fileContent to prevent regeneration
                };
                console.log('✅ Created new fileContent with text length:', fileContentToUse.text.length);
                console.log('✅ Text preview (first 200 chars):', fileContentToUse.text.substring(0, 200));
                
                // CRITICAL: Update chat session with fileContent to ensure Samir can access it
                updateChatSession(currentChatId, { file: fileContentToUse });
            }
            
            // FINAL VERIFICATION: Ensure fileContent has text - this should NEVER fail
            // Following user's pattern: extractPDFText() → if empty → performOCR()
            // By this point, text MUST exist
            if (!textIsUnreadable && (!fileContentToUse.text || fileContentToUse.text.trim().length === 0)) {
                console.error('❌ CRITICAL: fileContentToUse has no text! This should never happen.');
                console.error('This means extractTextFromPDF failed AND OCR failed - this is a system error.');
                failUpload('generic');
                setLoading(false);
                return;
            }
            
            console.log('✅ FINAL VERIFICATION PASSED: fileContent.text exists, length:', fileContentToUse.text.length);
            setLoadedFileFallback(fileContentToUse);
            // The library panel lists saved chats, so a file that is loaded but never saved as a
            // chat leaves the panel saying "No books yet" while the chat is answering from that
            // very file. A successful load now puts the book in the panel as well.
            try {
                setThreads((prev) => {
                    const name = shownName || fileContentToUse.name;
                    if (!name || prev.some((t) => t.fileName === name || t.title === name)) return prev;
                    return [{
                        id: currentChatId || generateId(),
                        title: name,
                        fileName: name,
                        subject: guessSubject(name),
                        createdAt: Date.now(),
                        messages: [],
                    }, ...prev];
                });
            } catch (_) { /* the panel is a convenience; never break a load over it */ }
            
            setSuccessMessage(imageOnly
                ? t('photo_ready_message', { fileName: shownName, fileSize: prettySize(file.size) })
                : t('file_processed_success', { fileName: shownName }));
            
            // CRITICAL: Clear old chunks when a new PDF is uploaded
            setPdfChunks([]);
            
            // CRITICAL: Enable chat IMMEDIATELY - don't wait for anything!
            setIsChatLoaded(true);
            setLoading(false); // Make sure loading is off
            
            // Process PDF for RAG: Split into chunks (in background, non-blocking)
            // Pass PDF ID to ensure consistency
            // Only process if not already processed by backend (backend sets processedData)
            if (fileContentToUse && fileContentToUse.text && !fileContentToUse.processedData) {
                processPDFForRAG(fileContentToUse.text, shownName, file.size, pdfId).catch(err => {
                    console.warn('RAG processing failed (non-critical):', err);
                });
            }
            
            // The pages already read for this same file are picked up, not thrown away: the id is a
            // hash of the name and the size, so a book read here before has its pages in the database.
            // Say how many, so a student reopening a long book knows the earlier reading still counts.
            let pagesPickedUp = 0;
            if (!imageOnly) {
                try {
                    const covRe = await getCoverage(pdfId, BOOK_TOTAL_PAGES || 0);
                    pagesPickedUp = Number(covRe?.read) || 0;
                } catch (_) { pagesPickedUp = 0; }
            }

            // Update current chat session with file
            const fileLoadMessage = { 
                role: 'model', 
                parts: [{ text: (imageOnly
                    ? t('photo_ready_message', { fileName: shownName, fileSize: prettySize(file.size) })
                    : (textIsUnreadable
                        ? t('file_read_as_images', { fileName: shownName, fileSize: prettySize(file.size) })
                        : t('file_loaded_message', { fileName: shownName, fileSize: prettySize(file.size) })))
                    + (pagesPickedUp > 0 ? ' ' + t('file_pages_picked_up', { pages: String(pagesPickedUp) }) : '') }]
            };
            
            // Update chat session with file and welcome message
            updateChatSession(currentChatId, {
                file: fileContentToUse,
                extractedContent: text,
                messages: [fileLoadMessage]
            });
            
            // Update local state (this will trigger useEffect to sync)
            setChatHistory([fileLoadMessage]);
            setIsChatLoaded(true);
            
            // Save to user-specific localStorage
            const localHistoryKey = userId ? `samir_history_${userId}` : 'samir_history_guest';
            localStorage.setItem(localHistoryKey, JSON.stringify([fileLoadMessage]));
            
            // Also save to Supabase (non-blocking, only if real user)
            if (userId && !userId.startsWith('guest-')) {
                insertMessage(userId, 'model', fileLoadMessage.parts[0].text).catch(() => {
                    // Silent fail - localStorage backup already saved
                });
            }


        } catch (e) {
            console.error('File processing error:', e);
            failUpload('generic');
        } finally {
            setLoading(false); // Always reset loading state
            setIsChatLoaded(true); // Ensure chat is enabled even on error
        }
    }, [currentChatId, updateChatSession, fileContent, userId, generatePDFId, processPDFForRAG, setLoading, setError, setSuccessMessage, setExtractedText, setPdfChunks, setIsChatLoaded, setChatHistory, insertMessage, t]); 
    
    const handleSendMessage = async (e) => {
        e.preventDefault();
        const AI_MODEL = lang === 'ar' ? AI_MODEL_AR : AI_MODEL_EN; // Re-define model based on current lang
        if (!input.trim() || isLoading || !isChatLoaded) return; // Removed isOnline check for local-first app

        // Use WebLLM if ready, otherwise fallback to API
        const shouldUseWebLLM = useWebLLM && webllmReady;
        
        // If WebLLM is not ready, check if we have API fallback
        if (!shouldUseWebLLM && !SERVER_AI_READY) {
            setIsLoading(false);
            if (webllmLoading) {
                setError('⏳ Local AI model is still loading... Please wait (this happens once on first load).');
            } else {
                setError('⚠️ The AI tutor is not available right now. Please try again in a moment.');
            }
            return;
        }

        const currentInput = input;
        setInput('');
        setIsLoading(true);
        setError('');
        
        console.log('Sending message:', currentInput, 'Model:', AI_MODEL, 'Has API Key:', !!SERVER_AI_READY);

        const userMessage = { role: 'user', parts: [{ text: currentInput }] };
        const updatedHistory = [...chatHistory, userMessage];
        
        // Update both state and chat session
        setChatHistory(updatedHistory);
        addCoins(5); // +5 Samir coins reward for studying (sending a message)
        updateChatSession(currentChatId, {
            messages: updatedHistory
        });
        // Save to user-specific localStorage as backup  
        const localHistoryKey = `samir_history_${userId}`;
        localStorage.setItem(localHistoryKey, JSON.stringify(updatedHistory));
        
        // Save to Supabase (with localStorage fallback)
        await insertMessage(userId, 'user', currentInput);

        // Today's report counts this question and the file it was about. Fire and forget: a counter
        // must never hold up or break the answer.
        logQuestion({
            userId,
            fileKey: fileContent?.name || lastUploadedFile?.name || null,
            label: fileContent?.name || lastUploadedFile?.name || null,
        });

        // --- Picture questions: look at page images with the vision model (max pages per question) ---
        // A picture or equation question only goes to the paid model up front when there is no
        // text to read: an uploaded photo, or a file whose text never came through. When the page
        // has real text, the text answers first and the picture is only paid for if it fails.
        const thinText = !fileContent || String(fileContent.text || '').length < 200;
        const isPhoto = !!(lastUploadedFile && String(lastUploadedFile.type || '').startsWith('image/'));
        // A page read from a picture is exactly the case where the text cannot be trusted for a
        // table or an equation, so those go to the picture model too.
        let scannedInBook = 0;
        try {
            if (fileContent?.pdfId) {
                const covP = await getCoverage(fileContent.pdfId, BOOK_TOTAL_PAGES || 1);
                scannedInBook = (covP.states || []).filter(x => x.source === 'ocr' || x.source === 'text+image').length;
            }
        } catch (_) { scannedInBook = 0; }
        // A question about an equation in a text file has no picture to look at: only a photo, or a
        // PDF whose pages can be rendered, is allowed to leave for the vision model.
        const canGivePicture = isPhoto || !!(lastUploadedFile && (/pdf/i.test(String(lastUploadedFile.type || '')) || /\.pdf$/i.test(String(lastUploadedFile.name || ''))));
        // A file whose text is not readable always goes to the picture model, whatever the question.
        const unreadableBook = !!(fileContent && fileContent.textUnreadable);
        const sameUpload = !!(lastUploadedFile && fileContent && lastUploadedFile.name === (fileContent.sourceName || fileContent.name));
        const wantPicture = unreadableBook || (wantsPicture(currentInput) && (isPhoto || thinText || scannedInBook > 0));
        // A visitor who is not signed in gets the picture read too: asking about a photo is not a
        // reason to demand an account, and the function accepts the site's own key.
        if (fileContent && sameUpload && canGivePicture && wantPicture) {
            const ar = lang === 'ar' || /[\u0600-\u06FF]/.test(currentInput);
            const noteBase = ar ? 'ينظر الآن إلى صور الصفحات' : 'I am looking at the page images now';
            try {
                // A visitor who is not signed in gets the picture read too: askVision uses the
                // site's own key for that, the same way the guest text answers work.
                // A file whose text is not readable is read from its opening pages: scanning for
                // pictures in it is wasted work and can hang on a page with no drawing list.
                const { images, pages } = await renderForQuestion(lastUploadedFile, currentInput, loadPdfJs, PDF_WORKER_URL, unreadableBook ? { pages: [1, 2, 3] } : {});
                const lookingMsg = { role: 'model', parts: [{ text: `${noteBase} (${ar ? 'صفحة' : 'page'} ${pages.join(', ')})...` }] };
                setChatHistory([...updatedHistory, lookingMsg]);
                // The uploaded book's own pages travel with the photo: a verdict must be able to
                // point at the page that settles it, or it is not given at all.
                let bookExcerpts = [];
                try {
                    if (fileContent && String(fileContent.text || '').trim()) {
                        bookExcerpts = passagesFromBookText(fileContent.text, currentInput, 4).map((x) => ({ page: x.page, text: x.text }));
                    }
                } catch (_) { bookExcerpts = []; }
                const rawAnswer = await askVision({ question: currentInput, images, pages, fileName: fileContent.name, lang, subject: subjectOfCurrentBook(), excerpts: bookExcerpts });
                const { text: answer, beyond } = splitBeyond(rawAnswer);
                const verdict = hasVerdict(answer);
                const chk = (verdict || containsMath(answer)) ? await verifyNumbers({ answer, question: currentInput }) : { status: 'verified' };
                const blocked = verdict ? !(containsMath(answer) && chk.status === 'verified') : chk.status === 'mismatch';
                const needsSteps = blocked && verdict && !containsMath(answer);
                const askAgain = needsSteps && askedStepsRef.current;
                const notice = beyond
                    ? (ar
                        ? '⚠️ خارج حدود الكتاب — سمير هنا خرج عن حدوده المبرمجة، راجع الإجابة مع معلّمك أو الكتاب قبل أن تعتمد عليها.\n\n'
                        : lang === 'es'
                            ? '⚠️ Fuera del libro: Samir se ha salido de lo que está hecho para hacer. Revisa esta respuesta con tu profesor o el libro antes de fiarte de ella.\n\n'
                            : '⚠️ Beyond the book: Samir has gone beyond what it was built to do here. Check this answer with your teacher or the book before you rely on it.\n\n')
                    : '';
                const stepsAsk = (ar
                    ? '📝 اكتب خطواتك — اكتب خطوات الحل، أو صوّر الصفحة التي كتبت فيها الخطوات، وأنا أصحح إجابتك بعد أن أراها.'
                    : lang === 'es'
                        ? '📝 Enséñame tus pasos: escribe los pasos, o fotografía la página donde los escribiste, y te corregiré la respuesta cuando los vea.'
                        : '📝 Show me your steps: write the steps, or photograph the page where you wrote them, and I will mark your answer once I see them.');
                const stepsNo = (ar
                    ? '⚠️ بلا خطوات مكتوبة لا أستطيع الحكم على الإجابة. راجعها مع مدرّسك أو الكتاب.'
                    : lang === 'es'
                        ? '⚠️ Sin los pasos escritos no puedo juzgar la respuesta. Revísala con tu profesor o el libro.'
                        : '⚠️ Without the written steps I cannot judge the answer. Check it with your teacher or the book.');
                const unverifiedNote = blocked ? (ar
                    ? '⚠️ لم أتحقق من الحساب — لم أستطع التحقق من الحساب في هذا الحل، ولن أحكم على الإجابة. راجعها مع معلّمك أو الكتاب.\n\n'
                    : lang === 'es'
                        ? '⚠️ No he podido comprobar la aritmética de esta respuesta, así que no la voy a juzgar. Revísala con tu profesor o el libro.\n\n'
                        : '⚠️ Working not verified: I could not verify the arithmetic in this answer, so I am not judging it. Check it with your teacher or the book.\n\n') : '';
                if (needsSteps) askedStepsRef.current = !askAgain;
                const finalText = blocked
                    ? (needsSteps ? (askAgain ? stepsNo : stepsAsk) : unverifiedNote.trim())
                    : `${notice}${ar ? 'نظرت إلى صور الصفحات' : 'I looked at the page images'} (${ar ? 'صفحة' : 'page'} ${pages.join(', ')}):\n\n${answer}`;
                const finalHist = [...updatedHistory, { role: 'model', parts: [{ text: finalText }] }];
                setChatHistory(finalHist);
                updateChatSession(currentChatId, { messages: finalHist });
                localStorage.setItem(localHistoryKey, JSON.stringify(finalHist));
                if (userId && !userId.startsWith('guest-')) insertMessage(userId, 'model', finalText).catch(() => {});
            } catch (ve) {
                console.error('Vision error:', ve);
                const m = String(ve?.message || '');
                // A question is never taken off the screen. When the picture cannot be read, the
                // question stays in the chat and the answer to it is one plain line saying why.
                const capped = /guest_cap/i.test(m);
                const needsAccount = !capped && /sign_in_required|403|401|Unauthorized|sign in/i.test(m);
                const wall = capped
                    ? (ar ? 'قرأ سمير ثلاث صفحات لزائر واحد اليوم. سجّل الدخول (مجانًا) ليقرأ بقية الصفحات.'
                        : lang === 'es'
                            ? 'Samir ha leído tres páginas a un visitante hoy. Inicia sesión (gratis) para leer más páginas.'
                            : 'Samir has read three pages for one visitor today. Sign in (free) to have more pages read.')
                    : needsAccount
                        ? (ar ? 'قراءة صورة تحتاج إلى حساب مجاني. سجّل الدخول ثم اسأل مرة أخرى، وسيقرأ سمير الصورة نفسها.'
                            : lang === 'es'
                                ? 'Leer una foto necesita una cuenta gratuita. Inicia sesión y vuelve a preguntar; Samir leerá la imagen.'
                                : 'Reading a photo needs a free account. Sign in, then ask again, and Samir will read the picture itself.')
                        : (unreadableBook
                            ? t('error_file_unreadable')
                            : (/429|busy|limit/i.test(m)
                                ? (ar ? 'سمير مشغول أو استُنفد الحد اليومي. يُرجى المحاولة بعد دقيقة.'
                                    : lang === 'es'
                                        ? 'Samir está ocupado o se ha agotado el límite diario. Inténtalo en un minuto.'
                                        : 'Samir is busy or the daily limit was reached. Try again in a minute.')
                                : (ar ? 'لم أتمكن من النظر إلى صور الصفحات هذه المرة. يُرجى إعادة المحاولة.'
                                    : lang === 'es'
                                        ? 'Esta vez no he podido mirar las imágenes. Inténtalo de nuevo.'
                                        : 'I could not look at the page images this time. Please try again.')));
                const wallHist = [...updatedHistory, { role: 'model', parts: [{ text: wall }] }];
                setChatHistory(wallHist);
                try {
                    updateChatSession(currentChatId, { messages: wallHist });
                    localStorage.setItem(localHistoryKey, JSON.stringify(wallHist));
                } catch (_) { /* the chat stays on screen either way */ }
                if (!capped && !needsAccount && !unreadableBook) setError(wall);
            } finally {
                setIsLoading(false);
            }
            return;
        }

        // Nothing readable in the file, and no picture route for this visitor: say so plainly.
        if (unreadableBook) {
            setChatHistory(chatHistory);
            setIsLoading(false);
            setError(t('error_file_unreadable'));
            return;
        }

        // --- 1. Prepare Memory Context for AI ---
        let memoryContext = '';
        // How many of this book's pages were read from pictures. Zero means a clean text book,
        // where the picture route is never used. Read before the prompt is built, so it holds
        // on the strict prompt path too.
        let bookScannedPages = 0;
        let trustedBookText = '';
        if (fileContent && fileContent.pdfId) {
            try {
                const totalPagesS = (BOOK_TOTAL_PAGES || pageCountOf(fileContent.text));
                const covS = await getCoverage(fileContent.pdfId, totalPagesS);
                try { trustedBookText = await rebuildTrustedBookText(fileContent.pdfId, totalPagesS, isSuspect); } catch (_) { trustedBookText = ''; }
                bookScannedPages = (covS.states || []).filter(x => x.source === 'ocr' || x.source === 'text+image').length;
                console.log('🖼️ Pages read from pictures in this book:', bookScannedPages);
            } catch (scanErrS) {
                console.warn('Scanned-page check failed:', scanErrS?.message || scanErrS);
            }
        }
        // Only consider it a returning session if there are actual user messages (not just the welcome message)
        const userMessages = chatHistory.filter(msg => msg.role === 'user');
        if (userMessages.length > 0) { 
            memoryContext += `The student is returning to a previous session and is ready to continue. `;
        }
        
        if (trackerSummary) {
            const weak = trackerSummary.topWeaknesses.map(w => `${w.topic} (Missed ${w.count} times)`).join('; ');
            
            memoryContext += `
                Based on ${trackerSummary.lastQuizCount} previous quizzes, the student recently struggled with: ${weak || 'None recorded yet.'}
                Use this context to tailor your current response or clue.
            `.trim();
        }

        // --- 2. STRICT PDF-FIRST APPROACH - Prevent hallucinations ---
        // If PDF exists, use STRICT PDF-only mode (no generic prompts)
        let messages = [];
        let useStrictPDFMode = false;
        
        // CRITICAL: Verify fileContent has text before proceeding
        if (fileContent) {
            if (!fileContent.text || fileContent.text.trim().length === 0) {
                console.error('❌ CRITICAL: fileContent exists but has no text!');
                console.error('FileContent object:', JSON.stringify(fileContent, null, 2));
                failUpload('generic');
                setIsLoading(false);
                return;
            }
            
            console.log(`✅ FileContent verified:`);
            console.log(`  - File: ${fileContent.name}`);
            console.log(`  - Text length: ${fileContent.text.length} characters`);
            console.log(`  - First 500 chars: ${fileContent.text.substring(0, 500)}...`);
        }
        
        if (fileContent && fileContent.text && fileContent.text.trim().length > 0) {
            // STRICT MODE: PDF content is the ONLY source
            try {
                console.log(`🔍 STRICT MODE: Retrieving PDF chunks for: ${fileContent.name} (${fileContent.size} bytes)`);
                console.log(`📄 FileContent text length: ${fileContent.text.length} characters`);
                console.log(`📄 FileContent text preview (first 500 chars): ${fileContent.text.substring(0, 500)}...`);
                
                // Use stored PDF ID from fileContent (if available), otherwise generate
                // CRITICAL: Use stored PDF ID to ensure we get chunks from the CURRENT PDF only
                const pdfId = fileContent.pdfId || await generatePDFId(fileContent.name, fileContent.size);
                console.log(`📄 Using PDF ID: ${pdfId} for current file: ${fileContent.name}`);
                
                if (!fileContent.pdfId) {
                    console.warn('⚠️ No PDF ID stored in fileContent. PDF ID was generated. Ensure PDF ID is stored on upload.');
                }
                
                // Validate chunks exist for THIS specific PDF
                const chunksExist = await validatePDFChunksExist(userId, pdfId);
                console.log(`🔍 Chunks exist for PDF ID ${pdfId}: ${chunksExist}`);
                
                if (!chunksExist) {
                    console.warn(`⚠️ No chunks found in database for PDF ID ${pdfId}, processing now...`);
                    // Process PDF if chunks don't exist (pass file size for unique ID)
                    await processPDFForRAG(fileContent.text, fileContent.name, fileContent.size);
                    // Wait a moment for chunks to be stored
                    await new Promise(resolve => setTimeout(resolve, 1000));
                    
                    // Re-validate after processing
                    const chunksExistAfter = await validatePDFChunksExist(userId, pdfId);
                    console.log(`🔍 Chunks exist after processing: ${chunksExistAfter}`);
                }
                
                // Get strict PDF prompt (PDF content is PRIMARY and ONLY source)
                // Determine model type for token limits
                const modelType = shouldUseWebLLM ? 'webllm' : 'server';
                
                // The passages come from the page text this app already trusts, built fresh for
                // this question. The stored chunk table is never consulted while page text exists,
                // so an answer can never be built on a copy older than the pages themselves.
                const pageTextForSearch = String(trustedBookText || fileContent.text || '');
                console.log('DBG search', 'trusted', String(trustedBookText||'').length, 'fc', String(fileContent.text||'').length, 'markers', (pageTextForSearch.match(/--- Page \d+/g)||[]).length, 'head', JSON.stringify(pageTextForSearch.slice(0,160)));
                const isGuestUser = !userId || String(userId).startsWith('guest-');
                let pageChunks = null;
                if (pageTextForSearch.trim().length > 50) {
                    const strengthOf = (list) => {
                        if (!list || !list.length) return 0;
                        const best = Number(list[0].bestScore) || 0;
                        return best ? (Number(list[0].score) || 0) / best : 1;
                    };
                    pageChunks = await searchBookPages(userId, pdfId, currentInput, 5);
                    // A restatement costs a paid call, so it is only tried when the search was weak.
                    if (!isGuestUser && strengthOf(pageChunks) < 0.45) {
                        const terms = await rewriteQuery(currentInput);
                        if (terms) {
                            const restated = await searchBookPages(userId, pdfId, terms, 5);
                            if (strengthOf(restated) > strengthOf(pageChunks)) {
                                pageChunks = restated;
                                console.log('📚 Page search improved after restating the question');
                            }
                        }
                    }
                    if (!pageChunks || !pageChunks.length) {
                        pageChunks = passagesFromBookText(pageTextForSearch, currentInput, 5);
                    }
                }
                if (pageChunks && pageChunks.length) {
                    console.log('📚 Search ran over page text; pages chosen:', pageChunks.map(c => c.page).join(', '), '| chars', pageChunks.reduce((n, c) => n + c.text.length, 0));
                }
                // The document-answer path builds its own prompt in strictPDFChat, so the app's
                // answer language has to be added here too, or the model answers in the language
                // of the question instead of the language of the screen.
                const UI_LANG_LABEL = lang === 'ar'
                    ? 'Modern Standard Arabic (formal written Arabic, the language of school textbooks; never Egyptian colloquial)'
                    : lang === 'es' ? 'Spanish' : 'English';
                const strictPrompt = await getStrictPDFPrompt(
                    userId,
                    pdfId,
                    fileContent.name,
                    currentInput,
                    true, // Use chunks
                    modelType, // Pass model type for token limit calculation
                    mode, // Pass current mode (tutor/detective/assist)
                    pageChunks // Passages from the page text, when there is any
                );
                
                if (strictPrompt && strictPrompt.system) {
                    // Use STRICT PDF mode - format for WebLLM
                    messages = formatForWebLLM(strictPrompt);
                    messages = messages.map((m, i) => i === 0
                        ? { ...m, content: `${m.content}\n\n[LANGUAGE]\nWrite your whole answer in ${UI_LANG_LABEL}. The question may be written in a different language; that does not change the answer language. Switch only if the student asks you to.\n[/LANGUAGE]` }
                        : m);
                    useStrictPDFMode = true;
                    
                    // For WebLLM: Limit message history to prevent context window exceeded
                    // Only use the current prompt (system + user), don't include full chat history
                    if (shouldUseWebLLM) {
                        // WebLLM messages are already formatted correctly (just system + user)
                        // No need to add full chat history - prevents context overflow
                        console.log(`✅ STRICT MODE: Using PDF-only prompt for WebLLM (${strictPrompt.system.length} chars, ${messages.length} messages)`);
                    } else {
                        console.log(`✅ STRICT MODE: Using PDF-only prompt (${strictPrompt.system.length} chars)`);
                    }
                } else {
                    throw new Error('Failed to build strict PDF prompt');
                }
            } catch (strictError) {
                console.error('❌ STRICT PDF mode failed, falling back:', strictError);
                useStrictPDFMode = false;
            }
        }
        
        // Fallback: If no PDF or strict mode failed, use regular mode
        if (!useStrictPDFMode) {
            // Detect mode from query
            const detectedMode = detectMode(currentInput, mode);
            console.log(`🎯 Fallback mode detected: ${detectedMode}`);
            
            // Build System Prompt based on Mode
            const userLang = detectLanguage(currentInput);
            const ANSWER_LANG = lang === 'ar'
                ? 'Modern Standard Arabic (formal written Arabic, the language of school textbooks; never Egyptian colloquial)'
                : lang === 'es' ? 'Spanish' : 'English';
            let systemPrompt = `You are Samir, an AI tutor for school students. You are BILINGUAL (Arabic + English).
ANSWER LANGUAGE, unless the student explicitly asks for another language: reply in ${ANSWER_LANG}. This holds even when the question itself is written in a different language. Do not switch language because the question is in another language; switch only when the student asks you to.
CRITICAL: The answer language above wins over the language of the question. A student who writes in English while the app is in Arabic still gets the answer in Arabic. Never answer in a language other than the one named above unless the student asks you to switch.`;
            
            // Add mode-specific instructions
            if (detectedMode === 'tutor') {
                systemPrompt += `\n\n🎓 TUTOR MODE (Default)
If the user asks to: explain / summarize / describe / what is / who are
YOU MUST:
✅ Explain the lesson directly
✅ Use simple student-friendly language
✅ Structure the answer clearly
❌ Do NOT show page numbers
❌ Do NOT show indexes or tables
❌ Do NOT guide the student to search
Goal: "The student understands the lesson without opening the book."`;
            } else if (detectedMode === 'detective') {
                systemPrompt += `\n\n🕵️‍♂️ DETECTIVE MODE
You MUST:
✅ Teach HOW to find information inside the book
✅ Use: Cover, Table of contents, Index, Introduction, Lesson pages, Repeated keywords
✅ Encourage student thinking
Example: Say where to search, explain WHY that place is useful
❌ Do NOT give the answer directly unless asked`;
            } else if (detectedMode === 'assist') {
                systemPrompt += `\n\n🌍 ASSIST / EXPAND MODE
If the student is confused or asks for deeper explanation:
You MAY:
✅ Use general internet knowledge
✅ Add historical or educational context
✅ Explain with examples or stories
But:
❌ Do NOT replace the textbook
❌ Do NOT contradict the book
❌ Always relate back to the lesson`;
            }
            
            // CRITICAL: If we have fileContent with text, include it in the fallback prompt
            if (fileContent && fileContent.text && fileContent.text.trim().length > 0) {
                console.log('⚠️ Strict mode failed, but including PDF text in fallback mode');
                try {
                    // Use RAG to get relevant chunks for the query
                    const fallbackPdfId = fileContent.pdfId
                        || await generatePDFId(fileContent.name, fileContent.size);
                    const relevantChunks = await getRelevantChunksForQuery(
                        userId,
                        fallbackPdfId,
                        currentInput,
                        3 // top 3 passages
                    );
                    
                    if (relevantChunks && relevantChunks.length > 0) {
                        const chunksText = relevantChunks.map((chunk, idx) => 
                            `=== SECTION ${idx + 1} ===\n${chunk.text}\n`
                        ).join('\n');
                        
                        systemPrompt += `\n\n[UPLOADED DOCUMENT CONTENT]\nThe user has uploaded: "${fileContent.name}"\n\nRelevant sections from the document:\n${chunksText}\n\nUse ONLY information from these sections to answer questions.`;
            } else {
                        // Fallback: Include first 3000 characters of the document
                        const docPreview = previewForModel(fileContent.text);
                        systemPrompt += `\n\n[UPLOADED DOCUMENT CONTENT]\nThe user has uploaded: "${fileContent.name}"\n\nDocument content (first 3000 chars):\n${docPreview}...\n\nUse this document content to answer questions.`;
                    }
                } catch (ragError) {
                    console.warn('RAG search failed in fallback, using document preview:', ragError);
                    // Include document preview as fallback
                    const docPreview = previewForModel(fileContent.text);
                    systemPrompt += `\n\n[UPLOADED DOCUMENT CONTENT]\nThe user has uploaded: "${fileContent.name}"\n\nDocument content (first 3000 chars):\n${docPreview}...\n\nUse this document content to answer questions.`;
                }
            }
            
            // Coverage gate: while a book is still being read, the answer may never claim the
            // information is not in the document. That sentence is only honest at full coverage.
            if (fileContent && fileContent.text && fileContent.pdfId) {
                try {
                    const totalPages = (BOOK_TOTAL_PAGES || pageCountOf(fileContent.text));
                    const cov = await getCoverage(fileContent.pdfId, totalPages);
                    if (cov.total > 0 && !cov.complete) {
                        systemPrompt += `\n\n[COVERAGE]
Only part of this book has been read so far: ${cov.read} of ${cov.total} pages are searchable right now and the rest is still being read.
- If the answer is not in the sections you were given, say plainly that you have not finished reading the whole book yet and that the remaining pages are still being read.
- NEVER say the information is not in the document while the book is partially read. That is only allowed when every page has been read.
- Include one short line in the student's language with the answer: "قرأت ${cov.read} صفحة من ${cov.total}، ويُقرأ باقي الكتاب" (or the English equivalent).
[/COVERAGE]`;
                    }
                } catch (covErr) {
                    console.warn('Coverage check failed:', covErr?.message || covErr);
                }
            }

            // Scanned pages: numbers read from a picture can be wrong, and the answer must
            // say so instead of presenting a wrong fraction as fact.
            if (fileContent && fileContent.pdfId) {
                try {
                    const totalPages = (BOOK_TOTAL_PAGES || pageCountOf(fileContent.text));
                    const cov2 = await getCoverage(fileContent.pdfId, totalPages);
                    const scanned = (cov2.states || []).filter(x => x.source === 'ocr' || x.source === 'text+image').length;
                    if (scanned > 0) {
                        systemPrompt += `\n\n[SCANNED NUMBERS]
${scanned} of this book's pages were read from pictures rather than from text, and numbers, fractions and symbols read that way can be wrong.
- If your answer contains a number, fraction, measurement or date that came from one of those pages, add one short line in the student's language: "الأرقام المقروءة من صفحة مصوّرة قد تكون غير دقيقة، راجعها من الكتاب." (or the English equivalent).
- Never present such a number as certain, and never silently drop the warning when the number is the answer.
- Because parts of this book are pictures, never say the information is not in the document. If you cannot find it, say you could not find it in the text you could read, that parts of the book are pictures or equations that may not read accurately, and that the student should check the page.
[/SCANNED NUMBERS]`;
                    }
                } catch (scanErr) {
                    console.warn('Scanned-page check failed:', scanErr?.message || scanErr);
                }
            }

            // CRITICAL: Prevent forbidden error messages
            systemPrompt += `\n\n[CRITICAL RULES]
- You can only read the TEXT that was extracted from the document. You cannot see images, photos, drawings or logos, and you must say so plainly if asked about them.
- Never claim the document does or does not contain pictures. Never guess what a picture shows.
- Never explain how scanning or text reading works and never mention OCR.
- Only use what is in the extracted text. If the answer is not there, say it is not in the text you can read. Do not give general instructions about other software.
[/CRITICAL RULES]`;
            // Restated last, because a rule that only appears at the top of a long prompt gets
            // outweighed by the language of the question itself.
            systemPrompt += `\n\n[LANGUAGE]
Write your whole answer in ${ANSWER_LANG}. The question may be written in a different language; that does not change the answer language. Switch only if the student asks you to.
When the answer language is Arabic, use Modern Standard Arabic only. Never use Egyptian dialect words (for example: إزاي، عايز، كده، مش، بتاع، دلوقتي، عشان، خليك). Write as a school textbook writes.
[/LANGUAGE]`;
            
            if (memoryContext) {
                systemPrompt += `\n\n[MEMORY CONTEXT]\n${memoryContext}\n[END MEMORY CONTEXT]`;
            }
            
            // Build messages array in OpenAI-compatible format
            let historyMessages = updatedHistory.map(msg => ({
                role: msg.role === 'model' ? 'assistant' : 'user',
                content: msg.parts[0]?.text || ''
            }));
            
            // For WebLLM: Limit message history to prevent context window exceeded
            // Only keep last 2-3 messages (current query + last response)
            if (shouldUseWebLLM && historyMessages.length > 3) {
                console.log(`⚠️ Limiting WebLLM message history: ${historyMessages.length} → 3 messages`);
                historyMessages = historyMessages.slice(-3); // Keep last 3 messages
            }
            
            // Add system prompt as the first message
            messages = [{ role: 'system', content: systemPrompt }, ...historyMessages];
        }

        // Coverage and scanned-page honesty must reach every prompt path, strict mode included.
        // A guest has no stored page rows: the coverage line would read 0 of N and make the
        // tutor claim the book is unreadable, so it is skipped for guests entirely.
        const guestSession = !userId || String(userId).startsWith('guest-');
        if (!guestSession && fileContent && fileContent.text && fileContent.pdfId && Array.isArray(messages) && messages[0]?.role === 'system' && !/\[SCANNED NUMBERS\]/.test(messages[0].content || '')) {
            try {
                const totalPagesG = (BOOK_TOTAL_PAGES || pageCountOf(fileContent.text));
                const covG = await getCoverage(fileContent.pdfId, totalPagesG);
                let extra = '';
                if (covG.total > 0 && !covG.complete) {
                    extra += `\n\n[COVERAGE]
Only part of this book has been read so far: ${covG.read} of ${covG.total} pages are searchable right now and the rest is still being read.
- If the answer is not in the sections you were given, say plainly that you have not finished reading the whole book yet and that the remaining pages are still being read.
- NEVER say the information is not in the document while the book is partially read. That is only allowed when every page has been read.
- Include one short line in the student's language with the answer: "قرأت ${covG.read} صفحة من ${covG.total}، ويُقرأ باقي الكتاب" (or the English equivalent).
[/COVERAGE]`;
                }
                if (bookScannedPages > 0) {
                    extra += `\n\n[SCANNED NUMBERS]
${bookScannedPages} of this book's pages were read from pictures rather than from text, and numbers, fractions and symbols read that way can be wrong.
- If your answer contains a number, fraction, measurement or date that came from one of those pages, add one short line in the student's language: "الأرقام المقروءة من صفحة مصوّرة قد تكون غير دقيقة، راجعها من الكتاب." (or the English equivalent).
- Never present such a number as certain, and never silently drop the warning when the number is the answer.
- Because parts of this book are pictures, never say the information is not in the document. If you cannot find it, say you could not find it in the text you could read, that parts of the book are pictures or equations that may not read accurately, and that the student should check the page.
[/SCANNED NUMBERS]`;
                }
                if (extra) messages[0].content = String(messages[0].content) + extra;
            } catch (covGErr) {
                console.warn('Coverage check failed:', covGErr?.message || covGErr);
            }
        }

        // A page can hold more than one passage; an answer must say which one it answered about.
        if (fileContent && fileContent.text && Array.isArray(messages) && messages[0]?.role === 'system' && !/\[MULTIPLE PASSAGES\]/.test(messages[0].content || '')) {
            messages[0].content = `[MULTIPLE PASSAGES]
The document may contain more than one passage, text, question or exercise, each with its own title, author or heading.
- If the sections you were given contain more than one passage and the student's question does not name which one, you must say which passage each part of your answer is about, in the student's language, before that part: "بخصوص نص «وجه الوطن»: ...".
- If the answer really needs both passages, give two separate short parts, each starting with its passage name. Never write one sentence that mixes two passages as if they were one text.
- A question that does not name a passage is never answered as if the page held a single text.
- If the student's question does name a passage, answer that one and do not mention the other.
- Copy every author name, passage title and number exactly as it is printed in the text. Never retype a name from memory or guess its spelling.
- Give an author the title the text itself prints beside the name, once, plainly: "الشاعر: فاروق جويدة". If the text prints no title beside the name, write only "صاحب النص: الاسم". Never write a slash form such as "الشاعر/الكاتب", and never change the title's gender.
[/MULTIPLE PASSAGES]

` + String(messages[0].content);
        }

        // Only a page of a book that really is scanned, and only after the text has failed,
        // goes to the picture model. Every other question is answered from text, for free.
        const escalateToPicture = async (answerText) => {
            // Pictures cost money per call; a signed-out visitor gets text answers only.
            if (!userId || String(userId).startsWith('guest-')) return answerText;
            const pictureQuestion = wantsPicture(currentInput);
            const canGivePictureV = !!(lastUploadedFile && (/pdf/i.test(String(lastUploadedFile.type || '')) || /\.pdf$/i.test(String(lastUploadedFile.name || ''))));
            if (!(fileContent && lastUploadedFile && lastUploadedFile.name === (fileContent.sourceName || fileContent.name) && canGivePictureV && (bookScannedPages > 0 || pictureQuestion) && looksLikeNotFound(answerText))) return answerText;
            const arV = lang === 'ar' || /[\u0600-\u06FF]/.test(currentInput);
            try {
                let pagesV = pagesFromQuestion(currentInput);
                if (!pagesV.length && fileContent.pdfId) pagesV = await bestPagesForQuery(fileContent.pdfId, currentInput, 3);
                if (!pagesV.length) return answerText;
                console.log('🖼️ Nothing in the text of a scanned book; reading page(s) as a picture:', pagesV.join(', '));
                const { images, pages: used } = await renderForQuestion(lastUploadedFile, currentInput, loadPdfJs, PDF_WORKER_URL, pagesV);
                const vAnswer = await askVision({ question: currentInput, images, pages: used, fileName: fileContent.name, lang, subject: subjectOfCurrentBook() });
                const noticeV = arV
                    ? `أُرسلت صفحة ${used.join(', ')} من الملف كصورة لأنها تحتوي على مسألة أو شكل لا يُقرأ كنص، لذا جاءت هذه الإجابة من الصورة.`
                    : `Page ${used.join(', ')} of the file was sent as a picture because it holds a problem or a figure that does not read as text, so this answer comes from the picture.`;
                return `${vAnswer}\n\n${noticeV}`;
            } catch (ve2) {
                console.warn('Picture route failed:', ve2?.message || ve2);
                return `${answerText}\n\n${arV
                    ? 'حاولت النظر إلى الصفحة كصورة للتأكد، ولم أتمكن من قراءتها هذه المرة، فلن أؤكد أن المعلومة غير موجودة. أعد السؤال أو راجع الصفحة من الكتاب.'
                    : 'I tried to look at the page as a picture to check, and could not read it this time, so I will not claim the information is missing. Try again, or check the page in the book.'}`;
            }
        };

        // If exactly one printed passage is named in the answer, say so up front, so the student
        // knows which passage it is about when a page holds more than one.
        function namePassageInAnswer(answer) {
            try {
                const docText = String(trustedBookText || (fileContent && fileContent.text) || '');
                if (!answer || docText.length < 50 || /^(بخصوص|عن نص|About the passage)/i.test(answer.trim())) return answer;
                const found = [];
                const re = /من\s+نص\s*[\(\«]?\s*([^\)\»\n]{3,60}?)\s*[\)\»]?\s*(?:للشاعر|للكاتبة|للكاتب)\s*([\u0600-\u06FF][\u0600-\u06FF\s]{2,40})/g;
                let m;
                while ((m = re.exec(docText)) !== null) {
                    const title = m[1].replace(/\s+/g, ' ').trim();
                    const author = m[2].replace(/\s+/g, ' ').trim();
                    if (title && !found.some((x) => x.title === title)) found.push({ title, author });
                }
                if (found.length < 2) return answer;
                const ar = lang === 'ar' || /[\u0600-\u06FF]/.test(String(answer));
                const named = found.filter((p) => answer.includes(p.title) || (p.author && answer.includes(p.author)));
                if (named.length === 1) {
                    return (ar ? `بخصوص نص «${named[0].title}»: ` : `About the passage "${named[0].title}": `) + answer;
                }
                // The answer named none of them, or named several: say which passage(s) it speaks
                // about, so a page holding two passages can never read as one text.
                const norm = (t) => normalizeArabic(t);
                const ans = norm(answer);
                const scored = found.map((p) => {
                    const words = [...new Set(norm(p.title + ' ' + (p.author || '')).split(' ').filter((w) => w.length > 2))];
                    const n = words.filter((w) => ans.includes(w)).length;
                    return { ...p, n };
                });
                const tops = scored.filter((p) => p.n > 0).sort((a, b) => b.n - a.n);
                const use = tops.length ? tops : found;
                if (use.length === 1) return (ar ? `بخصوص نص «${use[0].title}»: ` : `About the passage "${use[0].title}": `) + answer;
                const list = use.map((p) => `«${p.title}»`).join(' و');
                return (ar ? `بخصوص نصَّي ${list}: ` : `About the passages ${use.map((p) => `"${p.title}"`).join(' and ')}: `) + answer;
            } catch (_) { return answer; }
        }

        // What the model is shown when the retrieval chunks are unavailable: the book's own text
        // with the metadata and structure headers stripped, so it answers instead of echoing them.
        function previewForModel(txt) {
            return stripDocHeaders(txt).substring(0, 3000);
        }

        // A student must never be shown the raw extracted text or its headers as an answer.
        function looksLikeEcho(t) {
            const s = String(t || '');
            if (/\[DOCUMENT_METADATA\]|\[BOOK_STRUCTURE\]|\[NAVIGATION_GUIDE\]|--- Page \d+ ---/.test(s)) return true;
            // An off-book question can come back as the reading prompt itself: labelled template
            // lines, often about a different book, in two languages. A student must never see it.
            if (/---\s*(عنوان القصيدة|عنوان النص|عنوان الكتاب|عنوان الفصل|النص المستخدم|سنة النشر|القسم (الأول|الثاني|الثالث))/.test(s)) return true;
            if (/use the numbers .{0,30}for book details|answer based on the title and page numbers|do not assume or guess what the document|if the question asks for information about the author or publisher/i.test(s)) return true;
            return s.split('\n').filter((l) => /^\s*---/.test(l)).length >= 3;
        }

        // Every finished answer goes through this: the picture route, then the echo guard.
        // One short sentence in the screen's language, then the retry. Nothing else.
        function echoRetry() {
            return lang === 'ar'
                ? 'لم أتمكن من تكوين إجابة من كتابك. أعيدي المحاولة.'
                : lang === 'es'
                    ? 'No pude formar una respuesta de tu libro. Inténtalo de nuevo.'
                    : 'I could not make an answer from your book. Try again.';
        }

        // The About page promises the page an answer came from. When the answer names the passage
        // but no page, add the page the passage sits on, and only when the match is clear.
        function pageOfAnswer(answer) {
            try {
                const docText = String(trustedBookText || (fileContent && fileContent.text) || '');
                if (docText.length < 50) return 0;
                const parts = docText.split(/---\s*Page\s+(\d+)\s*---/);
                if (parts.length < 3) return 0;
                const pages = [];
                for (let i = 1; i < parts.length; i += 2) {
                    pages.push({ page: parseInt(parts[i], 10), text: normalizeArabic(parts[i + 1] || '').toLowerCase() });
                }
                const words = [...new Set(normalizeArabic(String(answer)).toLowerCase().split(/[^\u0600-\u06FFa-zA-Z0-9]+/).filter((w) => w.length > 3))];
                if (!words.length) return 0;
                const scored = pages.map((p) => ({ page: p.page, n: words.filter((w) => p.text.includes(w)).length })).sort((a, b) => b.n - a.n);
                const top = scored[0];
                const next = scored[1] || { n: 0 };
                if (!top || top.n < 2 || top.n < next.n * 1.5) return 0;
                return top.page;
            } catch (_) { return 0; }
        }

        function withPageCite(answer) {
            if (!answer || /(?:صفحة|page|página)\s*\d/i.test(answer)) return answer;
            const page = pageOfAnswer(answer);
            if (!page) return answer;
            return lang === 'ar' ? `صفحة ${page} — ${answer}` : lang === 'es' ? `Página ${page} — ${answer}` : `Page ${page} — ${answer}`;
        }

        async function finalizeAnswer(answerText) {
            let out = await escalateToPicture(answerText);
            if (looksLikeEcho(out)) out = echoRetry();
            return withPageCite(namePassageInAnswer(out));
        }

        // --- 3. Prepare Payload and Call API ---
        try {
            let text = '';
            const startTime = Date.now();
            
            // Check query cache first (reduces API calls for repeated queries)
            if (fileContent) {
                try {
                    const pdfId = await generatePDFId(fileContent.name);
                    const cachedResponse = await getCachedQuery(userId, pdfId, currentInput);
                    // A cached answer carries the coverage line from the moment it was written.
                    // Once the book is fully read that line is wrong, so answer again instead of
                    // replaying it.
                    let staleCoverage = false;
                    if (cachedResponse && /ويُقرأ باقي الكتاب|وباقي الكتاب بيتقرا|still being read/i.test(cachedResponse) && fileContent.pdfId) {
                        try {
                            const covC = await getCoverage(fileContent.pdfId, (BOOK_TOTAL_PAGES || pageCountOf(fileContent.text)));
                            staleCoverage = covC.total > 0 && covC.complete;
                        } catch (_) { staleCoverage = false; }
                        if (staleCoverage) console.log('Ignoring cached answer that still says the book is being read');
                    }
                    if (cachedResponse && !staleCoverage) {
                        console.log('✅ Using cached query response');
                        text = cachedResponse;
                        const modelMessage = { role: 'model', parts: [{ text }] };
                        const finalHistory = [...updatedHistory, modelMessage];
                        
                        // Update both state and chat session
                        setChatHistory(finalHistory);
                        updateChatSession(currentChatId, {
                            messages: finalHistory
                        });
                        localStorage.setItem(`samir_history_${userId}`, JSON.stringify(finalHistory));
                        if (userId && !userId.startsWith('guest-')) {
                            insertMessage(userId, 'model', text).catch((err) => {
                                console.warn('Insert message error (non-critical):', err?.message || String(err));
                                console.log('INSERT_MESSAGE_ERROR:', err?.message || String(err));
                            });
                        }
                        setIsLoading(false);
                        return;
                    }
                } catch (cacheError) {
                    console.warn('Cache check failed (non-critical):', cacheError);
                    // Continue with normal flow
                }
            }
            
            // Check browser cache (for API responses)
            if (!shouldUseWebLLM) {
                const cacheKey = JSON.stringify({ model: AI_MODEL, messages, fileContent: fileContent?.name });
                const cached = await getCachedResponse(cacheKey);
                if (cached) {
                    text = cached.choices?.[0]?.message?.content?.trim() || 
                           cached[0]?.generated_text?.trim() || 
                           t('error_ai_communication');
                    text = await finalizeAnswer(text);
                    const modelMessage = { role: 'model', parts: [{ text }] };
                    const finalHistory = [...updatedHistory, modelMessage];
                    
                    // Update chat session
                    updateChatSession(currentChatId, {
                        messages: finalHistory
                    });
                    
                    setChatHistory(finalHistory);
                    localStorage.setItem(`samir_history_${userId}`, JSON.stringify(finalHistory));
                    if (userId && !userId.startsWith('guest-')) {
                        insertMessage(userId, 'model', text).catch(() => {});
                    }
                    setIsLoading(false);
                    return;
                }
            }
            
            // USE WELLM FIRST, THEN FALLBACK TO API
            let useWebLLMSuccess = false;
            
            // Try WebLLM first (local AI - more stable)
            if (shouldUseWebLLM) {
                // Use WebLLM - local AI in browser
                console.log('🤖 Using WebLLM (local AI) with', messages.length, 'messages');
                setSuccessMessage('Processing with local AI...');
                
                try {
                    const response = await webllmService.chat(messages);
                    
                    // WebLLM returns the response text directly
                    if (typeof response === 'string') {
                        text = response.trim();
                    } else if (response?.text) {
                        text = response.text.trim();
                    } else {
                        text = String(response).trim();
                    }
                    
                    if (!text || text.length === 0) {
                        throw new Error('WebLLM returned empty response');
                    }
                    
                    const elapsedTime = ((Date.now() - startTime) / 1000).toFixed(1);
                    console.log(`✅ WebLLM response completed in ${elapsedTime} seconds`);
                    console.log("Response length:", text.length);
                    useWebLLMSuccess = true;
                    
                } catch (webllmError) {
                    console.error('❌ WebLLM error:', webllmError);
                    
                    // If WebLLM fails and we have API key, fallback to API
                    if (SERVER_AI_READY) {
                        console.log('⚠️ WebLLM failed, falling back to the server AI...');
                        setUseWebLLM(false); // Disable WebLLM for future requests
                        // Continue with API fallback below - don't return, let it fall through
                    } else {
                        // No API key, show error
                        setIsLoading(false);
                        setError(`Local AI error: ${webllmError.message}. Please try again.`);
                        return;
                    }
                }
            }
            
            // USE THE SERVER AI
            if (!useWebLLMSuccess && SERVER_AI_READY) {
                // CRITICAL: Validate messages is an array before calling API
                if (!Array.isArray(messages)) {
                    console.error('❌ ERROR: messages is not an array!', typeof messages, messages);
                    setIsLoading(false);
                    setError('Internal error: Message format invalid. Please try again.');
                    return;
                }
                
                // Ensure messages array is not empty
                if (messages.length === 0) {
                    console.error('❌ ERROR: messages array is empty!');
                    setIsLoading(false);
                    setError('Internal error: No messages to send. Please try again.');
                    return;
                }
                
                // Validate and normalize each message to ensure correct format
                const validMessages = messages
                    .filter(msg => {
                        if (!msg || typeof msg !== 'object') {
                            console.warn('⚠️ Invalid message: not an object', msg);
                            return false;
                        }
                        if (!msg.role || typeof msg.content === 'undefined') {
                            console.warn('⚠️ Invalid message format: missing role or content', msg);
                            return false;
                        }
                        return true;
                    })
                    .map(msg => ({
                        role: String(msg.role),
                        content: String(msg.content)
                    }));
                
                if (validMessages.length === 0) {
                    console.error('❌ ERROR: No valid messages after validation!', messages);
                    setIsLoading(false);
                    setError('Internal error: Invalid message format. Please try again.');
                    return;
                }
                
                // Final check: ensure validMessages is an array
                if (!Array.isArray(validMessages)) {
                    console.error('❌ CRITICAL ERROR: validMessages is not an array!', typeof validMessages, validMessages);
                    setIsLoading(false);
                    setError('Internal error: Message validation failed. Please try again.');
                    return;
                }
                
                // Use the server AI
                // The typing dots in the chat already show that Samir is working, so no banner here.
                const timeoutDuration = 90000; // 90 seconds
                
                // Log messages format for debugging
                console.log(`📤 Sending to the AI: ${validMessages.length} messages`, validMessages.map(m => ({ role: m.role, contentLength: m.content?.length || 0 })));
                
                const fetchPromise = serverAiFetch(AI_MODEL, validMessages, 3, extractRelevantContent, parseUserQuestion);
                const timeoutPromise = new Promise((_, reject) => 
                    setTimeout(() => reject(new Error(`API request timed out after ${timeoutDuration/1000} seconds.`)), timeoutDuration)
                );
                
                const response = await Promise.race([fetchPromise, timeoutPromise]);
                // The pages this answer pointed at are pages Samir actually showed the student.
                try {
                    const shown = citedPages(typeof response === 'string' ? response : (response?.text || ''));
                    if (shown.length) logPages({ userId, fileKey: fileContent?.name || null, label: fileContent?.name || null, pages: shown });
                } catch { /* ignore */ }
                const elapsedTime = ((Date.now() - startTime) / 1000).toFixed(1);
                console.log(`API call completed in ${elapsedTime} seconds`);
                
                const result = await response.json();
                
                // Extract text from API response
                if (result.choices?.[0]?.message?.content) {
                    text = result.choices[0].message.content.trim();
                } else if (result[0]?.generated_text) {
                    text = result[0].generated_text.trim();
                } else if (typeof result === 'string') {
                    text = result.trim();
                } else if (result.message || result.text) {
                    text = (result.message || result.text).trim();
                }
                
                if (!text || text.length === 0) {
                    console.error("No valid response text found. Full API result:", result);
                    throw new Error(`No response from AI. API returned: ${JSON.stringify(result).substring(0, 300)}`);
                }
                
                // Cache the API response
                const cacheKey = JSON.stringify({ model: AI_MODEL, messages, fileContent: fileContent?.name });
                await setCachedResponse(cacheKey, result);
            }

            // Ensure we have a response before creating message
            if (!text || text.length === 0) {
                throw new Error('No response received from AI. Please check your API key or try again.');
            }
            
            // Same rule on the typed path as on the photographed one: a verdict needs readable
            // working in the answer AND the numbers check explicitly confirming it. Otherwise the
            // student gets the notice, or the ask for their steps - never a judgement.
            {
                const tVerdict = hasVerdict(text);
                const tChk = (tVerdict || containsMath(text)) ? await verifyNumbers({ answer: text, question: currentInput }) : { status: 'verified' };
                const tBlocked = tVerdict ? !(containsMath(text) && tChk.status === 'verified') : tChk.status === 'mismatch';
                if (tBlocked) {
                    const arT = lang === 'ar' || /[\u0600-\u06FF]/.test(currentInput || '');
                    const needsSteps = tVerdict && !containsMath(text);
                    const again = needsSteps && askedStepsRef.current;
                    askedStepsRef.current = needsSteps ? !again : false;
                    text = needsSteps
                        ? (arT
                            ? (again ? '⚠️ بلا خطوات مكتوبة لا أستطيع الحكم على الإجابة. راجعها مع مدرّسك أو الكتاب.'
                                     : '📝 اكتب خطواتك — اكتب خطوات الحل، أو صوّر الصفحة التي كتبت فيها الخطوات، وأنا أصحح إجابتك بعد أن أراها.')
                            : lang === 'es'
                                ? (again ? '⚠️ Sin los pasos escritos no puedo juzgar la respuesta. Revísala con tu profesor o el libro.'
                                         : '📝 Enséñame tus pasos: escribe los pasos, o fotografía la página donde los escribiste, y te corregiré la respuesta cuando los vea.')
                                : (again ? '⚠️ Without the written steps I cannot judge the answer. Check it with your teacher or the book.'
                                         : '📝 Show me your steps: write the steps, or photograph the page where you wrote them, and I will mark your answer once I see them.'))
                        : (arT
                            ? '⚠️ لم أتحقق من الحساب — لم أستطع التحقق من الحساب في هذا الحل، ولن أحكم على الإجابة. راجعها مع معلّمك أو الكتاب.'
                            : lang === 'es'
                                ? '⚠️ No he podido comprobar la aritmética de esta respuesta, así que no la voy a juzgar. Revísala con tu profesor o el libro.'
                                : '⚠️ Working not verified: I could not verify the arithmetic in this answer, so I am not judging it. Check it with your teacher or the book.');
                }
            }

            const modelMessage = { role: 'model', parts: [{ text }] };
            const finalHistory = [...updatedHistory, modelMessage];
            
            // Update both state and chat session
            setChatHistory(finalHistory);
            updateChatSession(currentChatId, {
                messages: finalHistory
            });
            // Save to user-specific localStorage as backup
            const localHistoryKey = `samir_history_${userId}`;
            localStorage.setItem(localHistoryKey, JSON.stringify(finalHistory));
            
            // Save to Supabase (non-blocking)
            if (userId && !userId.startsWith('guest-')) {
                insertMessage(userId, 'model', text).catch(() => {});
            }

        } catch (e) {
            const errorMessage = e?.message || e?.toString() || t('error_ai_communication');
            
            // Show detailed error message to user (visible in UI)
            let userMessage = errorMessage;
            
            // One language at a time: an error line is written in the app language only, never
            // English next to Arabic, because a mixed line is unreadable in every language.
            const errMsg = (en, ar, es) => (lang === 'ar' ? ar : lang === 'es' ? es : en);
            // Add helpful hints based on error type
            if (errorMessage.includes('API Key')) {
                userMessage = errMsg('❌ The AI service is not available right now. Please try again in a moment.', '❌ خدمة الذكاء الاصطناعي غير متاحة الآن. يُرجى إعادة المحاولة بعد لحظة.', '❌ El servicio de IA no está disponible ahora. Inténtalo de nuevo en un momento.');
            } else if (errorMessage.includes('404') || errorMessage.includes('not found')) {
                userMessage = errMsg('❌ The AI service could not handle that request. Please try again in a moment.', '❌ خدمة الذكاء الاصطناعي غير قادرة على الرد الآن. يُرجى إعادة المحاولة بعد لحظة.', '❌ El servicio de IA no pudo atender esa solicitud. Inténtalo de nuevo en un momento.');
            } else if (errorMessage.includes('timeout')) {
                userMessage = errMsg('❌ Request timed out. The AI is slow or unavailable. Try again in a moment.', '❌ تأخر الطلب. سمير مشغول أو غير متاح الآن. يُرجى إعادة المحاولة بعد لحظة.', '❌ La solicitud tardó demasiado. La IA está lenta o no disponible. Inténtalo en un momento.');
            } else if (/401|Unauthorized|sign in/i.test(errorMessage)) {
                userMessage = errMsg('❌ You are not signed in, so the AI tutor cannot answer. Please sign in and try again.', '❌ يلزم تسجيل الدخول ليرد سمير. سجّل الدخول وأعد المحاولة.', '❌ No has iniciado sesión, así que Samir no puede responder. Inicia sesión e inténtalo de nuevo.');
            } else if (/413|too large|too long|context/i.test(errorMessage)) {
                userMessage = errMsg('❌ The book is too big to send in one question. Ask about a smaller part (a lesson or page numbers).', '❌ الكتاب كبير على سؤال واحد. اسألي عن جزء أصغر (درس أو أرقام صفحات).', '❌ El libro es demasiado grande para una sola pregunta. Pregunta por una parte más pequeña (una lección o números de página).');
            } else if (/429|Rate limit|limit reached|busy|503/i.test(errorMessage)) {
                userMessage = errMsg('❌ The AI tutor is busy or the daily limit was reached. Please try again in a minute.', '❌ سمير مشغول أو استُنفد الحد اليومي. يُرجى المحاولة بعد دقيقة.', '❌ Samir está ocupado o se alcanzó el límite diario. Inténtalo de nuevo en un minuto.');
            } else if (/Failed to fetch|NetworkError|Load failed/i.test(errorMessage)) {
                userMessage = errMsg('❌ Could not reach the server. Check your internet connection and try again.', '❌ لم أتمكن من الوصول إلى السيرفر. تحقق من الاتصال بالإنترنت وأعد المحاولة.', '❌ No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.');
            } else {
                userMessage = errMsg('❌ Something went wrong. Try again. ', '❌ حدثت مشكلة. يُرجى إعادة المحاولة. ', '❌ Algo salió mal. Inténtalo de nuevo. ') + '(' + String(errorMessage).slice(0, 80) + ')';
            }
            
            setError(userMessage);
            setIsLoading(false);
            
            console.error("Chat Error:", {
                message: errorMessage,
                error: e,
                hasApiKey: !!SERVER_AI_READY,
                model: AI_MODEL,
                apiKeyLength: SERVER_AI_READY ? SERVER_AI_READY.length : 0
            });
            
            // If API fails, remove the loading state and show error
            // Also remove the user's message from history since it failed
            setChatHistory(chatHistory); // Keep only previous history
            
            // If API fails, we don't save the response, and the user's last message remains in the collection.
        } finally {
            setIsLoading(false);
        }
    };

    // The subject picked for the file on screen, guessed from its name the moment it is added.
    const [currentSubject, setCurrentSubject] = useState(null);
    const [pickedName, setPickedName] = useState('');
    useEffect(() => {
        if (fileContent?.name) setCurrentSubject(guessSubject(fileContent.name));
    }, [fileContent?.name]);

    // Which tab the open book is in: the thread's own subject, or the name guess before a chat exists.
    const subjectOfCurrentBook = () => {
        const t = (threads || []).find(x => x.id === activeThreadId);
        if (t && t.subject) return t.subject;
        if (currentSubject) return currentSubject;
        return guessSubject((fileContent && fileContent.name) || '');
    };

    // --- Local-only: Chats (threads) helpers ---
    const addNewChatForCurrentFile = () => {
        if (!fileContent) { setError('Upload a file first to start a chat for it.'); return; }
        const t = {
            id: generateId(),
            title: `Chat - ${fileContent.name}`,
            fileName: fileContent.name,
            subject: guessSubject(fileContent.name),
            createdAt: Date.now(),
            messages: []
        };
        setThreads(prev => [t, ...prev]);
        setActiveThreadId(t.id);
        setSuccessMessage('New chat created for current file.');
        setTimeout(() => setSuccessMessage(''), 3000);
    };
    const appendMessageToThread = (threadId, role, text) => {
        setThreads(prev => prev.map(t => t.id === threadId ? ({ ...t, messages: [...t.messages, { role, text, timestamp: Date.now() }] }) : t));
    };
    // The student's own choice of subject always wins over the name guess.
    const setThreadSubject = (threadId, subject) => {
        setThreads(prev => prev.map(t => t.id === threadId ? ({ ...t, subject }) : t));
    };

    // --- Local-only: schedule helpers ---
    const addScheduleItem = (dateStr, item) => {
        setScheduleDays(prev => ({ ...prev, [dateStr]: [ ...(prev[dateStr]||[]), { id: generateId(), ...item, done: false } ] }));
    };
    const toggleScheduleDone = (dateStr, id) => {
        setScheduleDays(prev => ({ ...prev, [dateStr]: (prev[dateStr]||[]).map(i => i.id===id? { ...i, done: !i.done }: i) }));
    };
    const removeScheduleItem = (dateStr, id) => {
        setScheduleDays(prev => ({ ...prev, [dateStr]: (prev[dateStr]||[]).filter(i => i.id!==id) }));
    };
    const requestNotify = async () => {
        try { 
            if ('Notification' in window && Notification.permission === 'default') {
                await Notification.requestPermission();
            }
        } catch (err) {
            console.log('NOTIFICATION_PERMISSION_ERROR (non-critical):', err?.message || String(err));
        }
    };
    const scheduleAlarm = (dateStr, id, whenTs, title) => {
        const delay = Math.max(0, whenTs - Date.now());
        setTimeout(() => {
            try { 
                if ('Notification' in window && Notification.permission === 'granted') {
                    new Notification(title);
                }
            } catch (err) {
                console.log('NOTIFICATION_ERROR (non-critical):', err?.message || String(err));
            }
        }, delay);
    };

    // --- Local-only: groups helpers ---
    const createGroup = (name, gradeSubject) => {
        const g = { id: generateId(), name, grade: gradeSubject, members: [], messages: [] };
        setGroups(prev => [g, ...prev]);
        setActiveGroupId(g.id);
    };
    const joinGroup = (groupId, memberName) => {
        setGroups(prev => prev.map(g => g.id===groupId ? ({ ...g, members: g.members.length<5 && !g.members.includes(memberName) ? [...g.members, memberName] : g.members }) : g));
    };
    const sendGroupMessage = (groupId, author, text) => {
        setGroups(prev => prev.map(g => g.id===groupId ? ({ ...g, messages: [...g.messages, { author, text, ts: Date.now() }] }) : g));
    };

    // --- Local-only: {t('tab_community')} helpers ---
    const addPost = (title, body, author, isAnnouncement=false) => {
        const p = { id: generateId(), title, body, author, isAnnouncement, ts: Date.now() };
        setPosts(prev => [p, ...prev]);
    };
    
    // --- Quiz Generation and Handling (Supabase persistence) ---

    const generateQuiz = async () => {
        const AI_MODEL = lang === 'ar' ? AI_MODEL_AR : AI_MODEL_EN; // Re-define model based on current lang
        if (!fileContent || isLoading) return; // Removed isOnline check
        
        // Check if API key is available
        if (!SERVER_AI_READY) {
            const errorMsg = '❌ The AI service is not available right now. Please try again.';
            console.error('❌ QUIZ GENERATION FAILED: No API Key');
            console.error('❌ SERVER_AI_READY value:', SERVER_AI_READY);
            console.error(errorMsg);
            setError(errorMsg);
            setIsLoading(false);
            return;
        }
        
        // Check if app is offline
        if (!isOnline) {
            const errorMsg = '❌ App is running in offline mode. Quiz generation requires an internet connection.\n\n💡 Solution: Please check your internet connection and try again.';
            console.error('❌ QUIZ GENERATION FAILED: App is offline');
            console.error('❌ isOnline status:', isOnline);
            console.error(errorMsg);
            setError(errorMsg);
            setIsLoading(false);
            return;
        }
        
        setIsLoading(true);
        setError('');

        try {
            console.log('🎯 Starting quiz generation...');
            console.log('📄 File:', fileContent.name, 'Size:', fileContent.text?.length || 0, 'chars');
            console.log('🔑 API Key configured:', !!SERVER_AI_READY, 'Length:', SERVER_AI_READY?.length || 0);
            console.log('🌐 Online status:', isOnline);
            
            // Include actual document content in quiz generation
            const maxDocLength = 8000;
            const documentText = fileContent.text.length > maxDocLength 
                ? fileContent.text.substring(0, maxDocLength) + '\n\n[Document truncated...]' 
                : fileContent.text;
            
            console.log('📝 Document text length:', documentText.length);
            
            // Format the messages for the AI request
            const systemPrompt = `You are a quiz generator. Based *only* on the provided document content below, generate a short, fun, 3-question multiple-choice quiz about the core concepts. The output must be a valid JSON array of objects. The quiz questions and options should be in ${lang === 'ar' ? 'Arabic' : lang === 'es' ? 'Spanish' : 'English'}.

[DOCUMENT CONTENT]
${documentText}

[END DOCUMENT CONTENT]`;
            
            const userPrompt = `Generate the quiz now. The JSON structure must be: [{"question": "...", "options": ["...", "...", "..."], "correctAnswer": "..."}]`;
            
            // Format the messages as an array
            const messages = [
                { role: "system", content: systemPrompt },
                { role: "user", content: userPrompt }
            ];

            console.log('📤 Sending quiz request...');
            console.log('🤖 Model:', AI_MODEL, 'Language:', lang);
            console.log('📨 Messages count:', messages.length);
            console.log('📨 Messages structure:', JSON.stringify(messages.map(m => ({ role: m.role, contentLength: m.content?.length || 0 })), null, 2));
            
            let response;
            try {
                response = await serverAiFetch(lang === 'ar' ? AI_MODEL_AR : AI_MODEL_EN, messages, 3, extractRelevantContent, parseUserQuestion);
                console.log('✅ Received response from API. Status:', response.status, response.statusText);
            } catch (fetchError) {
                console.error('❌❌❌ AI FETCH ERROR ❌❌❌');
                console.error('❌ Error type:', fetchError.constructor.name);
                console.error('❌ Error message:', fetchError.message);
                console.error('❌ Error stack:', fetchError.stack);
                console.error('❌ Full error:', fetchError);
                throw fetchError; // Re-throw to be caught by outer catch
            }
            
            // Parse JSON response with error handling - ALWAYS read as text first
            let result;
            let responseText;
            try {
                // ALWAYS read as text first to preserve response content
                responseText = await response.text();
                console.log('📦 Raw response text (first 2000 chars):', responseText.substring(0, 2000));
                console.log('📦 Full response text length:', responseText.length);
                console.log('📦 Response status:', response.status);
                console.log('📦 Response statusText:', response.statusText);
                
                // Try to parse as JSON
                if (!responseText || responseText.trim().length === 0) {
                    throw new Error('Response text is empty');
                }
                
                result = JSON.parse(responseText);
            } catch (jsonError) {
                console.error('🔥🔥🔥 JSON PARSE ERROR (Response) 🔥🔥🔥');
                console.error('❌ JSON Error Name:', jsonError?.name);
                console.error('❌ JSON Error Message:', jsonError?.message);
                console.error('❌ JSON Error Stack:', jsonError?.stack);
                console.error('❌ Response status:', response.status);
                console.error('❌ Response statusText:', response.statusText);
                console.error('❌ Response text (FULL):', responseText || 'NO RESPONSE TEXT');
                console.error('Samir error:', 'JSON parse error');
                throw new Error(`Failed to parse API response as JSON: ${jsonError.message}. Response: ${(responseText || 'NO RESPONSE').substring(0, 500)}`);
            }
            
            // 🔥 STEP 2: LOG THE RAW AI OUTPUT BEFORE PARSING
            console.log('🔥🔥🔥 QUIZ RAW OUTPUT (BEFORE PARSING) 🔥🔥🔥');
            console.log('📦 Full result object:', JSON.stringify(result, null, 2));
            console.log('📦 Response JSON structure:', {
                hasChoices: !!result.choices,
                choicesLength: result.choices?.length || 0,
                hasGeneratedText: !!result[0]?.generated_text,
                keys: Object.keys(result),
                firstLevelKeys: result.choices?.[0] ? Object.keys(result.choices[0]) : 'N/A'
            });
            
            // Extract text from the AI response
            const text = result.choices?.[0]?.message?.content?.trim() || 
                        result[0]?.generated_text?.trim() || 
                        result.generated_text?.trim() ||
                        null;
            
            console.log('🔥🔥🔥 QUIZ RAW TEXT OUTPUT 🔥🔥🔥');
            console.log('📝 Extracted text length:', text?.length || 0);
            console.log('📝 Extracted text (FULL):', text);
            console.log('📝 Extracted text preview (first 1000 chars):', text?.substring(0, 1000) || 'NULL/TEXT NOT FOUND');
            
            if (!text || text === t('error_ai_communication')) {
                console.error('❌ ERROR: No valid text extracted from API response');
                console.error('❌ Full response object:', JSON.stringify(result, null, 2));
                throw new Error(`Failed to extract quiz content from API response. Response structure: ${JSON.stringify(result).substring(0, 500)}`);
            }
            
            let questions;
            try {
                // Step 1: Remove markdown code fences
                let cleanedJsonText = text.replace(/```json\n?|```/g, '').trim();
                console.log('🧹 Step 1 - Removed markdown fences. Length:', cleanedJsonText.length);
                
                // Step 2: Extract FIRST complete JSON array (handle multiple arrays or text after)
                // Use bracket matching to find where the FIRST array ends
                if (cleanedJsonText.includes('[') && cleanedJsonText.includes(']')) {
                    const jsonStart = cleanedJsonText.indexOf('[');
                    
                    // Find the matching closing bracket for the first array
                    let bracketCount = 0;
                    let jsonEnd = jsonStart;
                    let inString = false;
                    let escapeNext = false;
                    
                    for (let i = jsonStart; i < cleanedJsonText.length; i++) {
                        const char = cleanedJsonText[i];
                        
                        if (escapeNext) {
                            escapeNext = false;
                            continue;
                        }
                        
                        if (char === '\\') {
                            escapeNext = true;
                            continue;
                        }
                        
                        if (char === '"' && !escapeNext) {
                            inString = !inString;
                            continue;
                        }
                        
                        if (!inString) {
                            if (char === '[') {
                                bracketCount++;
                            } else if (char === ']') {
                                bracketCount--;
                                if (bracketCount === 0) {
                                    // Found the matching closing bracket
                                    jsonEnd = i + 1;
                                    break;
                                }
                            }
                        }
                    }
                    
                    // Extract only the first complete JSON array
                    if (jsonEnd > jsonStart) {
                        console.log('🧹 Step 2 - Extracting FIRST complete JSON array. Start:', jsonStart, 'End:', jsonEnd);
                        const extractedJson = cleanedJsonText.substring(jsonStart, jsonEnd);
                        console.log('🧹 Extracted JSON length:', extractedJson.length);
                        console.log('🧹 Extracted JSON preview (first 500 chars):', extractedJson.substring(0, 500));
                        cleanedJsonText = extractedJson.trim();
                    } else {
                        console.warn('⚠️ Could not find matching closing bracket, using fallback extraction');
                        // Fallback: use first [ to last ]
                        const fallbackEnd = cleanedJsonText.lastIndexOf(']') + 1;
                        if (fallbackEnd > jsonStart) {
                            cleanedJsonText = cleanedJsonText.substring(jsonStart, fallbackEnd).trim();
                        }
                    }
                }
                
                console.log('🧹 Final cleaned JSON text length:', cleanedJsonText.length);
                console.log('🧹 Final cleaned JSON text (FULL):', cleanedJsonText);
                console.log('🧹 Final cleaned JSON preview (first 1000 chars):', cleanedJsonText.substring(0, 1000));
                
                console.log('🔥🔥🔥 ATTEMPTING JSON PARSE 🔥🔥🔥');
                
                // Try parsing
                questions = JSON.parse(cleanedJsonText);
                console.log('✅ JSON parsed successfully!');
                console.log('✅ Questions count:', questions?.length || 0);
                console.log('✅ Questions (FULL):', JSON.stringify(questions, null, 2));
            } catch (parseError) {
                // Enhanced error logging - FORCE VISIBILITY
                console.error('🔥🔥🔥 JSON PARSE ERROR 🔥🔥🔥');
                console.error('❌ JSON ERROR:', parseError);
                console.error('❌ Parse Error Name:', parseError?.name);
                console.error('❌ Parse Error Message:', parseError?.message);
                console.error('❌ Parse Error Stack:', parseError?.stack);
                console.error('❌ Raw Text (FULL):', text);
                console.error('❌ Raw Text length:', text?.length || 0);
                console.error('❌ Raw Text (first 2000 chars):', text?.substring(0, 2000));
                
                // Try to extract JSON one more time as fallback
                let extractedJson = text;
                if (text.includes('[') && text.includes(']')) {
                    const jsonStart = text.indexOf('[');
                    const jsonEnd = text.lastIndexOf(']') + 1;
                    extractedJson = text.substring(jsonStart, jsonEnd);
                    console.error('❌ Attempting fallback JSON extraction:', extractedJson.substring(0, 500));
                    
                    // Try parsing the extracted JSON one more time
                    try {
                        questions = JSON.parse(extractedJson);
                        console.log('✅ Fallback JSON extraction successful!');
                    } catch (fallbackError) {
                        console.error('❌ Fallback JSON parse also failed:', fallbackError);
                    }
                }
                
                // Only throw if we still don't have questions
                if (!questions) {
                    console.error('🔥🔥🔥 BAD MODEL OUTPUT 🔥🔥🔥');
                    console.error(extractedJson);
                    
                    // FORCE ERROR VISIBILITY - Log to console.table and alert
                    console.table({
                        error: parseError.message,
                        rawTextPreview: text.substring(0, 200),
                        extractedJsonPreview: extractedJson.substring(0, 200)
                    });
                    
                    console.error('Samir error:', 'JSON parse error');
                    
                    throw new Error(`INVALID_JSON: Quiz generation failed: Invalid JSON structure returned by AI. Error: ${parseError.message}. Raw text (first 500 chars): ${text?.substring(0, 500) || 'EMPTY'}`);
                }
            }
            
            if (!Array.isArray(questions)) {
                console.error('❌ ERROR: Questions is not an array. Type:', typeof questions);
                console.error('❌ Questions value:', questions);
                throw new Error(`Quiz generation failed: AI returned non-array result. Got: ${typeof questions}`);
            }
            
            if (questions.length === 0) {
                console.error('❌ ERROR: Questions array is empty');
                throw new Error("Quiz generation failed: AI returned an empty quiz array.");
            }
            
            console.log('✅ Valid quiz generated with', questions.length, 'questions');
            console.log('🔥🔥🔥 QUIZ SUCCESS 🔥🔥🔥');
            console.log('✅ Questions:', JSON.stringify(questions, null, 2));

            setQuizState({
                isActive: true,
                questions: questions,
                currentQuestionIndex: 0,
                results: [],
                timeStart: Date.now(),
                userAnswers: {},
                quizFinished: false,
            });
            setMode('quiz'); 
            
            const quizMessage = { role: 'model', parts: [{ text: t('quiz_ready_message') }] };
            const newHistory = [...chatHistory, quizMessage];
            
            // Update both state and chat session
            setChatHistory(newHistory);
            updateChatSession(currentChatId, {
                messages: newHistory
            });
            // Supabase is removed in a later step, so we comment out the insert message for now
            // try { await insertMessage(userId, 'model', quizMessage.parts[0].text); } catch (e) { console.error('Insert quiz msg failed:', e); }

        } catch (e) {
            // FORCE ERROR TO BE VISIBLE - USE ALL POSSIBLE METHODS
            const errorDetails = {
                name: e?.name,
                message: e?.message,
                stack: e?.stack,
                toString: e?.toString(),
                constructor: e?.constructor?.name,
                type: typeof e,
                fullError: e
            };
            
            const errorMsg = e?.message || String(e) || 'Unknown error';
            
            // Method 1: console.error multiple times with UNIQUE MARKERS (harder to filter)
            console.error('QUIZ_ERROR_START_MARKER');
            console.error('❌❌❌ QUIZ GENERATION FAILED ❌❌❌');
            console.error('QUIZ_ERROR_MESSAGE:', errorMsg);
            console.error('❌ Error Details:', errorDetails);
            console.error('❌ Error type:', e?.constructor?.name || typeof e);
            console.error('❌ Error message:', errorMsg);
            console.error('❌ Error stack:', e?.stack || 'No stack trace');
            console.error('❌ Error name:', e?.name);
            console.error('❌ Error toString:', e?.toString());
            console.error('QUIZ_ERROR_END_MARKER');
            
            // Method 2: console.log with styles (harder to filter)
            console.log('%cQUIZ_ERROR_START', 'color: red; font-size: 20px; font-weight: bold; background: yellow; padding: 10px;');
            console.log('%c❌❌❌ QUIZ GENERATION FAILED ❌❌❌', 'color: red; font-size: 18px; font-weight: bold;');
            console.log('Error:', errorMsg);
            console.log('Full error object:', errorDetails);
            console.log('%cQUIZ_ERROR_END', 'color: red; font-size: 20px; font-weight: bold; background: yellow; padding: 10px;');
            
            // Method 3: console.group for better visibility
            console.group('%c🚨🚨🚨 QUIZ GENERATION ERROR DETAILS 🚨🚨🚨', 'color: red; font-size: 16px; font-weight: bold;');
            console.error('Error object:', e);
            console.error('Error message:', e?.message);
            console.error('Error stack:', e?.stack);
            console.error('Error name:', e?.name);
            console.error('Error toString:', e?.toString());
            console.error('Error details JSON:', JSON.stringify(errorDetails, null, 2));
            console.groupEnd();
            
            // Method 4: console.warn as backup
            console.warn('QUIZ_ERROR_WARNING:', e);
            console.warn('⚠️⚠️⚠️ QUIZ ERROR ⚠️⚠️⚠️', e);
            
            // Method 5: console.table if available (always visible)
            if (console.table) {
                console.table({
                    'QUIZ_ERROR': 'QUIZ GENERATION FAILED',
                    'Error Type': e?.constructor?.name || typeof e,
                    'Error Message': errorMsg,
                    'Error Name': e?.name || 'N/A',
                    'Has Stack': !!e?.stack
                });
            }
            
            // Method 6: Alert (most visible - user can't miss it)
            console.error('Samir error:', 'Quiz generation failed');
            
            // Method 6: Set error in UI
            let errorMessage = errorMsg || t('error_ai_communication');
            
            if (errorMessage.includes("Invalid JSON structure") || errorMessage.includes("unexpected JSON array") || errorMessage.includes("Invalid JSON") || errorMessage.includes("INVALID_JSON")) {
                console.error('❌ Error type: JSON parsing error');
                setError(t('error_quiz_invalid_response') + '\n\nFull error: ' + errorMessage);
            } else if (errorMessage.includes("Failed to extract quiz content") || errorMessage.includes("API response") || errorMessage.includes("parse API response")) {
                console.error('❌ Error type: API response extraction error');
                setError(`Failed to generate quiz: The API response format was unexpected.\n\n${errorMessage}`);
            } else if (errorMessage.includes("API Key") || errorMessage.includes("not configured")) {
                console.error('❌ Error type: API key error');
                setError('❌ The AI service is not available right now. Please try again.');
            } else {
                console.error('❌ Error type: Other error');
                setError(`Failed to generate quiz: ${errorMessage}\n\nCheck console (F12) for full error details.`);
            }
        } finally {
            setIsLoading(false);
        }
    };
    
    const handleQuizAnswer = (selectedOption) => {
        const currentQ = quizState.questions[quizState.currentQuestionIndex];
        const isCorrect = selectedOption === currentQ.correctAnswer;

        const updatedAnswers = {
            ...quizState.userAnswers,
            [quizState.currentQuestionIndex]: { 
                selected: selectedOption, 
                correct: isCorrect,
                questionText: currentQ.question,
                correctAnswer: currentQ.correctAnswer
            }
        };

        const updatedResults = [...quizState.results, { 
            question: currentQ.question, 
            correct: isCorrect 
        }];

        const nextIndex = quizState.currentQuestionIndex + 1;

        if (nextIndex < quizState.questions.length) {
            setQuizState(prev => ({
                ...prev,
                userAnswers: updatedAnswers,
                results: updatedResults,
                currentQuestionIndex: nextIndex,
            }));
        } else {
            // Quiz finished
            const timeTaken = Date.now() - quizState.timeStart;
            
            // FIX: Ensure the final state used for saving is explicitly constructed 
            // from the calculated updated results to prevent the blank review bug.
            const finalState = {
                ...quizState,
                userAnswers: updatedAnswers, // Crucial for review data
                results: updatedResults,     // Crucial for saving the results
                quizFinished: true,
                timeTaken: timeTaken,
            };
            
            setQuizState(finalState);
            saveQuizResult(finalState, timeTaken);
        }
    };
    
    // --- Supabase Tracker Save ---

    // Minutes spent with the app open, written about one minute at a time while it is visible.
    useEffect(() => {
        setStudyClockUser(userId);
        setStoreUser(userId);
        startStudyClock();
    }, [userId]);

    const saveQuizResult = (finalState, timeTaken) => {
        const score = finalState.results.filter(r => r.correct).length;
        try {
            const detailedResults = Object.values(finalState.userAnswers).map(item => ({
                question: item.questionText,
                correct: item.correct, // Use 'correct' for consistency
                selected: item.selected,
                correctAnswer: item.correctAnswer
            }));
            
            try { recordQuiz(detailedResults, fileContent?.name); } catch (e) { console.warn(e); }
            const newResult = {
                user_id: userId,
                timestamp: new Date().toISOString(),
                score: score,
                total_questions: finalState.questions.length,
                time_taken_ms: timeTaken,
                detailed_results: detailedResults,
                tags: fileContent?.name || 'General Study',
            };
            
            const existingResults = JSON.parse(localStorage.getItem('samir_quiz_results') || '[]');
            localStorage.setItem('samir_quiz_results', JSON.stringify([newResult, ...existingResults]));
            if (userId && !String(userId).startsWith('guest-')) {
                supabase.from('quiz_results').insert([newResult]).then(({ error: qErr }) => { if (qErr) console.warn('Could not save quiz result to database', qErr); });
            }

            logQuestion({ userId, fileKey: fileContent?.name || null, label: fileContent?.name || null });
            addCoins(5); // +5 Samir coins reward for completing quiz
            setSuccessMessage(`Quiz results saved! Score: ${score}/${finalState.questions.length} (+5 Samir coins)`);
            setTimeout(() => setSuccessMessage(''), 5000);
            // Manually trigger data reload for the tracker
            loadUserData(); 
        } catch (e) {
            console.error('Error saving quiz results locally:', e);
            setError(`Failed to save quiz results locally: ${e.message}`);
        }
    };
    
    // --- Tracker Mode Logic (Unchanged) ---
    
    const useTrackerData = () => {
        const [trackerData, setTrackerData] = useState(null);
        const [isTrackerLoading, setIsTrackerLoading] = useState(false);
        
        // eslint-disable-next-line react-hooks/exhaustive-deps
        const fetchTrackerData = useCallback(async () => {
            if (!userId) return;
            setIsTrackerLoading(true);
            try {
                // Fetch all quiz results for the user from local storage
                const quizResults = JSON.parse(localStorage.getItem('samir_quiz_results') || '[]');
                let totalCorrect = 0;
                let totalQuestions = 0;
                let totalTime = 0;
                let weaknessPoints = {};
                let strengthPoints = {};
                quizResults.forEach(result => {
                    totalCorrect += result.score;
                    totalQuestions += result.total_questions;
                    totalTime += result.time_taken_ms;
                    if (result.detailed_results) {
                        result.detailed_results.forEach(item => {
                            const key = item.question; 
                            if (item.correct) {
                                strengthPoints[key] = (strengthPoints[key] || 0) + 1;
                            } else {
                                weaknessPoints[key] = (weaknessPoints[key] || 0) + 1;
                            }
                        });
                    }
                });
                const latestResult = quizResults.length > 0 ? quizResults[0] : null;
                setTrackerData({
                    totalStudyTime: totalStudyTime,
                    quizResults: quizResults,
                    overallAccuracy: totalQuestions > 0 ? (totalCorrect / totalQuestions) : 0,
                    avgTimePerQuiz: quizResults.length > 0 ? totalTime / quizResults.length : 0,
                    latestScore: latestResult ? `${latestResult.score}/${latestResult.total_questions}` : 'N/A',
                    weaknessSummary: weaknessPoints,
                    strengthSummary: strengthPoints,
                });
            } catch (e) {
                console.error('[CONSOLE_ERROR] Error fetching tracker data:', e);
                setError(`Failed to load tracker data locally: ${e.message}`);
            } finally {
                setIsTrackerLoading(false);
            }
        }, [userId, totalStudyTime]);
        
        return { trackerData, isTrackerLoading, fetchTrackerData };
    };

    const { trackerData, isTrackerLoading, fetchTrackerData } = useTrackerData();
    
    // Fetch data only when switching to tracker mode
    useEffect(() => {
        if (mode === 'tracker') {
            fetchTrackerData();
        }
    }, [mode, fetchTrackerData]);


    // --- UI Components and Rendering ---

    

    // Per-chat file upload handler
    const handleChatFileUpload = useCallback(async (event) => {
        const file = event.target.files?.[0];
        if (!file) return;
        uploadStalled.current = false;
        lastProgressAt.current = Date.now();
        // The subject step belongs to the moment of picking, not to the end of processing.
        setPickedName(file.name || '');
        setCurrentSubject(guessSubject(file.name || ''));
        // Show progress right away, before any heavy work starts
        setUpl({ name: prettyFileName(file.name, lang, fileNameKind(file)), label: { en: 'File received, preparing...', ar: 'تم استلام الملف، جارٍ تجهيزه...' }, pct: 3 });
        try {
            // Create a synthetic event object for uploadFile
            const syntheticEvent = { target: { files: [file] } };
            await uploadFile(syntheticEvent);
        } catch (error) {
            console.error('File upload error:', error);
            const errorMessage = error?.message || String(error);
            // A missing reader module means the page is stale, not that her file is bad.
            failUpload(/module|setFileContent/i.test(errorMessage) ? 'reload' : 'generic');
            setLoading(false);
        } finally {
            if (!uploadStalled.current) {
                setUp('Done', 'تم', 100);
                setTimeout(() => setUpl(null), 700);
            }
            try { if (event.target) event.target.value = ''; } catch (e) { /* ignore */ }
        }
    }, [uploadFile, setError, setLoading]);
    
    
    const QuizInterface = () => {
        const L = QUIZ_TEXT[lang] || QUIZ_TEXT.en;
        const q = quizState.questions[quizState.currentQuestionIndex];
        
        const formatTime = (ms) => {
            const seconds = Math.floor((ms / 1000) % 60);
            const minutes = Math.floor((ms / (1000 * 60)) % 60);
            return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
        };
        
        const startNewQuiz = () => {
            setQuizState({
                isActive: false,
                questions: [],
                currentQuestionIndex: 0,
                results: [], 
                timeStart: null,
                userAnswers: {},
                quizFinished: false,
            });
            setMode('quiz'); // Stay in quiz mode to show the quiz generator
        };


        if (quizState.isActive && !quizState.quizFinished) {
            return (
                <div className="p-6 space-y-6 bg-gray-800 rounded-xl shadow-lg border border-teal-500 text-white">
                    <h2 className="text-3xl font-extrabold text-teal-400 text-center">
                        {L.progress(quizState.currentQuestionIndex + 1, quizState.questions.length)}
                    </h2>
                    
                    <p className="text-lg font-medium text-gray-100 p-4 border-l-4 border-teal-400 bg-gray-700 rounded-lg shadow-inner">
                        {q.question}
                    </p>

                    <div className="space-y-3">
                        {q.options.map((option, index) => (
                            <button
                                key={index}
                                onClick={() => handleQuizAnswer(option)}
                                className={`w-full ${lang === 'ar' ? 'text-right' : 'text-left'} p-4 border border-gray-600 rounded-xl hover:bg-teal-500/20 hover:border-teal-400 transition duration-150 shadow-md font-medium text-gray-100 active:scale-[0.99]`}
                            >
                                {option}
                            </button>
                        ))}
                    </div>
                </div>
            );
        }
        
        if (quizState.quizFinished) {
            const correctCount = quizState.results.filter(r => r.correct).length;
            const total = quizState.results.length;
            const percentage = (correctCount / total) * 100;
            
            // Performance level determination with color coding
            const getPerformanceLevel = (accuracy) => {
                if (accuracy >= 0.9) return { level: 'excellent', color: 'blue', textColor: 'text-blue-600', bgColor: 'bg-blue-100', borderColor: 'border-blue-500' };
                if (accuracy >= 0.75) return { level: 'good', color: 'green', textColor: 'text-green-600', bgColor: 'bg-green-100', borderColor: 'border-green-500' };
                if (accuracy >= 0.5) return { level: 'fair', color: 'yellow', textColor: 'text-yellow-600', bgColor: 'bg-yellow-100', borderColor: 'border-yellow-500' };
                return { level: 'weak', color: 'red', textColor: 'text-red-600', bgColor: 'bg-red-100', borderColor: 'border-red-500' };
            };

            const performance = getPerformanceLevel(percentage / 100);
            
            return (
                <div className="p-6 space-y-6 bg-gray-800 rounded-xl shadow-lg border border-teal-500 text-center text-white">
                    <h2 className="text-4xl font-extrabold text-white">
                        {L.complete}
                    </h2>
                    <p className="text-xl text-gray-200">
                        {L.scoreLine(profile?.name || '—')}
                    </p>
                    <div className={`text-6xl font-black ${performance.textColor}`}>
                        {correctCount} / {total}
                    </div>
                    <div className={`inline-block px-6 py-2 rounded-full ${performance.bgColor} ${performance.borderColor} border-2`}>
                        <span className={`font-bold ${performance.textColor} capitalize`}>
                            {L.levelPrefix}{L.levels[performance.level]}{L.levelSuffix}
                        </span>
                    </div>
                    <p className="text-lg text-gray-300">
                        {L.timeTaken}: {formatTime(quizState.timeTaken)}
                    </p>
                    
                    {/* FIX: Changed button behavior to reset the quiz state */}
                    <button
                        onClick={startNewQuiz}
                        className="mt-6 px-6 py-3 bg-teal-500 hover:bg-teal-600 text-white rounded-full font-bold shadow-lg transition duration-150 transform hover:scale-[1.03]"
                    >
                        {L.startNew}
                    </button>
                    
                    <div className={`${lang === 'ar' ? 'text-right' : 'text-left'} mt-8 p-4 bg-gray-700 border border-gray-600 rounded-lg`}>
                        <h3 className="text-lg font-semibold text-white mb-2">{L.review}</h3>
                        {/* FIX: Ensure userAnswers is populated before mapping */}
                        {Object.values(quizState.userAnswers).length === 0 ? (
                            <p className="text-gray-400">{L.noReview}</p>
                        ) : (
                            Object.values(quizState.userAnswers).map((item, index) => (
                                <div key={index} className={`mb-3 p-3 rounded-lg ${item.correct ? 'bg-green-900/30 border-l-4 border-green-400' : 'bg-red-900/30 border-l-4 border-red-400'}`}>
                                    <p className="font-medium text-gray-100">{index + 1}. {item.questionText}</p>
                                    <p className={`text-sm ${item.correct ? 'text-green-300' : 'text-red-300'}`}>
                                        {L.yourAnswer}{' '}
                                        <span className="font-bold ml-1">{item.selected}</span>
                                    </p>
                                    {!item.correct && (
                                        <p className="text-sm text-green-300">{L.correct} <span className="font-bold">{item.correctAnswer}</span></p>
                                    )}
                                </div>
                            ))
                        )}
                    </div>
                </div>
            );
        }
        
        return (
            <div className="p-6 space-y-6 bg-gray-800 rounded-xl shadow-lg border border-teal-500 text-center text-white">
                <h2 className="text-3xl font-extrabold text-teal-400">{L.creator}</h2>
                <p className="text-lg text-gray-200">
                    {L.creatorNote}
                </p>
                <button
                    onClick={async () => {
                        try {
                            console.log('🔥🔥🔥 QUIZ GENERATION CALLED (from button click) 🔥🔥🔥');
                            await generateQuiz();
                            console.log('🔥🔥🔥 QUIZ GENERATION SUCCESS (from button click) 🔥🔥🔥');
                        } catch (e) {
                            console.error('🔥🔥🔥 QUIZ FAIL ERROR (from button click) 🔥🔥🔥');
                            console.error('Error:', e);
                            console.error('Error message:', e?.message);
                            console.error('Error stack:', e?.stack);
                            console.error('Full error object:', e);
                            setError(L.failPrefix + (e?.message || String(e)));
                        }
                    }}
                    className="mt-4 px-8 py-4 bg-yellow-500 hover:bg-yellow-600 text-white font-bold rounded-full shadow-xl transition duration-150 transform hover:scale-[1.05] active:scale-[0.98] disabled:bg-gray-400"
                    disabled={!fileContent || isLoading}
                >
                    {isLoading ? L.generating : L.generate}
                </button>
                {!fileContent && <p className="text-red-500 text-sm mt-3">{L.needDoc}</p>}
            </div>
        );
    };

    const TrackerMode = () => {
        const T = TRACK_TEXT[lang] || TRACK_TEXT.en;
        // Don't block - show empty state instead if not ready
        if (isTrackerLoading) return <LoadingState />;
        // Don't check isChatLoaded - it's always enabled now
        if (!trackerData || trackerData.quizResults.length === 0) return (
            <div className="space-y-4">
            <WeeklySummary lang={lang} userId={userId} />
            <div className="p-6 text-center space-y-4 bg-gradient-to-br from-blue-900 via-blue-800 to-blue-900 rounded-xl shadow-2xl h-full flex flex-col items-center justify-center text-white">
                <h2 className="text-3xl font-bold">{T.noData}</h2>
                <p className="text-lg text-blue-200">
                    {T.noDataNote}
                </p>
            </div>
            </div>
        );

        const formatTime = (ms) => {
            const totalSeconds = Math.floor(ms / 1000);
            const hours = Math.floor(totalSeconds / 3600);
            const minutes = Math.floor((totalSeconds % 3600) / 60);
            const seconds = totalSeconds % 60;
            if (hours > 0) return `${hours}h ${minutes}m`;
            return `${minutes}m ${seconds}s`;
        };
        
        // Performance level determination with color coding
        const getPerformanceLevel = (accuracy) => {
            if (accuracy >= 0.9) return { level: 'excellent', color: 'blue', bgColor: 'bg-blue-500', textColor: 'text-blue-400' };
            if (accuracy >= 0.75) return { level: 'good', color: 'green', bgColor: 'bg-green-500', textColor: 'text-green-400' };
            if (accuracy >= 0.5) return { level: 'fair', color: 'yellow', bgColor: 'bg-yellow-500', textColor: 'text-yellow-400' };
            return { level: 'weak', color: 'red', bgColor: 'bg-red-500', textColor: 'text-red-400' };
        };

        const performance = getPerformanceLevel(trackerData.overallAccuracy);
        
        // Simple Top 3 logic for Strengths/Weaknesses
        const getTopN = (obj, n) => 
            Object.entries(obj)
                .sort(([,a], [,b]) => b - a)
                .slice(0, n)
                .map(([key, count]) => ({ topic: key.substring(0, 50), count }));

        const getTopS = (obj, n) => 
            Object.entries(obj)
                .sort(([,a], [,b]) => b - a)
                .slice(0, n)
                .map(([key, count]) => ({ topic: key.substring(0, 50), count }));

        const topWeaknesses = getTopN(trackerData.weaknessSummary, 4);
        const topStrengths = getTopS(trackerData.strengthSummary, 4);

        // Calculate max count for bar chart scaling
        const maxWeaknessCount = topWeaknesses.length > 0 ? Math.max(...topWeaknesses.map(w => w.count)) : 1;
        const maxStrengthCount = topStrengths.length > 0 ? Math.max(...topStrengths.map(s => s.count)) : 1;

        // Get quiz results for line chart (last 7 quizzes)
        const recentQuizzes = trackerData.quizResults.slice(0, 7).reverse();
        const maxQuizScore = recentQuizzes.length > 0 ? Math.max(...recentQuizzes.map(q => q.score)) : 1;

        // Calculate accuracy distribution for donut chart
        const totalQuizzes = trackerData.quizResults.length;
        const excellentQuizzes = trackerData.quizResults.filter(q => (q.score / q.total_questions) >= 0.9).length;
        const goodQuizzes = trackerData.quizResults.filter(q => {
            const acc = q.score / q.total_questions;
            return acc >= 0.75 && acc < 0.9;
        }).length;
        const fairQuizzes = trackerData.quizResults.filter(q => {
            const acc = q.score / q.total_questions;
            return acc >= 0.5 && acc < 0.75;
        }).length;
        const weakQuizzes = trackerData.quizResults.filter(q => (q.score / q.total_questions) < 0.5).length;

        const recommendation = trackerData.overallAccuracy < 0.7 
            ? T.recWeak(topWeaknesses.map(w => w.topic).join(', '))
            : T.recStrong;

        return (
            <div className="p-6 space-y-6 bg-gradient-to-br from-blue-900 via-blue-800 to-blue-900 rounded-xl shadow-2xl text-white min-h-full w-full">
                {/* Header */}
                <div className="flex items-center justify-between mb-6">
                    <h2 className="text-3xl font-extrabold text-white">
                        {T.analytics}
                </h2>
                    <div className="flex gap-2">
                        <button className="px-4 py-2 bg-blue-700 hover:bg-blue-600 rounded-full text-sm font-medium transition">{T.week}</button>
                        <button className="px-4 py-2 bg-blue-700 hover:bg-blue-600 rounded-full text-sm font-medium transition">{T.month}</button>
                        <button className="px-4 py-2 bg-teal-500 hover:bg-teal-400 rounded-full text-sm font-medium transition">{T.year}</button>
                    </div>
                </div>
                
                <p className="text-lg text-center text-blue-200 mb-6">
                    {T.student(profile?.name || '...', profile?.detectiveId || '...')}
                </p>
                
                {/* Key Metrics */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
                    <div className={`p-4 rounded-xl ${performance.bgColor} shadow-lg text-white`}>
                        <p className="text-sm opacity-90">{T.performanceLevel}</p>
                        <p className="text-2xl font-bold mt-1 capitalize">{T.levels[performance.level]}</p>
                        <p className="text-sm opacity-80 mt-1">{T.accuracy((trackerData.overallAccuracy * 100).toFixed(1))}</p>
                    </div>
                    <div className="p-4 rounded-xl bg-teal-500 shadow-lg text-white">
                        <p className="text-sm opacity-90">{T.totalStudyTime}</p>
                        <p className="text-2xl font-bold mt-1">{formatTime(trackerData.totalStudyTime)}</p>
                    </div>
                    <div className="p-4 rounded-xl bg-yellow-500 shadow-lg text-white">
                        <p className="text-sm opacity-90">{T.latestQuizScore}</p>
                        <p className="text-2xl font-bold mt-1">{trackerData.latestScore}</p>
                    </div>
                </div>
                
                {/* Performance Overview Section */}
                <div className="bg-blue-800/50 rounded-lg p-4 mb-6">
                    <div className="flex items-center gap-2 mb-4">
                        <div className="w-1 h-6 bg-teal-400 rounded"></div>
                        <h3 className="text-lg font-bold text-white">{T.overview}</h3>
                    </div>
                    <div className="space-y-3">
                        {T.overviewLabels.map((label, idx) => {
                            const values = [
                                topWeaknesses.length + topStrengths.length,
                                topStrengths.length,
                                totalQuizzes,
                                topWeaknesses.length
                            ];
                            const value = values[idx];
                            const maxValue = 500;
                            const percentage = Math.min((value / maxValue) * 100, 100);
                            return (
                                <div key={label} className="flex items-center gap-4">
                                    <span className="text-sm text-blue-200 w-20">{label}</span>
                                    <div className="flex-1 bg-blue-700 rounded-full h-6 relative overflow-hidden">
                                        <div 
                                            className="h-full bg-teal-500 rounded-full transition-all"
                                            style={{ width: `${percentage}%` }}
                                        ></div>
                                    </div>
                                    <span className="text-sm text-white font-bold w-12 text-right">{value}</span>
                                </div>
                            );
                        })}
                    </div>
                    <div className="flex justify-between text-xs text-blue-300 mt-2 px-1">
                        <span>0</span>
                        <span>100</span>
                        <span>200</span>
                        <span>300</span>
                        <span>400</span>
                        <span>500</span>
                    </div>
                </div>
                
                {/* Quiz Performance Distribution */}
                <div className="bg-blue-800/50 rounded-lg p-4 mb-6">
                    <div className="flex items-center gap-2 mb-4">
                        <div className="w-1 h-6 bg-yellow-400 rounded"></div>
                        <h3 className="text-lg font-bold text-white">{T.quizPerf}</h3>
                    </div>
                    <div className="flex items-center justify-center gap-8">
                        <div className="text-center">
                            <div className="text-2xl font-bold text-yellow-400">{weakQuizzes}</div>
                            <div className="text-sm text-blue-200">{T.levels.weak}</div>
                        </div>
                        <div className="relative w-32 h-32">
                            <svg className="transform -rotate-90 w-32 h-32">
                                <circle
                                    cx="64"
                                    cy="64"
                                    r="56"
                                    stroke="currentColor"
                                    strokeWidth="12"
                                    fill="transparent"
                                    className="text-blue-700"
                                />
                                <circle
                                    cx="64"
                                    cy="64"
                                    r="56"
                                    stroke="currentColor"
                                    strokeWidth="12"
                                    fill="transparent"
                                    strokeDasharray={`${(weakQuizzes / totalQuizzes) * 352} 352`}
                                    className="text-red-500"
                                />
                                <circle
                                    cx="64"
                                    cy="64"
                                    r="56"
                                    stroke="currentColor"
                                    strokeWidth="12"
                                    fill="transparent"
                                    strokeDasharray={`${(fairQuizzes / totalQuizzes) * 352} 352`}
                                    strokeDashoffset={`-${(weakQuizzes / totalQuizzes) * 352}`}
                                    className="text-yellow-500"
                                />
                                <circle
                                    cx="64"
                                    cy="64"
                                    r="56"
                                    stroke="currentColor"
                                    strokeWidth="12"
                                    fill="transparent"
                                    strokeDasharray={`${(goodQuizzes / totalQuizzes) * 352} 352`}
                                    strokeDashoffset={`-${((weakQuizzes + fairQuizzes) / totalQuizzes) * 352}`}
                                    className="text-green-500"
                                />
                                <circle
                                    cx="64"
                                    cy="64"
                                    r="56"
                                    stroke="currentColor"
                                    strokeWidth="12"
                                    fill="transparent"
                                    strokeDasharray={`${(excellentQuizzes / totalQuizzes) * 352} 352`}
                                    strokeDashoffset={`-${((weakQuizzes + fairQuizzes + goodQuizzes) / totalQuizzes) * 352}`}
                                    className="text-blue-500"
                                />
                            </svg>
                        </div>
                        <div className="text-center">
                            <div className="text-2xl font-bold text-blue-400">{excellentQuizzes}</div>
                            <div className="text-sm text-blue-200">{T.levels.excellent}</div>
                        </div>
                    </div>
                    <div className="flex justify-center gap-6 mt-4 text-sm">
                        <div className="flex items-center gap-2">
                            <div className="w-3 h-3 rounded-full bg-red-500"></div>
                            <span className="text-blue-200">{weakQuizzes} {T.levels.weak}</span>
                        </div>
                        <div className="flex items-center gap-2">
                            <div className="w-3 h-3 rounded-full bg-yellow-500"></div>
                            <span className="text-blue-200">{fairQuizzes} {T.levels.fair}</span>
                        </div>
                        <div className="flex items-center gap-2">
                            <div className="w-3 h-3 rounded-full bg-green-500"></div>
                            <span className="text-blue-200">{goodQuizzes} {T.levels.good}</span>
                        </div>
                        <div className="flex items-center gap-2">
                            <div className="w-3 h-3 rounded-full bg-blue-500"></div>
                            <span className="text-blue-200">{excellentQuizzes} {T.levels.excellent}</span>
                        </div>
                    </div>
                </div>

                {/* Recent Quiz Trends */}
                <div className="bg-blue-800/50 rounded-lg p-4 mb-6">
                    <div className="flex items-center gap-2 mb-4">
                        <div className="w-1 h-6 bg-red-400 rounded"></div>
                        <h3 className="text-lg font-bold text-white">{T.trends}</h3>
                    </div>
                    <div className="h-48 flex items-end justify-between gap-2">
                        {recentQuizzes.map((quiz, idx) => {
                            const score = quiz.score;
                            const height = (score / maxQuizScore) * 100;
                            const quizPerformance = getPerformanceLevel(score / quiz.total_questions);
                            return (
                                <div key={idx} className="flex-1 flex flex-col items-center gap-2">
                                    <div className="relative w-full flex items-end justify-center" style={{ height: '120px' }}>
                                        <div 
                                            className={`w-full ${quizPerformance.bgColor} rounded-t transition-all`}
                                            style={{ height: `${Math.max(height, 5)}%` }}
                                        ></div>
                                    </div>
                                    <div className="text-xs text-blue-200">{quiz.score}/{quiz.total_questions}</div>
                                </div>
                            );
                        })}
                    </div>
                </div>

                {/* Weaknesses and Strengths */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
                    <div className="bg-blue-800/50 rounded-lg p-4 border-l-4 border-red-500">
                        <h4 className="text-lg font-bold text-white mb-3">{T.topWeak}</h4>
                        <div className="space-y-3">
                            {topWeaknesses.length > 0 ? (
                                topWeaknesses.map((item, index) => {
                                    const percentage = (item.count / maxWeaknessCount) * 100;
                                    return (
                                        <div key={index} className="space-y-1">
                                            <div className="flex justify-between text-sm">
                                                <span className="text-blue-200">{item.topic}</span>
                                                <span className="text-red-400 font-bold">{item.count}</span>
                                            </div>
                                            <div className="w-full bg-blue-700 rounded-full h-2">
                                                <div 
                                                    className="bg-red-500 h-2 rounded-full transition-all"
                                                    style={{ width: `${percentage}%` }}
                                                ></div>
                                            </div>
                                        </div>
                                    );
                                })
                            ) : (
                                <p className="text-blue-300 text-sm">{T.noWeak}</p>
                            )}
                        </div>
                    </div>
                    <div className="bg-blue-800/50 rounded-lg p-4 border-l-4 border-green-500">
                        <h4 className="text-lg font-bold text-white mb-3">{T.topStrong}</h4>
                        <div className="space-y-3">
                            {topStrengths.length > 0 ? (
                                topStrengths.map((item, index) => {
                                    const percentage = (item.count / maxStrengthCount) * 100;
                                    return (
                                        <div key={index} className="space-y-1">
                                            <div className="flex justify-between text-sm">
                                                <span className="text-blue-200">{item.topic}</span>
                                                <span className="text-green-400 font-bold">{item.count}</span>
                                            </div>
                                            <div className="w-full bg-blue-700 rounded-full h-2">
                                                <div 
                                                    className="bg-green-500 h-2 rounded-full transition-all"
                                                    style={{ width: `${percentage}%` }}
                                                ></div>
                                            </div>
                                        </div>
                                    );
                                })
                            ) : (
                                <p className="text-blue-300 text-sm">{T.noStrong}</p>
                            )}
                        </div>
                    </div>
                </div>
                
                {/* Recommendation */}
                <div className="p-4 bg-blue-800/70 border-l-4 border-teal-400 rounded-lg">
                    <h3 className="font-bold text-teal-300 mb-2">{T.recommendation}</h3>
                    <p className="text-blue-100">{recommendation}</p>
                </div>
            </div>
        );
    };

    // --- Local-only UI Modes ---
    // The subject tabs and the book list, in one place, so the same control shows on every screen
    // where the student's files are: the Tutor screen and the Chats screen.
    // Every string these two components show, in the three languages, in one place.
    const L3 = {
        ar: { all: 'الكل', myBooks: 'كتبي', noBooks: 'لا توجد كتب بعد. اضغط زر «ارفع ملف» أدناه لترفع أول كتاب.', noBooksPlain: 'لا توجد كتب بعد.', uploadFile: 'ارفع ملف', photoScan: 'صورة أو سكان للصفحة', noBooksTab: 'لا توجد كتب في هذا التبويب.', subject: 'المادة:', subjectGuess: 'المادة (خُمّنت من اسم الملف، يمكنك تغييرها):', newChat: '+ محادثة' },
        en: { all: 'All', myBooks: 'My books', noBooks: 'No books yet. Tap the "Upload a file" button below to add your first book.', noBooksPlain: 'No books yet.', uploadFile: 'Upload a file', photoScan: 'Photo or scan of a page', noBooksTab: 'No books in this tab.', subject: 'Subject:', subjectGuess: 'Subject (guessed from the file name, change it if wrong):', newChat: '+ New Chat' },
        es: { all: 'Todo', myBooks: 'Mis libros', noBooks: 'Aún no hay libros. Toca el botón "Subir un archivo" de abajo para añadir tu primer libro.', noBooksPlain: 'Aún no hay libros.', uploadFile: 'Subir un archivo', photoScan: 'Foto o escaneo de una página', noBooksTab: 'No hay libros en esta pestaña.', subject: 'Materia:', subjectGuess: 'Materia (deducida del nombre del archivo, cámbiala si no es correcta):', newChat: '+ Nuevo chat' },
    };
    const L = L3[lang] || L3.en;

    const CHAT_TR = {
        ar: { back: 'رجوع', newChat: 'محادثة جديدة', replaceFile: 'تغيير الملف', dropUpload: 'اسحب الملف هنا أو اضغط للرفع', photoScan: 'صورة أو سكان للصفحة', fastServer: 'سيرفر PDF سريع (اختياري)', emptyChat: 'ارفع مستندًا لتبدأ المحادثة مع سمير', placeholder: 'اكتب رسالتك...', uploadFirst: 'ارفع ملف للبدء...', rtl: true },
        en: { back: 'Back', newChat: 'New chat', replaceFile: 'Replace File', dropUpload: 'Drag & drop or click to upload', photoScan: 'Photo or scan of a page', fastServer: 'Fast PDF server (optional)', emptyChat: 'Upload a document to start chatting with Samir', placeholder: 'Type your message...', uploadFirst: 'Upload a file to begin...' },
        es: { back: 'Atrás', newChat: 'Nuevo chat', replaceFile: 'Cambiar archivo', dropUpload: 'Arrastra o haz clic para subir', photoScan: 'Foto o escaneo de una página', fastServer: 'Servidor PDF rápido (opcional)', emptyChat: 'Sube un documento para empezar a hablar con Samir', placeholder: 'Escribe tu mensaje...', uploadFirst: 'Sube un archivo para empezar...' },
    };
    const BooksPanel = ({ compact = false, withUpload = false }) => {
        const addFileRef = React.useRef(null);
        const addPhotoRef = React.useRef(null);
        const isAr = lang === 'ar';
        const [subjectTab, setSubjectTab] = useState('all');
        const tabIds = subjectTabsFor(threads);
        // A tab whose last book was deleted falls back to "all" so the list is never empty by surprise.
        const currentTab = subjectTab !== 'all' && tabIds.includes(subjectTab) ? subjectTab : 'all';
        const shown = currentTab === 'all'
            ? threads
            : threads.filter(t => (t.subject || guessSubject(t.fileName || t.title)) === currentTab);
        // The tab is the upload entry too: tapping a subject tab that has no books opens the picker.
        const openPicker = () => { const el = addFileRef.current; if (el) el.click(); };
        return (
            <div className={compact ? 'rounded-2xl p-3 mb-3' : ''} style={compact ? { background: 'rgba(255,255,255,0.05)' } : undefined}>
                <div className="flex items-center gap-1.5 mb-2">
                <div className="grid grid-cols-6 gap-1.5 flex-1" role="tablist">
                    {['all', ...tabIds].map((id, tabIdx) => {
                        const n = id === 'all' ? threads.length : threads.filter(t => (t.subject || guessSubject(t.fileName || t.title)) === id).length;
                        return (
                            <button key={id} role="tab" aria-selected={currentTab === id} onClick={() => { setSubjectTab(id); if (withUpload && id !== 'all' && n === 0) openPicker(); }}
                                style={currentTab === id
                                    ? { backgroundColor: '#fcd34d', color: '#0f172a', borderColor: '#fcd34d', boxShadow: '0 1px 2px rgba(0,0,0,0.25)' }
                                    : (compact
                                        ? { backgroundColor: 'rgba(252,211,77,0.10)', color: '#fcd34d', borderColor: '#fcd34d' }
                                        : { backgroundColor: '#fdf6e3', color: '#6b4e00', borderColor: '#c99a00' })}
                                className={`${tabIds.length === 4 ? (tabIdx >= 3 ? 'col-span-3' : 'col-span-2') : 'col-span-2'} px-2 py-2 text-xs font-bold rounded-full border-2 text-center leading-tight`}>
                                {id === 'all' ? L.all : subjectLabel(id, lang)} ({n})
                            </button>
                        );
                    })}
                </div>
                    {withUpload && (
                        <button type="button" onClick={() => addFileRef.current && addFileRef.current.click()}
                            aria-label={isAr ? 'ارفع ملف' : 'Upload a file'}
                            className="shrink-0 w-10 h-10 rounded-full border-2 font-extrabold text-xl flex items-center justify-center active:scale-95"
                            style={{ backgroundColor: '#fcd34d', color: '#0f172a', borderColor: '#fcd34d' }}>+</button>
                    )}
                </div>
                {withUpload && (
                    <div className="mb-2">
                        <button type="button" onClick={() => addPhotoRef.current && addPhotoRef.current.click()}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border-2 text-xs font-bold"
                            style={{ backgroundColor: 'rgba(252,211,77,0.10)', color: '#fcd34d', borderColor: 'rgba(252,211,77,0.55)' }}>
                            📷 {L.photoScan}
                        </button>
                        {/* Documents only, so Android opens the Files picker rather than the camera */}
                        <input ref={addFileRef} type="file" accept=".pdf,application/pdf,.txt,text/plain,.md,.markdown,text/markdown,.csv,text/csv" className="hidden"
                            onChange={(e) => { handleChatFileUpload && handleChatFileUpload(e); setMode('tutor'); }} />
                        <input ref={addPhotoRef} type="file" accept="image/*" className="hidden"
                            onChange={(e) => { handleChatFileUpload && handleChatFileUpload(e); setMode('tutor'); }} />
                    </div>
                )}
                {withUpload && shown.length === 0 && (
                    <button type="button" onClick={openPicker}
                        className="w-full mb-2 rounded-2xl py-3.5 font-extrabold text-sm active:scale-95 flex items-center justify-center gap-2"
                        style={{ backgroundColor: '#fcd34d', color: '#0f172a', border: '2px solid #fcd34d', boxShadow: '0 2px 8px rgba(0,0,0,0.25)' }}>
                        ⬆️ {L.uploadFile}
                    </button>
                )}
                <div tabIndex={0} role="group" aria-label={L.myBooks || (isAr ? 'كتبي' : 'My books')} className={`space-y-2 ${compact ? 'max-h-56 overflow-y-auto' : 'overflow-y-auto'}`}>
                    {threads.length===0 && <p className="text-sm" style={{color:'#d1d5db'}}>{withUpload ? L.noBooks : L.noBooksPlain}</p>}
                    {shown.map(t => (
                        <div key={t.id} style={activeThreadId===t.id ? { backgroundColor: '#eef2ff', borderColor: '#6366f1' } : { backgroundColor: '#ffffff', borderColor: '#e5e7eb' }} className="p-2 rounded border">
                            <button onClick={()=>{ setActiveThreadId(t.id); setMode('tutor'); }} className="w-full text-left">
                                <div className="text-sm font-medium" style={{ color: '#111827' }}>{t.title}</div>
                                <div className="text-xs" style={{ color: '#4b5563' }}>{t.fileName}</div>
                            </button>
                            <div className="mt-1 flex items-center gap-1">
                                <span className="text-[11px]" style={{color:'#6b7280'}}>{L.subject}</span>
                                <select
                                    value={t.subject || guessSubject(t.fileName || t.title)}
                                    onChange={(e) => setThreadSubject(t.id, e.target.value)}
                                    aria-label={isAr ? 'مادة الكتاب' : 'Book subject'}
                                    className="text-[11px] border rounded px-1 py-0.5 bg-white text-gray-700">
                                    {SUBJECTS.map(s => <option key={s.id} value={s.id}>{isAr ? s.ar : s.en}</option>)}
                                </select>
                            </div>
                        </div>
                    ))}
                    {threads.length > 0 && shown.length === 0 && <p className="text-sm" style={{color:'#d1d5db'}}>{L.noBooksTab}</p>}
                </div>
            </div>
        );
    };

    // Shown right after a file is added: the guessed subject, one tap to change it.
    const SubjectPicker = () => {
        const name = fileContent?.name || pickedName;
        if (!name) return null;
        const isAr = lang === 'ar';
        const chosen = currentSubject || guessSubject(name);
        return (
            <div className="rounded-2xl p-3" style={{ background: 'rgba(255,255,255,0.06)' }}>
                <div className="text-xs mb-2" style={{ color: '#d1d5db' }}>{L.subjectGuess}</div>
                <div className="flex flex-wrap gap-1">
                    {SUBJECTS.map(sub => (
                        <button key={sub.id} type="button" onClick={() => {
                            setCurrentSubject(sub.id);
                            const t = (threads || []).find(x => x.id === activeThreadId);
                            const nm = fileContent?.name || name;
                            if (t && (t.fileName === nm || t.title?.includes(nm))) setThreadSubject(t.id, sub.id);
                        }}
                            style={chosen === sub.id ? { backgroundColor: '#4f46e5', color: '#ffffff', borderColor: '#4f46e5' } : { backgroundColor: '#ffffff', color: '#4b5563', borderColor: '#d1d5db' }}
                            className="px-3 py-1 text-xs rounded-full border">
                            {subjectLabel(sub.id, lang)}
                        </button>
                    ))}
                </div>
            </div>
        );
    };

    const ChatsMode = () => {
        const active = threads.find(t => t.id === activeThreadId) || null;
        const [msg, setMsg] = useState('');
        const isAr = lang === 'ar';
        return (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 h-full">
                <div className="bg-white rounded-xl shadow p-3 md:col-span-1 flex flex-col">
                    <div className="flex items-center justify-between mb-2">
                        <h2 className="font-bold text-gray-700">{L.myBooks}</h2>
                        <button onClick={addNewChatForCurrentFile} className="px-3 py-1 bg-blue-600 text-white rounded shadow-md">{L.newChat}</button>
                    </div>
                    <BooksPanel />
                </div>
                <div className="bg-white rounded-xl shadow p-3 md:col-span-2 flex flex-col">
                    {!active ? (
                        <div className="text-gray-500 m-auto">Select or create a chat.</div>
                    ) : (
                        <>
                            <div className="font-semibold text-gray-700 mb-2">{active.title}</div>
                            <div className="flex-1 overflow-y-auto space-y-2 border rounded p-2 bg-gray-50">
                                {active.messages.map((m, i) => (
                                    <div key={i} className={`flex ${m.role==='user'?'justify-end':'justify-start'}`}>
                                        <div className={`px-3 py-2 rounded ${m.role==='user'?'bg-blue-600 text-white':'bg-white border'}`}>{m.text}</div>
                                    </div>
                                ))}
                            </div>
                            <form onSubmit={(e)=>{e.preventDefault(); if(!msg.trim()) return; appendMessageToThread(active.id,'user',msg); setMsg('');}} className="mt-2 flex gap-2">
                                <input className="flex-1 p-2 border rounded" value={msg} onChange={e=>setMsg(e.target.value)} placeholder="Type a message..." />
                                <button type="submit" className="px-4 py-2 bg-indigo-600 text-white rounded">Send</button>
                            </form>
                        </>
                    )}
                </div>
            </div>
        );
    };

    const ScheduleMode = () => {
        const fileInputRef = useRef(null);
        const [importName, setImportName] = useState('');
        const [subject, setSubject] = useState('');
        const [task, setTask] = useState('');
        const [start, setStart] = useState('');
        const [end, setEnd] = useState('');
        const [ocrLoading, setOcrLoading] = useState(false);
        const items = scheduleDays[selectedDate] || [];
        const L = SCHED_TEXT[lang] || SCHED_TEXT.en;
        const makeAlarm = (label, timeStr) => {
            if (!timeStr) return;
            const ts = new Date(`${selectedDate}T${timeStr}:00`).getTime();
            scheduleAlarm(selectedDate, 'alarm', ts, label);
        };
        const weekdayAbbrev = (dateStr) => ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][new Date(dateStr).getDay()];
        const parseTime = (str) => {
            const m = str.match(/(\d{1,2})[:\.](\d{2})/);
            if (!m) return '';
            const hh = String(Math.max(0, Math.min(23, parseInt(m[1],10)))).padStart(2,'0');
            const mm = String(Math.max(0, Math.min(59, parseInt(m[2],10)))).padStart(2,'0');
            return `${hh}:${mm}`;
        };
        const parseHhMmToMinutes = (hhmm) => {
            const [h,m] = (hhmm||'').split(':').map(n=>parseInt(n||'0',10));
            return (isNaN(h)?0:h)*60 + (isNaN(m)?0:m);
        };
        const minutesToHhMm = (mins) => {
            const h = Math.floor(mins/60)%24; const m = mins%60;
            return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}`;
        };
        const importFromImage = async (file) => {
            if (!file) return;
            setOcrLoading(true);
            setError('');
            try {
                const { data: { text } } = await Tesseract.recognize(file, 'eng', { logger:()=>{} });
                const lines = text.split(/\r?\n/).map(l=>l.trim()).filter(Boolean);
                const todayAbbrev = weekdayAbbrev(selectedDate);
                const dayTokens = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
                for (const line of lines) {
                    // Heuristic: look for time and subject in same line
                    const timeMatches = line.match(/(\d{1,2}[:\.]\d{2})\s*-?\s*(\d{1,2}[:\.]\d{2})?/);
                    if (!timeMatches) continue;
                    const startT = parseTime(timeMatches[1]||'');
                    const endT = parseTime(timeMatches[2]||'');
                    let remaining = line.replace(timeMatches[0], '').trim();
                    // Check if line mentions specific days, otherwise assume applies to selected day
                    const mentionedDays = dayTokens.filter(d => new RegExp(`\\b${d}\\b`, 'i').test(line));
                    if (mentionedDays.length>0 && !mentionedDays.includes(todayAbbrev)) continue;
                    // Subject/task split heuristic
                    const parts = remaining.split(/\s{2,}|\t|\s-\s/).filter(Boolean);
                    const subj = parts[0] || L.fallbackSubject;
                    const tsk = parts[1] || L.fallbackTask;
                    addScheduleItem(selectedDate, { subject: subj, task: tsk, start: startT, end: endT });
                }
                setSuccessMessage(L.importedOk);
                setTimeout(()=>setSuccessMessage(''), 3000);
            } catch (e) {
                console.error('OCR import failed:', e);
                setError(L.importFail);
            } finally {
                setOcrLoading(false);
            }
        };
        const generateAuto = () => {
            setError('');
            const startM = parseHhMmToMinutes(prefs.schoolEnd || '16:00');
            const endM = parseHhMmToMinutes(prefs.sleep || '22:00');
            if (endM - startM < 30) { setError(L.windowFail); return; }
            const plan = [
                { subject: L.plan[0][0], task: L.plan[0][1], dur: 20 },
                { subject: L.plan[1][0], task: L.plan[1][1], dur: 60 },
                { subject: L.plan[2][0], task: L.plan[2][1], dur: 45 },
                { subject: L.plan[3][0], task: L.plan[3][1], dur: 30 },
                { subject: L.plan[4][0], task: L.plan[4][1], dur: 30 },
            ];
            let cursor = startM;
            const itemsToAdd = [];
            let idx = 0;
            while (cursor < endM - 15) {
                const block = plan[idx % plan.length];
                const bStart = minutesToHhMm(cursor);
                const next = cursor + block.dur;
                const bEnd = minutesToHhMm(Math.min(next, endM));
                itemsToAdd.push({ subject: block.subject, task: block.task, start: bStart, end: bEnd });
                cursor = next + 10; // add small break
                idx++;
            }
            setScheduleDays(prev => ({ ...prev, [selectedDate]: [] }));
            for (const it of itemsToAdd) addScheduleItem(selectedDate, it);
            setSuccessMessage(L.planGenerated); setTimeout(()=>setSuccessMessage(''),2000);
        };
        return (
            <div className="space-y-4">
                <div className="flex flex-wrap gap-3 items-end">
                    <div>
                        <label className="block text-sm">{L.date}</label>
                        <input type="date" className="border p-2 rounded" value={selectedDate} onChange={e=>setSelectedDate(e.target.value)} />
                    </div>
                    <div>
                        <input ref={fileInputRef} type="file" accept="image/*" onChange={(e)=>{ setImportName(e.target.files?.[0]?.name || ''); importFromImage(e.target.files?.[0]); }} className="hidden" />
                        <div className="flex items-center gap-2">
                            <button type="button" onClick={()=>fileInputRef.current?.click()} disabled={ocrLoading} className="px-4 py-2 rounded border" style={{ borderColor: '#94a3b8', color: '#e2e8f0' }}>{ocrLoading ? L.importing : L.importPhoto}</button>
                            {importName && <span className="text-xs max-w-[10rem] truncate" style={{ color: '#cbd5e1' }} dir="ltr">{importName}</span>}
                        </div>
                    </div>
                    <div className="flex items-end gap-2">
                        <div>
                            <label className="block text-sm">{L.schoolEnds}</label>
                            <input type="time" className="border p-2 rounded" value={prefs.schoolEnd} onChange={e=>setPrefs(p=>({...p, schoolEnd: e.target.value}))} />
                        </div>
                        <div>
                            <label className="block text-sm">{L.sleepAt}</label>
                            <input type="time" className="border p-2 rounded" value={prefs.sleep} onChange={e=>setPrefs(p=>({...p, sleep: e.target.value}))} />
                        </div>
                        <button onClick={generateAuto} className="px-4 py-2 bg-indigo-600 text-white rounded"  style={{ backgroundColor: '#4f46e5', color: '#ffffff' }}>{L.generatePlan}</button>
                    </div>
                    <div>
                        <label className="block text-sm">{L.subject}</label>
                        <input className="border p-2 rounded" value={subject} onChange={e=>setSubject(e.target.value)} />
                    </div>
                    <div>
                        <label className="block text-sm">{L.task}</label>
                        <input className="border p-2 rounded" value={task} onChange={e=>setTask(e.target.value)} placeholder={L.taskPlaceholder} />
                    </div>
                    <div>
                        <label className="block text-sm">{L.start}</label>
                        <input type="time" className="border p-2 rounded" value={start} onChange={e=>setStart(e.target.value)} />
                    </div>
                    <div>
                        <label className="block text-sm">{L.end}</label>
                        <input type="time" className="border p-2 rounded" value={end} onChange={e=>setEnd(e.target.value)} />
                    </div>
                    <button onClick={()=>{ if(!subject||!task) return; addScheduleItem(selectedDate,{subject,task,start,end}); requestNotify(); makeAlarm(L.alarmStart(subject), start); makeAlarm(L.alarmFinish(subject), end); setSubject(''); setTask(''); setStart(''); setEnd(''); }} className="px-4 py-2 bg-green-600 text-white rounded"  style={{ backgroundColor: '#16a34a', color: '#ffffff' }}>{L.add}</button>
                </div>
                <div className="bg-white rounded-xl shadow p-3"  style={{ color: '#111827' }}>
                    <h3 className="font-bold mb-2"  style={{ color: '#111827' }}>{L.checklist(selectedDate)}</h3>
                    {ocrLoading && <p className="text-sm text-indigo-600">{L.importing}</p>}
                    {items.length===0 && <p className="text-sm text-gray-500">{L.noItems}</p>}
                    <ul className="space-y-2">
                        {items.map(i=> (
                            <li key={i.id} className="flex items-center gap-2">
                                <input type="checkbox" checked={i.done} onChange={()=>toggleScheduleDone(selectedDate,i.id)} />
                                <span className={`${i.done?'line-through text-gray-400':''}`}>{i.subject} — {i.task} {i.start&&`(${i.start}-${i.end||''})`}</span>
                                <button onClick={()=>removeScheduleItem(selectedDate,i.id)} className="ml-auto text-red-600 text-sm">{L.remove}</button>
                            </li>
                        ))}
                    </ul>
                </div>
                <div className="bg-white rounded-xl shadow p-3"  style={{ color: '#111827' }}>
                    <h3 className="font-bold mb-2"  style={{ color: '#111827' }}>{L.dailyReport}</h3>
                    <button onClick={()=>{
                        const done = items.filter(i=>i.done).length; const total = items.length; const report = L.reportText(selectedDate, done, total, items.map(i=>`${i.subject}-${i.task}[${i.done?L.doneWord:L.pendingWord}]`).join(', '));
                        navigator.clipboard?.writeText(report);
                        setSuccessMessage(L.reportCopied); setTimeout(()=>setSuccessMessage(''),3000);
                    }} className="px-4 py-2 bg-indigo-600 text-white rounded"  style={{ backgroundColor: '#4f46e5', color: '#ffffff' }}>{L.copyReport}</button>
                </div>
            </div>
        );
    };

    const GroupsMode = () => {
        const G = GROUPS_TEXT[lang] || GROUPS_TEXT.en;
        const [name, setName] = useState('');
        const [grade, setGrade] = useState('');
        const [memberName, setMemberName] = useState(profile?.name || 'Me');
        const g = groups.find(x=>x.id===activeGroupId) || null;
        const [msg, setMsg] = useState('');
        return (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 h-full">
                <div className="bg-white rounded-xl shadow p-3 md:col-span-1 space-y-3"  style={{ color: '#111827' }}>
                    <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded p-2">{G.planned}</div>
                    <div className="text-xs text-amber-900 bg-amber-50/70 border border-amber-200 rounded p-2">{G.localOnly}</div>
                    <div className="space-y-2">
                        <input className="w-full border p-2 rounded" placeholder={G.groupName} value={name} onChange={e=>setName(e.target.value)} />
                        <input className="w-full border p-2 rounded" placeholder={G.gradeSubject} value={grade} onChange={e=>setGrade(e.target.value)} />
                        <button type="button" onClick={()=>{ const trimmed = name.trim(); if(!trimmed) { setError(G.enterName); setTimeout(()=>setError(''),2000); return; } createGroup(trimmed, grade.trim()); setName(''); setSuccessMessage(G.created); setTimeout(()=>setSuccessMessage(''),2000); }} className="w-full px-3 py-2 bg-indigo-600 text-white rounded"  style={{ backgroundColor: '#4f46e5', color: '#ffffff' }}>{G.create}</button>
                    </div>
                    <div className="overflow-y-auto space-y-2">
                        {groups.length===0 && <div className="text-sm text-gray-500">{G.none}</div>}
                        {groups.map(gr=> (
                            <button key={gr.id} onClick={()=>setActiveGroupId(gr.id)} className={`w-full text-left p-2 rounded border ${activeGroupId===gr.id? 'border-indigo-400 bg-indigo-50':'border-gray-200'}`}>
                                <div className="text-sm font-medium">{gr.name}</div>
                                <div className="text-xs text-gray-500">{gr.grade} • {gr.members.length}/5</div>
                            </button>
                        ))}
                    </div>
                </div>
                <div className="bg-white rounded-xl shadow p-3 md:col-span-2 flex flex-col"  style={{ color: '#111827' }}>
                    {!g ? (
                        <div className="text-gray-500 m-auto">{G.selectOrCreate}</div>
                    ) : (
                        <>
                            <div className="flex items-center gap-2 mb-2">
                                <div className="font-semibold text-gray-700">{g.name}</div>
                                <button onClick={()=>joinGroup(g.id, memberName)} className="ml-auto px-3 py-1 bg-green-600 text-white rounded"  style={{ backgroundColor: '#16a34a', color: '#ffffff' }}>{G.join}</button>
                            </div>
                            <div className="text-xs text-gray-500 mb-2">{G.members(g.members.join(', ') || G.nobody)}</div>
                            <div className="flex-1 overflow-y-auto space-y-2 border rounded p-2 bg-gray-50">
                                {g.messages.map((m,i)=>(
                                    <div key={i} className="text-sm"><span className="font-semibold">{m.author}:</span> {m.text}</div>
                                ))}
                            </div>
                            <form onSubmit={(e)=>{e.preventDefault(); if(!msg.trim()) return; if(!g.members.includes(memberName)) joinGroup(g.id, memberName); sendGroupMessage(g.id, memberName, msg); setMsg('');}} className="mt-2 flex gap-2">
                                <input className="flex-1 p-2 border rounded" value={msg} onChange={e=>setMsg(e.target.value)} placeholder={G.message} />
                                <button type="submit" className="px-4 py-2 bg-indigo-600 text-white rounded"  style={{ backgroundColor: '#4f46e5', color: '#ffffff' }}>{G.send}</button>
                            </form>
                        </>
                    )}
                </div>
            </div>
        );
    };

    const CommunityMode = () => {
        const C = COMM_TEXT[lang] || COMM_TEXT.en;
        const [title, setTitle] = useState('');
        const [body, setBody] = useState('');
        const [announce, setAnnounce] = useState(false);
        return (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-white rounded-xl shadow p-3 space-y-2"  style={{ color: '#111827' }}>
                    <h3 className="font-bold"  style={{ color: '#111827' }}>{announce ? C.newAnnouncement : C.newPost}</h3>
                    <input className="w-full border p-2 rounded" placeholder={C.title} value={title} onChange={e=>setTitle(e.target.value)} />
                    <textarea className="w-full border p-2 rounded" rows={5} placeholder={C.write} value={body} onChange={e=>setBody(e.target.value)} />
                    <label className="text-sm inline-flex items-center gap-2"><input type="checkbox" checked={announce} onChange={e=>setAnnounce(e.target.checked)} /> {C.announcement}</label>
                    <button onClick={()=>{ if(!title||!body) return; addPost(title, body, profile?.name||'Agent', announce); setTitle(''); setBody(''); setAnnounce(false); }} className="px-4 py-2 bg-indigo-600 text-white rounded"  style={{ backgroundColor: '#4f46e5', color: '#ffffff' }}>{C.publish}</button>
                </div>
                <div className="md:col-span-2 space-y-3">
                    {posts.length===0 && <div className="bg-white rounded-xl shadow p-3 text-sm text-gray-500">{C.noPosts}</div>}
                    {posts.map(p=> (
                        <div key={p.id} className={`bg-white rounded-xl shadow p-3 border-l-4 ${p.isAnnouncement?'border-indigo-500':'border-gray-200'}`}  style={{ color: '#111827' }}>
                            <div className="font-semibold">{p.title}</div>
                            <div className="text-xs text-gray-500 mb-1">{C.by(p.author, new Date(p.ts).toLocaleString())}</div>
                            <div className="text-sm whitespace-pre-wrap">{p.body}</div>
                        </div>
                    ))}
                </div>
            </div>
        );
    };




    // Delete this student's chat history: server rows, saved answers, and chats kept on this device.
    const deleteMyChatHistory = async () => {
        let ok = true;
        const isGuestId = !userId || (typeof userId === 'string' && userId.startsWith('guest-'));
        if (!isGuestId) {
            for (const table of ['messages', 'query_cache']) {
                const { error } = await supabase.from(table).delete().eq('user_id', userId);
                if (error) { console.warn('delete failed', table, error.message); ok = false; }
            }
        }
        if (ok) {
            try {
                Object.keys(localStorage).filter((k) => k.startsWith('samir_history_') || k === 'samir_threads' || k === 'samir_active_thread')
                    .forEach((k) => localStorage.removeItem(k));
            } catch (_) { /* ignore */ }
            setChatHistory([]);
            setThreads([]);
        }
        return ok;
    };

    // The book's real page count. Counting the markers double-counts a page whose text appears
    // twice (page 1 is also written by the page loop), which made a 2-page file report "2 of 3
    // pages" and claim it was still being read. It lives here, at the component's own scope: it
    // used to sit inside the message handler, so the Detective's book loader threw a
    // ReferenceError every time and never reported pages ready.
    function pageCountOf(txt) {
        return new Set(((txt || '').match(/--- Page (\d+)/g) || [])
            .map((m) => parseInt(m.replace(/\D/g, ''), 10))).size;
    }

    // Detective builds its puzzles from the book the student has open: the same page text the
    // tutor is allowed to trust, so every quote and every page number in a case is real.
    const loadDetectiveBook = useCallback(async () => {
        const name = fileContent?.name || '';
        const fallback = String(fileContent?.text || '');
        if (!fileContent) return { text: '', name: '', read: 0, total: 0 };
        const total = BOOK_TOTAL_PAGES || pageCountOf(fallback);
        let trusted = '';
        try {
            if (fileContent.pdfId) trusted = await rebuildTrustedBookText(fileContent.pdfId, total, isSuspect);
        } catch (_) { trusted = ''; }
        const trustedBody = String(trusted || '').replace(/--- Page \d+[^-]*---/g, '').trim();
        const text = trustedBody.length > 300 ? trusted : fallback;
        let read = 0;
        let totalPages = total || 0;
        try {
            if (fileContent.pdfId) {
                const cov = await getCoverage(fileContent.pdfId, total || 1);
                read = cov.read || 0;
                totalPages = cov.total || totalPages;
            }
        } catch (_) { /* coverage is a nicety; a case still builds from the page text */ }
        return { text, name, read, total: totalPages };
    }, [fileContent]);

    const renderModeContent = () => {
        switch (mode) {
            case 'refund':
                return <Refund setMode={setMode} />;
            case 'terms':
                return <Terms setMode={setMode} />;
            case 'pricing':
                return <Pricing accountType={accountType} setMode={setMode}  lang={lang} />;
            case 'account':
                return <Account lang={lang} signedIn={!!userId && !String(userId).startsWith('guest-')} email={accountEmail} accountType={accountType} typeChosen={typeChosen} onTypeSaved={(t) => { setAccountType(t); setTypeChosen(true); }} onDone={() => { refreshCoins(); setMode('home'); }} />;
            case 'exam':
                return <Exam lang={lang} accountType={accountType} setMode={setMode} />;
            case 'privacy':
                return <Privacy lang={lang} onOpenTerms={() => setMode('terms')} onDelete={deleteMyChatHistory} isGuest={!userId || String(userId).startsWith('guest-')} />;
            case 'home':
                return <Home lang={lang} userId={userId} setMode={setMode} coins={samirCoins} name={profile?.name} onFile={handleChatFileUpload} booksPanel={<div className="mb-3"><BooksPanel compact withUpload /></div>} />;
            case 'study':
                return <Study lang={lang} lessonText={fileContent?.text || ''} lessonName={fileContent?.name || ''} pdfId={fileContent?.pdfId || ''} setMode={setMode} addCoins={addCoins} />;
            case 'tutor':
                return <ChatInterface 
                    chatTitle="Tutor Mode: Factual Explanations" 
                    detectiveMode={false}
                    chatContainerRef={chatContainerRef}
                    fileContent={fileContent}
                    handleChatFileUpload={handleChatFileUpload}
                    uploadFile={uploadFile}
                    isLoading={isLoading}
                    isChatLoaded={isChatLoaded}
                    chatHistory={chatHistory}
                    profile={profile}
                    handleSendMessage={handleSendMessage}
                    chatInputRef={chatInputRef}
                    input={input}
                    setInput={setInput}
                    chatEndRef={chatEndRef}
                    lang={lang}
                    onBack={() => setMode('home')}
                    onNewChat={createNewChat}
                    booksPanel={<BooksPanel compact />}
                    subjectPicker={(fileContent || pickedName) ? <SubjectPicker /> : null}
                    tr={CHAT_TR[lang] || CHAT_TR.en}
                />;
            case 'detective':
                return <Detective
                    lang={lang}
                    fileContent={fileContent}
                    loadBook={loadDetectiveBook}
                    onUpload={handleChatFileUpload}
                    onOpenBook={() => setMode('home')}
                    addCoins={addCoins}
                />;
            case 'quiz':
                return <QuizInterface />;
            case 'tracker':
                return <TrackerMode />;
            case 'chats':
                return <ChatsMode />;
            case 'schedule':
                return <ScheduleMode />;
            case 'groups':
                return <GroupsMode />;
            case 'community':
                return <CommunityMode />;
            case 'about':
                return <AboutMode lang={lang} />;
            default:
                return <ChatInterface 
                    chatTitle="Tutor Mode: Factual Explanations" 
                    detectiveMode={false}
                    chatContainerRef={chatContainerRef}
                    fileContent={fileContent}
                    handleChatFileUpload={handleChatFileUpload}
                    uploadFile={uploadFile}
                    isLoading={isLoading}
                    isChatLoaded={isChatLoaded}
                    chatHistory={chatHistory}
                    profile={profile}
                    handleSendMessage={handleSendMessage}
                    chatInputRef={chatInputRef}
                    input={input}
                    setInput={setInput}
                    chatEndRef={chatEndRef}
                    lang={lang}
                    onBack={() => setMode('home')}
                    onNewChat={createNewChat}
                    booksPanel={<BooksPanel compact />}
                    subjectPicker={(fileContent || pickedName) ? <SubjectPicker /> : null}
                    tr={CHAT_TR[lang] || CHAT_TR.en}
                />;
        }
    };


    // --- Main Render Logic ---

    // App is always ready now - no blocking checks
    
    // Optional: Show auth screen if user wants to sign in (but don't block)
    // Uncomment below to require authentication:
    /*
    if (isAuthReady && !userId) {
        return (
            <div className="min-h-screen">
                <AuthScreen setIsAuthReady={setIsAuthReady} setLoading={setLoading} setUserId={setUserId} />
            </div>
        );
    }
    */
    
    // Profile editor is optional - don't block the app
    // User can set profile later if they want


    // 3. Main Application Interface
    return (
        <div className="min-h-screen flex flex-col bg-[#071a24] text-white font-['Cairo',sans-serif] selection:bg-purple-500/30 relative overflow-x-clip" style={{ flexDirection: 'column' }}>
            {/* --- Global Status Messages --- */}
            
            {upl && (
                <div className="fixed bottom-24 inset-x-3 z-[60] mx-auto max-w-md rounded-2xl border border-amber-300/50 bg-[#0b2533] p-4 shadow-2xl" role="status" aria-live="polite" dir={isRTL ? 'rtl' : 'ltr'}>
                    <div className="flex items-center justify-between gap-3 text-sm text-white">
                        <span className="font-bold truncate">{upl.name || (lang === 'ar' ? 'الملف' : 'File')}</span>
                        <span className="text-amber-300 font-bold">{upl.pct}%</span>
                    </div>
                    <div className="mt-2 h-3 w-full overflow-hidden rounded-full bg-white/15">
                        <div className="h-full rounded-full bg-amber-300 transition-all duration-300" style={{ width: `${upl.pct}%` }} />
                    </div>
                    <p className="mt-2 text-sm text-white/85">{upl.label?.[lang] || upl.label?.en}</p>
                    {upl.pct < 100 && <p className="mt-1 text-xs text-white/55">{lang === 'ar' ? 'لا تغلقي الصفحة. قد تستغرق الملفات الطويلة دقائق.' : 'Please keep this page open. Long files can take a few minutes.'}</p>}
                </div>
            )}

            {(error || successMessage) && (
                <div className="fixed left-3 right-3 bottom-24 md:bottom-6 md:left-1/2 md:right-auto md:-translate-x-1/2 md:max-w-md z-50 pointer-events-none flex flex-col gap-2 items-center">
                    {error && (
                        <div className="pointer-events-auto w-full text-sm bg-red-100 border border-red-300 text-red-800 pl-3 pr-2 py-2 rounded-xl shadow-lg flex items-start gap-2" role="alert">
                            <span className="flex-1 leading-snug" style={{ maxHeight: '4.5rem', overflowY: 'auto' }}>{String(error).replace(/^❌\s*/, '')}</span>
                            {retryFile && (
                                <button
                                    type="button"
                                    onClick={() => { const f = retryFile; setRetryFile(null); setError(''); handleChatFileUpload({ target: { files: [f] } }); }}
                                    className="shrink-0 rounded-lg bg-red-700 px-2.5 py-1 text-xs font-bold text-white"
                                >{lang === 'ar' ? 'أعيدي المحاولة' : 'Try again'}</button>
                            )}
                            <button type="button" onClick={() => { setError(''); setRetryFile(null); }} className="text-red-700 text-lg leading-none px-2" aria-label="Close">×</button>
                        </div>
                    )}
                    {successMessage && (
                        <div className="pointer-events-auto w-full text-sm bg-green-100 border border-green-300 text-green-800 px-3 py-2 rounded-xl shadow-lg leading-snug">{successMessage}</div>
                    )}
                </div>
            )}
            
            {readingBooks.length > 0 && (
                <div className="fixed left-3 bottom-24 md:bottom-6 z-40 max-w-xs text-xs bg-white/95 border border-amber-300 rounded-xl shadow-lg p-3 space-y-1">
                    <p className="font-semibold text-amber-800">{lang === 'ar' ? 'كتب قيد القراءة في الخلفية' : 'Books still being read'}</p>
                    {readingBooks.map(b => (
                        <p key={b.pdfId} className="text-gray-700 leading-snug">
                            <span className="block truncate" title={b.name}>{b.name}</span>
                            <span className="text-amber-700">
                                {b.failed
                                    ? (lang === 'ar' ? 'توقفت القراءة، وسنحاول مرة أخرى' : 'Reading stopped, will retry')
                                    : b.finished
                                        ? (lang === 'ar' ? `تمّت قراءة ${b.total} صفحة` : `Finished reading ${b.total} pages`)
                                        : (lang === 'ar'
                                            ? `قرأت ${Math.max(0, (b.done || 0) + 20)} صفحة من ${b.total}، ويُقرأ باقي الكتاب`
                                            : `Read ${Math.max(0, (b.done || 0) + 20)} of ${b.total} pages, still reading`)}
                            </span>
                        </p>
                    ))}
                </div>
            )}

            <ProfileEditorModal 
                show={showProfileEditor}
                tempProfile={tempProfile}
                setTempProfile={setTempProfile}
                handleSaveProfile={handleSaveProfileClick}
                setShowProfileEditor={setShowProfileEditor}
                profile={profile}
                isLoading={loading}
                localError={profileEditorError}
            />

            {/* --- Header --- */}
            <header className="order-1 sticky top-0 z-[9999] w-full samir-header">
                <div className="max-w-7xl mx-auto px-3 md:px-6 h-14 md:h-16 flex items-center justify-between gap-2">
                    <button type="button" onClick={() => setMode('home')} className="flex items-center gap-1.5 min-w-0 flex-shrink">
                        <img src="/samir-avatar.jpg" alt="" className="w-8 h-8 sm:w-9 sm:h-9 rounded-full object-cover border-2 border-amber-300/70 flex-shrink-0" />
                        <span className="text-base sm:text-lg font-extrabold tracking-wide text-white whitespace-nowrap">{lang === 'ar' ? 'سمير' : 'Samir'}</span>
                    </button>
                    <nav className="hidden md:flex items-center gap-4 text-sm">
                        {NAV_SHOWN.map(item => (
                            <button type="button" key={item.key} onClick={() => setMode(item.key)}
                                className={mode === item.key ? 'text-amber-300 font-bold' : 'text-white/70 hover:text-white'}>{item.label}</button>
                        ))}
                    </nav>
                    <div className="flex items-center gap-1 sm:gap-2 flex-shrink-0">
                        <select value={lang} onChange={(e) => setLang(e.target.value)} aria-label="Language" title="Language"
                            className="rounded-lg h-8 sm:h-9 px-1 text-[11px] sm:text-xs font-bold bg-white/10 text-white border border-white/20 max-w-[86px] sm:max-w-none">
                            <option value="ar" className="bg-slate-900">العربية</option>
                            <option value="en" className="bg-slate-900">English</option>
                            <option value="es" className="bg-slate-900">Español</option>
                        </select>
                        <span className="samir-chip text-[11px] px-1.5"><span className="hidden sm:inline">🪙 </span>{samirCoins}</span>
                        {JUDGE_DEMO_ENABLED && <JudgeDemoEntryLink lang={lang} />}
                        <a href="https://t.me/Samir_Tutor_AIbot" target="_blank" rel="noreferrer"
                            aria-label={lang === 'ar' ? 'بوت سمير على تليجرام' : lang === 'es' ? 'Bot de Samir en Telegram' : 'Samir bot on Telegram'}
                            title={lang === 'ar' ? 'بوت سمير على تليجرام' : lang === 'es' ? 'Bot de Samir en Telegram' : 'Samir bot on Telegram'}
                            className="samir-icon-btn flex items-center justify-center flex-shrink-0">
                            <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true" focusable="false"><path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z"/></svg>
                        </a>
                        {(!userId || String(userId).startsWith('guest-')) ? (
                            <button type="button" onClick={() => setMode('account')} className="samir-btn-gold rounded-xl px-3 h-9 text-xs font-bold whitespace-nowrap" aria-label={lang === 'ar' ? 'تسجيل الدخول / إنشاء حساب' : lang === 'es' ? 'Entrar / Crear cuenta' : 'Sign in / Sign up'}>
                                {lang === 'ar' ? 'دخول / تسجيل' : lang === 'es' ? 'Entrar' : 'Sign in'}
                            </button>
                        ) : (
                            <div className="relative">
                                <button type="button" aria-label={lang === 'ar' ? 'حسابي' : 'My account'} aria-haspopup="menu" aria-expanded={userMenuOpen} onClick={() => setUserMenuOpen(o => !o)}
                                    className="w-9 h-9 rounded-full font-extrabold text-sm flex items-center justify-center" style={{ background: '#fcd34d', color: '#0f172a', border: '2px solid rgba(255,255,255,0.7)' }}>
                                    {String((profile?.name && !/^guest/i.test(profile.name)) ? profile.name : (accountEmail || '?')).trim().charAt(0).toUpperCase()}
                                </button>
                                {userMenuOpen && (
                                    <>
                                        <div className="fixed inset-0 z-[10001]" onClick={() => setUserMenuOpen(false)} />
                                        <div role="menu" className="samir-sheet absolute z-[10002] mt-2 w-60 rounded-2xl p-3 text-sm" style={{ right: 0 }}>
                                            <div className="px-2 pb-2 mb-2 border-b border-white/15">
                                                <div className="font-bold text-white truncate">{(profile?.name && !/^guest/i.test(profile.name)) ? profile.name : (lang === 'ar' ? 'حسابي' : 'My account')}</div>
                                                <div className="text-xs text-white/60 truncate" dir="ltr">{accountEmail || ''}</div>
                                            </div>
                                            <button type="button" role="menuitem" className="w-full text-start samir-card rounded-xl px-3 py-2 text-white mb-2" onClick={() => { setUserMenuOpen(false); setMode('account'); }}>👤 {lang === 'ar' ? 'الملف الشخصي' : 'Profile'}</button>
                                            <button type="button" role="menuitem" className="w-full text-start samir-btn-ghost rounded-xl px-3 py-2 font-semibold" onClick={() => { setUserMenuOpen(false); handleLogout(); }}>{t('sign_out')}</button>
                                        </div>
                                    </>
                                )}
                            </div>
                        )}
                        <button type="button" aria-label="Menu" onClick={() => setNavDropdownOpen(!navDropdownOpen)} className="samir-icon-btn">☰</button>
                    </div>
                </div>
            </header>

            {navDropdownOpen && (
                <div className="fixed inset-0 z-[10000]" onClick={() => setNavDropdownOpen(false)}>
                    <div className="absolute inset-0 bg-black/60" />
                    <div className="samir-sheet absolute bottom-0 inset-x-0 md:inset-x-auto md:right-4 md:top-16 md:bottom-auto md:w-80 rounded-t-3xl md:rounded-2xl p-5" onClick={(e) => e.stopPropagation()}>
                        <div className="grid grid-cols-3 gap-2 mb-4">
                            {NAV_SHOWN.map(item => (
                                <button type="button" key={item.key} onClick={() => { setMode(item.key); setNavDropdownOpen(false); }}
                                    className={`rounded-xl py-3 text-xs font-semibold ${mode === item.key ? 'samir-btn-gold' : 'samir-card text-white/85'}`}>{item.label}</button>
                            ))}
                        </div>
                        <button type="button" onClick={() => { setMode('account'); setNavDropdownOpen(false); }} className="w-full samir-card rounded-xl py-3 text-sm text-white mb-3">👤 {(!userId || String(userId).startsWith('guest-')) ? (lang === 'ar' ? 'تسجيل / إنشاء حساب' : 'Sign in / Sign up') : (lang === 'ar' ? 'حسابي' : 'My account')}</button>
                        <button type="button" onClick={() => { setMode('pricing'); setNavDropdownOpen(false); }} className="w-full samir-card rounded-xl py-3 text-sm text-white mb-3">💳 Plans and pricing</button>
                        <button type="button" onClick={() => { setMode('privacy'); setNavDropdownOpen(false); }} className="w-full samir-card rounded-xl py-3 text-sm text-white mb-3">🔒 {lang === 'ar' ? 'الخصوصية وبياناتي' : 'Privacy and my data'}</button>
                        <label className="block text-xs text-white/60 mb-1">Language / اللغة</label>
                        <select value={lang} onChange={(e) => setLang(e.target.value)} className="w-full samir-card rounded-xl p-3 text-sm text-white mb-3">
                            <option value="en" className="bg-slate-900">English</option>
                            <option value="ar" className="bg-slate-900">العربية</option>
                            <option value="es" className="bg-slate-900">Español</option>
                        </select>
                        <div className="grid grid-cols-2 gap-2">
                            <button type="button" className="samir-card rounded-xl py-3 text-sm text-white"
                                onClick={() => { setNavDropdownOpen(false); setTempProfile({ name: profile?.name || '', detectiveId: profile?.detectiveId || '' }); setProfileEditorError(''); setShowProfileEditor(true); }}>⚙️ {lang === 'ar' ? 'الإعدادات' : 'Settings'}</button>
                            <button type="button" className="samir-btn-ghost rounded-xl py-3 text-sm font-semibold" onClick={handleLogout}>{t('sign_out')}</button>
                        </div>
                    </div>
                </div>
            )}

            {/* --- Bottom tab bar (phone) --- */}
            <nav className="md:hidden fixed bottom-0 inset-x-0 z-[9998] samir-tabbar">
                <div className="grid" style={{ gridTemplateColumns: "repeat(5, minmax(0, 1fr))" }}>
                    {[['home','🏠',lang==='ar'?'الرئيسية':lang==='es'?'Inicio':'Home'],['tutor','📖',lang==='ar'?'المعلم':lang==='es'?'Tutor':'Tutor'],['study','🎓',lang==='ar'?'مذاكرة':lang==='es'?'Estudio':'Study'],['exam','✅',lang==='ar'?'التصحيح':lang==='es'?'Corregir':'Exam marking'],['quiz','📝',lang==='ar'?'اختبار':lang==='es'?'Cuestionario':'Quiz']].filter(([k]) => bottomTabsFor(accountType).includes(k)).sort((a, b) => bottomTabsFor(accountType).indexOf(a[0]) - bottomTabsFor(accountType).indexOf(b[0])).map(([k,i,l]) => (
                        <button type="button" key={k} onClick={() => setMode(k)} className={`py-2 flex flex-col items-center text-[11px] ${mode===k ? 'text-amber-300 font-bold' : 'text-white/65'}`}><span className="text-lg leading-none">{i}</span>{l}</button>
                    ))}
                    <button type="button" onClick={() => setNavDropdownOpen(true)} className="py-2 flex flex-col items-center text-[11px] text-white/65"><span className="text-lg leading-none">⋯</span>{lang==='ar'?'المزيد':lang==='es'?'Más':'More'}</button>
                </div>
            </nav>

            {/* --- Main Content --- ترتيب 3 */}
            <main className={`order-3 flex-1 min-h-0 relative z-10 flex flex-col pb-20 md:pb-0 ${mode === 'tracker' ? 'p-0' : 'p-2 md:p-6 py-2 md:py-8'}`}>
                <h1 className="sr-only">{lang === 'ar' ? 'سمير — معلمك الخصوصي' : lang === 'es' ? 'Samir — tu tutor personal' : 'Samir — your own tutor'}</h1>
                <div className={`mx-auto flex-1 flex flex-col w-full min-h-0 ${mode === 'tutor' || mode === 'detective' ? 'max-w-5xl' : mode === 'tracker' ? 'w-full' : 'max-w-5xl'} ${mode === 'tracker' ? 'p-4 md:p-6' : ''}`}>
                    {renderModeContent()}
                </div>
            </main>

            {/* --- Footer - ترتيب 4 - أسفل الصفحة فقط --- */}
            <footer className="order-[999] flex-shrink-0 w-full mt-auto py-6 text-center border-t border-white/5" style={{ pointerEvents: 'auto', position: 'relative' }}>
                <div className="max-w-4xl mx-auto px-4 space-y-2 text-white/40 text-sm">
                    <p>© {new Date().getFullYear()} Elham Abdelbary — {lang === 'ar' ? 'جميع الحقوق محفوظة.' : lang === 'es' ? 'Todos los derechos reservados.' : 'All rights reserved.'}</p>
                    <p>{lang === 'ar' ? 'تواصل معنا:' : lang === 'es' ? 'Contacto:' : 'Contact us:'} <a href="/about.html" className="hover:text-white transition-colors">{lang === 'ar' ? 'صفحة عن سمير' : lang === 'es' ? 'Página sobre Samir' : 'About Samir'}</a></p>
                    <div className="flex justify-center gap-6 text-xs">
                        <a href="#pricing" onClick={(e) => { e.preventDefault(); setMode('pricing'); window.scrollTo(0, 0); }} className="hover:text-white transition-colors">{lang === 'ar' ? 'الأسعار' : lang === 'es' ? 'Precios' : 'Pricing'}</a>
                        <span>|</span>
                        <a href="#privacy" onClick={(e) => { e.preventDefault(); setMode('privacy'); window.scrollTo(0, 0); }} className="hover:text-white transition-colors">{lang === 'ar' ? 'الخصوصية' : lang === 'es' ? 'Privacidad' : 'Privacy Policy'}</a>
                        <span>|</span>
                        <a href="#terms" onClick={(e) => { e.preventDefault(); setMode('terms'); window.scrollTo(0, 0); }} className="hover:text-white transition-colors">{lang === 'ar' ? 'شروط الخدمة' : lang === 'es' ? 'Términos del servicio' : 'Terms of Service'}</a>
                        <span>|</span>
                        <a href="#refunds" onClick={(e) => { e.preventDefault(); setMode('refund'); window.scrollTo(0, 0); }} className="hover:text-white transition-colors">{lang === 'ar' ? 'سياسة الاسترجاع' : lang === 'es' ? 'Política de reembolso' : 'Refund Policy'}</a>
                    </div>
                </div>
            </footer>
        </div>
    );
};

// --- Main App Wrapper with Error Boundary ---
const AppWithErrorBoundary = () => {
    // The demo is a separate page, decided before the student app mounts, so nothing about the demo
    // runs inside the student's app. With the switch off this is a constant false.
    if (JUDGE_DEMO_ENABLED && isJudgeDemoEntry()) return <JudgeDemoEntry search={window.location.search} />;
    return (
        <ErrorBoundary>
            <App />
        </ErrorBoundary>
    );
};

export default AppWithErrorBoundary;
