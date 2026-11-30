// Database layer: schema + demo seed. Run `node db.js --reset` to rebuild demo data.
const { DatabaseSync } = require('node:sqlite');
const crypto = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');

const FILE = process.env.DB_FILE || path.join(__dirname, 'afterlife.db');
const hash = (pw) => { const s = crypto.randomBytes(16).toString('hex'); return s + ':' + crypto.scryptSync(pw, s, 32).toString('hex'); };
const j = JSON.stringify;
const now = (d = 0) => new Date(Date.now() - d * 864e5).toISOString();

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL, pass TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'developer', skills TEXT DEFAULT '[]', hours TEXT DEFAULT '', bio TEXT DEFAULT '', location TEXT DEFAULT '',
  title TEXT DEFAULT '', github TEXT DEFAULT '', website TEXT DEFAULT '', status TEXT DEFAULT 'active', joined TEXT);
CREATE TABLE IF NOT EXISTS projects(id INTEGER PRIMARY KEY, title TEXT NOT NULL, description TEXT, category TEXT, tech TEXT DEFAULT '[]',
  completion INTEGER DEFAULT 0, status TEXT DEFAULT 'draft', license TEXT DEFAULT 'MIT', owner_id INTEGER NOT NULL, repo_url TEXT, docs TEXT,
  paused_reason TEXT, built TEXT DEFAULT '[]', todo TEXT DEFAULT '[]', prefix TEXT, tests INTEGER DEFAULT 0, copyright TEXT, created TEXT, updated TEXT);
CREATE TABLE IF NOT EXISTS modules(id INTEGER PRIMARY KEY, name TEXT, description TEXT, tech TEXT DEFAULT '[]', license TEXT, project_id INTEGER,
  version TEXT, features TEXT DEFAULT '[]', files TEXT DEFAULT '[]', compat TEXT, tests INTEGER DEFAULT 0, created TEXT);
CREATE TABLE IF NOT EXISTS saves(user_id INTEGER, kind TEXT, ref_id INTEGER, created TEXT, PRIMARY KEY(user_id,kind,ref_id));
CREATE TABLE IF NOT EXISTS requests(id INTEGER PRIMARY KEY, project_id INTEGER, user_id INTEGER, kind TEXT DEFAULT 'project', module_id INTEGER,
  skills TEXT DEFAULT '[]', plan TEXT, hours TEXT, status TEXT DEFAULT 'pending', note TEXT, created TEXT, decided TEXT);
CREATE TABLE IF NOT EXISTS members(project_id INTEGER, user_id INTEGER, role TEXT, can_read INTEGER DEFAULT 1, can_contribute INTEGER DEFAULT 0,
  can_manage INTEGER DEFAULT 0, PRIMARY KEY(project_id,user_id));
CREATE TABLE IF NOT EXISTS invitations(id INTEGER PRIMARY KEY, project_id INTEGER, email TEXT, role TEXT, token TEXT, status TEXT DEFAULT 'pending', created TEXT);
CREATE TABLE IF NOT EXISTS tasks(id INTEGER PRIMARY KEY, project_id INTEGER, num INTEGER, title TEXT, description TEXT, status TEXT DEFAULT 'todo',
  priority TEXT DEFAULT 'medium', assignee_id INTEGER, due TEXT, criteria TEXT DEFAULT '[]', pr_number INTEGER, created_by INTEGER, created TEXT, updated TEXT);
CREATE TABLE IF NOT EXISTS comments(id INTEGER PRIMARY KEY, task_id INTEGER, user_id INTEGER, body TEXT, created TEXT);
CREATE TABLE IF NOT EXISTS activity(id INTEGER PRIMARY KEY, project_id INTEGER, user_id INTEGER, text TEXT, link TEXT, created TEXT);
CREATE TABLE IF NOT EXISTS notifications(id INTEGER PRIMARY KEY, user_id INTEGER, type TEXT, title TEXT, body TEXT, link TEXT, is_read INTEGER DEFAULT 0, created TEXT);
CREATE TABLE IF NOT EXISTS github(project_id INTEGER PRIMARY KEY, repo TEXT, branch TEXT DEFAULT 'main', connected INTEGER DEFAULT 1, last_synced TEXT);
CREATE TABLE IF NOT EXISTS commits(id INTEGER PRIMARY KEY, project_id INTEGER, ref TEXT, title TEXT, author TEXT, state TEXT, created TEXT);
CREATE TABLE IF NOT EXISTS reports(id INTEGER PRIMARY KEY, project_id INTEGER, reporter_id INTEGER, kind TEXT, note TEXT, status TEXT DEFAULT 'open', created TEXT);
CREATE TABLE IF NOT EXISTS moderation_log(id INTEGER PRIMARY KEY, admin_id INTEGER, user_id INTEGER, action TEXT, note TEXT, created TEXT);
CREATE TABLE IF NOT EXISTS resets(token TEXT PRIMARY KEY, user_id INTEGER, expires INTEGER);
CREATE INDEX IF NOT EXISTS ix_tasks ON tasks(project_id); CREATE INDEX IF NOT EXISTS ix_notif ON notifications(user_id);`;

function open(file = FILE) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;'); db.exec(SCHEMA);
  migrate(db);
  if (!db.prepare('SELECT 1 FROM users LIMIT 1').get()) seed(db);
  return db;
}

// Adds new columns to databases created by earlier versions.
function migrate(db) {
  const have = db.prepare('PRAGMA table_info(requests)').all().map((c) => c.name);
  ['applicant_name', 'experience', 'license_name', 'license_accepted_at'].filter((c) => !have.includes(c)).forEach((c) => db.exec(`ALTER TABLE requests ADD COLUMN ${c} TEXT`));
}

function seed(db) {
  const ins = (t, o) => db.prepare(`INSERT INTO ${t}(${Object.keys(o)}) VALUES(${Object.keys(o).map(() => '?')})`).run(...Object.values(o));
  const pw = hash('password123');
  const U = [
    ['Maya Chen', 'maya@example.com', 'owner', ['TypeScript', 'Node.js', 'PostgreSQL', 'REST APIs', 'Docker', 'Testing', 'Documentation'], '4–6 hours a week', 'Backend developer', 'Portland, OR', 'I build practical backend tools and care about clear APIs, useful documentation, and making good code easier to pick up.', 'github.com/mayachen', 'mayachen.dev', 540],
    ['Alex Rivera', 'alex@example.com', 'developer', ['Node.js', 'React'], '5–8 hours a week', '', '', '', '', '', 140],
    ['Leo Martin', 'leo@example.com', 'developer', ['TypeScript', 'Testing'], '5 hours a week', '', '', '', '', '', 400],
    ['Priya Shah', 'priya@example.com', 'owner', ['Python', 'Django'], '4 hours a week', '', '', '', '', '', 300],
    ['Elena Brooks', 'elena@example.com', 'developer', ['TypeScript', 'Node.js'], '5–8 hours a week', '', '', '', '', '', 60],
    ['Sam Wilson', 'sam@example.com', 'owner', ['React', 'TypeScript'], '6 hours a week', '', '', '', '', '', 90],
    ['Jamie Park', 'jamie@example.com', 'owner', ['Next.js', 'Supabase'], '3 hours a week', '', '', '', '', '', 80],
    ['Noah Lee', 'noah@example.com', 'owner', ['Node.js', 'Redis'], '4 hours a week', '', '', '', '', '', 70],
    ['Nina Patel', 'nina@example.com', 'developer', ['React'], '2 hours a week', '', '', '', '', '', 25],
    ['Chris Taylor', 'chris@example.com', 'owner', [], '', '', '', '', '', '', 70],
    ['Jordan Blake', 'admin@example.com', 'admin', [], '', 'Administrator', '', '', '', '', 800],
  ];
  U.forEach(([name, email, role, skills, hours, title, loc, bio, gh, web, ago]) =>
    ins('users', { name, email, pass: pw, role, skills: j(skills), hours, title, location: loc, bio, github: gh, website: web, joined: now(ago), status: name === 'Chris Taylor' ? 'suspended' : 'active' }));
  const P = [
    ['TaskFlow API', 'A practical task management backend, ready for its next chapter.', 'Backend & APIs', ['TypeScript', 'Node.js 20', 'PostgreSQL 15', 'Express'], 68, 'open', 'MIT', 1, 'TF', ['JWT authentication', 'Projects and task CRUD', 'Role-based permissions', 'OpenAPI documentation'], ['Webhook delivery', 'Integration test suite', 'Docker deployment guide', 'Email notifications'], 'My availability changed after a new role. I’d love to see this foundation used rather than rewritten.', 18],
    ['Campus Connect', 'Bring student communities, events, and ideas together.', 'Web apps', ['React', 'Firebase', 'Tailwind'], 42, 'open', 'Apache 2.0', 2, 'CC', ['Event listings'], ['Onboarding'], 'Graduated and moved cities.', 4],
    ['Open Source Inventory', 'Simple stock tracking for small, independent teams.', 'Web apps', ['Python', 'Django', 'PostgreSQL'], 75, 'revival', 'MIT', 4, 'OI', ['Stock records', 'CSV import', 'Low-stock alerts'], ['Reports'], 'Time.', 9],
    ['DevNotes', 'A focused Markdown workspace built for developers.', 'Developer tools', ['React', 'TypeScript', 'SQLite'], 55, 'open', 'MIT', 6, 'DN', ['Editor'], ['Sync'], 'Switched stack.', 6],
    ['LocalLink', 'A lightweight directory for neighborhood businesses.', 'Web apps', ['Next.js', 'Supabase', 'TypeScript'], 36, 'open', 'Apache 2.0', 7, 'LL', ['Listings'], ['Search'], 'New job.', 3],
    ['StatusKit', 'Transparent incident updates for small engineering teams.', 'Developer tools', ['Node.js', 'Redis', 'React'], 81, 'revival', 'MIT', 8, 'SK', ['Status page', 'Incidents', 'Subscribers'], ['Email digests'], 'Burnout.', 12],
    ['QueryPocket', 'A pocket SQL client.', 'Developer tools', ['React', 'TypeScript', 'SQLite'], 55, 'draft', 'MIT', 1, 'QP', [], [], '', 2],
  ];
  P.forEach(([title, description, category, tech, completion, status, license, owner, prefix, built, todo, why, tests], i) =>
    ins('projects', { title, description, category, tech: j(tech), completion, status, license, owner_id: owner, prefix, built: j(built), todo: j(todo), paused_reason: why, tests,
      repo_url: `https://github.com/${title.toLowerCase().replace(/\s+/g, '-')}`, docs: 'README · API reference · Architecture notes · Setup guide', copyright: U[owner - 1][0], created: now(40 - i), updated: now(i + 1) }));
  [[1, 1, 'owner', 1, 1, 1], [1, 3, 'maintainer', 1, 1, 1], [1, 2, 'developer', 1, 1, 0], [1, 9, 'viewer', 1, 0, 0], [3, 1, 'contributor', 1, 1, 0], [3, 4, 'owner', 1, 1, 1], [2, 1, 'contributor', 1, 1, 0], [2, 2, 'owner', 1, 1, 1]]
    .forEach(([p, u, role, r, c, m]) => ins('members', { project_id: p, user_id: u, role, can_read: r, can_contribute: c, can_manage: m }));
  [['Auth Starter', 'JWT authentication with refresh tokens and role checks.', ['TypeScript', 'Express'], 'MIT'], ['Inventory Core', 'Stock movements, product records, and low-stock alerts.', ['Python', 'Django'], 'MIT'],
   ['Campus Events', 'Event listings, RSVPs, and calendar exports.', ['React', 'Firebase'], 'Apache 2.0'], ['Markdown Editor', 'An accessible editor with live preview and shortcuts.', ['React', 'TypeScript'], 'MIT'],
   ['Mail Queue', 'Background email jobs with retry and delivery logging.', ['Node.js', 'Redis'], 'MIT'], ['CSV Importer', 'Validated imports, column mapping, and clear error reports.', ['Python', 'Pandas'], 'Apache 2.0']]
    .forEach(([name, description, tech, license], i) => ins('modules', { name, description, tech: j(tech), license, project_id: [1, 3, 2, 4, 6, 3][i], version: '0.8.2', created: now(10 - i), tests: 18,
      features: j(['Login, registration, and secure password hashing', 'Refresh token rotation and session revocation', 'Read, Contribute, and Manage role middleware', 'Environment example and installation guide']),
      files: j(['src/auth/', 'middleware/roles.ts', 'tests/auth.test.ts', 'README.md', 'LICENSE', '.env.example']), compat: 'Node.js 20+ · Express 4.x · PostgreSQL 15+ · TypeScript 5.x' }));
  [[5, 'pending', 0, ['TypeScript', 'Node.js'], '3 years building Node.js APIs.', 'I’d start with integration tests and notifications. I can contribute 5–8 hours a week and document the deployment flow.'],
   [6, 'pending', 1, ['React', 'TypeScript'], 'Front-end developer for 4 years.', 'I want to build an admin dashboard on top of the API and improve the docs along the way.'],
   [7, 'pending', 2, ['Next.js', 'PostgreSQL'], 'Maintains a small SaaS using PostgreSQL.', 'I can finish the Docker deployment guide and review the database indexes, about 3 hours a week.'],
   [2, 'approved', 5, ['Node.js', 'React'], '', 'I would like to help with webhook delivery and retries over the next two months.'],
   [10, 'declined', 6, [], '', 'Interested in this project, please give me access to the code.']].forEach(([u, status, ago, skills, experience, plan]) =>
    ins('requests', { project_id: 1, user_id: u, skills: j(skills), experience, hours: '5–8 hours a week', status, created: now(ago), plan, license_name: 'MIT', license_accepted_at: now(ago) }));
  [['Document Docker deployment', 'todo', 'medium', 1, 7], ['Add email notifications', 'todo', 'medium', 2, 9], ['Review API rate limits', 'todo', 'low', 3, 10], ['Add webhook retry logic', 'progress', 'high', 2, 3],
   ['Test role permissions', 'progress', 'high', 3, 4], ['Add token rotation', 'done', 'high', 1, -2], ['Update OpenAPI reference', 'done', 'medium', 3, -3]]
    .forEach(([title, status, priority, who, due], i) => ins('tasks', { project_id: 1, num: [27, 28, 29, 24, 25, 21, 22][i], title, status, priority, assignee_id: who, due: now(-due).slice(0, 10), created_by: 1, created: now(5), updated: now(1),
      description: 'Retry failed webhook deliveries with exponential backoff. Stop after five attempts and preserve delivery history so maintainers can diagnose failures.', pr_number: title.includes('webhook') ? 42 : null,
      criteria: j([{ text: 'Queue unsuccessful webhook deliveries', done: 1 }, { text: 'Add exponential backoff and a five-attempt limit', done: 1 }, { text: 'Record attempts and final delivery status', done: 0 }, { text: 'Cover timeout and 5xx responses with tests', done: 0 }]) }));
  ins('github', { project_id: 1, repo: 'mayachen/taskflow-api', last_synced: now(0) });
  [['PR #42', 'Webhook retry worker', 'Leo Martin', 'open'], ['a91d8c2', 'Retry queue and backoff', 'Alex Rivera', 'commit'], ['PR #39', 'Token rotation tests', 'Maya Chen', 'merged'], ['f32a9d1', 'OpenAPI reference', 'Leo Martin', 'commit']]
    .forEach(([ref, title, author, state], i) => ins('commits', { project_id: 1, ref, title, author, state, created: now(i * 0.4) }));
  [['request', 'Elena Brooks requested to adopt TaskFlow API', 'A revival plan and skills are ready for your review.', '/requests', 0], ['project', 'Leo requested your review on PR #42', 'TaskFlow API · Add webhook retry worker', '/projects/1/github', 0],
   ['task', 'A task is due soon', 'Add webhook retry logic · Assigned to Alex · Due Oct 29', '/tasks/4', 0], ['request', 'Priya invited you to Open Source Inventory', 'Join the team as a contributor. Owner: Priya Shah · MIT License.', '/team', 0],
   ['project', 'Your contribution was merged', 'TaskFlow API · Token rotation tests · PR #39', '/projects/1', 1], ['project', 'Documentation updated in TaskFlow API', 'Maya added architecture notes and the API reference.', '/projects/1', 1]]
    .forEach(([type, title, body, link, r], i) => ins('notifications', { user_id: 1, type, title, body, link, is_read: r, created: now(i * 0.2) }));
  ins('reports', { project_id: 5, reporter_id: 2, kind: 'ownership', note: 'Unverified code ownership', created: now(1) });
  for (let i = 0; i < 6; i++) ins('reports', { project_id: 2 + (i % 4), reporter_id: 3, kind: i < 2 ? 'ownership' : 'spam', note: 'Reported listing #' + i, created: now(i) });
  ins('moderation_log', { admin_id: 11, user_id: 10, action: 'suspend', note: 'Repeated spam listings', created: now(2) });
  [['Maya', 'Added refresh token setup guide'], ['Leo', 'opened PR #42']].forEach(([n, t], i) => ins('activity', { project_id: 1, user_id: i + 1, text: t, link: '/projects/1', created: now(i * 0.1) }));
}

if (require.main === module) {
  if (process.argv.includes('--reset')) for (const f of [FILE, FILE + '-wal', FILE + '-shm']) fs.rmSync(f, { force: true });
  open(); console.log('Database ready at', FILE, '| demo logins: maya@example.com / alex@example.com / admin@example.com, password: password123');
}
module.exports = { open, hash };
