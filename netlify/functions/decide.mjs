// POST { action: 'ship' | 'discard' | 'undo', pr } for pull requests made from vr-fix issues.
import { json, authed, gh, branch, missing } from '../lib/common.mjs';

export default async req => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const miss = missing(['VR_PASS', 'GH_TOKEN', 'GH_REPO']);
  if (miss.length) return json({ error: 'Netlify is missing: ' + miss.join(', ') }, 500);
  if (!authed(req)) return json({ error: 'passphrase rejected' }, 401);
  let b; try { b = await req.json(); } catch (e) { return json({ error: 'bad request' }, 400); }
  const n = Number(b.pr);
  if (!Number.isInteger(n) || n < 1) return json({ error: 'bad pull request number' }, 400);
  const p = await gh(`/pulls/${n}`);
  if (!p.ok) return json({ error: 'pull request not found' }, 404);
  const pr = p.data, ref = pr.head.ref;
  if (!/^vr-fix-\d+$/.test(ref)) return json({ error: 'only VR fix pull requests can be changed from the headset' }, 403);
  const issue = Number(ref.slice(7));

  if (b.action === 'ship') {
    if (pr.state !== 'open') return json({ error: 'already ' + (pr.merged_at ? 'shipped' : 'closed') }, 409);
    const m = await gh(`/pulls/${n}/merge`, { method: 'PUT', body: { merge_method: 'squash', commit_title: `${pr.title} (#${n})` } });
    if (!m.ok) return json({ error: 'merge refused (' + m.status + '): ' + ((m.data && m.data.message) || '') }, 409);
    await gh(`/git/refs/heads/${ref}`, { method: 'DELETE' });
    return json({ ok: true, sha: m.data.sha });
  }
  if (b.action === 'discard') {
    if (pr.state === 'open') await gh(`/pulls/${n}`, { method: 'PATCH', body: { state: 'closed' } });
    await gh(`/git/refs/heads/${ref}`, { method: 'DELETE' });
    await gh(`/issues/${issue}`, { method: 'PATCH', body: { state: 'closed', state_reason: 'not_planned' } });
    return json({ ok: true });
  }
  if (b.action === 'undo') {
    // Only the most recent change can be undone: put back the files exactly as they were before it, as a new commit.
    if (!pr.merged_at) return json({ error: 'not shipped' }, 409);
    const ref0 = await gh(`/git/ref/heads/${branch()}`);
    const head = ref0.data && ref0.data.object.sha;
    if (head !== pr.merge_commit_sha) return json({ error: 'only the latest shipped change can be undone, once' }, 409);
    const c = await gh(`/git/commits/${head}`);
    const parent = c.data && c.data.parents[0] && c.data.parents[0].sha;
    const pc = parent && await gh(`/git/commits/${parent}`);
    if (!pc || !pc.ok) return json({ error: 'could not read the previous version' }, 502);
    const nc = await gh('/git/commits', { method: 'POST', body: { message: `Undo VR fix #${n}: ${pr.title}`, tree: pc.data.tree.sha, parents: [head] } });
    if (!nc.ok) return json({ error: 'could not create the undo commit' }, 502);
    const up = await gh(`/git/refs/heads/${branch()}`, { method: 'PATCH', body: { sha: nc.data.sha, force: false } });
    if (!up.ok) return json({ error: 'could not update ' + branch() + ' (' + up.status + ')' }, 409);
    await gh('/labels', { method: 'POST', body: { name: 'undone', color: '6c7a84' } });   // 422 if it exists: fine
    await gh(`/issues/${issue}/labels`, { method: 'POST', body: { labels: ['undone'] } });
    return json({ ok: true, sha: nc.data.sha });
  }
  return json({ error: 'unknown action' }, 400);
};
