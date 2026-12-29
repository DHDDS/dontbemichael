/**
 * The office's record of decisions (shared/decisions.ts). One line each in the
 * app's private folder, only ever added to.
 *
 * `watch` sits where the window's requests come in, so a decision is written
 * down whichever screen it is made on. Those are the owner's. What someone
 * decides from their own computer comes through `by`, after main/doorDesk.ts
 * has checked that they may.
 */
import { randomBytes } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { privateRoot } from '../shared/agentPrivatePaths';
import { oneLine, type Decision, type NewDecision } from '../shared/decisions';

const DIR = 'decisions';
const CURRENT = 'current.jsonl';
/** A full file is put aside under its date, never deleted. */
const FILE_MAX = 5_000_000;
const SAW_MAX = 20_000;

/** Requests from the window that decide something. A new one that looks like a
 *  decision must be added here (test/decisions.test.cjs). */
export const DECISION_CHANNELS = [
  'mailProposals:decide', 'whatsapp:decide', 'githubHeld:decide', 'calendarHeld:decide', 'memberAsks:decide', 'research:keptDecide', 'areas:decide',
  'personAsks:answer', 'personAsks:disallow', 'ontology:decide', 'ontology:cleanup', 'ontology:undo', 'hive:patchTask', 'hive:closeTask', 'hive:moveTask', 'mailStanding:revoke',
  'missions:upsert', 'missions:delete', 'missions:setEnabled', 'agent:closedByOwner', 'agent:deleted',
  'people:keepMine', 'people:saveArea', 'people:moveArea', 'people:savePerson', 'people:removeArea', 'people:removePerson',
  'mail:setCapabilities', 'mail:setSendOnly', 'google:setCapability', 'whatsapp:setCapability', 'integrations:setAccess', 'connectors:setGrant', 'connectors:setOn', 'github:setRepos', 'quickbooks:setAccess'
] as const;
export type DecisionChannel = (typeof DECISION_CHANNELS)[number];
/** Reads the card before it is decided; the function it returns is asked after,
 *  once the decision held. Null when there is nothing to write down. */
export type Describe = (args: unknown[]) => NewDecision | null | (() => NewDecision | null);

export class DecisionBook {
  constructor(private readonly deps: { home: () => string | null; on: () => boolean; now?: () => number }) {}

  record(who: { by: string; name: string }, d: NewDecision): void {
    try {
      const home = this.deps.home();
      if (!home || !this.deps.on()) return;
      const dir = join(privateRoot(home), DIR);
      mkdirSync(dir, { recursive: true });
      const at = (this.deps.now ?? Date.now)();
      const file = join(dir, CURRENT);
      try { if (statSync(file).size > FILE_MAX) renameSync(file, join(dir, `${new Date(at).toISOString().replace(/[:.]/g, '-')}.jsonl`)); } catch { /* not there yet */ }
      const cut = (v?: string): string | undefined => (v && v.length > SAW_MAX ? `${v.slice(0, SAW_MAX)}\n[cut here]` : v || undefined);
      const row: Decision = { id: randomBytes(6).toString('hex'), at, ...who, ...d, about: oneLine(d.about), saw: cut(d.saw), wrote: cut(d.wrote) };
      appendFileSync(file, `${JSON.stringify(row)}\n`, { mode: 0o600 });
    } catch (e) { console.error('[decisions] not written', e); }
  }

  /** The newest first. */
  recent(max = 100): Decision[] {
    const home = this.deps.home();
    if (!home) return [];
    const dir = join(privateRoot(home), DIR);
    let names: string[] = [];
    try { names = readdirSync(dir).filter((n) => n.endsWith('.jsonl') && n !== CURRENT).sort().reverse(); } catch { return []; }
    const out: Decision[] = [];
    for (const n of [CURRENT, ...names]) {
      if (out.length >= max) break;
      let lines: string[] = [];
      try { lines = readFileSync(join(dir, n), 'utf8').split('\n').filter(Boolean).reverse(); } catch { continue; }
      for (const l of lines) { if (out.length >= max) break; try { out.push(JSON.parse(l) as Decision); } catch { /* a half written line */ } }
    }
    return out;
  }

  /** Runs a decision and writes it down once it held. */
  async by<T>(who: () => { by: string; name: string }, say: Describe, args: unknown[], run: () => T | Promise<T>): Promise<T> {
    let d: ReturnType<Describe> = null;
    try { d = say(args); } catch (e) { console.error('[decisions] describe', e); }
    const result = await run();
    const r = result as unknown;
    if (!d || r === false || (r && typeof r === 'object' && ((r as { ok?: unknown }).ok === false || (r as { landed?: unknown }).landed === false))) return result;
    try { const row = typeof d === 'function' ? d() : d; if (row) this.record(who(), row); } catch (e) { console.error('[decisions] describe', e); }
    return result;
  }

  /** Writes down each decision `ipc` is asked for from now on. A describer that
   *  fails never stops the decision itself. */
  watch(ipc: { handle: Electron.IpcMain['handle'] }, describe: Record<DecisionChannel, Describe>, who: (evt: Electron.IpcMainInvokeEvent) => { by: string; name: string }): void {
    const handle = ipc.handle.bind(ipc);
    ipc.handle = (channel, run) => {
      const say = (describe as Record<string, Describe | undefined>)[channel];
      if (!say) return handle(channel, run);
      return handle(channel, async (evt, ...args) => {
        return this.by(() => who(evt), say, args, () => run(evt, ...args));
      });
    };
  }
}
