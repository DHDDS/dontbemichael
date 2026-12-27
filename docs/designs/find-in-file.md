# Find words in an open file

CEO review of the owner's request, 2026-12-26. Mode: hold scope, with one addition the owner chose (F2). Status: built 2026-12-26, ships in 0.7.5.

## Original request (owner, verbatim)

"this file is really long and there is no way to search anything in it. cmd + F does not work and there is not search box"
(with a picture of Records-Log, a long Markdown table, open in a file tab)

## Decision ledger

| ID and owner | Contract and evidence | Current | Proposed | Status | Exact approval and scope |
|---|---|---|---|---|---|
| F1 (owner) | How the search shows (FileTabView.tsx header) | nothing | A box always in the header, beside Copy | approved | D1 answer A, 2026-12-26 |
| F2 (owner) | Where Cmd+F works | nowhere | Files, Tasks, the Dictionary and emails | approved | D2 answer C, 2026-12-26 |
| F3 (review) | What counts as a match | none | Case, accents, curly quotes and thousands commas never matter | approved mechanic | Owner's standing rule, 2026-10-27: small mechanics follow the recommendation |
| F4 (review) | Rows a big table does not show | first 1,000 rows | Matching rows past them are shown while searching | approved mechanic | Same rule |

## What the owner gets

```
 Records-Log                [ 🔍 hubspot      3 of 40  ↑ ↓ ✕ ]  [Copy] [Open in app] [Show in Finder]
 Office / Finance
```

- A box, "Find in file" ("Find in email" on an email), in the header of every open file with words, and of every open email. Not on a picture, a file still opening, an empty one or one that can't be shown.
- Every match is marked; the current one stronger and underlined, so color is not the only sign. The count shows "3 of 40" or "No matches".
- The first match at or below where the owner is reading becomes the current one. Enter or Cmd+G goes to the next, with Shift to the one before; both wrap around. The arrows do the same.
- Esc or the cross clears the search and leaves the page where it is.
- Cmd+F (Ctrl+F on Windows and Linux) puts the cursor in the box and selects what is in it. On Tasks and the Dictionary it goes to the search box they already have.

## Rules

1. **One matcher** (`src/shared/findText.ts`, pure). Input: the text pieces of a page in order, each saying whether a new block starts there. Output: matches as start and end positions in those pieces.
   - Text split by bold or a link is one text ("the **Office** suite" is found). Two table cells or paragraphs never join, so "HubSpot 405" is not found across a cell edge.
   - Folded on both sides: upper and lower case, accents ("cafe" finds "Café"), curly quotes and dashes, any run of spaces, and a comma between a digit and three digits ("5000" finds "5,000.00"). Positions map back to the text as shown, also where folding changes its length.
2. **Files** (`FileTabView.tsx`). The matches become ranges marked with the browser's own highlights (`CSS.highlights`). Nothing is added to the page, so Copy, a selected part and React are untouched. Marks are cleared when the box empties, the tab closes or another tab opens.
3. **Big tables.** A CSV or workbook shows 1,000 rows. While searching, rows past them that match are added under them, at most 1,000 more, and the line under the table says so: "Showing 1,000 of 5,000 rows, and 1 more that matches". The search never says "No matches" about a row it did not look at.
4. **Emails** (`EmailTabView.tsx`, `src/shared/emailFrame.ts`). The frame's lock stays exactly as it is: same `sandbox`, same CSP, no script, no access from the app, no change to main's navigation rule.
   - The app marks the words in the page it builds, before the frame loads it: read with `DOMParser` (which runs and loads nothing), wrap matches in `<mark>`, write it out again. This is its own step, `markEmailFrame`, used only while there are words in the box; `buildEmailFrame` does not change, so an email nobody searches is exactly today's.
   - One match can cross bold or a link, so it can need several marks. Each carries the match's number and only the first carries the id `dbm-find-N`. For a match in several marks, one extra style rule (`html:has(#dbm-find-N:target)`) makes them all current.
   - After writing it out, any `<meta http-equiv>` other than our CSP, and any `<base>` other than ours, is taken out again. The document keeps having no doctype when it had none, so the email looks the same.
   The CSP must still be the first thing in the head; if it is not, the email is shown unmarked.
   - Text hidden by the email's own inline style (the usual hidden preview line) and the contents of `style` and `title` are skipped.
   - Next and previous send the frame to `about:srcdoc#dbm-find-N` with `location.replace`; `:target` marks the current one. If an email already uses one of our ids, another prefix is picked. The frame loads again only when the words change, not on each step.
   - A suspect's email can be searched too, still locked.
   - Going to a match by address counts as the frame loading again. The tab therefore sends the frame to its match only when the page in it is new; sending it on every load moved it back for ever, while the count went on (found in the real app, now a test with the real email tab).
5. **Cmd+F and Cmd+G, one listener** (`App.tsx`), so both work after a click in the file. It finds the visible box marked `data-find-box` in the office area and focuses it. It does nothing, and leaves the key alone, when a dialog is open, the office is out of reach behind something wide, or no box is on the screen. On a Mac only Cmd counts, since Ctrl+F moves the cursor in a text field; on Windows and Linux a focused terminal keeps Ctrl+F. Esc clears only while the cursor is in the box, since Esc already closes other things.
   - **After a click inside an email the page gets no keys at all**, because the frame has them. Real key presses showed that each one reaches either main's `before-input-event` or the Edit menu (Cmd+G only the menu, Shift Cmd+G only the event), so main passes on both. The page acts on a passed key only while the cursor is inside a frame. The menu is ignored only for the same command within 100 ms, so going back and then quickly forward is two steps.
6. **Typing** waits 150 ms before searching. Letters still being composed (Japanese, Chinese, Korean) wait too.
7. **The file changes on disk while searching:** the search runs again on the new text and keeps the nearest match, without moving the page.
8. **Switching tabs** starts with an empty box. The words typed are never saved, logged or sent.

## Proof so far (the real app, a throwaway office, 2026-12-26)

| Checked | Result |
|---|---|
| A 300 row log, "the Office suite", split by bold | 300 of 300 found, 1 ms to find, 15 ms to draw |
| 200 KB log, "e" | 13,548 marks, 21 ms |
| 600 KB log, "e" | 40,652 marks, about 70 ms |
| The page's HTML after marking | unchanged |
| "Special Order" in row 4,200 of a 5,000 row CSV | not found by a plain search of the page: rule 3 |
| Cmd+F and Cmd+G reach the page | yes, the menu does not take them |
| Cmd+F with the cursor inside a locked frame | the page does not get it: rule 5 |
| A match split by bold, sent to its id | both parts turn current |
| A locked frame with marks, sent to `#m4`, then `#m2` | scrolls to each, `contentDocument` still null |

Not used: Electron's `findInPage`. It searches the whole window, so Needs you, the top bar and the box itself would count as matches. Nor `allow-same-origin` on the email frame, which would let the app read it but also remove one of the locks that keep a bad email away from the app.

## Outside review (DeepSeek, 2026-12-26): six findings, all taken

| Finding | What changed |
|---|---|
| High: one mark can't cross bold or a link in an email | several marks for one match, rule 4 |
| Existing test compares an unsearched email exactly | marking is its own step, rule 4 |
| Existing test refuses the words `allow-same-origin` in EmailTabView.tsx, comments included | they stay in this plan, never in that file |
| Ctrl+F belongs to the terminal on Linux too | rule 5 |
| Cmd+G stops working once the cursor leaves the box | rule 5 |
| Hidden text is only known from an email's inline style | said under Limits |

## Limits

- An email that hides text through a style sheet, not inline, can count a match nobody sees. So that a sender can't
  freeze the app this way, one email marks at most its first 5,000 matches and the count says "1 of 5,000+" (0.7.5 ship
  review).
- Changing the words loads the email frame again, so it can blink once.

## Architecture

```
 Cmd+F ─▶ App listener ─▶ visible [data-find-box] ─▶ focus
                              │
             FindBox (words, count, arrows, keys)
              │                         │
          file tab                   email tab
   text nodes of the page     text nodes of the built HTML (DOMParser)
              └────▶ findText (pure) ◀──┘
              │                         │
   ranges ▶ CSS.highlights        <mark> ▶ srcDoc
   scroll the page                 location.replace('#dbm-find-N')
```

## Errors

| What goes wrong | Handled | Owner sees |
|---|---|---|
| No match | count | "No matches" |
| Highlights missing (not in Electron 32) | the box is not drawn | the file as today |
| DOMParser output without the CSP first | shown unmarked, a warning in the log | the email, "No matches" replaced by "Can't search this email" |
| More than 1,000 extra table rows match | capped | the line says how many are not shown |
| File removed while searching | as today | "Not found", no box |

## Tests

- `test/find-text.test.cjs`, the matcher as it runs: split text, block edges, case, accents, quotes, thousands commas (and "1,2" not joined), length changing letters, spaces, empty words, overlapping words, many matches.
- `test/email-find.test.cjs`: marks go in, the CSP stays first, hidden text and `style` skipped, one match in several marks, a mark's id never clashes with the email's own, no `<meta http-equiv>` or `<base>` comes back, an email that isn't searched is unchanged, text with `<` and `&` stays text. DOMParser is not in Node, so the wrapping works on a small tree both can give.
- `test/find-box.test.cjs`, source pins where there is no DOM: the box shows only for files with words, highlights cleared on unmount, the listener's rules, the email frame's `sandbox` unchanged, extra rows in big tables.
- Real app, Mac: Records style log, CSV past 1,000 rows, a workbook, a Word file, JSON, an email with web pictures, a locked email, both themes, a narrow window, Copy after a search, a file changing while searched, Cmd+F and Cmd+G after a click inside an email, with Settings open and behind a wide card.
- Not tried by us: Windows Ctrl+F by hand.

## The eleven sections, in short

1. **Architecture:** above. One matcher, two ways to show it. Undo is one revert; nothing is stored.
2. **Errors:** above. No silent "No matches".
3. **Security:** the email lock is unchanged and tested. Search words are put in text nodes, never in HTML text, so an email or a typed word can't become markup.
4. **Edges:** rules 1, 3, 5, 6, 7.
5. **Quality:** Tasks and the Dictionary only gain an attribute.
6. **Tests:** above.
7. **Speed:** above. Opening is the slow part, see below.
8. **Observability:** none needed beyond the one warning; a search leaves no trace by design.
9. **Rollout:** goes with the next release. No setting.
10. **Long term:** the matcher can serve any later screen.
11. **Design:** `cth-input` box, 220 px, shrinking to 120; the header wraps under that. Marks in amber with ink text in both themes. The count is read out politely. Every button has a name.

## NOT in scope

- Search across all files. The office's text search is a different feature.
- Search in Michael's chat, a member's terminal and Pulse.
- Replace, whole word and match case choices.
- **Opening a very long file is slow, a separate problem found here:** a 200 KB Markdown table takes 2 seconds to open, 600 KB takes 14, and a 2 MB one (still under the limit) froze the window for more than a minute. Its own fix is planned in long-files-open-fast.md.

## Reality rows

REALITY: premise-table pass 7 claims, unverified=0 src/renderer/src/components/FileTabView.tsx:240
REALITY: already-done pass no find in the renderer or main src/renderer/src/components/FileTabView.tsx:216
REALITY: surface-check pass CSS.highlights and srcdoc fragments tried in this Electron package.json:71
REALITY: binding-decisions pass the email lock (R2, DD2) kept src/shared/emailFrame.ts:6
REALITY: numbers pass measured in the throwaway office src/renderer/src/components/delimited.ts:4
REALITY: deferred-asks pass no linked issue src/renderer/src/components/FileTabView.tsx:216
REALITY: pr-count pass one PR CHANGELOG.md:10

## Implementation Tasks

- [x] T1: the matcher and its tests, S
- [x] T2: FindBox and files, with big tables, M
- [x] T3: emails, M
- [x] T4: Cmd+F and the Edit menu, S; prove the key from inside an email first
- [x] T5: CHANGELOG, FEATURES, DESIGN; all tests; the real app check, S

## GSTACK REVIEW REPORT

| Review | Runs | Status | Findings |
|---|---|---|---|
| CEO review | 1 | clear | 2 owner decisions (F1, F2), 2 small mechanics (F3, F4), 0 open |
| Outside voice (DeepSeek) | 1 | findings | 6 found, 6 taken |
| Eng review | 0 | not run | |
| Design review | 0 | not run | |

VERDICT: CEO review clear. Built and checked in the real app on 2026-12-26 with real key presses: a log, a CSV past 1,000 rows, a workbook, JSON, a 600 KB log and an email. Not tried by hand: Windows and Linux, a Word file, an email with web pictures.
NO UNRESOLVED DECISIONS
