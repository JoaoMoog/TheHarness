import { History, MessageCircle, Send, Sparkles, SquarePen, Trash2, X } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { pageOf } from '@shared/kernel/page';
import { timeAgo } from '@shared/presentation/format/dates';
import { Button, Switch, TextArea, cx } from '@/components/kit';
import { Kbd } from '@/components/ui/kbd';
import { ListSearch, Pager } from '@/components/pager';
import { Spinner } from '@/components/ui/spinner';
import { VoiceInput } from '@/components/voice-input';
import { useApp } from '@/lib/app';
import { useRoute } from '@/lib/router';
import { clearSubject, closeChat, currentThread, newThread, openChat, pickThread, removeThread, setSpeak, showList, takeQueued, useChat } from '@/lib/chat';
import type { ChatMessage, ChatThread } from '@/lib/chat';
import { useRoomMoment } from '@/screens/control/now';
import { t } from '@/textos';
import { ReplyView } from './chat-reply';
import { FirstDayStepView } from './first-day-chat';
import { GuideOverlay } from './guide';
import { useChatSend } from './use-chat-send';

/**
 * A conversa com o Maestro (ideia 1 do 9º levantamento): um botão redondo no
 * canto, em todas as telas, e um modal lateral que não tampa o app. Na tela
 * larga ele fica ao lado da tela (dá para ler a Sala e conversar ao mesmo
 * tempo); na estreita, ocupa a tela. Ctrl J abre e fecha; Esc fecha.
 */

const ch = t.chat;
/** Quantas conversas guardadas por página. */
const THREADS_PAGE = 10;

export function ChatDock({ wide }: { wide: boolean }): ReactNode {
  const chat = useChat();
  return (
    <>
      {chat.open ? <ChatPanel wide={wide} /> : <ChatButton />}
      <GuideOverlay />
    </>
  );
}

/** O botão redondo do canto. */
function ChatButton(): ReactNode {
  return (
    <button
      type="button"
      data-chat-button
      onClick={() => openChat()}
      aria-label={`${ch.open} (${ch.shortcut})`}
      title={`${ch.open} (${ch.shortcut})`}
      className="fixed right-[max(1.25rem,var(--gutter-end,1.25rem))] bottom-[calc(1.25rem+env(safe-area-inset-bottom,0px))] z-40 grid size-12 cursor-pointer place-items-center rounded-full bg-primary text-primary-foreground shadow-overlay transition-transform outline-none hover:scale-105 focus-visible:ring-4 focus-visible:ring-ring/50 motion-reduce:transition-none motion-reduce:hover:scale-100"
    >
      <MessageCircle aria-hidden className="size-5" />
    </button>
  );
}

function ChatPanel({ wide }: { wide: boolean }): ReactNode {
  const chat = useChat();
  const route = useRoute();
  const titleId = useId();
  const panel = useRef<HTMLElement>(null);
  const thread = currentThread(chat);

  // Ao abrir, o foco vai para o campo; ao fechar, volta para o botão do canto.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    panel.current?.querySelector<HTMLTextAreaElement>('textarea')?.focus();
    return () => {
      if (before && before !== document.body && document.contains(before)) before.focus({ preventScroll: true });
      else requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-chat-button]')?.focus({ preventScroll: true }));
    };
  }, []);

  return (
    <aside
      ref={panel}
      aria-labelledby={titleId}
      data-chat-panel
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented) {
          event.preventDefault();
          closeChat();
        }
      }}
      className={cx(
        'flex flex-col bg-background',
        wide ? 'h-full w-[clamp(22rem,30vw,30rem)] shrink-0 border-l border-border shadow-[-8px_0_24px_-16px_rgb(0_0_0/0.35)]' : 'fixed inset-0 z-50',
      )}
    >
      <header className="flex flex-col gap-2 border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-kind-request/15 text-kind-request">
            <Sparkles className="size-3.5" />
          </span>
          <h2 id={titleId} className="min-w-0 flex-1 truncate font-heading text-[0.9375rem] font-semibold">
            {ch.title}
          </h2>
          <Button size="sm" variant="ghost" aria-pressed={chat.listing} aria-label={ch.history} title={ch.history} icon={<History aria-hidden className="size-4" />} className="w-8 px-0" onClick={() => showList(!chat.listing)} />
          <Button size="sm" variant="ghost" aria-label={ch.newChat} title={ch.newChat} icon={<SquarePen aria-hidden className="size-4" />} className="w-8 px-0" onClick={newThread} />
          <Button size="sm" variant="ghost" aria-label={ch.close} title={`${ch.close} (Esc)`} icon={<X aria-hidden className="size-4" />} className="w-8 px-0" onClick={closeChat} />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span data-chat-context className="rounded-full border border-border px-2.5 py-0.5 text-caption text-muted-foreground">
            {ch.seeing(ch.screen[route.screen])}
          </span>
          {chat.subject ? (
            <span data-chat-subject className="inline-flex max-w-full items-center gap-1 rounded-full border border-primary/40 bg-primary/10 py-0.5 pr-1 pl-2.5 text-caption text-foreground">
              <span className="truncate">{ch.about(chat.subject.label)}</span>
              <button type="button" onClick={clearSubject} aria-label={ch.clearSubject} title={ch.clearSubject} className="grid size-5 cursor-pointer place-items-center rounded-full hover:bg-muted">
                <X aria-hidden className="size-3" />
              </button>
            </span>
          ) : null}
        </div>
      </header>
      {chat.listing ? <ThreadList /> : <Conversation thread={thread} />}
    </aside>
  );
}

/* --------------------------------------------------------------- a conversa */

function Conversation({ thread }: { thread: ChatThread | undefined }): ReactNode {
  const { snapshot } = useApp();
  const chat = useChat();
  const send = useChatSend();
  const end = useRef<HTMLDivElement>(null);
  const messages = thread?.messages ?? [];
  const last = messages.at(-1);
  const signature = `${thread?.id ?? ''}-${messages.length}-${last?.pending ?? ''}`;
  // A última mensagem sempre à vista.
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'end' });
  }, [signature]);

  // O que chegou de fora (a caixa "Peça ao Maestro", o Ctrl K, "Perguntar mais") vai assim que a conversa abre.
  useEffect(() => {
    const queued = takeQueued();
    if (queued) void send(queued.text, { byVoice: queued.byVoice ?? false });
  }, [chat.queued, send]);

  // A última resposta de uma pergunta falada é lida em voz alta, quando a pessoa quer.
  const lastVoiceAnswer = useMemo(() => {
    const index = messages.findLastIndex((message) => message.role === 'maestro' && !message.pending);
    return index > 0 && messages[index - 1]?.byVoice ? messages[index]!.id : undefined;
  }, [messages]);
  const [spoken] = useState(() => new Set<string>(messages.map((message) => message.id)));

  const waiting = last?.pending === true;
  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4" data-chat-log-scroller>
        <div role="log" aria-label={ch.logLabel} aria-live="polite" aria-busy={waiting || undefined} className="flex flex-col gap-4">
          {messages.length === 0 ? <Bubble from="maestro">{ch.hello}</Bubble> : null}
          {messages.map((message, index) => {
            const autoSpeak = chat.speak && message.id === lastVoiceAnswer && !spoken.has(message.id);
            if (autoSpeak) spoken.add(message.id);
            const asked = message.role === 'maestro' ? messages.slice(0, index).findLast((before) => before.role === 'me')?.text : undefined;
            return <MessageView key={message.id} message={message} latest={index === messages.length - 1} autoSpeak={autoSpeak} asked={asked} />;
          })}
        </div>
        <div ref={end} />
      </div>
      <Suggestions thread={thread} disabled={waiting} onPick={(text) => void send(text)} />
      <Composer busy={waiting} />
      <footer className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-border px-4 py-2 text-caption text-muted-foreground">
        <span className="tabular-nums" data-chat-cost>
          {thread && thread.credits > 0 ? ch.cost(thread.credits) : ch.costFree}
        </span>
        <SpeakSwitch voiceReady={Boolean(snapshot.localAi) && snapshot.settings.localAi.voice} />
        <span className="basis-full">{ch.privacy}</span>
      </footer>
    </>
  );
}

function SpeakSwitch({ voiceReady }: { voiceReady: boolean }): ReactNode {
  const chat = useChat();
  const id = useId();
  if (!voiceReady) return null;
  return (
    <span className="inline-flex items-center gap-2" title={ch.speakAnswersHint}>
      <span id={id}>{ch.speakAnswers}</span>
      <Switch checked={chat.speak} onChange={setSpeak} labelledBy={id} />
    </span>
  );
}

/** Um balão: do Maestro à esquerda, da pessoa à direita. */
function Bubble({ from, children, voice }: { from: 'me' | 'maestro'; children: ReactNode; voice?: boolean }): ReactNode {
  if (from === 'me') {
    return (
      <div className="flex justify-end">
        <p data-chat-me className="max-w-[85%] rounded-2xl rounded-tr-sm bg-primary px-3.5 py-2 text-[0.9375rem] break-words whitespace-pre-line text-primary-foreground">
          <span className="sr-only">{ch.me}: </span>
          {children}
          {voice ? <span className="mt-0.5 block text-right text-caption opacity-80">{t.conversation.byVoice}</span> : null}
        </p>
      </div>
    );
  }
  return (
    <div className="flex items-start gap-2" data-chat-maestro>
      <span aria-hidden className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-kind-request/15 text-kind-request">
        <Sparkles className="size-3" />
      </span>
      <div className="min-w-0 flex-1 rounded-2xl rounded-tl-sm bg-muted px-3.5 py-2.5">
        <span className="sr-only">{ch.maestro}: </span>
        {children}
      </div>
    </div>
  );
}

function MessageView({ message, latest, autoSpeak, asked }: { message: ChatMessage; latest: boolean; autoSpeak: boolean; asked?: string }): ReactNode {
  if (message.role === 'me') return <Bubble from="me" voice={message.byVoice ?? false}>{message.text}</Bubble>;
  if (message.pending) {
    return (
      <Bubble from="maestro">
        <span role="status" className="inline-flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner />
          {ch.thinking}
        </span>
      </Bubble>
    );
  }
  if (message.firstDay) {
    return (
      <Bubble from="maestro">
        <FirstDayStepView message={message} active={latest} />
      </Bubble>
    );
  }
  return (
    <Bubble from="maestro">
      <ReplyView message={message} autoSpeak={autoSpeak} asked={asked} />
    </Bubble>
  );
}

/** As sugestões de pergunta: mudam com a tela, o assunto e a hora do dia. */
function Suggestions({ thread, disabled, onPick }: { thread: ChatThread | undefined; disabled: boolean; onPick: (text: string) => void }): ReactNode {
  const chat = useChat();
  const route = useRoute();
  const moment = useRoomMoment();
  const last = thread?.messages.at(-1);
  if (last?.firstDay && last.firstDay !== 'done') return null;
  const list = [
    ...(chat.subject ? [chat.subject.kind === 'explain' ? ch.askAbout.explainQuestion : ch.askAbout.firstQuestion(chat.subject.label)] : []),
    ...(route.screen === 'control' && moment === 'morning' ? [ch.suggestions.morning] : []),
    ...(route.screen === 'control' && moment === 'evening' ? [ch.suggestions.evening] : []),
    ...ch.suggestions[route.screen],
  ].filter((each, index, all) => all.indexOf(each) === index).slice(0, 3);
  return (
    <div className="px-4 pb-2">
      <ul aria-label={ch.suggestionsLabel} className="flex flex-wrap gap-1.5">
        {list.map((text) => (
          <li key={text}>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onPick(text)}
              className="inline-flex min-h-7 cursor-pointer items-center rounded-full border border-border bg-background px-2.5 text-caption hover:border-border-strong hover:bg-muted disabled:cursor-default disabled:opacity-50"
            >
              {text}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Composer({ busy }: { busy: boolean }): ReactNode {
  const { snapshot } = useApp();
  const send = useChatSend();
  const fieldId = useId();
  const [typed, setTyped] = useState('');
  const [listening, setListening] = useState(false);
  // Sem o modelo ainda, o microfone aparece do mesmo jeito: o app baixa a voz na primeira vez.
  const voiceReady = Boolean(snapshot.localAi) && snapshot.settings.localAi.voice;

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const text = typed.trim();
    if (!text || busy) return;
    setTyped('');
    void send(text);
  }

  return (
    <form onSubmit={submit} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-end gap-2 px-4 pb-3">
      <label htmlFor={fieldId} className="sr-only">
        {ch.fieldLabel}
      </label>
      <TextArea
        id={fieldId}
        data-chat-field
        rows={1}
        value={typed}
        placeholder={voiceReady ? ch.placeholderVoice : ch.placeholder}
        disabled={listening}
        onChange={(event) => setTyped(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }
        }}
        className="max-h-40 min-h-10 resize-none [field-sizing:content]"
      />
      {voiceReady ? (
        <VoiceInput
          compact
          label={ch.talk}
          disabled={busy}
          onWorking={setListening}
          onHeard={({ text }) => {
            if (snapshot.settings.conversation.sendAlone) void send(text, { byVoice: true });
            else setTyped((before) => (before.trim() ? `${before.trim()} ${text}` : text));
          }}
        />
      ) : null}
      <Button
        type="submit"
        variant="primary"
        busy={busy}
        disabled={!typed.trim() || listening}
        aria-label={ch.send}
        title={ch.send}
        icon={<Send aria-hidden className="size-4" />}
        className={cx('w-10 px-0', !voiceReady && 'col-start-3')}
      />
    </form>
  );
}

/* --------------------------------------------------------- as conversas guardadas */

function ThreadList(): ReactNode {
  const chat = useChat();
  const { now } = useApp();
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const h = ch.history_;
  const wanted = query.trim().toLocaleLowerCase('pt-BR');
  const found = wanted ? chat.threads.filter((thread) => thread.title.toLocaleLowerCase('pt-BR').includes(wanted) || thread.messages.some((message) => message.text.toLocaleLowerCase('pt-BR').includes(wanted))) : chat.threads;
  const shown = pageOf(found, page, THREADS_PAGE);
  return (
    <section aria-label={h.title} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4" data-chat-threads>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{h.title}</h3>
        <Button size="sm" variant="ghost" onClick={() => showList(false)}>
          {ch.backToChat}
        </Button>
      </div>
      <ListSearch
        label={h.search}
        value={query}
        onChange={(value) => {
          setQuery(value);
          setPage(0);
        }}
        className="flex-none [&_input]:h-9 [&_input]:text-sm"
      />
      {chat.threads.length === 0 ? (
        <p className="text-sm text-muted-foreground">{h.empty}</p>
      ) : found.length === 0 ? (
        <p className="text-sm text-muted-foreground">{h.noMatch}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
          {shown.items.map((thread) => (
            <li key={thread.id} className="flex items-center gap-2 px-3 py-2.5">
              <button type="button" onClick={() => pickThread(thread.id)} className="flex min-w-0 flex-1 cursor-pointer flex-col items-start gap-0.5 text-left">
                <span className="w-full truncate text-sm font-medium">{thread.title || ch.newChat}</span>
                <span className="text-caption text-muted-foreground">
                  {timeAgo(thread.updatedAt, now)} · {h.messages(thread.messages.length)}
                  {thread.id === chat.currentId ? ` · ${h.current}` : ''}
                </span>
              </button>
              <Button size="sm" variant="ghost" aria-label={h.remove(thread.title)} title={h.remove(thread.title)} icon={<Trash2 aria-hidden className="size-3.5" />} className="w-8 px-0" onClick={() => removeThread(thread.id)} />
            </li>
          ))}
        </ul>
      )}
      <Pager label={h.title} page={shown} onPage={setPage} />
    </section>
  );
}

/** O atalho, para o canto da caixa "Peça ao Maestro". */
export function ChatShortcut(): ReactNode {
  return <Kbd className="whitespace-nowrap max-md:hidden">{ch.shortcut}</Kbd>;
}
