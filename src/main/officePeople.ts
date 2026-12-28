/**
 * Keeps the office's people and areas (shared/officePeople.ts) in the app's
 * private folder, which no agent opens or changes: a member that could write
 * this file could give someone access.
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { privateRoot } from '../shared/agentPrivatePaths';
import { cleanPeople, emptyPeople, withArea, withAreaMoved, withDepartments, withMine, withPerson, withoutArea, withoutMember, withoutPerson, type AreaInput, type AreaMove, type DepartmentAgent, type OfficePeople, type PeopleResult, type PersonInput } from '../shared/officePeople';
import { writeFileAtomic } from './atomicFile';

export const PEOPLE_FILE = 'people.json';

export interface OfficePeopleDeps {
  /** The office's data folder; null while no office is open. */
  home: () => string | null;
  /** Whether this agent can be put in an area. */
  assignable: (memberId: string) => boolean;
  now?: () => number;
}

export class OfficePeopleStore {
  constructor(private readonly deps: OfficePeopleDeps) {}

  private path(): string | null {
    const home = this.deps.home();
    return home ? join(privateRoot(home), PEOPLE_FILE) : null;
  }

  /** Read from disk each time: the open business can change under us. A file
   *  that can't be read throws, so nothing is saved over it. */
  get(): OfficePeople {
    const path = this.path();
    if (!path) return emptyPeople();
    let text: string;
    try { text = readFileSync(path, 'utf8'); } catch (e) {
      if ((e as NodeJS.ErrnoException)?.code === 'ENOENT') return emptyPeople();
      throw e;
    }
    try { return cleanPeople(JSON.parse(text)); } catch {
      // Not JSON: kept beside it, and nobody has access until the owner sets it again.
      renameSync(path, `${path}.unreadable-${(this.deps.now ?? Date.now)()}`);
      return emptyPeople();
    }
  }

  private save(org: OfficePeople): void {
    const path = this.path();
    if (!path) throw new Error('no office is open');
    mkdirSync(dirname(path), { recursive: true });
    writeFileAtomic(path, JSON.stringify(org, null, 2));
  }

  private keep(r: PeopleResult): PeopleResult {
    if (r.ok) this.save(r.org);
    return r;
  }

  saveArea(input: AreaInput): PeopleResult { return this.keep(withArea(this.get(), input, this.deps.assignable, randomUUID)); }
  moveArea(move: AreaMove): PeopleResult { return this.keep(withAreaMoved(this.get(), move)); }
  removeArea(id: string): PeopleResult { return this.keep(withoutArea(this.get(), id)); }
  savePerson(input: PersonInput): PeopleResult { return this.keep(withPerson(this.get(), input, randomUUID)); }
  removePerson(id: string): PeopleResult { return this.keep(withoutPerson(this.get(), id)); }

  keepMine(memberId: string): PeopleResult { return this.keep(withMine(this.get(), memberId)); }

  /** The office's people, with each agent in its department's area. */
  open(team: DepartmentAgent[]): PeopleResult {
    const org = this.get();
    const filled = withDepartments(org, team, this.deps.assignable, randomUUID);
    if (filled !== org) this.save(filled);
    return { ok: true, org: filled };
  }

  dropMember(memberId: string): void {
    const org = this.get();
    if (org.mine.includes(memberId) || org.areas.some((a) => a.members.includes(memberId))) this.save(withoutMember(org, memberId));
  }
}
