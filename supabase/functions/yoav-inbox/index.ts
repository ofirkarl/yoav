// yoav-inbox: receipt SMS (any SMS with a link) forwarded from the phone (by an automation app such as MacroDroid) wait here
// until the yoav app opens and imports them. Each phone has its own secret key (k), made by the app and
// kept in the user's Drive; only a hash of it is stored here.
//   POST ?k=KEY  body: the SMS text (plain, JSON {text}, or form text=)  -> { ok }   (from the phone)
//   GET  ?k=KEY                                                         -> [{ id, body, created_at }] (from the app)
//   DELETE ?k=KEY&id=ID                                                 -> { ok }   (from the app, once imported)

const ORIGINS = ['https://yoav.ofiwan.com', 'https://ofirkarl.github.io'];
const LINK = /https?:\/\/[^\s/]+\.[^\s]+/i; // any receipt SMS with a link (the phone forwards those with the word קבלה or חשבונית)
const DB = Deno.env.get('SUPABASE_URL') + '/rest/v1/sms_inbox';
const SK = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const H = { apikey: SK, Authorization: 'Bearer ' + SK, 'Content-Type': 'application/json' };

function cors(req: Request) {
  const o = req.headers.get('origin') || '';
  return { 'Access-Control-Allow-Origin': ORIGINS.includes(o) ? o : ORIGINS[0], 'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS', 'Access-Control-Allow-Headers': 'content-type', 'Vary': 'Origin' };
}
const json = (req: Request, b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors(req), 'Content-Type': 'application/json' } });
async function hash(k: string) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('yoav-inbox:' + k)));
  return [...d].map(b => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  const u = new URL(req.url);
  const k = u.searchParams.get('k') || '';
  if (!/^[A-Za-z0-9_-]{24,64}$/.test(k)) return json(req, { error: 'bad_key' }, 401);
  const kh = await hash(k);

  if (req.method === 'POST') {
    const raw = (await req.text()).slice(0, 4000);
    let text = raw;
    try { const j = JSON.parse(raw); if (j && typeof j === 'object') text = String(j.text || j.message || j.body || raw); } catch { /* plain text */ }
    if (!LINK.test(text)) { for (const [, v] of new URLSearchParams(raw)) if (LINK.test(v)) { text = v; break; } }
    if (!LINK.test(text)) { try { const d = decodeURIComponent(raw.replace(/\+/g, ' ')); if (LINK.test(d)) text = d; } catch { /* keep */ } }
    if (!LINK.test(text)) {
      console.log('inbox 422', JSON.stringify({ ct: req.headers.get('content-type'), len: raw.length, head: raw.slice(0, 80).replace(/\d{4,}/g, '#') }));
      return json(req, { error: 'no_receipt_link' }, 422);
    }
    const recent = await fetch(DB + '?select=id&kh=eq.' + kh + '&created_at=gt.' + new Date(Date.now() - 864e5).toISOString(), { headers: H }).then(r => r.json()).catch(() => []);
    if (Array.isArray(recent) && recent.length >= 50) return json(req, { error: 'too_many' }, 429);
    const r = await fetch(DB, { method: 'POST', headers: { ...H, Prefer: 'return=minimal' }, body: JSON.stringify({ kh, body: text.slice(0, 2000) }) });
    return r.ok ? json(req, { ok: true }) : json(req, { error: 'store_failed' }, 500);
  }
  if (req.method === 'GET') {
    const r = await fetch(DB + '?select=id,body,created_at&kh=eq.' + kh + '&order=created_at.asc&limit=50', { headers: H });
    return json(req, r.ok ? await r.json() : [], r.ok ? 200 : 500);
  }
  if (req.method === 'DELETE') {
    const id = parseInt(u.searchParams.get('id') || '', 10);
    if (!id) return json(req, { error: 'bad_id' }, 400);
    const r = await fetch(DB + '?kh=eq.' + kh + '&id=eq.' + id, { method: 'DELETE', headers: H });
    return json(req, { ok: r.ok }, r.ok ? 200 : 500);
  }
  return json(req, { error: 'method' }, 405);
});
