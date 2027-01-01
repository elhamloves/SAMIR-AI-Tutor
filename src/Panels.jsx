import React, { useMemo, useState } from 'react';
import * as S from './studyStore.js';
import { aiReady, aiChat } from './studyAI.js';
import { es } from './lib/es';
import { captionFromText, findFigureBox, cropCanvas, findPdfImageBox, drawnPanelSvg, stepsFromPage, hasTeachableContent, loadPdfJsForPanels, openPdf, MAX_PANEL_PAGES } from './lib/pagePanels.js';
import { printPanels, captionDir, hasRtl } from './lib/printPanels.js';
import { getBookFile } from './lib/bookFile.js';
import { savePageImage, getPageImageUrl } from './lib/pageImageStore.js';

const tr = (lang, en, ar) => (lang === 'ar' ? ar : lang === 'es' ? es(en) : en);

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

function imageToCanvas(img, maxSide = 1600) {
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
  c.height = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

export default function Panels({ lang, pages, lessonName, pdfId }) {
  const key = 'samir_panels_' + (lessonName || 'lesson');
  const [data, setData] = useState(() => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [perPage, setPerPage] = useState(1);
  const panels = useMemo(() => (Array.isArray(data?.panels) ? data.panels : []), [data]);

  const build = async () => {
    setBusy(true); setNote('');
    try {
      const out = [];
      const file = getBookFile();
      let pdfjs = null; let pdf = null; let dbg = '';
      if (file && (/pdf/i.test(file.type || '') || /\.pdf$/i.test(file.name || ''))) {
        try {
          pdfjs = await loadPdfJsForPanels();
          const buf = await file.arrayBuffer();
          pdf = await openPdf(pdfjs, buf);
        } catch (e) { pdf = null; dbg = 'pdf load: ' + (e?.message || e); }
      } else {
        dbg = 'no file: ' + (file ? file.name : 'null');
      }
      const targets = pages.slice(0, MAX_PANEL_PAGES);
      for (const pg of targets) {
        const caption = captionFromText(pg.text);
        let panel = null;
        if (pdf) {
          try {
            const p = await pdf.getPage(pg.page);
            const base = p.getViewport({ scale: 1 });
            const scale = Math.min(2, 1500 / Math.max(base.width, base.height));
            const vp = p.getViewport({ scale });
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(vp.width); canvas.height = Math.round(vp.height);
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
            await p.render({ canvasContext: ctx, viewport: vp }).promise;
            // A born-digital page embeds its picture at an exact place; a scanned page is one
            // full-page image, so there the figure is found inside the rendered page instead.
            let box = await findPdfImageBox(pdfjs, p, scale);
            if (box && box.w * box.h > canvas.width * canvas.height * 0.6) box = null;
            if (!box) box = findFigureBox(canvas);
            if (box) {
              const img = cropCanvas(canvas, box);
              panel = { kind: 'figure', page: pg.page, image: img, caption: caption || null };
              if (pdfId) savePageImage(pdfId, pg.page, img, { width: box.w, height: box.h }).catch(() => {});
            }
          } catch (e) { dbg = 'page ' + pg.page + ': ' + (e?.message || e); }
        }
        if (!panel && pdfId) {
          try {
            const url = await getPageImageUrl(pdfId, pg.page);
            if (url) {
              const img = await loadImage(url);
              const canvas = imageToCanvas(img);
              const box = findFigureBox(canvas);
              if (box) panel = { kind: 'figure', page: pg.page, image: cropCanvas(canvas, box), caption: caption || null };
            }
          } catch { /* ignore */ }
        }
        if (!panel) {
          // No figure and no teachable text: front matter gets no panel at all.
          if (!hasTeachableContent(pg.text)) continue;
          const steps = await stepsFromPage(pg.text, lang, aiChat, aiReady);
          panel = { kind: 'drawn', page: pg.page, svg: drawnPanelSvg(steps, lang === 'ar' ? 'rtl' : 'ltr'), caption: caption || null, steps };
        }
        out.push(panel);
      }
      const d = { panels: out, ts: Date.now() };
      setData(d);
      try { localStorage.setItem(key, JSON.stringify(d)); } catch { /* storage full: keep in memory */ }
      S.logActivity(1);
      if (dbg) setNote(dbg);
    } catch (e) {
      setNote('build: ' + (e?.message || e));
    }
    setBusy(false);
  };

  return (
    <div className="space-y-3">
      <div className="samir-card rounded-2xl p-4">
        <div className="text-sm font-extrabold text-white mb-1">{'🖼️ ' + tr(lang, 'Picture panels', 'بطاقات مصوّرة')}</div>
        <p className="text-[12px] text-white/60 mb-3">{tr(lang, 'One idea per panel: a picture from your book with one short line under it. Print them for paper.', 'فكرة واحدة في كل بطاقة: صورة من كتابك وسطر قصير تحتها. اطبعها للورق.')}</p>
        <button type="button" disabled={busy} onClick={build} className="samir-btn-gold rounded-2xl w-full py-3 font-bold text-sm">{busy ? '…' : '🖼️ ' + tr(lang, panels.length ? 'Build the panels again' : 'Make picture panels', panels.length ? 'أنشئ البطاقات مرة أخرى' : 'أنشئ بطاقات مصوّرة')}</button>
        {note && <p className="text-xs text-amber-200/90 mt-2 break-words">{note}</p>}
      </div>
      {panels.length > 0 && (
        <>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => printPanels({ panels, lang, lesson: lessonName, perPage })} className="samir-btn-gold rounded-2xl px-4 py-2.5 text-sm font-bold">{'🖨️ ' + tr(lang, 'Print panels', 'اطبع البطاقات')}</button>
            <select value={perPage} onChange={(e) => setPerPage(Number(e.target.value))} className="rounded-xl bg-white/10 text-white text-xs px-2 py-2">
              <option value={1}>{tr(lang, 'One per page', 'بطاقة في الصفحة')}</option>
              <option value={2}>{tr(lang, 'Two per page', 'بطاقتان في الصفحة')}</option>
            </select>
          </div>
          {panels.map((p, i) => (
            <div key={i} className="samir-card rounded-2xl p-3">
              <div className="rounded-xl bg-white p-2 flex items-center justify-center min-h-[160px]">
                {p.image ? <img src={p.image} alt="" className="max-h-80 w-auto" /> : <div dangerouslySetInnerHTML={{ __html: p.svg }} className="w-full" />}
              </div>
              <div className="mt-2 text-center text-sm font-extrabold text-white" dir={p.caption ? captionDir(p.caption) : undefined} style={p.caption ? { unicodeBidi: 'isolate' } : undefined}>{p.caption ? <>{p.caption}{hasRtl(p.caption) ? null : '\u200E'}</> : tr(lang, 'Caption was not read from the page', 'عنوان الشكل لم يُقرأ من الصفحة')}</div>
              {p.kind === 'drawn' && <div className="text-[11px] text-white/50 text-center mt-1">{tr(lang, 'Drawn from the page text, not from a picture in the book', 'رسم من نص الصفحة، وليس من صورة في الكتاب')}</div>}
              <div className="text-[10px] text-white/40 text-center mt-1">{tr(lang, 'p.', 'ص')} {p.page}</div>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
