// Core: safe HTML, API client, router, events, shared components.
const store = {
  mem: {},
  get(k) { try { return localStorage.getItem(k); } catch { return this.mem[k] ?? null; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { this.mem[k] = v; } },
};
let lang = store.get('lang') === 'ar' ? 'ar' : 'en';
let me = null;
const t = (s) => (lang === 'ar' && AR[s]) || s;

/* ---------- html`` escapes every value unless it is itself html`` ---------- */
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const part = (v) => (v instanceof Safe ? v.s : Array.isArray(v) ? v.map(part).join('') : v === null || v === undefined || v === false ? '' : esc(v));
const html = (s, ...v) => new Safe(s.reduce((out, str, i) => out + str + (i < v.length ? part(v[i]) : ''), ''));

/* ---------- API ---------- */
async function api(path, { method = 'GET', body } = {}) {
  const headers = {}, token = store.get('token');
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res;
  try { res = await fetch(`/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }); }
  catch { throw Object.assign(new Error(t('Cannot reach the server. Check that it is running.')), { status: 0 }); }
  const data = await res.json().catch(() => ({}));
  if (res.ok) return data;
  const err = Object.assign(new Error(data.error || `Error ${res.status}`), { status: res.status, fields: data.fields });
  if (token && (res.status === 401 || /suspended/.test(err.message))) { logout(); }
  throw err;
}
const post = (p, body = {}) => api(p, { method: 'POST', body });
const qs = (o) => { const s = new URLSearchParams(Object.entries(o).filter(([, v]) => v !== '' && v != null)).toString(); return s ? `?${s}` : ''; };

function logout() { store.set('token', null); me = null; go('a07'); }
async function signedIn(out) { store.set('token', out.token); me = out.user; const back = store.get('back'); store.set('back', null); go(back || (me.role === 'admin' ? 'd25' : 'b08')); }

/* ---------- formatting & components ---------- */
const date = (s) => (s ? new Date(s).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-US', { year: 'numeric', month: 'short', day: 'numeric' }) : '—');
const STATUS = { open: 'Open for adoption', revival: 'In revival', draft: 'Draft', archived: 'Archived', pending: 'Pending', approved: 'Approved', declined: 'Declined', changes: 'Changes requested', cancelled: 'Cancelled', active: 'Active', suspended: 'Suspended', todo: 'To Do', progress: 'In Progress', done: 'Done', low: 'Low', medium: 'Medium', high: 'High', owner: 'Owner', maintainer: 'Maintainer', developer: 'Developer', contributor: 'Contributor', viewer: 'Viewer', admin: 'Administrator', request: 'Request', task: 'Task', project: 'Project', commit: 'Commit', merged: 'Merged', ownership: 'Ownership review', spam: 'Spam' };
const label = (k) => t(STATUS[k] || k);
const COLOR = { revival: 'g', approved: 'g', active: 'g', done: 'g', merged: 'g', pending: 'w', changes: 'w', high: 'w', draft: 'w', declined: 'e', suspended: 'e', open: 'i' };
const tag = (text, k = '') => html`<span class="tag ${k}">${text}</span>`;
const badge = (k) => tag(label(k), COLOR[k]);
const tags = (list) => (list || []).map((x) => html`${tag(x)} `);
const bar = (n) => html`<div class="bar"><b style="width:${Number(n) || 0}%"></b></div>`;
const card = (inner, k = '') => html`<div class="c ${k}">${inner}</div>`;
const alertBox = (title, text, k = '') => html`<div class="al ${k}"><b>${title}</b><br>${text}</div>`;
const head = (title, sub, actions = '') => html`<div class="hh"><div><h1>${title}</h1><p class="sub">${sub}</p></div><div class="row" style="margin:0">${actions}</div></div>`;
const crumbs = (...items) => html`<p class="sub bc">${items.map((x, i) => html`${i ? ' / ' : ''}${x}`)}</p>`;
const link = (to, text, k = '') => html`<a class="${k}" href="#${to}">${text}</a>`;
const button = (text, act, data = {}, k = '') => html`<button type="button" class="b ${k}" data-act="${act}" ${new Safe(Object.entries(data).map(([a, v]) => `data-${a}="${esc(v)}"`).join(' '))}>${text}</button>`;
const empty = (text) => html`<div class="sd">${text}</div>`;
const initials = (u) => html`<span class="av">${u?.initials || '?'}</span>`;
const field = (name, text, value = '', attrs = '') => html`<label>${text}<input name="${name}" value="${value ?? ''}" dir="auto" ${new Safe(attrs)}><span class="err" data-err="${name}"></span></label>`;
const area = (name, text, value = '', attrs = '') => html`<label>${text}<textarea name="${name}" dir="auto" ${new Safe(attrs)}>${value ?? ''}</textarea><span class="err" data-err="${name}"></span></label>`;
const options = (list, value) => list.map(([v, text]) => html`<option value="${v}" ${String(v) === String(value ?? '') ? new Safe('selected') : ''}>${text}</option>`);
const select = (name, text, list, value, attrs = '') => html`<label>${text}<select name="${name}" ${new Safe(attrs)}>${options(list, value)}</select><span class="err" data-err="${name}"></span></label>`;
const check = (name, text, on = false, attrs = '') => html`<label class="ck"><input type="checkbox" name="${name}" ${on ? new Safe('checked') : ''} ${new Safe(attrs)}><span>${text}</span></label><span class="err" data-err="${name}"></span>`;
const submit = (text, k = 'p', attrs = '') => html`<button type="submit" class="b ${k}" ${new Safe(attrs)}>${text}</button>`;
const form = (name, inner, data = {}) => html`<form data-form="${name}" novalidate ${new Safe(Object.entries(data).map(([a, v]) => `data-${a}="${esc(v)}"`).join(' '))}>${inner}<p class="err" data-err="_"></p></form>`;
const table = (headers, rows) => card(rows.length ? html`<table><tr>${headers.map((h) => html`<th>${h}</th>`)}</tr>${rows.map((r) => html`<tr>${r.map((c) => html`<td>${c}</td>`)}</tr>`)}</table>` : empty(t('Nothing here yet.')), 'tb');
const tabBar = (items, current) => html`<div class="tabs">${items.map(([to, text, key]) => html`<a class="${key === current ? 'on' : ''}" href="#${to}">${text}</a>`)}</div>`;
const item = (title, sub, to, right = '') => { const inner = html`<div><b>${title}</b><span class="sub">${sub}</span></div><span class="sub">${right}</span>`; return to ? html`<a class="li card" href="#${to}">${inner}</a>` : html`<div class="li">${inner}</div>`; };
const stat = (title, value, sub, to) => { const inner = html`<span class="sub">${title}</span><div class="st">${value}</div><span class="sub">${sub}</span>`; return to ? html`<a class="c card" href="#${to}">${inner}</a>` : card(inner); };
const projectCard = (p, extra = '') => html`<a class="c pc card" href="#a03/${p.id}"><i class="ic">◇</i><h3>${p.title}</h3><p class="sub">${p.description}</p><p class="tech">${p.tech.join(' · ')}<br>${p.completion}% ${t('complete')}</p>${bar(p.completion)}<div>${tag(`${label(p.status)} · ${p.license}`, COLOR[p.status])}</div><p class="sub">${t('By')} ${p.owner.name}</p>${extra}</a>`;
const pager = (out, route, q) => html`<div class="row"><span class="sub">${out.showing}</span><span class="sp"></span>${out.page > 1 ? link(`${route}${qs({ ...q, page: out.page - 1 })}`, t('Previous'), 'b') : ''}<span class="sub">${out.page} / ${out.pages}</span>${out.page < out.pages ? link(`${route}${qs({ ...q, page: out.page + 1 })}`, t('Next'), 'b') : ''}</div>`;

/* Server links ("/tasks/4") -> screens */
const toRoute = (path = '') => { const [, a, id, b] = path.split('/'); if (a === 'projects') return b === 'github' ? `c23/${id}` : `a03/${id}`; if (a === 'tasks') return `c21/${id}`; if (a === 'requests') return id ? `b14/${id}` : 'b14'; return { team: 'c19', recommended: 'b18', admin: 'd25' }[a] || 'b08'; };

/* ---------- toasts & modals ---------- */
function toast(title, bad = false) {
  const d = document.createElement('div'); d.className = `tst${bad ? ' bad' : ''}`; d.textContent = `${bad ? '⚠' : '✓'} ${t(title)}`;
  document.getElementById('toasts').append(d); setTimeout(() => d.remove(), bad ? 5000 : 3000);
}
const modal = (inner) => { document.getElementById('o').innerHTML = inner ? html`<div class="ov"><div class="md" role="dialog" aria-modal="true">${inner}</div></div>`.s : ''; };
const closeButton = () => button(t('Cancel'), 'close');
let pendingConfirm = null;
/* Every destructive or decision action goes through this explicit confirmation. */
function confirmBox({ title, text, ok, danger, extra = '', run }) {
  pendingConfirm = run;
  modal(form('confirm', html`<h2 style="margin:0">${title}</h2><p class="sub">${text}</p>${extra}<div class="ft">${closeButton()}${submit(ok, danger ? 'r' : 'p')}</div>`));
}

/* ---------- screens, router, events ---------- */
const screens = {}, forms = {}, actions = {};
const PUBLIC = ['a01', 'a02', 'a03', 'a04', 'a05', 'a06', 'a07', 'reset'];
const NAV = [['b08', 'Dashboard'], ['b09', 'My Projects'], ['a02', 'Explore'], ['a04', 'Reusable Modules'], ['b14', 'Adoption Requests'], ['c19', 'Team Workspace'], ['c20', 'Tasks'], ['c24', 'Notifications'], ['b17', 'Profile']];
const parseHash = () => { const [path, query] = (location.hash.slice(1) || 'a01').split('?'); const [id, arg] = path.split('/'); return { id, arg, q: Object.fromEntries(new URLSearchParams(query || '')) }; };
function go(to) { if (location.hash.slice(1) === to) draw(); else location.hash = to; }
/* Redraw in place, keeping a comment that is still being typed. */
const reload = async () => {
  const typed = document.querySelector('form[data-form=comment] [name=body]'), text = typed?.value, id = typed?.form.dataset.id;
  await draw(true);
  const box = id && document.querySelector(`form[data-form=comment][data-id="${id}"] [name=body]`); if (box && !box.value) box.value = text;
};

const langButton = () => html`<button type="button" class="b" data-act="lang" lang="${lang === 'ar' ? 'en' : 'ar'}">${lang === 'ar' ? 'English' : 'العربية'}</button>`;
function layout(id, body, unread) {
  if (!me) return html`<header class="nv"><a class="lg" href="#a01"><i>A</i>The Afterlife</a>${link('a02', t('Explore Projects'))}${link('a04', t('Reusable Modules'))}<span class="sp"></span>${langButton()}<a class="b" style="margin:0" href="#a07">${t('Login')}</a><a class="b p" style="margin:0" href="#a06">${t('Sign Up')}</a></header><main class="m">${body}</main><footer><span>© 2026 The Afterlife · ${t('Good projects deserve another chapter.')}</span></footer>`;
  const items = me.role === 'admin' ? [['d25', 'Administration'], ...NAV] : NAV;
  return html`<div class="app"><aside><a class="lg" href="#b08"><i>A</i>The Afterlife</a><nav>${items.map(([to, text]) => html`<a class="${to === id ? 'on' : ''}" href="#${to}">${t(text)}${to === 'c24' && unread ? ` (${unread})` : ''}</a>`)}</nav><div class="ub">${initials(me)}<div style="display:grid"><b>${me.name}</b><small>${label(me.role)}</small></div></div></aside><div><header class="hd"><b>The Afterlife</b>${langButton()}${button(t('Log out'), 'logout')}</header><main class="m" style="max-width:none">${body}</main></div></div>`;
}

let turn = 0;
async function draw(keepScroll) {
  const mine = ++turn, route = parseHash(), id = screens[route.id] ? route.id : 'a01';
  document.documentElement.lang = lang; document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  modal(null);
  if (store.get('token') && !me) { try { me = await api('/me'); } catch (e) { if (e.status) store.set('token', null); } }
  if (!me && !PUBLIC.includes(id)) { store.set('back', location.hash.slice(1)); return go('a07'); }
  let body, unread = 0;
  try {
    [body, unread] = await Promise.all([screens[id](route), me ? api('/notifications').then((n) => n.counts.unread).catch(() => 0) : 0]);
  } catch (e) { body = html`${alertBox(t('Something went wrong'), t(e.message), 'e')}<div class="row">${button(t('Try again'), 'retry')}${link(me ? 'b08' : 'a01', t('Home'), 'b')}</div>`; }
  if (mine !== turn || body === undefined) return;
  document.getElementById('r').innerHTML = layout(id, body, unread).s;
  if (!keepScroll) scrollTo(0, 0);
}

function showErrors(el, e) {
  el.querySelectorAll('[data-err]').forEach((x) => { x.textContent = ''; });
  const left = [];
  Object.entries(e.fields || {}).forEach(([k, v]) => { const key = k === 'repo_url' ? 'repoUrl' : k, box = el.querySelector(`[data-err="${CSS.escape(key)}"]`); if (box) box.textContent = t(v); else left.push(t(v)); });
  const general = el.querySelector('[data-err="_"]'); const text = [t(e.message), ...left].join(' ');
  if (general) general.textContent = text; else toast(text, true);
}

function start() {
  document.addEventListener('submit', async (ev) => {
    const el = ev.target.closest('form[data-form]'); if (!el) return;
    ev.preventDefault(); if (el.dataset.busy) return;
    const btn = ev.submitter, data = Object.fromEntries(new FormData(el));
    el.dataset.busy = '1'; if (btn) btn.disabled = true;
    try { await forms[el.dataset.form](data, el, btn); } catch (e) { console.warn(e); showErrors(el, e); }
    delete el.dataset.busy; if (btn) btn.disabled = false;
  });
  document.addEventListener('click', async (ev) => {
    if (ev.target.classList.contains('ov')) return modal(null);
    const el = ev.target.closest('[data-act]'); if (!el || el.tagName === 'SELECT' || el.type === 'checkbox') return;
    el.disabled = true;
    try { await actions[el.dataset.act](el.dataset, el); } catch (e) { toast(e.message, true); }
    el.disabled = false;
  });
  document.addEventListener('change', async (ev) => {
    const el = ev.target;
    if (el.closest('form[data-auto]')) return el.form.requestSubmit();
    if (el.dataset.act && (el.tagName === 'SELECT' || el.type === 'checkbox')) { try { await actions[el.dataset.act](el.dataset, el); } catch (e) { toast(e.message, true); reload(); } }
  });
  document.addEventListener('input', (ev) => { const el = ev.target; if (el.dataset.input) actions[el.dataset.input](el.dataset, el); });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') modal(null); });
  addEventListener('hashchange', () => draw());
  draw();
}

actions.close = () => modal(null);
actions.retry = () => draw();
actions.logout = () => logout();
actions.lang = () => { lang = lang === 'ar' ? 'en' : 'ar'; store.set('lang', lang); const keep = [...document.querySelectorAll('#r form')].map((f) => [...new FormData(f)]); draw(true).then(() => restoreForms(keep)); };
/* Switching language must not wipe what the person typed. */
function restoreForms(keep) {
  document.querySelectorAll('#r form').forEach((f, i) => {
    if (!keep[i]) return; const values = new Map(keep[i]);
    [...f.elements].filter((x) => x.name).forEach((x) => { if (x.type === 'checkbox') x.checked = values.has(x.name); else if (x.type !== 'password' && values.has(x.name)) x.value = values.get(x.name); if (x.dataset.gate) actions.gate(x.dataset, x); });
  });
}
forms.confirm = async (data) => { await pendingConfirm(data); modal(null); };
/* A checkbox that unlocks the form's submit button (license acceptance). */
actions.gate = (_, box) => { const b = box.form.querySelector('[data-gated]'); if (b) b.disabled = !box.checked; };
