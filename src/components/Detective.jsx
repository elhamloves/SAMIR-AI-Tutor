import React, { useEffect, useRef, useState } from 'react';
import { buildCase, detText } from '../lib/detectiveCase';

// Detective mode: a case made of short puzzles cut from the student's own book. Every answer
// names the page it came from, and the quote shown after each answer is the book's own words.
const Detective = ({ lang = 'ar', fileContent = null, loadBook, onUpload, onOpenBook, addCoins }) => {
    const T = detText(lang);
    const isRTL = lang === 'ar';
    const [phase, setPhase] = useState('idle'); // idle | loading | play | done
    const [book, setBook] = useState({ text: '', name: '', read: 0, total: 0 });
    const [errorKey, setErrorKey] = useState('');
    const [caseData, setCaseData] = useState(null);
    const [idx, setIdx] = useState(0);
    const [chosen, setChosen] = useState(null);
    const [results, setResults] = useState([]);
    const fileRef = useRef(null);
    const coinsGiven = useRef(false);

    // A new book (or a removed one) starts a fresh case, never a half-played old one.
    useEffect(() => {
        setPhase('idle');
        setCaseData(null);
        setResults([]);
        setIdx(0);
        setChosen(null);
        setErrorKey('');
        coinsGiven.current = false;
    }, [fileContent?.name, fileContent?.pdfId]);

    const bookName = fileContent?.name || '';

    const startCase = async () => {
        if (phase === 'loading') return;
        setErrorKey('');
        setPhase('loading');
        const fallback = { text: String(fileContent?.text || ''), name: bookName, read: 0, total: 0 };
        let loaded = fallback;
        try {
            if (typeof loadBook === 'function') {
                // The book text the screen already holds is enough for a case, so a slow page
                // lookup never leaves the student watching a spinner.
                const slow = new Promise((resolve) => setTimeout(() => resolve(null), 4000));
                const result = await Promise.race([loadBook(), slow]);
                if (result && typeof result === 'object') loaded = { ...fallback, ...result };
            }
        } catch (_) {
            loaded = fallback;
        }
        setBook(loaded);
        let built;
        try {
            built = buildCase({ bookText: loaded.text, lang, seed: Date.now(), count: 5 });
        } catch (_) {
            built = { error: 'buildFailed' };
        }
        if (!built || built.error) {
            setErrorKey(built.error === 'too-small' ? 'tooSmall' : 'buildFailed');
            setPhase('idle');
            return;
        }
        setCaseData(built);
        setResults([]);
        setIdx(0);
        setChosen(null);
        coinsGiven.current = false;
        setPhase('play');
    };

    const puzzle = caseData?.puzzles?.[idx] || null;
    const total = caseData?.puzzles?.length || 0;
    const rightCount = results.filter(Boolean).length;

    const pick = (optionIndex) => {
        if (chosen !== null || !puzzle) return;
        setChosen(optionIndex);
        setResults((prev) => {
            const next = [...prev];
            next[idx] = optionIndex === puzzle.answerIndex;
            return next;
        });
    };

    const advance = () => {
        if (idx + 1 >= total) {
            setPhase('done');
            if (!coinsGiven.current && typeof addCoins === 'function') {
                coinsGiven.current = true;
                try { addCoins(5); } catch (_) { /* coins are a bonus, never a blocker */ }
            }
            return;
        }
        setIdx(idx + 1);
        setChosen(null);
    };

    const card = 'samir-card rounded-2xl p-4';
    const optionBase = 'w-full rounded-xl border px-3 py-3 text-sm leading-relaxed transition-colors';
    const answerLabel = puzzle?.kind === 'quote' ? T.answerPage(puzzle.answerPage) : T.answerPage(puzzle?.page);

    return (
        <div className="w-full max-w-2xl mx-auto" dir={isRTL ? 'rtl' : 'ltr'}>
            <div className="flex items-center justify-between mb-3">
                <div>
                    <h2 className="text-xl font-extrabold text-white flex items-center gap-2">
                        <span aria-hidden="true">🕵️</span> {T.screenTitle}
                    </h2>
                    <p className="text-xs text-amber-300/90 font-bold mt-0.5">{T.screenTag}</p>
                </div>
                {onOpenBook && (
                    <button type="button" onClick={onOpenBook} className="text-xs px-3 py-2 rounded-xl samir-btn-ghost">
                        {T.tryOther}
                    </button>
                )}
            </div>

            {/* The book a case is built from */}
            {bookName && (
                <div className="rounded-2xl px-3 py-2 mb-3 flex items-center justify-between gap-2" style={{ background: 'rgba(252,211,77,0.10)', border: '1px solid rgba(252,211,77,0.35)' }}>
                    <span className="text-xs text-amber-200 truncate">📕 {bookName}</span>
                    {!!book.read && <span className="text-[11px] text-amber-200/80 shrink-0">{T.pagesRead(book.read, book.total)}</span>}
                </div>
            )}

            {/* Idle: what the mode does and the one button that starts it */}
            {phase === 'idle' && (
                <div className={card}>
                    <p className="text-sm text-white/85 leading-relaxed">{T.intro}</p>

                    {!bookName && (
                        <div className="mt-3 rounded-xl px-3 py-3" style={{ background: 'rgba(255,255,255,0.05)' }}>
                            <p className="text-sm text-white/85">{T.noBook}</p>
                        </div>
                    )}

                    {errorKey && (
                        <p className="mt-3 text-sm rounded-xl px-3 py-2" style={{ background: 'rgba(239,68,68,0.15)', color: '#fecaca' }}>
                            {T[errorKey]}
                        </p>
                    )}

                    <button
                        type="button"
                        onClick={startCase}
                        disabled={!bookName}
                        className="mt-4 w-full py-4 rounded-2xl text-base font-extrabold samir-btn-gold disabled:opacity-40 disabled:cursor-not-allowed active:scale-[0.99]"
                    >
                        {T.start}
                    </button>

                    <div className="mt-2 flex items-center justify-center gap-2">
                        <button type="button" onClick={() => (onOpenBook ? onOpenBook() : fileRef.current?.click())} className="text-xs px-3 py-2 rounded-xl samir-btn-ghost">
                            {T.openBook}
                        </button>
                        {onUpload && (
                            <button type="button" onClick={() => fileRef.current?.click()} className="text-xs px-3 py-2 rounded-xl samir-btn-ghost">
                                ⬆ {T.uploadBook}
                            </button>
                        )}
                    </div>
                    {onUpload && (
                        <input
                            ref={fileRef}
                            type="file"
                            className="hidden"
                            accept=".pdf,application/pdf,.txt,text/plain,.md,.markdown,text/csv,.csv"
                            onChange={onUpload}
                        />
                    )}
                </div>
            )}

            {/* Building the case from the book's pages */}
            {phase === 'loading' && (
                <div className={`${card} text-center`}>
                    <div className="mx-auto mb-3 w-10 h-10 rounded-full border-2 border-amber-300/30 border-t-amber-300 animate-spin" />
                    <p className="text-sm text-white/85">{T.building}</p>
                </div>
            )}

            {/* Playing: one short puzzle at a time */}
            {phase === 'play' && puzzle && (
                <div className={card}>
                    <div className="flex items-center justify-between mb-2">
                        <span className="text-[11px] font-bold text-amber-300">
                            {T.caseWord} {idx + 1} {T.of} {total}
                        </span>
                        <span className="text-[11px] text-white/60">✅ {rightCount}</span>
                    </div>
                    <div className="flex gap-1 mb-3" aria-hidden="true">
                        {caseData.puzzles.map((_, i) => (
                            <span key={i} className="h-1.5 flex-1 rounded-full" style={{ background: i < idx ? '#fcd34d' : i === idx ? 'rgba(252,211,77,0.55)' : 'rgba(255,255,255,0.12)' }} />
                        ))}
                    </div>

                    <p className="text-[11px] font-bold text-white/50 uppercase tracking-wide">{puzzle.title}</p>
                    <p className="text-sm font-bold text-white mt-1">{puzzle.question}</p>

                    {puzzle.quote && puzzle.kind === 'quote' && (
                        <blockquote className="mt-3 rounded-xl px-3 py-3 text-sm text-white/90 leading-relaxed" style={{ background: 'rgba(255,255,255,0.06)', borderInlineStart: '3px solid #fcd34d' }} dir="auto">
                            «{puzzle.quote}»
                        </blockquote>
                    )}

                    <div className="mt-3 space-y-2">
                        {puzzle.options.map((opt, i) => {
                            const isAnswer = i === puzzle.answerIndex;
                            const isPicked = chosen === i;
                            let style = { background: 'rgba(255,255,255,0.05)', borderColor: 'rgba(255,255,255,0.12)', color: '#ffffff' };
                            if (chosen !== null) {
                                if (isAnswer) style = { background: 'rgba(16,185,129,0.18)', borderColor: '#10b981', color: '#d1fae5' };
                                else if (isPicked) style = { background: 'rgba(239,68,68,0.18)', borderColor: '#ef4444', color: '#fee2e2' };
                                else style = { background: 'rgba(255,255,255,0.03)', borderColor: 'rgba(255,255,255,0.08)', color: 'rgba(255,255,255,0.6)' };
                            }
                            return (
                                <button
                                    key={i}
                                    type="button"
                                    onClick={() => pick(i)}
                                    disabled={chosen !== null}
                                    className={optionBase}
                                    style={style}
                                    dir="auto"
                                >
                                    {puzzle.kind === 'quote' ? T.answerPage(opt) : opt}
                                </button>
                            );
                        })}
                    </div>

                    {chosen !== null && (
                        <div className="mt-4 rounded-xl p-3" style={{ background: chosen === puzzle.answerIndex ? 'rgba(16,185,129,0.12)' : 'rgba(239,68,68,0.12)' }}>
                            <p className="text-sm font-extrabold" style={{ color: chosen === puzzle.answerIndex ? '#6ee7b7' : '#fca5a5' }}>
                                {chosen === puzzle.answerIndex ? `✓ ${T.correct}` : `✗ ${T.wrong}`}
                            </p>
                            <p className="text-xs text-white/80 mt-1">
                                {puzzle.why} <span className="font-bold text-amber-300">{answerLabel}</span>
                            </p>
                            {puzzle.quote && (
                                <p className="text-xs text-white/70 mt-2 leading-relaxed" dir="auto">«{puzzle.quote}»</p>
                            )}
                            <button type="button" onClick={advance} className="mt-3 w-full py-3 rounded-xl text-sm font-extrabold samir-btn-gold">
                                {idx + 1 >= total ? T.finish : T.next}
                            </button>
                        </div>
                    )}

                    {chosen === null && <p className="mt-3 text-[11px] text-white/40">{T.pickOne}</p>}
                </div>
            )}

            {/* The case is closed */}
            {phase === 'done' && (
                <div className={`${card} text-center`}>
                    <p className="text-3xl" aria-hidden="true">🏅</p>
                    <p className="text-lg font-extrabold text-white mt-1">{T.done}</p>
                    <p className="text-sm text-amber-300 font-bold mt-1">{T.score(rightCount, total)}</p>
                    <p className="text-xs text-white/70 mt-2">{rightCount === total ? T.scorePerfect : T.scoreGood}</p>
                    <button type="button" onClick={startCase} className="mt-4 w-full py-3 rounded-2xl text-sm font-extrabold samir-btn-gold">
                        {T.newCase}
                    </button>
                    <div className="mt-2 flex items-center justify-center gap-2">
                        <button type="button" onClick={() => { setPhase('play'); setIdx(0); setChosen(null); setResults([]); }} className="text-xs px-3 py-2 rounded-xl samir-btn-ghost">
                            {T.again}
                        </button>
                        {onOpenBook && (
                            <button type="button" onClick={onOpenBook} className="text-xs px-3 py-2 rounded-xl samir-btn-ghost">
                                {T.tryOther}
                            </button>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};

export default Detective;
