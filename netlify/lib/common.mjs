// Shared helpers for the Claude-fix functions. Secrets come only from Netlify environment variables.
import { createHash, timingSafeEqual } from 'node:crypto';

export const env = k => (globalThis.Netlify && globalThis.Netlify.env && globalThis.Netlify.env.get(k)) ?? process.env[k];
export const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

// The page sends the passphrase in x-vr-pass. VR_PASS must be set (8+ characters) or every call is refused.
export function authed(req) {
  const want = env('VR_PASS') || '', got = req.headers.get('x-vr-pass') || '';
  if (want.length < 8) return false;
  const h = s => createHash('sha256').update(s).digest();
  return timingSafeEqual(h(want), h(got));
}

export const repo = () => env('GH_REPO');                 // "owner/name"
export const branch = () => env('GH_BRANCH') || 'main';

export async function gh(path, { method = 'GET', body } = {}) {
  const r = await fetch(`https://api.github.com/repos/${repo()}${path}`, {
    method,
    headers: { Authorization: `Bearer ${env('GH_TOKEN')}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'prerare-vr-fixes', ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  let data = null; try { data = await r.json(); } catch (e) { }
  return { ok: r.ok, status: r.status, data };
}

export function missing(keys) { return keys.filter(k => !env(k)); }
