import { ArrowRight, BookOpen, CircleCheck, CircleHelp, MessageCircle, Plug, X } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { GLOSSARY_ORDER, TOPIC_TERMS, searchGlossary } from '@shared/domain/help/help';
import type { GlossaryEntry, GlossaryTermId, HelpTopicId } from '@shared/domain/help/help';
import { emptyCause } from '@shared/domain/help/empty';
import type { EmptyNeed } from '@shared/domain/help/empty';
import { Button, Modal, cx } from '@/components/kit';
import { ListSearch } from '@/components/pager';
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useApp } from '@/lib/app';
import { openChat } from '@/lib/chat';
import { hrefFor } from '@/lib/router';
import { t } from '@/textos';
import { KindLegend } from '@/components/kind';
import { ApplySettingsButton } from '@/components/settings-transfer';

/**
 * A ajuda que mora em cada bloco. `HelpTip` é o "?" ao lado de um título: um
 * clique abre um balão (não uma dica de passar o mouse, que some e não aceita
 * links) com o que o bloco mostra, o que fazer com ele e as palavras do
 * glossário que ele usa. `EmptyState` é o bloco vazio que diz por quê e traz o
 * botão para resolver. `GlossaryDialog` é o glossário inteiro, com busca.
 */

const h = t.help;

/** O "?" ao lado do título de um bloco ou de uma tela. */
export function HelpTip({ topic, className, note }: { topic: HelpTopicId; className?: string; note?: string }): ReactNode {
  const { open } = useApp();
  const text = h.topics[topic];
  const terms = TOPIC_TERMS[topic];
  const titleId = useId();
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={h.what(text.title)}
          title={h.whatShort}
          data-help={topic}
          className={cx(
            'inline-grid size-6 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground normal-case hover:bg-muted hover:text-foreground data-[state=open]:bg-muted data-[state=open]:text-foreground',
            className,
          )}
        >
          <CircleHelp aria-hidden className="size-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent aria-labelledby={titleId} className="flex flex-col gap-2 tracking-normal normal-case">
        <div className="flex items-start justify-between gap-3">
          <p id={titleId} className="font-heading text-sm font-semibold text-foreground">
            {text.title}
          </p>
          <PopoverClose aria-label={h.close} className="-mt-1 -mr-1 grid size-6 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground">
            <X aria-hidden className="size-3.5" />
          </PopoverClose>
        </div>
        {/* A frase que ficava debaixo do título da tela (0.128.0: a tela mostra só o título). */}
        {note ? (
          <p data-help-note className="font-normal text-foreground">
            {note}
          </p>
        ) : null}
        <p className="font-normal text-foreground">{text.what}</p>
        <p className="font-normal text-muted-foreground">{text.todo}</p>
        <div className="mt-1 flex flex-col gap-1.5 border-t border-border pt-2.5">
          {terms.length > 0 ? (
            <>
              <p className="text-caption font-medium text-muted-foreground">{h.related}</p>
              <ul className="flex flex-wrap gap-1.5">
                {terms.map((term) => (
                  <li key={term}>
                    <PopoverClose asChild>
                      <button
                        type="button"
                        onClick={() => open({ kind: 'glossary', term })}
                        className="cursor-pointer rounded-full border border-border px-2.5 py-0.5 text-caption font-medium text-foreground hover:border-border-strong hover:bg-muted"
                      >
                        {h.glossary.terms[term].term}
                      </button>
                    </PopoverClose>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          <PopoverClose asChild>
            <button
              type="button"
              onClick={() => open({ kind: 'glossary' })}
              className="inline-flex w-fit cursor-pointer items-center gap-1.5 rounded-sm text-caption font-medium text-primary underline-offset-2 hover:underline"
            >
              <BookOpen aria-hidden className="size-3.5" />
              {h.openGlossary}
            </button>
          </PopoverClose>
          <PopoverClose asChild>
            <button
              type="button"
              data-help-ask={topic}
              onClick={() => openChat({ subject: { kind: 'help', id: topic, label: text.title, detail: `${text.what} ${text.todo}` } })}
              className="inline-flex w-fit cursor-pointer items-center gap-1.5 rounded-sm text-caption font-medium text-primary underline-offset-2 hover:underline"
            >
              <MessageCircle aria-hidden className="size-3.5" />
              {t.chat.askAbout.help}
            </button>
          </PopoverClose>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** Por que um bloco está vazio, dadas as conexões de agora. */
export function useEmptyCause(needs: readonly EmptyNeed[]): ReturnType<typeof emptyCause> {
  const { snapshot } = useApp();
  return useMemo(() => emptyCause(needs, snapshot.connections), [needs, snapshot.connections]);
}

/**
 * Um bloco vazio que ensina. Sem a conexão de que precisa: diz qual falta, o que
 * apareceria ali com ela e leva a Conexões. Com tudo conectado: diz o que vai
 * aparecer ali e, quando há, o botão para fazer aparecer.
 */
export function EmptyState({
  needs = [],
  connectText,
  quietText,
  action,
  compact = false,
  className,
}: {
  /** As conexões de que o bloco precisa, a mais importante primeiro. */
  needs?: readonly EmptyNeed[];
  /** O que apareceria aqui com a conexão. */
  connectText?: string;
  /** O que diz quando está tudo conectado e só não há nada ainda. */
  quietText: ReactNode;
  /** O botão que faz algo aparecer, quando está tudo conectado. */
  action?: { label: string; icon?: ReactNode; run: () => void };
  /** Dentro de uma lista já com borda: sem o contorno tracejado. */
  compact?: boolean;
  className?: string;
}): ReactNode {
  const cause = useEmptyCause(needs);
  if (cause.kind === 'connect') {
    // Uma linha só, sem caixa: com várias conexões faltando, a Sala não vira uma parede de avisos iguais.
    // O aviso grande, com o que falta, fica uma vez só no alto da Sala (`SetupBanner`).
    return (
      <div data-empty="connect" className={cx('flex flex-col items-start gap-1 px-4 pb-4 text-sm', compact && 'pt-3', className)}>
        <a
          href={hrefFor({ screen: 'connections' })}
          className="inline-flex items-center gap-2 rounded-sm font-medium underline-offset-2 hover:underline"
        >
          <Plug aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          {h.empty.connect[cause.need]}
          <ArrowRight aria-hidden className="size-3.5" />
        </a>
        {connectText ? <p className="ml-6 text-muted-foreground">{connectText}</p> : null}
      </div>
    );
  }
  return (
    <div
      data-empty="quiet"
      className={cx('flex flex-col items-start gap-2 text-sm', compact ? 'px-4 py-3' : 'mx-4 mb-4 rounded-lg border border-dashed border-border p-3.5', className)}
    >
      <p className="text-muted-foreground">{quietText}</p>
      {action ? (
        <Button size="sm" variant="ghost" icon={action.icon} onClick={action.run} className="-ml-2.5">
          {action.label}
        </Button>
      ) : null}
    </div>
  );
}

/**
 * O aviso do alto da Sala quando falta o que faz a Sala funcionar (o Azure
 * DevOps, uma IA): diz uma vez só o que falta e o que cada um liga, com o botão
 * para Conexões. Os blocos embaixo só lembram em uma linha.
 */
export function SetupBanner(): ReactNode {
  const { snapshot, open } = useApp();
  const missing = (['azure', 'ai'] as const).filter((need) => emptyCause([need], snapshot.connections).kind === 'connect');
  if (missing.length === 0) return null;
  const noted = snapshot.inbox.length > 0 || snapshot.tasks.length > 0;
  const steps = [
    { id: 'azure', title: 'Conectar o Azure DevOps', hint: 'Seus cards, pipelines e Subidas', done: !missing.includes('azure'), go: () => (window.location.hash = hrefFor({ screen: 'connections' })) },
    { id: 'ai', title: 'Conectar o GitHub Copilot', hint: 'Os agentes trabalham para você aprovar', done: !missing.includes('ai'), go: () => (window.location.hash = hrefFor({ screen: 'connections' })) },
    { id: 'note', title: 'Anotar o primeiro pedido', hint: 'Cole uma mensagem do Teams ou escreva', done: noted, go: () => open({ kind: 'capture' }) },
  ];
  const left = steps.filter((step) => !step.done).length;
  return (
    <section aria-labelledby="setup-banner" data-testid="setup-banner" className="flex flex-col gap-3 rounded-xl border border-primary/40 bg-primary/5 p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Plug aria-hidden className="size-5 shrink-0 text-primary" />
        <h2 id="setup-banner" className="whitespace-nowrap font-semibold">
          Primeiros passos
        </h2>
        <span className="whitespace-nowrap text-caption text-muted-foreground">faltam {left} de 3</span>
        {/* Quem recebeu a configuração de um colega aplica aqui e já começa com o Maestro do jeito do time. */}
        <span className="ml-auto flex flex-wrap items-center gap-x-2">
          <span className="hidden text-caption text-muted-foreground sm:inline">{t.app.transfer.received}</span>
          <ApplySettingsButton variant="ghost" size="sm" />
        </span>
      </div>
      <ol className="grid gap-2 md:grid-cols-3">
        {steps.map((step, index) => (
          <li key={step.id}>
            <button
              type="button"
              disabled={step.done}
              onClick={step.go}
              className="flex h-full w-full cursor-pointer items-start gap-3 rounded-lg border border-border bg-card p-3 text-left hover:border-primary disabled:cursor-default disabled:opacity-60"
            >
              {step.done ? (
                <CircleCheck aria-hidden className="mt-0.5 size-5 shrink-0 text-success" />
              ) : (
                <span aria-hidden className="grid size-5 shrink-0 place-items-center rounded-full border border-border-strong text-caption font-semibold">
                  {index + 1}
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{step.title}</span>
                <span className="block text-caption text-muted-foreground">{step.hint}</span>
              </span>
              {step.done ? null : <ArrowRight aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}

/* --------------------------------------------------------------- glossário */

type Entry = GlossaryEntry & { id: GlossaryTermId };

const ENTRIES: readonly Entry[] = GLOSSARY_ORDER.map((id) => ({ id, ...h.glossary.terms[id] }));

/** O glossário inteiro, com busca. Aberto numa palavra, rola até ela e a destaca. */
export function GlossaryDialog({ term }: { term?: GlossaryTermId }): ReactNode {
  const { close } = useApp();
  const [query, setQuery] = useState('');
  const shown = useMemo(() => searchGlossary(ENTRIES, query), [query]);
  const list = useRef<HTMLDListElement>(null);

  useEffect(() => {
    if (!term) return;
    const row = list.current?.querySelector<HTMLElement>(`[data-term="${term}"]`);
    row?.scrollIntoView({ block: 'center' });
  }, [term]);

  return (
    <Modal title={h.glossary.title} onClose={close} width="lg">
      <div className="flex flex-col gap-4">
        <p className="text-muted-foreground">{h.glossary.intro}</p>
        {/* As cores que ensinam: a mesma cor e o mesmo ícone de cada tipo de coisa, em todo o app. */}
        <section aria-labelledby="glossary-colors" className="flex flex-col gap-2 rounded-lg border border-border bg-muted/30 px-4 py-3">
          <h3 id="glossary-colors" className="text-sm font-semibold">
            {t.clareza.colors.title}
          </h3>
          <p className="text-caption text-muted-foreground">{t.clareza.colors.intro}</p>
          <KindLegend />
        </section>
        <div className="flex flex-wrap items-center gap-3">
          <ListSearch label={h.glossary.search} value={query} onChange={setQuery} className="[&_input]:h-9 [&_input]:text-sm" />
          <span className="text-caption text-muted-foreground tabular-nums" aria-live="polite">
            {h.glossary.count(shown.length, ENTRIES.length)}
          </span>
        </div>
        {shown.length === 0 ? (
          <p className="text-muted-foreground">{h.glossary.noMatch}</p>
        ) : (
          <dl ref={list} className="flex flex-col divide-y divide-border rounded-lg border border-border">
            {shown.map((entry) => (
              <div
                key={entry.id}
                data-term={entry.id}
                aria-current={entry.id === term && !query ? 'true' : undefined}
                className={cx('flex flex-col gap-1 px-4 py-3', entry.id === term && !query && 'bg-primary/10')}
              >
                <dt className="font-heading font-semibold">{entry.term}</dt>
                <dd className="text-muted-foreground">{entry.meaning}</dd>
                {entry.avoid && entry.avoid.length > 0 ? <dd className="text-caption text-muted-foreground">{h.glossary.avoid(entry.avoid)}</dd> : null}
              </div>
            ))}
          </dl>
        )}
      </div>
    </Modal>
  );
}
