/**
 * Finds words in the text of a page (docs/designs/find-in-file.md, rule 1): an
 * open file, or an email. One matcher for both, so "cafe" finds "Café" and
 * "5000" finds "5,000.00" everywhere.
 *
 * The page comes as its pieces of text in order. Pieces split by bold or a link
 * are one text ("the **Office** suite"); two paragraphs or table cells never
 * join. Both sides are folded before they are compared, and every match is given
 * as places in the text as it is shown.
 */

export interface TextPiece {
  text: string;
  /** A new paragraph, cell or line starts with this piece. */
  fresh: boolean;
}

export interface FoundPlace {
  /** Index of the piece and the place in it where the match starts. */
  from: [piece: number, offset: number];
  /** Where it ends, just after its last letter. */
  to: [piece: number, offset: number];
  /** Where it starts in the whole text, to keep a match while the text changes. */
  at: number;
}

/** Between two blocks: in no typed word, so no match crosses it. */
const EDGE = '\u0000';

// Accents, and the vowel marks Hebrew and Arabic can leave out. Not the marks of
// other scripts: in Hindi or Japanese they make another word.
const ACCENT = /[\u0300-\u036f\u0591-\u05bd\u05bf\u05c1\u05c2\u05c4\u05c5\u05c7\u064b-\u065f\u0670]/g;
/** Letters nobody sees: soft hyphens, joiners, direction marks. */
const UNSEEN = /[\u00ad\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/;
const SPACE = /\s/;
const MARK = /\p{M}/u;

function foldLetter(c: string): string {
  if (UNSEEN.test(c)) return '';
  if (/[\u2018\u2019\u201a\u201b\u2032\u02bc]/.test(c)) return "'";
  if (/[\u201c\u201d\u201e\u201f\u2033]/.test(c)) return '"';
  if (/[\u2010-\u2015\u2212]/.test(c)) return '-';
  // Apart to drop the accents, together again: a Japanese or Korean letter is whole.
  return c.normalize('NFKD').replace(ACCENT, '').normalize('NFC').toLowerCase();
}

const digit = (code: number): boolean => code >= 48 && code <= 57;

/** A comma that groups thousands: a digit before it, exactly three after. */
function groups(s: string, i: number): boolean {
  return digit(s.charCodeAt(i - 1)) && digit(s.charCodeAt(i + 1)) && digit(s.charCodeAt(i + 2)) && digit(s.charCodeAt(i + 3)) && !digit(s.charCodeAt(i + 4));
}

interface Folded { text: string; start: Uint32Array; end: Uint32Array }

/** The text as it is compared, and for each of its letters where the letter it
 *  came from starts and ends. */
function fold(raw: string): Folded {
  const parts: string[] = [];
  let start = new Uint32Array(raw.length + 16);
  let end = new Uint32Array(raw.length + 16);
  let n = 0;
  const put = (s: string, from: number, to: number): void => {
    if (n + s.length > start.length) {
      const more = (a: Uint32Array): Uint32Array<ArrayBuffer> => { const b = new Uint32Array((n + s.length) * 2); b.set(a); return b; };
      start = more(start);
      end = more(end);
    }
    for (let k = 0; k < s.length; k++) { start[n] = from; end[n] = to; n++; }
    parts.push(s);
  };
  let spaced = false;
  for (let i = 0; i < raw.length;) {
    const code = raw.charCodeAt(i);
    let size = code >= 0xd800 && code < 0xdc00 && i + 1 < raw.length ? 2 : 1;
    // A mark written on its own belongs to the letter before it.
    while (raw.charCodeAt(i + size) >= 0x300 && MARK.test(raw[i + size])) size++;
    const c = size === 1 ? raw[i] : raw.slice(i, i + size);
    if (code === 44 && groups(raw, i)) { i++; continue; }
    const plain = size === 1 && code < 128;
    if (plain ? code === 32 || (code >= 9 && code <= 13) : SPACE.test(c[0])) {
      // Any run of spaces is one.
      if (spaced) end[n - 1] = i + size;
      else put(' ', i, i + size);
      spaced = true;
      i += size;
      continue;
    }
    const out = plain ? (code >= 65 && code <= 90 ? String.fromCharCode(code + 32) : c) : foldLetter(c);
    if (!out) { i += size; continue; }
    put(out, i, i + size);
    spaced = false;
    i += size;
  }
  return { text: parts.join(''), start, end };
}

/** Every place the words are in, in order. None for empty words. */
export function findText(pieces: readonly TextPiece[], words: string): FoundPlace[] {
  const asked = words.replace(/\u0000/g, '').trim();
  const query = fold(asked).text;
  if (!query) return [];
  const starts: number[] = [];
  let size = 0;
  const raw = pieces.map((p, i) => {
    const edge = p.fresh && i > 0 ? EDGE : '';
    starts.push(size + edge.length);
    size += edge.length + p.text.length;
    return edge + p.text;
  }).join('');
  const page = fold(raw);
  const spans: Array<[number, number]> = [];
  const search = (q: string, keep: (from: number, to: number) => boolean): void => {
    for (let i = page.text.indexOf(q); i >= 0; i = page.text.indexOf(q, i + q.length)) {
      const from = page.start[i];
      const to = page.end[i + q.length - 1];
      if (keep(from, to)) spans.push([from, to]);
    }
  };
  search(query, () => true);
  // "5,00" on the way to "5,000": its comma is not a thousands comma yet.
  if (/\d,\d{1,2}$/.test(asked)) {
    search(query.replace(/,(\d{1,2})$/, '$1'), (from, to) => raw.slice(from, to).includes(','));
    spans.sort((a, b) => a[0] - b[0]);
  }
  let k = 0;
  const place = (at: number): [number, number] => {
    while (k + 1 < starts.length && starts[k + 1] <= at) k++;
    return [k, at - starts[k]];
  };
  return spans.map(([from, to]) => {
    const a = place(from);
    const b = place(to - 1);
    return { from: a, to: [b[0], b[1] + 1], at: from };
  });
}

/** Which of these texts hold the words. */
export function textsWith(texts: readonly string[], words: string): Set<number> {
  return new Set(findText(texts.map((text) => ({ text, fresh: true })), words).map((f) => f.from[0]));
}

/** What the reader below needs of a page's nodes; the browser's own fit it. */
export interface TextNodeLike<N> {
  nodeType: number;
  nodeName: string;
  nodeValue: string | null;
  firstChild: N | null;
  nextSibling: N | null;
}

const BLOCKS = new Set(['ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'BR', 'CAPTION', 'CENTER', 'DD', 'DETAILS', 'DIV', 'DL', 'DT', 'FIGCAPTION', 'FIGURE',
  'FOOTER', 'FORM', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HEADER', 'HR', 'IMG', 'LI', 'MAIN', 'NAV', 'OL', 'P', 'PRE', 'SECTION', 'TABLE', 'TBODY', 'TD',
  'TFOOT', 'TH', 'THEAD', 'TR', 'UL']);

/** The pieces of text under a node, in order, with the node of each. `skip`
 *  leaves out an element and everything in it. */
export function readPieces<N extends TextNodeLike<N>>(root: N, skip: (el: N) => boolean): { pieces: TextPiece[]; nodes: N[] } {
  const pieces: TextPiece[] = [];
  const nodes: N[] = [];
  let fresh = true;
  // A stack, not calls into calls: an email can nest thousands deep.
  const todo: Array<N | null> = [root.firstChild];
  const leaving: boolean[] = [false];
  while (todo.length) {
    const n = todo[todo.length - 1];
    if (!n) { todo.pop(); if (leaving.pop()) fresh = true; continue; }
    todo[todo.length - 1] = n.nextSibling;
    if (n.nodeType === 3) {
      const text = n.nodeValue ?? '';
      if (text) { pieces.push({ text, fresh }); nodes.push(n); fresh = false; }
    } else if (n.nodeType === 1 && !skip(n)) {
      const block = BLOCKS.has(n.nodeName.toUpperCase());
      if (block) fresh = true;
      todo.push(n.firstChild);
      leaving.push(block);
    }
  }
  return { pieces, nodes };
}
