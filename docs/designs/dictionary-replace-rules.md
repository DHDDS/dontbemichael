# The dictionary: a new rule replaces the old one, and the owner never fixes it by hand

Status: built 2026-12-28, on the owner's "Yes, build it". Not released.

As built: an approved item also keeps `draft`, the draft it came from, so Michael's answer about what a
rule replaces still lands when the owner approved it first. Decisions send `{id, version}` rows, so an
old rule changed since its card was read is left alone. Undo goes by a token, and is refused once
anything the decision changed has moved on. Real model check (claude-sonnet-5-5, 3 runs each,
`test/dictionary-ask-again-eval.test.cjs` cases 10 to 12): he names the replaced rule, names none for a
rule on the same subject, and the look back finds two planted old rules and leaves the rest.

Owner, 2026-12-28, on a card asking them to open Settings and retire four rules one by one: "as
dictionary is an in built feature rather [than] a 3rd party app or service, the suggested manual way of
fixing suggested rules is too much work".

## 1. The real problem

The card is the symptom. The app lets old rules pile up, and stops the team from cleaning them.

| Cause | Proof |
|---|---|
| A new rule never replaces an old one. A reworded rule is a new entry, and both stay in force. | `itemKey` matches a rule by its exact words (`src/shared/ontology.ts`). Reproduced on a temporary dictionary. |
| The owner is told it does. On 2026-12-21 a card said the new rule was "replacing the two older" ones. The owner approved, and the app only added it. | That card, in a real office. |
| The team's request to retire or change a rule is refused. A rule's name is cut at 80 letters and `changeApproved` compares the whole sentence with it. | `NAME_MAX`, `src/shared/ontology.ts:158`; reproduced. 18 refusals in one office, 2026-12-10 to 2026-12-21. 30 of 32 rules in three offices are longer than 80 letters. |
| The refusal then says to use "add", which makes the next duplicate. | `changeApproved`, `src/main/ontology.ts`. |
| The team never sees an entry's id, so it has no other way to point at one. | `renderOntology` prints none; reproduced. |
| Named correctly, it still waits for a second, separate piece of work before the owner is asked. | `proposeChange`, gate 4 (office-ontology.md, section 13.2). |

Found while checking, and part of this plan:

| Also wrong | Proof |
|---|---|
| Past 4,000 letters the team is handed none of the rules, only term names and where to look. One office is at 4,015 and another at 4,640: 0 of 16 and 0 of 13 rules handed out. | `CONTEXT_MAX`, `src/shared/ontology.ts:163`; measured on both files. Old rules use up the space. |
| A changed rule keeps its old words as its name, so Michael's card and the owner's answer name the old rule. | `changeApproved`, `src/main/ontology.ts`; reproduced. |
| A rule the owner chose to keep is asked about again at once. | `decide`, reject of a retirement; reproduced. |
| A retired rule sent again becomes a new candidate. | `add`; reproduced. |

**Cost of doing nothing:** rules that say opposite things stay in force with nothing saying which is newer,
and a growing dictionary quietly stops reaching the team.

## 2. What already exists

- One click Approve and Reject on a dictionary card, also for a change or a retirement (`OntologyCard`).
- A card holding a list of entries, and the one writer (`Ontology.decide`, `retire`).
- History of every retired entry.
- Michael is messaged about each new entry and already writes its short lines, so he can also say what it replaces.
- Several entries retired at once in the Dictionary, after a confirm.

## 3. Decisions

| Row | Owner section | Current | Proposed | Status | Exact approval and scope |
|---|---|---|---|---|---|
| A1 | 0D approach | Old rules stay in force until the owner retires each in the Dictionary | B: a new rule's card shows the old ones it replaces, ticked; one press approves it and retires them. Old rules already there get one cleanup card. | approved | Owner, 2026-12-28: "B. Replace as you approve". Both cards and Undo as drawn, and the fix for refused requests |
| A2 | Section 4 | Past 4,000 letters no rule is handed out | Every approved rule is always handed out; the meanings of terms give way first | approved | Owner, 2026-12-28: "Yes, always" |

Mode: HOLD SCOPE. This repairs an existing feature, so nothing was added beyond A1 and A2.
Not chosen for A1: a cleanup card alone (duplicates keep coming) and a Tidy up tab (the owner has to remember to look).

Approval readiness: PASS (A1, A2: the owner's answers above).

## 4. What the owner sees

Drawing: `dictionary-fix-options.png`, column B, in the project's designs folder `dictionary-fix-20261228`.

**A new rule that replaces old ones.** The card shows the new rule, then "Retired when you approve. Untick one to
keep it." with each old rule ticked. The button says what it does: "Approve and replace 2". With none ticked it is
"Approve".

**Old rules to retire.** One card, whoever found them. Each newer rule is under "You now follow", with the old ones
it replaces below it, ticked. "Retire 4" and "Keep all". Unticked ones are kept.

**After either.** "Approved. 2 old rules retired." with Undo, for 10 seconds on Needs you. In the Dictionary's To
approve it stays until the next decision. Then Michael is told and the card closes.

- Both cards show the approved words in full, not the short lines in the drawing: nobody should retire a rule from
  a summary.
- The newer rule's history says what it replaced, so the old words can still be read.
- To approve in the Dictionary shows the same two layouts.

```
member or Michael sends a new rule
        |
        v
 app keeps a draft --> second piece of work (as today) --> Michael is told, with the
        |                                                  approved rules most like it
        |                                                          |
        |                      Michael: replaces [ids], short lines, then the card
        v                                                          v
 old rule named "retire", with                          card: new rule + old ones ticked
 the newer rule beside it                                          |
        |                                              Approve and replace / Reject
        v                                                          |
 gathered 10 minutes --> one cleanup card --> Retire / Keep all    |
                                   |                               |
                                   +-------> one write <-----------+
                                               |
                             approved, history, "keep both" pairs
                                               |
                              Undo (10 s) or Michael is told
```

## 5. Behavior changes

| # | Who | Today | Proposed | What the owner sees |
|---|---|---|---|---|
| 1 | Michael | Told of a new rule, he writes its short lines and raises the card | He also says which approved rules it replaces, before raising the card | Old rules ticked on the new rule's card |
| 2 | Every member | A request to retire an old rule waits for a second piece of work | Goes to the owner at once when it names the newer approved rule. Any other change or retirement waits as today | One cleanup card |
| 3 | Every member | The full sentence is refused, and the answer says to add a new rule | The full sentence works. If the app can't tell which rule is meant, it lists the closest with their ids, and never says to add | No manual steps |
| 4 | Michael and members | Nothing stops a card that sends the owner to the Dictionary | A change to the dictionary goes to `ontology`, never on a card with steps to do by hand | Only cards with buttons |
| 5 | Michael | Never looks back at old rules | Once per business, the app gives him every approved rule and asks which a newer one replaces | One cleanup card at most, or nothing |
| 6 | Every member | Past 4,000 letters, no rules are handed out | Every rule, always | Rules are followed |
| 7 | Every member | A rule the owner kept, or one that was replaced, can come straight back | The app answers with what the owner decided. The owner's own words can still bring it back | No repeat questions |

Unchanged: the owner approves everything, a new rule still needs two pieces of work, and three single cards a day.

## 6. How it works

**Data** (`private/ontology.json`, all optional, so older files load as they are):

| Field | On | Meaning |
|---|---|---|
| `replaces: string[]` | a draft rule | approved rules it would retire |
| `newer: string` | a retirement draft | the approved rule that replaces it |
| `replacedBy: string` | a history entry | which rule took its place |
| `kept: [{old, newer}]` | the record | pairs the owner chose to keep |
| `cleanup: string[]`, `cleanupAt` | the record | retirements gathered for one card |
| `tidyAskedAt` | the record | the one look back was asked |

**Finding the rule meant**, in order: its id; its full words; its name; words only one approved rule contains.
Letters are compared without case, punctuation or curly quotes (`keyOf` already does this). No single match: the
three closest with their ids.

**Deciding.** `ontology:decide` takes the ticked `replaces`. A new `ontology:cleanup` takes the card's drafts and the
ones to keep. Each is checked against what is approved now and saved in one write. The old rule's `appliesTo` moves to the new
rule, or Company foundations would lose the rules it checks answers against (`rulesFor`).

**Undo.** `ontology:undo` reverses the last decision only while its entries are exactly as that decision left them.
Otherwise it changes nothing and says so. Michael is told only after the 10 seconds.

**A late answer from Michael.** If the owner approves before he says what a rule replaces, those become retirements
with `newer` set, and go on a cleanup card. Nothing is lost.

**What is handed out.** Every rule in full. The 4,000 letter budget then covers terms and relationships only.

**Offices already running.** The look back goes out once the hive runs, to Michael alone, when two or more rules are
approved. If a card with manual dictionary steps is open, he closes it as he raises the new one. No data is changed for
any one business.

## 7. Review

**1 Architecture.** One writer stays (`Ontology`); Michael and the hive messages are reused. No new store, model call or
background job. Rollback: revert; the new fields are ignored by the older version and dropped at its next save.

**2 and 4 What can go wrong**

| Codepath | Failure | What happens | Test | Owner sees |
|---|---|---|---|---|
| decide with replaces | An old rule was changed or retired meanwhile | Skipped; the rest is applied | yes | The true count |
| decide with replaces | An id not on the draft | Refused, nothing saved | yes | "Not saved. Try again." |
| cleanup | The newer rule is gone | That old rule stays | yes | "This changed meanwhile." |
| cleanup | Double click | Second press finds nothing left | yes | One result |
| undo | Something changed since | Refused, nothing saved | yes | "This changed meanwhile." |
| undo | App closed inside 10 seconds | Decision stands; the card has its Tell button, as today | yes | Tell Michael |
| Michael's replaces | Late, wrong id, or a term | Late: cleanup card. Wrong: answered with what is wrong | yes | Nothing, or a cleanup card |
| Michael's replaces | Names the wrong rule | Both texts are on the card, and Undo | no code can | Unticks it |
| look back | Michael never answers | Not repeated; members can still send one | yes | Nothing |
| any save | File can't be read | Nothing saved, as today | exists | "Not saved. Try again." |

Critical gaps: none left in the plan.

**3 Security.** Only the app's own page can decide, clean up or undo (`fromAppPage`), like today. A member can only
propose. A wrong retirement needs the owner's press.

**5 Quality.** One finder for "which rule is meant", used by refine, change, retire and replaces. One layout for old
rules, used by both cards.

**6 Tests.** Unit tests in `test/ontology.test.cjs` for every row above, each cause in section 1 as a failing test first,
and an older file loading unchanged. The size test at `test/ontology.test.cjs:650` changes on purpose: it now checks that every rule is
there and that terms stay in budget. Screen walk in `test/dictionary-screen.electron.test.cjs`: approve and replace, untick,
Undo, Retire, Keep all. The real model eval gets three cases: Michael names the replaced rule; he names none when a rule only
looks alike; the look back finds two planted old rules and leaves a pair that agrees. A green run doesn't prove he
is right in every business, which is why the owner sees both texts.

**7 Performance.** Rules are sent when a member starts and when the dictionary changes, not every turn. 40 rules of
average length are about 5,000 letters.

**8 Knowing it works.** Each cleanup and undo is in the owner's decision log, like `ontology:decide`. Refusals and closest matches are
logged with the reason and never the words.

**9 Rollout.** Ships with the next release, no switch. After updating: the look back is asked once, and a retired rule
is gone from the next member's start.

**10 Later.** Reversible (5 of 5). No debt taken on.

**11 Screens.** Ticks are real checkboxes with labels, reachable by keyboard; nothing is focused for the owner. Long rules
wrap. More than three newer rules on a cleanup card: the rest scroll inside the card, and the button counts them all.

## 8. Not in scope

- Replacing terms or relationships this way. A term already matches by name and can be merged.
- A "Bring back" button after the 10 seconds. The old words stay readable in the newer rule's history and can be added again.
- A Tidy up tab (not chosen).
- The app deciding by itself that two rules clash. Michael judges, the owner decides.

## 9. Implementation Tasks

- [x] **T1 (P1, M)** Find the rule meant, truthful refusals, and the name of a changed rule. `src/main/ontology.ts`. Verify: the five causes fail first, then pass.
- [x] **T2 (P1, M)** `replaces`, `newer`, `kept`, one write, `appliesTo` carried over. `src/shared/ontology.ts`, `src/main/ontology.ts`. Verify: unit tests.
- [x] **T3 (P1, S)** Every rule always handed out. `src/shared/ontology.ts`. Verify: 60 long rules, all present.
- [x] **T4 (P1, M)** Michael's note, the gathered cleanup card, the look back, late answers. `src/main/ontology.ts`. Verify: unit tests.
- [x] **T5 (P1, S)** Instructions and PROTOCOL.md. `src/main/hive.ts`. Verify: instruction tests and the real model eval.
- [x] **T6 (P1, M)** Cleanup, undo and the decision log. `src/main/index.ts`, `src/preload/index.ts`, `src/main/decisions.ts`, `src/main/decisionCards.ts`. Verify: unit tests.
- [x] **T7 (P1, M)** Both cards and Undo, on Needs you and in To approve. `OntologyCard.tsx`, `DictionaryApprove.tsx`, `dictionaryParts.tsx`, `en.json`. Verify: the screen walk, light and dark.
- [x] **T8 (P2, S)** `docs/FEATURES.md`, `office-ontology.md`, `dictionary-screen.md`. Verify: read back.

## 10. Reality check

REALITY: premise-table pass every claim in section 1 was read in code or reproduced, unverified=0 src/main/ontology.ts:478
REALITY: already-done pass no commit on main since the ask fixes this src/shared/ontology.ts:188
REALITY: surface-check pass the three new calls sit beside the existing ontology calls src/main/index.ts:7906
REALITY: binding-decisions pass the owner still approves every entry docs/designs/office-ontology.md:172
REALITY: numbers pass limits read from code, office sizes read from their files src/shared/ontology.ts:158
REALITY: deferred-asks pass nothing the owner asked for is left out docs/designs/dictionary-replace-rules.md:1
REALITY: pr-count pass one change on the running branch docs/designs/dictionary-replace-rules.md:1

## 11. Completion summary

| Item | Result |
|---|---|
| Mode | HOLD SCOPE |
| Decisions | 2 asked, 2 answered |
| Failure rows | 10, critical gaps 0 |
| Outside voice | Skipped: the owner allows Codex for adversarial code review only |
| Unresolved | 0 |

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 1 | CLEAR | mode: HOLD_SCOPE, 0 critical gaps |
| Outside Review | none | Independent 2nd opinion | 0 | skipped | no completed external review |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 0 | not run | none |
| Design Review | `/plan-design-review` | UI/UX gaps | 0 | not run | none |

- **OUTSIDE COVERAGE:** CEO phase skipped, by the owner's standing rule on Codex.
- **VERDICT:** CEO CLEARED. eng review required.

NO UNRESOLVED DECISIONS
