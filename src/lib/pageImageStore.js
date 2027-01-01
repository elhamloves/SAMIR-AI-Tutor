// Page images kept on the server so a panel made on Monday still works on Wednesday and on
// another device. Storage bucket: samir-books, path <user_id>/<pdf_id>/p<page>.jpg
// Table: public.pdf_page_images (user_id, pdf_id, page_no, storage_path, width, height, bytes).
import { supabase } from './supabaseClient';

const BUCKET = 'samir-books';

async function currentUser() {
  try { const { data } = await supabase.auth.getSession(); return data?.session?.user || null; } catch { return null; }
}

export async function savePageImage(pdfId, pageNo, dataUrl, meta = {}) {
  const user = await currentUser();
  if (!user || !pdfId || !pageNo || !dataUrl) return { ok: false };
  try {
    const blob = await (await fetch(dataUrl)).blob();
    const path = `${user.id}/${pdfId}/p${pageNo}.jpg`;
    const up = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: true });
    if (up.error) return { ok: false, reason: up.error.message };
    const { error } = await supabase.from('pdf_page_images').upsert({
      user_id: user.id, pdf_id: pdfId, page_no: pageNo, storage_path: path,
      width: meta.width || null, height: meta.height || null, bytes: blob.size,
    }, { onConflict: 'user_id,pdf_id,page_no' });
    if (error) return { ok: false, reason: error.message };
    return { ok: true, path };
  } catch (e) { return { ok: false, reason: e?.message || String(e) }; }
}

export async function getPageImageUrl(pdfId, pageNo) {
  const user = await currentUser();
  if (!user || !pdfId || !pageNo) return null;
  try {
    const { data } = await supabase.from('pdf_page_images')
      .select('storage_path').eq('user_id', user.id).eq('pdf_id', pdfId).eq('page_no', pageNo).maybeSingle();
    if (!data?.storage_path) return null;
    const { data: signed } = await supabase.storage.from(BUCKET).createSignedUrl(data.storage_path, 3600);
    return signed?.signedUrl || null;
  } catch { return null; }
}
