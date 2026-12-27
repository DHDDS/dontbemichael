/**
 * The search box in the header of an open file or email
 * (docs/designs/find-in-file.md). It keeps the words as they are typed and says
 * where the reader is among the matches; the tab finds and marks them.
 *
 * Cmd+F reaches it, and the search boxes Tasks and the Dictionary already have,
 * through `useFindKeys`: whichever `data-find-box` is on the screen.
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { findCommand, type FindCommand } from '@shared/findKeys';
import { Icon } from './Icon';

/** How long the typing rests before the page is searched. */
const TYPING_MS = 150;
const STEP = 'cth-find-step';

export interface FindBoxProps {
  /** "Find in file", or in an email. */
  label: string;
  /** Matches found, and which one is current (0 first). Null while there are no
   *  words, or before the first answer. `more`: there are others past the count. */
  found: { count: number; at: number; more?: boolean } | null;
  /** Said in place of the count, when the page can't be searched. */
  problem?: string;
  onWords: (words: string) => void;
  onStep: (by: 1 | -1) => void;
}

export function FindBox({ label, found, problem, onWords, onStep }: FindBoxProps) {
  const { t } = useTranslation();
  const [typed, setTyped] = useState('');
  const box = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const sent = useRef('');
  const send = (words: string): void => {
    clearTimeout(timer.current);
    if (words.trim() === sent.current) return;
    sent.current = words.trim();
    onWords(sent.current);
  };
  const type = (words: string, composing: boolean): void => {
    setTyped(words);
    clearTimeout(timer.current);
    if (!words.trim()) send('');
    // Letters still being put together (Japanese, Chinese, Korean) wait.
    else if (!composing) timer.current = setTimeout(() => send(words), TYPING_MS);
  };
  // Enter before the typing rested searches now; the first match is then current.
  const step = (by: 1 | -1): void => { if (typed.trim() !== sent.current) send(typed); else if (sent.current) onStep(by); };
  const clear = (): void => { setTyped(''); send(''); };
  const stepNow = useRef(step);
  stepNow.current = step;
  useEffect(() => {
    const el = box.current;
    const on = (e: Event): void => stepNow.current((e as CustomEvent<1 | -1>).detail);
    el?.addEventListener(STEP, on);
    return () => { el?.removeEventListener(STEP, on); clearTimeout(timer.current); };
  }, []);

  const says = !typed.trim() ? '' : problem ?? (!found ? '' : found.count ? t('find.count', { at: (found.at + 1).toLocaleString(), total: `${found.count.toLocaleString()}${found.more ? '+' : ''}` }) : t('find.none'));
  const many = !!found && found.count > 0 && !problem;
  const button = (name: string, icon: 'chevron-up' | 'chevron-down' | 'x', act: () => void, off = false) => (
    <button type="button" className="cth-find-button" aria-label={name} title={name} disabled={off} onClick={act}><Icon name={icon} size={0.8} /></button>
  );
  return (
    <div className="cth-find" data-used={typed ? '' : undefined} role="search">
      <span aria-hidden style={{ display: 'grid', color: 'var(--cth-ink-3)' }}><Icon name="search" size={0.85} /></span>
      <input
        ref={box}
        type="text"
        role="searchbox"
        data-find-box="steps"
        value={typed}
        placeholder={label}
        aria-label={label}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => type(e.target.value, (e.nativeEvent as InputEvent).isComposing)}
        onCompositionEnd={(e) => type(e.currentTarget.value, false)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Enter') { e.preventDefault(); step(e.shiftKey ? -1 : 1); }
          // Only with words in the box: Esc also closes what is open.
          else if (e.key === 'Escape' && typed) { e.preventDefault(); e.stopPropagation(); clear(); }
        }}
      />
      <span className="cth-find-count" role="status">{says}</span>
      {typed && <>
        {button(t('find.previous'), 'chevron-up', () => step(-1), !many)}
        {button(t('find.next'), 'chevron-down', () => step(1), !many)}
        {button(t('find.clear'), 'x', () => { clear(); box.current?.focus(); })}
      </>}
    </div>
  );
}

/** The search box the owner can see and use now, or null. */
function boxOnScreen(): HTMLInputElement | null {
  const shown = (el: Element): boolean => el.getClientRects().length > 0;
  if (Array.from(document.querySelectorAll('[aria-modal="true"]')).some(shown)) return null;
  return Array.from(document.querySelectorAll<HTMLInputElement>('input[data-find-box]')).find((el) => shown(el) && !el.closest('[inert]')) ?? null;
}

/** Whether there was a box to do it with; if not, the key is left alone. */
export function runFindCommand(command: FindCommand): boolean {
  const el = boxOnScreen();
  if (!el) return false;
  if (command === 'find' || !el.value) {
    if (command !== 'find' && el.dataset.findBox !== 'steps') return false;
    el.focus();
    el.select();
    return true;
  }
  if (el.dataset.findBox !== 'steps') return false;
  el.dispatchEvent(new CustomEvent(STEP, { detail: command === 'next' ? 1 : -1 }));
  return true;
}

/** Cmd+F, Cmd+G and Shift Cmd+G for the whole window, and the Edit menu's Find. */
export function useFindKeys(): void {
  useEffect(() => {
    const mac = window.cth.platform === 'darwin';
    const onKey = (e: KeyboardEvent): void => {
      const command = e.defaultPrevented ? null : findCommand({ key: e.key, code: e.code, meta: e.metaKey, control: e.ctrlKey, alt: e.altKey, shift: e.shiftKey }, mac);
      if (!command) return;
      // Ctrl+F and Ctrl+G belong to a terminal the owner is typing in.
      if (!mac && e.target instanceof Element && e.target.closest('.xterm')) return;
      if (runFindCommand(command)) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    // Main passes on a menu click, and the keys pressed while the cursor is
    // inside an email's frame, which this window never gets.
    const off = window.cth.onFindCommand?.((command, pressed) => {
      if (!pressed || document.activeElement instanceof HTMLIFrameElement) runFindCommand(command);
    });
    return () => { window.removeEventListener('keydown', onKey); off?.(); };
  }, []);
}
