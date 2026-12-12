import { ArrowDown, ArrowUp, ArrowUpRight, Plus, Scissors, Sparkles, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import type { Task } from '@shared/domain/model';
import { MAX_SLICES, cleanOrder, isBigTask, sliceWaves } from '@shared/domain/tasks/slicing';
import type { CardSlice } from '@shared/domain/tasks/slicing';
import { Button, Modal, Panel, PanelHeader, Pill, Select, TextArea, TextInput, cx, useDismiss } from '@/components/kit';
import { HelpTip } from '@/components/help';
import { Checkbox } from '@/components/ui/checkbox';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

const s = t.parallel.slicing;

/** As partes em levas, numa linha cada: o que está na mesma leva anda junto. */
function Waves({ slices, created }: { slices: readonly CardSlice[]; created?: ReadonlyArray<{ sliceId: string; cardId: number; url: string }> }): ReactNode {
  const waves = sliceWaves(slices);
  return (
    <ol className="flex flex-col gap-3">
      {waves.map((wave, index) => (
        <li key={index} className="flex flex-col gap-1.5">
          <span className={cx('text-caption font-medium', index === 0 ? 'text-success' : 'text-muted-foreground')}>{s.wave(index + 1)}</span>
          <ul className="flex flex-wrap gap-2">
            {wave.map((slice) => {
              const made = created?.find((each) => each.sliceId === slice.id);
              return (
                <li key={slice.id} className="flex min-w-0 max-w-full items-center gap-2 rounded-md border border-border bg-card px-3 py-1.5 text-sm">
                  {made ? (
                    <a href={made.url} target="_blank" rel="noreferrer" className="inline-flex min-w-0 items-center gap-1 hover:underline">
                      <span className="text-muted-foreground">#{made.cardId}</span>
                      <span className="truncate">{slice.title}</span>
                      <ArrowUpRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                    </a>
                  ) : (
                    <span className="truncate">{slice.title}</span>
                  )}
                  <span className="shrink-0 text-caption text-muted-foreground">{s.size[slice.size]}</span>
                </li>
              );
            })}
          </ul>
        </li>
      ))}
    </ol>
  );
}

/**
 * "Fatiar o card grande", na tarefa: aparece num card grande (feature, muitos
 * critérios, estimativa longa). Propõe as partes, mostra em levas e leva para
 * a revisão antes de criar os cards.
 */
export function SlicingPanel({ task }: { task: Task }): ReactNode {
  const { api, open, features } = useApp();
  const [busy, setBusy] = useState(false);
  const slicing = task.slicing;
  if (!slicing && (!isBigTask(task) || task.cardId === undefined || !features.cards)) return null;
  const propose = (): void => {
    setBusy(true);
    void api.proposeSlices(task.id).finally(() => setBusy(false));
  };
  const writing = busy || slicing?.status === 'writing';
  return (
    <Panel aria-labelledby={`slicing-${task.id}`} data-testid="slicing-panel">
      <PanelHeader
        id={`slicing-${task.id}`}
        title={s.title}
        action={
          <span className="flex items-center gap-2">
            {slicing && slicing.status !== 'writing' && slicing.slices.length > 0 ? (
              <Pill tone={slicing.status === 'created' ? 'ok' : 'info'} icon={slicing.by === 'ai' ? <Sparkles aria-hidden className="size-3.5" /> : undefined}>
                {slicing.status === 'created' ? s.created(slicing.created?.length ?? 0) : s.ready(slicing.slices.length)}
              </Pill>
            ) : null}
            <HelpTip topic="slicing" />
          </span>
        }
      />
      <div className="flex flex-col gap-4 px-5 pb-5">
        {!slicing || slicing.status === 'failed' || writing ? <p className="text-muted-foreground">{s.intro}</p> : null}
        {slicing?.status === 'failed' && slicing.problem ? (
          <p role="alert" className="text-sm text-destructive">
            {slicing.problem}
          </p>
        ) : null}
        {writing ? (
          <p role="status" className="text-sm text-muted-foreground">
            {s.proposing}
          </p>
        ) : null}
        {slicing && !writing && slicing.slices.length > 0 ? (
          <>
            {slicing.why ? <p className="text-sm">{slicing.why}</p> : null}
            <p className="text-caption text-muted-foreground">{s.waves(sliceWaves(slicing.slices).length)}</p>
            <Waves slices={slicing.slices} created={slicing.created} />
            {slicing.problem && slicing.status === 'ready' ? (
              <p role="alert" className="text-sm text-destructive">
                {slicing.problem}
              </p>
            ) : null}
            {slicing.status === 'created' ? <p className="text-caption text-muted-foreground">{s.createdNote}</p> : null}
          </>
        ) : null}
        {slicing?.status === 'created' ? null : (
          <div className="flex flex-wrap gap-2">
            {slicing?.status === 'ready' ? (
              <Button variant="primary" icon={<Scissors aria-hidden className="size-4" />} onClick={() => open({ kind: 'slices', taskId: task.id })}>
                {s.review}
              </Button>
            ) : null}
            <Button variant={slicing?.status === 'ready' ? 'secondary' : 'primary'} busy={writing} icon={<Sparkles aria-hidden className="size-4" />} onClick={propose}>
              {slicing?.status === 'ready' || slicing?.status === 'failed' ? s.again : s.propose}
            </Button>
            {slicing && !writing ? (
              <Button variant="ghost" onClick={() => void api.dismissSlices(task.id)}>
                {s.dismiss}
              </Button>
            ) : null}
          </div>
        )}
      </div>
    </Panel>
  );
}

/** Uma parte, para mudar: título, o que entrega, critérios, tamanho e de quais depende. */
function SliceEditor({
  slice,
  index,
  all,
  onChange,
  onMove,
  onRemove,
}: {
  slice: CardSlice;
  index: number;
  all: readonly CardSlice[];
  onChange: (next: CardSlice) => void;
  onMove: (delta: -1 | 1) => void;
  onRemove: () => void;
}): ReactNode {
  const d = s.dialog;
  const id = useId();
  const before = all.slice(0, index);
  return (
    <li className="flex flex-col gap-3 rounded-lg border border-border p-4" data-slice={slice.id}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{d.part(index + 1)}</h3>
        <span className="flex items-center gap-1">
          <Button size="sm" variant="ghost" aria-label={`${d.up}: ${d.part(index + 1)}`} disabled={index === 0} onClick={() => onMove(-1)} icon={<ArrowUp aria-hidden className="size-4" />} />
          <Button size="sm" variant="ghost" aria-label={`${d.down}: ${d.part(index + 1)}`} disabled={index === all.length - 1} onClick={() => onMove(1)} icon={<ArrowDown aria-hidden className="size-4" />} />
          <Button size="sm" variant="ghost" aria-label={`${d.remove}: ${d.part(index + 1)}`} disabled={all.length <= 2} onClick={onRemove} icon={<Trash2 aria-hidden className="size-4" />} />
        </span>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-title`} className="text-sm font-medium">
          {d.name}
        </label>
        <TextInput id={`${id}-title`} value={slice.title} onChange={(event) => onChange({ ...slice, title: event.target.value })} />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-summary`} className="text-sm font-medium">
          {d.summary}
        </label>
        <TextArea grow id={`${id}-summary`} className="min-h-16" value={slice.summary} onChange={(event) => onChange({ ...slice, summary: event.target.value })} />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-criteria`} className="text-sm font-medium">
          {d.criteria}
        </label>
        <TextArea grow id={`${id}-criteria`} className="min-h-16" value={slice.acceptance.join('\n')} onChange={(event) => onChange({ ...slice, acceptance: event.target.value.split('\n') })} />
      </div>
      <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-size`} className="text-sm font-medium">
            {d.sizeLabel}
          </label>
          <Select id={`${id}-size`} value={slice.size} onChange={(event) => onChange({ ...slice, size: event.target.value === 'M' ? 'M' : 'P' })}>
            <option value="P">{s.size.P}</option>
            <option value="M">{s.size.M}</option>
          </Select>
        </div>
        <fieldset className="flex min-w-0 flex-1 flex-col gap-1.5">
          <legend className="mb-1.5 text-sm font-medium">{d.after}</legend>
          {before.length === 0 ? <span className="text-sm text-muted-foreground">{d.afterNone}</span> : null}
          {before.map((other, position) => {
            const checkId = `${id}-after-${other.id}`;
            return (
              <span key={other.id} className="flex items-center gap-2 text-sm">
                <Checkbox
                  id={checkId}
                  checked={slice.after.includes(other.id)}
                  onCheckedChange={(checked) => onChange({ ...slice, after: checked === true ? [...slice.after, other.id] : slice.after.filter((each) => each !== other.id) })}
                />
                <label htmlFor={checkId} className="min-w-0 truncate">
                  {d.part(position + 1)}: {other.title}
                </label>
              </span>
            );
          })}
        </fieldset>
      </div>
    </li>
  );
}

/** As partes para rever antes de criar os cards: tudo se muda aqui, e nada vai para o Azure sem "Criar". */
export function SlicesDialog({ taskId }: { taskId: string }): ReactNode {
  const { api, snapshot, close, notify } = useApp();
  const task = snapshot.tasks.find((each) => each.id === taskId);
  const [slices, setSlices] = useState<CardSlice[]>(() => task?.slicing?.slices ?? []);
  const [busy, setBusy] = useState<'save' | 'create' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const dismiss = useDismiss();
  if (!task?.slicing) return null;
  const d = s.dialog;
  // Os ids seguem a posição, para "depois de" sempre apontar para uma parte de antes.
  const renumber = (list: readonly CardSlice[]): CardSlice[] => {
    const ids = new Map(list.map((slice, index) => [slice.id, `s${index + 1}`]));
    return cleanOrder(list.map((slice) => ({ ...slice, id: ids.get(slice.id)!, after: slice.after.flatMap((id) => (ids.has(id) ? [ids.get(id)!] : [])) })));
  };
  const change = (index: number, next: CardSlice): void => setSlices((current) => current.map((slice, position) => (position === index ? next : slice)));
  const move = (index: number, delta: -1 | 1): void =>
    setSlices((current) => {
      const next = [...current];
      const [taken] = next.splice(index, 1);
      next.splice(index + delta, 0, taken!);
      return renumber(next);
    });
  const remove = (index: number): void => setSlices((current) => renumber(current.filter((_, position) => position !== index)));
  const add = (): void => setSlices((current) => renumber([...current, { id: `s${current.length + 1}`, title: d.newTitle, summary: '', acceptance: [], after: [], size: 'P' }]));
  const save = async (): Promise<void> => {
    setBusy('save');
    await api.saveSlices(taskId, slices);
    setBusy(null);
    dismiss();
  };
  const create = async (): Promise<void> => {
    setBusy('create');
    setProblem(null);
    try {
      await api.saveSlices(taskId, slices);
      const result = await api.createSlices(taskId);
      notify(s.created(result.created));
      dismiss();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  };
  const valid = slices.filter((slice) => slice.title.trim()).length;
  return (
    <Modal
      title={`${d.title}: ${task.cardId !== undefined ? `#${task.cardId} ` : ''}${task.title}`}
      onClose={close}
      width="lg"
      footer={
        <>
          <Button variant="ghost" busy={busy === 'save'} disabled={busy !== null} onClick={() => void save()}>
            {d.save}
          </Button>
          <Button variant="primary" busy={busy === 'create'} disabled={busy !== null || valid < 2} icon={<Scissors aria-hidden className="size-4" />} onClick={() => void create()}>
            {busy === 'create' ? d.creating : d.create(valid)}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">{d.intro}</p>
        {task.slicing.cardType ? <p className="text-caption text-muted-foreground">{d.type(task.slicing.cardType)}</p> : null}
        <ol className="flex flex-col gap-3">
          {slices.map((slice, index) => (
            <SliceEditor key={slice.id} slice={slice} index={index} all={slices} onChange={(next) => change(index, next)} onMove={(delta) => move(index, delta)} onRemove={() => remove(index)} />
          ))}
        </ol>
        {slices.length < MAX_SLICES ? (
          <Button variant="secondary" icon={<Plus aria-hidden className="size-4" />} onClick={add} className="self-start">
            {d.add}
          </Button>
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
