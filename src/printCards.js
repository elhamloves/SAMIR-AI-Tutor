// Printable flashcards.
//
// The sheet is built as plain HTML and opened in its own window so it prints
// from the phone browser the same way it prints on a desktop: white paper,
// dashed cut lines, fronts on one page and backs on the page after it, in the
// same grid positions so a double-sided print lines up.

const T = {
  ar: {
    dir: 'rtl', title: 'بطاقات سمير', front: 'الوجه', back: 'الظهر',
    print: 'اطبع', hint: 'اطبع على الوجهين، واقلب الورقة على الحافة الطويلة. اقصص على الخطوط المتقطعة.',
    card: 'بطاقة', of: 'من', page: 'ص',
  },
  en: {
    dir: 'ltr', title: 'Samir flashcards', front: 'Front', back: 'Back',
    print: 'Print', hint: 'Print on both sides, flipping on the long edge. Cut on the dashed lines.',
    card: 'Card', of: 'of', page: 'p.',
  },
  es: {
    dir: 'ltr', title: 'Tarjetas de Samir', front: 'Cara', back: 'Dorso',
    print: 'Imprimir', hint: 'Imprime a doble cara, girando por el lado largo. Recorta por las líneas discontinuas.',
    card: 'Tarjeta', of: 'de', page: 'p.',
  },
};

const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const PER_PAGE = 8; // 2 columns x 4 rows on A4

export function buildSheetHtml({ cards = [], lang = 'ar', lesson = '' } = {}) {
  const t = T[lang] || T.en;
  const total = cards.length;
  const chunks = [];
  for (let i = 0; i < total; i += PER_PAGE) chunks.push(cards.slice(i, i + PER_PAGE));

  const cell = (card, n, side) => `
      <div class="card ${side}">
        <span class="num">${n}</span>
        <div class="body">${side === 'front' ? esc(card.q) : esc(card.a)}</div>
        <span class="foot">${esc(card.lesson || lesson || '')}${card.page ? ' · ' + t.page + ' ' + esc(card.page) : ''}</span>
      </div>`;

  const pages = chunks.map((chunk, pi) => {
    const start = pi * PER_PAGE;
    const fronts = chunk.map((c, i) => cell(c, start + i + 1, 'front')).join('');
    // A double-sided print flipped on the long edge turns the sheet over left to
    // right, so the back of a card sits in the mirrored column. Swap each pair
    // of columns on the back page and the two sides line up after the flip.
    const mirror = (arr) => arr.map((c, i) => (i % 2 === 0 ? arr[i + 1] : arr[i - 1]) || c);
    const backs = mirror(chunk).map((c, i) => cell(c, start + i + 1, 'back')).join('');
    return `
    <section class="page">
      <div class="grid">${fronts}</div>
      <div class="runhead">${t.title} · ${t.front} · ${t.card} ${start + 1}–${start + chunk.length} ${t.of} ${total}</div>
    </section>
    <section class="page">
      <div class="grid">${backs}</div>
      <div class="runhead">${t.title} · ${t.back} · ${t.card} ${start + 1}–${start + chunk.length} ${t.of} ${total}</div>
    </section>`;
  }).join('');

  return `<!doctype html>
<html lang="${lang}" dir="${t.dir}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${t.title}</title>
<style>
  @page { size: A4 portrait; margin: 9mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #fff; color: #000; }
  body { font-family: 'Cairo', 'Segoe UI', 'Helvetica Neue', Arial, sans-serif; }
  .bar { display: flex; gap: 10px; align-items: center; padding: 10px 14px; background: #f3f4f6; border-bottom: 1px solid #d1d5db; }
  .bar button { font: inherit; font-weight: 700; padding: 9px 16px; border-radius: 10px; border: 1px solid #111; background: #fcd34d; color: #111; }
  .bar span { font-size: 12.5px; color: #374151; line-height: 1.4; }
  .page { width: 192mm; min-height: 279mm; margin: 0 auto; padding: 2mm 0; page-break-after: always; break-after: page; display: flex; flex-direction: column; }
  .page:last-child { page-break-after: auto; break-after: auto; }
  .grid { flex: 1; display: grid; grid-template-columns: 1fr 1fr; grid-template-rows: repeat(4, 1fr); gap: 3mm; }
  .card { position: relative; border: 1px dashed #9ca3af; border-radius: 2mm; padding: 5mm 5mm 6mm; display: flex; align-items: center; justify-content: center; background: #fff; overflow: hidden; }
  .card .body { font-size: 13.5pt; line-height: 1.55; text-align: center; word-break: break-word; }
  .card.back .body { font-size: 12.5pt; line-height: 1.6; }
  .num { position: absolute; top: 2mm; inset-inline-end: 3mm; font-size: 8pt; color: #6b7280; }
  .foot { position: absolute; bottom: 2mm; inset-inline-start: 3mm; font-size: 7.5pt; color: #6b7280; max-width: 80%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .runhead { font-size: 7.5pt; color: #6b7280; text-align: center; padding-top: 2mm; }
  @media print {
    .bar { display: none !important; }
    .page { width: auto; min-height: 0; height: 279mm; margin: 0; padding: 0; }
    .card { border-color: #9ca3af; }
  }
</style>
</head>
<body>
  <div class="bar">
    <button type="button" onclick="window.print()">${t.print}</button>
    <span>${t.hint}</span>
  </div>
  ${pages || '<p style="padding:16px">—</p>'}
  <script>window.addEventListener('load', function () { setTimeout(function () { try { window.print(); } catch (e) {} }, 350); });</script>
</body>
</html>`;
}

export function printCards(opts) {
  const html = buildSheetHtml(opts);
  // A blob URL gives the sheet a real document of its own, which prints the same
  // in a phone browser as on a desktop; document.write into about:blank can come
  // out empty in some mobile browsers.
  let url = '';
  try {
    url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    const w = window.open(url, '_blank');
    if (w && w.document) return true;
  } catch (e) { /* fall through to the frame */ }

  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0;left:-9999px;top:0';
  document.body.appendChild(frame);
  const d = frame.contentWindow.document;
  d.open(); d.write(html); d.close();
  const go = () => { try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch (e) {} setTimeout(() => { frame.remove(); if (url) URL.revokeObjectURL(url); }, 60000); };
  if (d.readyState === 'complete') setTimeout(go, 350); else frame.onload = () => setTimeout(go, 350);
  return true;
}
