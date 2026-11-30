// B08–B18: dashboard, projects, publishing, adoption requests (with AI summary), permissions, profile.
const lines = (s) => String(s || '').split('\n').map((x) => x.trim()).filter(Boolean);
const commas = (s) => String(s || '').split(/[,،]/).map((x) => x.trim()).filter(Boolean);

screens.b08 = async () => {
  const d = await api('/dashboard'), s = d.stats;
  return html`${head(`${t('Welcome back')}, ${me.name.split(' ')[0]}.`, t('Here’s your workspace today.'), link('b10', `＋ ${t('Publish a project')}`, 'b p'))}
  <div class="g4">${stat(t('Active projects'), s.activeProjects.value, `${s.activeProjects.owned} ${t('owned')} · ${s.activeProjects.contributing} ${t('contributing')}`, 'b09')}${stat(t('Pending requests'), s.pendingRequests, t('Awaiting your review'), 'b14')}${stat(t('Assigned tasks'), s.assignedTasks.value, `${s.assignedTasks.dueThisWeek} ${t('due this week')}`, 'c20')}${stat(t('Contributions'), s.contributions, t('Completed work'), 'b17')}</div><br>
  <div class="g2"><div class="col">${d.activeProjects.length ? html`<div class="gh">${d.activeProjects.map((p) => projectCard(p))}</div>` : empty(t('No projects yet.'))}${table([t('Assigned to you'), t('Project'), t('Due')], d.assigned.map((x) => [link(`c21/${x.id}`, x.title), x.project, date(x.due)]))}</div>
  <div class="col">${d.attention ? card(html`<h3>${t('Needs your attention')}</h3><p>${tag(`${d.attention.adoptionRequests} ${t('Adoption Requests')}`, 'w')}</p><p>${link('b14', t('Review requests'), 'b')}</p>`) : ''}${card(html`<h3>${t('Recent activity')}</h3>${d.recentActivity.map((a) => item(a.text, `${a.project} · ${date(a.created)}`, toRoute(a.link)))}`)}${card(html`<h3>${t('Quick actions')}</h3><p>${link('a02', t('Explore projects'))}</p><p>${link('b18', t('Recommended Projects'))}</p><p>${link('b16', t('Saved projects'))}</p>`)}</div></div>`;
};

screens.b09 = async ({ q }) => {
  const tab = q.tab || 'all', out = await api(`/me/projects${qs(q)}`), c = out.counts;
  return html`${head(t('My Projects'), t('Your ideas, shared foundations, and projects you’re helping move forward.'), link('b10', `＋ ${t('Publish new project')}`, 'b p'))}
  ${tabBar([['b09', `${t('All')} (${c.all})`, 'all'], ['b09?tab=owned', `${t('Owned')} (${c.owned})`, 'owned'], ['b09?tab=contributing', `${t('Contributing')} (${c.contributing})`, 'contributing'], ['b09?tab=archived', `${t('Archived')} (${c.archived})`, 'archived']], tab)}
  <div class="col">${out.items.map((p) => card(html`<div class="row" style="margin:0"><div style="flex:1;min-width:200px"><h3>${link(`a03/${p.id}`, p.title)}</h3><span class="sub">${p.tech.join(' · ')}</span></div>${tag(label(p.relation.toLowerCase()))}${badge(p.status)}<div style="width:200px"><span class="sub">${p.completion}%</span>${bar(p.completion)}</div>${p.relation === 'Owner' ? link(p.status === 'draft' ? `b10/${p.id}` : `b12/${p.id}`, t('Edit project'), 'b') : link(`c20/${p.id}`, t('Open workspace'), 'b')}</div>`))}${out.items.length ? '' : empty(t('Nothing here yet.'))}</div>
  ${out.draftNotice ? html`<br>${alertBox(t('Your draft is saved'), out.draftNotice.text)}` : ''}`;
};

const projectInputs = (p = {}) => html`${field('title', `${t('Project title')} *`, p.title, 'maxlength="120"')}${area('description', `${t('Short description')} *`, p.description, 'maxlength="2000"')}
  <div class="gh">${field('category', `${t('Category')} *`, p.category)}${field('completion', `${t('Completion estimate')} (%) *`, p.completion ?? 0, 'type="number" min="0" max="100"')}</div>
  ${field('tech', t('Technologies (comma separated)'), (p.tech || []).join(', '))}${area('pausedReason', t('Why did development stop?'), p.pausedReason)}
  ${field('repoUrl', `${t('Repository URL')} *`, p.repoUrl, 'type="url" placeholder="https://github.com/you/project"')}${area('docs', t('Documentation'), p.docs)}
  <div class="gh">${area('built', t('Already built (one per line)'), (p.built || []).join('\n'))}${area('todo', t('Room to contribute (one per line)'), (p.todo || []).join('\n'))}</div>`;
const projectBody = (d) => ({ ...d, tech: commas(d.tech), built: lines(d.built), todo: lines(d.todo) });

/* B10 · Publish step 1 */
screens.b10 = async ({ arg }) => {
  const p = arg ? await api(`/projects/${+arg}`) : {};
  return html`${crumbs(link('b09', t('My Projects')), t('Publish project'))}${head(t('Give your project a next chapter.'), t('Start with the foundation. Help future contributors understand what’s possible.'))}
  <div class="row">${tag(`1 ${t('Information')}`, 'i')} → <span class="sub">2 ${t('License & review')}</span></div>
  <div class="g2">${card(form('draft', html`${projectInputs(p)}<div class="ft">${submit(t('Save draft and continue'))}</div>`, { id: arg || '' }))}
  <div class="col">${card(html`<h3>${t('A helpful handoff')}</h3><p>01 ${t('Explain what works.')}<br>02 ${t('Be clear about what’s missing.')}<br>03 ${t('Include a local setup guide.')}<br>04 ${t('Remove credentials and secrets.')}</p>`)}${alertBox(t('You stay in control'), t('Nothing is public until you review ownership and license terms, then publish.'))}</div></div>`;
};
forms.draft = async (data, el) => {
  const id = el.dataset.id;
  const p = id ? await api(`/projects/${id}`, { method: 'PUT', body: projectBody(data) }) : await post('/projects', projectBody(data));
  toast('Draft saved'); go(`b11/${p.id}`);
};

/* B11 · Publish step 2 */
screens.b11 = async ({ arg }) => {
  const p = await api(`/projects/${+arg}`);
  if (p.status !== 'draft') { go(`b12/${p.id}`); return undefined; }
  return html`${crumbs(link('b09', t('My Projects')), t('Publish project'))}${head(t('Set the terms. Share the possibility.'), t('Make ownership and permissions clear before your project goes live.'))}
  <div class="row">${link(`b10/${p.id}`, `✓ ${t('Information')}`)}${tag(`2 ${t('License & review')}`, 'i')}</div>
  <div class="g2">${card(form('publish', html`${select('license', `${t('Project license')} *`, Object.keys(LICENSES).map((x) => [x, x]), p.license)}${field('copyright', `${t('Copyright holder')} *`, p.copyright)}${alertBox(t('Adoption is not an ownership transfer'), t('You retain copyright. Approved developers receive the contribution permissions you grant.'))}${check('confirmOwnership', t('I own this code or have permission to share it.'))}${check('confirmSecrets', t('I have removed secrets and checked third-party licenses.'))}<span class="err" data-err="title"></span><span class="err" data-err="description"></span><span class="err" data-err="category"></span><span class="err" data-err="repoUrl"></span><div class="ft">${link(`b10/${p.id}`, t('Back to information'), 'b')}${submit(t('Publish project'))}</div>`, { id: p.id }))}
  ${card(html`<h3>${p.title}</h3><p class="sub">${p.description}</p><p>${tags(p.tech)}</p>${bar(p.completion)}<p class="ltr">${p.repoUrl}</p>`)}</div>`;
};
forms.publish = async (d, el) => {
  const id = el.dataset.id;
  await api(`/projects/${id}`, { method: 'PUT', body: { license: d.license, copyright: d.copyright } });
  await post(`/projects/${id}/publish`, { confirmOwnership: !!d.confirmOwnership, confirmSecrets: !!d.confirmSecrets });
  toast('Project published'); go(`a03/${id}`);
};

/* B12 · Edit + lifecycle */
screens.b12 = async ({ arg }) => {
  const p = await api(`/projects/${+arg || 1}`);
  if (!p.permissions.manage) return alertBox(t('Not allowed'), t('Only project owners and maintainers can do this.'), 'e');
  return html`${crumbs(link('b09', t('My Projects')), link(`a03/${p.id}`, p.title), t('Settings'))}${head(`${t('Edit')} ${p.title}`, t('Keep the handoff clear and your project information up to date.'), badge(p.status))}
  ${tabBar([[`b12/${p.id}`, t('Project information'), 'info'], [`b15/${p.id}`, t('Access & permissions'), 'access'], [`c23/${p.id}`, t('Activity'), 'activity']], 'info')}
  <div class="g2">${card(form('edit', html`${projectInputs(p)}<div class="ft">${submit(t('Save changes'))}</div>`, { id: p.id }))}
  <div class="col">${card(html`<h3>${t('Project lifecycle')}</h3><p>${link(`b13/${p.id}`, t('Project analysis'), 'b')}</p>
  ${p.status === 'draft' ? html`<p>${link(`b11/${p.id}`, t('Publish project'), 'b p')}</p>` : ''}
  ${p.permissions.owner ? html`<p>${p.status === 'archived' ? button(t('Restore project'), 'restore', { id: p.id }) : button(t('Archive project'), 'archive', { id: p.id })}</p><p>${button(t('Delete project'), 'remove', { id: p.id, title: p.title }, 'r')}</p>` : ''}`)}</div></div>`;
};
forms.edit = async (d, el) => { await api(`/projects/${el.dataset.id}`, { method: 'PUT', body: projectBody(d) }); toast('Your changes are saved.'); await reload(); };
actions.archive = ({ id }) => confirmBox({ title: t('Archive project'), text: t('The project will leave Explore. You can restore it later.'), ok: t('Confirm archive'), run: async () => { await post(`/projects/${id}/archive`); toast('Project archived'); go('b09?tab=archived'); } });
actions.restore = async ({ id }) => { await post(`/projects/${id}/restore`); toast('Project restored'); await reload(); };
actions.remove = ({ id, title }) => confirmBox({ title: t('Delete project'), text: `${t('This cannot be undone. Type the project name to confirm.')} (${title})`, ok: t('Delete permanently'), danger: true, extra: field('confirmName', t('Project name')), run: async (d) => { await api(`/projects/${id}`, { method: 'DELETE', body: d }); toast('Project deleted'); go('b09'); } });

/* B13 · Analysis */
screens.b13 = async ({ arg }) => {
  const id = +arg || 1, a = await api(`/projects/${id}/analysis`);
  return html`${crumbs(link('b09', t('My Projects')), link(`b12/${id}`, t('Settings')), t('Project analysis'))}${head(t('A clearer path to revival.'), `${t('Snapshot')} ${date(a.snapshot)}`, button(`⟳ ${t('Refresh report')}`, 'refresh'))}
  <div class="gh">${card(html`<span class="sub">${t('Estimated Revival Score')}</span><div style="font-size:56px;font-weight:700">${a.score} / 100</div>${tag(t(a.label), 'g')}<p class="sub">${a.disclaimer}</p>`, 'dk')}${card(html`<h3>${t('Repository signals')}</h3><p>${tags(a.signals.tech)}</p>${bar(a.signals.completion)}<p class="sub">${a.signals.completion}% ${t('complete')} · ${a.signals.unitTests} ${t('unit tests')} · ${t('Last commit')} ${date(a.signals.lastCommit)}</p><p>README: ${a.signals.readme ? '✓' : '✗'} · API docs: ${a.signals.apiDocs ? '✓' : '✗'}</p>`)}</div><br>
  <div class="gh">${card(html`<h3>${t('Already built')}</h3>${a.completed.map((x) => html`<p>✓ ${x}</p>`)}`)}${card(html`<h3>${t('Room to contribute')}</h3>${a.missing.map((x) => html`<p>○ ${x}</p>`)}`)}</div>
  <h2>${t('Suggested next tasks')}</h2>${table([t('Task'), t('Priority'), ''], a.suggestedTasks.map((x) => [x.title, badge(x.priority), link(`c20/${id}`, t('Open task board'))]))}`;
};
actions.refresh = async () => { await reload(); toast('Report refreshed'); };

/* B14 · Adoption requests: the owner decides, the AI only summarizes */
screens.b14 = async ({ arg, q }) => {
  let box = q.box || 'incoming', out = await api(`/requests${qs({ box, q: q.q, status: q.status })}`);
  let sel = arg ? await api(`/requests/${+arg}`) : out.items[0];
  const incoming = sel && sel.applicant.id !== me.id;
  const to = (id) => `b14/${id}${qs({ box })}`;
  return html`${head(t('Adoption Requests'), t('Review incoming requests or follow the projects you’ve asked to adopt.'))}
  ${tabBar([['b14', `${t('Incoming')} (${out.counts.incoming})`, 'incoming'], ['b14?box=outgoing', `${t('Outgoing')} (${out.counts.outgoing})`, 'outgoing'], ['b14?box=reviewed', t('Reviewed'), 'reviewed']], box)}
  <div class="g2" style="grid-template-columns:1fr 1fr">${table([t('Project / Applicant'), t('Received'), t('Status')], out.items.map((r) => [link(to(r.id), `${r.project.title} · ${r.applicant.name}`, sel?.id === r.id ? 'lk' : ''), date(r.created), badge(r.status)]))}
  ${sel ? card(html`<h3>${t('Request details')}</h3><div class="row">${initials(sel.applicant)}<div><b>${sel.applicant.name}</b><br><span class="sub">${sel.project.title}${sel.kind === 'module' ? ` · ${t('Module access')}` : ''}</span></div>${badge(sel.status)}</div>
    <p>${tags(sel.applicant.skills)}</p>${sel.applicant.experience ? html`<p><b>${t('Experience')}</b></p><p class="pre" dir="auto">${sel.applicant.experience}</p>` : ''}
    <p><b>${t('Message')}</b></p><p class="pre" dir="auto">${sel.plan}</p>${sel.hours ? html`<p class="sub">${t('Weekly availability')}: ${sel.hours}</p>` : ''}
    <p class="sub">${sel.licenseAccepted ? `✓ ${t('License accepted')}: ${sel.licenseAccepted.license} · ${date(sel.licenseAccepted.at)}` : t('No license acceptance recorded.')}</p>
    ${sel.note ? alertBox(t('Owner note'), sel.note, 'w') : ''}
    ${incoming ? html`<p>${button(`✨ ${t('Summarize with AI')}`, 'aiSummary', { id: sel.id })}</p><div id="aiSummary" aria-live="polite"></div>` : ''}
    ${incoming && sel.status === 'pending' ? html`<hr style="border:0;border-top:1px solid var(--bd);margin:16px 0"><p class="sub">${t('The decision is yours. The AI does not approve or reject anyone.')}</p><div class="row">${button(t('Approve'), 'decide', { id: sel.id, kind: 'approve', who: sel.applicant.name }, 'p')}${button(t('Request changes'), 'decide', { id: sel.id, kind: 'changes', who: sel.applicant.name })}${button(t('Reject'), 'decide', { id: sel.id, kind: 'reject', who: sel.applicant.name }, 'r')}</div>` : ''}
    ${!incoming && sel.status === 'changes' ? html`<p>${link(`adopt/${sel.project.id}`, t('Update your request'), 'b p')}</p>` : ''}
    ${incoming ? html`<p>${link(`b17/${sel.applicant.id}`, t('View profile'))}</p>` : ''}`) : empty(t('No request selected.'))}</div>`;
};
actions.aiSummary = async ({ id }, btn) => {
  const out = document.getElementById('aiSummary'), text = btn.textContent; btn.textContent = t('Summarizing…'); out.innerHTML = '';
  try {
    const s = await post('/ai/summarize-applicant', { requestId: +id, language: lang });
    out.innerHTML = html`<div class="ai">${tag(t('AI summary — check it against the request'), 'w')}<p dir="auto">${s.summary}</p><p><b>${t('Matched skills')}</b><br>${s.matched.length ? tags(s.matched) : '—'}</p><p><b>${t('Missing')}</b></p>${s.missing.length ? s.missing.map((x) => html`<p dir="auto">○ ${x}</p>`) : html`<p>—</p>`}${s.mode === 'mock' ? html`<p class="sub">${t('Demo mode: this summary is a template. Add an API key to use real AI.')}</p>` : ''}</div>`.s;
  } catch (e) { out.innerHTML = alertBox(t('AI unavailable'), t(e.message), 'w').s; }
  finally { btn.textContent = text; }
};
const DECIDE = { approve: ['Approve this request?', 'The developer will get contribution access.', 'Confirm approval', 'Request approved.'], reject: ['Reject this request?', 'The applicant will be notified.', 'Confirm rejection', 'Request rejected'], changes: ['Request changes?', 'The applicant can edit and resend the request.', 'Send to applicant', 'Changes requested'] };
actions.decide = ({ id, kind, who }) => {
  const [title, text, ok, done] = DECIDE[kind];
  confirmBox({ title: t(title), text: `${who} — ${t(text)}`, ok: t(ok), danger: kind === 'reject', extra: kind === 'approve' ? '' : area('note', t(kind === 'changes' ? 'What should change? *' : 'Short note (optional)'), '', 'maxlength="500"'),
    run: async (d) => { await post(`/requests/${id}/${kind}`, d); toast(done); go(`b14/${id}?box=reviewed`); } });
};

/* B15 · Permissions */
screens.b15 = async ({ arg }) => {
  const id = +arg || 1, p = await api(`/projects/${id}`);
  if (!p.permissions.manage) return alertBox(t('Not allowed'), t('Only project owners and maintainers can do this.'), 'e');
  const [m, inv] = await Promise.all([api(`/projects/${id}/members`), api(`/projects/${id}/invitations`)]);
  const box = (x, key) => html`<input type="checkbox" aria-label="${t(key)}" data-act="perm" data-id="${id}" data-user="${x.user.id}" data-key="${key}" ${x[key] ? new Safe('checked') : ''} ${x.locked || key === 'read' ? new Safe('disabled') : ''}>`;
  return html`${crumbs(link('b09', t('My Projects')), link(`b12/${id}`, p.title), t('Access & permissions'))}${head(t('The right access for the right people.'), t('Permissions control workspace access. They do not change copyright or the project license.'), button(t('Invite member'), 'invite', { id }, 'p'))}
  ${table([t('Member'), t('Read'), t('Contribute'), t('Manage'), ''], m.members.map((x) => [html`<b>${x.user.name}</b> · ${label(x.role)}<br><span class="sub ltr">${x.email}</span>`, box(x, 'read'), box(x, 'contribute'), box(x, 'manage'), x.locked ? '' : button(t('Remove'), 'removeMember', { id, user: x.user.id, who: x.user.name }, 's')]))}
  <h2>${t('Pending invitations')}</h2>${table([t('Email address'), t('Role'), ''], inv.map((i) => [html`<span class="ltr">${i.email}</span>`, label(i.role), html`${button(t('Resend'), 'resend', { id: i.id }, 's')} ${button(t('Cancel'), 'uninvite', { id: i.id }, 's')}`]))}`;
};
actions.perm = async ({ id, user, key }, el) => { await api(`/projects/${id}/members/${user}`, { method: 'PATCH', body: { [key]: el.checked } }); toast('Member permissions were saved.'); await reload(); };
actions.removeMember = ({ id, user, who }) => confirmBox({ title: t('Remove member'), text: who, ok: t('Remove'), danger: true, run: async () => { await api(`/projects/${id}/members/${user}`, { method: 'DELETE' }); toast('Member removed'); await reload(); } });
actions.invite = ({ id }) => modal(form('invite', html`<h2 style="margin:0">${t('Invite a teammate')}</h2>${field('email', t('Email address'), '', 'type="email"')}${select('role', t('Role'), [['viewer', label('viewer')], ['developer', label('developer')], ['maintainer', label('maintainer')]], 'developer')}<div class="ft">${closeButton()}${submit(t('Send invitation'))}</div>`, { id }));
forms.invite = async (d, el) => { await post(`/projects/${el.dataset.id}/invitations`, d); modal(null); toast('Invitation created. They can accept it in Team Workspace.'); await reload(); };
actions.resend = async ({ id }) => { await post(`/invitations/${id}/resend`); toast('Invitation resent'); };
actions.uninvite = async ({ id }) => { await api(`/invitations/${id}`, { method: 'DELETE' }); toast('Invitation cancelled'); await reload(); };

screens.b16 = async () => {
  const s = await api('/me/saved');
  return html`${head(t('Saved projects'), t('A shortlist of projects you’d like to help move forward.'), link('a02', t('Explore more'), 'b'))}${s.projects.length ? html`<div class="g3">${s.projects.map((p) => projectCard(p))}</div>` : empty(t('No saved projects yet.'))}
  <h2>${t('Saved modules')}</h2>${s.modules.length ? card(s.modules.map((m) => item(m.name, m.description, `a05/${m.id}`, m.license))) : empty(t('No saved modules yet.'))}`;
};

screens.b17 = async ({ arg }) => {
  const u = await api(`/users/${+arg || me.id}`), own = u.id === me.id;
  const site = (x) => (x ? html`<a class="ltr" href="https://${x.replace(/^https?:\/\//, '')}" target="_blank" rel="noopener noreferrer">${x} ↗</a><br>` : '');
  return html`${head(own ? t('My Profile') : u.name, t('Show the community what you build, know, and care about.'), own ? button(`✎ ${t('Edit profile')}`, 'editProfile', {}, 'p') : '')}
  ${card(html`<div class="row" style="margin:0;gap:24px">${initials(u)}<div style="flex:1"><h1>${u.name}</h1><span class="sub">${[u.title, u.location].filter(Boolean).join(' · ')}</span></div><div>${site(u.github)}${site(u.website)}</div></div>`)}<br>
  <div class="g2" style="grid-template-columns:320px 1fr"><div class="col">${card(html`<h3>${t('About')}</h3><p class="sub pre">${u.bio || '—'}</p><p>${u.hours}</p>`)}${card(html`<h3>${t('Skills')}</h3><p>${u.skills.length ? tags(u.skills) : '—'}</p>`)}${card(html`<h3>${t('Contributions')}</h3><div class="st">${u.contributions.total}</div><p class="sub">${u.contributions.tasksCompleted} ${t('tasks completed')} · ${u.contributions.prsMerged} PRs</p>`)}</div>
  <div class="col">${u.projects.length ? html`<div class="gh">${u.projects.map((p) => projectCard(p))}</div>` : empty(t('No public projects yet.'))}${card(html`<h3>${t('Recent activity')}</h3>${u.recent.map((a) => item(a.text, `${a.project} · ${date(a.created)}`, toRoute(a.link)))}`)}</div></div>`;
};
actions.editProfile = () => modal(form('profile', html`<h2 style="margin:0">${t('Edit profile')}</h2>${field('name', t('Full name'), me.name)}${field('title', t('Job title'), me.title)}${area('bio', t('About'), me.bio)}${field('skills', t('Skills'), me.skills.join(', '))}${field('hours', t('Weekly availability'), me.hours)}${field('location', t('Location'), me.location)}${field('github', 'GitHub', me.github)}${field('website', t('Website'), me.website)}<div class="ft">${closeButton()}${submit(t('Save changes'))}</div>`));
forms.profile = async (d) => { if (!d.name.trim()) throw Object.assign(new Error('Please fill in the required fields.'), { fields: { name: 'Required' } }); me = await api('/me', { method: 'PATCH', body: { ...d, skills: commas(d.skills) } }); modal(null); toast('Your changes are saved.'); await reload(); };

screens.b18 = async () => {
  const r = await api('/me/recommended');
  return html`${head(t('Recommended Projects'), t('Projects selected for your technology interests.'), button(t('Update preferences'), 'editProfile'))}<div class="row">${tags(r.basedOn.skills)}</div>
  ${r.items.length ? html`<div class="g3">${r.items.map((p) => projectCard(p, html`<p class="tech">${p.reason}</p>`))}</div>` : empty(t('Nothing here yet.'))}<br>${alertBox(t('Read the terms before requesting adoption'), r.note)}`;
};
