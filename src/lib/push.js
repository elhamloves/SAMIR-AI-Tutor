// Real push notifications for the daily reminder.
//
// The server already knows how to send: daily-nudge picks the students whose own local clock reached
// their learned hour and pushes to every row in push_subscriptions. What was missing is the browser
// side: a service worker, and a subscription stored for this student. That is all this file does, so
// the sender stays exactly as it is.
import { supabase } from './supabaseClient.js';

const FN_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/vapid-public`;

// 'on' | 'ask' | 'blocked' | 'unsupported'
export function pushState() {
  if (typeof window === 'undefined') return 'unsupported';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  return Notification.permission === 'granted' ? 'on' : 'ask';
}

function keyToBytes(base64url) {
  const pad = base64url.length % 4 ? '='.repeat(4 - (base64url.length % 4)) : '';
  const raw = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

async function serverKey() {
  const res = await fetch(FN_URL, { headers: { apikey: import.meta.env.VITE_SUPABASE_ANON_KEY } });
  if (!res.ok) throw new Error(`key ${res.status}`);
  const body = await res.json();
  if (!body || !body.key) throw new Error('no key');
  return keyToBytes(body.key);
}

// Asks for permission, subscribes this browser, and stores the subscription for this student.
// Returns { ok: true } or { ok: false, reason } - never throws for a permission the browser refuses.
export async function subscribeToNudges(userId) {
  if (!userId) return { ok: false, reason: 'signed-out' };
  if (pushState() === 'unsupported') return { ok: false, reason: 'unsupported' };
  const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  if (permission !== 'granted') return { ok: false, reason: permission === 'denied' ? 'blocked' : 'declined' };

  const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  await navigator.serviceWorker.ready;

  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: await serverKey() });
  }
  const json = sub.toJSON();
  if (!json.endpoint || !json.keys || !json.keys.p256dh || !json.keys.auth) return { ok: false, reason: 'no-subscription' };

  const { error } = await supabase.from('push_subscriptions').upsert({
    user_id: userId,
    endpoint: json.endpoint,
    p256dh: json.keys.p256dh,
    auth: json.keys.auth,
    user_agent: navigator.userAgent.slice(0, 200),
    disabled: false,
  }, { onConflict: 'endpoint' });
  if (error) return { ok: false, reason: error.message };
  return { ok: true };
}
