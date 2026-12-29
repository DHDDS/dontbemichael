/**
 * How Michael's numbers fit on his walls (branding/DESIGN.md 8.4). A count can
 * be any length, so each one takes the room it needs and the text shrinks only
 * when the wall is full (owner, 2026-12-28: 152 done ran into the count beside it).
 */

/** The board on the left wall, in grid y. It stops short of the glass's front
 *  edge, which would otherwise cross the first count. */
export const BOARD_FRONT = 0.67;
export const BOARD_BACK = -1;
/** Every count's baseline, in px under the board's top edge. */
export const COUNT_Y = 12;
/** The sign on the right wall: where it starts (grid x) and how wide it is. */
export const SIGN_X = -0.9;
export const SIGN_W = 80;

/** A digit's width in the mono face, per px of font size. */
const DIGIT = 0.6;

/** A count as the wall writes it: whole up to 999, then 1.2k, 12k, 3M. Rounded
 *  down, so the wall never says more than there is; his card has the exact count. */
export function shortCount(n: number): string {
  if (n < 1000) return String(n);
  if (n < 10_000) return `${Math.floor(n / 100) / 10}k`;
  if (n < 1_000_000) return `${Math.floor(n / 1000)}k`;
  return `${Math.floor(n / 1_000_000)}M`;
}

export interface Fitted { fontSize: number; items: { x: number; w: number; text: string }[] }

/** Lay counts side by side in `width` px: `lead` px before each one's text (an
 *  icon), at least `gap` between them, the rest of the room shared out evenly. */
function fit(counts: number[], { width, pad, gap, lead, max, min }: { width: number; pad: number; gap: number; lead: number; max: number; min: number }): Fitted {
  const text = counts.map(shortCount);
  // A single digit still gets a column wide enough for its stickies.
  const chars = text.map((t) => Math.max(min, t.length));
  const all = chars.reduce((a, b) => a + b, 0);
  const room = width - 2 * pad - lead * counts.length;
  const fontSize = Math.min(max, (room - gap * (counts.length - 1)) / (all * DIGIT));
  const between = (room - all * DIGIT * fontSize) / (counts.length - 1);
  let x = pad;
  return {
    fontSize,
    items: text.map((t, i) => {
      const w = lead + chars[i]! * DIGIT * fontSize;
      const at = x;
      x += w + between;
      return { x: at, w, text: t };
    })
  };
}

/** The task board's columns, each as wide as its count. */
export const boardColumns = (counts: number[], width: number): Fitted => fit(counts, { width, pad: 4, gap: 3.2, lead: 0, max: 11, min: 1.6 });

/** The sign's numbers, each after its 11 px icon. */
export const signNumbers = (counts: number[]): Fitted => fit(counts, { width: SIGN_W, pad: 4.5, gap: 3.5, lead: 11, max: 10, min: 1 });
