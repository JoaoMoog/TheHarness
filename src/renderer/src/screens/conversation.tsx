import { BellRing, ClipboardCheck, ExternalLink, Send, SkipForward, Undo2 } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { Snapshot } from '@shared/contracts/api';
import type { Conversation, ConversationChange, Task, Turn } from '@shared/domain/model';
import { dayLabel } from '@shared/presentation/format/dates';
import { meetingAt } from '@shared/domain/calendar/calendar';
import { parseLocalDate } from '@shared/kernel/time';
import { canUndoChange } from '@shared/domain/checkin/conversation-state';
import { Button, Panel, ScreenHeader, TextArea, ToneIcon } from '@/components/kit';
import { ConcludeButton } from '@/components/now';
import { Spinner } from '@/components/ui/spinner';
import { VoiceInput } from '@/components/voice-input';
import { useApp } from '@/lib/app';
import { chosenReadingVoice, read, readingVoices } from '@/lib/speech';
import type { Speaking } from '@/lib/speech';
import { t } from '@/textos';

/**
 * O check-in: uma pergunta de cada vez, lida em voz alta (pela voz neural local, ou a do Windows);
 * a pessoa responde falando ou digitando; o que foi entendido, e cada mudança
 * com "Desfazer", aparece embaixo da resposta. "Encerrar" manda para os cards o
 * que foi dito sobre o "onde parei".
 */

const c = t.conversation;
/** Uma resposta ouvida vai sozinha este tempo depois de a pessoa parar de falar, a não ser que ela corrija. */
const SEND_AFTER_S = 2;

export function ConversationScreen(): ReactNode {
  const { api, snapshot } = useApp();
  const conversation = snapshot.conversation;
  const open = conversation && !conversation.endedAt ? conversation : undefined;
  const [starting, setStarting] = useState(false);

  async function start(day = false): Promise<void> {
    setStarting(true);
    try {
      await api.startConversation(day ? { day: true } : undefined);
    } finally {
      setStarting(false);
    }
  }

  return (
    <div className="flex max-w-3xl flex-col gap-5">
      <ScreenHeader
        title={c.title}
        intro={c.hint}
        actions={
          open ? null : (
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" busy={starting} icon={<ClipboardCheck aria-hidden className="size-4" />} onClick={() => void start()}>
                {conversation ? c.again : c.start}
              </Button>
              <Button busy={starting} icon={<BellRing aria-hidden className="size-4" />} onClick={() => void start(true)}>
                {t.dayLog.start}
              </Button>
            </div>
          )
        }
      />
      {conversation ? <Transcript conversation={conversation} /> : null}
      {open ? <Answer conversation={open} /> : null}
      {conversation?.endedAt ? <Summary conversation={conversation} /> : null}
      <p className="text-caption text-muted-foreground">{c.privacy}</p>
    </div>
  );
}

/* ------------------------------------------------------------- a transcrição */

function Transcript({ conversation }: { conversation: Conversation }): ReactNode {
  const answered = conversation.turns.filter((turn) => turn.id !== conversation.current);
  if (answered.length === 0) return null;
  return (
    <ol aria-label={c.title} className="flex flex-col gap-4">
      {answered.map((turn) => (
        <li key={turn.id}>
          <TurnView turn={turn} changes={conversation.changes.filter((change) => change.turnId === turn.id)} />
        </li>
      ))}
    </ol>
  );
}

function TurnView({ turn, changes }: { turn: Turn; changes: ConversationChange[] }): ReactNode {
  return (
    <article className="flex flex-col gap-2">
      <p className="max-w-[85%] rounded-md bg-muted px-4 py-2.5 text-[0.9375rem]">{turn.question.text}</p>
      {turn.answer ? (
        <p className="max-w-[85%] self-end rounded-md bg-accent px-4 py-2.5 text-[0.9375rem] text-accent-foreground">
          <span className="sr-only">{c.you}: </span>
          {turn.answer.text}
          <span className="ml-2 text-caption opacity-80">({turn.answer.by === 'voice' ? c.byVoice : c.typed})</span>
        </p>
      ) : turn.skipped ? (
        <p className="self-end text-sm text-muted-foreground">{c.skipped}</p>
      ) : null}
      <Reading turn={turn} />
      {changes.length > 0 ? (
        <ul className="flex flex-col gap-1.5">
          {changes.map((change) => (
            <li key={change.id}>
              <ChangeView change={change} />
            </li>
          ))}
        </ul>
      ) : null}
    </article>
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
      <span className={change.state === 'undone' ? 'line-through text-muted-foreground' : undefined}>
        {change.state === 'proposed' ? proposalText(change, snapshot) : text}
      </span>
      {change.state === 'undone' ? <span className="text-muted-foreground">{c.undone}</span> : null}
      {change.state === 'refused' && change.refused ? <span className="text-muted-foreground">{c.refused[change.refused]}</span> : null}
      {change.state === 'refused' && change.refused === 'card-owns-it' && task?.card ? (
        <a
          href={task.card.url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline"
        >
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
          <Button
            size="sm"
            variant="ghost"
            busy={busy}
            icon={<Undo2 aria-hidden className="size-4" />}
            onClick={() => void run(() => api.undoConversationChange(change.id))}
          >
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

/** A pergunta na tela, lida em voz alta, e os jeitos de respondê-la. */
function Answer({ conversation }: { conversation: Conversation }): ReactNode {
  const { api, snapshot, now } = useApp();
  const current = conversation.turns.find((turn) => turn.id === conversation.current);
  const [ending, setEnding] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  // Cada pergunta nova entra na área visível: ela fica no fim da conversa até aqui.
  useEffect(() => {
    panel.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }, [conversation.current]);

  async function end(): Promise<void> {
    setEnding(true);
    try {
      await api.endConversation();
    } finally {
      setEnding(false);
    }
  }

  return (
    <div ref={panel}>
      <Panel aria-labelledby="conversation-question" className="flex flex-col gap-4 p-5">
        {current ? (
          <Question key={current.id} turn={current} inMeeting={Boolean(meetingAt(snapshot.meetings?.items ?? [], now))} />
        ) : (
          <p id="conversation-question" className="text-[0.9375rem]">
            {ending ? c.ending : c.done}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
          {current ? (
            <Button variant="ghost" icon={<SkipForward aria-hidden className="size-4" />} disabled={ending} onClick={() => void api.skipQuestion()}>
              {c.skip}
            </Button>
          ) : null}
          <Button variant={current ? 'secondary' : 'primary'} busy={ending} onClick={() => void end()} className="ml-auto">
            {c.end}
          </Button>
        </div>
      </Panel>
    </div>
  );
}

function Question({ turn, inMeeting }: { turn: Turn; inMeeting: boolean }): ReactNode {
  const { api, snapshot } = useApp();
  const fieldId = useId();
  const [typed, setTyped] = useState('');
  const [heard, setHeard] = useState<string | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const [speaking, setSpeaking] = useState(true);
  const reading = useRef<Speaking | null>(null);
  const settings = snapshot.settings;
  const voiceReady = Boolean(snapshot.localAi?.voice.model) && settings.localAi.voice;

  // A pergunta lida em voz alta (pela voz neural, ou a do Windows), a não ser que a pessoa tenha desligado isso ou esteja em reunião.
  useEffect(() => {
    let alive = true;
    if (!settings.conversation.readAloud || inMeeting) {
      setSpeaking(false);
      return;
    }
    void readingVoices().then(async (voices) => {
      const voice = chosenReadingVoice(voices, settings.speechVoice);
      if (!alive) return;
      if (!voice) return setSpeaking(false);
      const said = read(turn.question.text, voice, voices);
      reading.current = said;
      await said.done;
      if (alive) setSpeaking(false);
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
      await api.answerConversation(text, by);
    } finally {
      setSending(false);
    }
  }

  function onHeard(text: string): void {
    if (settings.conversation.sendAlone) {
      setHeard(text);
      setCountdown(SEND_AFTER_S);
    } else {
      setTyped(text);
    }
  }

  function correct(): void {
    setCountdown(null);
    setTyped(heard ?? '');
    setHeard(null);
    document.getElementById(fieldId)?.focus();
  }

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void send(typed, heard !== null && typed === heard ? 'voice' : 'typed');
  }

  return (
    <div className="flex flex-col gap-4">
      <p id="conversation-question" aria-live="polite" className="font-heading text-lg font-semibold">
        {turn.question.text}
      </p>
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
      ) : voiceReady ? (
        <VoiceInput key={turn.id} onHeard={({ text }) => onHeard(text)} autoStart={!speaking && !inMeeting} disabled={sending || speaking} />
      ) : (
        <p className="text-sm text-muted-foreground">{c.voiceOff}</p>
      )}
      <form onSubmit={submit} className="flex flex-col gap-2">
        <label htmlFor={fieldId} className="text-sm font-medium">
          {c.typeLabel}
        </label>
        <div className="flex items-end gap-2">
          <TextArea
            id={fieldId}
            rows={2}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
            className="min-w-0 flex-1"
          />
          <Button type="submit" variant="primary" busy={sending} disabled={!typed.trim()} icon={<Send aria-hidden className="size-4" />}>
            {c.send}
          </Button>
        </div>
      </form>
    </div>
  );
}

/* ------------------------------------------------------------------ o fim */

function Summary({ conversation }: { conversation: Conversation }): ReactNode {
  const { snapshot } = useApp();
  const made = conversation.changes.filter((change) => change.state === 'applied' || change.state === 'accepted');
  return (
    <Panel aria-labelledby="conversation-summary" className="flex flex-col gap-3 p-5">
      <h2 id="conversation-summary" className="text-base font-semibold">
        {c.summary}
      </h2>
      {made.length === 0 ? (
        <p className="text-muted-foreground">{c.nothingChanged}</p>
      ) : (
        <ul className="flex list-disc flex-col gap-1 pl-5">
          {made.map((change) => (
            <li key={change.id}>{changeText(change, snapshot)}</li>
          ))}
        </ul>
      )}
      <p className="text-sm text-muted-foreground">{c.credits(conversation.credits)}</p>
    </Panel>
  );
}
