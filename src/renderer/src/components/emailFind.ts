/**
 * Marks the words found in an email (docs/designs/find-in-file.md, rule 4).
 *
 * The app can't read or touch the email's frame, and that stays so. The marks
 * are put into the page `buildEmailFrame` made, before the frame loads it: the
 * browser's parser reads it (which runs and loads nothing), each match is
 * wrapped, and the page is written out again. Only used while there are words
 * to find; an email nobody searches is exactly the one built.
 *
 * The frame then goes to a match by its address (`about:srcdoc#…`), and the
 * browser's own `:target` makes it the current one.
 */
import { findText, readPieces } from '@shared/findText';

export interface MarkedEmail {
  doc: string;
  count: number;
  /** The email has more matches than are marked. */
  more: boolean;
  /** The address of match `n`, 0 first. */
  target: (n: number) => string;
  /** The address where no mark shows, for a search that was cleared. */
  off: string;
}

/** A sender can hide any number of words in an email, and every mark is an
 *  element of its own: past this many, the rest stay unmarked. */
const MARKS_MAX = 5000;
const PROLOGUE = '<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="';
const NOT_WORDS = new Set(['STYLE', 'TITLE', 'SCRIPT', 'TEMPLATE', 'TEXTAREA', 'SELECT', 'XMP', 'IFRAME', 'NOEMBED', 'NOFRAMES', 'PLAINTEXT', 'SVG', 'MATH', 'OBJECT', 'VIDEO', 'AUDIO']);
/** The usual hidden preview line. A style sheet can hide text too; that is not seen here. */
const HIDDEN = /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden|mso-hide\s*:\s*all|(?:font-size|max-height|opacity)\s*:\s*0(?:px|pt|em|%)?\s*(?:!important\s*)?(?:;|$))/i;

const skip = (n: Node): boolean => n instanceof Element && (NOT_WORDS.has(n.nodeName.toUpperCase()) || n.hasAttribute('hidden') || HIDDEN.test(n.getAttribute('style') ?? ''));

/** The email with its matches marked. Null when it can't be done safely; the
 *  email is then shown as it was. */
export function markEmail(html: string, words: string): MarkedEmail | null {
  const page = new DOMParser().parseFromString(html, 'text/html');
  const { pieces, nodes } = readPieces<Node>(page.documentElement, skip);
  const all = findText(pieces, words);
  const found = all.slice(0, MARKS_MAX);
  // An email can carry the app's own names, by chance or on purpose.
  let name = 'dbm-find';
  while (html.includes(name)) name += '-x';

  // From the last match to the first, so a text cut for one leaves the places
  // of those before it as they were.
  const crossing: number[] = [];
  for (let n = found.length - 1; n >= 0; n--) {
    const { from, to } = found[n];
    if (from[0] !== to[0]) crossing.push(n);
    for (let i = to[0]; i >= from[0]; i--) {
      const text = nodes[i] as Text;
      const start = i === from[0] ? from[1] : 0;
      const end = i === to[0] ? to[1] : text.data.length;
      if (end <= start) continue;
      const part = start > 0 ? text.splitText(start) : text;
      if (end - start < part.data.length) part.splitText(end - start);
      const mark = page.createElement('mark');
      mark.setAttribute(name, String(n));
      if (i === from[0]) mark.id = `${name}-${n}`;
      part.replaceWith(mark);
      mark.append(part);
    }
  }

  const off = page.createElement('span');
  off.id = `${name}-off`;
  off.setAttribute('style', 'display:none!important');
  page.body.append(off);
  const style = page.createElement('style');
  const now = 'background:#F2A93B!important;color:#14131C!important;text-decoration:underline!important';
  style.textContent = `mark[${name}]{background:#FFE3A3!important;color:#14131C!important;scroll-margin:80px}mark[${name}]:target{${now}}`
    // A match split by bold or a link is several marks; its first is the target.
    + crossing.map((n) => `html:has(#${name}-${n}:target) mark[${name}="${n}"]{${now}}`).join('')
    + `html:has(#${name}-off:target) mark[${name}]{background:none!important;color:inherit!important;text-decoration:inherit!important}`;
  page.head.append(style);

  // Nothing that moves the page or its links comes back with the writing out.
  const [, policy] = Array.from(page.head.children);
  page.querySelectorAll('meta[http-equiv]').forEach((m) => { if (m !== policy) m.remove(); });
  page.querySelectorAll('base[href]').forEach((b) => b.remove());

  const doc = `${page.doctype ? '<!DOCTYPE html>' : ''}${page.documentElement.outerHTML}`;
  // The policy must still be the first thing read, before any of the email.
  if (!doc.slice(doc.indexOf('<head>') + 6).startsWith(PROLOGUE) || doc.indexOf('<meta') !== doc.indexOf(PROLOGUE)) return null;
  return { doc, count: found.length, more: all.length > found.length, target: (n) => `about:srcdoc#${name}-${n}`, off: `about:srcdoc#${name}-off` };
}
