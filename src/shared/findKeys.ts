/**
 * The keys of the search in files and emails (docs/designs/find-in-file.md,
 * rule 5): Cmd+F, Cmd+G and Shift Cmd+G on a Mac, Ctrl elsewhere. The page and
 * main read them with this one rule: the page gets no keys while the cursor is
 * inside an email's frame, so there main passes them on.
 */
export type FindCommand = 'find' | 'next' | 'previous';

export interface PressedKey { key: string; code: string; meta: boolean; control: boolean; alt: boolean; shift: boolean }

export function findCommand(k: PressedKey, mac: boolean): FindCommand | null {
  // On a Mac, Ctrl+F moves the cursor in a text field.
  if (k.alt || (mac ? !k.meta || k.control : !k.control || k.meta)) return null;
  // A keyboard without Latin letters: the key's place names it.
  const letter = /^[a-z]$/i.test(k.key) ? k.key.toLowerCase() : k.code === 'KeyF' ? 'f' : k.code === 'KeyG' ? 'g' : '';
  if (letter === 'f') return k.shift ? null : 'find';
  return letter === 'g' ? (k.shift ? 'previous' : 'next') : null;
}
