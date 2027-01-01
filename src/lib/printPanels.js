// Printable picture panels: a real sheet, not a bare page. A header names the book and the
// lesson, the figure sits large and centred with proper margins, the caption is a readable
// line under it, the drawn/source mark is a small chip, and the footer carries the page number.

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// A caption keeps its own direction, so an English caption inside an Arabic sheet does not move
// its full stop to the visual start. Hebrew/Arabic letters mean right-to-left.
const RTL_CHARS = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
export const hasRtl = (s) => RTL_CHARS.test(String(s ?? ''));
export const captionDir = (s) => (hasRtl(s) ? 'rtl' : 'ltr');

const T = {
  ar: { title: 'بطاقات سمير المصوّرة', print: 'اطبع', hint: 'اطبع على وجه واحد', drawn: 'رسم من نص الصفحة، وليس صورة من الكتاب', nocap: 'عنوان الشكل لم يُقرأ من الصفحة', page: 'ص', of: 'من', two: 'بطاقتان في الصفحة', one: 'بطاقة في الصفحة', sheet: 'ورقة' },
  en: { title: 'Samir picture panels', print: 'Print', hint: 'Print single-sided', drawn: 'Drawn from the page text, not a picture from the book', nocap: 'Caption was not read from the page', page: 'p.', of: 'of', two: 'Two per page', one: 'One per page', sheet: 'Sheet' },
  es: { title: 'Paneles ilustrados de Samir', print: 'Imprimir', hint: 'Imprime a una cara', drawn: 'Dibujado del texto de la página, no de una imagen del libro', nocap: 'El título no se leyó de la página', page: 'p.', of: 'de', two: 'Dos por página', one: 'Una por página', sheet: 'Hoja' },
};

export function buildPanelsHtml({ panels = [], lang = 'ar', lesson = '', perPage = 1 } = {}) {
  const t = T[lang] || T.en;
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const per = Number(perPage) === 2 ? 2 : 1;
  const chunks = [];
  for (let i = 0; i < panels.length; i += per) chunks.push(panels.slice(i, i + per));
  const cell = (p) => {
    const img = p.image
      ? `<img src="${p.image}" alt="" />`
      : p.svg ? `<div class="svg">${p.svg}</div>` : '';
    const cap = p.caption
      ? `<span dir="${captionDir(p.caption)}" style="unicode-bidi:isolate">${esc(p.caption)}${hasRtl(p.caption) ? '' : '&#8206;'}</span>`
      : `<span class="nocap">${esc(t.nocap)}</span>`;
    const chip = p.kind === 'drawn' ? `<div class="chip">${esc(t.drawn)}</div>` : '';
    return `<article class="panel">
      <div class="frame">${img}</div>
      <div class="cap">${cap}</div>
      ${chip}
      <div class="src">${esc(t.page)} ${esc(p.page)}</div>
    </article>`;
  };
  const pages = chunks.map((ch, i) => `<section class="page">
      <header class="head"><div class="book">${esc(lesson || t.title)}</div><div class="kind">${esc(t.title)}</div></header>
      <div class="body">${ch.map(cell).join('')}</div>
      <footer class="foot"><span>${esc(t.sheet)} ${i + 1} ${esc(t.of)} ${chunks.length}</span></footer>
    </section>`).join('');
  return `<!doctype html>
<html lang="${lang}" dir="${dir}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(t.title)}</title>
<style>
  @page { size: A4 portrait; margin: 10mm 12mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #fff; color: #111827; }
  body { font-family: 'Cairo', 'Segoe UI', 'Helvetica Neue', Arial, sans-serif; }
  .bar { display: flex; gap: 10px; align-items: center; padding: 10px 14px; background: #f3f4f6; border-bottom: 1px solid #d1d5db; }
  .bar button { font: inherit; font-weight: 700; padding: 9px 16px; border-radius: 10px; border: 1px solid #111; background: #fcd34d; color: #111; }
  .bar span { font-size: 12.5px; color: #374151; }
  .page { width: 186mm; height: 277mm; margin: 0 auto; display: flex; flex-direction: column; page-break-after: always; break-after: page; }
  .page:last-child { page-break-after: auto; break-after: auto; }
  .head { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 2px solid #111827; padding-bottom: 2mm; }
  .book { font-size: 13pt; font-weight: 800; }
  .kind { font-size: 9pt; color: #4b5563; }
  .body { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 8mm; padding: 6mm 0; }
  .panel { flex: 1; min-height: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; }
  .frame { flex: 1; min-height: 0; width: 100%; display: flex; align-items: center; justify-content: center; }
  .frame img { max-width: 100%; max-height: 100%; object-fit: contain; }
  .frame .svg { width: 100%; display: flex; justify-content: center; }
  .frame .svg svg { max-width: 100%; height: auto; }
  .cap { font-size: 20pt; font-weight: 800; text-align: center; padding-top: 5mm; line-height: 1.3; unicode-bidi: isolate; }
  .cap .nocap { font-size: 12pt; font-weight: 600; color: #6b7280; }
  .chip { margin-top: 3mm; font-size: 8.5pt; font-weight: 700; color: #78350f; background: #fef3c7; border: 1px solid #fcd34d; border-radius: 999px; padding: 1mm 4mm; }
  .src { font-size: 8.5pt; color: #6b7280; padding-top: 2mm; }
  .foot { border-top: 1px solid #d1d5db; padding-top: 2mm; font-size: 9pt; color: #4b5563; text-align: center; }
  @media print {
    .bar { display: none !important; }
    .page { width: auto; height: 277mm; margin: 0; }
  }
</style>
</head>
<body>
  <div class="bar"><button type="button" onclick="window.print()">${esc(t.print)}</button><span>${esc(t.hint)} · ${esc(per === 2 ? t.two : t.one)}</span></div>
  ${pages || '<p style="padding:16px">—</p>'}
  <script>window.addEventListener('load', function () { setTimeout(function () { try { window.print(); } catch (e) {} }, 350); });</script>
</body>
</html>`;
}

export function printPanels(opts) {
  const html = buildPanelsHtml(opts);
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
