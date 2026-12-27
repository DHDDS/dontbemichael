# Settings, People: one list grouped by who runs what

Status: built 2026-12-27, hidden in releases like the rest of step 1 of
[an office for several people](office-for-several-people.md).

The ask (owner, 2026-12-27): "it looks verbose with every area separated when each of it is managed by same person,
better to group by owner".

## What was wrong

- Every area is its own box of three lines. An owner who runs three areas reads "Run by you" three times.
- The People list above says who runs what, and the Areas list says it again.
- Four areas fill a whole screen, so the list has to be scrolled to be read.

## The design

One soft panel, **People**. Inside it one white list, with a hairline between groups. Each group is a person, and
under the name are the areas they run. You come first.

```
People (i)                         [Add a person]
+-----------------------------------------------+
| You                                           |
|   Front desk      Pam                    Edit |
|   HR              Toby                   Edit |
|   IT              Nick                   Edit |
+-----------------------------------------------+
| Priya   Can view HR                    [Edit] |
|   Marketing       Kelly                  Edit |
+-----------------------------------------------+
| Alex    Can view Marketing             [Edit] |
+-----------------------------------------------+
 Add an area
```

What the eye meets first: the names. Second: the areas under each. Third: the agents, in gray.

| Piece | Style |
|---|---|
| Panel | `Panel` from `fieldText.tsx`, title People, one info icon that explains areas and Can view |
| List | `card` fill, `r-lg`, 1 px `line` ring, hairline between groups: the list in `AppConnections.tsx`, moved to one shared style |
| Person | 13.5 px 600 `ink`, 32 px line. Can view follows in `hint`. Edit is a secondary small button. "You" has none |
| Area | One 32 px line, indented 14 px: name 13 px `ink`, agents in `hint`, Edit as a quiet small button |
| Add an area | Quiet small button under the list. Areas fill in by themselves, so few owners need it |

"Run by" and "Runs" are gone: the heading says it.

## States

| State | What the owner sees |
|---|---|
| Loading | Nothing until it is read (a few milliseconds from disk), as today |
| Only you | The "You" group with every area, and Add a person |
| No agents yet | "No agents yet. Areas fill in as you add them." in place of the list |
| You run nothing | "You", then "Others run every area." in `hint` |
| A person with no access left | "No access yet" after the name |
| An area with no agents left | "No agents" where the agents go |
| A new agent for a shared area | One line at the top of the list with Keep as mine and Add, as today |
| Adding or editing | Its form opens in the list on a fill of its own: in place of the line it edits, a new person at the top, a new area at the end. Other Edit and Add buttons go until it closes |
| Save fails | The reason in the form, in `coral-text`. Nothing typed is lost |
| Closing Settings, or going to another section, with a changed form | It asks before what was typed is lost |
| The dialog's own Save with a form open | Saves that form too. If it is refused, nothing is saved and the form says why |

## The owner's way through it

| Step | They do | They should feel | What carries it |
|---|---|---|---|
| 1 | Open People | "I know this": their team is there | Areas already filled in, under You |
| 2 | Add a person | Sure of what they are giving | The plain summary in the form |
| 3 | Save | It worked | The area moves from You to that person's group |
| 4 | Come back in a year | Can check at a glance | One line for each area, no repeats |

## Width, keyboard and screen readers

- Names and agents wrap. The area name takes up to 40% of the line and the agents the rest, so columns line up at any
  width Settings opens at. This is a desktop window: there is no phone layout.
- Each group is a section named by its person. Its areas are a list, so a screen reader says how many there are.
- Every Edit says what it edits ("Edit HR"). Tab goes down the list in reading order.
- After a form closes, focus goes back to the Edit or Add button that opened it, or to Add a person when that line was removed.
- Color carries nothing on its own.

## Decisions

| # | Decision | Who |
|---|---|---|
| 1 | One list grouped by person, no separate Areas panel | Owner, 2026-12-27 (over two lists) |
| 2 | Closing with a changed form asks first; the dialog's Save saves the open form | Taken as recommended under the owner's rule on small choices in reviews |
| 3 | Focus returns to the button that opened the form | The same rule |

## What already exists

`Panel`, `hint`, `PixelButton`, the hairline list in `AppConnections.tsx`, Settings' own unsaved changes question, and the
person and area forms, which keep their fields and words.

## Not in scope

- Dragging an area from one person to another. Editing the person does it, and says what they will be able to do.
- Folding groups. At most a few people and about nine areas fit without it.
- Private areas. They get a mark on this list when they are built.

## Implementation Tasks

- [x] **T1 (P1)**: `PeopleSettings.tsx`: one list grouped by person, "You" first; forms open in place
  - Surfaced by: pass 1 and pass 4 (stacked boxes, the same fact twice)
  - Verify: `test/people-settings.test.cjs`: each area once, under who runs it, and no "Run by"
- [x] **T2 (P2)**: one shared hairline list style, used here and in `AppConnections.tsx`
  - Surfaced by: pass 5
  - Verify: `test/field-style-guard.test.cjs`
- [x] **T3 (P2)**: `SettingsModal.tsx`: Close asks when a People form has changes; Save saves it
  - Surfaced by: pass 2
  - Verify: `test/settings-one-save.test.cjs` (Close and Esc are one handler) and the test page
- [x] **T4 (P2)**: focus returns to the opening button; groups and lists are named
  - Surfaced by: pass 6
  - Verify: the test page, by keyboard

## Approved Mockups

| Screen | Mockup | Direction |
|---|---|---|
| Settings, People | `people-settings-20261227/grouped-a-and-b.png` in the project's gstack designs folder | A, One list (left). Drawn with the app's own styles |

## Design Review Completion Summary

| Pass | Before | After | What moved it |
|---|---|---|---|
| Step 0, first look | 5 | | Works, but reads as a stack of boxes |
| 1. What comes first | 5 | 9 | Grouped by person, each fact once |
| 2. States | 6 | 9 | A changed form is no longer dropped |
| 3. The way through | 7 | 9 | Giving an area shows it moving |
| 4. Generic look | 5 | 9 | Was "app UI made of stacked cards"; now one list |
| 5. Design system | 7 | 9 | Uses the list Connections already has |
| 6. Width and access | 6 | 9 | Focus return, named groups |
| 7. Decisions | | | 3 made, 0 deferred |
| **Overall (lowest pass)** | **5** | **9** | |

The scores are for the design on paper, given before it was built.

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 0 | not run | |
| Outside Review | Codex | Independent 2nd opinion | 0 | skipped (owner rule: Codex only for the adversarial diff pass) | |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 0 | not run | |
| Design Review | `/plan-design-review` | UI/UX gaps | 1 | CLEAR | score: 5/10 to 9/10, 3 decisions |
| DX Review | `/plan-devex-review` | Developer experience gaps | 0 | not run | |

- **OUTSIDE COVERAGE:** none. No outside voice was run.
- **VERDICT:** DESIGN CLEARED. Ready to build; it is one screen, with no change to who may see what.

NO UNRESOLVED DECISIONS
