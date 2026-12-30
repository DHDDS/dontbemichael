'use strict';

/**
 * Contracts & Compliance (docs/designs/contracts-compliance-agent.md): the
 * legal paperwork member every office can hire. The design doc holds the card's
 * text once and each business's own lines; the packs carry the result.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const { validateOfficePack, mergeWithCore } = loadTs('src/shared/officePack.ts');
const { departmentOf } = loadTs('src/shared/officeRoles.ts');
const F = loadTs('src/shared/foundations.ts');
const H = loadTs('src/shared/hireTemplates.ts');

const BUSINESS = {
  core: 'Every other business', 'saas-consulting': 'Software and consulting', 'pro-services': 'Professional services',
  'home-services': 'Home services', 'retail-shop': 'Retail', 'restaurant-food': 'Restaurant and food'
};
const pack = (n) => validateOfficePack(JSON.parse(read(`resources/packs/${n}.json`)), 'bundled').pack;
const card = (n) => pack(n).agents.find((a) => a.id === 'gabe');

/** The card and weekly job the design doc describes for one business. */
function fromDoc(n) {
  const d = read('docs/designs/contracts-compliance-agent.md');
  const sec = (a, b) => { const i = d.indexOf(a); assert.ok(i >= 0, a); return d.slice(i + a.length, d.indexOf(b, i + a.length)); };
  const quote = (s) => s.split('\n').filter((l) => l.startsWith('>')).map((l) => l.replace(/^> ?/, '')).join('\n').trim();
  const list = (s) => s.split('\n').filter((l) => l.startsWith('- ')).map((l) => l.slice(2));
  const row = sec('| Card | Trade line in the work style | First task also asks |\n|---|---|---|\n', '\n\n').split('\n')
    .map((r) => r.split('|').map((x) => x.trim())).find((c) => c[1] === BUSINESS[n]);
  const routing = quote(sec('**Routing**', '**Work style**'));
  return {
    card: {
      schemaVersion: 1, id: 'gabe', character: 'gabe', role: 'Contracts & Compliance', folder: 'Contracts',
      summary: /\| Summary \| (.*?) \|/.exec(d)[1],
      does: list(sec('**Does**', "**Won't do**")), wontDo: list(sec("**Won't do**", '**Routing**')),
      connections: [], tools: [], modelTier: 'best',
      routing: n === 'core' ? routing.replace(/Not for vendor costs[\s\S]*$/, () => /"(Not for bills[^"]*)"/.exec(d)[1]) : routing,
      workStyle: quote(sec('**Work style**\n', '**First task')).replace('{TradeLine}', () => row[2]),
      firstTask: { title: /\*\*First task: (.*?)\*\*/.exec(d)[1], ask: quote(sec('**First task', '**Starter job')).replace('{FirstAsk}', () => row[3]) }
    },
    job: {
      agentId: 'gabe', title: /\*\*Starter job: (.*?)\*\*/.exec(d)[1], schedule: 'mon 09:30',
      focus: quote(sec('**Starter job:', '**Always'))
    }
  };
}
module.exports = { fromDoc, BUSINESS };

test('every pack carries the card and weekly job the design doc describes', () => {
  // Value: protects=one approved text in six packs, each with its own trade line; fails_when=a pack is edited alone, a slot is left unfilled, or the doc changes without the packs; why_new=owner 2026-12-28, new member; seam=none
  const lines = new Set();
  for (const n of Object.keys(BUSINESS)) {
    const raw = JSON.parse(read(`resources/packs/${n}.json`));
    const want = fromDoc(n);
    assert.deepEqual(raw.agents.find((a) => a.id === 'gabe'), want.card, n);
    assert.deepEqual(raw.starterMissions.filter((m) => m.agentId === 'gabe'), [want.job], n);
    const text = JSON.stringify(want);
    assert.doesNotMatch(text, /\{(TradeLine|FirstAsk)\}|[–—]| - |\b(Gabe|Jan)\b/, n);
    lines.add(want.card.workStyle);
  }
  assert.equal(lines.size, 6, 'each business has its own');
});

test('it is offered in every business and picked in none, while Finance still comes picked', () => {
  // Value: protects=the owner chose offered, not picked (2026-12-28); fails_when=a core agent is picked just for being in core, or a business loses Finance; why_new=mergeWithCore picked every core agent; seam=none
  const core = pack('core');
  for (const n of Object.keys(BUSINESS)) {
    const m = mergeWithCore(pack(n), core);
    assert.equal(m.agents.filter((a) => a.id === 'gabe').length, 1, n);
    assert.equal(m.defaultPicks.includes('gabe'), false, n);
    assert.ok(m.defaultPicks.includes('oscar'), n);
  }
  // A pack with no card of its own still gets the offer, not the pick.
  const bare = { ...pack('retail-shop'), agents: pack('retail-shop').agents.filter((a) => a.id !== 'gabe' && a.id !== 'oscar'), defaultPicks: ['pam'] };
  const m = mergeWithCore(bare, core);
  assert.ok(m.agents.some((a) => a.id === 'gabe'));
  assert.deepEqual([...m.defaultPicks].sort(), ['oscar', 'pam']);
});

test('the limits the owner agreed are in every card', () => {
  // Value: protects=never a lawyer, never "compliant", never publishes by itself, and the plain notice (owner, 2026-12-27); fails_when=a card loses one of them or gets a tool that acts outside; why_new=new member; seam=none
  for (const n of Object.keys(BUSINESS)) {
    const c = card(n);
    assert.match(c.summary, /Not a lawyer\.$/, n);
    assert.ok(c.wontDo.includes('Give legal advice or say the business is compliant'), n);
    assert.ok(c.wontDo.includes('Sign, send or publish anything'), n);
    assert.deepEqual([c.tools, c.connections], [[], []], n);
    assert.match(c.workStyle, /"Prepared by AI, not a lawyer\. Have a lawyer check it before you rely on it\."/, n);
    assert.match(c.workStyle, /When no lawyer has checked it, say so in the first line; for a public document the owner may still publish\./, n);
    assert.match(c.workStyle, /State a rule only from an official source/, n);
    // "Won't do" is what the owner sees; only the Work style reaches the member. In the
    // first review test (2026-12-28) it drafted a reply to a law firm's demand letter.
    assert.ok(c.wontDo.includes('Write court papers or answer a legal threat'), n);
    assert.match(c.workStyle, /never draft a reply or a court paper, even a short holding reply or when asked/, n);
  }
});

test('it sits in Contracts and gets the contract questions; nobody else does', () => {
  // Value: protects=an office without this member is asked nothing new, and other members keep their department; fails_when=its card reads as another department, or the new questions join another job; why_new=new department; seam=none
  assert.equal(departmentOf({ id: 'gabe', character: 'gabe' }), 'contracts');
  assert.equal(departmentOf({ id: 'x', sourceCard: 'retail-shop/gabe' }), 'contracts');
  assert.equal(departmentOf({ id: 'x', description: 'Sales contracts: closes deals' }), 'sales');
  assert.equal(departmentOf({ id: 'x', description: 'Compliance officer' }), 'contracts');
  for (const q of ['contract_terms', 'agreements', 'selling_places', 'lawyer']) assert.deepEqual(F.jobsAsking(q), ['contracts'], q);
  assert.deepEqual(H.newJobStart('gabe'), { title: 'Contracts & Compliance', folder: 'Contracts' });
});

test('renaming the member leaves dates in its job alone', () => {
  // Value: protects=due dates survive a rename; fails_when=the default name is also a month, day or common word; why_new=the first pick, Jan, turned "due Jan 31" into "due Rosa 31"; seam=none
  const { OFFICE_CAST } = loadTs('src/renderer/src/scene/office/cast.ts');
  const goal = 'W-2 forms are due Jan 31. The lease ends Mon, Mar 5, and the permit in May.';
  assert.deepEqual(H.renamePatches([{ id: 'gabe', goal }], OFFICE_CAST.find((c) => c.name === 'gabe').displayName, 'Rosa'), []);
});

test('Settings, People knows every department, Contracts included', () => {
  // Value: protects=an area keeps its own department's color; fails_when=the screen keeps its own list and a new department is left off it; why_new=Contracts and the People screen were built on two branches (2026-12-28); seam=none
  const src = read('src/renderer/src/components/PeopleSettings.tsx');
  assert.match(src, /const deptOf = \(dept\?: string\): OfficeDepartment => \(dept && dept in departments \?/);
  assert.doesNotMatch(src, /new Set<OfficeDepartment>\(\[/, 'no list of its own');
});

test('with nobody for legal paperwork, Michael recommends adding this member first', () => {
  // Value: protects=the owner hears of the right hire when a contract, policy, permit or legal letter comes up (owner, 2026-12-28); fails_when=he sees only the title and hands it to the front desk; why_new=he did that in 2 of 5 tries; seam=none
  const { NO_FIT_OPTIONS } = loadTs('src/main/hive.ts');
  assert.match(NO_FIT_OPTIONS, /Contracts & Compliance \(dbm:hire\/gabe\)/);
  assert.match(NO_FIT_OPTIONS, /agreement or lease to review, a website policy or terms, a business license, permit or insurance date, or a letter from a lawyer or the government, recommend adding Contracts & Compliance, even for one job/);
});
