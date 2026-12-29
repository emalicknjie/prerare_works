// GET → the latest vr-fix requests with their state, preview URL and whether they can be undone.
import { env, json, authed, gh, branch, missing } from '../lib/common.mjs';

async function previewState(pr, url) {
  // Netlify reports deploy previews as commit statuses (and check runs); fall back to asking the preview URL itself.
  const st = await gh(`/commits/${pr.head.sha}/status`);
  const s = st.ok && (st.data.statuses || []).find(x => /deploy-preview/i.test(x.context));
  if (s) return s.state === 'success' ? 'ready' : (s.state === 'failure' || s.state === 'error') ? 'failed' : 'building';
  const cr = await gh(`/commits/${pr.head.sha}/check-runs`);
  const c = cr.ok && (cr.data.check_runs || []).find(x => /deploy.?preview|netlify/i.test(x.name));
  if (c) return c.status !== 'completed' ? 'building' : c.conclusion === 'success' ? 'ready' : 'failed';
  try { const h = await fetch(url, { method: 'HEAD' }); return h.ok ? 'ready' : 'building'; } catch (e) { return 'building'; }
}

export default async (req, context) => {
  const miss = missing(['VR_PASS', 'GH_TOKEN', 'GH_REPO']);
  if (miss.length) return json({ error: 'Netlify is missing: ' + miss.join(', ') }, 500);
  if (!authed(req)) return json({ error: 'passphrase rejected' }, 401);
  const site = (context && context.site && context.site.name) || env('SITE_NAME') || '';
  const [is, ps, ref] = await Promise.all([
    gh('/issues?state=all&per_page=30&sort=created&direction=desc'),
    gh('/pulls?state=all&per_page=40&sort=created&direction=desc'),
    gh(`/git/ref/heads/${branch()}`)
  ]);
  if (!is.ok) return json({ error: 'GitHub said ' + is.status + ' (check GH_TOKEN and GH_REPO)' }, 502);
  const head = ref.ok ? ref.data.object.sha : '';
  const prs = ps.ok ? ps.data : [];
  const mine = is.data.filter(i => !i.pull_request && (i.labels.some(l => l.name === 'vr-fix') || /^VR:\s/.test(i.title))).slice(0, 8);
  const items = await Promise.all(mine.map(async i => {
    const labels = i.labels.map(l => l.name);
    const pr = prs.find(p => p.head.ref === 'vr-fix-' + i.number);
    const it = { issue: i.number, title: i.title.replace(/^VR:\s*/, ''), pr: pr ? pr.number : null, state: 'working', preview: null, undo: false };
    if (pr) {
      it.preview = site ? `https://deploy-preview-${pr.number}--${site}.netlify.app/` : null;
      if (pr.merged_at) { it.state = labels.includes('undone') ? 'undone' : 'shipped'; it.undo = it.state === 'shipped' && pr.merge_commit_sha === head; }
      else if (pr.state === 'closed') it.state = 'discarded';
      else it.state = it.preview ? await previewState(pr, it.preview) : 'building';
    } else if (labels.includes('vr-failed')) it.state = 'runfailed';
    else if (labels.includes('vr-nochange')) it.state = 'nochange';
    else if (i.state === 'closed') it.state = 'discarded';
    return it;
  }));
  return json({ items, head: head.slice(0, 7), site: (context && context.site && context.site.url) || '' });
};
