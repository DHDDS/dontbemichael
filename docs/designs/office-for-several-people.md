# An office for several people

Status: research and options (2026-12-24, revised 2026-12-27). The first piece of step 1 is built and hidden in
releases (see step 1). The owner's direction so far is below;
the open decisions are near the end.

The ask (owner, 2026-12-24): the app is made for one person who installs, runs and manages it. Explore how it could
work for a business with several employees, technically and functionally, with at most one person per job function and
no hierarchies.

**The owner's direction so far (2026-12-24):**

- No cards sent to staff by email. Each person wants full control of their job function: a marketing head plans
  campaigns, tracks leads and plans social content. They don't just approve what an agent sends them.
- No copies. A set of agents and a Michael for each person would waste tokens and computer resources. There is one
  Michael and one team, shared by everyone.

How to read the evidence:

- **Checked**: a primary source, read and cross checked on 2026-12-24.
- **Read once**: found in a source on 2026-12-24, not cross checked.
- **Judgement**: my reading of the code and the evidence. No source proves it.

## Short answer

1. **One office, one Michael, one team, several people.** Adding a person adds no agent. Marketing is still one
   marketing agent, and finance is still one finance agent.
2. **Each person runs their own area.** An area is a job function: the agents that already do that job, with their
   files, mailboxes, connections, schedules and a spending limit. It is a label on the one team, not a second team.
3. **Everyone talks to the same Michael.** The app tells him who is asking, and the app, not Michael, decides what that
   person may see and approve.
4. **Payroll and HR can be marked private.** Michael then passes that work along without reading it.
5. **The office runs on one computer and people connect to it.** Their app is a window into the office. The agents, files,
   knowledge and passwords stay on the office computer. If it is closed, the office stops for everyone.
6. **Claude sign in is the first gate.** The owner's personal plan can't cover other people. A business API key is the
   clear route, but it costs by use and switches off Claude's own connectors.

## What ties the app to one person today

| Today | Where | What it means for several people |
|---|---|---|
| The app's own window is the only trusted controller | `fromAppPage`, `src/main/index.ts:8001`; about 280 calls in `src/preload/index.ts`, used by 109 screen files | No small switch opens it to a second person. They need a new door, and each call it lets through needs its own check |
| Every answer is "the owner" | `ownerSaid` in `src/main/hive.ts:1049`; `closedBy: 'owner'`; `by: 'owner'` in `src/main/foundations.ts` | Nothing records which person decided. The owner's word also outranks every other source |
| Internal servers listen on this computer only | `src/main/integrationBroker.ts:185`, `src/main/telemetry.ts:168` | Right as it is. These must never be the door for other people |
| Passwords are locked to this computer | `src/main/integrations.ts` (`safeStorage`) | The office can't be copied to a server as files. Backup and restore already moves it |
| One running copy of the app | `src/main/index.ts:3708` | Fine for one shared office |
| The office works only while the computer is awake | `syncKeepAwake`, `src/main/index.ts` | Colleagues are stuck when the owner's laptop is closed |
| There is one Michael | `godId` or `isGod` on 344 lines of `src/main`, and in 82 files of `src` | Stays as it is. What changes is that he learns who is asking |
| One task board for everyone | `tasks.json` in the shared hive folder, written by Michael alone | Stays one board. The app shows each person their area's cards. A private area's cards hold only a title and status there |
| Michael can read every member's folder | `folderPolicy`, `src/shared/folderAccess.ts` | He loses that for private areas only |

Already in place and useful:

- Needs you cards can be shown by department (finance, IT and so on).
- Michael already routes all work, so people don't have to coordinate with each other.
- Members are already walled off from each other's folders by the operating system on a Mac and Linux. A private area
  puts Michael outside the same wall.
- Each member already has its own schedules, connections, model and Work style. An area is a group of them.
- Mailboxes already belong to jobs (support@, sales@), not to people.
- Emails wait for approval, and exactly what was approved is what goes out.
- The app keeps its own record of real answers where team members can't write.

**A trap:** `departmentOf` (`src/shared/officeRoles.ts`) guesses a department from words in the role. That is fine for
colours and filters. It must not decide who may see payroll. It can fill in an area nobody else can see yet; after
that, the owner says yes to each agent that joins it.

**Windows can't hold the wall today.** Claude Code's sandbox runs only on macOS, Linux and WSL2
([sandboxing](https://code.claude.com/docs/en/sandboxing), read once). On Windows the app refuses a command that names
another member's folder, but that check reads the words of the command and can be walked around
(`windowsShellWallDecision`, `src/shared/folderAccess.ts`). So the computer that holds a shared office must be a Mac or
Linux. Staff can join from Windows.

## Claude's rules decide who pays and how

| Question | What the rules say | Evidence |
|---|---|---|
| Can staff share the owner's Pro or Max plan? | "You also may not make your Account available to anyone else." No exception for coworkers is stated | Checked: [Consumer Terms](https://www.anthropic.com/legal/consumer-terms), effective 2025-10-08 |
| Does running a function through the owner's plan count? | Giving agents work is using the account, so the row above applies | Judgement, and a safe one |
| Can a business use one API key for its own staff? | Its own "authorized users" are allowed, if the key's owner is billed and nothing is resold. Staff on one shared computer are not mentioned | Checked: [Claude Code legal page](https://code.claude.com/docs/en/legal-and-compliance) |
| Can one Team seat run the whole office? | No. Each seat is for one named person, and work may not be routed through another person's account | Checked: [Team seats](https://support.claude.com/en/articles/12004354) |
| What does Team cost? | 2 to 150 people. Standard $25 a month per person ($20 on annual billing), Premium $125 ($100). Claude Code is included | Checked: [Team plan](https://support.claude.com/en/articles/9266767-what-is-the-team-plan) |
| Could we host it and pay for Claude ourselves? | Not without an agreement with Anthropic. A maker may not pay for, resell or sit between customers and their Claude use | Checked: same legal page |

**What an API key takes away.** Claude's own connectors (Gmail, Drive, HubSpot, QuickBooks and others) load only with a
Claude subscription sign in, not with an API key ([docs](https://code.claude.com/docs/en/mcp), read once from a summary
of the page). A marketing head would lose the easiest route to those tools. The app's own connections keep working.

| Whose Claude runs the office | Claude's connectors | Bill | Allowed? |
|---|---|---|---|
| The owner's Pro or Max plan | Yes | Flat | No, once other people give it work |
| **One business API key** | No | By use | Yes, for the business's own staff |
| Each person's own Team seat runs their area's agents | Yes | Flat per person | **Unknown.** One Michael works for everyone, so his seat would be doing other people's work |

One shared Michael makes the third row harder to allow than it would be with separate offices. It is still worth asking,
because the difference in cost is large.

**Cost warning.** The one office we measured used about $436 of Claude in a week at API prices, or about $1,890 a month,
with 11 members, Michael included ([team performance](team-performance.md), 2026-10-15, one office only). On a flat plan the owner doesn't
pay that. On an API key they would. A smaller team costs less, and Pulse shows each office its own figure.

**Why no Michael each.** In that same week Michael alone was $58, or 13% of the office. A Michael for each of four people
could add around $250 a month per extra person at API prices if each worked as hard, before copying a single agent.

**Today's app is worth asking about too.** The legal page puts conditions on products that "preinstall or run" Claude
Code. We start the owner's own unmodified copy with the owner's own sign in, which looks allowed, but the page doesn't
describe that case directly.

## The options

| | A. One shared office and team | B. An office each | C. Always on computer | D. Our cloud service |
|---|---|---|---|---|
| **How it feels** | Everyone opens the app and sees their own area | Everyone runs their own separate app | As A, but never asleep | Sign up on a website |
| **Control over the function** | Full, inside limits the owner sets | Full, with no limits | As A | Full |
| **Michaels and agents** | One Michael, each agent once | A Michael each, and shared jobs copied | As A | One Michael, each agent once |
| **Work between functions** | Michael hands it over, as today | By hand | As A | Michael hands it over |
| **What the owner sees** | Everything | Nothing | Everything | Everything |
| **Works when a laptop is closed** | Only the one holding the office matters | That person's function stops | Yes | Yes |
| **Privacy between staff** | Good for private areas. Elsewhere Michael knows everyone's work | Strongest | As A | We would hold everyone's mail |
| **Claude's rules** | Business API key | Simplest: each uses their own plan | As A | Blocked without an agreement if we pay |
| **Work for us** | Large | Very large to link | Small after A | Largest, never ends |
| **Verdict** | **The goal** | No | **Follows from A** | No |

The control, privacy, effort and verdict rows are judgement.

### Why not B, an office each

- **It copies everything.** Every office has its own Michael and its own copies of jobs like admin and support, each
  using tokens and memory on a computer.
- **Functions hand work to each other.** A lead goes from marketing to sales, a signed deal to finance.
- **The owner loses sight of the business**, and prices, rules and the customer list are kept several times.
- **Linking offices is the hard way.** In a benchmark built to cause clashes, 44% of runs went wrong when two AI agents
  worked on the same shared records with no control ([paper](https://arxiv.org/abs/2606.15376), read once). SQLite's own
  guidance is to keep the database on one computer and have others ask it
  ([SQLite](https://sqlite.org/useovernet.html), read once). That is option A.

### Why not D, a cloud service

It ends "everything runs on your computer", makes us the holder of customers' mail and money records, and adds a
running bill to a free product. Paying for customers' Claude use would also need an agreement with Anthropic.

### What others do

- **Paperclip**, the closest open source product, went the same way as A and C: one host, a local mode with no sign
  in, and a signed in mode with invites, roles and a responsible person on each piece of work
  ([README](https://raw.githubusercontent.com/paperclipai/paperclip/master/README.md), checked).
- **OpenClaw** says a shared host is for people who trust each other, and that its roles "are guardrails, not
  isolation" ([trust model](https://docs.openclaw.ai/gateway/security/trust-model), checked).
- **Claude's own Remote Control** doesn't solve this. It is tied to the account holder's own sign in and doesn't work
  with API keys ([docs](https://code.claude.com/docs/en/remote-control), read once).

## How it would work for the people

### The model

- **One owner.** Keeps everything they have today, and sets up the areas.
- **One Michael and one team.** Every agent exists once. Two people who need the same job done share the agent.
- **An area** is one job function. The owner names it, picks its person and puts existing agents in it. Each agent is in
  exactly one area. Shared jobs, such as admin and Research, stay with the owner and anyone can ask for them.
- **One person per area.** In a business of three, one person may run several areas.
- **An area with no person is the owner's.** An office with one person changes in no way.
- "People" are humans; "team members" stay the AI agents.

### A day for the marketing head

| They want to | How it works in their area | Today's app |
|---|---|---|
| Plan a campaign | Tell Michael the goal. The marketing agent drafts the plan and the emails, they edit and approve | Works, as files and cards |
| Plan social content | A month of posts, drafted, moved around and approved | Files only. No calendar, and no ready made connection that posts to Instagram, Facebook or LinkedIn |
| Track leads | Every lead with its source, stage and next step | HubSpot connects. Without it, a file. No leads screen |
| Set a routine | "Every Monday, show me last week's leads" on their own schedules | Works |
| Change how the agent works | Edit its job and Work style | Works, for the owner |
| Add help | Hire another agent for a job nobody does yet, within their spending limit | Works, for the owner |
| Connect a tool | Add their own Mailchimp or ad account, seen only by their area | The marketing job lists Mailchimp and Instagram, but the app has no ready made connection for either. A custom one is possible, which is not a job for a marketing head |

**So people and areas are only half the answer.** Full control of marketing also needs a content calendar, a leads list
and real marketing connections. The same will be true of each function. The people asking for this
should say which come first.

### Who decides what

| | Owner | Person, in their own area |
|---|---|---|
| Talk to Michael, give work, set priorities | Everywhere | Yes |
| Approve emails, posts and campaigns | Can step in | Yes, alone |
| Hire, edit or remove agents | Everywhere | Yes, within the spending limit |
| Schedules, Work styles, files | Everywhere | Yes |
| Mailboxes and tools only their area uses | Everywhere | Yes |
| Spending | Sets each area's limit | Yes, up to the limit |
| Paying someone, or changing where money goes | Yes | Needs the owner as well |
| Company profile, company rules, prices | Yes | Can suggest |
| Another area's work, files and cards | Yes | No, but can ask that area for something. Can read its cards and files if the owner gives Can view |
| Invite people, make areas, set limits | Yes | No |

### How the owner picks what a person can access

The owner picks agents, not permissions. To give work to a project manager, the owner:

1. Adds the person and names their area, such as Projects.
2. Checks its agents, filled in from their departments. Each agent brings its own files, mailboxes, connections, schedules
   and cards.
3. Sets the spending limit, and marks the area private if needed.

The app shows the result in plain words before the owner confirms: what this person can open, approve and spend. The
office computer checks every request against it and refuses the rest. The owner can change it at any time.

### Can view: people whose job crosses areas

Each agent is in one area, so a project manager with only their own area couldn't follow marketing's or finance's work.
So the owner can also tick other areas a person **can view** (owner, 2026-12-27: this includes reading files).

| In an area they can view | |
|---|---|
| Task cards and their status | Yes |
| Files and drafts | Yes, read only, inside the app |
| Downloading a file | No |
| Mailboxes | No. They hold other people's private messages |
| Agents' own notes | No |
| Approving, changing or giving work | No. They see that a card is waiting, and for whom |
| A private area | Can't be picked. Nothing shows, not even titles |

- **The owner is told what they are sharing.** Files say more than cards: customer names, prices, bank details. Ticking an
  area says it plainly: "Alex will be able to read every file in Finance, including invoices and contracts."
- **No download only prevents accidental copies.** Anyone who can read a file can photograph the screen.
- **Someone with Can view and no area of their own can't message Michael.** Asking him for something is giving work, and
  he could tell them about areas they weren't given. This suits a business partner or an investor who follows progress.
- **Someone with their own area can message him**, about that area's work. The app tells him which areas they can view, but
  that is an instruction he could get wrong, not a lock. What must stay hidden belongs in a private area.
- **Can view doesn't make a deputy.** For that, the owner puts the agents in the person's own area.

### One Michael, several people

- **Each person has their own conversation with him.** They see their own questions and answers, not anyone else's.
- **He knows who is asking.** The app marks each message with the person and their area. Work from marketing goes to the
  marketing agent, as it does now.
- **Handing over between areas is what he already does.** Marketing says three leads are ready; Michael gives them to the
  sales agent. If that needs a person, the sales head gets the card, not the owner.
- **Clashes go to the owner.** If marketing and sales ask for opposite things, Michael doesn't pick a winner.
- **Much of the control needs no Michael.** Opening files, approving, editing an agent and changing a schedule are screens
  in the app. They cost no tokens and don't wait for him.

**The price of one Michael is a queue.** He handles one turn at a time, so several people asking at once wait for each
other. He mostly hands work on, so the waits should be short, but this is not measured. If it becomes a problem, simple
requests with one clear agent could go straight to that agent, chosen by the app. That is still not a second Michael.

### Keeping payroll private with one Michael

Telling Michael not to repeat payroll is a request, not a lock. So the owner can mark an area **private**. Then:

- Michael can't open that area's folder.
- The board shows him a title and a status, such as "Payroll for December, waiting on Sam", with no figures.
- The agent's answer goes to the area's person through the app, not through Michael.

He still routes the work, but the details stay out of what he reads, so he can't pass them on and spends no tokens on
them. **One gap:** he does know whatever a person types to him. So a message about a private area needs to go from the
app straight to that area's agent, and the message box should say so.

Areas that aren't private stay as today: Michael reads that work. He is told who may know what, but could still mention
marketing's plans to sales by mistake. In a small
business that is usually what people want, and it should be said plainly when someone joins. So should this: whoever
controls the office computer can reach everything on it.

### Rules worth having from the start (judgement)

- **Payments need two people.** Auditors' guidance is that nobody should start and approve the same payment, and that a
  one person accounting department needs someone else to oversee it
  ([Washington State Auditor](https://cms.lla.la.gov/assets/documents/Segregation-of-Duties-Handbook-WA.pdf), read once).
- **Nothing is approved by silence.** A card nobody answers goes to the owner after a time the owner sets. The owner can
  mark someone as away.
- **Every decision has a name on it.** Who, when and what they saw, kept where no agent can write.
- **A person's word counts in their own area.** Only the owner can change a company rule.
- **Leaving is one click.** Their access ends, their area goes back to the owner, and the app lists the tools and
  mailboxes they connected so the passwords can be changed.
- **Connect job mailboxes, not personal ones.** New York, Connecticut and Delaware require notice when an employer
  monitors staff email
  ([2022 article](https://gibsondunn.com/wp-content/uploads/2022/05/Mufson-Brilliant-Complying-With-Electronic-Monitoring-Laws-In-NY-And-Beyond-Law360-05-19-2022-1.pdf),
  read once). UK guidance asks for a written risk assessment before monitoring messages
  ([ICO](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/employment/monitoring-workers/data-protection-and-monitoring-workers/),
  search summary only). EU rules were not researched. This needs a lawyer.

## How it works across computers

Nothing in this section is built, except where it says "today". The examples use Priya, who runs marketing, and Sam, who
runs finance.

```
 Priya's laptop (marketing) ──┐
                              ├──►  Office computer: Michael, the agents,
 Sam's laptop (finance) ──────┘     files, knowledge, mailboxes, Claude sign in
```

### What the office computer needs

It can be the owner's own computer, as long as:

1. **It is a Mac or Linux.** Windows can't hold the wall between areas yet (above). Staff can use either.
2. **It is on, awake and online.** Closing a laptop's lid usually puts it to sleep, even with the app open.
3. **Claude is paid for in a way that covers everyone.** Not the owner's Pro or Max plan (above).

When it is off, staff can't work and **the agents stop too**: no email is answered and no schedule runs. A business can
start on the owner's laptop and move to a spare Mac that stays on (step 4). The owner then connects as everyone else does.

One computer holds everything, so backups matter more. The app's backup already covers files, memory, knowledge and
passwords.

### Joining, once per person

1. The owner adds Priya, gives her the marketing area, and the app makes an invite code.
2. She installs the same app, chooses **Join an office** and pastes the code.
3. The owner confirms her on their own screen. From then on her app opens straight into marketing.

To end it, the owner removes the person and their access stops.

### What the app window is

It is the same app with the same screens, but its engine is off. On the office computer the app shows the office and runs
it. On Priya's laptop it only shows it. This is not screen sharing: each person has their own window.

| | Office computer | Priya's laptop |
|---|---|---|
| Screens | Every area | Marketing only |
| Michael and the agents | Run here | Don't run |
| Claude sign in | Yes | Not needed |
| Files, knowledge, passwords | Kept here | Not kept |
| What is stored | Everything | Her key for this office, and any file she chose to download |
| If it is closed | The office stops for everyone | Only her window closes. The agents keep working |

When she clicks Approve:

1. Her app sends "Priya approves this campaign" to the office computer.
2. The office computer checks that she is Priya and that the campaign is in her area.
3. It records her decision, and the agent sends the campaign from there.
4. Her screen updates.

There is no phone access at first. A web page for phones could come later.

### How the two computers talk

Her app opens one private, encrypted connection and keeps it open while she works. Everything goes through it, both ways.

**Pairing.** The invite code tells her app which office to look for and how to recognise it. It works once and then
expires. Her app makes its own secret key, which never leaves her laptop. Once the owner confirms her, the office
computer remembers her key, so no password is needed.

**Finding each other.**

```
 Same network:   Priya's app ◄──────────────────► Office computer

 From home:      Priya's app ◄───── direct ─────► Office computer
                       │    if that is blocked:       │
                       └──────► relay server ◄────────┘
                             (passes sealed data)
```

Both computers reach outward to connect, so nobody changes router settings. A relay can't read what it passes, but it can
see that the two computers are connected, and when.

**What travels.**

| Direction | Examples |
|---|---|
| Priya to the office | "Show my cards", "approve this campaign", a message to Michael, an attached file |
| The office to Priya | Her cards, Michael's reply, a draft to view, "a new card just arrived" |

The office computer sends changes as they happen, checks every request against the person and their area, and refuses
anything not on the allowed list.

**When the connection drops.** The agents keep working. Her app says it is disconnected, reconnects by itself and catches
up. She can't approve anything while offline, so she never acts on something out of date.

### Where data lives and who sees it

One copy of everything, on the office computer. The first three columns are how the app works today; the last is the plan,
for someone who runs marketing and has no Can view on other areas.

| Data | Where it lives | Which agents read it | What Priya would see |
|---|---|---|---|
| Working files: drafts, plans, reports | The business folder, with a folder for each agent | That agent, and Michael unless the area is private | Her area's folders |
| Agent memory | Each agent's own notes in the office folder | Only that agent, not even Michael | Her agents' Memory tab |
| Company knowledge: policies, prices, documents | One store in the app's data folder | Every agent | All of it. She can suggest changes |
| Company foundations and dictionary | The office's own records | Every agent. Each gets the foundations for its job | Can read. The owner approves changes |
| Task board | One file in the office folder | Every agent | Her area's cards |
| Approvals and history | The app's database and private folder | No agent directly | Her own decisions |
| Passwords and keys | Locked to the office computer | No agent directly | Never shown |

("Unless the area is private" is also part of the plan.)

- **Company knowledge is for everyone.** Every agent can search it, so payroll and HR documents stay in the private
  area's folder. The app should warn before one is added.
- **Private cards need their details kept elsewhere**, because every agent can read the board file.
- **View and edit inside the app.** Opening a file in Word would leave a copy on a staff laptop, so downloading is a
  deliberate choice, not what happens on a click. It is offered only in a person's own area, not in one they can view.
- **Some data lives elsewhere.** HubSpot records and mailboxes stay with those services. What an agent reads to do its
  work also goes to Claude, as today.

### How agents search

They never search across computers. Every agent runs on the office computer, next to the files.

| Looking for | How, as today |
|---|---|
| Company knowledge | Searches the shared store, by words and by meaning |
| Its own work | Its own folder and notes |
| Another agent's work | Asks that agent. It can't open their folder |
| HubSpot, a mailbox, Google Drive | Asks the service, through the office's connection |
| The web | Only the Research agent goes there |

**Files on a staff laptop are invisible to the agents** until the person hands them over:

- **For one job:** attach the file to a message. It is copied to the office computer for that agent.
- **For everyone:** suggest it for company knowledge. Once the owner approves, every agent can search it.

Letting agents search staff laptops would need software running on each one, would fail whenever a laptop is closed, and
would expose personal files. A team that already shares files in Google Drive can leave them there.

## The steps

### Step 0. Two questions first

- **Anthropic.** Send the question at the end of this page. The answer decides the cost, and which connections work.
- **The people asking for this.** Talk to three to five of them: what each function head does every day, which screens
  they need first, and what they pay for Claude now. No source I found measures demand for several staff sharing one AI
  office. Under 20% of US firms with four or fewer staff reported using AI
  ([Census](https://census.gov/library/stories/2026/05/ai-use-businesses.html), May 2026, read once).

### Step 1. People and areas in the one office

- People, areas made from the agents already there, Can view, private areas, a spending limit for each area, and a name on every
  decision.
- Still one computer. The owner can use it alone first: open the marketing area and see it as its person would.
- An office with one person sees nothing new.

This comes before joining from another computer, because who may see what must be proven before a second person is let in.

**Built so far (2026-12-27):** people, areas and Can view, in Settings, People. ([The screen's design](people-settings.md).) Areas come filled in from
the departments the app already shows (owner, 2026-12-27), so the owner only adds people. A department is a guess from
words, so it fills only areas nobody else can see; once someone runs or views an area, the owner says yes to each new
agent. Shown in a dev run only (`SHOW_PEOPLE`,
`src/shared/buildFeatures.ts`). `personMay` in `src/shared/officePeople.ts` is the one place that decides who may do what, and
answers no unless a rule says yes. The record is `private/people.json`, which no agent can open. Deleting an agent takes
it out of its area, so a later hire with the same id isn't shared by accident. Nothing asks these rules yet, since nobody
else can connect, and no agent behaves differently.

**Still to build in step 1:** private areas, the name on every decision, and the spending limit. The app's own budgets
were removed in 0.7.0, so a limit for each area would be new, not a setting to reuse. Each of the three changes how the
office works and is the owner's decision first.

### Step 2. The first function done properly

Build what the marketing head is missing: a content calendar, a leads list, and one or two real marketing connections.
The owner of a one person business gains from this too, so it is worth building even if few businesses add people.

### Step 3. People join from their own computers

[How it works across computers](#how-it-works-across-computers) describes what people get. In this order:

1. **A short test of the connection** between two computers on different networks, before the rest is planned in detail.
2. **The same office network:** pairing, the window, and a check on every request.
3. **From outside the office**, after the security review below.

This is the largest piece of the work: about 280 calls link the app's screens to its engine today,
and a person running an area needs a large share of them. Each one needs its own check.

I prefer the app over a web page. It reuses the screens and avoids a known way in: in OpenClaw one click on a bad link
let a web control page hand an attacker the keys
([CVE-2026-25253](https://www.wiz.io/vulnerability-database/cve/cve-2026-25253), read once).

Ways to connect from outside the office:

| | Cost | For a nontechnical owner | Evidence |
|---|---|---|---|
| Tailscale | $8 a month per person. The free plan is for non commercial use only | Another account and app for each person | Read once: [pricing](https://tailscale.com/pricing/) |
| Cloudflare Tunnel with Access | Free up to 50 people. Can sign people in with an emailed code | Hard to set up; probably needs a web address of their own | Read once: [plans](https://www.cloudflare.com/plans/zero-trust-services/), [codes](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/) |
| Built into the app, encrypted end to end (for example iroh) | Free shared relays with limits; paid or our own for real use | Easiest: just the invite code | Search summary only: [iroh](https://docs.rs/crate/iroh/1.6.0). Whether it works well inside our app is not proven |

The built in connection is the one to try first, and Tailscale is the fallback. If we use a relay for real work, someone
has to run or pay for it. It would be the one part that isn't on the customer's computers.

**Security bar for this step.** Exposed agent servers were attacked in 2026:

- Paperclip had a top severity flaw where a self registered account could run commands on the host
  ([SecurityWeek](https://www.securityweek.com/critical-paperclip-flaw-allowed-admin-access-code-execution/)), and it is
  listed as exploited ([CIRCL](https://vulnerability.circl.lu/vuln/CVE-2026-41679); search summary only).
- OpenClaw trusted any request that seemed to come from its own computer, so requests through a tunnel skipped the
  password ([advisory](https://github.com/advisories/GHSA-xc7w-v5x6-cc87), read once).

So: a separate door where only listed actions pass, no self sign up, no typing into terminals or running commands
through it (people write to Michael in the message box), no trust because a request looks local, and an outside
security review before release.

### Step 4. An office that never sleeps (option C)

Several people depending on one laptop makes this matter sooner. Install the office on a spare Mac that stays on, move
it there with Backup and restore, and the owner joins like everyone else. A version for rented servers can wait until
someone asks.

## Behavior changes this would bring

| Rule today | Proposed | Who | What people see |
|---|---|---|---|
| Only the owner talks to the office, through Michael | Each person does, in their own conversation. He is told who is asking | Michael | Their own chat with the same Michael |
| Michael reads all the team's work | All but private areas, where he sees a title and a status | Michael | A "Private" mark on the area |
| Everything goes through Michael | In a private area the person's messages and the agent's answers pass through the app instead | Agents in private areas | The answer comes from the finance agent |
| Michael answers anyone who writes to him with what he knows | He is told which areas the person runs and can view, and keeps to those | Michael | "That belongs to finance. Shall I ask them?" |
| Every agent can read every card on the board | A private area's cards show only a title and a status there | Every agent | The full card, for the area's person and the owner |
| Every card waits for the owner | A card waits for the person whose area it is in, else the owner | Michael, the app | The owner's board gets shorter; a line says who has what |
| Emails, posts and campaigns need the owner | They need the area's person. The owner can step in | Every agent | "Approved by Priya, marketing" |
| A member asks any teammate for a fact | As today, except that private areas answer only what their person allows | Every agent | A card to the finance person when someone asks for a private fact |
| Only the owner hires, connects and schedules | The person does, inside their area and limit | The app | The same screens, showing one area |
| "The owner said so" outranks every source | The owner still does. A person's word counts only in their area | Every agent | The person's name on a decision |
| All spending comes to the owner | Up to the area's limit the person decides. Payments need both | Agents that spend | Two names on a payment card |

## Decisions for the owner

Settled: no cards by email, full control of each function, one Michael and one team with no copies, and Can view
includes reading files.

| # | Decision | I recommend |
|---|---|---|
| 1 | Can an area be private, so Michael passes its work along without reading it? | Yes, for payroll and HR |
| 2 | Can a person hire, connect tools and set schedules in their area without the owner? | Yes, within a spending limit |
| 3 | Can a person publish and send campaigns alone? | Yes. The owner sees it afterwards |
| 4 | Do payments always need the owner as well? | Yes |
| 5 | Which function first? | Marketing |
| 6 | Do files open inside the app, with downloading as a separate choice? | Yes |

## Still unknown

- Whether people's own Team seats could run the office, with one Michael working for all of them.
- Whether the built in connection works well inside our app, and what a relay would cost.
- How long people wait when several ask Michael at once.
- What the office costs a month on an API key, for a business smaller than the one measured.
- Which screens each function needs beyond files and cards.
- How well the wall around a private area holds. It needs testing by someone trying to get through it.
- Employee privacy rules in the EU, and current US state rules. My US source is from 2022.

## Question to send to Anthropic

> We make a free, open source desktop app. It starts the user's own unmodified copy of Claude Code, signed in by the
> user, to run several agents for their small business on their own computer. We never see or handle their credentials.
>
> 1. Do the conditions for products that preinstall or run Claude Code apply to us, and do we meet them?
> 2. A business wants two to five employees to share one office on one computer. Each directs the agents for their own job
>    function, such as marketing or finance. One coordinating agent takes requests from all of them and hands out the
>    work. Is a single API key owned by the business the right route?
> 3. Could Team seats be used instead: each employee's seat for the agents of their function, and one seat for the
>    coordinating agent that serves them all?
> 4. If one person signs in with their own Pro, Max or Team account, may a colleague give work to agents running on it?
