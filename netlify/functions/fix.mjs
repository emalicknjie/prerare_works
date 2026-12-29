// POST { audio: base64, mime, seconds, context } → transcribe → GitHub issue labelled vr-fix (which starts Claude Code).
import { env, json, authed, gh, missing } from '../lib/common.mjs';

let labelReady = false;
const HINT = 'Feedback on a WebXR 3D model of a clinic in a Meta Quest headset: tabletop, step inside, passthrough, caption panel, menu, waiting hall, records, Stage 1, Stage 2, Stage 3, review room, adjudicator, calibration, inspection, lounge, deployment, essential thrombocythemia, Huntington disease.';

export default async req => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const miss = missing(['VR_PASS', 'GH_TOKEN', 'GH_REPO', 'OPENAI_API_KEY']);
  if (miss.length) return json({ error: 'Netlify is missing: ' + miss.join(', ') }, 500);
  if (!authed(req)) return json({ error: 'passphrase rejected' }, 401);
  let b; try { b = await req.json(); } catch (e) { return json({ error: 'bad request' }, 400); }

  const audio = Buffer.from(String(b.audio || ''), 'base64');
  if (audio.length < 1500) return json({ error: 'recording was empty' }, 400);
  if (audio.length > 4_000_000) return json({ error: 'recording too long' }, 413);
  const mime = String(b.mime || 'audio/webm').split(';')[0];
  const ext = mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm';

  // speech to text (the Quest Browser has no built-in speech recognition)
  const fd = new FormData();
  fd.append('file', new Blob([audio], { type: mime }), 'note.' + ext);
  fd.append('model', env('STT_MODEL') || 'whisper-1');
  fd.append('prompt', HINT);
  const t = await fetch('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: 'Bearer ' + env('OPENAI_API_KEY') }, body: fd });
  let tj = {}; try { tj = await t.json(); } catch (e) { }
  if (!t.ok) return json({ error: 'transcription failed: ' + ((tj.error && tj.error.message) || t.status) }, 502);
  const text = String(tj.text || '').trim();
  if (!text) return json({ error: 'heard nothing' }, 422);

  if (!labelReady) { await gh('/labels', { method: 'POST', body: { name: 'vr-fix', color: 'c96a4b', description: 'Voice note from the headset; Claude Code picks it up' } }); labelReady = true; }  // 422 if it exists: fine

  const ctx = b.context && typeof b.context === 'object' ? b.context : {};
  const short = text.length > 70 ? text.slice(0, 68).replace(/\s+\S*$/, '') + '…' : text;
  const body = [
    '> ' + text.replace(/\n+/g, '\n> '),
    '',
    `Spoken in the headset (${Number(b.seconds) || '?'} s) and transcribed automatically, so some words may be misheard.`,
    '',
    '### Where I was',
    '```json',
    JSON.stringify(ctx, null, 2).slice(0, 6000),
    '```'
  ].join('\n');
  const r = await gh('/issues', { method: 'POST', body: { title: 'VR: ' + short, body, labels: ['vr-fix'] } });
  if (!r.ok) return json({ error: 'GitHub refused the issue (' + r.status + ')' }, 502);
  // GitHub can silently drop labels set at creation; add it again explicitly (harmless if already there)
  if (!(r.data.labels || []).some(l => l.name === 'vr-fix')) await gh(`/issues/${r.data.number}/labels`, { method: 'POST', body: { labels: ['vr-fix'] } });
  return json({ issue: r.data.number, text });
};
