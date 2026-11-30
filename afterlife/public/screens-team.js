// C19–C24 and D25: team, tasks, progress, GitHub, notifications, administration.
screens.c19 = async () => {
  const [team, mine] = await Promise.all([api('/team'), api('/me/invitations')]);
  return html`${head(t('Team Workspace'), t('A small team building useful things together.'))}
  ${mine.length ? html`${card(html`<h3>${t('Invitations for you')}</h3>${mine.map((i) => html`<div class="row"><b>${i.title}</b>${tag(label(i.role))}<span class="sp"></span>${button(t('Accept'), 'accept', { id: i.id }, 'p')}</div>`)}`)}<br>` : ''}
  <div class="g2"><div class="col">${card(html`<h3>${t('Assigned projects')}</h3>${team.projects.map((p) => html`<div style="margin-top:16px"><div class="row" style="margin:0">${link(`a03/${p.id}`, p.title)}<span class="sp"></span>${badge(p.status)}</div><p class="sub">${t('Owner')}: ${p.owner.name} · ${p.openTasks} ${t('open tasks')}</p>${bar(p.completion)}${link(`c20/${p.id}`, t('Task board'))} · ${link(`c22/${p.id}`, t('Progress'))} · ${link(`c23/${p.id}`, 'GitHub')}${['owner', 'maintainer'].includes(p.role) ? html` · ${link(`b15/${p.id}`, t('Members'))}` : ''}</div>`)}${team.projects.length ? '' : empty(t('No projects yet.'))}`)}
  ${card(html`<h3>${t('People & skills')}</h3>${team.people.map((u) => item(u.name, u.focus, `b17/${u.id}`))}`)}</div>
  <div class="col">${card(html`<h3>${t('Pending invitations')}</h3>${team.invitations.map((i) => item(i.email, `${i.title} · ${label(i.role)}`, null, date(i.created)))}${team.invitations.length ? '' : html`<p class="sub">—</p>`}`)}${card(html`<h3>${t('Team activity')}</h3>${team.activity.map((a) => item(a.text, `${a.project} · ${date(a.created)}`, toRoute(a.link)))}`)}</div></div>`;
};
actions.accept = async ({ id }) => { await post(`/invitations/${id}/accept`); toast('You joined the team.'); await reload(); };

/* Pick the requested project, or the first one the person belongs to. */
async function currentProject(arg) {
  const { projects } = await api('/team'), id = +arg || projects[0]?.id;
  return { projects, id };
}
const projectPicker = (route, projects, id) => (projects.length > 1 ? html`<div class="filters"><select data-act="pick" data-route="${route}" aria-label="${t('Project')}">${options(projects.map((p) => [p.id, p.title]), id)}</select></div>` : '');
actions.pick = ({ route }, el) => go(`${route}/${el.value}`);

screens.c20 = async ({ arg, q }) => {
  const { projects, id } = await currentProject(arg);
  if (!id) return html`${head(t('Tasks'), '')}${empty(t('Join or publish a project to see its tasks.'))}`;
  const [d, m] = await Promise.all([api(`/projects/${id}/tasks${qs(q)}`), api(`/projects/${id}/members`)]);
  const mine = m.members.find((x) => x.user.id === me.id);
  return html`${crumbs(link('c19', t('Team Workspace')), link(`a03/${id}`, d.project.title))}${head(t('One task closer to revival.'), `${d.project.title} · ${d.visible} ${t('tasks')}`, mine?.contribute ? button(`＋ ${t('Add task')}`, 'newTask', { id }, 'p') : '')}
  ${projectPicker('c20', projects, id)}
  <form data-form="filter" data-route="c20/${id}" class="filters"><input name="q" value="${q.q || ''}" placeholder="${t('Search tasks')}" dir="auto"><select name="assignee">${options([['', t('Assignee: All')], ...m.members.map((x) => [x.user.id, x.user.name])], q.assignee)}</select><select name="priority">${options([['', t('Priority: All')], ...['low', 'medium', 'high'].map((x) => [x, label(x)])], q.priority)}</select>${submit(t('Search'))}</form>
  <div class="board">${['todo', 'progress', 'done'].map((s) => html`<div class="cl"><div class="row" style="margin:0"><h3>${label(s)}</h3>${tag(d.board[s].length)}</div>${d.board[s].map((x) => html`<a class="c tk card" href="#c21/${x.id}"><span class="sub">${x.key}</span><b dir="auto">${x.title}</b><div>${badge(x.priority)}</div><div class="row" style="margin:0">${initials(x.assignee)}<span class="sub">${x.assignee?.name}</span><span class="sp"></span><span class="sub">${date(x.due)}</span></div></a>`)}</div>`)}</div>`;
};
const taskInputs = (x, members) => html`<div class="gh">${select('status', t('Status'), ['todo', 'progress', 'done'].map((v) => [v, label(v)]), x.status)}${select('priority', t('Priority'), ['low', 'medium', 'high'].map((v) => [v, label(v)]), x.priority)}${select('assigneeId', t('Assignee'), members.map((m) => [m.user.id, m.user.name]), x.assignee?.id)}${field('due', t('Due date'), x.due, 'type="date"')}</div>`;
actions.newTask = async ({ id }) => {
  const m = await api(`/projects/${id}/members`);
  modal(form('newTask', html`<h2 style="margin:0">${t('Create task')}</h2>${field('title', `${t('Title')} *`)}${area('description', t('Description'))}${area('criteria', t('Acceptance criteria (one per line)'))}${taskInputs({ status: 'todo', priority: 'medium', assignee: me }, m.members)}<div class="ft">${closeButton()}${submit(t('Create task'))}</div>`, { id }));
};
forms.newTask = async (d, el) => { await post(`/projects/${el.dataset.id}/tasks`, { ...d, assigneeId: +d.assigneeId, criteria: lines(d.criteria) }); modal(null); toast('Task created.'); await reload(); };

screens.c21 = async ({ arg }) => {
  const x = await api(`/tasks/${+arg}`), m = await api(`/projects/${x.projectId}/members`);
  const mine = m.members.find((a) => a.user.id === me.id), canEdit = mine?.manage || (mine?.contribute && x.assignee?.id === me.id) || me.role === 'admin';
  return html`${crumbs(link(`c20/${x.projectId}`, t('Tasks')), link(`a03/${x.projectId}`, x.project.title), x.key)}${head(x.title, `${t('Created by')} ${x.createdBy?.name} · ${t('Updated')} ${date(x.updated)}`)}
  <div class="g2"><div class="col">${card(html`<h3>${t('What needs to happen')}</h3><p class="sub pre" dir="auto">${x.description || '—'}</p>${x.criteria.length ? html`<p><b>${t('Acceptance criteria')}</b></p>${x.criteria.map((c, i) => html`<label class="ck"><input type="checkbox" data-act="criterion" data-id="${x.id}" data-i="${i}" ${c.done ? new Safe('checked') : ''} ${canEdit ? '' : new Safe('disabled')}><span dir="auto">${c.text}</span></label>`)}<p class="sub">${x.criteriaDone} / ${x.criteria.length}</p>` : ''}`)}
  ${x.linkedDevelopment ? card(html`<h3>${t('Linked development')}</h3>${item(`${x.linkedDevelopment.ref} · ${x.linkedDevelopment.title}`, x.linkedDevelopment.branch, `c23/${x.projectId}`)}`) : ''}
  ${card(html`<h3>${t('Comments')}</h3>${x.comments.map((c) => html`<div class="li"><div><b>${c.user.name}</b><span class="pre" dir="auto">${c.body}</span></div><span class="sub">${date(c.created)}</span></div>`)}${form('comment', html`${area('body', t('Add a comment'))}<div class="ft">${submit(t('Post comment'))}</div>`, { id: x.id })}`)}</div>
  ${card(html`<h3>${t('Task properties')}</h3>${canEdit ? form('task', html`${taskInputs(x, m.members)}${submit(t('Save task'))}`, { id: x.id }) : html`<p>${badge(x.status)} ${badge(x.priority)}</p><p>${x.assignee?.name}</p><p>${date(x.due)}</p>`}`)}</div>`;
};
actions.criterion = async ({ id, i }, el) => { const criteria = Array(+i + 1).fill(null); criteria[+i] = el.checked; await api(`/tasks/${id}`, { method: 'PATCH', body: { criteria } }); await reload(); };
forms.task = async (d, el) => { await api(`/tasks/${el.dataset.id}`, { method: 'PATCH', body: { ...d, assigneeId: +d.assigneeId } }); toast('Your changes to the task are saved.'); await reload(); };
forms.comment = async (d, el) => { await post(`/tasks/${el.dataset.id}/comments`, d); el.reset(); toast('Comment posted'); await reload(); };

screens.c22 = async ({ arg }) => {
  const { projects, id } = await currentProject(arg), r = await api(`/projects/${id || 1}/progress`), k = r.trackedTasks;
  return html`${crumbs(link('c19', t('Team Workspace')), link(`a03/${id || 1}`, t('Project')), t('Progress'))}${head(t('Every contribution moves it forward.'), t('A shared view of what’s built, what’s left, and who’s helping.'), link(`c20/${id || 1}`, t('Task board'), 'b'))}${projectPicker('c22', projects, id)}
  <div class="g3">${card(html`<h3>${t('Project completion')}</h3><div class="st">${r.completion}%</div>${bar(r.completion)}`)}${stat(t('Tracked tasks completed'), `${k.done} / ${k.total}`, `${k.remaining} ${t('remaining')} · ${k.inProgress} ${label('progress')}`, `c20/${id}`)}${stat(t('Active contributors'), r.contributors.length, r.contributors.map((c) => c.name).join(', '))}</div><br>
  <div class="gh">${card(html`<h3>${t('Remaining work')}</h3>${r.remaining.map((x) => item(x.title, label(x.status), `c21/${x.id}`))}<h3>${t('Already built')}</h3>${r.foundations.map((x) => html`<p>✓ ${x}</p>`)}`)}${card(html`<h3>${t('Team contributions')}</h3>${r.contributors.map((c) => html`<p><b>${c.name}</b> · ${c.completedTasks} ${t('tasks completed')}</p>${bar(c.share)}`)}${alertBox(t('Progress, not a leaderboard'), r.note)}`)}</div>`;
};

screens.c23 = async ({ arg }) => {
  const { projects, id } = await currentProject(arg), [g, p] = await Promise.all([api(`/projects/${id || 1}/github`), api(`/projects/${id || 1}`)]);
  return html`${crumbs(link('c19', t('Team Workspace')), link(`a03/${p.id}`, p.title), 'GitHub')}${head(t('The code and the context, together.'), t('Repository connection and recent development. Demo data: no live GitHub sync yet.'), p.permissions.manage && g.connected ? button(`⟳ ${t('Sync now')}`, 'sync', { id: p.id }) : '')}${projectPicker('c23', projects, id)}
  ${card(html`<div class="row" style="margin:0"><div style="flex:1"><h3 class="ltr">${g.repo || '—'}</h3><br><span class="sub">${t('Last synced')} ${date(g.lastSynced)}</span></div>${tag(t(g.connected ? 'Connected' : 'Disconnected'), g.connected ? 'g' : 'e')}${!g.connected && p.permissions.owner ? button(t('Connect repository'), 'reconnect', { id: p.id }, 'p') : ''}</div>`)}
  <h2>${t('Recent commits & pull requests')}</h2>${table([t('Change'), t('Author'), t('Status'), t('Date')], g.activity.map((c) => [html`<span class="ltr">${c.ref} · ${c.title}</span>`, c.author, badge(c.state), date(c.created)]))}<br>${card(html`<h3>${t('Important changes')}</h3>${g.important.map((a) => item(a.text, date(a.created), toRoute(a.link)))}`)}`;
};
actions.sync = async ({ id }) => { await post(`/projects/${id}/github/sync`); toast('Synced just now'); await reload(); };
actions.reconnect = async ({ id }) => { await post(`/projects/${id}/github/reconnect`); toast('Repository connected'); await reload(); };

screens.c24 = async ({ q }) => {
  const f = q.filter || 'all', n = await api(`/notifications${qs(q)}`);
  return html`${head(t('Notifications'), t('Requests, task updates, and important changes across your projects.'), button(`✓ ${t('Mark all as read')}`, 'readAll'))}
  ${tabBar([['c24', `${t('All')} (${n.counts.all})`, 'all'], ['c24?filter=unread', `${t('Unread')} (${n.counts.unread})`, 'unread'], ['c24?filter=request', t('Requests'), 'request'], ['c24?filter=task', t('Tasks'), 'task'], ['c24?filter=project', t('Projects'), 'project']], f)}
  ${card(n.items.length ? n.items.map((x) => html`<div class="li ${x.read ? '' : 'u'}"><div><b>${x.title}</b><span class="sub">${x.body}</span><button type="button" class="lk" style="justify-self:start" data-act="open" data-id="${x.id}" data-to="${toRoute(x.link)}">${t('Open')} →</button></div><div style="text-align:end"><span class="sub">${date(x.created)}</span>${tag(label(x.type))}</div></div>`) : empty(t('You’re all caught up.')))}`;
};
actions.open = async ({ id, to }) => { await post(`/notifications/${id}/read`); go(to); };
actions.readAll = async () => { await post('/notifications/read-all'); toast('Every notification is marked as read.'); await reload(); };

screens.d25 = async ({ q }) => {
  if (me.role !== 'admin') return alertBox(t('Not allowed'), t('Administrators only.'), 'e');
  const tab = q.tab || 'users', o = await api('/admin/overview');
  let body;
  if (tab === 'users') {
    const u = await api(`/admin/users${qs({ q: q.q, page: q.page, status: q.status })}`);
    body = html`<form data-form="filter" data-route="d25" class="filters"><input name="q" value="${q.q || ''}" placeholder="${t('Search name or email')}"><select name="status">${options([['', t('Status: All')], ['active', label('active')], ['suspended', label('suspended')]], q.status)}</select>${submit(t('Search'))}</form>
    ${table([t('User'), t('Role'), t('Joined'), t('Status'), t('Moderation')], u.items.map((x) => [html`${link(`b17/${x.id}`, x.name)}<br><span class="sub ltr">${x.email}</span>`, label(x.role), date(x.joined), badge(x.status), x.role === 'admin' ? '' : button(t(x.status === 'active' ? 'Suspend' : 'Restore'), 'moderate', { id: x.id, who: x.name, kind: x.status === 'active' ? 'suspend' : 'restore' }, 's')]))}${pager(u, 'd25', q)}`;
  } else if (tab === 'projects') {
    const p = await api(`/admin/projects${qs({ page: q.page })}`);
    body = html`${table([t('Project'), t('Owner'), t('Status'), t('Updated'), ''], p.items.map((x) => [link(`a03/${x.id}`, x.title), x.owner.name, badge(x.status), date(x.updated), x.status === 'archived' ? '' : button(t('Archive project'), 'archive', { id: x.id }, 's')]))}${pager(p, 'd25', q)}`;
  } else if (tab === 'reports') {
    const r = await api('/admin/reports');
    body = table([t('Report'), t('Details'), t('Date'), ''], r.map((x) => [link(`a03/${x.projectId}`, x.title), x.note, date(x.created), button(t('Resolve'), 'resolve', { id: x.id }, 's')]));
  } else {
    const log = await api('/admin/moderation-log');
    body = table([t('Administrator'), t('Action'), t('User'), t('Details'), t('Date')], log.map((x) => [x.admin, x.action, x.target || '—', x.note, date(x.created)]));
  }
  return html`${head(t('Administration'), t('Manage accounts, review reports, and keep projects safe to share.'))}<div class="g3">${stat(t('Registered users'), o.users.total, `${o.users.active} ${label('active')} · ${o.users.suspended} ${label('suspended')}`)}${stat(t('Published projects'), o.projects.published, `${o.projects.open} · ${o.projects.revival} ${label('revival')}`)}${stat(t('Pending reports'), o.reports.pending, `${o.reports.ownershipReview} ${label('ownership')}`)}</div><br>
  ${tabBar([['d25', t('Users'), 'users'], ['d25?tab=projects', t('Projects'), 'projects'], ['d25?tab=reports', t('Reports'), 'reports'], ['d25?tab=log', t('Moderation log'), 'log']], tab)}${body}`;
};
actions.moderate = ({ id, who, kind }) => confirmBox({ title: t(kind === 'suspend' ? 'Suspend account?' : 'Restore account?'), text: who, ok: t(kind === 'suspend' ? 'Suspend' : 'Restore'), danger: kind === 'suspend', extra: area('note', t('Short note (optional)')), run: async (d) => { await post(`/admin/users/${id}/${kind}`, d); toast('Saved.'); await reload(); } });
actions.resolve = async ({ id }) => { await post(`/admin/reports/${id}/resolve`); toast('Report resolved'); await reload(); };
