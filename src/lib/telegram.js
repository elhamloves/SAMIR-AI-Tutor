// Telegram is the agent's gateway: one tap from the site links this student's Telegram to the same
// account they signed in with, so the plan, the mistakes and the coins are the same in both places.
// The link itself is written by the bot when the student presses Start (tg_link), not here.
import { supabase } from './supabaseClient.js';

function unwrap(data) {
  if (typeof data === 'string') {
    try { return JSON.parse(data); } catch { return null; }
  }
  return data;
}

export async function myTelegramLink() {
  try {
    const { data } = await supabase.rpc('tg_my_link');
    const raw = unwrap(data);
    return { linked: !!raw?.linked, label: raw?.label || null };
  } catch {
    return { linked: false, label: null };
  }
}

// Mints a one-time code for this student and takes them to the bot with it.
// Returns the code so the card can show it if the browser refuses to leave the page.
export async function openTelegramLink() {
  const { data, error } = await supabase.rpc('tg_make_code');
  if (error) throw new Error(error.message);
  const raw = unwrap(data);
  if (!raw?.ok || !raw?.code || !raw?.bot) throw new Error(raw?.error || 'no code');
  const url = `https://t.me/${raw.bot}?start=${raw.code}`;
  window.location.href = url;
  return raw.code;
}
