// yoav-auth: keeps the app signed in to Google.
// The app gets a one-time code from Google; this function swaps it (with the client secret, which
// only lives here) for a 1-hour access token and a long-lived refresh token. The refresh token goes
// back to the app encrypted, so only this function can use it, and nothing is stored on the server.
//   GET                          -> { ready }  (false until GOOGLE_CLIENT_SECRET is set)
//   POST { op: 'exchange', code } -> { access_token, expires_in, rt } or { retry: true }
//   POST { op: 'refresh', rt }    -> { access_token, expires_in } or 401 { error: 'invalid_grant' }

const CLIENT_ID = '252123152123-6t9s10i0tu948u5h83vfg4prp3had4gs.apps.googleusercontent.com';
const ORIGINS = ['https://yoav.ofiwan.com', 'https://ofirkarl.github.io'];
const SECRET = () => Deno.env.get('GOOGLE_CLIENT_SECRET') || '';

function cors(req: Request) {
  const o = req.headers.get('origin') || '';
  return {
    'Access-Control-Allow-Origin': ORIGINS.includes(o) ? o : ORIGINS[0],
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'content-type, authorization, apikey, x-client-info',
    'Vary': 'Origin',
  };
}
const json = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'Content-Type': 'application/json' } });

async function key() {
  const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('yoav-rt:' + SECRET()));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
async function seal(text: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(), new TextEncoder().encode(text)));
  return b64(iv) + '.' + b64(ct);
}
async function open(sealed: string) {
  const [iv, ct] = sealed.split('.');
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await key(), unb64(ct)));
}

async function google(params: Record<string, string>) {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: SECRET(), ...params }),
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  if (req.method === 'GET') return json(req, { ready: !!SECRET() });
  if (req.method !== 'POST') return json(req, { error: 'method' }, 405);
  const o = req.headers.get('origin');
  if (o && !ORIGINS.includes(o)) return json(req, { error: 'origin' }, 403);
  if (!SECRET()) return json(req, { error: 'not_configured' }, 503);

  let input: { op?: string; code?: string; rt?: string };
  try { input = await req.json(); } catch { return json(req, { error: 'bad_request' }, 400); }

  if (input.op === 'exchange' && input.code) {
    const g = await google({ code: input.code, grant_type: 'authorization_code', redirect_uri: 'postmessage' });
    if (g.status !== 200) return json(req, { error: g.body.error || 'exchange_failed', detail: g.body.error_description }, 400);
    if (!g.body.refresh_token) {
      // Google gives a refresh token only on a fresh grant: drop the old grant so the next sign-in gets one.
      await fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(g.body.access_token), { method: 'POST' }).catch(() => {});
      return json(req, { retry: true });
    }
    return json(req, { access_token: g.body.access_token, expires_in: g.body.expires_in, rt: await seal(g.body.refresh_token) });
  }

  if (input.op === 'refresh' && input.rt) {
    let rt: string;
    try { rt = await open(input.rt); } catch { return json(req, { error: 'invalid_grant' }, 401); }
    const g = await google({ refresh_token: rt, grant_type: 'refresh_token' });
    if (g.body.error === 'invalid_grant') return json(req, { error: 'invalid_grant' }, 401);
    if (g.status !== 200) return json(req, { error: g.body.error || 'google_' + g.status }, 502);
    return json(req, { access_token: g.body.access_token, expires_in: g.body.expires_in });
  }

  return json(req, { error: 'bad_request' }, 400);
});
