'use strict';
// Settings, People (docs/designs/office-for-several-people.md, step 1).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createElement } = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const loadTs = require('./load-ts.cjs');

const team = { agents: [{ id: 'god', name: 'Michael', isGod: true }, { id: 'research', name: 'Pete' }, { id: 'ryan', name: 'Ryan' }, { id: 'kim', name: 'Kim', description: 'Bookkeeping' }], restorableAgents: [{ id: 'oscar', name: 'Oscar' }, { id: 'ryan', name: 'Ryan' }] };
const Module = require('node:module');
const resolve = Module._resolveFilename;
Module._resolveFilename = function (req, ...rest) { return req === '@/store/store' ? 'stub:store' : req.startsWith('@/') ? 'stub:other' : resolve.call(this, req, ...rest); };
require.cache['stub:other'] = { id: 'stub:other', filename: 'stub:other', loaded: true, exports: { useResolvedGodName: () => 'Michael' } };
require.cache['stub:store'] = { id: 'stub:store', filename: 'stub:store', loaded: true, exports: { useStore: (f) => f(team) } };
loadTs('src/renderer/src/i18n/index.ts');
const { PeopleView, PersonForm } = loadTs('src/renderer/src/components/PeopleSettings.tsx');

const org = {
  areas: [{ id: 'm', name: 'Marketing', members: ['ryan'], personId: 'p' }, { id: 'f', name: 'Finance', members: ['oscar'] }],
  people: [{ id: 'p', name: 'Priya', canView: ['f'] }, { id: 'a', name: 'Alex', canView: ['m'] }],
  mine: []
};
const words = (el) => renderToStaticMarkup(el).replace(/<[^>]+>/g, '|').replace(/&#x27;/g, "'").replace(/\|+/g, '|');
const none = () => {};

test('each area says who runs it, and each person what they run and can view', () => {
  const t = words(createElement(PeopleView, { org, open: null, setOpen: none, done: none }));
  assert.match(t, /\|Marketing\|Ryan\|Run by Priya\|/);
  assert.match(t, /\|Finance\|Oscar\|Run by you\|/);
  assert.match(t, /\|Priya\|Runs Marketing\|Can view Finance\|/);
  assert.match(t, /\|Alex\|Can view Marketing\|/);
  assert.ok(t.indexOf('Add a person') < t.indexOf('|Areas|'), 'people come first; areas are already there');
  assert.match(t, /\|Kim isn't in an area yet\. Add to Finance, where others can see its work\?\|Keep as mine\|Add\|/);
  assert.match(t, /can't join from their own computers yet/);
  assert.doesNotMatch(t, /people\.|\{\{/);
});

test('an area offers every agent once, never Michael or Research, and says which one it moves from', () => {
  const html = renderToStaticMarkup(createElement(PeopleView, { org, open: { kind: 'area' }, setOpen: none, done: none }));
  const ticks = html.match(/<label[^>]*><input type="checkbox".*?<\/label>/g);
  assert.equal(ticks.length, 3);
  assert.match(html, /now in Marketing, moves here/);
  assert.doesNotMatch(html, /Keep as mine/, 'nothing beside an open form can close it');
});

test('the form says in plain words what the person gets before it is saved', () => {
  const priya = words(createElement(PersonForm, { org, person: org.people[0], done: none, cancel: none }));
  assert.match(priya, /What Priya will be able to do\|.*Marketing: give work, approve.*Finance: read every task card and every file/);
  assert.doesNotMatch(priya, /Can't message/);
  const alex = words(createElement(PersonForm, { org, person: org.people[1], done: none, cancel: none }));
  assert.match(alex, /Can't message Michael, since they run no area\./);
  assert.doesNotMatch(alex.split('Can view')[0], /\|Marketing\|/, 'an area someone else runs is not offered');
});

test('a release hides it, and only the app window may change it', () => {
  const read = (p) => fs.readFileSync(path.resolve(__dirname, '..', p), 'utf8');
  assert.equal(loadTs('src/shared/buildFeatures.ts').SHOW_PEOPLE, false);
  assert.match(read('src/renderer/src/components/SettingsModal.tsx'), /if \(SHOW_PEOPLE \|\| import\.meta\.hot\) VISIBLE_SECTIONS\.splice/);
  const main = read('src/main/index.ts');
  assert.match(main, /const peopleCall = [\s\S]{0,200}?if \(!fromAppPage\(evt\)\) return/);
  assert.match(main, /agent:deleted[\s\S]{0,700}?officePeople\.dropMember\(id\)/);
});
