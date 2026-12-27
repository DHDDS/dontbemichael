# Very long files open fast in a file tab

Owner, 2026-12-26: "Make very long files open fast in a file tab". Found while planning
the search in files (find-in-file.md). Status: built 2026-12-26 on the owner's word, on the
running branch, ships in 0.7.5.

## The cause

One function in a library the app already uses to read Markdown tables
(`micromark-extension-gfm-table` 2.1.1, through `remark-gfm`). For every cell it looks
through every change it has recorded so far (`addImplementation` in `lib/edit-map.js`),
so three times the rows takes about nine times as long. On the 600 KB log that one
function is about 11 of the 14 to 16 seconds. Long files without a table never had it.

The app itself reads the file once per open. Drawing is a small part and grows in step
with the file.

## The fix

Take the library's own update, 2.1.2 (2026-09-11). It keeps an index in place of the
search. The range in `package-lock.json` already allows it, so only the lock file changes.

- Compared file by file with ours: the index is the only change in what runs. The rest
  is comments, code layout and its developers' own tools. Same maintainer, nothing runs
  at install.
- The same change tried on a copy: 141 of 141 of our own documents read exactly the same.

## Before and after

Built app, throwaway office, from the click until the file shows. Timed on a trial copy
first; the table logs again with the real update, with the same results. The window
does not answer during nearly all of this time, before and after.

| File | Today | With the fix |
|---|---|---|
| 40 KB table | 0.2 s | 0.1 s |
| 200 KB table | 1.8 s | 0.4 s |
| 600 KB table | 15.8 s | 1.3 s |
| 600 KB table, a file link in every row | not timed | 1.3 s |
| 670 KB of notes, no table | not timed | 1.8 s |
| 2 MB table (the limit), 14,500 rows | over a minute | 4.6 to 4.8 s |

## What stays

A 2 MB file still holds the window for about 5 seconds: 2 to read it, the rest to draw
14,500 rows. Not fixed here. Drawing only the rows in view would hide the others from the
planned search, from Copy and from selecting text, and few files get near the limit.

Copy, links, file chips, scroll and the re-read when a file changes are not touched. The
re-read gets the same speedup, which counts most while a member is writing to the log.

## Tasks

- [x] T1. Update the one library in `package-lock.json`; check nothing else in it moves.
- [x] T2. `test/long-table.test.cjs`: a 600 KB table is read in under 5 seconds (today 11,
      then about 0.5), and reads the same as its rows in small tables. Fails before T1.
- [x] T3. All tests, type checks and build; the timings above again with the real update;
      in the app: Copy, a link, a file chip, and the scroll after a change on disk. All
      good; 5,330 tests pass, 73 skipped.
- [x] T4. CHANGELOG line, commit to the running branch. The main checkout needs
      `npm install` once before the owner's running copy has it.

The lock entry was changed by hand: `npm update` for this one library would also have added,
removed or changed over 400 other packages. The download matches the published checksum.

Undo: put the old version back in the lock file.
