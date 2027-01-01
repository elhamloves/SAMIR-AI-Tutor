// Picture panels for a lesson page: one idea, one image, one caption line.
//
// Where the page has a figure of its own, the figure is cropped out of the page image (the
// book's own drawing, not something we drew). Where it has none, the panel is drawn from the
// page's own words and marked as drawn. Nothing here invents a picture.

export const MAX_PANEL_PAGES = 6;

const lum = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;

// The caption line the book itself prints under a figure: "Fig. 54. — The great ..." or
// "شكل ٣: ...". Returns the line as printed (clipped), or null when the page text has none.
export function captionFromText(text) {
  const t = String(text || '');
  const re = /(?:^|\n)\s*((?:Fig(?:ure)?\.?|شكل|صورة|شكل رقم)\s*[\d٠-٩]+[^\n]{0,140})/i;
  const m = t.match(re);
  if (!m) return null;
  return m[1].replace(/\s+/g, ' ').trim().slice(0, 140);
}

// A picture drawn in code from the page's own steps: up to three boxes and arrows.
// steps: [{ text }] (already short). dir: 'rtl' | 'ltr'. Returns an SVG string.
export function drawnPanelSvg(steps, dir = 'ltr', opts = {}) {
  const list = (steps || []).map((s) => String(typeof s === 'string' ? s : s?.text || '').trim()).filter(Boolean).slice(0, 3);
  const W = 720, H = 480;
  const boxW = list.length === 1 ? 460 : 196;
  const boxH = 150;
  const gap = list.length === 1 ? 0 : (W - 40 - list.length * boxW) / Math.max(1, list.length - 1);
  const y = (H - boxH) / 2;
  const colors = ['#fde68a', '#bfdbfe', '#bbf7d0'];
  const order = dir === 'rtl' ? [...list].reverse() : list;
  const parts = [];
  for (let i = 0; i < order.length; i++) {
    const x = 20 + i * (boxW + gap);
    parts.push(`<rect x="${x}" y="${y}" width="${boxW}" height="${boxH}" rx="18" fill="${colors[i % 3]}" stroke="#1f2937" stroke-width="3"/>`);
    const words = order[i].split(/\s+/);
    const lines = [];
    let cur = '';
    for (const w of words) { if ((cur + ' ' + w).trim().length > 18) { lines.push(cur.trim()); cur = w; } else cur += ' ' + w; }
    if (cur.trim()) lines.push(cur.trim());
    const shown = lines.slice(0, 3);
    const fs = shown.join(' ').length > 40 ? 18 : 22;
    shown.forEach((ln, li) => {
      const ty = y + boxH / 2 - ((shown.length - 1) * (fs + 4)) / 2 + li * (fs + 4) + fs * 0.35;
      parts.push(`<text x="${x + boxW / 2}" y="${ty}" text-anchor="middle" font-size="${fs}" font-weight="700" fill="#111827" font-family="Cairo, Arial, sans-serif">${escSvg(ln)}</text>`);
    });
    if (i < order.length - 1) {
      const ax = x + boxW, ay = y + boxH / 2;
      parts.push(`<line x1="${ax + 4}" y1="${ay}" x2="${ax + gap - 10}" y2="${ay}" stroke="#1f2937" stroke-width="5"/>`);
      parts.push(`<polygon points="${ax + gap - 6},${ay} ${ax + gap - 22},${ay - 10} ${ax + gap - 22},${ay + 10}" fill="#1f2937"/>`);
    }
  }
  if (opts.note) {
    parts.push(`<text x="${W / 2}" y="${H - 18}" text-anchor="middle" font-size="15" fill="#6b7280" font-family="Cairo, Arial, sans-serif">${escSvg(opts.note)}</text>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${parts.join('')}</svg>`;
}

function escSvg(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Find the figure block on a rendered page canvas. Works on scanned pages (one picture per
// page): the figure is the dense ink band with white margins around it. Returns
// { x, y, w, h } in canvas pixels, or null when the page has no clear figure block.
export function findFigureBox(canvas) {
  if (!canvas || !canvas.width || !canvas.height) return null;
  const S = 220;
  const s = Math.min(1, S / canvas.width);
  const w = Math.max(20, Math.round(canvas.width * s));
  const h = Math.max(20, Math.round(canvas.height * s));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  ctx.drawImage(canvas, 0, 0, w, h);
  let data;
  try { data = ctx.getImageData(0, 0, w, h).data; } catch { return null; }
  const dark = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    dark[p] = lum(data[i], data[i + 1], data[i + 2]) < 140 ? 1 : 0;
  }
  const rows = new Int32Array(h);
  for (let y = 0; y < h; y++) {
    let n = 0;
    for (let x = 0; x < w; x++) n += dark[y * w + x];
    rows[y] = n;
  }
  // A figure band: a run of rows whose ink covers a real part of the page width.
  const minW = Math.max(3, w * 0.10);
  let best = null, start = -1;
  for (let y = 0; y <= h; y++) {
    const on = y < h && rows[y] >= minW;
    if (on && start < 0) start = y;
    if (!on && start >= 0) {
      const len = y - start;
      if (len >= h * 0.12 && (!best || len > best.len)) best = { start, end: y, len };
      start = -1;
    }
  }
  if (!best) return null;
  // Columns that actually hold ink inside the band.
  let x0 = w, x1 = -1;
  for (let y = best.start; y < best.end; y++) {
    for (let x = 0; x < w; x++) if (dark[y * w + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; }
  }
  if (x1 <= x0) return null;
  const padX = (x1 - x0) * 0.02, padY = best.len * 0.02;
  const bx = Math.max(0, (x0 - padX) / s), by = Math.max(0, (best.start - padY) / s);
  const bw = Math.min(canvas.width - bx, (x1 - x0 + 2 * padX) / s), bh = Math.min(canvas.height - by, (best.end - best.start + 2 * padY) / s);
  if (bw < canvas.width * 0.15 || bh < canvas.height * 0.12) return null;
  return { x: Math.round(bx), y: Math.round(by), w: Math.round(bw), h: Math.round(bh) };
}

// Crop a box out of a canvas and return a JPEG data URL.
export function cropCanvas(canvas, box, quality = 0.86) {
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(box.w));
  out.height = Math.max(1, Math.round(box.h));
  const ctx = out.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(canvas, box.x, box.y, box.w, box.h, 0, 0, out.width, out.height);
  return out.toDataURL('image/jpeg', quality);
}

// Born-digital PDF: the largest embedded picture on the page, with its exact place.
// Returns { x, y, w, h } in viewport pixels at the given scale, or null.
export async function findPdfImageBox(pdfjs, page, scale) {
  try {
    const ops = await Promise.race([page.getOperatorList(), new Promise((r) => setTimeout(() => r(null), 3000))]);
    if (!ops || !ops.fnArray) return null;
    const OPS = pdfjs.OPS;
    const vp = page.getViewport({ scale: 1 });
    let best = null;
    const stack = [];
    for (let i = 0; i < ops.fnArray.length; i++) {
      const fn = ops.fnArray[i];
      const args = ops.argsArray[i];
      if (fn === OPS.save) stack.push(null);
      else if (fn === OPS.restore) stack.pop();
      else if (fn === OPS.transform) {
        const m = args;
        if (Array.isArray(m) && m.length >= 6 && stack.length) stack[stack.length - 1] = m;
      } else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject || fn === OPS.paintImageMaskXObject) {
        const m = stack.length ? stack[stack.length - 1] : null;
        let box = null;
        if (m) {
          const [a, b, c, d, e, f] = m;
          const xs = [e, e + a, e + c, e + a + c].map((v) => v * scale);
          const ys = [f, f + b, f + d, f + b + d].map((v) => v * scale);
          const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
          box = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
        } else {
          const w = args?.width || args?.[0]?.width, h = args?.height || args?.[0]?.height;
          if (w && h) box = { x: 0, y: 0, w: w * scale, h: h * scale };
        }
        if (box && box.w > vp.width * scale * 0.15 && box.h > vp.height * scale * 0.1) {
          if (!best || box.w * box.h > best.w * best.h) best = box;
        }
      }
    }
    if (!best) return null;
    return {
      x: Math.max(0, Math.round(best.x)), y: Math.max(0, Math.round(best.y)),
      w: Math.round(best.w), h: Math.round(best.h),
    };
  } catch {
    return null;
  }
}

// The PDF reader, from our own build (same worker address the upload path uses).
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
let pdfJsPromise = null;
export function openPdf(pdfjs, data) {
  // Another part of the app may reset the worker address while it reads the book in the
  // background, so the address is set right before each open and the open is retried once.
  const open = () => {
    // A worker of our own: the upload path resets the shared worker address while it reads the
    // book in the background, and a port is not touched by it.
    if (!pdfjs.GlobalWorkerOptions.workerPort) {
      try { pdfjs.GlobalWorkerOptions.workerPort = new Worker('/pdf.worker.min.mjs', { type: 'module' }); } catch { pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs'; }
    }
    return pdfjs.getDocument({ data }).promise;
  };
  let lastErr = null;
  const attempt = (n) => open().catch((e) => {
    lastErr = e;
    if (n <= 0) throw e;
    return new Promise((r) => setTimeout(r, 600)).then(() => attempt(n - 1));
  });
  return attempt(5);
}

export async function loadPdfJsForPanels() {
  if (!pdfJsPromise) {
    pdfJsPromise = (async () => {
      let lib;
      try { lib = await import('pdfjs-dist'); } catch { await new Promise((r) => setTimeout(r, 500)); lib = await import('pdfjs-dist'); }
      return lib;
    })().catch((e) => { pdfJsPromise = null; throw e; });
  }
  return pdfJsPromise;
}

export async function stepsFromPage(text, lang, aiChatFn, aiReady) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const fallback = () => clean.split(/(?<=[.!?؟])\s+/).map((s) => s.trim()).filter((s) => s.length > 8).slice(0, 3).map((s) => s.split(/\s+/).slice(0, 6).join(' '));
  if (!aiReady || !aiChatFn) return fallback();
  try {
    const out = await aiChatFn([
      { role: 'system', content: 'You turn ONE page of a school book into 2 or 3 short picture steps. Use ONLY the page text. Reply with a JSON array only: ["short step (max 5 words)", "..."] in the same language as the text. No new facts.' },
      { role: 'user', content: clean.slice(0, 2500) },
    ], { arabic: /[\u0600-\u06FF]/.test(clean), max: 200 });
    const m = String(out || '').match(/\[[\s\S]*\]/);
    const arr = m ? JSON.parse(m[0]) : null;
    if (Array.isArray(arr) && arr.length) {
      const steps = arr.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 3);
      if (steps.length) return steps;
    }
  } catch { /* fall through */ }
  return fallback();
}

// A page worth a panel: it has a figure of its own, or real teachable text. Front matter
// (title page, preface, contents) produces no panel.
export function hasTeachableContent(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t) return false;
  const head = t.slice(0, 900).toLowerCase();
  // Front matter: title page, preface, contents, reviews, copyright.
  if (/\b(preface|contents|copyright|dedication|acknowledg|all rights reserved|printed in|published by|edition|this work|this book|the author|review|press|monthly|journal|volume)\b/.test(head)) return false;
  const words = t.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  const longSentences = t.split(/[.!?؟۔]\s+/).filter((x) => x.trim().split(/\s+/).length >= 8).length;
  return words >= 60 && longSentences >= 3;
}
