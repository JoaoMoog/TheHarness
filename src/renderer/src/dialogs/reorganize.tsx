import { BookmarkCheck, CheckCheck, CircleCheck, CircleX, Clock, MessagesSquare, SendHorizontal, Sparkles } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { ReorgChange, ReorgMemory, ReorgOption, ReorgQuestion, ReorgRemember, ReorgSession } from '@shared/domain/tasks/reorganize';
import { KEEP_DAYS, mergeChanges } from '@shared/domain/tasks/reorganize';
import { Button, Disclosure, Modal, TextArea, ToneIcon, cx, useDismiss } from '@/components/kit';
import { Checkbox } from '@/components/ui/checkbox';
import { Spinner } from '@/components/ui/spinner';
import { VoiceInput } from '@/components/voice-input';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * "Reorganizar o board": uma conversa num modal, com o Maestro fazendo o
 * papel do PO. Ele lê os cards da pessoa, conta o panorama e passa por cada
 * ponto desatualizado com botões de resposta (ou com o que ela escrever ou
 * falar). No fim, a lista das mudanças propostas: ela desmarca o que não
 * quiser e aprova ali (vai para o Azure agora) ou deixa em "Para aprovar".
 * O que ela responde ("não sou responsável", "deixar como está", um recado)
 * fica guardado neste computador para a próxima conversa ("O que eu lembro").
 */

const r = t.reorganize;

/** Uma fala na conversa. */
type Line = { id: string; from: 'maestro' | 'me'; text: string; note?: string };

type Stage =
  | { kind: 'reading' }
  | { kind: 'talking'; session: ReorgSession }
  | { kind: 'review'; session: ReorgSession }
  | { kind: 'done'; applied: boolean; results: Array<{ changeId: string; status: 'waiting' | 'done' | 'failed'; problem?: string }> };

export function ReorganizeDialog(): ReactNode {
  const { api, close, systemId } = useApp();
  const [stage, setStage] = useState<Stage>({ kind: 'reading' });
  const [lines, setLines] = useState<Line[]>([]);
  /** Qual pergunta está aberta; `questions.length` é a última, dos cards que faltam. */
  const [step, setStep] = useState(0);
  const [changes, setChanges] = useState<ReorgChange[]>([]);
  const [unpicked, setUnpicked] = useState<Set<string>>(new Set());
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** O que o Maestro lembra das outras conversas (e do que acabou de ouvir). */
  const [memory, setMemory] = useState<ReorgMemory[]>([]);
  const mounted = useRef(true);
  const counter = useRef(0);
  /** A caixa de resposta (ou o fim da conversa): fica à vista a cada fala nova. */
  const bottom = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [lines.length, busy]);
  const say = (from: Line['from'], said: string, note?: string): Line => ({ id: `l${counter.current++}`, from, text: said, ...(note ? { note } : {}) });

  useEffect(() => {
    mounted.current = true;
    void api
      .reorganizeStart({ systemId })
      .then((session) => {
        if (!mounted.current) return;
        const note = session.offline ? undefined : session.by === 'ai' ? r.byAi(session.model) : session.noAi ? r.byRules[session.noAi] : undefined;
        const opening = [say('maestro', session.summary, note)];
        setMemory(session.memory ?? []);
        if (!session.offline && session.questions.length > 0) opening.push(say('maestro', `${r.startQuestions(session.questions.length)}\n\n${session.questions[0]!.ask}`, beforeOf(session.questions[0]!)));
        else if (!session.offline) opening.push(say('maestro', r.missingAsk));
        setLines(opening);
        setStage({ kind: 'talking', session });
      })
      .catch((error: unknown) => {
        if (!mounted.current) return;
        setLines([say('maestro', error instanceof Error ? error.message : String(error))]);
        setStage({ kind: 'talking', session: { summary: '', counts: { cards: 0, doing: 0, todo: 0, idle: 0, live: 0, loose: 0, thin: 0 }, questions: [], at: '', by: 'rules', offline: true } });
      });
    return () => {
      mounted.current = false;
    };
  }, [api, systemId]);

  const session = stage.kind === 'talking' || stage.kind === 'review' ? stage.session : null;
  const questions = session?.questions ?? [];
  const current: ReorgQuestion | undefined = questions[step];
  const atMissing = session !== null && !session.offline && step === questions.length;
  const finished = session !== null && (session.offline || step > questions.length);
  const proposed = useMemo(() => mergeChanges(changes), [changes]);
  const picked = proposed.filter((change) => !unpicked.has(change.id));

  /** Responde a pergunta aberta: a fala da pessoa, o que o Maestro anota e a próxima pergunta. */
  function answered(said: string, made: ReorgChange[], reply?: string): void {
    const next = step + 1;
    const ask = next < questions.length ? questions[next]!.ask : next === questions.length ? r.missingAsk : '';
    const ack = reply ?? r.noted(made.length);
    setChanges((before) => [...before, ...made]);
    setLines((before) => [...before, say('me', said), say('maestro', ask ? `${ack}\n\n${ask}` : ack, next < questions.length ? beforeOf(questions[next]!) : undefined)]);
    setStep(next);
    setText('');
    setProblem(null);
    if (next > questions.length) setStage((before) => (before.kind === 'talking' ? { kind: 'review', session: before.session } : before));
  }

  /** Guarda na memória (neste computador) e mostra na lista "O que eu lembro". */
  function keepInMemory(entry: ReorgRemember): void {
    const at = new Date().toISOString();
    setMemory((before) => [{ ...entry, at }, ...before.filter((each) => !(each.cardId === entry.cardId && each.kind === entry.kind && (each.kind !== 'keep' || each.signal === entry.signal)))]);
  }

  /** Um botão de resposta: as mudanças dele e, se for o caso, o que fica lembrado. */
  function optionChosen(option: ReorgOption): void {
    if (!current) {
      answered(r.missingNoneSaid, option.changes);
      return;
    }
    const remembered = option.remember;
    if (remembered) {
      keepInMemory(remembered);
      void api.reorganizeRemember({ add: [remembered] }).then((kept) => mounted.current && setMemory(kept), () => undefined);
    }
    const reply = remembered?.kind === 'not-mine' ? r.memory.notMineNoted : remembered?.kind === 'keep' ? r.memory.keepNoted(KEEP_DAYS) : undefined;
    answered(option.label, option.changes, reply);
  }

  function forgetCard(cardId: number): void {
    setMemory((before) => before.filter((each) => each.cardId !== cardId));
    void api.reorganizeRemember({ forget: [{ cardId }] }).then((kept) => mounted.current && setMemory(kept), () => undefined);
  }

  async function freeAnswer(said: string): Promise<void> {
    const clean = said.trim();
    if (!clean || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      if (current) {
        const answer = await api.reorganizeAnswer({ question: current, said: clean });
        if (!mounted.current) return;
        if (answer.remembered) keepInMemory(answer.remembered);
        answered(clean, answer.changes, answer.reply);
      } else if (atMissing) {
        // Os cards que faltam: o mesmo rascunho de "Criar card falando", com o pai na árvore.
        const draft = await api.understandSpokenCards({ text: clean, ...(systemId ? { systemId } : {}) });
        if (!mounted.current) return;
        if (draft.cards.length === 0) {
          setProblem(r.missingNothing);
          return;
        }
        const made: ReorgChange[] = draft.cards.map((card) => {
          const parent = card.parent?.kind === 'card' ? draft.parents.find((each) => each.id === (card.parent as { id: number }).id) : undefined;
          return {
            id: `new:${card.id}:${card.title}`,
            kind: 'new',
            title: card.title,
            type: card.type,
            summary: card.summary,
            acceptance: card.acceptance,
            ...(parent ? { parentId: parent.id, parentTitle: parent.title } : {}),
            ...(draft.systemId ? { systemId: draft.systemId } : {}),
            why: t.spoken.saidQuote(clean),
          };
        });
        answered(clean, made, r.missingFound(made.length));
      }
    } catch (error) {
      if (mounted.current) setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function submit(apply: boolean): Promise<void> {
    setBusy(true);
    setProblem(null);
    try {
      const result = await api.reorganizeSubmit({ changes: picked, apply });
      if (mounted.current) setStage({ kind: 'done', applied: apply, results: result.results });
    } catch (error) {
      if (mounted.current) setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  if (stage.kind === 'review') {
    return (
      <Modal
        key="review"
        title={r.reviewTitle(proposed.length)}
        kind="card"
        onClose={close}
        width="lg"
        footer={
          proposed.length === 0 ? (
            <DismissButton />
          ) : (
            <>
              <Button variant="ghost" disabled={busy} icon={<MessagesSquare aria-hidden className="size-4" />} onClick={() => setStage({ kind: 'talking', session: stage.session })}>
                {r.back}
              </Button>
              <Button disabled={busy || picked.length === 0} icon={<Clock aria-hidden className="size-4" />} onClick={() => void submit(false)}>
                {r.later}
              </Button>
              <Button variant="primary" busy={busy} disabled={busy || picked.length === 0} icon={<CheckCheck aria-hidden className="size-4" />} onClick={() => void submit(true)}>
                {busy ? r.applying : r.applyNow(picked.length)}
              </Button>
            </>
          )
        }
      >
        <div className="flex flex-col gap-3" data-testid="reorganize-review">
          {proposed.length === 0 ? (
            <p className="text-muted-foreground">{r.nothing}</p>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">{r.reviewHint}</p>
              <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
                {proposed.map((change) => (
                  <ChangeRow
                    key={change.id}
                    change={change}
                    picked={!unpicked.has(change.id)}
                    onPick={(on) =>
                      setUnpicked((before) => {
                        const next = new Set(before);
                        if (on) next.delete(change.id);
                        else next.add(change.id);
                        return next;
                      })
                    }
                  />
                ))}
              </ul>
            </>
          )}
          <Problem text={problem} />
        </div>
      </Modal>
    );
  }

  if (stage.kind === 'done') {
    const ok = stage.results.filter((each) => each.status === 'done').length;
    const failed = stage.results.filter((each) => each.status === 'failed');
    const titleOf = (changeId: string): string => {
      const change = proposed.find((each) => each.id === changeId);
      return change ? changeTitle(change) : changeId;
    };
    return (
      <Modal key="done" title={r.doneTitle} kind="card" onClose={close} width="lg" footer={<DismissButton />}>
        <div className="flex flex-col gap-3" data-testid="reorganize-done">
          <p role="status" className="font-medium">
            {stage.applied ? r.applied(ok, failed.length) : r.queued(stage.results.length)}
          </p>
          {stage.applied ? (
            <ul className="flex flex-col gap-1.5">
              {stage.results.map((each) => (
                <li key={each.changeId} className="flex items-start gap-2 text-sm">
                  {each.status === 'done' ? <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-success" /> : <CircleX aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />}
                  <span className="min-w-0">
                    <span className="block">{titleOf(each.changeId)}</span>
                    {each.status === 'failed' ? <span className="block text-caption text-muted-foreground">{r.failedLine(each.problem ?? r.noAzure)}</span> : null}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </Modal>
    );
  }

  const reading = stage.kind === 'reading';
  return (
    <Modal
      key="talk"
      title={r.title}
      kind="card"
      onClose={close}
      width="lg"
      footer={
        finished || session?.offline ? (
          <DismissButton />
        ) : (
          <>
            <DismissButton />
            <Button disabled={reading || busy || proposed.length === 0} icon={<CheckCheck aria-hidden className="size-4" />} onClick={() => session && setStage({ kind: 'review', session })}>
              {r.seeChanges(proposed.length)}
            </Button>
          </>
        )
      }
    >
      <div className="flex flex-col gap-4" data-testid="reorganize">
        {!reading && !session?.offline ? <Memory memory={memory} onForget={forgetCard} /> : null}
        <div className="flex flex-col gap-3" aria-live="polite">
          {reading ? (
            <p role="status" className="inline-flex items-center gap-2 text-sm">
              <Spinner />
              {r.reading}
            </p>
          ) : null}
          {lines.map((line) => (
            <Bubble key={line.id} from={line.from} note={line.note}>
              {line.text}
            </Bubble>
          ))}
          {busy ? (
            <p role="status" className="inline-flex items-center gap-2 pl-8 text-sm text-muted-foreground">
              <Spinner />
              {r.understanding}
            </p>
          ) : null}
        </div>
        {!reading && !finished && (current || atMissing) ? (
          <Answer
            key={step}
            options={current ? current.options : [{ id: 'none', label: r.missingNone, changes: [] }]}
            onOption={optionChosen}
            text={text}
            setText={setText}
            onSend={() => void freeAnswer(text)}
            onHeard={(heard) => {
              const said = text.trim() ? `${text.trim()} ${heard}` : heard;
              setText(said);
            }}
            busy={busy || voiceBusy}
            setVoiceBusy={setVoiceBusy}
            placeholder={atMissing ? r.missingPlaceholder : r.answerPlaceholder}
            canSkip={Boolean(current)}
            onSkip={() => answered(r.skip, [])}
          />
        ) : null}
        <Problem text={problem} />
        <div ref={bottom} aria-hidden />
      </div>
    </Modal>
  );
}

/** O "da última vez você disse", embaixo da pergunta. */
const beforeOf = (question: ReorgQuestion): string | undefined => (question.before ? r.memory.before(question.before) : undefined);

/** "O que eu lembro": as respostas guardadas das outras conversas, cada uma com "Esquecer". */
function Memory({ memory, onForget }: { memory: readonly ReorgMemory[]; onForget(cardId: number): void }): ReactNode {
  const m = r.memory;
  const cards = useMemo(() => {
    const byCard = new Map<number, ReorgMemory[]>();
    for (const each of memory) byCard.set(each.cardId, [...(byCard.get(each.cardId) ?? []), each]);
    return [...byCard.values()];
  }, [memory]);
  return (
    <Disclosure
      summary={
        <span className="inline-flex items-center gap-1.5">
          <BookmarkCheck aria-hidden className="size-4" />
          {m.open(cards.length)}
        </span>
      }
      className="rounded-lg border border-border px-3 py-2"
    >
      <div className="flex flex-col gap-2" data-testid="reorganize-memory">
        <p className="text-caption text-muted-foreground">{cards.length === 0 ? m.empty : m.hint}</p>
        {cards.length > 0 ? (
          <ul className="flex max-h-56 flex-col divide-y divide-border overflow-y-auto">
            {cards.map((entries) => {
              const first = entries[0]!;
              const card = `#${first.cardId} ${first.title}`;
              const said = entries.find((each) => each.text)?.text;
              return (
                <li key={first.cardId} className="flex items-start gap-3 py-2" data-reorganize-memory={first.cardId}>
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="text-sm break-words">{card}</span>
                    <span className="text-caption text-muted-foreground">
                      {[...new Set(entries.map((each) => m.kind[each.kind]))].join(' · ')}
                      {said ? ` · “${said}”` : ''}
                    </span>
                  </div>
                  <Button size="sm" variant="ghost" aria-label={m.forgetLabel(card)} onClick={() => onForget(first.cardId)}>
                    {m.forget}
                  </Button>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
    </Disclosure>
  );
}

/** A caixa de resposta: os botões da pergunta, e o texto (ou a fala) do jeito da pessoa. */
function Answer({
  options,
  onOption,
  text,
  setText,
  onSend,
  onHeard,
  busy,
  setVoiceBusy,
  placeholder,
  canSkip,
  onSkip,
}: {
  options: ReorgQuestion['options'];
  onOption(option: ReorgQuestion['options'][number]): void;
  text: string;
  setText(text: string): void;
  onSend(): void;
  onHeard(text: string): void;
  busy: boolean;
  setVoiceBusy(busy: boolean): void;
  placeholder: string;
  canSkip: boolean;
  onSkip(): void;
}): ReactNode {
  const id = useId();
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3" data-testid="reorganize-answer">
      <div className="flex flex-wrap gap-2" role="group" aria-label={r.answerLabel}>
        {options.map((option, index) => (
          <Button
            key={option.id}
            size="sm"
            variant={index === 0 && option.changes.length > 0 ? 'primary' : option.id === 'not-mine' ? 'ghost' : 'secondary'}
            disabled={busy}
            data-reorganize-option={option.id}
            onClick={() => onOption(option)}
          >
            {option.label}
          </Button>
        ))}
        {canSkip ? (
          <Button size="sm" variant="ghost" disabled={busy} onClick={onSkip}>
            {r.skip}
          </Button>
        ) : null}
      </div>
      <label htmlFor={id} className="sr-only">
        {r.answerLabel}
      </label>
      <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-start gap-x-2 gap-y-1">
        <TextArea
          id={id}
          grow
          rows={1}
          disabled={busy}
          placeholder={placeholder}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            onSend();
          }}
          className="min-h-[calc(1lh+1rem+2px)]"
        />
        <VoiceInput compact label={r.talk} disabled={busy} onWorking={setVoiceBusy} onHeard={(heard) => onHeard(heard.text)} />
        <Button variant="primary" disabled={busy || !text.trim()} icon={<SendHorizontal aria-hidden className="size-4" />} aria-label={r.send} onClick={onSend}>
          <span className="max-sm:sr-only">{r.send}</span>
        </Button>
      </div>
    </div>
  );
}

/** Uma fala: do Maestro à esquerda, da pessoa à direita (como na conversa com o Maestro). */
function Bubble({ from, children, note }: { from: 'me' | 'maestro'; children: ReactNode; note?: string }): ReactNode {
  if (from === 'me') {
    return (
      <div className="flex justify-end" data-reorganize-me>
        <p className="max-w-[85%] rounded-2xl rounded-tr-sm bg-primary px-3.5 py-2 text-[0.9375rem] break-words whitespace-pre-line text-primary-foreground">{children}</p>
      </div>
    );
  }
  return (
    <div className="flex items-start gap-2" data-reorganize-maestro>
      <span aria-hidden className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-kind-card/15 text-kind-card">
        <Sparkles className="size-3" />
      </span>
      <div className="min-w-0 flex-1 rounded-2xl rounded-tl-sm bg-muted px-3.5 py-2.5">
        <p className="text-[0.9375rem] break-words whitespace-pre-line">{children}</p>
        {note ? <p className="mt-1 text-caption text-muted-foreground">{note}</p> : null}
      </div>
    </div>
  );
}

/** O que a mudança faz, numa linha. */
function changeTitle(change: ReorgChange): string {
  const c = r.change;
  switch (change.kind) {
    case 'state':
      return `#${change.cardId} ${change.title}: ${c.state(change.from, change.to)}`;
    case 'parent':
      return `#${change.cardId} ${change.title}: ${c.parent(`#${change.parentId} ${change.parentTitle}`)}`;
    case 'detail':
      return `#${change.cardId} ${change.title}: ${c.detail}`;
    case 'comment':
      return `#${change.cardId} ${change.title}: ${c.comment}`;
    case 'new':
      return `${c.new(change.type)}: ${change.title}`;
  }
}

/** Uma mudança na lista do fim, com o que muda de verdade à vista. */
function ChangeRow({ change, picked, onPick }: { change: ReorgChange; picked: boolean; onPick(on: boolean): void }): ReactNode {
  const { snapshot } = useApp();
  const c = r.change;
  const title = changeTitle(change);
  const before = change.kind === 'detail' ? snapshot.tasks.find((task) => task.cardId === change.cardId) : undefined;
  return (
    <li className={cx('flex items-start gap-3 px-3 py-3', !picked && 'opacity-60')} data-reorganize-change={change.kind}>
      <Checkbox className="mt-1" checked={picked} onCheckedChange={(checked) => onPick(checked === true)} aria-label={title} />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="text-sm font-medium break-words">{title}</span>
        <span className="text-caption text-muted-foreground">{change.why}</span>
        {change.kind === 'detail' ? (
          <div className="grid gap-2 sm:grid-cols-2">
            <TextBlock label={c.before} text={before?.summary.trim() || c.empty} muted />
            <TextBlock label={c.after} text={change.summary} acceptance={change.acceptance} />
          </div>
        ) : change.kind === 'new' ? (
          <TextBlock label={change.parentTitle ? c.parent(`#${change.parentId} ${change.parentTitle}`) : c.after} text={change.summary || change.title} acceptance={change.acceptance} />
        ) : change.kind === 'comment' ? (
          <blockquote className="border-l-2 border-border pl-3 text-sm break-words">{change.text}</blockquote>
        ) : null}
      </div>
    </li>
  );
}

function TextBlock({ label, text, acceptance = [], muted = false }: { label: string; text: string; acceptance?: string[]; muted?: boolean }): ReactNode {
  return (
    <div className={cx('rounded-md border border-border px-3 py-2 text-sm', muted ? 'bg-muted/50 text-muted-foreground' : 'bg-background')}>
      <span className="mb-1 block text-caption font-medium text-muted-foreground">{label}</span>
      <p className="break-words whitespace-pre-line">{text}</p>
      {acceptance.length > 0 ? (
        <>
          <span className="mt-2 mb-1 block text-caption font-medium text-muted-foreground">{r.change.acceptance}</span>
          <ul className="list-disc pl-4">
            {acceptance.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

function Problem({ text }: { text: string | null }): ReactNode {
  return text ? (
    <p role="alert" className="flex items-start gap-2 text-sm">
      <ToneIcon tone="warn" className="mt-0.5 shrink-0" />
      <span>{text}</span>
    </p>
  ) : null;
}

/** "Fechar" no rodapé, de dentro do modal. */
function DismissButton(): ReactNode {
  const dismiss = useDismiss();
  return (
    <Button variant="ghost" onClick={() => dismiss()}>
      {r.close}
    </Button>
  );
}

