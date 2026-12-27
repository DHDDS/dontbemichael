# After a wide Needs you card, the office takes clicks again

CEO review of the owner's report, 2026-12-26. Mode: hold scope. Status: built 2026-12-26, ships in 0.7.5.

## Original report (owner, verbatim)

"something is happening in my running instance. if i click a link from ask me it is opening the file in the tab as expected. however, i cant click on anything nside the tab, even copy option does not work. i have tried with 2-3 different files. i know it typically works so somehting this time"

## The cause

While something is wide in the center, everything left of the right column (the stage: the office, Tasks, Pulse, file tabs, the message box) is made `inert`, so it takes no click, typing or focus. Two effects in `src/renderer/src/App.tsx` share that one attribute:

```
 377  effect 1  runs when wide or dockWide changes      sets it on or off
 379  effect 2  runs when cardWide changes as well      only ever sets it ON
```

```
 card opens wide      cardWide true    effect 2: inert ON      office dimmed, as designed
 file link clicked    cardWide false   effect 2: does nothing
 (or Back to side,                     effect 1: does not run, wide and dockWide never changed
  Got it, sent)                        inert STAYS ON, dimming gone: looks normal, takes no click
```

It stays on until a person's panel or Michael's chat goes wide and back, or the window loads again. The released app has no Reload in its menu, so there the way out is to quit and reopen.

Why it "typically works": a file opened from a card at the side never sets the flag.

## Proof (the real app, a throwaway office, real mouse events, 2026-12-26)

| Step | Office inert | Copy |
|---|---|---|
| File opened from a card at the side | no | Copied |
| Card opened wide, then the file link in it | yes | the click does not land |
| Same tab, only the `inert` attribute removed | no | Copied |
| Card opened wide, then Back to the side, no file at all | yes | the office is stuck |
| Card opened wide, then Tasks in the top bar | yes | the board is stuck |
| The window reloaded | no | works |

## Who has it

It came with wide Needs you cards (`40fab9caea`, 2026-12-20) and is in every release since 0.6.9. Any owner who opens an email or WhatsApp draft, a Work style update or a Report card wide gets it. It has nothing to do with the EU share box. No issue on GitHub names it.

## The plan

1. **One effect decides, from all three** (`src/renderer/src/App.tsx`). Replace both effects with
   `useEffect(() => { stageRef.current?.toggleAttribute('inert', wide || dockWide || cardWide); }, [wide, dockWide, cardWide]);`
   The flag is then always what the screen shows. Nothing else about wide cards changes.
2. **A test that would have caught it** (`test/wide-card.test.cjs`). Today's test at line 127 asks for the faulty line as written, so it passed with the bug. It becomes:
   - the exact effect of step 1, expression and list of three, and it is the only place in `App.tsx` that sets `inert` on the stage;
   - no `inert` effect in `App.tsx` sets a fixed `true`, and each one lists every value it reads. This holds the launch lock effects to the same shape; when the lock itself lets go is not part of this.
   `test/wide-panel.test.cjs:155` pins the old expression and is updated to the new one. Both updated tests fail on today's code.
3. **CHANGELOG**, under Unreleased, Fixed: "After a wide Needs you card, the office works again. Opening a file from a wide card, or sending the card back to the side, could leave the file, Tasks and the office taking no clicks until the app was reopened."
4. **Check in the real app** with the scripts from the reproduction: each row of the table above, plus Esc, Got it, closing the file (the card comes back wide and the office is out of reach again, as designed), and Michael's wide chat and a wide panel opened and closed.

Considered: `inert` as a prop on the stage's `div` instead of an effect. Equally right, but FileTabView's focus timing and three tests are written around the effect, so it is a larger change for the same result.

## Decisions

| ID and owner | Contract and evidence | Current | Proposed | Status | Exact approval and scope |
|---|---|---|---|---|---|
| W1 (review) | The stage is inert only while something is wide (DESIGN.md 7.6, needs-you-card-wide.md) | Two effects, one never clears | One effect from all three | approved mechanic | Owner's standing rule, 2026-10-27: small mechanics follow the recommendation |
| W2 (review) | Review mode | none | Hold scope | approved mechanic | Same rule; a one cause bug fix |
| W3 (owner) | When it ships | Unreleased work is the EU share box, which waits for the website's privacy words | Released together with the EU share box | approved | Owner, 2026-12-26: "all will go toghether" |

## The eleven sections

1. **Architecture.** One flag, one writer, three inputs. No new part. Undo is one revert.
2. **Errors.** The failure was silent: no error, no log, the screen looks normal. After the fix there is no state in which the flag and the screen disagree.
3. **Security.** Nothing changes. The office is still out of reach while a card is wide.
4. **Interactions.** Every way a wide card leaves (file link, Back to the side, the indigo row, Esc, the strip, Got it, sent, taken back, a person's panel, another view) ends in `cardWide` false, so one rule covers them all. Closing the last file sets it true again.
5. **Code quality.** Fewer lines than today.
6. **Tests.** Step 2. The renderer has no DOM harness, so the test reads the source, and step 4 is the behavior check.
7. **Performance.** None.
8. **Observability.** No report field: a stuck flag has no moment at which the app could notice it, and the cause is gone.
9. **Rollout.** No data, no setting. An owner who is stuck is freed by the update's own restart.
10. **Long term.** The guard in step 2 also catches the same shape in the other `inert` effects.
11. **Design.** No visible change.

## NOT in scope

- Moving the focus to the file's title when it was opened from a wide card, as Michael's wide chat does. A nicety, not this bug.
- A DOM test harness for the renderer. Worth its own decision; this fix does not need it.

## Reality rows

REALITY: premise-table pass 6 claims, unverified=0 src/renderer/src/App.tsx:377
REALITY: already-done pass no later change to these lines on main or the running branch src/renderer/src/App.tsx:379
REALITY: surface-check pass toggleAttribute and inert are already used src/renderer/src/App.tsx:386
REALITY: binding-decisions pass D1 of wide cards, the office out of reach while wide, is kept docs/designs/needs-you-card-wide.md:38
REALITY: numbers pass first release found from the tags that contain the commit src/renderer/src/App.tsx:379
REALITY: deferred-asks pass no linked issue src/renderer/src/App.tsx:379
REALITY: pr-count pass one PR CHANGELOG.md:10

## Implementation Tasks

- [x] T1: one effect for the stage's `inert` (App.tsx), S
- [x] T2: the updated pins in wide-card and wide-panel, seen failing before T1 and passing after, S
- [x] T3: CHANGELOG line, S
- [x] T4: the real app check, S

## Built and checked (2026-12-26)

Both updated tests failed on the old code and pass on the new. In the real app, with real clicks: a file from a wide card copies; Tasks, Back to the side, Esc and Got it each give the office back; closing the file brings the card back wide with the office out of reach, as designed; a person's panel wide and back works as before. Not tried live: Michael's wide chat (the throwaway office has no Claude sign in); it is the `dockWide` part of the same effect, unchanged.

## Outside voice (DeepSeek V4 Pro through Codex, 2026-12-26)

Four findings (1 medium, 3 low), all taken: pin the exact effect, since counting writers would miss an early return; and three claims in this plan made exact. It found no second cause and no case the one effect misses.

### Completion Summary

Mode: hold scope. Sections 1 to 11 reviewed, 1 cause, 0 critical gaps left in the plan. Reality rows 7 of 7, unverified 0. Scope proposals: none. Outside review: completed, 4 findings, 4 resolved.

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 1 | CLEAR | mode: HOLD_SCOPE, 0 critical gaps |
| Outside Review | Codex, DeepSeek V4 Pro | Independent 2nd opinion | 1 | completed | 4 findings; 4 resolved; 0 unresolved |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 0 | not run | none |
| Design Review | `/plan-design-review` | UI/UX gaps | 0 | not run | none |

- **OUTSIDE COVERAGE:** Codex with DeepSeek V4 Pro, plan review, completed once.
- **CROSS-MODEL:** Claude and DeepSeek agree on the cause and on the one effect.
- **VERDICT:** CEO CLEARED. eng review required by gstack before shipping; for a one line fix its questions (architecture, tests) are answered above.

NO UNRESOLVED DECISIONS
