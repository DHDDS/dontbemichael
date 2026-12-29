/**
 * The office's side of the door (shared/officeDoor.ts has the rules;
 * docs/designs/office-for-several-people.md, step 8; owner, 2026-12-28): who
 * has joined, what each of them sees, and what they may do. It knows nothing
 * about the network: main/doorServer.ts hands it a computer's key and what
 * that computer asked for.
 *
 *  - A computer is known by its key alone. The person it belongs to, and what
 *    they may do, is looked up again for every request, so a change by the
 *    owner counts from the next one.
 *  - A computer nobody knows can do one thing: hand in an invite. The owner
 *    then lets it in on Needs you.
 *  - Everything refused is refused the same way, whatever the reason.
 */
import { createHash, randomBytes } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, readFileSync, readSync, readdirSync, realpathSync } from 'node:fs';
import { basename, extname, isAbsolute, join, relative, sep } from 'node:path';
import { privateRoot } from '../shared/agentPrivatePaths';
import { closestFolders } from '../shared/areaCheck';
import { cardText, isAnswered, isWithdrawn, readAskShape, withoutDetail } from '../shared/askMeRouting';
import { isGroup, isWhatsApp, type MailProposal } from '../shared/mailProposals';
import type { HeldWrite } from '../shared/github';
import type { HeldCalendarChange } from '../shared/google';
import type { MemberAsk } from '../shared/memberAsks';
import {
  DOOR_VERSION, aboutMoney, isDoorAction, looksSuspicious, type JoinWaiting, type NeedChoice, type OfficeAgent, type OfficeCard, type OfficeFile, type OfficeFileView,
  type OfficeNeed, type OfficeView, type OthersWaiting, type PersonDoor
} from '../shared/officeDoor';
import { areasRunBy, areasViewedBy, personMay, personMayGiveWork, personMayMessageMichael, type OfficePeople, type OfficePerson } from '../shared/officePeople';
import { SHELL_TOOLS } from '../shared/lossList';
import { suspectOf } from '../shared/suspect';
import type { PersonTurn } from '../shared/personAsk';
import type { DeskAgent } from './areaDesk';
import { writeFileAtomic } from './atomicFile';
import { openNoFollow } from './noFollow';
import { FILE_MAX, checkNumber, newCode, writeInvite } from './doorWire';

const DOOR_FILE = 'door.json';
const INVITE_MS = 24 * 60 * 60_000;
/** A computer that waits this long for the owner has to be invited again. */
const WAIT_MS = 24 * 60 * 60_000;
const WAITING_MAX = 20;
const NOTE_MAX = 2000;
const ANSWER_MAX = 6000;
const IMAGE_MAX = 5 * 1024 * 1024;
const TEXT_SHOWN = 200_000;
const FILES_SHOWN = 400;
const FILES_READ = 6000;
const DEPTH = 7;

const TEXT = new Set(['.txt', '.csv', '.tsv', '.json', '.html', '.htm', '.css', '.js', '.ts', '.xml', '.yml', '.yaml', '.log', '.ics', '.vcf', '.eml']);
const DOCS = new Set(['.pdf', '.docx', '.doc', '.xlsx', '.xls', '.pptx', '.rtf', '.odt', '.ods']);
const IMAGES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
const SKIP = new Set(['node_modules', '__pycache__', 'dist', 'build', 'vendor']);

export interface Joined { personId: string; key: string; computer: string; since: number }
interface DoorFile {
  secret?: string; port?: number;
  joined: Joined[];
  invites: Array<{ personId: string; hash: string; until: number }>;
  waiting: Array<{ id: string; personId: string; key: string; computer: string; at: number }>;
}
interface Ask { q?: unknown; kind?: unknown; options?: unknown; parts?: unknown; [k: string]: unknown }
interface Card { id: string; title?: string; status?: string; assignee?: string; description?: string; result?: string; createdAt?: string; closedAt?: string; waitingOn?: unknown; humanQA?: Ask[]; [k: string]: unknown }

export interface DoorDeskDeps {
  home: () => string | null;
  org: () => OfficePeople;
  agents: () => Array<DeskAgent & { status?: string; character?: string; dept?: string }>;
  godId: () => string;
  michael: () => string;
  business: () => string;
  tasks: () => unknown[] | null;
  boardOf: (personId: string) => unknown[];
  isWork: (path: string) => boolean;
  readText: (path: string) => Promise<string | null>;
  mail: () => MailProposal[];
  github: () => HeldWrite[];
  calendar: () => HeldCalendarChange[];
  commands: () => MemberAsk[];
  /** An email it answers came from someone the office marked as a suspect. */
  suspectMail: (p: MailProposal) => boolean;
  /** An attached file's bytes, checked against what was proposed. */
  attachment: (proposalId: string, index: number) => { name: string; bytes: Buffer } | null;
  /** The same handlers the owner's window uses, with this person's name on
   *  what the agent is told and on the record. */
  decide: (person: OfficePerson, area: string, kind: OfficeNeed['kind'], id: string, choice: NeedChoice, words: { body?: string; note?: string }) => Promise<{ ok: boolean; why?: string }>;
  answer: (person: OfficePerson, area: string, card: Card, index: number, words: string, picked?: number) => boolean;
  desk: { ask: (personId: string, text: string) => { ok: boolean; why?: string }; askOwner: (personId: string, id: string) => boolean; conversation: (personId: string) => PersonTurn[] };
  record: (by: { id: string; name: string } | null, did: 'approved' | 'declined' | 'changed' | 'stopped', about: string) => void;
  random?: (n: number) => Buffer;
  now?: () => number;
  /** Who joined, waits or is invited changed. */
  changed?: () => void;
}

export type DoorReply = { head: Record<string, unknown>; bytes?: Buffer };
const NO: DoorReply = { head: { ok: false, why: 'no' } };
const yes = (more: object = {}): DoorReply => ({ head: { ok: true, ...more } });
const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');
const line = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/[\s\p{C}]+/gu, ' ').trim().slice(0, max) : '');
const sha = (s: string): string => createHash('sha256').update(s).digest('hex');
const inside = (dir: string, p: string): boolean => { const r = relative(dir, p); return r === '' || (!!r && r !== '..' && !r.startsWith(`..${sep}`) && !isAbsolute(r)); };
const real = (p: string): string | null => { try { return realpathSync.native(p); } catch { return null; } };

export class DoorDesk {
  /** Whose cards the owner chose to see as well, until the app closes. */
  private readonly shown = new Set<string>();
  private readonly here = new Set<string>();
  constructor(private readonly deps: DoorDeskDeps) {}
  private now(): number { return (this.deps.now ?? Date.now)(); }

  // — kept in the app's private folder —

  read(): DoorFile {
    const home = this.deps.home();
    let v: Partial<DoorFile> = {};
    if (home) {
      try { v = JSON.parse(readFileSync(join(privateRoot(home), DOOR_FILE), 'utf8')) as Partial<DoorFile>; } catch (e) {
        // Not readable just now: nobody is let in, and nothing is saved over it.
        if ((e as NodeJS.ErrnoException)?.code !== 'ENOENT') throw e;
      }
    }
    return { ...v, joined: v.joined ?? [], invites: v.invites ?? [], waiting: v.waiting ?? [] };
  }
  save(patch: Partial<DoorFile>, quiet = false): void {
    const home = this.deps.home();
    if (!home) throw new Error('no office is open');
    mkdirSync(privateRoot(home), { recursive: true });
    writeFileAtomic(join(privateRoot(home), DOOR_FILE), JSON.stringify({ ...this.read(), ...patch }, null, 1), 0o600);
    if (!quiet) this.deps.changed?.();
  }
  /** Whether anyone could come in: with nobody joined or invited the office
   *  listens to nothing. */
  inUse(): boolean {
    if (!this.deps.home()) return false;
    const d = this.read();
    const known = new Set(this.deps.org().people.map((p) => p.id));
    return d.joined.some((j) => known.has(j.personId)) || d.waiting.some((w) => known.has(w.personId)) || d.invites.some((i) => known.has(i.personId) && i.until > this.now());
  }

  // — joining —

  /** An invite for one person: works once, for a day. A new one ends the old. */
  invite(personId: string, office: string, addrs: string[]): string | null {
    if (!this.deps.org().people.some((p) => p.id === personId)) return null;
    const code = newCode(this.deps.random ?? randomBytes);
    this.save({ invites: [...this.read().invites.filter((i) => i.personId !== personId && i.until > this.now()), { personId, hash: sha(code), until: this.now() + INVITE_MS }] });
    return writeInvite({ office, code, addrs });
  }
  private join(key: string, m: Record<string, unknown>): DoorReply {
    const d = this.read();
    const org = this.deps.org();
    const known = (id: string): boolean => org.people.some((p) => p.id === id);
    const mine = d.waiting.find((w) => w.key === key && known(w.personId) && w.at + WAIT_MS > this.now());
    if (mine) return yes({ state: 'waiting', business: this.deps.business() });
    const code = str(m.code, 64);
    const invite = /^[0-9a-f]{32}$/.test(code) ? d.invites.find((i) => i.hash === sha(code) && i.until > this.now() && known(i.personId)) : undefined;
    if (!invite) return { head: { ok: false, why: m.again === true ? 'refused' : 'used' } };
    const waiting = d.waiting.filter((w) => w.personId !== invite.personId && w.at + WAIT_MS > this.now());
    if (waiting.length >= WAITING_MAX) return NO;
    this.save({
      invites: d.invites.filter((i) => i !== invite),
      waiting: [...waiting, { id: `join-${randomBytes(5).toString('hex')}`, personId: invite.personId, key, computer: line(m.computer, 60) || 'Computer', at: this.now() }]
    });
    return yes({ state: 'waiting', business: this.deps.business() });
  }
  /** The cards on the owner's Needs you. */
  joining(office: string): JoinWaiting[] {
    const org = this.deps.org();
    const d = this.read();
    return d.waiting.filter((w) => w.at + WAIT_MS > this.now()).flatMap((w) => {
      const p = org.people.find((x) => x.id === w.personId);
      return p ? [{ id: w.id, personId: p.id, person: p.name, computer: w.computer, check: checkNumber(office, w.key), at: w.at, replaces: d.joined.find((j) => j.personId === p.id)?.computer ?? null }] : [];
    });
  }
  /** One computer for each person: a new one takes the old one's place. */
  letIn(id: string, ok: boolean): boolean {
    const d = this.read();
    const w = d.waiting.find((x) => x.id === id);
    const p = w && this.deps.org().people.find((x) => x.id === w.personId);
    if (!w || !p) return false;
    this.save({
      waiting: d.waiting.filter((x) => x !== w),
      ...(ok ? { joined: [...d.joined.filter((j) => j.personId !== p.id && j.key !== w.key), { personId: p.id, key: w.key, computer: w.computer, since: this.now() }] } : {})
    });
    this.deps.record(null, ok ? 'approved' : 'declined', `${p.name} joins from ${w.computer}`);
    return true;
  }
  /** Ends a person's access from their computer, and any open invite. */
  signOut(personId: string, by: { id: string; name: string } | null = null): boolean {
    const d = this.read();
    const j = d.joined.find((x) => x.personId === personId);
    if (!j && !d.invites.some((i) => i.personId === personId) && !d.waiting.some((w) => w.personId === personId)) return false;
    this.save({ joined: d.joined.filter((x) => x.personId !== personId), invites: d.invites.filter((i) => i.personId !== personId), waiting: d.waiting.filter((w) => w.personId !== personId) });
    if (j) this.deps.record(by, 'stopped', `${this.deps.org().people.find((p) => p.id === personId)?.name ?? 'Someone'} signed out from ${j.computer}`);
    return true;
  }
  doors(): PersonDoor[] {
    const d = this.read();
    return this.deps.org().people.map((p) => {
      const j = d.joined.find((x) => x.personId === p.id);
      const i = d.invites.find((x) => x.personId === p.id && x.until > this.now());
      return { personId: p.id, joined: j ? { computer: j.computer, since: j.since, here: this.here.has(p.id) } : null, invited: i ? { until: i.until } : null };
    });
  }
  seen(personId: string, on: boolean): void { if (on) this.here.add(personId); else this.here.delete(personId); this.deps.changed?.(); }

  /** The person this computer belongs to right now, or null. */
  personOf(key: string): OfficePerson | null {
    const j = this.read().joined.find((x) => x.key === key);
    return (j && this.deps.org().people.find((p) => p.id === j.personId)) || null;
  }
  hasJoined(personId: string): boolean { return this.read().joined.some((j) => j.personId === personId); }

  // — whose card it is —

  /** The person an agent's cards wait for: who runs its area, once they joined. */
  private decider(org: OfficePeople, agentId: string, joined: Set<string>): { person: OfficePerson; area: string } | null {
    const a = org.areas.find((x) => x.members.includes(agentId));
    const person = a?.personId ? org.people.find((p) => p.id === a.personId) : undefined;
    return a && person && joined.has(person.id) && personMay(org, person.id, 'approve', agentId) ? { person, area: a.name } : null;
  }
  /** Everything waiting that is not the owner's, with who it waits for. */
  private waitingForPeople(): Array<{ need: OfficeNeed; person: OfficePerson; area: string; card?: Card; index?: number }> {
    const joined = new Set(this.read().joined.map((j) => j.personId));
    if (!joined.size) return [];
    const org = this.deps.org();
    const out: ReturnType<DoorDesk['waitingForPeople']> = [];
    const add = (agent: string, ownersOwn: boolean, need: () => OfficeNeed, more: { card?: Card; index?: number } = {}): void => {
      const to = ownersOwn ? null : this.decider(org, agent, joined);
      if (to) out.push({ need: need(), ...to, ...more });
    };
    for (const p of this.deps.mail()) {
      const files = p.files?.items.map((f) => f.name) ?? [];
      const people = (p.people ?? []).flatMap((x) => [x.name, x.line ?? '']);
      const says = [p.subject, p.body, p.to, p.cc, ...files, ...people, ...(p.promises ?? [])];
      // An email it passes on, or files it takes from the mailbox, hold words
      // nobody here has read.
      add(p.agentId, !!p.forward || !!p.attachFrom?.length || aboutMoney(...says) || looksSuspicious(...says) || this.deps.suspectMail(p), () => mailNeed(p, files));
    }
    for (const h of this.deps.github()) {
      const input = JSON.stringify(h.input);
      // Who can see a repository is a setting of the business, not of one area.
      add(h.agentId, /visib|collaborat|setting|secret|delete_repo/i.test(h.tool) || aboutMoney(h.says, input) || looksSuspicious(h.says), () => ({
        id: h.id, kind: 'github', agent: h.agentId, at: h.created, about: line(h.says, 200) || h.repo, facts: [`${h.repo}, ${h.branch}`, ...h.files.slice(0, 40)],
        detail: JSON.stringify(h.input, null, 2).slice(0, 60_000), choices: ['approve', 'changes', 'decline']
      }));
    }
    for (const h of this.deps.calendar()) {
      const says = [h.title, h.what.title, h.what.description, h.what.location];
      add(h.agentId, aboutMoney(...says) || looksSuspicious(...says), () => calendarNeed(h));
    }
    for (const a of this.deps.commands()) {
      // Outside an agent's own limits it could reach other areas.
      add(a.agentId, a.outside || !SHELL_TOOLS.has(a.tool) || !a.losses?.length || aboutMoney(a.command), () => ({
        id: a.id, kind: 'command', agent: a.agentId, at: a.created, about: line(a.plain || a.says, 300), detail: a.command, choices: ['approve', 'decline']
      }));
    }
    const all = ((this.deps.tasks() ?? []) as Card[]).filter((c) => c && typeof c.id === 'string' && c.status !== 'triage' && c.status !== 'done');
    const boards = new Map<string, Card[]>();
    for (const c of all) {
      if (typeof c.assignee !== 'string' || !Array.isArray(c.humanQA) || all.filter((x) => x.id === c.id).length > 1) continue;
      const to = this.decider(org, c.assignee, joined);
      if (!to) continue;
      if (!boards.has(to.person.id)) boards.set(to.person.id, this.deps.boardOf(to.person.id) as Card[]);
      const theirs = boards.get(to.person.id)!.find((x) => x?.id === c.id);
      c.humanQA.forEach((e, index) => {
        if (!e || typeof e.q !== 'string' || isAnswered(e) || isWithdrawn(e)) return;
        const shape = readAskShape(e);
        const says = [c.title, e.q, ...(shape.kind === 'choice' ? shape.options.map((o) => o.label) : shape.kind === 'parts' ? shape.parts.flatMap((p) => [p.q, ...(p.options ?? []).map((o) => o.label)]) : [])].map((x) => str(x, 20_000));
        // Any kind of its own (a report, a hire, a job change, the company's
        // answers) is the owner's, and so are words not checked for them yet.
        const checked = theirs?.humanQA?.[index]?.q === e.q;
        add(c.assignee!, !!e.kind || !!e.foundation || !!e.jobChange || !!e.hire || !checked || !!suspectOf(e) || !!e.money || aboutMoney(...says) || looksSuspicious(...says), () => ({
          id: `${c.id}#${index}`, kind: 'question', agent: c.assignee!, at: Date.parse(str(e.askedAt, 40)) || Date.parse(str(c.createdAt, 40)) || 0, about: line(c.title, 200),
          question: { q: [str(e.q, 20_000), ...(shape.kind === 'parts' ? shape.parts.map((p, i) => `${i + 1}. ${p.q}`) : [])].join('\n'), options: shape.kind === 'choice' ? shape.options.map((o) => o.label) : [] }, choices: []
        }), { card: c, index });
      });
    }
    return out;
  }
  private open(personId: string, kind: string, id: string): ReturnType<DoorDesk['waitingForPeople']>[number] | undefined {
    return this.waitingForPeople().find((w) => w.person.id === personId && w.need.kind === kind && w.need.id === id);
  }

  /** For the owner's Needs you: which cards wait for someone else and are not
   *  shown, and the one line about each person. */
  others(): { hidden: Record<OfficeNeed['kind'], string[]>; people: OthersWaiting[] } {
    const hidden: Record<OfficeNeed['kind'], string[]> = { email: [], whatsapp: [], github: [], calendar: [], command: [], question: [] };
    const people = new Map<string, OthersWaiting>();
    for (const w of this.waitingForPeople()) {
      const p = people.get(w.person.id) ?? { personId: w.person.id, person: w.person.name, areas: [], count: 0, shown: this.shown.has(w.person.id) };
      p.count++;
      if (!p.areas.includes(w.area)) p.areas.push(w.area);
      people.set(p.personId, p);
      if (!p.shown) hidden[w.need.kind].push(w.need.id);
    }
    return { hidden, people: [...people.values()] };
  }
  show(personId: string, on: boolean): void { if (on) this.shown.add(personId); else this.shown.delete(personId); }

  // — what a person sees —

  view(personId: string): OfficeView | null {
    const org = this.deps.org();
    const me = org.people.find((p) => p.id === personId);
    if (!me) return null;
    const runs = areasRunBy(org, personId);
    const views = areasViewedBy(org, personId).filter((a) => !runs.includes(a));
    const cards = (this.deps.boardOf(personId) as Card[]).filter((c) => c && typeof c.id === 'string' && typeof c.assignee === 'string' && personMay(org, personId, 'seeCards', c.assignee));
    const team = this.deps.agents();
    const agents = [...runs, ...views].flatMap((area) => area.members.flatMap((id): OfficeAgent[] => {
      const a = team.find((x) => x.id === id);
      if (!a) return [];
      const doing = cards.find((c) => c.assignee === id && c.status === 'doing');
      return [{
        id, name: a.name?.trim() || id, role: line(a.role, 120), areaId: area.id, runs: runs.includes(area), now: a.archived ? 'away' : a.status === 'working' ? 'working' : 'free', doing: doing ? line(doing.title, 160) : null,
        ...(a.character ? { character: a.character } : {}), ...(a.dept ?? area.dept ? { dept: a.dept ?? area.dept } : {})
      }];
    }));
    const needs = this.waitingForPeople().filter((w) => w.person.id === personId).map((w) => w.need).sort((a, b) => b.at - a.at);
    return {
      me: { id: me.id, name: me.name, business: this.deps.business(), michael: this.deps.michael(), mayAsk: personMayMessageMichael(org, personId), runs: personMayGiveWork(org, personId) },
      areas: [...runs.map((a) => ({ id: a.id, name: a.name, runs: true })), ...views.map((a) => ({ id: a.id, name: a.name, runs: false }))],
      agents, needs, turns: this.deps.desk.conversation(personId), cards: cards.map(cardView).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 500)
    };
  }

  // — files —

  private folders(): Array<{ id: string; dir: string }> {
    return this.deps.agents().flatMap((a) => { const dir = a.cwd && a.id !== this.deps.godId() ? real(a.cwd) : null; return dir ? [{ id: a.id, dir }] : []; });
  }
  /** The agents this file belongs to, by the closest folder around it. */
  private ownersOf(folders: Array<{ id: string; dir: string }>, path: string): string[] { return closestFolders(folders, (dir) => inside(dir, path)).map((f) => f.id); }
  files(personId: string, agentId: string): OfficeFile[] {
    const org = this.deps.org();
    if (!personMay(org, personId, 'readFiles', agentId)) return [];
    const folders = this.folders();
    const base = folders.find((f) => f.id === agentId)?.dir;
    if (!base) return [];
    const canDownload = personMay(org, personId, 'downloadFiles', agentId);
    const out: OfficeFile[] = [];
    let read = 0;
    const walk = (dir: string, depth: number): void => {
      // Another agent's own folder inside this one is that agent's.
      if (depth > DEPTH || !this.ownersOf(folders, dir).includes(agentId)) return;
      let names: import('node:fs').Dirent[] = [];
      try { names = readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const n of names) {
        if (n.name.startsWith('.') || SKIP.has(n.name) || ++read > FILES_READ) continue;
        const path = join(dir, n.name);
        if (n.isDirectory()) { walk(path, depth + 1); continue; }
        // Never a link: it could lead anywhere.
        if (!n.isFile() || !this.deps.isWork(path)) continue;
        try { const s = lstatSync(path); out.push({ agent: agentId, path: relative(base, path).split(sep).join('/'), name: n.name, at: s.mtimeMs, size: s.size, canDownload }); } catch { /* gone */ }
      }
    };
    walk(base, 0);
    return out.sort((a, b) => b.at - a.at).slice(0, FILES_SHOWN);
  }
  /** The file a request names, or null for anything they may not have. */
  private fileFor(personId: string, action: 'readFiles' | 'downloadFiles', agentId: string, rel: string): string | null {
    if (!rel || isAbsolute(rel) || rel.includes('\0') || rel.split(/[\\/]/).some((s) => s === '..' || s.startsWith('.'))) return null;
    const folders = this.folders();
    const base = folders.find((f) => f.id === agentId)?.dir;
    if (!base) return null;
    const asked = join(base, rel);
    const path = real(asked);
    // A link anywhere on the way makes the real place another one.
    if (path !== asked || !inside(base, path) || !this.deps.isWork(path)) return null;
    const owners = this.ownersOf(folders, path);
    const org = this.deps.org();
    return owners.includes(agentId) && personMay(org, personId, action, agentId) ? path : null;
  }
  private readFile(path: string, max: number): Buffer | null {
    let fd: number | null = null;
    try {
      fd = openNoFollow(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
      const s = fstatSync(fd);
      if (!s.isFile() || s.size > max) return null;
      const bytes = Buffer.alloc(s.size);
      let at = 0;
      while (at < bytes.length) { const n = readSync(fd, bytes, at, bytes.length - at, at); if (!n) break; at += n; }
      return bytes.subarray(0, at);
    } catch { return null; } finally { if (fd !== null) closeSync(fd); }
  }
  private async fileView(path: string): Promise<OfficeFileView> {
    const ext = extname(path).toLowerCase();
    if (IMAGES[ext]) {
      const b = this.readFile(path, IMAGE_MAX);
      return b ? { ok: true, kind: 'image', data: b.toString('base64'), type: IMAGES[ext] } : { ok: false, why: 'tooBig' };
    }
    const md = ext === '.md' || ext === '.markdown';
    if (!md && !TEXT.has(ext) && !DOCS.has(ext)) return { ok: false, why: 'cantShow' };
    const text = DOCS.has(ext) ? await this.deps.readText(path) : this.readFile(path, 5 * 1024 * 1024)?.toString('utf8') ?? null;
    return text === null ? { ok: false, why: 'cantShow' } : { ok: true, kind: md ? 'markdown' : 'text', text: text.slice(0, TEXT_SHOWN), cut: text.length > TEXT_SHOWN };
  }

  // — one request —

  /** Everything but `watch`, which the server keeps open. */
  async handle(key: string, m: Record<string, unknown>): Promise<DoorReply> {
    const act = m.do;
    if (!isDoorAction(act)) return NO;
    if (m.v !== DOOR_VERSION) return { head: { ok: false, why: 'version' } };
    const me = this.personOf(key);
    if (!me) return act === 'join' ? this.join(key, m) : { head: { ok: false, why: 'unknown' } };
    const org = this.deps.org();
    switch (act) {
      case 'hello': case 'ping': return yes();
      case 'join': return yes({ state: 'in', business: this.deps.business() });
      case 'leave': this.signOut(me.id, { id: me.id, name: me.name }); return yes();
      case 'ask': {
        const r = this.deps.desk.ask(me.id, str(m.text, 20_000));
        return r.ok ? yes() : { head: { ok: false, why: r.why ?? 'no' } };
      }
      case 'askOwner': return this.deps.desk.askOwner(me.id, str(m.id, 80)) ? yes() : NO;
      case 'decide': return this.decideFor(me, m);
      case 'answer': {
        const w = this.open(me.id, 'question', str(m.id, 200));
        const words = str(m.text, ANSWER_MAX).trim();
        const n = typeof m.picked === 'number' && Number.isInteger(m.picked) ? m.picked : undefined;
        if (!w?.card || w.index === undefined) return { head: { ok: false, why: 'gone' } };
        const option = n === undefined ? undefined : w.need.question?.options[n];
        const said = [option, words].filter(Boolean).join('\n');
        if (!said || (n !== undefined && option === undefined)) return NO;
        return this.deps.answer(me, w.area, w.card, w.index, said, n) ? yes() : { head: { ok: false, why: 'gone' } };
      }
      case 'files': return yes({ files: this.files(me.id, str(m.agent, 80)) });
      case 'file': {
        const path = this.fileFor(me.id, 'readFiles', str(m.agent, 80), str(m.path, 2000));
        return yes({ file: path ? await this.fileView(path) : { ok: false, why: 'gone' } });
      }
      case 'download': {
        const path = this.fileFor(me.id, 'downloadFiles', str(m.agent, 80), str(m.path, 2000));
        const bytes = path && this.readFile(path, FILE_MAX);
        return path && bytes ? { head: { ok: true, name: basename(path), size: bytes.length }, bytes } : { head: { ok: false, why: 'gone' } };
      }
      case 'attachment': {
        const w = this.open(me.id, 'email', str(m.id, 80));
        const file = w && personMay(org, me.id, 'downloadFiles', w.need.agent) && typeof m.index === 'number' && Number.isInteger(m.index) && m.index >= 0 ? this.deps.attachment(w.need.id, m.index) : null;
        return file ? { head: { ok: true, name: file.name, size: file.bytes.length }, bytes: file.bytes } : { head: { ok: false, why: 'gone' } };
      }
      default: return NO;
    }
  }
  private async decideFor(me: OfficePerson, m: Record<string, unknown>): Promise<DoorReply> {
    const w = this.open(me.id, str(m.kind, 20), str(m.id, 80));
    if (!w) return { head: { ok: false, why: 'gone' } };
    const choice = w.need.choices.find((c) => c === m.choice);
    if (!choice || w.need.kind === 'question') return NO;
    const note = str(m.note, NOTE_MAX).trim();
    if (choice === 'changes' && !note) return NO;
    const body = w.need.body !== undefined && typeof m.body === 'string' ? m.body.slice(0, 100_000) : undefined;
    if (body !== undefined && choice === 'approve') {
      if (!body.trim()) return NO;
      // Their own words can make it one of the owner's.
      if (aboutMoney(body) || looksSuspicious(body)) return { head: { ok: false, why: 'money' } };
    }
    const r = await this.deps.decide(me, w.area, w.need.kind, w.need.id, choice, { ...(body !== undefined ? { body } : {}), ...(note ? { note } : {}) });
    return r.ok ? yes() : { head: { ok: false, why: 'failed', words: line(r.why, 300) } };
  }
}

function mailNeed(p: MailProposal, files: string[]): OfficeNeed {
  const chat = isWhatsApp(p);
  return {
    id: p.id, kind: chat ? 'whatsapp' : 'email', agent: p.agentId, at: p.createdAt, about: line(p.subject, 200),
    to: isGroup(p) ? (p.people ?? []).map((x) => `${x.name} <${x.email}>${x.line ? `: ${x.line}` : ''}`) : [p.contact?.name ? `${p.contact.name} (${p.contact.phone ?? p.to})` : p.to],
    ...(p.cc ? { cc: p.cc } : {}), body: p.approved?.body ?? p.body, facts: chat ? [] : [p.mailbox, ...(p.promises ?? []).map((x) => `Promises: ${line(x, 300)}`)], ...(files.length ? { files } : {}), choices: ['approve', 'changes', 'decline']
  };
}
function calendarNeed(h: HeldCalendarChange): OfficeNeed {
  const w = h.what;
  const facts = [
    h.event?.start && `Now: ${h.event.start}${h.event.end ? ` to ${h.event.end}` : ''}`, w.start && `New time: ${w.start}${w.end ? ` to ${w.end}` : ''}${w.timeZone ? ` (${w.timeZone})` : ''}`,
    w.title && `New title: ${w.title}`, w.location && `Place: ${w.location}`, w.description && `Details: ${w.description}`, w.invite?.length && `Invite: ${w.invite.join(', ')}`,
    w.remove?.length && `Take off: ${w.remove.join(', ')}`, w.meet && 'Adds a video call', w.recurrence?.length && `Repeats: ${w.recurrence.join(' ')}`, h.notify && 'Google emails the guests'
  ].filter((x): x is string => !!x);
  return { id: h.id, kind: 'calendar', agent: h.agentId, at: h.created, about: line(h.title, 200), facts: [{ change: 'Change this event', cancel: 'Cancel this event', invite: 'Invite people to this event' }[h.kind], ...facts], choices: ['approve', 'changes', 'decline'] };
}
function cardView(c: Card): OfficeCard {
  const status = (['todo', 'doing', 'waiting', 'blocked', 'done'] as const).find((s) => s === c.status) ?? 'todo';
  return { id: c.id, title: cardText(str(c.title, 300) || c.id), about: str(c.description, 4000), agent: c.assignee ?? '', status, waitingOn: line(c.waitingOn, 200) || null, result: str(c.result, 6000) || null, at: str(c.closedAt, 40) || str(c.createdAt, 40) };
}
/** A question's list with one answer added, by someone who is not the owner. */
export function withAnswer(qa: Ask[], index: number, words: string, by: string, at: string, picked?: number): Ask[] {
  return qa.map((e, i) => (i === index ? { ...withoutDetail(e), a: words, answeredAt: at, answeredBy: by, ...(picked !== undefined ? { picked } : {}) } : e));
}
