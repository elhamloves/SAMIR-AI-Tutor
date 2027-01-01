// Returns the VAPID public key the browser needs before it can create a push subscription.
// The public half of the pair is public by design - that is what the pair is for - and the private
// half never leaves the function environment. Read-only: it takes no input and changes nothing.
const cors: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' },
  });
}

function base64url(bytes: Uint8Array) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

Deno.serve((req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const parsed = JSON.parse(Deno.env.get('VAPID_KEYS') ?? '{}');
    const jwk = parsed?.publicKey ?? parsed;
    if (!jwk?.x || !jwk?.y) return json({ error: 'no public key' }, 500);
    const key = crypto.subtle.importKey(
      'jwk',
      { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y, ext: true },
      { name: 'ECDSA', namedCurve: 'P-256' },
      true,
      ['verify'],
    );
    return key.then(async (k) => {
      const raw = new Uint8Array(await crypto.subtle.exportKey('raw', k));
      return json({ key: base64url(raw) });
    }).catch((e) => json({ error: String((e as Error)?.message ?? e) }, 500));
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e) }, 500);
  }
});
