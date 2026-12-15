import { Check, ClipboardList, Copy, FileCode2, MessageSquare, Plus, RotateCcw, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Task } from '@shared/domain/model';
import { approvedSpec, cleanSpec, specAsText, specVsDone } from '@shared/domain/ai/spec';
import type { SpecLists, TaskSpec } from '@shared/domain/ai/spec';
import { Button, Code, Field, Modal, Pill, TextArea, TextInput, cx } from '@/components/kit';
import { Spinner } from '@/components/ui/spinner';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * A especificação antes do código (ideia 4, 15/12), num modal: a folha que a IA
 * escreveu pelo card, para a pessoa mudar e aprovar antes de o agente de código
 * começar. Cada lista se edita ali mesmo; "Pedir outra versão" diz à IA o que
 * mudar. Nada sai do app: "Comentar no card" vai para "Para aprovar".
 */

const s = t.spec;
const SECTIONS: ReadonlyArray<keyof SpecLists> = ['changes', 'keeps', 'done', 'files', 'steps'];

const listsOf = (spec: TaskSpec | undefined): SpecLists => cleanSpec(spec ?? {});
const sameLists = (a: SpecLists, b: SpecLists): boolean => JSON.stringify(a) === JSON.stringify(b);

function when(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

/** Uma lista que se edita: cada item num campo, com tirar, e um campo para acrescentar. */
function EditableList({ section, items, onChange }: { section: keyof SpecLists; items: string[]; onChange: (items: string[]) => void }): ReactNode {
  const [adding, setAdding] = useState('');
  const id = useId();
  const check = section === 'done';
  const code = section === 'files';
  function add(): void {
    const text = adding.trim();
    if (!text) return;
    onChange([...items, text]);
    setAdding('');
  }
  return (
    <section className="flex min-w-0 flex-col gap-1.5" data-spec-section={section} aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className="text-sm font-semibold">
        {s.sections[section]}
      </h3>
      {items.length === 0 ? <p className="text-caption text-muted-foreground">{s.empty}</p> : null}
      <ul className="flex flex-col gap-1">
        {items.map((item, index) => (
          <li key={`${index}-${item}`} className="flex min-w-0 items-center gap-2">
            {check ? <Check aria-hidden className="size-4 shrink-0 text-success" /> : code ? <FileCode2 aria-hidden className="size-4 shrink-0 text-muted-foreground" /> : <span aria-hidden className="w-4 shrink-0 text-center text-muted-foreground">•</span>}
            <TextArea
              aria-label={`${s.sections[section]} ${index + 1}`}
              defaultValue={item}
              rows={1}
              grow
              className={cx('min-h-8 min-w-0 flex-1 resize-none py-1.5', code && 'font-mono text-xs')}
              onKeyDown={(event) => {
                // Enter confirma o item (como no campo de acrescentar); a linha quebra sozinha quando é longa.
                if (event.key === 'Enter') {
                  event.preventDefault();
                  event.currentTarget.blur();
                }
              }}
              onBlur={(event) => {
                const text = event.currentTarget.value.trim();
                if (text === item) return;
                onChange(text ? items.map((each, at) => (at === index ? text : each)) : items.filter((_, at) => at !== index));
              }}
            />
            <Button size="sm" variant="ghost" aria-label={s.remove(item)} icon={<X aria-hidden className="size-3.5" />} onClick={() => onChange(items.filter((_, at) => at !== index))} />
          </li>
        ))}
      </ul>
      <div className="flex min-w-0 items-center gap-2">
        <Plus aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <TextInput
          aria-label={`${s.add}: ${s.sections[section]}`}
          placeholder={s.placeholders[section]}
          value={adding}
          className={cx('h-8 min-w-0 flex-1', code && 'font-mono text-xs')}
          onChange={(event) => setAdding(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              add();
            }
          }}
        />
        <Button size="sm" variant="secondary" disabled={!adding.trim()} onClick={add}>
          {s.add}
        </Button>
      </div>
    </section>
  );
}

export function SpecDialog({ taskId, start = false }: { taskId: string; start?: boolean }): ReactNode {
  const { api, snapshot, close, notify } = useApp();
  const task = snapshot.tasks.find((each) => each.id === taskId);
  const spec = task?.spec;
  const [lists, setLists] = useState<SpecLists>(() => listsOf(spec));
  const [asking, setAsking] = useState(false);
  const [asked, setAsked] = useState('');
  const [busy, setBusy] = useState<'approve' | 'again' | 'skip' | 'card' | null>(null);
  const asked0 = useRef(false);
  const askId = useId();
  const writing = spec?.status === 'writing';

  // Sem folha (ou com uma que falhou), a IA escreve ao abrir: uma vez só.
  useEffect(() => {
    if (asked0.current || !task || (spec && spec.status !== 'failed')) return;
    asked0.current = true;
    void api.writeSpec(taskId).catch((error: unknown) => notify(error instanceof Error ? error.message : String(error)));
  }, [api, notify, spec, task, taskId]);

  // A folha nova (escrita ou reescrita) toma o lugar da que está na tela.
  const lastAt = useRef(spec?.at);
  useEffect(() => {
    if (!spec || spec.status === 'writing' || spec.at === lastAt.current) return;
    lastAt.current = spec.at;
    setLists(listsOf(spec));
  }, [spec]);
  useEffect(() => {
    if (spec && spec.status !== 'writing' && lastAt.current === undefined) lastAt.current = spec.at;
  }, [spec]);

  if (!task) return null;
  const approved = spec?.status === 'approved';
  const changed = spec ? !sameLists(lists, listsOf(spec)) : false;
  const ready = !writing && lists.changes.length > 0 && lists.done.length > 0;

  async function approve(): Promise<void> {
    setBusy('approve');
    try {
      await api.approveSpec(taskId, lists);
      if (start) {
        // O agente roda por minutos: começa e o modal fecha, o andamento aparece na linha dele.
        void api.startFix(taskId).catch((error: unknown) => notify(error instanceof Error ? error.message : String(error)));
        notify(s.started);
      }
      close();
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  }

  async function again(): Promise<void> {
    setBusy('again');
    try {
      if (changed) await api.saveSpec(taskId, lists);
      await api.writeSpec(taskId, asked.trim() || undefined);
      setAsking(false);
      setAsked('');
    } finally {
      setBusy(null);
    }
  }

  async function skip(): Promise<void> {
    setBusy('skip');
    try {
      void api.startFix(taskId).catch((error: unknown) => notify(error instanceof Error ? error.message : String(error)));
      notify(t.agentWork.started);
      close();
    } finally {
      setBusy(null);
    }
  }

  async function toCard(): Promise<void> {
    setBusy('card');
    try {
      await api.requestFromChat({ kind: 'card-comment', taskId, text: specAsText(lists, s.cardHeading, s.labels) }, s.toCard);
      notify(s.toCardAsked);
    } finally {
      setBusy(null);
    }
  }

  async function copy(): Promise<void> {
    await navigator.clipboard?.writeText(specAsText(lists, s.cardHeading, s.labels)).catch(() => undefined);
    notify(s.copied);
  }

  const footer = (
    <>
      {!writing && !asking ? (
        <Button variant="ghost" className="mr-auto" icon={<RotateCcw aria-hidden className="size-4" />} onClick={() => setAsking(true)}>
          {s.again}
        </Button>
      ) : null}
      {start && !writing ? (
        <Button variant="ghost" busy={busy === 'skip'} onClick={() => void skip()}>
          {s.skip}
        </Button>
      ) : null}
      {!start && approved && !changed ? (
        <>
          <Button variant="secondary" icon={<Copy aria-hidden className="size-4" />} onClick={() => void copy()}>
            {s.copy}
          </Button>
          {task.cardId ? (
            <Button variant="secondary" busy={busy === 'card'} icon={<MessageSquare aria-hidden className="size-4" />} onClick={() => void toCard()}>
              {s.toCard}
            </Button>
          ) : null}
        </>
      ) : null}
      {start || !approved || changed ? (
        <Button variant="primary" busy={busy === 'approve'} disabled={!ready} data-autofocus onClick={() => void approve()}>
          {start ? s.approveAndStart : s.approve}
        </Button>
      ) : (
        <Button variant="primary" onClick={close}>
          {s.close}
        </Button>
      )}
    </>
  );

  return (
    <Modal title={`${s.title}${task.cardId ? ` · #${task.cardId}` : ''}`} kind="agent" onClose={close} width="xl" footer={footer}>
      <div className="flex flex-col gap-5" data-spec-status={writing ? 'writing' : (spec?.status ?? 'none')}>
        <div className="flex flex-col gap-1">
          <p className="font-medium">{task.title}</p>
          <p className="text-sm text-muted-foreground">{s.intro}</p>
        </div>
        {writing ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground" aria-live="polite">
            <Spinner className="size-4" />
            {s.writing}
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
              {approved && spec?.approvedAt && !changed ? <Pill tone="ok">{s.approved(when(spec.approvedAt))}</Pill> : null}
              <span>{spec?.by === 'ai' ? s.byAi(spec.model) : s.byRules}</span>
              {spec?.problem ? <span className="text-warning">{spec.problem}</span> : null}
            </div>
            {changed && approved ? <p className="text-sm text-warning">{s.edited}</p> : null}
            <div className="grid gap-x-8 gap-y-5 md:grid-cols-2">
              {SECTIONS.map((section) => (
                <EditableList key={section} section={section} items={lists[section]} onChange={(items) => setLists({ ...lists, [section]: items })} />
              ))}
            </div>
            {lists.done.length > 0 ? <p className="text-caption text-muted-foreground">{s.criteriaNote(lists.done.length)}</p> : null}
            {asking ? (
              <Field label={s.againLabel} htmlFor={askId}>
                <div className="flex flex-col gap-2">
                  <TextArea id={askId} rows={2} grow value={asked} placeholder={s.againPlaceholder} onChange={(event) => setAsked(event.target.value)} />
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="primary" busy={busy === 'again'} onClick={() => void again()}>
                      {s.again}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>
                      {t.common.cancel}
                    </Button>
                  </div>
                </div>
              </Field>
            ) : null}
          </>
        )}
      </div>
    </Modal>
  );
}

/** Na linha do agente de código: a folha aprovada (ou o convite para escrever uma), com o botão que abre o modal. */
export function SpecLine({ task }: { task: Task }): ReactNode {
  const { open } = useApp();
  const spec = task.spec;
  if (!spec) return null;
  return (
    <p className="flex flex-wrap items-center gap-2 text-sm" data-spec-line={spec.status}>
      <ClipboardList aria-hidden className="size-4 text-muted-foreground" />
      {spec.status === 'approved' ? <Pill tone="ok">{s.approvedShort}</Pill> : <span className="text-muted-foreground">{spec.status === 'writing' ? s.writing : s.title}</span>}
      <Button size="sm" variant="ghost" onClick={() => open({ kind: 'spec', taskId: task.id })}>
        {s.open}
      </Button>
    </p>
  );
}

/** Prometido × feito: os arquivos da folha aprovada ao lado dos que a correção mudou, e os critérios para conferir. */
export function PromisedVsDone({ task }: { task: Task }): ReactNode {
  const spec = approvedSpec(task);
  const changed = (task.fix?.branches ?? []).flatMap((branch) => branch.changedFiles.map((file) => `${branch.repository}:${file}`));
  if (!spec || changed.length === 0) return null;
  const result = specVsDone(spec, changed);
  const p = s.promised;
  return (
    <section className="flex flex-col gap-2 rounded-md border border-border p-3" aria-label={p.title} data-promised>
      <h4 className="text-sm font-semibold">{p.title}</h4>
      {spec.files.length > 0 ? <p className="text-sm">{p.kept(result.kept.length, spec.files.length)}</p> : null}
      {result.missing.length > 0 ? (
        <div className="flex flex-col gap-1">
          <p className="text-caption text-muted-foreground">{p.missing}</p>
          <div className="flex flex-wrap gap-1">
            {result.missing.map((file) => (
              <Code key={file} className="text-xs">
                {file.split(':').pop()}
              </Code>
            ))}
          </div>
        </div>
      ) : null}
      {result.extra.length > 0 ? (
        <div className="flex flex-col gap-1">
          <p className="text-caption text-warning">{p.extra}</p>
          <div className="flex flex-wrap gap-1">
            {result.extra.map((file) => (
              <Code key={file} className="text-xs">
                {file.split(':').pop()}
              </Code>
            ))}
          </div>
        </div>
      ) : (
        <p className="text-caption text-muted-foreground">{p.noExtra}</p>
      )}
      <div className="flex flex-col gap-1">
        <p className="text-caption text-muted-foreground">{p.done}</p>
        <ul className="flex flex-col gap-0.5 text-sm">
          {result.done.map((line) => (
            <li key={line} className="flex gap-2">
              <Check aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
              {line}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
