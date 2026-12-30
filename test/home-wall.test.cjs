/**
 * The owner's home folder is closed to the team but for a short list
 * (owner, 2026-12-27; src/shared/folderAccess.ts homeWall, src/main/homeWall.ts).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');
const electron = require.resolve('electron');
require.cache[electron] = { id: electron, filename: electron, loaded: true, exports: { Notification: class { show() {} static isSupported() { return false; } } } };
const F = loadTs('src/shared/folderAccess.ts');
const W = loadTs('src/main/homeWall.ts');
const { HiveManager } = loadTs('src/main/hive.ts');
const { HookServer } = loadTs('src/main/hooks.ts');

const posix = { skip: process.platform === 'win32' ? 'posix paths' : false };
const BIZ = '/Users/o/Dropbox/Pho';
const layout = { business: BIZ, teamFolders: [`${BIZ}/Finance`, '/Users/o/Sales'], homeWall: { home: '/Users/o', open: ['/Users/o/.local/bin'], app: '/Users/o/HarnessAgents' } };
const oscar = { isGod: false, cwd: `${BIZ}/Finance`, readFolders: ['/Users/o/Receipts'] };
const michael = { isGod: true, cwd: BIZ, readFolders: ['/Users/o/Receipts'] };
const read = (agent, target, tool = 'Read') => F.homeWallDecision(agent, layout, tool, target, true).deny;

test('nobody on the team reads the rest of the owner\'s home folder, and each is told what to do instead', posix, () => {
  // Value: protects=Downloads, Desktop, keys and other businesses stay the owner's; fails_when=a path in the home folder outside the open list is allowed, or a search from above it is; why_new=owner 2026-12-27; seam=homeWallDecision; no_claim=drives outside the home folder
  for (const who of [oscar, michael]) {
    for (const p of ['/Users/o/Downloads/payroll.xlsx', '/Users/o/Desktop', '/Users/o/.ssh/id_rsa', '/Users/o/Documents/Other business/a.md', '/Users/o/Library/Application Support/x/harness.db']) assert.equal(read(who, p), true, p);
    for (const p of ['/Users/o', '/Users', '/']) assert.equal(read(who, p, 'Grep'), true, `a search from ${p}`);
    assert.equal(read(who, '/Users/o/Receipts/a.pdf'), false, 'a folder the owner named');
    assert.equal(read(who, '/Users/o/HarnessAgents/hive/fleet.json'), false, 'the app\'s folder has its own rules');
    assert.equal(read(who, '/usr/share/dict/words'), false, 'outside the home folder');
  }
  assert.equal(read(oscar, `${BIZ}/Finance/march.xlsx`), false);
  assert.equal(read(michael, `${BIZ}/Finance/march.xlsx`), false);
  assert.equal(read(michael, '/Users/o/Sales/a.md'), false, 'a team folder kept elsewhere');
  assert.equal(read(oscar, '/Users/o/Sales/a.md'), true);
  assert.match(F.homeWallDecision(michael, layout, 'Read', '/Users/o/Downloads/a', true).reason, /attach it to a message/);
  assert.match(F.homeWallDecision(oscar, layout, 'Read', '/Users/o/Downloads/a', true, 'Dana').reason, /ask Dana/);
  assert.equal(F.homeWallDecision(oscar, { ...layout, homeWall: undefined }, 'Read', '/Users/o/Downloads/a', true).deny, false, 'an office without a business folder is as before');
});

test('their commands get the same wall, and Michael keeps the business folder', posix, () => {
  // Value: protects=cat and grep are held as the file tools are; fails_when=the sandbox lists drift from the rule above; why_new=owner 2026-12-27; seam=folderPolicy
  const o = F.folderPolicy(oscar, layout, true).sandbox;
  assert.ok(o.denyRead.includes('/Users/o'));
  assert.deepEqual([...o.allowRead].sort(), ['/Users/o/.local/bin', '/Users/o/Receipts', `${BIZ}/Finance`].sort());
  const m = F.folderPolicy(michael, layout, true).sandbox;
  assert.ok(m.denyRead.includes('/Users/o'));
  for (const p of [BIZ, '/Users/o/Sales', '/Users/o/Receipts', '/Users/o/.local/bin']) assert.ok(m.allowRead.includes(p), p);
  const plain = F.folderPolicy(oscar, { ...layout, homeWall: undefined }, true).sandbox;
  assert.ok(!plain.denyRead.includes('/Users/o'));
  const home = F.folderPolicy({ isGod: true, cwd: '/Users/o' }, { ...layout, business: undefined }, true).sandbox;
  assert.ok(!home.denyRead.includes('/Users/o'), 'an agent that works in the home folder itself is not locked out of it');
});

test('the tidy up\'s copies of members\' notes are closed to everyone, Michael included', posix, () => {
  // Value: protects=a member's private notes can't be read from their backup; fails_when=hive/backups is readable by a command or a file tool; why_new=found on the live office 2026-12-27; seam=withMemberWall and memberWallDecision
  const base = { deny: [], sandbox: { denyRead: [], allowRead: [], denyWrite: [] } };
  for (const isGod of [true, false]) {
    const p = F.withMemberWall(base, '/o/hive', 'oscar', ['oscar', 'kelly'], isGod);
    assert.ok(p.sandbox.denyRead.includes('/o/hive/backups'));
    assert.ok(p.deny.some((r) => r.startsWith('Read(') && r.includes('/o/hive/backups')));
  }
  for (const tool of ['Read', 'Grep']) assert.equal(F.memberWallDecision('/o/hive', 'oscar', tool, '/o/hive/backups/20260101/oscar/memory.md', true, (id) => id).deny, true, tool);
});

test('what stays open never holds something closed: keys, startup files or anyone\'s hive folder', posix, (t) => {
  // Value: protects=opening a program folder can't open a key beside it; fails_when=a listed folder holds ~/.config, a login file, private/ or agents/; why_new=owner 2026-12-27; seam=homeWallFor on a real folder tree
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'md-home-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const mk = (p) => { fs.mkdirSync(path.dirname(path.join(home, p)), { recursive: true }); fs.writeFileSync(path.join(home, p), 'x'); };
  const closed = ['.config/gh/hosts.yml', '.config/git/credentials', '.ssh/id', '.zshrc', '.npmrc', '.claude/projects/a.jsonl', '.claude.json', '.mempalace/palace/a', 'Downloads/a', 'Office/private/token', 'Office/hive/agents/kelly/memory.md', 'Office/hive/.git/HEAD', 'Office/hive/backups/20260101/kelly/memory.md', 'Office/agent-tmp/kelly/a', 'Office/roster-backups/a', 'Office/git/a'];
  const opened = ['.config/git/config', '.gitconfig', '.local/bin/mempalace', 'bin/tool', '.claude/skills/pdf/SKILL.md', 'Office/hive/fleet.json', 'Office/hive/bin/hive-node', 'Office/palace/a', 'App/kg.cjs'];
  [...closed, ...opened].forEach(mk);
  const wall = W.homeWallFor(path.join(home, 'Office'), [path.join(home, 'App'), undefined], home, [home, path.join(home, 'bin'), '/usr/bin'].join(path.delimiter));
  const inside = (f) => wall.open.some((d) => f === d || f.startsWith(d + path.sep));
  for (const p of closed) assert.equal(inside(path.join(home, p)), false, `${p} stays closed`);
  for (const p of opened) assert.equal(inside(path.join(home, p)), true, `${p} is open`);
  assert.equal(wall.home, home);
});

// Value: the owner's Claude sign in must stay closed wherever a version of Claude Code keeps it.
test('Claude\'s programs are open and its sign in is not', posix, (t) => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'md-home-claude-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const put = (p) => { const f = path.join(home, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, 'x'); return f; };
  const open = (f) => W.homeWallFor(undefined, [], home, '').open.some((d) => f === d || f.startsWith(d + path.sep));
  const [program, ...signIns] = ['.local/share/claude/versions/2.1.0/claude', '.local/share/claude/.credentials.json', '.claude/.credentials.json'].map(put);
  assert.deepEqual([open(program), ...signIns.map(open)], [true, false, false]);
});

test('git works in a folder that is part of a bigger repository, but never by opening the business folder or a teammate\'s', posix, (t) => {
  // Value: protects=an IT member's git keeps working, and a member can't read teammates' files out of a shared history; fails_when=the repository above a work folder stays closed, or one holding other people's folders opens; why_new=owner 2026-12-27; seam=repoOf on real folders
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'md-home-git-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const dir = (...p) => { const d = path.join(home, ...p); fs.mkdirSync(d, { recursive: true }); return d; };
  const biz = dir('Biz'); const hr = dir('Biz', 'HR'); const app = dir('code', 'shop', 'app'); const tree = dir('trees', 'one');
  const shop = path.join(home, 'code', 'shop');
  const repo = (cwd, others = [hr, app]) => W.repoOf(cwd, biz, others, home);
  assert.deepEqual(repo(app), [], 'no repository');
  dir('code', 'shop', '.git', 'worktrees', 'one'); dir('Biz', '.git');
  assert.deepEqual(repo(app), [shop]);
  assert.deepEqual(repo(app, [hr, app, path.join(shop, 'site')]), [], 'a teammate works in the same repository');
  assert.deepEqual(repo(hr), [], 'the business folder\'s own history stays closed');
  fs.writeFileSync(path.join(tree, '.git'), `gitdir: ${path.join(shop, '.git', 'worktrees', 'one')}\n`);
  assert.deepEqual(repo(tree), [tree, path.join(shop, '.git')]);
  dir('.git');
  assert.deepEqual(repo(dir('notes')), [], 'a repository over the whole home folder');
});

test('the real hook judges the file a link leads to, so a business folder reached through one still opens', posix, async (t) => {
  // Value: protects=an office kept in a linked folder (~/Dropbox) works, and a link in a member's own folder can't reach Downloads; fails_when=the wall judges the path as written; why_new=owner 2026-12-27; seam=HookServer.handle
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'md-home-hook-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const cloud = path.join(home, 'Library', 'CloudStorage', 'Dropbox');
  fs.mkdirSync(path.join(cloud, 'Pho', 'Finance'), { recursive: true });
  fs.mkdirSync(path.join(home, 'Downloads'));
  fs.writeFileSync(path.join(home, 'Downloads', 'a.txt'), 'x');
  fs.symlinkSync(cloud, path.join(home, 'Dropbox'));
  const cwd = path.join(home, 'Dropbox', 'Pho', 'Finance');
  fs.writeFileSync(path.join(cwd, 'march.txt'), 'x');
  fs.symlinkSync(path.join(home, 'Downloads'), path.join(cwd, 'dl'));
  const app = path.join(home, 'Office');
  const hive = new HiveManager(() => app);
  await hive.ensureAgent({ id: 'oscar', name: 'Oscar', provider: 'claude', cwd });
  const cfg = { harnessHome: app, businessFolder: path.join(home, 'Dropbox', 'Pho') };
  const args = new Array(HookServer.length).fill(undefined);
  Object.assign(args, { 0: hive, 1: () => ({ send() {} }), 2: () => cfg });
  const server = new HookServer(...args);
  server.homeWallOf = () => W.homeWallFor(app, [], home, '');
  const readFile = (file_path) => server.handle({ agent_id: 'oscar', session_id: 's', hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path }, cwd });
  const denied = (r) => r?.hookSpecificOutput?.permissionDecision === 'deny';
  assert.ok(!denied(await readFile(path.join(cwd, 'march.txt'))), 'its own work, by the linked path');
  const r = await readFile(path.join(home, 'Downloads', 'a.txt'));
  assert.ok(denied(r)); assert.match(r.hookSpecificOutput.permissionDecisionReason, /elsewhere on the owner's computer/);
  assert.ok(denied(await readFile(path.join(cwd, 'dl', 'a.txt'))), 'a link in its own folder does not open Downloads');
});
