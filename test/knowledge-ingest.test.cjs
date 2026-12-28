'use strict';

/**
 * KnowledgeManager.ingestFile, the door the Settings "add documents" button
 * goes through. doc-text.test.cjs proves the
 * converter; this proves the manager USES it: a Word file is stored as its
 * words (with the converter recorded), and a file that can't be read is refused
 * with the owner-readable reason instead of being stored as bytes, which is
 * what used to report success on a .docx and index nothing.
 *
 * ingestFile became async in this change, so every assertion awaits it: a
 * caller that forgot to would get a pending promise, not a docId.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { zipSync, strToU8 } = require('fflate');
const loadTs = require('./load-ts.cjs');

// knowledge.ts and config.ts reach for Electron's app; point both at a
// throwaway userData (same seam as business-onboarding.test.cjs).
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'md-kg-ingest-'));
const userData = path.join(tmp, 'userData');
fs.mkdirSync(userData);
const electron = require.resolve('electron');
require.cache[electron] = {
  id: electron,
  filename: electron,
  loaded: true,
  exports: { app: { getPath: () => userData, isPackaged: false, getAppPath: () => path.resolve(__dirname, '..') } }
};
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const { writeConfig } = loadTs('src/main/config.ts');
const { KnowledgeManager } = loadTs('src/main/knowledge.ts');
const { extractDocumentText } = loadTs('src/main/docText.ts');

const kgRoot = path.join(tmp, 'kg');
writeConfig({ knowledgeGraph: { enabled: true, rootPath: kgRoot } });
const km = new KnowledgeManager();

const write = (name, data) => {
  const p = path.join(tmp, name);
  fs.writeFileSync(p, data);
  return p;
};

test('a Word file is stored as its words, with the converter recorded', async () => {
  assert.equal(km.root(), kgRoot, 'the store lives where the owner pointed it');
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const src = write('allergens.docx', Buffer.from(zipSync({
    'word/document.xml': strToU8(`<w:document ${W}><w:body><w:p><w:r><w:t>Peanut oil is used in the satay sauce.</w:t></w:r></w:p></w:body></w:document>`)
  })));
  const r = await km.ingestFile(src, { tags: ['menu'] });
  assert.ok(r.docId, 'ingestFile resolves to the stored document');
  assert.equal(r.meta.extractor, 'docx-xml@1');
  assert.equal(r.meta.mime, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'the converter\'s mime wins over kg-core\'s guess for inline text');
  assert.deepEqual(r.meta.tags, ['menu']);
  const hits = km.search('satay peanut');
  assert.equal(hits[0]?.docId, r.docId, 'an agent\'s search finds the words inside the file');
});

test('an edited Word file keeps its own title, and a search shows the change marked', async () => {
  // Value: protects=an edited contract is listed by its own first line and its deleted terms are never found as live ones; fails_when=the "has tracked changes" line becomes the title, or the mark is lost on the way into the store; why_new=that line comes first in the text (2026-12-28); seam=real docx through ingestRead
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const src = write('lease.docx', Buffer.from(zipSync({
    'word/document.xml': strToU8(`<w:document ${W}><w:body><w:p><w:r><w:t>Shop lease</w:t></w:r></w:p><w:p><w:r><w:t xml:space="preserve">Deposit: </w:t></w:r><w:del w:id="1" w:author="Dana"><w:r><w:delText>refundable</w:delText></w:r></w:del></w:p></w:body></w:document>`)
  })));
  // Read by the source, not a build in out/ that may be older than it.
  const r = km.ingestRead(src, await extractDocumentText(src));
  assert.equal(r.meta.title, 'Shop lease');
  const hit = km.search('refundable deposit').find((h) => h.docId === r.docId);
  assert.match(JSON.stringify(hit), /\[deleted by Dana: refundable\]/);
});

test('a file that can\'t be read is refused with the plain reason, and nothing is stored', async () => {
  const before = km.status().docCount;
  const src = write('menu.pages', 'PK\u0003\u0004');
  await assert.rejects(km.ingestFile(src), /Export To/);
  const locked = write('locked.xlsx', Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));
  await assert.rejects(km.ingestFile(locked), /protected by a password or damaged/);
  assert.equal(km.status().docCount, before);
});

test('plain text is left to kg-core, which reads it itself', async () => {
  const r = await km.ingestFile(write('hours.md', '# Hours\nOpen 11 to 9, closed Mondays.\n'));
  assert.notEqual(r.meta.extractor, 'docx-xml@1');
  assert.ok(r.chunkCount >= 1);
});
