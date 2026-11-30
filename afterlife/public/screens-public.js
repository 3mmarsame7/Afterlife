// A01–A07 + the AI adopter screen.
const LICENSES = {
  MIT: ['You may use, copy, modify and distribute the code, including commercially.', 'Keep the copyright notice and license text in every copy.', 'The code is provided as-is, without warranty.'],
  'Apache 2.0': ['You may use, modify and distribute the code, including commercially.', 'Keep the license and notices, and state the files you changed.', 'Includes a patent grant. The code is provided as-is, without warranty.'],
  'GPL-3.0': ['You may use, modify and distribute the code.', 'Distributed changes must be released under GPL-3.0 with source code.', 'The code is provided as-is, without warranty.'],
};
const licenseTerms = (name) => html`<div class="terms"><b>${t('License terms')}: ${name}</b><ul>${(LICENSES[name] || ['Read the license file in the repository before you continue.']).map((x) => html`<li>${t(x)}</li>`)}<li><b>${t('Adoption grants contribution access after approval. It does not transfer copyright.')}</b></li></ul></div>`;
const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? u : '');
const TECH = ['TypeScript', 'React', 'Node.js', 'Python', 'Django', 'PostgreSQL', 'Next.js', 'Firebase'];
const choose = (all, list) => [['', t(all)], ...list.map((x) => [x, x])];

screens.a01 = async () => {
  const out = await api('/projects?per_page=3');
  return html`<div class="hero"><div>${tag(t('A new beginning for good ideas'), 'g')}<h1 class="xl">${t('Unfinished doesn’t mean the end.')}</h1><p class="sub">${t('Discover promising software projects. Build on what’s there. Give great ideas the second chapter they deserve.')}</p><div class="row">${link('a02', t('Explore Projects'), 'b p')}${link(me ? 'b10' : 'a06', t('Share your project'), 'b')}</div><p class="sub">${out.total} ${t('projects to revive')}</p></div>
  ${card(html`<span class="sub">${t('FROM PAUSED TO POSSIBLE')}</span><h3>${out.items[0]?.title}</h3><p class="sub">${out.items[0]?.description}</p>${bar(out.items[0]?.completion)}<p class="sub">${t('Discover → Connect → Revive')}</p>`, 'dk')}</div>
  <h2>${t('A head start, not a blank page.')}</h2><div class="g3">${out.items.map((p) => projectCard(p))}</div>
  <h2>${t('From paused project to shared progress.')}</h2><div class="g3">${[['Find your starting point', 'Explore projects by technology, completion, and what’s still missing.'], ['Agree on the next chapter', 'Review ownership and license terms, then send an adoption request.'], ['Make the next commit', 'Plan tasks, connect your repository, and build together.']].map(([a, b], i) => html`<div><span class="sub">0${i + 1}</span><h3>${t(a)}</h3><p class="sub">${t(b)}</p></div>`)}</div>`;
};

screens.a02 = async ({ q }) => {
  const out = await api(`/projects${qs(q)}`);
  return html`${head(t('Find your next beginning.'), t('Explore unfinished projects with a solid foundation and a clear path forward.'), me ? link('b16', t('Saved projects'), 'b') : '')}
  <form data-form="filter" data-route="a02" class="filters"><input name="q" value="${q.q || ''}" placeholder="${t('Search by name or technology')}" dir="auto">
  <select name="tech">${options(choose('Technology: All', TECH), q.tech)}</select>
  <select name="completion">${options([['', t('Completion: Any')], ['0-49', '0–49%'], ['50-74', '50–74%'], ['75-100', '75–100%']], q.completion)}</select>
  <select name="license">${options(choose('License: All', Object.keys(LICENSES)), q.license)}</select>
  <select name="sort">${options([['', t('Recently updated')], ['completion', t('Completion')], ['title', t('Name')]], q.sort)}</select>
  ${submit(t('Search'))}${link('a02', t('Clear filters'))}</form>
  <p><b>${out.total} ${t('projects')}</b></p><br>
  ${out.items.length ? html`<div class="g3">${out.items.map((p) => projectCard(p))}</div>` : empty(t('No projects match these filters.'))}${pager(out, 'a02', q)}`;
};
forms.filter = (data, el) => go(`${el.dataset.route}${qs(data)}`);

screens.a03 = async ({ arg }) => {
  const p = await api(`/projects/${+arg || 1}`), can = p.permissions, r = p.myRequest, open = ['open', 'revival'].includes(p.status);
  let cta = '';
  if (can.manage) cta = html`${link(`b12/${p.id}`, t('Edit project'), 'b p')} ${link(`c20/${p.id}`, t('Open workspace'), 'b')}`;
  else if (can.member) cta = link(`c20/${p.id}`, t('Open workspace'), 'b p');
  else if (r?.status === 'pending') cta = alertBox(t('Request sent'), t('The owner will review your plan and skills.'));
  else if (open) cta = html`${r?.status === 'changes' ? alertBox(t('Changes requested'), r.note, 'w') : ''}<p>${link(`adopt/${p.id}`, t(r?.status === 'changes' ? 'Update your request' : 'Request to Adopt'), 'b p')}</p>`;
  return html`${crumbs(link('a02', t('Explore Projects')), p.title)}
  ${head(p.title, p.description, html`${button(t(p.saved ? 'Saved ✓' : 'Save project'), 'save', { id: p.id, on: p.saved ? 1 : '' })}${me && !can.owner ? button(t('Report'), 'report', { id: p.id }) : ''}`)}
  <div class="row">${badge(p.status)}<span class="sub">${p.category} · ${t('Updated')} ${date(p.updated)}</span></div>
  <div class="g2"><div class="col">${card(html`<h3>${t('About this project')}</h3><p class="sub pre">${p.description}</p>${p.pausedReason ? html`<p><b>${t('Why development paused')}</b></p><p class="sub pre">${p.pausedReason}</p>` : ''}<p>${tags(p.tech)}</p>`)}
  <div class="gh">${card(html`<h3>${t('Already built')}</h3>${p.built.length ? p.built.map((x) => html`<p>✓ ${x}</p>`) : html`<p class="sub">—</p>`}`)}${card(html`<h3>${t('Room to contribute')}</h3>${p.todo.length ? p.todo.map((x) => html`<p>○ ${x}</p>`) : html`<p class="sub">—</p>`}`)}</div>
  ${card(html`<h3>${t('Documentation & repository')}</h3><p>${safeUrl(p.repoUrl) ? html`<a class="ltr" href="${safeUrl(p.repoUrl)}" target="_blank" rel="noopener noreferrer">${p.repoUrl} ↗</a>` : '—'}</p><p class="pre">${p.docs}</p>${me ? html`<p>${link(`c22/${p.id}`, t('Progress'))} · ${link(`c23/${p.id}`, t('GitHub & activity'))}</p>` : ''}`)}</div>
  <div class="col">${card(html`<h3>${t('Ownership & license')}</h3><div class="row">${initials(p.owner)}<div>${me ? link(`b17/${p.owner.id}`, p.owner.name) : html`<b>${p.owner.name}</b>`}<br><span class="sub">${t('Original creator · Project owner')}</span></div></div>${tag(`${p.license} License`, 'i')}${licenseTerms(p.license)}<p class="sub">${t('Project completion')} · ${p.completion}%</p>${bar(p.completion)}${cta}`)}
  ${alertBox(`${t('Revival Score')} · ${p.revivalScore} / 100`, t('Estimated from code and documentation signals. Not a guarantee.'))}</div></div>`;
};
actions.save = async ({ id, on }) => { if (!me) return go('a07'); await api(`/projects/${id}/save`, { method: on ? 'DELETE' : 'PUT' }); toast(on ? 'Removed from saved.' : 'Saved. Find it in Saved projects.'); await reload(); };
actions.report = ({ id }) => modal(form('report', html`<h2 style="margin:0">${t('Report this project')}</h2>${select('kind', t('Reason'), [['ownership', t('Ownership review')], ['spam', t('Spam')]], 'ownership')}${area('note', t('Details'))}<div class="ft">${closeButton()}${submit(t('Send report'))}</div>`, { id }));
forms.report = async (data, el) => { await post(`/projects/${el.dataset.id}/report`, data); modal(null); toast('Thanks. Our team will review this report.'); };

/* ---------- Adopter screen with the AI draft (REQ-40, REQ-51) ---------- */
screens.adopt = async ({ arg }) => {
  const p = await api(`/projects/${+arg}`), r = p.myRequest, mineNow = r && r.status === 'changes' ? r : null;
  if (p.permissions.member || r?.status === 'pending') { go(`a03/${p.id}`); return undefined; }
  const a = mineNow?.applicant;
  return html`${crumbs(link('a02', t('Explore Projects')), link(`a03/${p.id}`, p.title), t('Request to Adopt'))}
  ${head(`${t('Request to adopt')} ${p.title}`, t('Share your skills and a short revival plan with the owner.'))}
  ${mineNow ? html`${alertBox(t('Changes requested'), mineNow.note, 'w')}<br>` : ''}
  <div class="g2"><div>${card(form('adopt', html`
    ${field('name', `${t('Name')} *`, a?.name || me.name, 'maxlength="80"')}
    ${field('skills', `${t('Skills')} *`, (a?.skills || me.skills || []).join(', '), 'maxlength="800" placeholder="TypeScript, Node.js"')}
    ${area('experience', t('Experience'), mineNow ? a.experience : me.bio || me.title, 'maxlength="1000"')}
    ${field('hours', t('Weekly availability'), mineNow?.hours || me.hours, 'maxlength="60"')}
    ${area('plan', `${t('Your message to the owner')} *`, mineNow?.plan || '', 'maxlength="2000" rows="8" data-input="edited"')}
    <div class="row">${button(`✨ ${t('Write me an AI draft')}`, 'aiDraft', { id: p.id })}<span id="aiBadge" hidden>${tag(t('AI draft — review it before sending'), 'w')}</span></div>
    <p class="err" id="aiError" role="alert"></p>
    ${licenseTerms(p.license)}
    ${check('acceptLicense', t('I have read the license terms and understand that adoption does not transfer ownership.'), false, 'data-act="gate" data-gate="1"')}
    <div class="ft">${link(`a03/${p.id}`, t('Cancel'), 'b')}${submit(t('Send request'), 'p', 'data-gated disabled')}</div>`, { id: p.id }))}</div>
  <div class="col">${card(html`<h3>${p.title}</h3><p class="sub">${p.description}</p><p>${tags(p.tech)}</p><p class="sub">${t('Project completion')} · ${p.completion}%</p>${bar(p.completion)}<p><b>${t('Room to contribute')}</b></p>${p.todo.map((x) => html`<p>○ ${x}</p>`)}<p class="sub">${t('Owner')}: ${p.owner.name}</p>`)}
  ${alertBox(t('You stay in charge'), t('The AI only suggests text from what you wrote. Nothing is sent until you press send.'))}</div></div>`;
};
actions.edited = () => { const b = document.getElementById('aiBadge'); if (b) b.hidden = true; };
actions.aiDraft = async ({ id }, btn) => {
  const f = btn.form, note = document.getElementById('aiError'), text = btn.textContent, before = f.plan.value;
  note.textContent = ''; btn.textContent = t('Writing…');
  try {
    const out = await post('/ai/draft-request', { projectId: +id, name: f.elements.name.value, skills: f.skills.value, experience: f.experience.value, message: before, language: lang });
    if (!f.isConnected) return;
    // Never overwrite typing that happened while we waited, or earlier text, without asking.
    const apply = () => { f.plan.value = out.draft; document.getElementById('aiBadge').hidden = false; if (out.mode === 'mock') note.textContent = t('Demo mode: this draft is a template. Add an API key to use real AI.'); };
    if (f.plan.value.trim()) confirmBox({ title: t('Replace your message?'), text: t('The AI draft will replace the text you already wrote.'), ok: t('Use the draft'), run: apply }); else apply();
  } catch (e) { showErrors(f, e.fields ? e : { message: '' }); note.textContent = t(e.message); }
  finally { btn.textContent = text; }
};
forms.adopt = async (data, el) => {
  const out = await post(`/projects/${el.dataset.id}/adopt`, { ...data, acceptLicense: data.acceptLicense === 'on' });
  toast('Request sent'); go('b14?box=outgoing'); return out;
};

screens.a04 = async ({ q }) => {
  const out = await api(`/modules${qs(q)}`);
  return html`${head(t('Good code deserves to be reused.'), t('Focused building blocks from real projects. Review the terms, then make them your own.'))}
  <form data-form="filter" data-route="a04" class="filters"><input name="q" value="${q.q || ''}" placeholder="${t('Search reusable modules')}" dir="auto"><select name="tech">${options(choose('Technology: All', TECH), q.tech)}</select><select name="license">${options(choose('License: All', Object.keys(LICENSES)), q.license)}</select><select name="sort">${options([['', t('Recently added')], ['name', t('Name')]], q.sort)}</select>${submit(t('Search'))}${link('a04', t('Clear filters'))}</form>
  ${out.items.length ? html`<div class="g3">${out.items.map((m) => html`<a class="c pc card" href="#a05/${m.id}"><div>${tag(m.license, 'i')}</div><h3>${m.name}</h3><p class="sub">${m.description}</p><p class="sub">${m.tech.join(' · ')}</p></a>`)}</div>` : empty(t('No modules match these filters.'))}${pager(out, 'a04', q)}`;
};

screens.a05 = async ({ arg }) => {
  const m = await api(`/modules/${+arg || 1}`);
  return html`${crumbs(link('a04', t('Reusable Modules')), m.name)}${head(m.name, m.description, me ? button(t('Save module'), 'saveModule', { id: m.id }) : '')}
  <div class="g2"><div class="col">${card(html`<h3>${t('What’s inside')}</h3>${m.features.map((x) => html`<p>✓ ${x}</p>`)}<p>${tags(m.tech)}</p>`)}${card(html`<h3>${t('Compatibility')}</h3><p class="sub">${m.compatibility}</p>${alertBox(t('Review before production use'), m.warning, 'w')}`)}${card(html`<h3>${t('Included files')}</h3><p class="ltr">${m.files.join(' · ')}</p><p class="sub">${t('Version')} ${m.version} · ${date(m.updated)} · ${m.unitTests} ${t('unit tests')}</p>`)}</div>
  <div class="col">${card(html`<h3>${t('Owner & license')}</h3><p><b>${m.owner.name}</b></p>${licenseTerms(m.license)}${me ? form('module', html`${check('acceptTerms', t('I have read the license and access terms.'), false, 'data-act="gate" data-gate="1"')}${submit(t('Request access'), 'p', 'data-gated disabled')}`, { id: m.id }) : link('a07', t('Log in to request access'), 'b p')}`)}${link(`a03/${m.parentProject.id}`, alertBox(`${t('Part of')} ${m.parentProject.title}`, t('Explore the full project.')))}</div></div>`;
};
actions.saveModule = async ({ id }) => { await api(`/modules/${id}/save`, { method: 'PUT' }); toast('Saved.'); };
forms.module = async (data, el) => { await post(`/modules/${el.dataset.id}/request-access`, { acceptTerms: data.acceptTerms === 'on' }); toast('Access requested'); go('b14?box=outgoing'); };

screens.a06 = async () => {
  if (me) { go('b08'); return undefined; }
  return html`<div class="gh" style="align-items:start">${card(html`${tag(t('Your next chapter starts here'), 'g')}<h1 class="xl">${t('Good ideas need people like you.')}</h1><p>✓ ${t('Clear ownership and license terms')}</p><p>✓ ${t('Projects that match your technology')}</p><p>✓ ${t('A workspace built for shared progress')}</p>`, 'dk')}
  <div><h1>${t('Create your account')}</h1><p class="sub">${t('Already part of the community?')} ${link('a07', t('Log in'))}</p><br>
  ${form('signup', html`${field('name', t('Full name'), '', 'autocomplete="name"')}${field('email', t('Email address'), '', 'type="email" autocomplete="email"')}${field('password', t('Password'), '', 'type="password" autocomplete="new-password"')}<p class="sub">${t('At least 8 characters, one number and one symbol.')}</p><br>${select('role', t('How would you like to start?'), [['owner', t('Project owner')], ['developer', t('Developer')]], 'developer')}${check('acceptTerms', t('I agree to the Terms and Community guidelines.'))}<br>${submit(t('Create account'))}`)}</div></div>`;
};
forms.signup = async (data) => signedIn(await post('/auth/signup', { ...data, acceptTerms: data.acceptTerms === 'on' }));

screens.a07 = async () => {
  if (me) { go(me.role === 'admin' ? 'd25' : 'b08'); return undefined; }
  return html`<div style="max-width:440px;margin:auto"><h1>${t('Log in to The Afterlife')}</h1><p class="sub">${t('New here?')} ${link('a06', t('Create an account'))}</p><br>
  ${form('login', html`${field('email', t('Email address'), '', 'type="email" autocomplete="email"')}${field('password', t('Password'), '', 'type="password" autocomplete="current-password"')}${check('remember', t('Remember me'))}${submit(t('Log in'))}`)}<br>
  ${card(html`<h3>${t('Forgot your password?')}</h3>${form('forgot', html`${field('email', t('Email address'), '', 'type="email"')}${submit(t('Send reset link'), '')}`)}`)}</div>`;
};
forms.login = async (data) => signedIn(await post('/auth/login', { ...data, remember: data.remember === 'on' }));
forms.forgot = async (data, el) => { await post('/auth/forgot', data); el.querySelector('[data-err="_"]').textContent = ''; toast('If the account exists, a reset link was created. It expires in 30 minutes.'); };
screens.reset = async ({ arg }) => html`<div style="max-width:440px;margin:auto"><h1>${t('Choose a new password')}</h1><br>${form('reset', html`${field('password', t('Password'), '', 'type="password" autocomplete="new-password"')}${submit(t('Save password'))}`, { token: arg })}</div>`;
forms.reset = async (data, el) => { await post('/auth/reset', { token: el.dataset.token, password: data.password }); toast('Password changed. Log in now.'); go('a07'); };
