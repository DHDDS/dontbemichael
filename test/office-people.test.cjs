'use strict';
// People and areas (docs/designs/office-for-several-people.md, step 1).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');
const P = loadTs('src/shared/officePeople.ts');
const { OfficePeopleStore, PEOPLE_FILE } = loadTs('src/main/officePeople.ts');

const org = () => ({
  areas: [
    { id: 'mkt', name: 'Marketing', members: ['ryan'], personId: 'priya' },
    { id: 'fin', name: 'Finance', members: ['oscar'], personId: 'sam' },
    { id: 'ops', name: 'Operations', members: ['pam'] }
  ],
  people: [
    { id: 'priya', name: 'Priya', canView: ['fin'] },
    { id: 'sam', name: 'Sam', canView: [] },
    { id: 'alex', name: 'Alex', canView: ['mkt', 'fin', 'ops'] }
  ]
});
const ALL = [...P.VIEW_ACTIONS, ...P.RUN_ACTIONS];
const allowed = (person, member) => ALL.filter((a) => P.personMay(org(), person, a, member));

test('a person does everything in the area they run, and only reads cards and files in one they view', () => {
  assert.deepEqual(allowed('priya', 'ryan'), ALL);
  assert.deepEqual(allowed('priya', 'oscar'), ['seeCards', 'readFiles']);
  assert.deepEqual(allowed('alex', 'ryan'), ['seeCards', 'readFiles']);
});

test('anything not given is a no', () => {
  assert.deepEqual(allowed('sam', 'ryan'), [], 'another area');
  assert.deepEqual(allowed('priya', 'pam'), [], "the owner's area");
  assert.deepEqual(allowed('alex', 'nobody'), [], 'an agent in no area');
  assert.deepEqual(allowed('stranger', 'ryan'), [], 'an unknown person');
  assert.equal(P.personMay(org(), 'priya', 'deleteEverything', 'ryan'), false, 'an unknown action, even in their own area');
  assert.equal(P.personMay(org(), 'priya', 'constructor', 'ryan'), false);
});

test('only someone who runs an area can message Michael', () => {
  assert.equal(P.personMayMessageMichael(org(), 'priya'), true);
  assert.equal(P.personMayMessageMichael(org(), 'alex'), false);
  assert.equal(P.personMayMessageMichael(org(), 'stranger'), false);
});

test('a saved file that breaks the rules gives less access, never more', () => {
  const o = P.cleanPeople({
    areas: [
      { id: 'a', name: 'A', members: ['x', 'x', 7], personId: 'p' },
      { id: 'b', name: 'B', members: ['x', 'y'], personId: 'ghost' },
      { id: 'b', name: 'Again', members: ['z'] }, null, { id: '../c', name: 'C' }
    ],
    people: [{ id: 'p', name: ' P ', canView: ['a', 'b', 'gone'] }, { id: 'p', name: 'Twin' }, { id: 'q' }]
  });
  assert.deepEqual(o, { areas: [{ id: 'a', name: 'A', members: ['x'], personId: 'p' }, { id: 'b', name: 'B', members: ['y'] }], people: [{ id: 'p', name: 'P', canView: ['b'] }] });
  for (const bad of [null, 'x', [], { areas: {}, people: 3 }]) assert.deepEqual(P.cleanPeople(bad), P.emptyPeople());
});

test('changes are refused with a reason the screen can say', () => {
  const area = (i) => P.withArea(org(), i, (m) => m !== 'god', () => 'new');
  assert.equal(area({ name: ' ', members: ['x'] }).problem, 'name');
  assert.equal(area({ name: 'marketing', members: ['x'] }).problem, 'nameTaken');
  assert.equal(area({ name: 'HR', members: [] }).problem, 'noAgents');
  assert.equal(area({ name: 'HR', members: ['god'] }).problem, 'badAgent');
  assert.equal(area({ name: 'HR', members: ['ryan'] }).problem, 'agentTaken');
  assert.equal(area({ id: 'zz', name: 'HR', members: ['x'] }).problem, 'gone');
  const person = (i) => P.withPerson(org(), { runs: [], canView: [], ...i }, () => 'new');
  assert.equal(person({ name: 'Priya', runs: ['ops'] }).problem, 'nameTaken');
  assert.equal(person({ name: 'Jo' }).problem, 'nothing');
  assert.equal(person({ name: 'Jo', runs: ['fin'] }).problem, 'areaTaken');
  assert.equal(person({ name: 'Jo', canView: ['zz'] }).problem, 'badArea');
});

test('editing keeps the person on an area, and moving or removing someone hands areas back to the owner', () => {
  const renamed = P.withArea(org(), { id: 'mkt', name: 'Growth', members: ['ryan', 'kelly'] }, () => true, () => 'new').org;
  assert.deepEqual(renamed.areas[0], { id: 'mkt', name: 'Growth', members: ['ryan', 'kelly'], personId: 'priya' });
  const moved = P.withPerson(org(), { id: 'priya', name: 'Priya', runs: ['ops'], canView: ['ops', 'mkt'] }, () => 'new').org;
  assert.equal('personId' in moved.areas[0], false);
  assert.equal(moved.areas[2].personId, 'priya');
  assert.deepEqual(moved.people[0].canView, ['mkt'], 'an area they run is not also one they view');
  const left = P.withoutPerson(org(), 'priya').org;
  assert.equal('personId' in left.areas[0], false);
  assert.equal(P.personMay(left, 'priya', 'seeCards', 'ryan'), false);
  assert.deepEqual(P.withoutArea(org(), 'fin').org.people.map((p) => p.canView), [[], [], ['mkt', 'ops']]);
});

test('the store survives a restart, keeps a broken file, and forgets a deleted agent', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'people-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const make = (h = home) => new OfficePeopleStore({ home: () => h, assignable: (m) => m !== 'god', now: () => 5 });
  assert.deepEqual(make().get(), P.emptyPeople());
  const areaId = make().saveArea({ name: 'Marketing', members: ['ryan'] }).org.areas[0].id;
  const saved = make().savePerson({ name: 'Priya', runs: [areaId], canView: [] }).org;
  assert.deepEqual(make().get(), saved);
  const file = path.join(home, 'private', PEOPLE_FILE);
  const before = fs.readFileSync(file, 'utf8');
  assert.equal(make().saveArea({ name: 'Two', members: ['god'] }).ok, false);
  assert.equal(fs.readFileSync(file, 'utf8'), before, 'a refused change writes nothing');
  make().dropMember('ryan');
  assert.equal(P.personMay(make().get(), saved.people[0].id, 'seeCards', 'ryan'), false, 'a new hire under this id is not shared');
  fs.writeFileSync(file, '{half');
  assert.deepEqual(make().get(), P.emptyPeople());
  assert.equal(fs.readFileSync(`${file}.unreadable-5`, 'utf8'), '{half');
  fs.mkdirSync(file);
  assert.throws(() => make().saveArea({ name: 'X', members: ['x'] }), 'a file that cannot be read is never written over');
  assert.throws(() => make(null).saveArea({ name: 'X', members: ['x'] }), /no office/);
});
