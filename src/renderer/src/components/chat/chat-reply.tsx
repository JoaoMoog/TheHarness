import { ArrowRight, Brain, Check, Copy, MapPin, Pencil, ShieldAlert, ShieldCheck, Sparkles, Undo2, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { ChatAction, ChatCardRef, ChatReply, ChatRequest, ChatSettingChange } from '@shared/domain/chat/model';
import { taskRoute } from '@shared/contracts/routes';
import { dayAndTime, timeAgo } from '@shared/presentation/format/dates';
import { usd } from '@shared/presentation/textos-costs';
import { PinButton } from '@/components/habits';
import { Button, TextArea, cx } from '@/components/kit';
import { useApp } from '@/lib/app';
import { hrefFor, navigate } from '@/lib/router';
import { commandHow, commandLabel, useObey } from '@/lib/room-command';
import { startGuide, updateMessage } from '@/lib/chat';
import type { ChatMessage } from '@/lib/chat';
import { applySetting, describeSetting, sameAsNow, undoOf } from '@/lib/chat-settings';
import { useHiddenFunctionsState } from '@/lib/functions';
import { useThemeChoice } from '@/lib/theme';
import { chosenReadingVoice, read, readingVoices } from '@/lib/speech';
import type { Speaking } from '@/lib/speech';
import { chatRequestDetail, chatRequestTitle } from '@/screens/control/approvals';
import { KIND_DOT, cardRef } from '@/screens/control/shared';
import type { Kind } from '@/screens/control/shared';
import { t } from '@/textos';

/**
 * Uma resposta do Maestro na conversa: o texto, os cartões do app (com o botão
 * para abrir), o que ela pede para fazer (sempre com um clique da pessoa) e de
 * onde ela tirou a resposta. "Ouvir" lê em voz alta.
 */

const ch = t.chat;

/** O texto da resposta, com as quebras de linha e os marcadores. */
function Text({ text }: { text: string }): ReactNode {
  return <p className="text-[0.9375rem] leading-relaxed break-words whitespace-pre-line">{text}</p>;
}

export function ReplyView({ message, autoSpeak, asked }: { message: ChatMessage; autoSpeak: boolean; asked?: string }): ReactNode {
  const reply = message.reply;
  if (!reply) return <Text text={message.text} />;
  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      <Text text={reply.text} />
      {reply.action ? <ActionView action={reply.action} message={message} /> : null}
      {reply.cards.length > 0 ? (
        <ul className="flex flex-col gap-2" aria-label={ch.card.task}>
          {reply.cards.map((card) => (
            <li key={JSON.stringify(card)}>
              <CardView card={card} />
            </li>
          ))}
        </ul>
      ) : null}
      {reply.learned && reply.learned.length > 0 ? <LearnedView learned={reply.learned} /> : null}
      <ReplyFooter reply={reply} text={reply.text} autoSpeak={autoSpeak} pin={!reply.action && asked ? asked : undefined} />
    </div>
  );
}

/** O que a conversa guardou na memória do Maestro, cada coisa com "Esquecer". */
function LearnedView({ learned }: { learned: NonNullable<ChatReply['learned']> }): ReactNode {
  const { api, snapshot, notify } = useApp();
  const r = ch.remembered;
  const kept = learned.filter((each) => snapshot.brain.some((note) => note.id === each.noteId));
  if (kept.length === 0) return null;
  return (
    <div data-chat-learned className="flex flex-col gap-1.5 rounded-lg border border-border bg-card p-3">
      <span className="flex items-center gap-2 text-caption font-semibold text-muted-foreground">
        <Brain aria-hidden className="size-3.5" />
        {r.title}
      </span>
      <ul className="flex flex-col gap-1">
        {kept.map((each) => (
          <li key={each.noteId} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <span className="min-w-0 flex-1 basis-48 break-words">{each.text}</span>
            <Button size="sm" variant="ghost" aria-label={r.forgetNamed(each.text)} onClick={() => void api.removeNote(each.noteId).then(() => notify(r.forgotten))}>
              {r.forget}
            </Button>
          </li>
        ))}
      </ul>
      <a href={hrefFor({ screen: 'brain' })} className="self-start text-caption font-medium underline-offset-2 hover:underline">
        {r.see}
      </a>
    </div>
  );
}

/** "Tirei de: …", quem respondeu e "Ouvir". */
function ReplyFooter({ reply, text, autoSpeak, pin }: { reply: ChatReply; text: string; autoSpeak: boolean; pin?: string }): ReactNode {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-muted-foreground">
      {reply.sources.length > 0 ? (
        <span data-chat-sources className="min-w-0">
          <span className="font-medium">{ch.tookFrom}</span> {reply.sources.map((source) => source.label).join(' · ')}
        </span>
      ) : null}
      {reply.action ? null : <span className="inline-flex items-center gap-1">{reply.by === 'ai' ? <Sparkles aria-hidden className="size-3" /> : null}{reply.by === 'ai' ? ch.byAi(reply.model?.split('#')[0]) : ch.byRules}</span>}
      <Listen text={text} autoStart={autoSpeak} />
      {pin ? <PinButton question={pin} /> : null}
    </div>
  );
}

/* --------------------------------------------------------- resposta falada */

/** "Ouvir": lê a resposta com a voz escolhida (a voz neural deste computador ou a do Windows). */
function Listen({ text, autoStart }: { text: string; autoStart: boolean }): ReactNode {
  const { snapshot } = useApp();
  const [speaking, setSpeaking] = useState(false);
  const playing = useRef<Speaking | null>(null);

  async function start(): Promise<void> {
    const voices = await readingVoices();
    const voice = chosenReadingVoice(voices, snapshot.settings.speechVoice);
    if (!voice) return;
    setSpeaking(true);
    const said = read(text.replace(/^•\s*/gm, ''), voice, voices);
    playing.current = said;
    await said.done;
    if (playing.current === said) setSpeaking(false);
  }

  function stop(): void {
    playing.current?.stop();
    playing.current = null;
    setSpeaking(false);
  }

  useEffect(() => {
    if (autoStart) void start();
    return () => playing.current?.stop();
    // Lida uma vez, quando a resposta chega por uma pergunta falada.
  }, []);

  return (
    <button
      type="button"
      onClick={() => (speaking ? stop() : void start())}
      aria-pressed={speaking}
      className="inline-flex cursor-pointer items-center gap-1 rounded-sm font-medium text-foreground/80 hover:text-foreground hover:underline"
    >
      {speaking ? <VolumeX aria-hidden className="size-3.5" /> : <Volume2 aria-hidden className="size-3.5" />}
      {speaking ? ch.stopListening : ch.listen}
    </button>
  );
}

/* ----------------------------------------------------------------- cartões */

const CARD_KIND: Record<ChatCardRef['kind'], Kind> = { task: 'card', release: 'release', pipeline: 'pipeline', incident: 'danger', costs: 'agent', connections: 'ok' };

function CardShell({ kind, label, title, detail, action, onOpen }: { kind: ChatCardRef['kind']; label: string; title: string; detail?: string; action: string; onOpen: () => void }): ReactNode {
  return (
    <div data-chat-card={kind} className="flex flex-col gap-1.5 rounded-lg border border-border bg-card p-3">
      <span className="flex items-center gap-2 text-caption font-medium text-muted-foreground">
        <span aria-hidden className={cx('size-2 shrink-0 rounded-full', KIND_DOT[CARD_KIND[kind]])} />
        {label}
      </span>
      <span className="text-sm font-semibold break-words">{title}</span>
      {detail ? <span className="text-caption text-muted-foreground">{detail}</span> : null}
      <Button size="sm" className="mt-0.5 self-start" icon={<ArrowRight aria-hidden className="size-3.5" />} onClick={onOpen}>
        {action}
      </Button>
    </div>
  );
}

function CardView({ card }: { card: ChatCardRef }): ReactNode {
  const { snapshot, now, open } = useApp();
  const c = ch.card;
  switch (card.kind) {
    case 'task': {
      const task = snapshot.tasks.find((each) => each.id === card.taskId);
      if (!task) return <p className="text-caption text-muted-foreground">{c.gone}</p>;
      return <CardShell kind="task" label={c.task} title={`${cardRef(task)}${task.cardId === undefined ? '' : ` ${task.title}`}`} detail={t.stage[task.stage]} action={c.openTask} onOpen={() => navigate(taskRoute(task))} />;
    }
    case 'release': {
      const release = snapshot.releases.find((each) => each.id === card.releaseId);
      if (!release) return <p className="text-caption text-muted-foreground">{c.gone}</p>;
      const when = release.scheduledFor ? dayAndTime(release.scheduledFor, now) : undefined;
      return (
        <CardShell
          kind="release"
          label={c.release}
          title={release.name}
          detail={[ch.releaseStatus[release.status], when, c.tasks(release.taskIds.length)].filter(Boolean).join(' · ')}
          action={c.openRelease}
          onOpen={() => open({ kind: 'peek', target: { kind: 'release', releaseId: release.id } })}
        />
      );
    }
    case 'pipeline': {
      const pipeline = snapshot.pipelines.find((each) => each.id === card.pipelineId);
      if (!pipeline) return <p className="text-caption text-muted-foreground">{c.gone}</p>;
      const run = snapshot.runs.find((each) => each.id === card.runId);
      return (
        <CardShell
          kind="pipeline"
          label={c.pipeline}
          title={pipeline.name}
          detail={run ? `${ch.runStatus[run.status]} · ${timeAgo(run.startedAt, now)}` : undefined}
          action={c.openPipeline}
          onOpen={() => (run ? open({ kind: 'peek', target: { kind: 'run', pipelineId: pipeline.id, runId: run.id } }) : navigate({ screen: 'pipelines', pipelineId: pipeline.id }))}
        />
      );
    }
    case 'incident': {
      const incident = (snapshot.incidents ?? []).find((each) => each.id === card.incidentId);
      if (!incident) return <p className="text-caption text-muted-foreground">{c.gone}</p>;
      return <CardShell kind="incident" label={c.incident} title={incident.alarm} detail={timeAgo(incident.since, now)} action={c.openIncident} onOpen={() => open({ kind: 'incidents' })} />;
    }
    case 'costs': {
      const today = (snapshot.spendLog ?? []).find((day) => day.day === now.toISOString().slice(0, 10))?.credits ?? 0;
      return <CardShell kind="costs" label={c.costs} title={usd(today / 100)} action={c.openCosts} onOpen={() => navigate({ screen: 'costs' })} />;
    }
    case 'connections':
      return <CardShell kind="connections" label={c.openConnections} title={c.openConnections} action={c.openConnections} onOpen={() => navigate({ screen: 'connections' })} />;
  }
}

/* --------------------------------------------------------------- as ações */

function ActionView({ action, message }: { action: ChatAction; message: ChatMessage }): ReactNode {
  switch (action.kind) {
    case 'command':
      return <CommandAction action={action} />;
    case 'request':
      return <RequestAction requestId={action.requestId} />;
    case 'copy':
      return <CopyAction to={action.to} text={action.text} />;
    case 'setting':
      return <SettingAction change={action.change} message={message} />;
    case 'guide':
      return (
        <Button size="sm" className="self-start" icon={<MapPin aria-hidden className="size-3.5" />} onClick={() => startGuide(action.placeId)}>
          {ch.guide.again}
        </Button>
      );
    case 'refused':
      return (
        <p className="flex items-start gap-2 rounded-md bg-muted px-3 py-2 text-caption text-muted-foreground">
          <ShieldAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          {ch.refused.badge}
        </p>
      );
  }
}

/** Uma ordem do app: o que vai acontecer e o botão. O modal já vem preenchido; a pessoa confirma nele. */
function CommandAction({ action }: { action: Extract<ChatAction, { kind: 'command' }> }): ReactNode {
  const { snapshot, now } = useApp();
  const obey = useObey();
  const how = commandHow(action.command);
  const c = ch.command;
  return (
    <div data-chat-command className="flex flex-col gap-2 rounded-lg border border-primary/40 bg-primary/5 p-3">
      <span className="flex flex-wrap items-center gap-2 text-caption font-semibold text-primary">
        {c.willDo}
        {action.byAi ? <span className="rounded-full border border-border px-2 py-0.5 font-medium text-muted-foreground">{c.byAi}</span> : null}
      </span>
      <span className="text-sm font-semibold">{commandLabel(action.command, snapshot, now)}</span>
      <span className="text-caption text-muted-foreground">{t.sala.ask.how[how]}</span>
      <Button size="sm" variant="primary" className="self-start" onClick={() => obey(action.command)}>
        {how === 'confirm' ? c.confirm : how === 'start' ? c.start : c.open}
      </Button>
    </div>
  );
}

/** Um pedido para escrever fora: aprovar aqui ou no sino resolve nos dois. */
function RequestAction({ requestId }: { requestId: string }): ReactNode {
  const { api, snapshot, notify } = useApp();
  const request = (snapshot.chatRequests ?? []).find((each) => each.id === requestId);
  const [busy, setBusy] = useState<'approve' | 'refuse' | 'save' | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const r = ch.request;
  if (!request) return <p className="text-caption text-muted-foreground">{r.gone}</p>;

  async function act(which: 'approve' | 'refuse' | 'save', work: () => Promise<void>, done?: string): Promise<void> {
    setBusy(which);
    try {
      await work();
      if (done) notify(done);
    } catch {
      // O que deu errado fica escrito no próprio pedido.
    } finally {
      setBusy(null);
    }
  }

  const text = 'text' in request ? request.text : undefined;
  return (
    <div data-chat-request={request.status} className="flex flex-col gap-2 rounded-lg border border-kind-request/50 bg-kind-request/5 p-3">
      <span className="flex items-center gap-2 text-caption font-semibold text-kind-request">
        <ShieldCheck aria-hidden className="size-3.5" />
        {r.title}: {chatRequestTitle(request, snapshot)}
      </span>
      {editing !== null ? (
        <>
          <label className="sr-only" htmlFor={`edit-${request.id}`}>
            {r.edit}
          </label>
          <TextArea id={`edit-${request.id}`} rows={3} value={editing} onChange={(event) => setEditing(event.target.value)} className="min-h-16 text-sm" />
        </>
      ) : text ? (
        <blockquote className="border-l-2 border-border pl-3 text-sm break-words">{chatRequestDetail(request)}</blockquote>
      ) : null}
      <span className="text-caption text-muted-foreground">{r.effect[request.kind === 'teams-message' ? 'teams' : request.kind === 'card-comment' ? 'comment' : request.kind === 'agents-md' ? 'agentsMd' : 'incident']}</span>
      <RequestStatus request={request} />
      {request.status === 'waiting' ? (
        <div className="flex flex-wrap gap-2">
          {editing !== null ? (
            <Button size="sm" variant="primary" busy={busy === 'save'} onClick={() => void act('save', async () => (await api.editChatRequest(request.id, editing), setEditing(null)))}>
              {r.save}
            </Button>
          ) : (
            <Button size="sm" variant="primary" busy={busy === 'approve'} onClick={() => void act('approve', () => api.approveChatRequest(request.id), r.approved)}>
              {r.approve}
            </Button>
          )}
          {text && editing === null ? (
            <Button size="sm" icon={<Pencil aria-hidden className="size-3.5" />} onClick={() => setEditing(text)}>
              {r.edit}
            </Button>
          ) : null}
          <Button size="sm" variant="ghost" busy={busy === 'refuse'} onClick={() => void act('refuse', () => api.refuseChatRequest(request.id), r.refusedToast)}>
            {r.refuse}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function RequestStatus({ request }: { request: ChatRequest }): ReactNode {
  const r = ch.request;
  if (request.status === 'waiting') return <span className="text-caption text-muted-foreground">{r.waiting}</span>;
  if (request.status === 'done')
    return (
      <span role="status" className="inline-flex items-center gap-1.5 text-caption font-medium text-success">
        <Check aria-hidden className="size-3.5" />
        {r.done}
      </span>
    );
  if (request.status === 'refused') return <span className="text-caption text-muted-foreground">{r.refused}</span>;
  return <span className="text-caption text-destructive">{r.failed(request.problem ?? '')}</span>;
}

function CopyAction({ to, text }: { to: string; text: string }): ReactNode {
  const { notify } = useApp();
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3">
      <span className="text-caption font-medium text-muted-foreground">{to}</span>
      <blockquote className="border-l-2 border-border pl-3 text-sm break-words">{text}</blockquote>
      <Button
        size="sm"
        className="self-start"
        icon={<Copy aria-hidden className="size-3.5" />}
        onClick={() => void navigator.clipboard?.writeText(text).then(() => notify(ch.request.copy.copied)).catch(() => undefined)}
      >
        {ch.request.copy.button}
      </Button>
    </div>
  );
}

/** Um ajuste: o antes e o depois, "Mudar" e, depois, "Desfazer". */
function SettingAction({ change, message }: { change: ChatSettingChange; message: ChatMessage }): ReactNode {
  const { api, snapshot, notify } = useApp();
  const [hidden, setHidden] = useHiddenFunctionsState();
  const [theme, setTheme] = useThemeChoice();
  const [busy, setBusy] = useState(false);
  const deps = { settings: snapshot.settings, hidden, theme };
  const state = message.setting?.state ?? 'proposed';
  const s = ch.setting;
  const same = state === 'proposed' && sameAsNow(change, deps);

  async function apply(): Promise<void> {
    setBusy(true);
    try {
      const undo = undoOf(change, deps);
      await applySetting(change, { ...deps, api, setHidden, setTheme });
      updateMessage(message.id, (each) => ({ ...each, setting: { state: 'applied', undo } }));
      notify(s.applied);
    } finally {
      setBusy(false);
    }
  }

  async function undo(): Promise<void> {
    const before = message.setting?.undo;
    if (!before) return;
    setBusy(true);
    try {
      await applySetting(before, { ...deps, api, setHidden, setTheme });
      updateMessage(message.id, (each) => ({ ...each, setting: { state: 'undone' } }));
      notify(s.undone);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div data-chat-setting={state} className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3">
      {state === 'proposed' ? (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
          <dt className="text-caption text-muted-foreground">{s.before}</dt>
          <dd>{describeSetting(change, deps, 'now')}</dd>
          <dt className="text-caption font-medium text-primary">{s.after}</dt>
          <dd className="font-medium">{describeSetting(change, deps, 'after')}</dd>
        </dl>
      ) : (
        <p role="status" className="text-sm">
          {state === 'applied' ? `${s.applied} ${describeSetting(change, deps, 'after')}.` : s.undone}
        </p>
      )}
      {same ? <p className="text-caption text-muted-foreground">{s.same}</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        {state === 'proposed' && !same ? (
          <Button size="sm" variant="primary" busy={busy} onClick={() => void apply()}>
            {s.apply}
          </Button>
        ) : null}
        {state === 'applied' ? (
          <Button size="sm" busy={busy} icon={<Undo2 aria-hidden className="size-3.5" />} onClick={() => void undo()}>
            {s.undo}
          </Button>
        ) : null}
        <span className="text-caption text-muted-foreground">{s.where}</span>
      </div>
    </div>
  );
}
