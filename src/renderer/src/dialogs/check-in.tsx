import { BellRing, ClipboardCheck, ExternalLink, Send, SkipForward, Sparkles, Undo2 } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { Snapshot } from '@shared/contracts/api';
import type { Conversation, ConversationChange, Task, Turn } from '@shared/domain/model';
import { dayLabel } from '@shared/presentation/format/dates';
import { meetingAt } from '@shared/domain/calendar/calendar';
import { parseLocalDate } from '@shared/kernel/time';
import { canUndoChange } from '@shared/domain/checkin/conversation-state';
import { Button, Modal, TextArea, ToneIcon, cx, useDismiss } from '@/components/kit';
import { ConcludeButton } from '@/components/now';
import { Spinner } from '@/components/ui/spinner';
import { VoiceInput } from '@/components/voice-input';
import { useApp } from '@/lib/app';
import { chosenReadingVoice, read, readingVoices } from '@/lib/speech';
import type { Speaking } from '@/lib/speech';
import { t } from '@/textos';

/**
 * O check-in, numa janela por cima da Sala, como um chat: o Maestro pergunta
 * (e lê a pergunta em voz alta, pela voz do Polly, a neural local ou a do Windows), a pessoa responde
 * digitando ou clicando no microfone e falando. O que ela fala vira texto aqui
 * mesmo, no computador, e vai como uma mensagem escrita; nada de áudio vai para lugar nenhum.
 * O que foi entendido, e cada mudança com "Desfazer", aparece embaixo da resposta.
 * "Encerrar" manda para os cards o que foi dito sobre o "onde parei".
 *
 * Fechar a janela não encerra o check-in: ele espera, e o botão "Check-in" o abre de novo onde estava.
 */

const c = t.conversation;
/** Uma resposta ouvida vai sozinha este tempo depois de a pessoa parar de falar, a não ser que ela corrija. */
const SEND_AFTER_S = 2;

export function CheckInDialog(): ReactNode {
  const { snapshot, close } = useApp();
  const conversation = snapshot.conversation;
  const open = conversation && !conversation.endedAt ? conversation : undefined;
  const current = open?.turns.find((turn) => turn.id === open.current);
  return (
    <Modal title={c.title} onClose={close} width="lg" footer={<Footer conversation={conversation} current={current} />}>
      <Chat conversation={conversation} />
    </Modal>
  );
}

/* ----------------------------------------------------------------- a conversa */

/** As mensagens, de cima para baixo; a última sempre à vista. */
function Chat({ conversation }: { conversation: Conversation | undefined }): ReactNode {
  const end = useRef<HTMLDivElement>(null);
  const last = conversation?.turns.at(-1);
  const signature = `${conversation?.turns.length ?? 0}-${conversation?.current ?? ''}-${last?.reading ?? ''}-${conversation?.changes.length ?? 0}-${conversation?.endedAt ?? ''}`;
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'end', behavior: 'smooth' });
  }, [signature]);
  const open = conversation && !conversation.endedAt;
  const waiting = open && !conversation.current && (last?.reading === 'waiting' || last?.reading === 'reading');
  return (
    <div className="flex min-h-[min(22rem,50dvh)] flex-col gap-3">
      <div role="log" aria-label={c.logLabel} aria-live="polite">
        <ol className="flex flex-col gap-3">
          {conversation?.turns.map((turn) => (
            <TurnView key={turn.id} turn={turn} current={turn.id === conversation.current} changes={conversation.changes.filter((change) => change.turnId === turn.id)} />
          ))}
          {!conversation || (open && conversation.turns.length === 0) ? (
            <li>
              <FromMaestro>
                <span className="inline-flex items-center gap-2 text-muted-foreground">
                  <Spinner />
                  {c.preparing}
                </span>
              </FromMaestro>
            </li>
          ) : null}
          {open && !conversation.current && !waiting && conversation.turns.length > 0 ? (
            <li>
              <FromMaestro>{c.done}</FromMaestro>
            </li>
          ) : null}
          {conversation?.endedAt ? (
            <li>
              <Summary conversation={conversation} />
            </li>
          ) : null}
        </ol>
      </div>
      <p className="mt-auto pt-2 text-caption text-muted-foreground">{c.privacy}</p>
      <div ref={end} />
    </div>
  );
}

/** Um balão do Maestro, à esquerda. */
function FromMaestro({ children, id }: { children: ReactNode; id?: string }): ReactNode {
  return (
    <div className="flex items-start gap-2">
      <span aria-hidden className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-kind-request/15 text-kind-request">
        <Sparkles className="size-3.5" />
      </span>
      <div className="max-w-[85%] rounded-2xl rounded-tl-sm bg-muted px-4 py-2.5 text-[0.9375rem]">
        <span className="sr-only">{c.maestro}: </span>
        <span id={id}>{children}</span>
      </div>
    </div>
  );
}

function TurnView({ turn, current, changes }: { turn: Turn; current: boolean; changes: ConversationChange[] }): ReactNode {
  return (
    <li className="flex flex-col gap-2">
      <FromMaestro {...(current ? { id: 'conversation-question' } : {})}>{turn.question.text}</FromMaestro>
      {turn.answer ? (
        <p className="max-w-[85%] self-end rounded-2xl rounded-tr-sm bg-primary px-4 py-2.5 text-[0.9375rem] text-primary-foreground">
          <span className="sr-only">{c.you}: </span>
          {turn.answer.text}
          <span className="mt-0.5 block text-right text-caption opacity-80">{turn.answer.by === 'voice' ? c.byVoice : c.typed}</span>
        </p>
      ) : turn.skipped ? (
        <p className="self-end text-sm text-muted-foreground">{c.skipped}</p>
      ) : null}
      <div className="flex flex-col gap-1.5 pl-9 empty:hidden">
        <Reading turn={turn} />
        {changes.map((change) => (
          <ChangeView key={change.id} change={change} />
        ))}
      </div>
    </li>
  );
}

function Reading({ turn }: { turn: Turn }): ReactNode {
  switch (turn.reading) {
    case 'waiting':
    case 'reading':
      return (
        <p role="status" className="inline-flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner />
          {turn.reading === 'waiting' ? c.waiting : c.understanding}
        </p>
      );
    case 'done':
      return turn.heard ? <p className="text-sm">{c.heard(turn.heard)}</p> : null;
    case 'failed':
      return <p className="text-sm text-muted-foreground">{c.failed}</p>;
    case 'no-ai':
      return <p className="text-sm text-muted-foreground">{c.noAi}</p>;
    default:
      return null;
  }
}

/** Uma mudança, em palavras, com o que dá para fazer com ela: "Desfazer", o clique que ela espera, ou por que não foi feita. */
function ChangeView({ change }: { change: ConversationChange }): ReactNode {
  const { api, snapshot } = useApp();
  const [busy, setBusy] = useState(false);
  const task = 'taskId' in change.update ? snapshot.tasks.find((each) => each.id === (change.update as { taskId: string }).taskId) : undefined;
  const text = changeText(change, snapshot);

  async function run(action: () => Promise<void>): Promise<void> {
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  }

  const tone = change.state === 'refused' ? 'warn' : change.state === 'undone' ? 'neutral' : change.state === 'proposed' ? 'info' : 'ok';
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-border px-3 py-2 text-sm">
      <ToneIcon tone={tone} className="shrink-0" />
      <span className={change.state === 'undone' ? 'line-through text-muted-foreground' : undefined}>{change.state === 'proposed' ? proposalText(change, snapshot) : text}</span>
      {change.state === 'undone' ? <span className="text-muted-foreground">{c.undone}</span> : null}
      {change.state === 'refused' && change.refused ? <span className="text-muted-foreground">{c.refused[change.refused]}</span> : null}
      {change.state === 'refused' && change.refused === 'card-owns-it' && task?.card ? (
        <a href={task.card.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline">
          {c.openInAzure}
          <ExternalLink aria-hidden className="size-3.5" />
        </a>
      ) : null}
      <span className="ml-auto flex items-center gap-2">
        {change.state === 'proposed' && change.update.kind === 'conclude' && task ? (
          <ConcludeButton task={task} size="sm" onDone={() => void api.acceptConversationChange(change.id)} />
        ) : null}
        {change.state === 'proposed' && change.update.kind !== 'conclude' ? (
          <Button size="sm" variant="primary" busy={busy} onClick={() => void run(() => api.acceptConversationChange(change.id))}>
            {offerLabel(change, snapshot)}
          </Button>
        ) : null}
        {canUndoChange(snapshot, change.id) ? (
          <Button size="sm" variant="ghost" busy={busy} icon={<Undo2 aria-hidden className="size-4" />} onClick={() => void run(() => api.undoConversationChange(change.id))}>
            {c.undo}
          </Button>
        ) : null}
      </span>
    </div>
  );
}

const titleOf = (snapshot: Snapshot, taskId: string): string => snapshot.tasks.find((task: Task) => task.id === taskId)?.title ?? c.change.unknownTask;

export function changeText(change: ConversationChange, snapshot: Snapshot): string {
  const update = change.update;
  const said = c.change;
  switch (update.kind) {
    case 'stopped':
      return said.stopped(titleOf(snapshot, update.taskId), update.text);
    case 'focus':
      return said.focus(titleOf(snapshot, update.taskId));
    case 'conclude':
      return said.conclude(titleOf(snapshot, update.taskId));
    case 'pending-add':
      return said.pendingAdd(titleOf(snapshot, update.taskId), update.text);
    case 'pending-done':
      return said.pendingDone(snapshot.pending.find((item) => item.id === update.pendingId)?.text ?? '');
    case 'request':
      return said.request(update.text, update.from);
    case 'task':
      return said.task(update.title, update.from, update.start);
    case 'details': {
      const parts = (['summary', 'acceptance', 'requestedBy', 'systemId'] as const).filter((part) => update[part] !== undefined).map((part) => said.detailParts[part]);
      return said.details(titleOf(snapshot, update.taskId), parts);
    }
    case 'due':
      return said.due(titleOf(snapshot, update.taskId), update.dueOn ? dayLabel(parseLocalDate(update.dueOn), new Date()) : null);
    case 'priority':
      return said.priority(titleOf(snapshot, update.taskId), update.priority);
    case 'remember':
      return said.remember(update.text);
    case 'questions-sent':
      return said.questionsSent(titleOf(snapshot, update.taskId));
    case 'seen-card':
      return said.seenCard(titleOf(snapshot, update.taskId));
  }
}

/** O que diz uma mudança que espera o clique: a própria oferta, com o que ela contém. */
function proposalText(change: ConversationChange, snapshot: Snapshot): string {
  const update = change.update;
  if (update.kind === 'stopped' || update.kind === 'request') return `“${update.text}”`;
  return changeText(change, snapshot);
}

function offerLabel(change: ConversationChange, snapshot: Snapshot): string {
  const update = change.update;
  if (update.kind === 'stopped') return c.offer.stopped(titleOf(snapshot, update.taskId));
  if (update.kind === 'request') return c.offer.request;
  return c.change.focus(titleOf(snapshot, 'taskId' in update ? update.taskId : ''));
}

/* ---------------------------------------------------------------- responder */

/** O pé da janela: o campo de resposta com o microfone enquanto há pergunta; depois, encerrar ou começar outro. */
function Footer({ conversation, current }: { conversation: Conversation | undefined; current: Turn | undefined }): ReactNode {
  const { api } = useApp();
  const dismiss = useDismiss();
  const [ending, setEnding] = useState(false);
  const [starting, setStarting] = useState(false);
  const open = conversation && !conversation.endedAt;

  async function end(): Promise<void> {
    setEnding(true);
    try {
      await api.endConversation();
    } finally {
      setEnding(false);
    }
  }

  async function start(day = false): Promise<void> {
    setStarting(true);
    try {
      await api.startConversation(day ? { day: true } : undefined);
    } finally {
      setStarting(false);
    }
  }

  if (!open) {
    return (
      <div className="flex w-full flex-wrap items-center gap-2">
        {conversation ? (
          <>
            <Button variant="primary" busy={starting} icon={<ClipboardCheck aria-hidden className="size-4" />} onClick={() => void start()}>
              {c.again}
            </Button>
            <Button busy={starting} icon={<BellRing aria-hidden className="size-4" />} onClick={() => void start(true)}>
              {t.dayLog.start}
            </Button>
          </>
        ) : null}
        <Button variant="ghost" onClick={dismiss} className="ml-auto">
          {c.close}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex w-full flex-col gap-3">
      {current ? <Composer key={current.id} turn={current} /> : ending ? <p className="text-sm text-muted-foreground">{c.ending}</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        {current ? (
          <Button size="sm" variant="ghost" icon={<SkipForward aria-hidden className="size-4" />} disabled={ending} onClick={() => void api.skipQuestion()}>
            {c.skip}
          </Button>
        ) : null}
        <span className="ml-auto flex items-center gap-3">
          <span className="text-caption text-muted-foreground max-sm:hidden">{c.closeKeeps}</span>
          <Button size="sm" variant={current ? 'secondary' : 'primary'} busy={ending} onClick={() => void end()}>
            {c.end}
          </Button>
        </span>
      </div>
    </div>
  );
}

/** A resposta: digitada, ou falada pelo microfone (vira texto no campo, ou vai sozinha dois segundos depois). */
function Composer({ turn }: { turn: Turn }): ReactNode {
  const { api, snapshot, now } = useApp();
  const fieldId = useId();
  const [typed, setTyped] = useState('');
  const [heard, setHeard] = useState<string | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const reading = useRef<Speaking | null>(null);
  const settings = snapshot.settings;
  const voiceReady = Boolean(snapshot.localAi?.voice.model) && settings.localAi.voice;
  const inMeeting = Boolean(meetingAt(snapshot.meetings?.items ?? [], now));

  // Cada pergunta nova traz o cursor de volta para o campo, se ele não estava em outro lugar.
  useEffect(() => {
    const active = document.activeElement;
    if (!active || active === document.body) document.getElementById(fieldId)?.focus();
  }, []);

  // A pergunta lida em voz alta, a não ser que a pessoa tenha desligado isso ou esteja em reunião.
  useEffect(() => {
    let alive = true;
    if (!settings.conversation.readAloud || inMeeting) return;
    void readingVoices().then(async (voices) => {
      const voice = chosenReadingVoice(voices, settings.speechVoice);
      if (!alive || !voice) return;
      const said = read(turn.question.text, voice, voices);
      reading.current = said;
      await said.done;
    });
    return () => {
      alive = false;
      reading.current?.stop();
    };
    // Lida uma vez, quando a pergunta aparece.
  }, [turn.id]);

  // O que foi ouvido vai sozinho em dois segundos, a não ser que a pessoa corrija.
  useEffect(() => {
    if (countdown === null || heard === null) return;
    if (countdown <= 0) {
      void send(heard, 'voice');
      return;
    }
    const timer = setTimeout(() => setCountdown(countdown - 1), 1000);
    return () => clearTimeout(timer);
  }, [countdown, heard]);

  async function send(text: string, by: 'voice' | 'typed'): Promise<void> {
    if (!text.trim() || sending) return;
    setSending(true);
    setCountdown(null);
    reading.current?.stop();
    try {
      await api.answerConversation(text.trim(), by);
    } finally {
      setSending(false);
    }
  }

  function onHeard(text: string): void {
    if (settings.conversation.sendAlone) {
      setHeard(text);
      setCountdown(SEND_AFTER_S);
    } else {
      // O que foi dito entra no campo, depois do que já estava escrito, para conferir e enviar.
      setTyped((before) => (before.trim() ? `${before.trim()} ${text}` : text));
      setHeard(text);
      document.getElementById(fieldId)?.focus();
    }
  }

  function correct(): void {
    setCountdown(null);
    setTyped(heard ?? '');
    document.getElementById(fieldId)?.focus();
  }

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void send(typed, heard !== null && typed.includes(heard) ? 'voice' : 'typed');
  }

  const k = t.control.checkin;
  return (
    <div className="flex flex-col gap-2">
      {turn.question.expects === 'yes-no' && countdown === null ? (
        <div role="group" aria-label={c.quickReplies} className="flex flex-wrap gap-2">
          {[k.yes, k.no].map((reply) => (
            <Button key={reply} size="sm" disabled={sending} onClick={() => void send(reply, 'typed')}>
              {reply}
            </Button>
          ))}
        </div>
      ) : null}
      {heard !== null && countdown !== null ? (
        <div className="flex flex-wrap items-center gap-3 rounded-md bg-accent px-4 py-3 text-accent-foreground">
          <figure className="min-w-0 flex-1">
            <figcaption className="text-caption opacity-80">{c.youSaid}</figcaption>
            <blockquote>{heard}</blockquote>
          </figure>
          <span className="text-sm" role="status">
            {c.sendingIn(countdown)}
          </span>
          <Button size="sm" onClick={correct}>
            {c.correct}
          </Button>
        </div>
      ) : (
        <form onSubmit={submit} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-end gap-2">
          <label htmlFor={fieldId} className="sr-only">
            {c.typeLabel}
          </label>
          <TextArea
            id={fieldId}
            data-autofocus
            rows={1}
            value={typed}
            placeholder={voiceReady ? c.placeholderVoice : c.placeholder}
            disabled={listening}
            onChange={(event) => setTyped(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
            className="max-h-40 min-h-10 resize-none [field-sizing:content]"
          />
          {voiceReady ? (
            <VoiceInput
              compact
              label={c.talk}
              disabled={sending}
              onWorking={(working) => {
                setListening(working);
                // Falar por cima da pergunta: a leitura para.
                if (working) reading.current?.stop();
              }}
              onHeard={({ text }) => onHeard(text)}
            />
          ) : null}
          <Button
            type="submit"
            variant="primary"
            busy={sending}
            disabled={!typed.trim() || listening}
            aria-label={c.send}
            title={c.send}
            icon={<Send aria-hidden className="size-4" />}
            className={cx('w-10 px-0', !voiceReady && 'col-start-3')}
          />
        </form>
      )}
      {voiceReady ? null : <p className="text-caption text-muted-foreground">{c.voiceOff}</p>}
    </div>
  );
}

/* ------------------------------------------------------------------ o fim */

function Summary({ conversation }: { conversation: Conversation }): ReactNode {
  const { snapshot } = useApp();
  const made = conversation.changes.filter((change) => change.state === 'applied' || change.state === 'accepted');
  return (
    <section aria-labelledby="conversation-summary" className="flex flex-col gap-2 rounded-lg border border-border p-4">
      <h3 id="conversation-summary" className="text-sm font-semibold">
        {c.summary}
      </h3>
      {made.length === 0 ? (
        <p className="text-sm text-muted-foreground">{c.nothingChanged}</p>
      ) : (
        <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
          {made.map((change) => (
            <li key={change.id}>{changeText(change, snapshot)}</li>
          ))}
        </ul>
      )}
      <p className="text-caption text-muted-foreground">{c.credits(conversation.credits)}</p>
    </section>
  );
}
