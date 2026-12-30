import { useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useStore } from '@/store/store';
import { UNDO_MS, itemLine, shownName, type ApprovedItem, type DraftItem, type OntologyDecision, type OntologyView } from '@shared/ontology';
import { PixelButton } from './PixelButton';

/**
 * Old rules a newer one takes the place of (docs/designs/dictionary-replace-rules.md):
 * the ticks under a new rule, the one card for those already here, and Undo.
 * The approved words show in full: nobody retires a rule from a summary.
 */

/** Each old rule with a real checkbox: ticked goes, unticked stays. */
export function OldRuleTicks({ rules, off, onToggle, disabled, page = false }: { rules: ApprovedItem[]; off: string[]; onToggle: (id: string) => void; disabled?: boolean; page?: boolean }) {
  return (
    <ul role="list" data-old-rules="" style={{ listStyle: 'none', margin: '6px 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
      {rules.map((r) => {
        const on = !off.includes(r.id);
        return (
          <li key={r.id}>
            <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, cursor: disabled ? 'default' : 'pointer', fontSize: page ? 14 : 12.5, lineHeight: page ? '21px' : '18px', color: on ? 'var(--cth-ink-2)' : 'var(--cth-ink)' }}>
              <input type="checkbox" checked={on} disabled={disabled} onChange={() => onToggle(r.id)} style={{ flexShrink: 0, width: 15, height: 15, margin: page ? '3px 0 0' : '1.5px 0 0', accentColor: 'var(--cth-indigo)' }} />
              <span dir="auto" style={{ minWidth: 0, overflowWrap: 'anywhere', textDecorationLine: on ? 'line-through' : 'none', textDecorationColor: 'var(--cth-ink-3)' }}>{shownName(itemLine(r, rules))}</span>
            </label>
          </li>
        );
      })}
    </ul>
  );
}

/** A retirement whose newer rule holds: it belongs on the one cleanup card. */
export const isOldRule = (d: DraftItem | undefined, view: OntologyView | null): d is DraftItem =>
  d?.op === 'retire' && !!view && view.approved.some((i) => i.id === d.newer) && view.approved.some((i) => i.id === d.target);

/** Drafts as the owner counts them: all old rules are one thing to decide. */
export const toDecide = (drafts: DraftItem[], view: OntologyView | null): DraftItem[] => {
  const first = drafts.find((d) => isOldRule(d, view));
  return drafts.filter((d) => d === first || !isOldRule(d, view));
};

/** What was done with old rules, as one line. */
export function useOldRulesDone(): (d: { retired?: number; kept?: number }) => string {
  const { t } = useTranslation();
  return ({ retired = 0, kept = 0 }) => [retired && t('ontology.old.retired', { count: retired }), kept && t('ontology.old.kept', { count: kept })].filter(Boolean).join(' ');
}

/** Every old rule under the newer one that holds, with one answer for all. */
export function OldRulesBlock({ drafts, view, onDecided, page = false, result }: { drafts: DraftItem[]; view: OntologyView; onDecided: () => void; page?: boolean; result?: ReactNode }) {
  const { t } = useTranslation();
  const [off, setOff] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const note = useStore((s) => s.noteOntologyDecision);
  const done = useOldRulesDone();
  const rule = (id?: string): ApprovedItem => view.approved.find((i) => i.id === id)!;
  const groups = [...new Set(drafts.map((d) => d.newer!))].map((newer) => ({ newer: rule(newer), old: drafts.filter((d) => d.newer === newer).map((d) => rule(d.target)) }));
  const ticked = drafts.filter((d) => !off.includes(d.target!));

  const answer = async (retire: DraftItem[]): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const r = await window.cth.ontologyCleanup(retire.map((d) => ({ id: d.id, version: rule(d.target).version })), drafts.filter((d) => !retire.includes(d)).map((d) => d.id)).catch(() => null);
    setBusy(false);
    if (r?.ok) {
      const name = done(r);
      const until = Date.now() + UNDO_MS;
      for (const d of drafts) if (!r.left?.includes(d.id)) note(d.id, { how: retire.includes(d) ? 'retired' : 'kept', name, undo: r.undo, until });
    }
    if (!r?.ok) setError(t(r?.error === 'gone' ? 'ontology.old.changed' : 'ontology.card.failed'));
    onDecided();
  };

  const size = page ? 'lg' as const : 'sm' as const;
  return (
    <div data-old-rules-card="" style={page ? { flex: 1, display: 'flex', flexDirection: 'column' } : { marginTop: 10 }}>
      <div tabIndex={!page && groups.length > 3 ? 0 : undefined} style={{ display: 'flex', flexDirection: 'column', gap: 8, ...(!page && groups.length > 3 ? { maxHeight: 420, overflowY: 'auto' } : {}) }}>
        {groups.map(({ newer, old }) => (
          <section key={newer.id} style={{ flexShrink: 0, padding: page ? '14px 16px' : '10px 12px', borderRadius: 'var(--cth-r-lg)', background: 'var(--cth-bg)' }}>
            <div style={oldLabel}>{t('ontology.old.follow')}</div>
            <div dir="auto" style={{ marginTop: 2, fontSize: page ? 15 : 13, lineHeight: page ? '22px' : '18px', fontWeight: 600, color: 'var(--cth-ink)', overflowWrap: 'anywhere' }}>{shownName(itemLine(newer, view.approved))}</div>
            <div style={{ height: 2 }} />
            <OldRuleTicks rules={old} off={off} page={page} disabled={busy || !!result} onToggle={(id) => setOff((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]))} />
          </section>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: page ? 'auto' : 10, paddingTop: page ? 24 : 0 }}>
        {result ?? <>
          <PixelButton variant="primary" size={size} disabled={busy || !ticked.length} onClick={() => void answer(ticked)}>{t('ontology.old.retire', { count: ticked.length })}</PixelButton>
          <PixelButton variant="secondary" size={size} disabled={busy} onClick={() => void answer([])}>{t('ontology.old.keepAll', { count: drafts.length })}</PixelButton>
        </>}
      </div>
      {error && <div role="alert" style={{ marginTop: 6, fontSize: 12, lineHeight: '16px', color: 'var(--cth-coral-text)' }}>{error}</div>}
    </div>
  );
}

/** Take a decision back. True when it was; its drafts then ask again. */
export function useUndo(): { failed: string | null; undo: (id: string) => Promise<boolean> } {
  const [failed, setFailed] = useState<string | null>(null);
  const forget = useStore((s) => s.forgetOntologyDecision);
  return { failed, undo: async (id) => {
    const r = await window.cth.ontologyUndo(id).catch(() => null);
    if (r?.ok) forget(id); else setFailed(id);
    return !!r?.ok;
  } };
}

/** What was just decided on a card, with Undo while Michael has not been told. */
export function UndoLine({ words, failed, onUndo }: { words: string; failed: boolean; onUndo: () => void }) {
  const { t } = useTranslation();
  return (
    <div data-undo-line="" role="status" style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 10, padding: '8px 12px', borderRadius: 'var(--cth-r-lg)', background: 'var(--cth-green-soft)', fontSize: 12.5, lineHeight: '18px', fontWeight: 600, color: 'var(--cth-green-text)' }}>
      <span style={{ flex: 1, minWidth: 0 }}>{words}{failed && ` ${t('ontology.old.undoLate')}`}</span>
      {!failed && <button type="button" onClick={onUndo} style={undoLink}>{t('ontology.old.undo')}</button>}
    </div>
  );
}

/** The decisions on these drafts that can still be taken back now, one row for each press. */
export const undoable = (ids: string[], decided: Record<string, OntologyDecision>): Array<OntologyDecision & { undo: string }> =>
  ids.flatMap((id) => (decided[id]?.undo ? [decided[id] as OntologyDecision & { undo: string }] : [])).filter((d, i, all) => all.findIndex((x) => x.undo === d.undo) === i);

export const oldLabel: CSSProperties = { fontSize: 11.5, lineHeight: '16px', color: 'var(--cth-ink-3)' };
export const undoLink: CSSProperties = { flexShrink: 0, padding: 0, border: 'none', background: 'transparent', cursor: 'pointer', fontFamily: 'var(--cth-font-ui)', fontSize: 'inherit', fontWeight: 600, color: 'inherit', textDecoration: 'underline', textUnderlineOffset: 2 };
