import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { OfficeFile, OfficeFileView, OfficeView } from '@shared/officeDoor';
import { PixelButton } from '@/components/PixelButton';
import { fieldLabel } from '@/components/fieldText';
import { Empty, Face, Words, card, hint, problem, useWhen } from './parts';

/** Each agent's own folder: open a file here, or save a copy where this
 *  person runs the area. */
export function FilesPane({ view, here, agent, setAgent }: { view: OfficeView; here: boolean; agent: string | null; setAgent: (id: string) => void }) {
  const { t } = useTranslation();
  const now = view.agents.find((a) => a.id === agent) ?? view.agents[0];
  if (!now) return <Empty>{t('staff.noAgents')}</Empty>;
  return (
    <div style={{ height: '100%', display: 'flex' }}>
      <nav aria-label={t('staff.agents')} style={{ width: 220, flexShrink: 0, overflowY: 'auto', padding: '0 0 24px 22px' }}>
        {view.areas.map((area) => {
          const team = view.agents.filter((a) => a.areaId === area.id);
          return (
            <div key={area.id} style={{ marginBottom: 16 }}>
              <h2 dir="auto" style={{ margin: '4px 10px 4px', ...fieldLabel, fontFamily: 'var(--cth-font-ui)', color: 'var(--cth-ink-3)', overflowWrap: 'anywhere' }}>{area.runs ? area.name : t('staff.viewOnly', { area: area.name })}</h2>
              {team.map((a) => (
                <button key={a.id} type="button" className="cth-staff-tab" aria-current={a.id === now.id || undefined} onClick={() => setAgent(a.id)} style={{ height: 'auto', minHeight: 44 }}>
                  <Face agent={a} size={28} />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span dir="auto" style={{ display: 'block', overflowWrap: 'anywhere' }}>{a.name}</span>
                    <span style={{ ...hint, display: 'block', fontWeight: 400, fontSize: 11.5, lineHeight: '15px' }}>{t(`staff.now.${a.now}`)}</span>
                  </span>
                </button>
              ))}
            </div>
          );
        })}
      </nav>
      <Folder key={now.id} agent={now.id} name={now.name} here={here} />
    </div>
  );
}

function Folder({ agent, name, here }: { agent: string; name: string; here: boolean }) {
  const { t } = useTranslation();
  const when = useWhen();
  const [files, setFiles] = useState<OfficeFile[] | null>(null);
  const [open, setOpen] = useState<{ file: OfficeFile; view: OfficeFileView | null } | null>(null);
  const [failed, setFailed] = useState<false | string>(false);
  const read = (): void => { void window.staff.ask('files', { agent }).then((r) => { if (r.ok && r.files) { setFiles(r.files); setFailed(false); } else setFailed('staff.fileFailed'); }); };
  useEffect(() => { if (here) read(); }, [here, agent]);
  const show = async (file: OfficeFile): Promise<void> => {
    setOpen({ file, view: null });
    setFailed(false);
    const r = await window.staff.ask('file', { agent, path: file.path });
    // The office can't be reached, or is still busy with their last one.
    if (!r.ok) { setOpen((o) => (o?.file === file ? null : o)); setFailed('staff.fileFailed'); return; }
    setOpen((o) => (o?.file === file ? { file, view: r.file ?? { ok: false, why: 'gone' } } : o));
  };
  const save = async (file: OfficeFile): Promise<void> => { setFailed(false); const r = await window.staff.get('download', { agent, path: file.path }); if (!r.ok && r.why !== 'cancelled') setFailed(r.why === 'runs' || r.why === 'busy' ? `staff.needFailed.${r.why}` : 'staff.fileFailed'); };
  if (open) {
    const v = open.view;
    return (
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', padding: '0 32px 0 22px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, paddingBottom: 12 }}>
          <PixelButton variant="secondary" size="sm" onClick={() => setOpen(null)}>{t('common.back')}</PixelButton>
          <span dir="auto" style={{ flex: 1, minWidth: 0, fontSize: 13.5, fontWeight: 600, overflowWrap: 'anywhere' }}>{open.file.name}</span>
          {open.file.canDownload && <PixelButton size="sm" disabled={!here} onClick={() => void save(open.file)}>{t('staff.download')}</PixelButton>}
        </div>
        {failed && <div role="alert" style={{ ...problem, paddingBottom: 8 }}>{t(failed)}</div>}
        <div style={{ ...card, flex: 1, minHeight: 0, marginBottom: 24, overflow: 'auto', padding: 22, boxSizing: 'border-box' }}>
          {!v ? <span role="status" style={hint}>{t('staff.opening')}</span>
            : !v.ok ? <Empty>{t(v.why === 'cantShow' && open.file.canDownload ? 'staff.fileDownloadIt' : `staff.file.${v.why}`)}</Empty>
              : v.kind === 'image' ? <img src={`data:${v.type};base64,${v.data}`} alt={open.file.name} style={{ maxWidth: '100%', display: 'block' }} />
                : v.kind === 'markdown' ? <Words text={v.text} page />
                  : <pre dir="auto" style={{ margin: 0, fontFamily: 'var(--cth-font-mono)', fontSize: 12.5, lineHeight: '19px', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{v.text}</pre>}
          {v?.ok && v.kind !== 'image' && v.cut && <p style={hint}>{t('staff.fileCut')}</p>}
        </div>
      </div>
    );
  }
  return (
    <div style={{ flex: 1, minWidth: 0, overflowY: 'auto', padding: '0 32px 32px 22px' }}>
      {failed && here && <div role="alert" style={{ ...problem, paddingBottom: 8 }}>{t(failed)}</div>}
      {files && !files.length && <Empty>{t('staff.noFiles', { name })}</Empty>}
      {!!files?.length && (
        <div style={{ ...card, overflow: 'clip' }}>
          {files.map((f, i) => {
            const dir = f.path.slice(0, -f.name.length).replace(/\/$/, '');
            return (
              <button key={f.path} type="button" className="cth-staff-row" disabled={!here} onClick={() => void show(f)} style={i ? { borderTop: '1px solid var(--cth-line)' } : undefined}>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span dir="auto" style={{ display: 'block', fontSize: 13.5, lineHeight: '19px', overflowWrap: 'anywhere' }}>{f.name}</span>
                  {dir && <span dir="auto" style={{ ...hint, display: 'block' }}>{dir}</span>}
                </span>
                <span style={{ ...hint, flexShrink: 0 }}>{when(f.at)}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
