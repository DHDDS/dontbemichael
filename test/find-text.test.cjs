'use strict';

/**
 * The words matcher behind the search in files and emails
 * (docs/designs/find-in-file.md, rule 1), and the keys that open it (rule 5).
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const loadTs = require('./load-ts.cjs');

const { findText, textsWith, readPieces } = loadTs('src/shared/findText.ts');
const { findCommand } = loadTs('src/shared/findKeys.ts');

const block = (...texts) => texts.map((text, i) => ({ text, fresh: i === 0 }));
/** The matches as the text the owner sees them on. */
const shown = (pieces, words) => findText(pieces, words).map(({ from, to }) => {
  if (from[0] === to[0]) return pieces[from[0]].text.slice(from[1], to[1]);
  return [pieces[from[0]].text.slice(from[1]), ...pieces.slice(from[0] + 1, to[0]).map((p) => p.text), pieces[to[0]].text.slice(0, to[1])].join('|');
});

test('text split by bold or a link is one text; two cells or paragraphs never join', () => {
  assert.deepEqual(shown(block('Software: the ', 'Office', ' suite'), 'the office suite'), ['the |Office| suite']);
  assert.deepEqual(shown([...block('HubSpot'), ...block('405.00')], 'hubspot 405'), []);
  assert.deepEqual(shown([...block('Hub'), ...block('Spot')], 'hubspot'), []);
  assert.deepEqual(findText(block('ab', 'cd'), 'cd').map((f) => [f.from, f.to]), [[[1, 0], [1, 2]]], 'starts in its own piece, not at the end of the one before');
  assert.deepEqual(findText(block('ab', 'cd'), 'ab').map((f) => [f.from, f.to]), [[[0, 0], [0, 2]]]);
});

test('capitals, accents, curly quotes, dashes and runs of spaces never matter, on either side', () => {
  assert.deepEqual(shown(block('Café CAFÉ cafe'), 'cafe'), ['Café', 'CAFÉ', 'cafe']);
  assert.deepEqual(shown(block('Cafe\u0301 now'), 'café'), ['Cafe\u0301'], 'an accent written on its own is part of the match');
  assert.deepEqual(shown(block('Michael\u2019s \u201cbig\u201d plan \u2013 now'), 'michael\'s "big" plan - now'), ['Michael\u2019s \u201cbig\u201d plan \u2013 now']);
  assert.deepEqual(shown(block('due\n   on\u00a0Friday'), ' due on friday '), ['due\n   on\u00a0Friday']);
  assert.deepEqual(shown(block('in\u00advoice'), 'invoice'), ['in\u00advoice']);
});

test('a thousands comma never matters, any other comma does', () => {
  assert.deepEqual(shown(block('5,000.00 and 5000 and 1,234,567'), '5000'), ['5,000', '5000']);
  assert.deepEqual(shown(block('5,000.00 and 5000'), '5,000'), ['5,000', '5000']);
  assert.deepEqual(shown(block('1,234,567'), '1234567'), ['1,234,567']);
  assert.deepEqual(shown(block('rooms 1,2 and 12'), '12'), ['12']);
  assert.deepEqual(shown(block('rooms 1,2 and 12'), '1,2'), ['1,2']);
  assert.deepEqual(shown(block('paid 5,000.00, not 500'), '5,00'), ['5,00'], 'still found while the number is being typed');
  assert.deepEqual(shown(block('codes 1,2345'), '12345'), []);
});

test('letters that change length keep their place, and other scripts keep their words', () => {
  assert.deepEqual(shown(block('\u0130stanbul o\uFB03ce \u{1F4C4} report'), 'office'), ['o\uFB03ce']);
  assert.deepEqual(shown(block('\u0130stanbul \u{1F4C4} report'), 'report'), ['report']);
  assert.deepEqual(shown(block('が か'), 'か'), ['か']);
  assert.deepEqual(shown(block('か\u3099 か'), 'が'), ['か\u3099'], 'a file name as macOS writes it');
  assert.deepEqual(shown(block('कि क'), 'क '.trim()).length, 2, 'the letter is in both, as written');
  assert.deepEqual(shown(block('שָׁלוֹם'), 'שלום'), ['שָׁלוֹם']);
});

test('nothing typed finds nothing, and matches never overlap', () => {
  for (const w of ['', '   ', '\u200b', '\u0000']) assert.deepEqual(findText(block('a b'), w), []);
  assert.deepEqual(shown(block('aaaa'), 'aa'), ['aa', 'aa']);
  assert.deepEqual(shown(block('<b> & "x"'), '<b> &'), ['<b> &']);
  assert.deepEqual([...textsWith(['Rent', 'Special Order', 'special'], 'special')], [1, 2]);
});

test('a long log is searched in a moment', () => {
  const pieces = Array.from({ length: 60_000 }, (_, i) => ({ text: `Flower Wholesale ${i}`, fresh: true }));
  const started = performance.now();
  assert.equal(findText(pieces, 'wholesale').length, 60_000);
  assert.ok(performance.now() - started < 3000);
});

test('a page is read in order, blocks apart, without what is skipped', () => {
  const link = (nodes) => { nodes.forEach((n, i) => { n.nextSibling = nodes[i + 1] ?? null; }); return nodes[0] ?? null; };
  const el = (nodeName, ...kids) => ({ nodeType: 1, nodeName, nodeValue: null, firstChild: link(kids), nextSibling: null });
  const tx = (nodeValue) => ({ nodeType: 3, nodeName: '#text', nodeValue, firstChild: null, nextSibling: null });
  const page = el('DIV', el('P', tx('the '), el('STRONG', tx('Office')), tx(' suite')), el('STYLE', tx('p{}')), tx('after'), el('TR', el('TD', tx('a')), el('TD', tx('b'))), tx('line'), el('BR'), tx('next'));
  const { pieces, nodes } = readPieces(page, (n) => n.nodeName === 'STYLE');
  assert.deepEqual(pieces.map((p) => (p.fresh ? '/' : '') + p.text), ['/the ', 'Office', ' suite', '/after', '/a', '/b', '/line', '/next']);
  assert.equal(nodes.length, pieces.length);
});

test('Cmd on a Mac and Ctrl elsewhere, by the letter or its place on other keyboards', () => {
  const k = (key, more = {}) => ({ key, code: '', meta: false, control: false, alt: false, shift: false, ...more });
  assert.equal(findCommand(k('f', { meta: true }), true), 'find');
  assert.equal(findCommand(k('g', { meta: true }), true), 'next');
  assert.equal(findCommand(k('G', { meta: true, shift: true }), true), 'previous');
  assert.equal(findCommand(k('f', { control: true }), true), null, 'Ctrl+F moves the cursor on a Mac');
  assert.equal(findCommand(k('f', { control: true }), false), 'find');
  assert.equal(findCommand(k('f', { meta: true }), false), null);
  assert.equal(findCommand(k('а', { meta: true, code: 'KeyF' }), true), 'find');
  assert.equal(findCommand(k('u', { meta: true, code: 'KeyF' }), true), null, 'Dvorak goes by its letters');
  for (const x of [k('f'), k('f', { meta: true, shift: true }), k('f', { meta: true, alt: true }), k('x', { meta: true })]) assert.equal(findCommand(x, true), null);
});
