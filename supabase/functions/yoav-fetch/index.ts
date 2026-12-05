// yoav-fetch: brings a receipt from a link sent by SMS (Delek "קבלה ירוקה" and other Weezmo receipts,
// wee.ai/r/...). The browser cannot read another site itself, so this does it:
//   POST { url } -> { vendor, branch, vatNumber, date, total, vat, items:[{name,qty,total}], orderId, pdf (base64) }
// The link -> receipts.weezmo.com/cms.html?q=<id> -> /api/receipts/<id> (data) -> /api/receipts/signed/<receipt id> (PDF).

const ORIGINS = ['https://ofirkarl.github.io'];
const HOSTS = ['wee.ai', 'weezmo.com'];
const API = 'https://receipts.weezmo.com/api/receipts/';
const UA = { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36', 'Accept-Language': 'he-IL,he;q=0.9' };

function cors(req: Request) {
  const o = req.headers.get('origin') || '';
  return { 'Access-Control-Allow-Origin': ORIGINS.includes(o) ? o : ORIGINS[0], 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'content-type', 'Vary': 'Origin' };
}
const json = (req: Request, b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors(req), 'Content-Type': 'application/json' } });
const allowed = (u: URL) => u.protocol === 'https:' && HOSTS.some(h => u.hostname === h || u.hostname.endsWith('.' + h));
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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  if (req.method !== 'POST') return json(req, { error: 'method' }, 405);
  const o = req.headers.get('origin');
  if (o && !ORIGINS.includes(o)) return json(req, { error: 'origin' }, 403);
  let url: URL;
  try { url = new URL((await req.json()).url); } catch { return json(req, { error: 'bad_url' }, 400); }
  if (!allowed(url)) return json(req, { error: 'host_not_allowed' }, 400);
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
