// The Afterlife REST API. Zero dependencies (Node >= 22.13: built-in http, crypto, SQLite).
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
try { process.loadEnvFile(path.join(__dirname, '.env')); } catch { /* no .env file: use the shell environment */ }
const { open, hash } = require('./db');
const ai = require('./ai');

function loadSecret() {
  const env = process.env.JWT_SECRET;
  if (env && env.length >= 16) return env;
  if (process.env.NODE_ENV === 'production') throw new Error('Set JWT_SECRET (16+ characters) in production.');
  const file = path.join(__dirname, '.jwt-secret');
  try { return fs.readFileSync(file, 'utf8'); } catch { const s = crypto.randomBytes(32).toString('hex'); fs.writeFileSync(file, s, { mode: 0o600 }); return s; }
}
const SECRET = loadSecret();
const devTokens = () => process.env.SHOW_DEV_TOKENS === '1' && process.env.NODE_ENV !== 'production';
const PORT = process.env.PORT || 3000;
const db = open();

/* ---------- helpers ---------- */
class HttpError extends Error { constructor(status, message, fields) { super(message); this.status = status; this.fields = fields; } }
const fail = (s, m, f) => { throw new HttpError(s, m, f); };
const q1 = (sql, ...a) => db.prepare(sql).get(...a);
const qa = (sql, ...a) => db.prepare(sql).all(...a);
const run = (sql, ...a) => db.prepare(sql).run(...a);
const now = () => new Date().toISOString();
const J = (s, d = []) => { try { return JSON.parse(s); } catch { return d; } };
const initials = (n = '') => n.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase();
const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
const sign = (u, days = 7) => { const b = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: u.id, role: u.role, exp: Math.floor(Date.now() / 1000) + days * 86400 })}`; return `${b}.${crypto.createHmac('sha256', SECRET).update(b).digest('base64url')}`; };
const verify = (t) => { const [h, p, s] = (t || '').split('.'); if (!s) return null; const ok = crypto.createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url'); const a = Buffer.from(s), z = Buffer.from(ok); if (a.length !== z.length || !crypto.timingSafeEqual(a, z)) return null; const d = JSON.parse(Buffer.from(p, 'base64url')); return d.exp > Date.now() / 1000 ? d : null; };
const checkPw = (pw, stored) => { const [s, h] = stored.split(':'); return crypto.timingSafeEqual(crypto.scryptSync(pw, s, 32), Buffer.from(h, 'hex')); };
const need = (b, fields) => { const miss = {}; fields.forEach((f) => { if (b[f] === undefined || b[f] === null || String(b[f]).trim() === '') miss[f] = 'Required'; }); if (Object.keys(miss).length) fail(422, 'Please fill in the required fields.', miss); };
const strings = (b, fields) => fields.forEach((f) => { if (typeof b[f] !== 'string') fail(422, 'Please fill in the required fields.', { [f]: 'Required' }); });
const paging = (qs, per = 6) => { const page = Math.max(1, +qs.page || 1), size = Math.min(50, Math.max(1, +qs.per_page || per)); return { page, size, off: (page - 1) * size }; };
const pageOut = (items, total, p) => ({ items, page: p.page, perPage: p.size, total, pages: Math.max(1, Math.ceil(total / p.size)), showing: total ? `Showing ${p.off + 1}–${p.off + items.length} of ${total}` : 'Showing 0' });
const notify = (uid, type, title, body, link) => run('INSERT INTO notifications(user_id,type,title,body,link,created) VALUES(?,?,?,?,?,?)', uid, type, title, body, link, now());
const logAct = (pid, uid, text, link) => run('INSERT INTO activity(project_id,user_id,text,link,created) VALUES(?,?,?,?,?)', pid, uid, text, link, now());

/* ---------- serializers & permissions ---------- */
const userPub = (u) => u && { id: u.id, name: u.name, initials: initials(u.name), role: u.role, title: u.title };
const userFull = (u) => ({ ...userPub(u), email: u.email, skills: J(u.skills), hours: u.hours, bio: u.bio, location: u.location, github: u.github, website: u.website, status: u.status, joined: u.joined });
const getUser = (id) => q1('SELECT * FROM users WHERE id=?', id);
const revival = (p) => { const built = J(p.built).length; const recent = q1('SELECT 1 x FROM commits WHERE project_id=? AND created > ?', p.id, new Date(Date.now() - 30 * 864e5).toISOString()); return Math.min(100, Math.round(p.completion * 0.4 + (p.docs ? 20 : 0) + (p.tests > 0 ? 15 : 0) + (recent ? 10 : 0) + (built >= 3 ? 10 : 0))); };
const proj = (p) => ({ id: p.id, title: p.title, description: p.description, category: p.category, tech: J(p.tech), completion: p.completion, status: p.status, license: p.license, copyright: p.copyright, owner: userPub(getUser(p.owner_id)), repoUrl: p.repo_url, docs: p.docs, pausedReason: p.paused_reason, built: J(p.built), todo: J(p.todo), revivalScore: revival(p), updated: p.updated });
const getProject = (id) => q1('SELECT * FROM projects WHERE id=?', +id) || fail(404, 'Project not found.');
const access = (p, u) => { const m = u && q1('SELECT * FROM members WHERE project_id=? AND user_id=?', p.id, u.id); const admin = u?.role === 'admin', owner = u?.id === p.owner_id; return { owner, admin, member: !!m || owner, manage: owner || admin || !!m?.can_manage, contribute: owner || !!m?.can_contribute, read: owner || admin || !!m || ['open', 'revival'].includes(p.status) }; };
const seeProject = (id, u) => { const p = getProject(id); if (!access(p, u).read) fail(404, 'Project not found.'); return p; };
const needManage = (p, u) => { if (!access(p, u).manage) fail(403, 'Only project owners and maintainers can do this.'); };
const memberRow = (m, showEmail = true) => { const u = getUser(m.user_id); return { user: userPub(u), email: showEmail ? u.email : undefined, role: m.role, read: !!m.can_read, contribute: !!m.can_contribute, manage: !!m.can_manage, locked: m.role === 'owner' }; };
const task = (t, p) => { const pr = p || q1('SELECT prefix FROM projects WHERE id=?', t.project_id); return { id: t.id, key: `${pr.prefix}-${t.num}`, projectId: t.project_id, title: t.title, description: t.description, status: t.status, priority: t.priority, assignee: userPub(getUser(t.assignee_id)), due: t.due, criteria: J(t.criteria), criteriaDone: J(t.criteria).filter((c) => c.done).length, prNumber: t.pr_number, created: t.created, updated: t.updated }; };
const requestRow = (r) => { const p = q1('SELECT * FROM projects WHERE id=?', r.project_id), a = getUser(r.user_id); return { id: r.id, kind: r.kind, project: p && { id: p.id, title: p.title, license: p.license, tech: J(p.tech), owner: userPub(getUser(p.owner_id)) }, applicant: { ...userPub(a), name: r.applicant_name || a.name, skills: J(r.skills), experience: r.experience || a.title }, plan: r.plan, hours: r.hours, status: r.status, note: r.note, licenseAccepted: r.license_accepted_at ? { license: r.license_name, at: r.license_accepted_at } : null, created: r.created, decided: r.decided }; };

/* ---------- router ---------- */
const routes = [];
const route = (method, pattern, opts, fn) => { if (typeof opts === 'function') { fn = opts; opts = {}; } routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), opts, fn }); };
const get = (p, o, f) => route('GET', p, o, f), post = (p, o, f) => route('POST', p, o, f), put = (p, o, f) => route('PUT', p, o, f), patch = (p, o, f) => route('PATCH', p, o, f), del = (p, o, f) => route('DELETE', p, o, f);
const AUTH = { auth: true }, ADMIN = { auth: true, admin: true };
const attempts = new Map();

/* ---------- AUTH (screens A06, A07) ---------- */
post('/api/auth/signup', ({ body: b }) => {
  need(b, ['name', 'email', 'password']); strings(b, ['name', 'email', 'password']); const err = {};
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email)) err.email = 'Enter a valid email address, such as maya@example.com.';
  if (!(b.password.length >= 8 && /\d/.test(b.password) && /[^A-Za-z0-9]/.test(b.password))) err.password = 'Use at least 8 characters, one number and one symbol.';
  if (!b.acceptTerms) err.acceptTerms = 'Please agree to the Terms and Community guidelines.';
  if (Object.keys(err).length) fail(422, 'Please fix the highlighted fields.', err);
  if (q1('SELECT 1 FROM users WHERE email=?', b.email.toLowerCase())) fail(409, 'An account with this email already exists.', { email: 'Already registered.' });
  const role = b.role === 'developer' ? 'developer' : 'owner';
  const id = run('INSERT INTO users(name,email,pass,role,joined) VALUES(?,?,?,?,?)', b.name.trim(), b.email.toLowerCase(), hash(b.password), role, now()).lastInsertRowid;
  const u = getUser(id); return { status: 201, data: { token: sign(u), user: userFull(u), next: role === 'owner' ? '/dashboard' : '/recommended' } };
});
post('/api/auth/login', ({ body: b, req }) => {
  const ip = req.socket.remoteAddress, hits = (attempts.get(ip) || []).filter((t) => t > Date.now() - 6e4); if (hits.length >= 20) fail(429, 'Too many attempts. Try again in a minute.'); attempts.set(ip, [...hits, Date.now()]);
  need(b, ['email', 'password']); strings(b, ['email', 'password']); const u = q1('SELECT * FROM users WHERE email=?', b.email.toLowerCase());
  if (!u || !checkPw(b.password, u.pass)) fail(401, 'Email or password is incorrect.');
  if (u.status === 'suspended') fail(403, 'This account is suspended.');
  return { token: sign(u, b.remember ? 30 : 1), user: userFull(u), next: u.role === 'admin' ? '/admin' : '/dashboard' };
});
post('/api/auth/forgot', ({ body: b }) => {
  need(b, ['email']); strings(b, ['email']); const u = q1('SELECT * FROM users WHERE email=?', b.email.toLowerCase()); const out = { sent: true, message: `Check ${b.email}. The link expires in 30 minutes.` };
  if (u) { const token = crypto.randomBytes(24).toString('hex'); run('INSERT INTO resets VALUES(?,?,?)', token, u.id, Date.now() + 30 * 6e4); if (process.env.NODE_ENV !== 'production') console.log(`[dev] password reset link: http://localhost:${PORT}/#reset/${token}`); if (devTokens()) out.devToken = token; }
  return out;
});
post('/api/auth/reset', ({ body: b }) => {
  need(b, ['token', 'password']); strings(b, ['token', 'password']); const r = q1('SELECT * FROM resets WHERE token=?', b.token);
  if (!r || r.expires < Date.now()) fail(400, 'This reset link is invalid or has expired.');
  if (b.password.length < 8) fail(422, 'Use at least 8 characters.', { password: 'Too short.' });
  run('UPDATE users SET pass=? WHERE id=?', hash(b.password), r.user_id); run('DELETE FROM resets WHERE token=?', b.token); return { reset: true };
});
get('/api/me', AUTH, ({ user }) => userFull(user));
patch('/api/me', AUTH, ({ user, body: b }) => {
  const f = { name: b.name, title: b.title, bio: b.bio, location: b.location, hours: b.hours, github: b.github, website: b.website, skills: b.skills && JSON.stringify(b.skills) };
  Object.entries(f).filter(([, v]) => v !== undefined).forEach(([k, v]) => run(`UPDATE users SET ${k}=? WHERE id=?`, v, user.id)); return userFull(getUser(user.id));
});
get('/api/users/:id', ({ params, user }) => { // B17 profile (own or someone else's)
  const u = getUser(params.id) || fail(404, 'User not found.'); const mine = qa(`SELECT p.* FROM projects p WHERE p.status IN ('open','revival') AND (p.owner_id=? OR p.id IN (SELECT project_id FROM members WHERE user_id=?)) ORDER BY updated DESC`, u.id, u.id);
  const done = q1(`SELECT COUNT(*) c FROM tasks WHERE assignee_id=? AND status='done'`, u.id).c, prs = q1(`SELECT COUNT(*) c FROM commits WHERE author=? AND state='merged'`, u.name).c;
  return { ...userFull(u), email: user?.id === u.id || user?.role === 'admin' ? u.email : undefined, openToCollaboration: true, projects: mine.map((p) => ({ ...proj(p), relation: p.owner_id === u.id ? 'Owner' : 'Contributor' })), contributions: { total: done + prs, tasksCompleted: done, prsMerged: prs, projects: mine.length },
    recent: qa('SELECT a.text,a.link,a.created,p.title project FROM activity a JOIN projects p ON p.id=a.project_id WHERE a.user_id=? ORDER BY a.created DESC LIMIT 5', u.id) };
});

/* ---------- PROJECTS: explore, details, publish, edit (A02, A03, B09-B13) ---------- */
get('/api/projects', ({ query: s }) => { // A02 Explore
  const w = [`p.status IN ('open','revival')`], a = [];
  if (s.q) { w.push('(p.title LIKE ? OR p.description LIKE ? OR p.tech LIKE ?)'); a.push(...Array(3).fill(`%${s.q}%`)); }
  if (s.tech && s.tech !== 'All') { w.push('p.tech LIKE ?'); a.push(`%"${s.tech}%`); }
  if (s.license && s.license !== 'All') { w.push('p.license=?'); a.push(s.license); }
  if (s.status === 'open' || s.status === 'revival') { w.push('p.status=?'); a.push(s.status); }
  if (s.completion) { const [lo, hi] = s.completion.split('-').map(Number); w.push('p.completion BETWEEN ? AND ?'); a.push(lo || 0, hi || 100); }
  const order = { completion: 'p.completion DESC', title: 'p.title ASC', updated: 'p.updated DESC' }[s.sort] || 'p.updated DESC', p = paging(s);
  const total = q1(`SELECT COUNT(*) c FROM projects p WHERE ${w.join(' AND ')}`, ...a).c;
  return pageOut(qa(`SELECT * FROM projects p WHERE ${w.join(' AND ')} ORDER BY ${order} LIMIT ? OFFSET ?`, ...a, p.size, p.off).map(proj), total, p);
});
get('/api/projects/:id', ({ params, user }) => { const p = seeProject(params.id, user), ac = access(p, user);
  const own = getUser(p.owner_id); return { ...proj(p), ownerDetails: { ...userPub(own), role: 'Original creator · Project owner' }, saved: !!(user && q1(`SELECT 1 x FROM saves WHERE user_id=? AND kind='project' AND ref_id=?`, user.id, p.id)), permissions: ac,
    myRequest: user ? (() => { const r = q1(`SELECT * FROM requests WHERE project_id=? AND user_id=? AND kind='project' ORDER BY id DESC`, p.id, user.id); return r ? requestRow(r) : null; })() : null, teamSize: q1('SELECT COUNT(*) c FROM members WHERE project_id=?', p.id).c }; });
const projectFields = (b) => ({ title: b.title, description: b.description, category: b.category, completion: b.completion === undefined ? undefined : Math.max(0, Math.min(100, parseInt(b.completion) || 0)), paused_reason: b.pausedReason, repo_url: b.repoUrl, docs: b.docs, license: b.license, copyright: b.copyright, tech: b.tech && JSON.stringify(b.tech), built: b.built && JSON.stringify(b.built), todo: b.todo && JSON.stringify(b.todo) });
const publishChecks = (p, b) => { const err = {}; ['title', 'description', 'category', 'repo_url', 'license', 'copyright'].forEach((k) => { if (!String(p[k] || '').trim()) err[k] = 'Required'; });
  if (!b.confirmOwnership) err.confirmOwnership = 'Confirm that you own this code or have permission to share it.'; if (!b.confirmSecrets) err.confirmSecrets = 'Confirm that you removed secrets and checked third-party licenses.';
  if (Object.keys(err).length) fail(422, 'Finish the license and ownership details to publish.', err); };
post('/api/projects', AUTH, ({ user, body: b }) => { // B10 / B11
  need(b, ['title']); strings(b, ['title']); const f = projectFields(b); if (b.publish) publishChecks({ license: 'MIT', copyright: user.name, ...Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined)) }, b); const prefix = b.title.replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase() || 'PR';
  const id = run('INSERT INTO projects(title,owner_id,status,prefix,created,updated,copyright,license) VALUES(?,?,?,?,?,?,?,?)', b.title.trim(), user.id, 'draft', prefix, now(), now(), user.name, 'MIT').lastInsertRowid;
  Object.entries(f).filter(([k, v]) => v !== undefined && k !== 'title').forEach(([k, v]) => run(`UPDATE projects SET ${k}=? WHERE id=?`, v, id));
  run('INSERT INTO members VALUES(?,?,?,1,1,1)', id, user.id, 'owner'); let p = getProject(id);
  if (b.publish) { run(`UPDATE projects SET status='open' WHERE id=?`, id); logAct(id, user.id, `${p.title} published`, `/projects/${id}`); p = getProject(id); }
  return { status: 201, data: { ...proj(p), message: b.publish ? `${p.title} is now visible in Explore.` : 'Draft saved. Finish license details to publish.' } };
});
put('/api/projects/:id', AUTH, ({ user, params, body: b }) => { const p = getProject(params.id); needManage(p, user);
  Object.entries(projectFields(b)).filter(([, v]) => v !== undefined).forEach(([k, v]) => run(`UPDATE projects SET ${k}=? WHERE id=?`, v, p.id)); run('UPDATE projects SET updated=? WHERE id=?', now(), p.id);
  logAct(p.id, user.id, 'Project details updated', `/projects/${p.id}`); return { ...proj(getProject(p.id)), message: 'Saved.' }; });
post('/api/projects/:id/publish', AUTH, ({ user, params, body: b }) => { const p = getProject(params.id); needManage(p, user); if (p.status !== 'draft') fail(409, 'Only drafts can be published.'); publishChecks(p, b); run(`UPDATE projects SET status='open',updated=? WHERE id=?`, now(), p.id); return { ...proj(getProject(p.id)), message: `${p.title} is now visible in Explore.` }; });
post('/api/projects/:id/archive', AUTH, ({ user, params }) => { const p = getProject(params.id); if (!access(p, user).owner && user.role !== 'admin') fail(403, 'Only the owner can archive a project.'); run(`UPDATE projects SET status='archived' WHERE id=?`, p.id); return { archived: true, message: `${p.title} left Explore. You can restore it later.` }; });
post('/api/projects/:id/restore', AUTH, ({ user, params }) => { const p = getProject(params.id); if (!access(p, user).owner) fail(403, 'Only the owner can restore a project.'); if (p.status !== 'archived') fail(409, 'Only archived projects can be restored.'); run(`UPDATE projects SET status='open' WHERE id=?`, p.id); return { restored: true }; });
del('/api/projects/:id', AUTH, ({ user, params, body: b }) => { const p = getProject(params.id); if (!access(p, user).owner) fail(403, 'Only the owner can delete a project.');
  if (b.confirmName !== p.title) fail(422, 'Type the project name to confirm.', { confirmName: `Enter ${p.title}` });
  ['members', 'requests', 'invitations', 'github', 'commits', 'activity', 'reports'].forEach((t) => run(`DELETE FROM ${t} WHERE project_id=?`, p.id)); run('DELETE FROM comments WHERE task_id IN (SELECT id FROM tasks WHERE project_id=?)', p.id); run('DELETE FROM tasks WHERE project_id=?', p.id); run('DELETE FROM modules WHERE project_id=?', p.id); run(`DELETE FROM saves WHERE kind='project' AND ref_id=?`, p.id); run('DELETE FROM projects WHERE id=?', p.id); return { deleted: true }; });
get('/api/projects/:id/analysis', AUTH, ({ user, params }) => { const p = getProject(params.id); needManage(p, user); // B13
  const score = revival(p), tasks = qa(`SELECT * FROM tasks WHERE project_id=? AND status!='done' ORDER BY CASE priority WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END LIMIT 3`, p.id);
  return { score, label: score >= 75 ? 'Promising foundation' : score >= 50 ? 'Workable foundation' : 'Needs groundwork', estimate: true, disclaimer: 'A directional estimate, not a guarantee of quality, effort, or successful revival.', snapshot: now(),
    signals: { tech: J(p.tech), completion: p.completion, readme: !!p.docs, apiDocs: J(p.built).some((x) => /api/i.test(x)), deploymentGuide: J(p.todo).some((x) => /docker|deploy/i.test(x)) ? 'partial' : 'found', sourceFiles: 24, unitTests: p.tests, lastCommit: qa('SELECT created FROM commits WHERE project_id=? ORDER BY created DESC LIMIT 1', p.id)[0]?.created || null },
    completed: J(p.built), missing: J(p.todo), suggestedTasks: tasks.map((t) => ({ title: t.title, area: /test/i.test(t.title) ? 'Testing' : /docker|doc/i.test(t.title) ? 'Documentation' : 'Backend', priority: t.priority })) }; });
post('/api/projects/:id/analysis/refresh', AUTH, (ctx) => ({ ...routes.find((r) => r.re.test(`/api/projects/${ctx.params.id}/analysis`) && r.method === 'GET').fn(ctx), refreshed: true }));

/* ---------- Saved, recommended, my projects (B09, B16, B18) ---------- */
put('/api/projects/:id/save', AUTH, ({ user, params }) => { seeProject(params.id, user); run('INSERT OR IGNORE INTO saves VALUES(?,?,?,?)', user.id, 'project', +params.id, now()); return { saved: true, message: 'Saved. Find it in Saved projects.' }; });
del('/api/projects/:id/save', AUTH, ({ user, params }) => { run(`DELETE FROM saves WHERE user_id=? AND kind='project' AND ref_id=?`, user.id, +params.id); return { saved: false }; });
get('/api/me/saved', AUTH, ({ user }) => ({ projects: qa(`SELECT p.* FROM projects p JOIN saves s ON s.ref_id=p.id AND s.kind='project' WHERE s.user_id=? ORDER BY s.created DESC`, user.id).map(proj), modules: qa(`SELECT m.* FROM modules m JOIN saves s ON s.ref_id=m.id AND s.kind='module' WHERE s.user_id=?`, user.id).map(modOut) }));
put('/api/modules/:id/save', AUTH, ({ user, params }) => { run('INSERT OR IGNORE INTO saves VALUES(?,?,?,?)', user.id, 'module', +params.id, now()); return { saved: true }; });
get('/api/me/projects', AUTH, ({ user, query: s }) => { // B09
  let rows = qa(`SELECT p.*, CASE WHEN p.owner_id=? THEN 'Owner' ELSE 'Contributor' END relation FROM projects p WHERE p.owner_id=? OR p.id IN (SELECT project_id FROM members WHERE user_id=?) ORDER BY p.updated DESC`, user.id, user.id, user.id);
  const all = rows; if (s.tab === 'owned') rows = rows.filter((r) => r.relation === 'Owner' && r.status !== 'archived'); else if (s.tab === 'contributing') rows = rows.filter((r) => r.relation === 'Contributor'); else if (s.tab === 'archived') rows = rows.filter((r) => r.status === 'archived'); else rows = rows.filter((r) => r.status !== 'archived');
  if (s.q) rows = rows.filter((r) => r.title.toLowerCase().includes(s.q.toLowerCase())); if (s.status) rows = rows.filter((r) => r.status === s.status);
  return { counts: { all: all.filter((r) => r.status !== 'archived').length, owned: all.filter((r) => r.relation === 'Owner' && r.status !== 'archived').length, contributing: all.filter((r) => r.relation === 'Contributor').length, archived: all.filter((r) => r.status === 'archived').length }, items: rows.map((r) => ({ ...proj(r), relation: r.relation })), draftNotice: rows.find((r) => r.status === 'draft') ? { title: 'Your draft is saved', text: `${rows.find((r) => r.status === 'draft').title} is only visible to you. Finish license and ownership details to publish it.` } : null };
});
get('/api/me/recommended', AUTH, ({ user }) => { // B18
  const skills = J(user.skills).map((s) => s.toLowerCase()); const rows = qa(`SELECT * FROM projects WHERE status IN ('open','revival') AND owner_id!=? AND id NOT IN (SELECT project_id FROM members WHERE user_id=?)`, user.id, user.id);
  const items = rows.map((p) => { const m = J(p.tech).filter((t) => skills.some((s) => t.toLowerCase().includes(s))); return { ...proj(p), matches: m, reason: m.length ? `${m.slice(0, 2).join(' + ')} match${m.length > 1 ? '' : 'es'} your skills` : 'Open for new contributors', score: m.length * 10 + (100 - p.completion) / 20 }; }).sort((a, b) => b.score - a.score).slice(0, 4);
  return { basedOn: { skills: J(user.skills), hours: user.hours }, items, note: 'Recommendations are suggestions, not a promise of fit.' };
});

/* ---------- Adoption requests (A03, B14, M01/M02/M05) ---------- */
post('/api/projects/:id/adopt', AUTH, ({ user, params, body: b }) => {
  const p = getProject(params.id); if (!['open', 'revival'].includes(p.status)) fail(409, 'This project is not open for adoption.');
  if (p.owner_id === user.id) fail(409, 'You already own this project.'); if (q1('SELECT 1 x FROM members WHERE project_id=? AND user_id=?', p.id, user.id)) fail(409, 'You are already on this project’s team.');
  const prev = q1(`SELECT * FROM requests WHERE project_id=? AND user_id=? AND kind='project' AND status IN ('pending','changes')`, p.id, user.id);
  if (prev?.status === 'pending') fail(409, 'You already have a pending request for this project.');
  need(b, ['plan']); const err = {}, plan = ai.clip(b.plan, 2000), skills = ai.clipList(b.skills ?? J(user.skills));
  if (plan.length < 20) err.plan = 'Share a little more about how you would move the project forward.'; if (b.acceptLicense !== true) err.acceptLicense = `Please confirm you read the ${p.license} License and understand that adoption does not transfer ownership.`;
  if (Object.keys(err).length) fail(422, 'Please complete your request.', err);
  const v = [JSON.stringify(skills), plan, ai.clip(b.hours || user.hours, 60), ai.clip(b.name || user.name, 80), ai.clip(b.experience, 1000), p.license, now(), now()];
  const id = prev ? (run(`UPDATE requests SET skills=?,plan=?,hours=?,applicant_name=?,experience=?,license_name=?,license_accepted_at=?,created=?,status='pending',note=NULL,decided=NULL WHERE id=?`, ...v, prev.id), prev.id)
    : run('INSERT INTO requests(skills,plan,hours,applicant_name,experience,license_name,license_accepted_at,created,project_id,user_id) VALUES(?,?,?,?,?,?,?,?,?,?)', ...v, p.id, user.id).lastInsertRowid;
  notify(p.owner_id, 'request', `${user.name} requested to adopt ${p.title}`, 'A revival plan and skills are ready for your review.', `/requests/${id}`); logAct(p.id, user.id, `${user.name} requested to adopt`, `/requests/${id}`);
  return { status: 201, data: { id: Number(id), status: 'pending', message: `${getUser(p.owner_id).name.split(' ')[0]} will review your plan and skills. You’ll see updates in Notifications.` } };
});
get('/api/requests', AUTH, ({ user, query: s }) => {
  const box = s.box || 'incoming', mine = 'project_id IN (SELECT id FROM projects WHERE owner_id=?)'; let rows;
  if (box === 'outgoing') rows = qa('SELECT * FROM requests WHERE user_id=? ORDER BY created DESC', user.id); else if (box === 'reviewed') rows = qa(`SELECT * FROM requests WHERE ${mine} AND status!='pending' ORDER BY created DESC`, user.id); else rows = qa(`SELECT * FROM requests WHERE ${mine} ORDER BY created DESC`, user.id);
  const cnt = { incoming: q1(`SELECT COUNT(*) c FROM requests WHERE ${mine} AND status='pending'`, user.id).c, outgoing: q1(`SELECT COUNT(*) c FROM requests WHERE user_id=? AND status='pending'`, user.id).c };
  let items = rows.map(requestRow); if (s.status && s.status !== 'All') items = items.filter((r) => r.status === s.status.toLowerCase()); if (s.q) items = items.filter((r) => `${r.project?.title} ${r.applicant.name}`.toLowerCase().includes(s.q.toLowerCase()));
  return { box, counts: cnt, items };
});
get('/api/requests/:id', AUTH, ({ user, params }) => { const r = q1('SELECT * FROM requests WHERE id=?', params.id) || fail(404, 'Request not found.'); const p = getProject(r.project_id); if (r.user_id !== user.id && !access(p, user).manage) fail(403, 'Not your request.'); return requestRow(r); });
const decide = (decision) => ({ user, params, body: b }) => {
  const r = q1('SELECT * FROM requests WHERE id=?', params.id) || fail(404, 'Request not found.'), p = getProject(r.project_id); needManage(p, user); if (r.status !== 'pending') fail(409, 'This request was already reviewed.');
  const note = ai.clip(b.note, 500); if (decision === 'changes' && !note) fail(422, 'Tell the applicant what to change.', { note: 'Required' });
  run('UPDATE requests SET status=?,note=?,decided=? WHERE id=?', decision, note || null, now(), r.id); const who = getUser(r.user_id), first = who.name.split(' ')[0];
  if (decision === 'approved') {
    // Module access never adds the applicant to the project team.
    if (r.kind === 'project') { run('INSERT OR IGNORE INTO members VALUES(?,?,?,1,1,0)', p.id, r.user_id, 'developer'); run(`UPDATE projects SET status=CASE WHEN status='open' THEN 'revival' ELSE status END WHERE id=?`, p.id); logAct(p.id, r.user_id, `${who.name} joined the team`, '/team'); }
    notify(r.user_id, 'request', `Your request for ${p.title} was approved`, r.kind === 'project' ? 'You now have contribution access.' : 'Module access approved.', `/projects/${p.id}`);
  } else if (decision === 'changes') notify(r.user_id, 'request', `Changes requested for your ${p.title} request`, note, `/projects/${p.id}`);
  else notify(r.user_id, 'request', `Your request for ${p.title} was declined`, note || 'You can still request other projects.', '/recommended');
  return { id: r.id, status: decision, message: decision === 'approved' ? 'Request approved.' : decision === 'changes' ? `${first} was asked to update the request.` : `${first} was notified. ${first} can still request other projects.` };
};
post('/api/requests/:id/approve', AUTH, decide('approved')); post('/api/requests/:id/reject', AUTH, decide('declined')); post('/api/requests/:id/changes', AUTH, decide('changes'));

/* ---------- AI assistant: drafts and summaries only, never decisions ---------- */
const aiHits = new Map();
const aiLimit = (user) => { const hits = (aiHits.get(user.id) || []).filter((t) => t > Date.now() - 6e4); if (hits.length >= 10) fail(429, 'AI limit reached (10 per minute). Try again shortly.'); aiHits.set(user.id, [...hits, Date.now()]); };
const aiRun = async (fn) => { try { return await fn(); } catch (e) { if (!(e instanceof ai.AiError)) throw e; console.error('[ai]', e.message); fail(503, 'The AI assistant is unavailable right now. You can continue without it.'); } };
const aiProject = (p) => ({ title: p.title, description: p.description || '', tech: J(p.tech), todo: J(p.todo), license: p.license });
const language = (v) => (v === 'ar' ? 'ar' : 'en');
post('/api/ai/draft-request', AUTH, async ({ user, body: b }) => {
  aiLimit(user); need(b, ['projectId', 'name', 'skills']); const p = seeProject(b.projectId, user), skills = ai.clipList(b.skills);
  if (!skills.length) fail(422, 'Please fill in the required fields.', { skills: 'Required' });
  const draft = await aiRun(() => ai.draft({ project: aiProject(p), name: ai.clip(b.name, 80), skills, experience: ai.clip(b.experience, 1000), notes: ai.clip(b.message, 2000), language: language(b.language) }));
  return { draft, aiGenerated: true, mode: ai.mode() };
});
post('/api/ai/summarize-applicant', AUTH, async ({ user, body: b }) => {
  aiLimit(user); need(b, ['requestId']); const r = q1('SELECT * FROM requests WHERE id=?', +b.requestId) || fail(404, 'Request not found.'), p = getProject(r.project_id); needManage(p, user);
  const out = await aiRun(() => ai.summarize({ project: aiProject(p), applicant: { skills: ai.clipList(J(r.skills)), experience: ai.clip(r.experience, 1000), message: ai.clip(r.plan, 2000), hours: ai.clip(r.hours, 60) }, language: language(b.language) }));
  return { ...out, aiGenerated: true, mode: ai.mode() };
});

/* ---------- Reusable modules (A04, A05) ---------- */
function modOut(m) { return { id: m.id, name: m.name, description: m.description, tech: J(m.tech), license: m.license, version: m.version, projectId: m.project_id }; }
get('/api/modules', ({ query: s }) => { const w = ['1=1'], a = []; if (s.q) { w.push('(name LIKE ? OR description LIKE ?)'); a.push(`%${s.q}%`, `%${s.q}%`); }
  if (s.tech && s.tech !== 'All') { w.push('tech LIKE ?'); a.push(`%"${s.tech}%`); } if (s.license && s.license !== 'All') { w.push('license=?'); a.push(s.license); }
  const p = paging(s), total = q1(`SELECT COUNT(*) c FROM modules WHERE ${w.join(' AND ')}`, ...a).c;
  return { ...pageOut(qa(`SELECT * FROM modules WHERE ${w.join(' AND ')} ORDER BY ${s.sort === 'name' ? 'name' : 'created DESC'} LIMIT ? OFFSET ?`, ...a, p.size, p.off).map(modOut), total, p), totalAll: total }; });
get('/api/modules/:id', ({ params }) => { const m = q1('SELECT * FROM modules WHERE id=?', params.id) || fail(404, 'Module not found.'), p = getProject(m.project_id);
  return { ...modOut(m), features: J(m.features), files: J(m.files), compatibility: m.compat, unitTests: m.tests, updated: m.created, owner: userPub(getUser(p.owner_id)), parentProject: { id: p.id, title: p.title }, responseTime: '2–3 days', warning: 'Adapt security settings and run your own tests. This module is provided as-is.' }; });
post('/api/modules/:id/request-access', AUTH, ({ user, params, body: b }) => { const m = q1('SELECT * FROM modules WHERE id=?', params.id) || fail(404, 'Module not found.'), p = getProject(m.project_id);
  if (b.acceptTerms !== true) fail(422, 'Please read the license and access terms.', { acceptTerms: 'Required' });
  if (p.owner_id === user.id) fail(409, 'You already own this module.'); if (q1(`SELECT 1 x FROM requests WHERE module_id=? AND user_id=? AND status='pending'`, m.id, user.id)) fail(409, 'You already have a pending request for this module.');
  const id = Number(run('INSERT INTO requests(project_id,user_id,kind,module_id,plan,license_name,license_accepted_at,skills,created) VALUES(?,?,?,?,?,?,?,?,?)', p.id, user.id, 'module', m.id, `Access to ${m.name}`, m.license, now(), user.skills, now()).lastInsertRowid); notify(p.owner_id, 'request', `${user.name} requested access to ${m.name}`, 'Review the license and access terms.', '/requests');
  return { status: 201, data: { id, message: `${getUser(p.owner_id).name.split(' ')[0]} usually responds within 2–3 days.` } }; });

/* ---------- Team, permissions, invitations (B15, C19, M04) ---------- */
get('/api/projects/:id/members', AUTH, ({ user, params }) => { const p = seeProject(params.id, user); return { owner: userPub(getUser(p.owner_id)), license: p.license, members: qa(`SELECT * FROM members WHERE project_id=? ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'maintainer' THEN 1 ELSE 2 END`, p.id).map((m) => memberRow(m, access(p, user).member || user.role === 'admin')), help: { read: 'View files, documentation, tasks, and project activity.', contribute: 'Create tasks, submit work, and update assigned items.', manage: 'Manage members and tasks. Ownership remains unchanged.' } }; });
patch('/api/projects/:id/members/:userId', AUTH, ({ user, params, body: b }) => { const p = getProject(params.id); needManage(p, user); const m = q1('SELECT * FROM members WHERE project_id=? AND user_id=?', p.id, +params.userId) || fail(404, 'Member not found.');
  if (m.role === 'owner') fail(409, 'Owner permissions cannot be removed.'); const v = (k, d) => (b[k] === undefined ? d : b[k] ? 1 : 0); const manage = v('manage', m.can_manage), contribute = manage ? 1 : v('contribute', m.can_contribute);
  run('UPDATE members SET can_read=1,can_contribute=?,can_manage=?,role=? WHERE project_id=? AND user_id=?', contribute, manage, manage ? 'maintainer' : contribute ? 'developer' : 'viewer', p.id, m.user_id); return { ...memberRow(q1('SELECT * FROM members WHERE project_id=? AND user_id=?', p.id, m.user_id)), message: 'Member permissions were saved.' }; });
del('/api/projects/:id/members/:userId', AUTH, ({ user, params }) => { const p = getProject(params.id); needManage(p, user); const m = q1('SELECT * FROM members WHERE project_id=? AND user_id=?', p.id, +params.userId); if (m?.role === 'owner') fail(409, 'The owner cannot be removed.'); run('DELETE FROM members WHERE project_id=? AND user_id=?', p.id, +params.userId); return { removed: true }; });
const ROLE = { viewer: [1, 0, 0], developer: [1, 1, 0], maintainer: [1, 1, 1] };
post('/api/projects/:id/invitations', AUTH, ({ user, params, body: b }) => { const p = getProject(params.id); needManage(p, user); need(b, ['email']);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email)) fail(422, 'Enter a valid email address.', { email: 'Invalid email.' }); const role = ROLE[b.role] ? b.role : 'developer';
  const id = run('INSERT INTO invitations(project_id,email,role,token,created) VALUES(?,?,?,?,?)', p.id, b.email.toLowerCase(), role, crypto.randomBytes(16).toString('hex'), now()).lastInsertRowid; const inv = q1('SELECT * FROM invitations WHERE id=?', id), u = q1('SELECT * FROM users WHERE email=?', inv.email);
  if (u) notify(u.id, 'request', `${user.name} invited you to ${p.title}`, `Join the team as a ${role}. Owner: ${getUser(p.owner_id).name} · ${p.license} License.`, '/team'); return { status: 201, data: { id, email: inv.email, role, status: 'pending', token: devTokens() ? inv.token : undefined, message: 'They will get access once they accept.' } }; });
get('/api/projects/:id/invitations', AUTH, ({ user, params }) => { const p = getProject(params.id); needManage(p, user); return qa(`SELECT id,email,role,status,created FROM invitations WHERE project_id=? AND status='pending' ORDER BY created DESC`, p.id); });
post('/api/invitations/:id/resend', AUTH, ({ user, params }) => { const i = q1('SELECT * FROM invitations WHERE id=?', params.id) || fail(404, 'Invitation not found.'); needManage(getProject(i.project_id), user); run('UPDATE invitations SET created=? WHERE id=?', now(), i.id); return { resent: true, message: `${i.email} will get a new email.` }; });
del('/api/invitations/:id', AUTH, ({ user, params }) => { const i = q1('SELECT * FROM invitations WHERE id=?', params.id) || fail(404, 'Invitation not found.'); needManage(getProject(i.project_id), user); run(`UPDATE invitations SET status='cancelled' WHERE id=?`, i.id); return { cancelled: true }; });
const join = (i, user) => { const [r, c, m] = ROLE[i.role]; run('INSERT OR IGNORE INTO members VALUES(?,?,?,?,?,?)', i.project_id, user.id, i.role, r, c, m); run(`UPDATE invitations SET status='accepted' WHERE id=?`, i.id); logAct(i.project_id, user.id, `${user.name} joined the team`, '/team'); return { joined: true, projectId: i.project_id, message: 'You joined the team.' }; };
post('/api/invitations/accept', AUTH, ({ user, body: b }) => { const i = q1(`SELECT * FROM invitations WHERE token=? AND status='pending'`, String(b.token || '')) || fail(404, 'This invitation is no longer valid.'); if (i.email !== user.email) fail(403, 'This invitation was sent to a different email.'); return join(i, user); });
post('/api/invitations/:id/accept', AUTH, ({ user, params }) => { const i = q1(`SELECT * FROM invitations WHERE id=? AND status='pending'`, params.id); if (!i || i.email !== user.email) fail(404, 'This invitation is no longer valid.'); return join(i, user); });
get('/api/me/invitations', AUTH, ({ user }) => qa(`SELECT i.id,i.role,i.created,p.title FROM invitations i JOIN projects p ON p.id=i.project_id WHERE i.email=? AND i.status='pending'`, user.email));
get('/api/team', AUTH, ({ user }) => { // C19
  const ps = qa(`SELECT p.*, m.role mrole FROM projects p JOIN members m ON m.project_id=p.id WHERE m.user_id=? AND p.status!='archived'`, user.id), ids = ps.map((p) => p.id).concat(0), ph = ids.map(() => '?').join(',');
  const people = qa(`SELECT DISTINCT u.* FROM users u JOIN members m ON m.user_id=u.id WHERE m.project_id IN (${ph})`, ...ids), pending = qa(`SELECT i.*,p.title FROM invitations i JOIN projects p ON p.id=i.project_id WHERE i.status='pending' AND i.project_id IN (${ph})`, ...ids);
  return { name: 'Revival Collective', projects: ps.map((p) => ({ ...proj(p), role: p.mrole, openTasks: q1(`SELECT COUNT(*) c FROM tasks WHERE project_id=? AND status!='done'`, p.id).c, contributors: q1('SELECT COUNT(*) c FROM members WHERE project_id=?', p.id).c - 1 })),
    people: people.map((u) => ({ ...userPub(u), focus: J(u.skills).slice(0, 2).join(' & '), active: u.status === 'active' })), invitations: pending, activity: qa(`SELECT a.text,a.link,a.created,p.title project FROM activity a JOIN projects p ON p.id=a.project_id WHERE a.project_id IN (${ph}) ORDER BY a.created DESC LIMIT 6`, ...ids),
    focus: ps[0] ? { project: ps[0].title, text: 'Ship reliable webhook delivery and close the permission test gaps.' } : null }; });

/* ---------- Tasks (C20, C21, M03) ---------- */
get('/api/projects/:id/tasks', AUTH, ({ user, params, query: s }) => { const p = seeProject(params.id, user); if (!access(p, user).member && user.role !== 'admin') fail(403, 'Join the project to see its tasks.');
  let rows = qa('SELECT * FROM tasks WHERE project_id=? ORDER BY num DESC', p.id).map((t) => task(t, p)); if (s.q) rows = rows.filter((t) => t.title.toLowerCase().includes(s.q.toLowerCase()));
  if (s.assignee && s.assignee !== 'All') rows = rows.filter((t) => String(t.assignee?.id) === s.assignee); if (s.priority && s.priority !== 'All') rows = rows.filter((t) => t.priority === s.priority.toLowerCase());
  return { project: { id: p.id, title: p.title }, visible: rows.length, board: { todo: rows.filter((t) => t.status === 'todo'), progress: rows.filter((t) => t.status === 'progress'), done: rows.filter((t) => t.status === 'done') }, list: rows }; });
const needAssignee = (p, id) => { if (id && !q1('SELECT 1 x FROM members WHERE project_id=? AND user_id=?', p.id, +id)) fail(422, 'Assign the task to a project member.', { assigneeId: 'Not a member' }); };
post('/api/projects/:id/tasks', AUTH, ({ user, params, body: b }) => { const p = getProject(params.id); if (!access(p, user).contribute) fail(403, 'You need contribute access to create tasks.'); need(b, ['title']); strings(b, ['title']); needAssignee(p, b.assigneeId);
  const num = (q1('SELECT MAX(num) m FROM tasks WHERE project_id=?', p.id).m || 0) + 1, st = ['todo', 'progress', 'done'].includes(b.status) ? b.status : 'todo', pr = ['low', 'medium', 'high'].includes(b.priority) ? b.priority : 'medium';
  const id = run('INSERT INTO tasks(project_id,num,title,description,status,priority,assignee_id,due,criteria,created_by,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)', p.id, num, b.title.trim(), b.description || '', st, pr, b.assigneeId || user.id, b.due || null, JSON.stringify((b.criteria || []).map((text) => ({ text, done: 0 }))), user.id, now(), now()).lastInsertRowid;
  logAct(p.id, user.id, `${user.name} created ${p.prefix}-${num}`, `/tasks/${id}`); if (b.assigneeId && +b.assigneeId !== user.id) notify(+b.assigneeId, 'task', `You were assigned ${p.prefix}-${num}`, b.title, `/tasks/${id}`); return { status: 201, data: { ...task(q1('SELECT * FROM tasks WHERE id=?', id), p), message: 'Task created.' } }; });
const getTask = (id, user) => { const t = q1('SELECT * FROM tasks WHERE id=?', id) || fail(404, 'Task not found.'), p = getProject(t.project_id); if (!access(p, user).member && user.role !== 'admin') fail(403, 'Join the project to see this task.'); return { t, p }; };
get('/api/tasks/:id', AUTH, ({ user, params }) => { const { t, p } = getTask(params.id, user); const pr = t.pr_number && q1('SELECT * FROM commits WHERE project_id=? AND ref=?', p.id, `PR #${t.pr_number}`);
  return { ...task(t, p), createdBy: userPub(getUser(t.created_by)), project: { id: p.id, title: p.title }, linkedDevelopment: pr ? { ref: pr.ref, title: pr.title, branch: 'leo/webhook-retries → main', state: 'Review requested', updated: pr.created } : null,
    comments: qa('SELECT c.id,c.body,c.created,c.user_id FROM comments c WHERE task_id=? ORDER BY created', t.id).map((c) => ({ ...c, user: userPub(getUser(c.user_id)) })), relatedModule: 'Webhook delivery worker' }; });
patch('/api/tasks/:id', AUTH, ({ user, params, body: b }) => { const { t, p } = getTask(params.id, user), a = access(p, user); if (!a.manage && !(a.contribute && t.assignee_id === user.id)) fail(403, 'You can only edit tasks assigned to you.');
  const f = {}; if (b.title) f.title = b.title; if (b.description !== undefined) f.description = b.description; if (['todo', 'progress', 'done'].includes(b.status)) f.status = b.status; if (['low', 'medium', 'high'].includes(b.priority)) f.priority = b.priority;
  if (b.assigneeId) { needAssignee(p, b.assigneeId); f.assignee_id = +b.assigneeId; } if (b.due) f.due = b.due; if (Array.isArray(b.criteria)) f.criteria = JSON.stringify(J(t.criteria).map((c, i) => ({ ...c, done: b.criteria[i] === undefined || b.criteria[i] === null ? c.done : b.criteria[i] ? 1 : 0 })));
  Object.entries(f).forEach(([k, v]) => run(`UPDATE tasks SET ${k}=?,updated=? WHERE id=?`, v, now(), t.id)); if (f.status && f.status !== t.status) { logAct(p.id, user.id, `${user.name} moved ${p.prefix}-${t.num} to ${f.status}`, `/tasks/${t.id}`); if (f.status === 'done' && p.owner_id !== user.id) notify(p.owner_id, 'task', `${p.prefix}-${t.num} was completed`, t.title, `/tasks/${t.id}`); }
  return { ...task(q1('SELECT * FROM tasks WHERE id=?', t.id), p), message: 'Your changes to the task are saved.' }; });
post('/api/tasks/:id/comments', AUTH, ({ user, params, body: b }) => { const { t, p } = getTask(params.id, user); need(b, ['body']); const id = run('INSERT INTO comments(task_id,user_id,body,created) VALUES(?,?,?,?)', t.id, user.id, b.body.trim(), now()).lastInsertRowid;
  if (t.assignee_id && t.assignee_id !== user.id) notify(t.assignee_id, 'task', `${user.name} commented on ${p.prefix}-${t.num}`, b.body.slice(0, 80), `/tasks/${t.id}`); return { status: 201, data: { id, body: b.body.trim(), user: userPub(user), created: now() } }; });
get('/api/me/tasks', AUTH, ({ user }) => qa(`SELECT t.*,p.title ptitle FROM tasks t JOIN projects p ON p.id=t.project_id WHERE t.assignee_id=? AND t.status!='done' ORDER BY t.due`, user.id).map((t) => ({ ...task(t), project: t.ptitle })));
get('/api/projects/:id/progress', AUTH, ({ user, params }) => { const p = seeProject(params.id, user), all = qa('SELECT * FROM tasks WHERE project_id=?', p.id), done = all.filter((t) => t.status === 'done'); // C22
  const by = {}; done.forEach((t) => { by[t.assignee_id] = (by[t.assignee_id] || 0) + 1; });
  return { completion: p.completion, trackedTasks: { done: done.length, total: all.length, remaining: all.length - done.length, inProgress: all.filter((t) => t.status === 'progress').length }, foundations: J(p.built), remaining: all.filter((t) => t.status !== 'done').map((t) => ({ id: t.id, title: t.title, status: t.status })),
    contributors: qa('SELECT user_id,role FROM members WHERE project_id=?', p.id).map((m) => ({ ...userPub(getUser(m.user_id)), projectRole: m.role, completedTasks: by[m.user_id] || 0, share: done.length ? Math.round(((by[m.user_id] || 0) / done.length) * 100) : 0 })).filter((c) => c.completedTasks), note: 'Task counts show activity, not contribution quality or effort.' }; });

/* ---------- GitHub integration (C23) ---------- */
get('/api/projects/:id/github', AUTH, ({ user, params }) => { const p = seeProject(params.id, user), g = q1('SELECT * FROM github WHERE project_id=?', p.id);
  return { connected: !!g?.connected, repo: g?.repo || null, branch: g?.branch, visibility: 'Public repository', lastSynced: g?.last_synced, access: 'Read commits and pull requests · No write access requested', health: g?.connected ? 'Sync healthy' : 'Disconnected',
    activity: qa('SELECT ref,title,author,state,created FROM commits WHERE project_id=? ORDER BY created DESC', p.id), important: qa('SELECT text,link,created FROM activity WHERE project_id=? ORDER BY created DESC LIMIT 5', p.id),
    otherProjects: !access(p, user).manage ? [] : qa('SELECT p.title,g.connected,p.id FROM github g JOIN projects p ON p.id=g.project_id WHERE p.owner_id=? AND g.connected=0', p.owner_id) }; });
post('/api/projects/:id/github/sync', AUTH, ({ user, params }) => { const p = getProject(params.id); needManage(p, user); run('UPDATE github SET last_synced=? WHERE project_id=?', now(), p.id); return { synced: true, lastSynced: now(), message: 'Repository activity is up to date.' }; });
post('/api/projects/:id/github/reconnect', AUTH, ({ user, params }) => { const p = getProject(params.id); if (!access(p, user).owner) fail(403, 'Only project owners can change the connection.'); run('INSERT OR REPLACE INTO github(project_id,repo,connected,last_synced) VALUES(?,?,1,?)', p.id, p.repo_url?.replace('https://github.com/', '') || '', now()); return { connected: true, message: `${p.title} activity sync resumed.` }; });

/* ---------- Dashboard & notifications (B08, C24) ---------- */
get('/api/dashboard', AUTH, ({ user }) => {
  const mine = qa(`SELECT p.*, CASE WHEN p.owner_id=? THEN 'Owner' ELSE 'Contributor' END relation FROM projects p WHERE p.status!='archived' AND (p.owner_id=? OR p.id IN (SELECT project_id FROM members WHERE user_id=?)) ORDER BY updated DESC`, user.id, user.id, user.id), ids = mine.map((p) => p.id).concat(0), ph = ids.map(() => '?').join(',');
  const pending = q1(`SELECT COUNT(*) c FROM requests WHERE status='pending' AND project_id IN (SELECT id FROM projects WHERE owner_id=?)`, user.id).c, tasks = qa(`SELECT t.*,p.title ptitle FROM tasks t JOIN projects p ON p.id=t.project_id WHERE t.assignee_id=? AND t.status!='done' ORDER BY t.due`, user.id);
  const week = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  return { greeting: `Welcome back, ${user.name.split(' ')[0]}.`, date: new Date().toDateString(), stats: { activeProjects: { value: mine.length, owned: mine.filter((p) => p.relation === 'Owner').length, contributing: mine.filter((p) => p.relation !== 'Owner').length }, pendingRequests: pending, assignedTasks: { value: tasks.length, dueThisWeek: tasks.filter((t) => t.due && t.due <= week).length }, contributions: q1(`SELECT COUNT(*) c FROM tasks WHERE assignee_id=? AND status='done'`, user.id).c + q1('SELECT COUNT(*) c FROM commits WHERE author=?', user.name).c },
    activeProjects: mine.slice(0, 2).map((p) => ({ ...proj(p), relation: p.relation })), assigned: tasks.slice(0, 5).map((t) => ({ id: t.id, title: t.title, project: t.ptitle, due: t.due })), attention: pending ? { adoptionRequests: pending, text: 'Developers are ready to help revive your projects.' } : null,
    recentActivity: qa(`SELECT a.text,a.link,a.created,p.title project FROM activity a JOIN projects p ON p.id=a.project_id WHERE a.project_id IN (${ph}) ORDER BY a.created DESC LIMIT 5`, ...ids), unreadNotifications: q1('SELECT COUNT(*) c FROM notifications WHERE user_id=? AND is_read=0', user.id).c };
});
get('/api/notifications', AUTH, ({ user, query: s }) => { const rows = qa('SELECT * FROM notifications WHERE user_id=? ORDER BY created DESC', user.id), f = s.filter || 'all';
  const out = rows.filter((n) => (f === 'unread' ? !n.is_read : ['request', 'task', 'project'].includes(f) ? n.type === f : true)).map((n) => ({ id: n.id, type: n.type, title: n.title, body: n.body, link: n.link, read: !!n.is_read, created: n.created }));
  return { counts: { all: rows.length, unread: rows.filter((n) => !n.is_read).length }, items: out }; });
post('/api/notifications/read-all', AUTH, ({ user }) => { run('UPDATE notifications SET is_read=1 WHERE user_id=?', user.id); return { unread: 0, message: 'Every notification is marked as read.' }; });
post('/api/notifications/:id/read', AUTH, ({ user, params }) => { run('UPDATE notifications SET is_read=1 WHERE id=? AND user_id=?', params.id, user.id); return { read: true }; });
post('/api/projects/:id/report', AUTH, ({ user, params, body: b }) => { const p = seeProject(params.id, user); need(b, ['kind']); run('INSERT INTO reports(project_id,reporter_id,kind,note,created) VALUES(?,?,?,?,?)', p.id, user.id, b.kind, b.note || '', now()); return { status: 201, data: { reported: true, message: 'Thanks. Our team will review this report.' } }; });

/* ---------- Admin (D25) ---------- */
get('/api/admin/overview', ADMIN, () => ({ users: { total: q1('SELECT COUNT(*) c FROM users').c, active: q1(`SELECT COUNT(*) c FROM users WHERE status='active'`).c, suspended: q1(`SELECT COUNT(*) c FROM users WHERE status='suspended'`).c }, projects: { published: q1(`SELECT COUNT(*) c FROM projects WHERE status IN ('open','revival')`).c, open: q1(`SELECT COUNT(*) c FROM projects WHERE status='open'`).c, revival: q1(`SELECT COUNT(*) c FROM projects WHERE status='revival'`).c }, reports: { pending: q1(`SELECT COUNT(*) c FROM reports WHERE status='open'`).c, ownershipReview: q1(`SELECT COUNT(*) c FROM reports WHERE status='open' AND kind='ownership'`).c } }));
get('/api/admin/users', ADMIN, ({ query: s }) => { const w = ['1=1'], a = []; if (s.q) { w.push('(name LIKE ? OR email LIKE ?)'); a.push(`%${s.q}%`, `%${s.q}%`); } if (s.role && s.role !== 'All') { w.push('role=?'); a.push(s.role.toLowerCase()); } if (s.status && s.status !== 'All') { w.push('status=?'); a.push(s.status.toLowerCase()); }
  const p = paging(s, 5), total = q1(`SELECT COUNT(*) c FROM users WHERE ${w.join(' AND ')}`, ...a).c; return pageOut(qa(`SELECT * FROM users WHERE ${w.join(' AND ')} ORDER BY id LIMIT ? OFFSET ?`, ...a, p.size, p.off).map((u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, joined: u.joined, status: u.status })), total, p); });
const moderate = (action) => ({ user, params, body: b }) => { const u = getUser(params.id) || fail(404, 'User not found.'); if (u.role === 'admin') fail(409, 'Administrators cannot be moderated.'); run('UPDATE users SET status=? WHERE id=?', action === 'suspend' ? 'suspended' : 'active', u.id); run('INSERT INTO moderation_log(admin_id,user_id,action,note,created) VALUES(?,?,?,?,?)', user.id, u.id, action, b.note || '', now());
  return { id: u.id, status: action === 'suspend' ? 'suspended' : 'active', message: action === 'suspend' ? 'Login access is paused. Recorded in the moderation log.' : 'Login access is back. Removed listings stay hidden until reviewed.' }; };
post('/api/admin/users/:id/suspend', ADMIN, moderate('suspend')); post('/api/admin/users/:id/restore', ADMIN, moderate('restore'));
get('/api/admin/projects', ADMIN, ({ query: s }) => { const p = paging(s, 10); return pageOut(qa('SELECT * FROM projects ORDER BY updated DESC LIMIT ? OFFSET ?', p.size, p.off).map(proj), q1('SELECT COUNT(*) c FROM projects').c, p); });
get('/api/admin/reports', ADMIN, ({ query: s }) => qa('SELECT r.*,p.title project FROM reports r JOIN projects p ON p.id=r.project_id WHERE r.status=? ORDER BY r.created DESC', s.status || 'open').map((r) => ({ id: r.id, project: r.project, projectId: r.project_id, kind: r.kind, title: r.kind === 'ownership' ? `Unverified code ownership · ${r.project}` : `${r.kind} · ${r.project}`, note: r.note, status: r.status, created: r.created })));
post('/api/admin/reports/:id/resolve', ADMIN, ({ user, params, body: b }) => { const r = q1('SELECT * FROM reports WHERE id=?', params.id) || fail(404, 'Report not found.'); run(`UPDATE reports SET status='resolved' WHERE id=?`, r.id); run('INSERT INTO moderation_log(admin_id,user_id,action,note,created) VALUES(?,?,?,?,?)', user.id, null, 'resolve_report', b.note || `Report #${r.id}`, now()); return { resolved: true }; });
get('/api/admin/moderation-log', ADMIN, () => qa('SELECT l.*,u.name target,a.name admin FROM moderation_log l LEFT JOIN users u ON u.id=l.user_id JOIN users a ON a.id=l.admin_id ORDER BY l.created DESC LIMIT 50'));
get('/api/health', () => ({ ok: true, ai: ai.mode(), time: now() }));

/* ---------- HTTP server ---------- */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const send = (res, status, data) => { const body = JSON.stringify(data); res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS' }); res.end(body); };
const readBody = (req) => new Promise((ok, no) => { let s = ''; req.on('data', (c) => { s += c; if (s.length > 1e6) { no(new HttpError(413, 'Request too large.')); req.destroy(); } }); req.on('end', () => { try { const v = s ? JSON.parse(s) : {}; if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error(); ok(v); } catch { no(new HttpError(400, 'Request body must be valid JSON.')); } }); });
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x'), query = Object.fromEntries(url.searchParams);
    if (req.method === 'OPTIONS') return send(res, 204, {});
    if (!url.pathname.startsWith('/api/')) { const root = path.join(__dirname, 'public'), f = path.join(root, url.pathname === '/' ? 'index.html' : path.normalize(url.pathname)); if (!f.startsWith(root + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('Not found'); } res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' }); return res.end(fs.readFileSync(f)); }
    for (const r of routes) { if (r.method !== req.method) continue; const m = url.pathname.match(r.re); if (!m) continue;
      const tok = verify((req.headers.authorization || '').replace('Bearer ', '')), user = tok && getUser(tok.sub); if (user?.status === 'suspended') fail(403, 'This account is suspended.');
      if (r.opts.auth && !user) fail(401, 'Please log in to continue.'); if (r.opts.admin && user.role !== 'admin') fail(403, 'Administrators only.');
      const body = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) ? await readBody(req) : {}; const out = await r.fn({ req, user: user || null, params: m.groups || {}, query, body });
      return out && out.status && out.data !== undefined ? send(res, out.status, out.data) : send(res, 200, out ?? {}); }
    fail(404, 'Route not found.');
  } catch (e) { if (e instanceof HttpError) return send(res, e.status, { error: e.message, fields: e.fields }); if (e.code === 'ERR_INVALID_ARG_TYPE' || e instanceof TypeError) { console.error(e.message); return send(res, 400, { error: 'Some of the input is not valid.' }); } console.error(e); send(res, 500, { error: 'Something went wrong on our side.' }); }
});
if (require.main === module) server.listen(PORT, () => console.log(`The Afterlife running at http://localhost:${PORT}  (API under /api)`));
module.exports = server;
