// yoav-fetch: brings a receipt from a link sent by SMS (Delek "קבלה ירוקה" and other Weezmo receipts,
// wee.ai/r/...). The browser cannot read another site itself, so this does it:
//   POST { url } -> { vendor, branch, vatNumber, date, total, vat, items:[{name,qty,total}], orderId, pdf (base64) }
// The link -> receipts.weezmo.com/cms.html?q=<id> -> /api/receipts/<id> (data) -> /api/receipts/signed/<receipt id> (PDF).
// Any other link (needs the app's Google sign-in, so this is not an open proxy):
//   POST { url, token } -> { kind:'file', type, b64, url } when the link, or a PDF the page links to, is a document,
//                          { kind:'page', url, title } when it is a web page with no file to take.

const ORIGINS = ['https://yoav.ofiwan.com', 'https://ofirkarl.github.io'];
const HOSTS = ['wee.ai', 'weezmo.com'];
const API = 'https://receipts.weezmo.com/api/receipts/';
const UA = { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36', 'Accept-Language': 'he-IL,he;q=0.9' };

function cors(req: Request) {
  const o = req.headers.get('origin') || '';
  return { 'Access-Control-Allow-Origin': ORIGINS.includes(o) ? o : ORIGINS[0], 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'content-type', 'Vary': 'Origin' };
}
const json = (req: Request, b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors(req), 'Content-Type': 'application/json' } });
const allowed = (u: URL) => u.protocol === 'https:' && HOSTS.some(h => u.hostname === h || u.hostname.endsWith('.' + h));
const CLIENT_ID = '252123152123-6t9s10i0tu948u5h83vfg4prp3had4gs.apps.googleusercontent.com';
const MAX = 15 * 1024 * 1024;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function resolve(u: URL): Promise<URL> {
  for (let i = 0; i < 8; i++) {
    if (!allowed(u)) throw new Error('host_not_allowed');
    if (u.searchParams.get('q')) return u;
    const r = await fetch(u, { redirect: 'manual', headers: UA });
    const loc = r.headers.get('location');
    if (r.status >= 300 && r.status < 400 && loc) { u = new URL(loc, u); continue; }
    return u;
  }
  throw new Error('too_many_redirects');
}
const num = (v: unknown) => { const n = typeof v === 'number' ? v : parseFloat(String(v ?? '')); return isFinite(n) ? Math.round(n * 100) / 100 : null; };

async function signedIn(token: string) {
  if (!token) return false;
  const r = await fetch('https://oauth2.googleapis.com/tokeninfo?access_token=' + encodeURIComponent(token)).catch(() => null);
  if (!r || !r.ok) return false;
  const j = await r.json().catch(() => ({}));
  return j.azp === CLIENT_ID || j.aud === CLIENT_ID;
}
const publicHost = (u: URL) => u.protocol === 'https:' && !/^(localhost|.*\.local|.*\.internal)$/i.test(u.hostname) && !/^[\d.]+$|:/.test(u.hostname);
async function get(u: URL) {
  for (let i = 0; i < 8; i++) {
    if (!publicHost(u)) throw new Error('host_not_allowed');
    const r = await fetch(u, { redirect: 'manual', headers: { ...UA, Accept: 'text/html,application/pdf,image/*,*/*' } });
    const loc = r.headers.get('location');
    if (r.status >= 300 && r.status < 400 && loc) { u = new URL(loc, u); continue; }
    return { r, u };
  }
  throw new Error('too_many_redirects');
}
const b64 = (buf: Uint8Array) => { let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000)); return btoa(s); };
const isDoc = (t: string) => /pdf|^image\//i.test(t);
async function generic(url: URL) {
  const { r, u } = await get(url);
  const type = (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const buf = new Uint8Array(await r.arrayBuffer());
  if (buf.length > MAX) return { error: 'too_big' };
  if (isDoc(type) || (buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46)) return { kind: 'file', type: isDoc(type) ? type : 'application/pdf', b64: b64(buf), url: u.href };
  const html = new TextDecoder().decode(buf);
  const title = ((html.match(/<title[^>]*>([^<]{0,120})/i) || [])[1] || '').trim();
  // a PDF the page links to or embeds
  const cands: string[] = [];
  for (const m of html.matchAll(/(?:href|src|data)\s*=\s*["']([^"']+)["']/gi)) {
    const v = m[1].replace(/&amp;/g, '&');
    if (/\.pdf(\?|#|$)|[?&/](pdf|download|print)\b|getpdf|downloadpdf|format=pdf/i.test(v)) cands.push(v);
  }
  for (const c of [...new Set(cands)].slice(0, 4)) {
    try {
      const x = await get(new URL(c, u));
      const t = (x.r.headers.get('content-type') || '').toLowerCase();
      const b = new Uint8Array(await x.r.arrayBuffer());
      if (b.length <= MAX && (t.includes('pdf') || (b[0] === 0x25 && b[1] === 0x50))) return { kind: 'file', type: 'application/pdf', b64: b64(b), url: x.u.href };
    } catch { /* next */ }
  }
  return { kind: 'page', url: u.href, title };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  if (req.method !== 'POST') return json(req, { error: 'method' }, 405);
  const o = req.headers.get('origin');
  if (o && !ORIGINS.includes(o)) return json(req, { error: 'origin' }, 403);
  let url: URL, token = '';
  try { const j = await req.json(); url = new URL(j.url); token = String(j.token || ''); } catch { return json(req, { error: 'bad_url' }, 400); }
  if (!allowed(url)) {
    if (!(await signedIn(token))) return json(req, { error: 'not_signed_in' }, 401);
    try { const g = await generic(url); return json(req, g, 'error' in g ? 413 : 200); }
    catch (e) { return json(req, { error: 'fetch_failed', detail: String(e).slice(0, 200) }, 502); }
  }
  try {
    const page = await resolve(url);
    const q = page.searchParams.get('q') || '';
    if (!ID.test(q)) return json(req, { error: 'no_receipt_id' }, 422);
    const d = await fetch(API + q + '?withTemplate=true&cookie=true', { headers: { ...UA, Accept: 'application/json', Referer: page.href } });
    const data = await d.json().catch(() => null);
    const r = data && data.receipt;
    if (!r || !r.id) return json(req, { error: 'not_found', detail: typeof data === 'string' ? data : '' }, 404);
    const b = r.tBusiness || {}, br = r.tBranch || {};
    const ad = Object.fromEntries((r.additionalData || []).map((x: { key: string; value: string }) => [x.key, x.value]));
    const out: Record<string, unknown> = {
      id: r.id,
      vendor: b.businessName || b.businessNameEnglish || '',
      branch: ad.StoreName || br.branchName || '',
      vatNumber: br.vatNumber || '',
      date: r.createdDate || '',
      total: num(r.total),
      vat: num(r.vatTotal ?? r.vat),
      currency: b.currencyCode || 'ILS',
      orderId: r.orderID || r.transactionNumber || '',
      items: (r.items || []).slice(0, 40).map((x: { name: string; quantity: number; total: number; price: number }) => ({ name: String(x.name || '').slice(0, 60), qty: num(x.quantity), total: num(x.total ?? x.price) })),
    };
    const p = await fetch(API + 'signed/' + r.id, { headers: { ...UA, Referer: page.href } });
    if (p.ok && (p.headers.get('content-type') || '').includes('pdf')) {
      const buf = new Uint8Array(await p.arrayBuffer());
      let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      out.pdf = btoa(s);
    }
    return json(req, out);
  } catch (e) { return json(req, { error: 'fetch_failed', detail: String(e).slice(0, 200) }, 502); }
});
