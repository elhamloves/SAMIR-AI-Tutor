// A second, independent check on any arithmetic in an answer, done here in code and not by a model.
// It exists because the photo reader once wrote «3x = 15, so x = 3» and called the student's answer
// correct. A verdict built on arithmetic that does not hold is worse than no verdict, so a reply
// whose own working contradicts itself never reaches the student as a verdict.

const AR_DIGITS = /[\u0660-\u0669\u06F0-\u06F9]/g;

export const toAsciiDigits = (s) => String(s || '').replace(AR_DIGITS, (d) => {
    const c = d.charCodeAt(0);
    return String(c >= 0x06F0 ? c - 0x06F0 : c - 0x0660);
});

const clean = (s) => toAsciiDigits(s)
    .replace(/[×✕·]/g, '*').replace(/[÷∕]/g, '/')
    .replace(/[−–—]/g, '-').replace(/[٫،]/g, '.')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));

// One side of an equation as a*x + b. Anything it cannot read returns null and is not judged.
function parseSide(side) {
    let s = clean(side).replace(/\s+/g, '');
    if (!s) return null;
    // Keep a leading sign so the term loop always sees one.
    if (!/^[+-]/.test(s)) s = `+${s}`;
    let a = 0; let b = 0;
    const term = /([+-])(\d*\.?\d*)(\*?)(x?)/g;
    let consumed = 0; let m;
    while ((m = term.exec(s)) !== null) {
        const [whole, sign, numRaw, , x] = m;
        if (!whole) break;
        consumed += whole.length;
        const signV = sign === '-' ? -1 : 1;
        if (x) {
            const coef = numRaw === '' || numRaw === undefined ? 1 : parseFloat(numRaw);
            if (!Number.isFinite(coef)) return null;
            a += signV * coef;
        } else {
            if (numRaw === '') return null;
            const v = parseFloat(numRaw);
            if (!Number.isFinite(v)) return null;
            b += signV * v;
        }
    }
    // A side with leftovers (letters, brackets, a fraction) is not judged here.
    if (consumed !== s.length) return null;
    return { a, b };
}

// Every "left = right" in a piece of text, as pairs of parsed sides.
export function equationsIn(text) {
    const out = [];
    const body = clean(text);
    // One line, one equality: a match never crosses a newline or a second "=".
    const re = /([^\n=]{1,40})=\s*([^\n=]{1,40})/g;
    let m;
    while ((m = re.exec(body)) !== null) {
        // A line of working usually has words around it («قمت بالجمع: 3x = 15»), so take the math
        // at the end of the left side and the math at the start of the right side.
        const lTail = (m[1].match(/[0-9xX+\-*/().\s]*$/) || [''])[0];
        const rHead = (m[2].match(/^[0-9xX+\-*/().\s]*/) || [''])[0];
        const L = parseSide(lTail); const R = parseSide(rHead);
        if (L && R) out.push({ left: L, right: R, raw: `${m[1].trim()} = ${m[2].trim()}` });
    }
    return out;
}

// What x would have to be for this equation to hold, or null when x cancels out.
const solveFor = (eq) => {
    const a = eq.left.a - eq.right.a;
    const b = eq.left.b - eq.right.b;
    if (Math.abs(a) < 1e-9) return { solvable: false, holds: Math.abs(b) < 1e-6 };
    return { solvable: true, x: -b / a };
};

const claimedAnswers = (text) => {
    const out = [];
    const re = /\bx\s*=\s*(-?\d+\.?\d*)/gi;
    let m;
    while ((m = re.exec(clean(text))) !== null) out.push(parseFloat(m[1]));
    return out;
};

// The gate that matters: the value the reply concludes with must satisfy the line of working it
// builds that value on. In «3x = 15 ... x = 3» the nearest line before the conclusion is 3x = 15,
// and 3 * 3 is 9, so the reply is blocked. A correction that quotes the student's wrong line and
// then concludes from the printed solution is not blocked, because the line right before its own
// conclusion is the one it derived.
export function checkWorking(answerText, questionText = '') {
    const text = `${answerText}\n${questionText}`;
    const eqs = equationsIn(text);
    if (!eqs.length) return { ok: true, checked: 0 };

    // A plain equality that is simply false, with no x in it at all.
    for (const eq of eqs) {
        const s = solveFor(eq);
        if (!s.solvable && s.holds === false) {
            return { ok: false, checked: eqs.length, detail: `${eq.raw} does not hold` };
        }
    }

    // The conclusion, and the last line of working written before it.
    const body = clean(answerText);
    const claims = [...body.matchAll(/\bx\s*=\s*(-?\d+\.?\d*)/gi)];
    if (!claims.length) return { ok: true, checked: eqs.length };
    const last = claims[claims.length - 1];
    const x = parseFloat(last[1]);
    const before = equationsIn(body.slice(0, last.index));
    const nearest = before[before.length - 1];
    if (!nearest) return { ok: true, checked: eqs.length };
    const withX = nearest.left.a !== 0 || nearest.right.a !== 0;
    const L = nearest.left.a * x + nearest.left.b;
    const R = nearest.right.a * x + nearest.right.b;
    if (withX && Math.abs(L - R) > 1e-6) {
        return { ok: false, checked: eqs.length, detail: `x = ${x} does not satisfy ${nearest.raw}` };
    }
    if (!withX && Math.abs(L - R) > 1e-6) {
        return { ok: false, checked: eqs.length, detail: `${nearest.raw} does not hold` };
    }
    return { ok: true, checked: eqs.length };
}
