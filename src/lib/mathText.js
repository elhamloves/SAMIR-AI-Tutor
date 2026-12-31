// Model answers sometimes carry LaTeX the chat cannot draw: a fraction written as \frac{15}{3} used
// to reach the student as "15{3}" - a broken formula in the middle of a worked solution. This turns
// the templates we actually see into plain text a student can read, and leaves everything else alone.

const SUP = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', n: 'ⁿ', i: 'ⁱ' };

const superscript = (s) => (/^[0-9ni]+$/.test(s) ? s.split('').map((c) => SUP[c] || c).join('') : `^(${s})`);

export function formatMath(input) {
    let t = String(input || '');
    if (!t) return t;

    // Fractions: \frac{a}{b}, \dfrac{a}{b}, and the stripped leftovers "15{3}".
    t = t.replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, (_m, a, b) => {
        const A = a.trim(); const B = b.trim();
        const simple = /^[\w.\-+ ]+$/.test(A) && /^[\w.\-+ ]+$/.test(B);
        return simple ? `${A}/${B}` : `(${A})/(${B})`;
    });
    // A fraction whose \frac was already lost: a number followed by two braces.
    t = t.replace(/(\d)\s*\{([^{}]{1,12})\}/g, '$1/$2');

    // Roots.
    t = t.replace(/\\sqrt\s*\{([^{}]*)\}/g, (_m, a) => `√(${a.trim()})`);
    t = t.replace(/\\sqrt\s*(\d)/g, '√$1');

    // Powers: x^{2} -> x², x^{n} -> xⁿ, x^{big} -> x^(big).
    t = t.replace(/\^\s*\{([^{}]{1,12})\}/g, (_m, a) => superscript(a.trim()));
    t = t.replace(/\^(\d)\b/g, (_m, d) => SUP[d] || `^${d}`);

    // Symbols the model writes in LaTeX and the student reads in maths.
    const MAP = [
        [/\\times/g, '×'], [/\\div/g, '÷'], [/\\cdot/g, '·'], [/\\pm/g, '±'], [/\\pi/g, 'π'],
        [/\\leq?/g, '≤'], [/\\geq?/g, '≥'], [/\\neq?/g, '≠'], [/\\approx/g, '≈'],
        [/\\infty/g, '∞'], [/\\sum/g, 'Σ'], [/\\alpha/g, 'α'], [/\\beta/g, 'β'], [/\\theta/g, 'θ'],
        [/\\left|\\right/g, ''], [/\\[()[\]]/g, ''],
        [/\\(?:text|mathrm|mathbf)\s*\{([^{}]*)\}/g, '$1'],
        [/\\[,;:! ]/g, ' '],
    ];
    for (const [re, to] of MAP) t = t.replace(re, to);

    // Stray delimiters left behind.
    t = t.replace(/\$\$?/g, '').replace(/\\\[|\\\]|\\\(|\\\)/g, '');
    return t;
}

export default formatMath;
