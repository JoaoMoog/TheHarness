import { CalendarClock, ChevronDown, ExternalLink, ListTree, Lock, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useId, useState } from 'react';
import type { ReactNode } from 'react';
import type { CardChild, CardStatus } from '@shared/domain/tasks/cards';
import { endsWork, openChildrenIn } from '@shared/domain/tasks/cards';
import { taskRoute } from '@shared/contracts/routes';
import { levelOf } from '@shared/domain/tasks/card-tree';
import { Button, Modal, Panel, Pill, Select, cx, useDismiss } from '@/components/kit';
import { CardTypeBadge, levelName } from '@/components/card-tree';
import { useApp } from '@/lib/app';
import { rehearsalText } from '@/lib/rehearsal';
import { hrefFor } from '@/lib/router';
import { t } from '@/textos';

/**
 * O estado de um card no Azure e os filhos dele. A pessoa escolhe o estado
 * entre os que o processo do card deixa ir agora (lidos do Azure, nunca uma
 * lista fixa). Concluir um card com filhos abertos não é escondido nem passa
 * calado: os filhos abertos aparecem e é preciso dizer "mesmo assim".
 */

const s = t.cardStatus;

type Loaded = { kind: 'loading' } | { kind: 'offline' } | { kind: 'failed' } | { kind: 'ready'; status: CardStatus };

/** Lê o card, e lê de novo quando `version` muda (o card da tarefa mudou no Azure). */
function useCardStatus(cardId: number, version?: string | number): [Loaded, () => void, (status: CardStatus) => void] {
  const { api } = useApp();
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' });
  const [round, setRound] = useState(0);
  useEffect(() => {
    let gone = false;
    api.cardStatus(cardId).then(
      (status) => {
        if (!gone) setLoaded(status ? { kind: 'ready', status } : { kind: 'offline' });
      },
      () => {
        if (!gone) setLoaded({ kind: 'failed' });
      },
    );
    return () => {
      gone = true;
    };
  }, [api, cardId, version, round]);
  const again = useCallback(() => {
    setLoaded({ kind: 'loading' });
    setRound((value) => value + 1);
  }, []);
  const put = useCallback((status: CardStatus) => setLoaded({ kind: 'ready', status }), []);
  return [loaded, again, put];
}

const toneOf = (child: Pick<CardChild, 'category'>): 'ok' | 'info' | 'neutral' =>
  endsWork(child.category) ? 'ok' : child.category === 'in-progress' ? 'info' : 'neutral';

/** O estado de um card e os filhos, dentro de um painel (na tarefa) ou solto (na janela). */
export function CardStatusView({ cardId, version, bare = false }: { cardId: number; version?: string | number; bare?: boolean }): ReactNode {
  const id = useId();
  const [loaded, again, put] = useCardStatus(cardId, version);
  const body =
    loaded.kind === 'loading' ? (
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {s.loading}
      </p>
    ) : loaded.kind === 'offline' ? (
      <p className="text-sm text-muted-foreground">{s.offline}</p>
    ) : loaded.kind === 'failed' ? (
      <p className="flex flex-wrap items-center gap-3 text-sm">
        <span className="text-muted-foreground">{s.failed}</span>
        <Button size="sm" variant="ghost" icon={<RefreshCw aria-hidden className="size-3.5" />} onClick={again}>
          {s.retry}
        </Button>
      </p>
    ) : (
      <>
        {/* Na janela de um card de cima, primeiro o que ele é e faz: a pessoa não precisa ir ao Azure para entender. */}
        {bare ? <About status={loaded.status} /> : null}
        <StateChooser status={loaded.status} onChanged={put} onStale={again} typeShown={bare} />
        <ForecastLine status={loaded.status} />
        <Children status={loaded.status} />
      </>
    );
  if (bare) return <div className="flex flex-col gap-4">{body}</div>;
  // Na tarefa, uma linha só (18/12, "compactar"): o título, o estado, mudar e os filhos, que abrem embaixo.
  return (
    <Panel aria-labelledby={id} className="flex flex-col gap-3 px-5 py-3" data-card-status-line>
      {loaded.kind === 'ready' ? (
        <>
          <StateChooser status={loaded.status} onChanged={put} onStale={again} inline title={<h2 id={id} className="text-base font-semibold" title={s.hint}>{s.title}</h2>} />
          <ForecastLine status={loaded.status} />
        </>
      ) : (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h2 id={id} className="text-base font-semibold">
            {s.title}
          </h2>
          {body}
        </div>
      )}
    </Panel>
  );
}

/** A data do Azure ("2027-06-30T00:00:00Z") como a pessoa lê: 30/06/2027. */
function dayOf(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('pt-BR', { timeZone: 'UTC' });
}

/** O último pedaço de um caminho do Azure ("Projeto\\2027\\T1" → "T1"), com o caminho inteiro na dica. */
const lastOf = (path: string): string => path.split('\\').filter(Boolean).at(-1) ?? path;

/**
 * O que o card é e faz: a descrição, o que precisa ter para terminar (os
 * critérios de aceite), com quem está, a sprint, a área, quando termina e as
 * tags. O card de cima de onde ele vem abre nesta mesma janela.
 */
function About({ status }: { status: CardStatus }): ReactNode {
  const { open, snapshot } = useApp();
  const id = useId();
  const about = status.about ?? {};
  const parentTitle = status.parentId !== undefined ? titleOf(status.parentId, snapshot) : undefined;
  const facts: Array<{ label: string; value: string; title?: string }> = [
    ...(about.assignedTo ? [{ label: s.about.owner, value: about.assignedTo }] : [{ label: s.about.owner, value: s.nobody }]),
    ...(about.iteration ? [{ label: s.about.iteration, value: lastOf(about.iteration), title: about.iteration }] : []),
    ...(about.area ? [{ label: s.about.area, value: lastOf(about.area), title: about.area }] : []),
    ...(about.targetDate ? [{ label: s.about.target, value: dayOf(about.targetDate) }] : []),
    { label: s.about.project, value: status.project },
  ];
  return (
    <section aria-labelledby={id} data-card-about className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <CardTypeBadge type={status.type} />
        <span className="text-caption text-muted-foreground">#{status.id}</span>
        {status.parentId !== undefined ? (
          <span className="flex min-w-0 items-center gap-1 text-caption text-muted-foreground">
            · {s.about.partOf}
            <button
              type="button"
              onClick={() => open({ kind: 'card-status', cardId: status.parentId!, ...(parentTitle ? { title: parentTitle } : {}) })}
              className="max-w-[16rem] cursor-pointer truncate font-medium text-foreground hover:underline"
            >
              {parentTitle ?? `#${status.parentId}`}
            </button>
          </span>
        ) : null}
      </div>
      <div className="flex flex-col gap-1">
        <h3 id={id} className="text-sm font-semibold">
          {s.about.what}
        </h3>
        {about.description ? (
          <p className="max-h-64 overflow-y-auto text-sm whitespace-pre-line text-foreground">{about.description}</p>
        ) : (
          <p className="text-sm text-muted-foreground">{s.about.noDescription}</p>
        )}
      </div>
      {about.acceptance && about.acceptance.length > 0 ? (
        <div className="flex flex-col gap-1">
          <h3 className="text-sm font-semibold">{s.about.acceptance}</h3>
          <ul className="flex list-disc flex-col gap-0.5 pl-5 text-sm">
            {about.acceptance.map((line, index) => (
              <li key={index}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-md border border-border bg-muted/30 px-3 py-2.5 sm:grid-cols-3">
        {facts.map((fact) => (
          <div key={fact.label} className="min-w-0">
            <dt className="text-caption text-muted-foreground">{fact.label}</dt>
            <dd className="truncate text-sm font-medium" title={fact.title ?? fact.value}>
              {fact.value}
            </dd>
          </div>
        ))}
      </dl>
      {about.tags && about.tags.length > 0 ? (
        <ul aria-label={s.about.tags} className="flex flex-wrap gap-1.5">
          {about.tags.map((tag) => (
            <li key={tag} className="rounded bg-muted px-1.5 py-px text-caption">
              {tag}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

/** Num card de cima (feature, épico, iniciativa): "Quando fica pronto?" abre a previsão com chance. */
function ForecastLine({ status }: { status: CardStatus }): ReactNode {
  const { open, features } = useApp();
  const level = levelOf(status.type);
  if (!features.cards || (level !== 'feature' && level !== 'epic' && level !== 'initiative')) return null;
  return (
    <div>
      <Button size="sm" variant="secondary" icon={<CalendarClock aria-hidden className="size-4" />} onClick={() => open({ kind: 'forecast', cardId: status.id, title: status.title })} data-forecast-open>
        {t.forecast.open}
      </Button>
    </div>
  );
}

/** `typeShown`: o tipo já aparece no alto da janela (no "O que é e o que faz"), então aqui fica só o estado. */
function StateChooser({
  status,
  onChanged,
  onStale,
  typeShown = false,
  inline = false,
  title,
}: {
  status: CardStatus;
  onChanged: (status: CardStatus) => void;
  onStale: () => void;
  typeShown?: boolean;
  /** Numa linha só, com o título na frente e os filhos num botão que abre a lista embaixo. */
  inline?: boolean;
  title?: ReactNode;
}): ReactNode {
  const [showChildren, setShowChildren] = useState(false);
  const childrenId = useId();
  const { api, features, notify } = useApp();
  const [chosen, setChosen] = useState(status.moves[0]?.name ?? '');
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const selectId = useId();
  // O card mudou (lido de novo, ou mudado aqui): a escolha volta para o primeiro estado possível.
  useEffect(() => {
    setChosen(status.moves[0]?.name ?? '');
    setAsking(false);
  }, [status.rev, status.moves]);

  const target = status.moves.find((move) => move.name === chosen);
  const open = openChildrenIn(status.children);

  async function change(): Promise<void> {
    if (!target) return;
    setBusy(true);
    setProblem(null);
    try {
      const result = await api.setCardState(status.id, target.name, status.rev);
      if (result.ok) {
        setAsking(false);
        onChanged(result.status);
        notify(s.changed(status.id, target.name));
      } else if (result.why === 'changed') {
        setProblem(s.someoneChanged);
        onStale();
      } else if (result.why === 'refused') {
        setProblem(result.said ? s.refused(result.said) : s.refusedPlain);
      } else {
        setProblem(s.noConnection);
      }
    } catch (error) {
      setProblem(rehearsalText(error) ?? s.noConnection);
    } finally {
      setBusy(false);
    }
  }

  function start(): void {
    // Fechar com filhos abertos: primeiro se mostra quem ainda está aberto.
    if (target && endsWork(target.category) && open.length > 0) setAsking(true);
    else void change();
  }

  return (
    <div className="flex flex-col gap-3">
      <div className={cx('flex flex-wrap gap-x-4 gap-y-3', inline ? 'items-center' : 'items-end')}>
        {title}
        <div className={cx('flex gap-1', inline ? 'items-center' : 'flex-col')}>
          <span className={inline ? 'sr-only' : 'text-caption text-muted-foreground'}>{s.now}</span>
          <span className="flex items-center gap-2">
            {typeShown ? null : <CardTypeBadge type={status.type} />}
            <Pill tone={toneOf(status)}>{status.state}</Pill>
          </span>
        </div>
        {features.cardsMove ? (
          status.moves.length > 0 ? (
            <div className={cx('flex flex-wrap gap-2', inline ? 'items-center' : 'items-end')}>
              <label htmlFor={selectId} className="flex flex-col gap-1">
                <span className={inline ? 'sr-only' : 'text-caption text-muted-foreground'}>{s.moveTo}</span>
                <Select
                  id={selectId}
                  value={chosen}
                  onChange={(event) => {
                    setChosen(event.target.value);
                    setAsking(false);
                    setProblem(null);
                  }}
                  wrapperClassName="min-w-48"
                >
                  {status.moves.map((move) => (
                    <option key={move.name} value={move.name}>
                      {s.option(move.name, s.category[move.category])}
                    </option>
                  ))}
                </Select>
              </label>
              <Button variant={inline ? 'secondary' : 'primary'} busy={busy && !asking} disabled={!target || asking} onClick={start}>
                {s.change}
              </Button>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{s.noMoves}</p>
          )
        ) : (
          <p className="text-sm text-muted-foreground">{s.readOnly}</p>
        )}
        {inline ? (
          <button
            type="button"
            aria-expanded={showChildren}
            aria-controls={childrenId}
            onClick={() => setShowChildren((value) => !value)}
            className={cx(
              'ml-auto inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-sm hover:bg-muted',
              open.length > 0 ? 'text-warning' : 'text-muted-foreground',
            )}
            data-card-children-toggle
          >
            <ListTree aria-hidden className="size-4" />
            <span className="font-medium">{s.children}</span>
            <span className="text-caption">{s.childrenCount(status.children.length, open.length)}</span>
            <ChevronDown aria-hidden className={cx('size-4 transition-transform', showChildren && 'rotate-180')} />
          </button>
        ) : null}
      </div>
      {inline && showChildren ? (
        <div id={childrenId}>
          <Children status={status} />
        </div>
      ) : null}
      {asking && target ? (
        <div role="alert" className="flex flex-col gap-2 rounded-md border border-warning/50 bg-warning-soft px-3 py-2.5 text-sm">
          <p className="flex items-center gap-1.5 font-semibold text-warning">
            <Lock aria-hidden className="size-4" />
            {s.blockTitle(open.length)}
          </p>
          <ul className="flex flex-col gap-0.5">
            {open.slice(0, 5).map((child) => (
              <li key={child.id}>
                #{child.id} {child.title} · <span className="font-medium">{child.state}</span>
                {child.assignedTo ? ` · ${child.assignedTo}` : ''}
              </li>
            ))}
            {open.length > 5 ? <li className="text-muted-foreground">{s.blockMore(open.length - 5)}</li> : null}
          </ul>
          <p className="text-muted-foreground">{s.blockBody(target.name)}</p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>
              {s.blockCancel}
            </Button>
            <Button size="sm" busy={busy} onClick={() => void change()}>
              {s.blockConfirm(target.name)}
            </Button>
          </div>
        </div>
      ) : null}
      {problem ? (
        <p role="alert" className="rounded-md bg-warning-soft px-3 py-2 text-sm">
          {problem}
        </p>
      ) : null}
    </div>
  );
}

function Children({ status }: { status: CardStatus }): ReactNode {
  const { snapshot, open: show } = useApp();
  const id = useId();
  const open = openChildrenIn(status.children).length;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h3 id={id} className="flex flex-wrap items-baseline gap-x-2 text-sm font-semibold">
        <span className="inline-flex items-center gap-1.5">
          <ListTree aria-hidden className="size-4 text-muted-foreground" />
          {s.children}
        </span>
        {status.children.length > 0 ? <span className="text-caption font-normal text-muted-foreground">{s.childrenCount(status.children.length, open)}</span> : null}
      </h3>
      {status.children.length === 0 ? (
        <p className="text-sm text-muted-foreground">{s.noChildren}</p>
      ) : (
        <>
          <p className={cx('text-sm', open > 0 ? 'text-warning' : 'text-success')}>{open > 0 ? s.someOpen(open) : s.allDone}</p>
          <ul className="divide-y divide-border rounded-md border border-border">
            {status.children.map((child) => {
              const task = snapshot.tasks.find((each) => each.cardId === child.id);
              return (
                <li key={child.id} className={cx('flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2', endsWork(child.category) && 'bg-muted/40')}>
                  <span className="min-w-0 flex-1">
                    {/* A tarefa da pessoa abre a tela dela; qualquer outro filho abre aqui mesmo, sem ir ao Azure. */}
                    {task ? (
                      <a href={hrefFor(taskRoute(task))} title={s.yourTask} className="line-clamp-2 text-sm font-medium hover:underline">
                        #{child.id} {child.title}
                      </a>
                    ) : (
                      <button
                        type="button"
                        title={s.seeFor(child.title)}
                        onClick={() => show({ kind: 'card-status', cardId: child.id, title: child.title })}
                        className="line-clamp-2 cursor-pointer text-left text-sm font-medium hover:underline"
                      >
                        #{child.id} {child.title}
                      </button>
                    )}
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-caption text-muted-foreground">
                      <CardTypeBadge type={child.type} />
                      <span>{child.assignedTo ?? s.nobody}</span>
                    </span>
                  </span>
                  <Pill tone={toneOf(child)}>
                    <span className="sr-only">{levelName(child.type)} </span>
                    {child.state}
                  </Pill>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}

/** A janela com o estado e os filhos de um card que não é tarefa da pessoa (uma Iniciativa, um Épico de cima). */
export function CardStatusDialog({ cardId, title }: { cardId: number; title?: string }): ReactNode {
  const { close, snapshot } = useApp();
  const url = azureUrlOf(cardId, snapshot);
  return (
    <Modal
      title={title ?? s.titleFor(cardId)}
      kind="card"
      onClose={close}
      width="lg"
      footer={
        <>
          {url ? (
            <a href={url} target="_blank" rel="noreferrer" className="mr-auto inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
              {t.cards.open}
              <ExternalLink aria-hidden className="size-3.5" />
            </a>
          ) : null}
          <CloseButton />
        </>
      }
    >
      <CardStatusView cardId={cardId} bare />
    </Modal>
  );
}

function CloseButton(): ReactNode {
  const dismiss = useDismiss();
  return (
    <Button variant="ghost" onClick={dismiss}>
      {t.common.close}
    </Button>
  );
}

/** O título de um card que o app já conhece (uma tarefa ou um card de cima na árvore de uma). */
function titleOf(cardId: number, snapshot: ReturnType<typeof useApp>['snapshot']): string | undefined {
  for (const task of snapshot.tasks) {
    if (task.cardId === cardId) return task.title;
    const found = task.card?.path?.find((each) => each.id === cardId);
    if (found) return found.title;
  }
  return undefined;
}

/** A página do card no Azure: a mesma que a árvore das tarefas guardou para ele. */
function azureUrlOf(cardId: number, snapshot: ReturnType<typeof useApp>['snapshot']): string | undefined {
  for (const task of snapshot.tasks) {
    if (task.cardId === cardId && task.card) return task.card.url;
    const found = task.card?.path?.find((each) => each.id === cardId);
    if (found) return found.url;
  }
  return undefined;
}
