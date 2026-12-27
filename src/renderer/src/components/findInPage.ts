/**
 * Marks the words found in an open file (docs/designs/find-in-file.md, rules 2
 * and 7) with the browser's own highlights. Nothing is added to the page, so
 * Copy, a selected part and React never see a search.
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { findText, readPieces } from '@shared/findText';

const ALL = 'cth-find';
const NOW = 'cth-find-now';
/** A table's header stays on top of its rows. */
const HEAD_ROOM = 36;

export const canFindInPage = (): boolean => typeof CSS !== 'undefined' && 'highlights' in CSS && typeof Highlight !== 'undefined';

/** The app's own words around the file: a post's Copy, and what only a screen reader says. */
const skip = (n: Node): boolean => n instanceof Element && n.matches('svg, style, script, .cth-sr-only, .sr-only, .cth-md-post-copy, [data-find="skip"]');

interface Match { range: Range; at: number }

function matchesIn(page: HTMLElement, words: string): Match[] {
  const { pieces, nodes } = readPieces<Node>(page, skip);
  return findText(pieces, words).map((f) => {
    const range = new Range();
    range.setStart(nodes[f.from[0]], f.from[1]);
    range.setEnd(nodes[f.to[0]], f.to[1]);
    return { range, at: f.at };
  });
}

/** The first match from the top of what the owner is reading, else the first of all. */
function firstInView(page: HTMLElement, all: Match[]): number {
  const top = page.getBoundingClientRect().top;
  let low = 0;
  let high = all.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (all[mid].range.getBoundingClientRect().bottom <= top) low = mid + 1; else high = mid;
  }
  return low < all.length ? low : 0;
}

/** The same match after the text changed: the nearest place in it. */
function nearest(all: Match[], at: number): number {
  let best = 0;
  for (let i = 1; i < all.length; i++) if (Math.abs(all[i].at - at) < Math.abs(all[best].at - at)) best = i;
  return best;
}

/** Brings a match into view, moving the page only when it is out of it. */
function show(page: HTMLElement, range: Range): void {
  for (let el = range.startContainer.parentElement; el && el !== page; el = el.parentElement) {
    if (el.scrollWidth <= el.clientWidth || !/auto|scroll/.test(getComputedStyle(el).overflowX)) continue;
    const box = el.getBoundingClientRect();
    const r = range.getBoundingClientRect();
    if (r.left < box.left || r.right > box.right) el.scrollLeft += r.left - box.left - box.width / 3;
  }
  const box = page.getBoundingClientRect();
  const r = range.getBoundingClientRect();
  if (r.top < box.top + HEAD_ROOM || r.bottom > box.bottom - 12) page.scrollTop += r.top - box.top - box.height / 3;
  if (r.left < box.left || r.right > box.right) page.scrollLeft += r.left - box.left - box.width / 3;
}

/** The matches of `words` in the page, marked while there are any. */
export function useFindInPage(page: RefObject<HTMLElement | null>, words: string): { found: { count: number; at: number } | null; step: (by: 1 | -1) => void } {
  const all = useRef<Match[]>([]);
  const at = useRef(0);
  const [found, setFound] = useState<{ count: number; at: number } | null>(null);

  const mark = useCallback((): void => {
    const now = all.current[at.current];
    const current = new Highlight(...(now ? [now.range] : []));
    current.priority = 1;
    CSS.highlights.set(NOW, current);
    setFound({ count: all.current.length, at: at.current });
  }, []);

  useEffect(() => {
    const el = page.current;
    if (!words || !el || !canFindInPage()) { setFound(null); return; }
    const search = (again: boolean): void => {
      const was = all.current[at.current]?.at;
      all.current = matchesIn(el, words);
      at.current = again && was !== undefined ? nearest(all.current, was) : firstInView(el, all.current);
      const marks = new Highlight();
      for (const m of all.current) marks.add(m.range);
      CSS.highlights.set(ALL, marks);
      mark();
      if (!again && all.current.length) show(el, all.current[at.current].range);
    };
    search(false);
    // The file read again after a change on disk, or a file's chip arriving.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const watch = new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(() => search(true), 100); });
    watch.observe(el, { childList: true, characterData: true, subtree: true });
    return () => {
      clearTimeout(timer);
      watch.disconnect();
      all.current = [];
      CSS.highlights.delete(ALL);
      CSS.highlights.delete(NOW);
    };
  }, [page, words, mark]);

  const step = useCallback((by: 1 | -1): void => {
    const n = all.current.length;
    if (!n || !page.current) return;
    at.current = (at.current + by + n) % n;
    mark();
    show(page.current, all.current[at.current].range);
  }, [page, mark]);

  return { found, step };
}
