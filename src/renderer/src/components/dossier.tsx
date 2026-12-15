import { FileText, Paperclip } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { Task } from '@shared/domain/model';
import { dossierFileName, dossierOf, dossierState } from '@shared/domain/tasks/dossier';
import type { Dossier } from '@shared/domain/tasks/dossier';
import { dayAndTime } from '@shared/presentation/format/dates';
import { Button, Modal, Panel, PanelHeader, Pill } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * O dossiê da tarefa (ideia 7, dez/2026) na aba Detalhes: uma linha com o que
 * ele tem e a versão no card, e "Ver e anexar", que abre um modal com o que
 * vai para o card. Só o "Anexar" do modal escreve no Azure.
 */
export function DossierPanel({ task }: { task: Task }): ReactNode {
  const { snapshot, now, features } = useApp();
  const d = t.dossier;
  const headingId = useId();
  const [open, setOpen] = useState(false);
  const dossier = useMemo(() => dossierOf(task, snapshot), [task, snapshot]);
  const state = dossierState(task, dossier);
  // Sem Azure ou sem card não há onde anexar: o bloco nem aparece (menos coisa na tela).
  if (!features.azure || task.cardId === undefined || !task.card) return null;
  // O botão nunca fica parado sem dizer por quê.
  const blocked = dossier.parts === 0 ? d.nothing : null;
  return (
    <Panel aria-labelledby={headingId}>
      <PanelHeader id={headingId} title={d.title} />
      <div className="flex flex-col gap-3 px-5 pb-5">
        <p className="text-sm text-muted-foreground">{d.intro}</p>
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <Pill tone={dossier.parts > 0 ? 'info' : 'neutral'}>{d.parts(dossier.parts)}</Pill>
          {state.attached ? <span className="text-muted-foreground">{d.attached(state.attached.version, dayAndTime(state.attached.at, now).toLowerCase())}</span> : <span className="text-muted-foreground">{d.notAttached}</span>}
          {state.outdated ? <Pill tone="warn">{d.outdated}</Pill> : null}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant={state.outdated || !state.attached ? 'primary' : 'secondary'} icon={<FileText aria-hidden className="size-3.5" />} disabled={dossier.parts === 0} onClick={() => setOpen(true)}>
            {d.open}
          </Button>
          {blocked ? <span className="text-caption text-muted-foreground">{blocked}</span> : null}
        </div>
      </div>
      {open ? <DossierModal task={task} dossier={dossier} version={state.next} blocked={blocked} onClose={() => setOpen(false)} /> : null}
    </Panel>
  );
}

function DossierModal({ task, dossier, version, blocked, onClose }: { task: Task; dossier: Dossier; version: number; blocked: string | null; onClose: () => void }): ReactNode {
  const { api, notify } = useApp();
  const d = t.dossier;
  const w = d.words;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function attach(): Promise<void> {
    setBusy(true);
    setProblem(null);
    try {
      await api.attachDossier(task.id);
      notify(d.done(dossierFileName(task, version)));
      onClose();
    } catch (error) {
      setProblem(String((error as Error)?.message ?? error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={`${d.title} · ${task.cardId === undefined ? task.title : `#${task.cardId}`}`}
      onClose={onClose}
      width="lg"
      kind="card"
      footer={
        <>
          {blocked ? <span className="mr-auto text-caption text-muted-foreground">{blocked}</span> : version > 1 ? <span className="mr-auto text-caption text-muted-foreground">{d.previous}</span> : null}
          <Button variant="primary" busy={busy} disabled={Boolean(blocked)} icon={<Paperclip aria-hidden className="size-4" />} onClick={() => void attach()}>
            {busy ? d.attaching : d.attach(version)}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <p className="text-sm text-muted-foreground">{d.modalIntro}</p>
        {dossier.spec ? (
          <Section title={w.spec} note={dossier.spec.approved ? w.specApproved : w.specReady}>
            <Items title={w.changes} items={dossier.spec.changes} />
            <Items title={w.keeps} items={dossier.spec.keeps} />
            <Items title={w.done} items={dossier.spec.done} />
          </Section>
        ) : null}
        {dossier.premortem ? (
          <Section title={w.premortem(dossier.premortem.release)}>
            <ul className="flex flex-col gap-2">
              {dossier.premortem.risks.map((risk) => (
                <li key={risk.title} className="border-l-2 border-warning pl-3 text-sm">
                  <span className="font-medium">{risk.title}</span> <span className="text-caption text-muted-foreground">· {w.likelihood[risk.likelihood]}</span>
                  <p className="text-muted-foreground">
                    {w.how}: {risk.how}
                  </p>
                </li>
              ))}
            </ul>
          </Section>
        ) : null}
        {dossier.decisions.length > 0 ? (
          <Section title={w.decisions}>
            <ul className="list-disc pl-5 text-sm">
              {dossier.decisions.map((each) => (
                <li key={`${each.at}-${each.text}`}>
                  {each.text} <span className="text-caption text-muted-foreground">· {w.decisionFrom[each.from]}</span>
                </li>
              ))}
            </ul>
          </Section>
        ) : null}
        {dossier.tests ? (
          <Section title={w.tests} {...(dossier.tests.result ? { note: w.result[dossier.tests.result.status] } : {})}>
            <Items title={w.acceptance} items={dossier.tests.acceptance} />
            <Items title={w.cases} items={dossier.tests.cases.map((each) => each.title)} />
          </Section>
        ) : null}
        {problem ? (
          <p role="alert" className="text-sm text-destructive">
            {problem}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }): ReactNode {
  return (
    <section className="flex flex-col gap-2 border-t border-border pt-3 first:border-t-0 first:pt-0">
      <h3 className="flex flex-wrap items-baseline gap-2 font-heading text-base font-semibold">
        {title}
        {note ? <span className="text-caption font-normal text-muted-foreground">{note}</span> : null}
      </h3>
      {children}
    </section>
  );
}

/** Uma lista curta: até 5 itens, e quantos mais ficaram de fora (no anexo vão todos). */
function Items({ title, items }: { title: string; items: readonly string[] }): ReactNode {
  if (items.length === 0) return null;
  const shown = items.slice(0, 5);
  return (
    <div className="flex flex-col gap-1">
      <span className="text-caption font-semibold text-muted-foreground">{title}</span>
      <ul className="list-disc pl-5 text-sm">
        {shown.map((item) => (
          <li key={item}>{item}</li>
        ))}
        {items.length > shown.length ? <li className="list-none text-caption text-muted-foreground">+ {items.length - shown.length}</li> : null}
      </ul>
    </div>
  );
}
