/**
 * Who decided what in the office (docs/designs/office-for-several-people.md,
 * step 5; owner, 2026-12-27): every decision has a name on it, with what that
 * person saw when they made it. Kept in the app's private folder
 * (main/decisions.ts), which no agent opens. Pure.
 */
import type { OfficePeople } from './officePeople';

export type DecisionKind = 'email' | 'whatsapp' | 'github' | 'calendar' | 'command' | 'schedule' | 'research' | 'areas' | 'ask' | 'question' | 'word' | 'card' | 'people' | 'access' | 'team' | 'standing';
export type DecisionDid = 'approved' | 'always' | 'declined' | 'changes' | 'answered' | 'passedOn' | 'toOwner' | 'moved' | 'closed' | 'changed' | 'hired' | 'deleted' | 'stopped' | 'decided';

export interface Decision {
  id: string;
  at: number;
  /** 'owner', 'michael', or the id of the person who decided. */
  by: string;
  /** Their name then, since a person can be removed later. */
  name: string;
  kind: DecisionKind;
  did: DecisionDid;
  /** Whose request it was, when someone who works here asked. */
  asked?: string;
  /** One line: the subject, the card, the agent. */
  about: string;
  /** What they had in front of them. */
  saw?: string;
  /** What they wrote or changed. */
  wrote?: string;
}
export type NewDecision = Omit<Decision, 'id' | 'at' | 'by' | 'name'>;

export const oneLine = (v: unknown, max = 160): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

const DID: Record<string, DecisionDid> = {
  approve: 'approved', allow: 'approved', send: 'approved', copy: 'approved', share: 'approved', always: 'always',
  decline: 'declined', deny: 'declined', reject: 'declined', keep: 'declined', changes: 'changes', retime: 'changes'
};
export const didOf = (choice: unknown): DecisionDid => (typeof choice === 'string' && Object.prototype.hasOwnProperty.call(DID, choice) ? DID[choice] : 'decided');

/** What changed in who runs and sees what, one line each, in plain words. */
export function peopleChanges(before: OfficePeople, after: OfficePeople, agentName: (id: string) => string): string[] {
  const out: string[] = [];
  const person = (org: OfficePeople, id?: string): string => (id ? org.people.find((p) => p.id === id)?.name ?? 'someone' : 'the owner');
  const areaName = (id: string): string => (after.areas.find((a) => a.id === id) ?? before.areas.find((a) => a.id === id))?.name ?? 'an area';
  for (const p of after.people) {
    const was = before.people.find((x) => x.id === p.id);
    if (!was) out.push(`${p.name} was added`);
    else if (was.name !== p.name) out.push(`${was.name} is now called ${p.name}`);
    for (const a of p.canView) if (!was?.canView.includes(a)) out.push(`${p.name} can view ${areaName(a)}`);
    for (const a of was?.canView ?? []) if (!p.canView.includes(a)) out.push(`${p.name} can no longer view ${areaName(a)}`);
  }
  for (const p of before.people) if (!after.people.some((x) => x.id === p.id)) out.push(`${p.name} was removed`);
  for (const a of after.areas) {
    const was = before.areas.find((x) => x.id === a.id);
    if (!was) out.push(`${a.name} was added, run by ${person(after, a.personId)}`);
    else {
      if (was.name !== a.name) out.push(`${was.name} is now called ${a.name}`);
      if (was.personId !== a.personId) out.push(`${a.name} went from ${person(before, was.personId)} to ${person(after, a.personId)}`);
    }
    for (const m of a.members) if (was && !was.members.includes(m)) out.push(`${agentName(m)} joined ${a.name}`);
    for (const m of was?.members ?? []) if (!a.members.includes(m)) out.push(`${agentName(m)} left ${a.name}`);
  }
  for (const a of before.areas) if (!after.areas.some((x) => x.id === a.id)) out.push(`${a.name} was removed`);
  return out;
}

/** What changed in what an agent may use, by setting. */
export function accessChanges(before: unknown, after: unknown): string[] {
  const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? v as Record<string, unknown> : {});
  const b = obj(before), a = obj(after);
  const show = (v: unknown): string => (v === undefined ? 'none' : typeof v === 'string' ? v : JSON.stringify(v));
  return [...new Set([...Object.keys(b), ...Object.keys(a)])].filter((k) => JSON.stringify(b[k]) !== JSON.stringify(a[k])).map((k) => `${k}: ${show(b[k])}, now ${show(a[k])}`);
}
