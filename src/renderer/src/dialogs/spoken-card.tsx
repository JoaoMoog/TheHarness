import { ArrowUpRight, ChevronRight, GitBranch, ListChecks, Mic, Paperclip, Plus, RefreshCw, Search, Sparkles, SquareKanban, Trash2, TriangleAlert } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { HOURS_MIN, MAX_SPOKEN_CARDS, cleanSpokenCards, snapHours } from '@shared/domain/tasks/spoken-cards';
import type { ParentOption, SpokenCard, SpokenCreated, SpokenDraft, SpokenParent } from '@shared/domain/tasks/spoken-cards';
import { parentMatches, parentScopes, parentsThatFit, parentsUnder } from '@shared/domain/tasks/board-pattern';
import type { BoardPattern, CardStory } from '@shared/domain/tasks/board-pattern';
import { Button, CancelButton, Field, Modal, Select, TextArea, TextInput, ToneIcon, cx, useDismiss } from '@/components/kit';
import { Spinner } from '@/components/ui/spinner';
import { VoiceInput } from '@/components/voice-input';
import { AttachmentChips } from '@/components/attachments';
import type { AttachedFile, CapturedImage } from '@shared/domain/model';
import { useApp } from '@/lib/app';
import type { ReadyCard, SystemWhy } from '@/lib/app';
import { t } from '@/textos';
import { foundByDefault, foundLines } from '@shared/domain/tasks/card-research';
import type { CardResearch, RepeatedRequest, SimilarCard } from '@shared/domain/tasks/card-research';
import { AgentResearch, PeopleEditor, QuestionsEditor, TasksEditor } from './spoken-card-agent';

/**
 * "Criar card falando": um modal por cima de onde a pessoa está. Ela clica no
 * microfone e fala ("registra uma atividade para mim de criação de
 * aprovação"); a fala vira texto aqui mesmo, no computador, e o Maestro monta
 * o rascunho de um ou mais cards. Ela confere tipo, título, descrição e onde
 * cada card fica na árvore, e só o clique em "Criar" manda para o Azure.
 */

const s = t.spoken;
/** Quantos cards de cima o "Fica dentro de" mostra antes de "Mostrar todos". */
const PARENTS_SHOWN = 8;
/** Com filtro, até quantos aparecem. */
const PARENTS_FILTERED = 60;

type Stage =
  | { kind: 'say' }
  | { kind: 'understanding' }
  | { kind: 'review'; draft: SpokenDraft }
  | { kind: 'done'; draft: SpokenDraft; created: SpokenCreated[]; problem?: string };

/** Um modal só, que muda por dentro: dizer, conferir e o que foi criado. */
export function SpokenCardDialog({
  listen = false,
  text: start = '',
  inboxId,
  taskId,
  systemId: forSystem,
  systemWhy,
  ready,
  codeSessionId,
  trailKey,
  requestId,
  images,
  files,
}: {
  listen?: boolean;
  text?: string;
  /** O pedido anotado que vira card: sai dos pedidos depois de criado. */
  inboxId?: string;
  /** A tarefa só do Maestro que ganha o card. */
  taskId?: string;
  systemId?: string;
  /** Por que este sistema (o card de uma sessão do VS Code). */
  systemWhy?: SystemWhy | undefined;
  /** O card já escrito: vai como está para conferir. */
  ready?: ReadyCard;
  /** A sessão do VS Code de onde o card nasce: criado, o primeiro card fica ligado a ela. */
  codeSessionId?: string | undefined;
  /** O elo solto (branch ou execução) que o card novo adota. */
  trailKey?: string | undefined;
  /** O rascunho pronto do "Para aprovar" (ideia 1): abre já para conferir. */
  requestId?: string | undefined;
  /** O que a pessoa anexou ao anotar (17/12): vai anexado ao card. */
  images?: CapturedImage[] | undefined;
  files?: AttachedFile[] | undefined;
}): ReactNode {
  const { api, close, notify, systemId: chosenOnTop } = useApp();
  const systemId = forSystem ?? chosenOnTop;
  // De onde veio: um pedido anotado ou uma tarefa sem card; o rascunho diz o que acontece com eles.
  const from = taskId ? 'task' : inboxId ? 'request' : undefined;
  const [stage, setStage] = useState<Stage>({ kind: 'say' });
  const [text, setText] = useState(start);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  // O rascunho como a pessoa está deixando.
  const [cards, setCards] = useState<SpokenCard[]>([]);
  const [chosenSystem, setChosenSystem] = useState<string | undefined>(undefined);
  const [creating, setCreating] = useState(false);
  // Trocar o sistema refaz o rascunho para o board dele: tipos, cards de cima, sprint, tags e o pai sugerido.
  const [switching, setSwitching] = useState<string | null>(null);
  const [switched, setSwitched] = useState(false);
  // O que o agente procurou (ideias 4–7, 10) e os pedidos repetidos juntados a este.
  const [research, setResearch] = useState<CardResearch | null>(null);
  const [researching, setResearching] = useState(false);
  const [joined, setJoined] = useState<string[]>([]);
  const [commenting, setCommenting] = useState<number | null>(null);
  const researchRun = useRef(0);
  // Os anexos de quem anotou vão junto, em cada rascunho que se refaz.
  const attached = { ...(images?.length ? { images } : {}), ...(files?.length ? { files } : {}) };
  const lastSaid = useRef('');
  const textId = useId();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function understand(said: string): Promise<void> {
    const clean = said.trim();
    if (!clean) {
      setProblem(s.empty);
      return;
    }
    setProblem(null);
    setStage({ kind: 'understanding' });
    lastSaid.current = clean;
    const draft = await api
      .understandSpokenCards({ text: clean, ...(systemId ? { systemId } : {}), ...(ready && clean === start.trim() ? { ready } : {}), ...(inboxId ? { inboxId } : {}), ...(taskId ? { taskId } : {}), ...attached })
      .catch(() => null);
    if (!mounted.current) return;
    if (!draft || draft.cards.length === 0) {
      setProblem(s.nothingUnderstood);
      setStage({ kind: 'say' });
      return;
    }
    setCards(draft.cards);
    setChosenSystem(draft.systemId);
    setStage({ kind: 'review', draft });
    void look(draft, draft.cards[0]!);
  }

  /** O agente procura enquanto a pessoa confere: só lê. O primeiro card é o assunto. */
  async function look(draft: SpokenDraft, card: SpokenCard): Promise<void> {
    const run = ++researchRun.current;
    setResearching(true);
    setResearch(null);
    const found = await api
      .researchCard({
        title: card.title,
        summary: card.summary,
        type: card.type,
        said: draft.said,
        ...(draft.systemId ? { systemId: draft.systemId } : {}),
        ...((inboxId ?? draft.inboxId) ? { inboxId: (inboxId ?? draft.inboxId)! } : {}),
        ...(taskId ? { taskId } : {}),
      })
      .catch(() => null);
    if (!mounted.current || run !== researchRun.current) return;
    setResearching(false);
    setResearch(found);
    // O que o agente achou já vem marcado para ir no card (menos os parecidos); a pessoa desmarca o que não quer.
    if (!found) return;
    const marked = foundLines(found).filter((line) => foundByDefault([line]).length > 0).map((line) => line.text);
    if (marked.length === 0) return;
    setCards((current) => current.map((each, index) => (index === 0 && !each.found?.length ? { ...each, found: marked } : each)));
  }

  // Um rascunho que o Maestro já deixou pronto (ideia 1): abre direto na conferência.
  const fromRequest = useRef(false);
  useEffect(() => {
    if (fromRequest.current || !requestId) return;
    fromRequest.current = true;
    setStage({ kind: 'understanding' });
    void api
      .draftOfRequest(requestId)
      .catch(() => null)
      .then((draft) => {
        if (!mounted.current) return;
        if (!draft || draft.cards.length === 0) {
          setProblem(t.cardsAhead.draftGone);
          setStage({ kind: 'say' });
          return;
        }
        lastSaid.current = draft.said;
        setCards(draft.cards);
        setChosenSystem(draft.systemId);
        setJoined(draft.joined ?? []);
        setStage({ kind: 'review', draft });
        void look(draft, draft.cards[0]!);
      });
  }, [requestId]);

  /** "Juntar": o pedido repetido vai junto deste; quem pediu entra em "O que foi pedido". */
  function join(request: RepeatedRequest): void {
    if (joined.includes(request.inboxId)) return;
    setJoined((current) => [...current, request.inboxId]);
    if (!request.from) return;
    setCards((current) =>
      current.map((card, index) => {
        if (index !== 0) return card;
        const story = card.story ?? { asked: '', done: '', next: '', progress: 0 };
        return { ...card, story: { ...story, asked: [story.asked.trim(), t.cardsAhead.research.joinedAsked(request.from!)].filter(Boolean).join(' ') } };
      }),
    );
  }

  /** "Comentar nele": o pedido vai como comentário no card que já existe, e nada novo é criado. */
  async function commentOn(similar: SimilarCard): Promise<void> {
    setCommenting(similar.id);
    setProblem(null);
    try {
      await api.commentOnExistingCard({ cardId: similar.id, text: t.cardsAhead.research.commentText(lastSaid.current || cards[0]?.title || ''), ...(inboxId ? { inboxId } : {}) });
      if (!mounted.current) return;
      notify(t.cardsAhead.research.commented(similar.id));
      close();
    } catch (error) {
      if (mounted.current) setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      if (mounted.current) setCommenting(null);
    }
  }

  /** "Fica dentro dele": o card parecido vira o pai do primeiro card. */
  function inside(similar: SimilarCard): void {
    if (stage.kind !== 'review') return;
    const known = stage.draft.parents.some((parent) => parent.id === similar.id);
    if (!known) setStage({ kind: 'review', draft: { ...stage.draft, parents: [{ id: similar.id, type: similar.type, title: similar.title }, ...stage.draft.parents] } });
    setCards((current) => current.map((card, index) => (index === 0 ? { ...card, parent: { kind: 'card', id: similar.id } } : card)));
  }

  // Um texto que já chegou (da busca ou da conversa com o Maestro) é entendido na hora.
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !start.trim()) return;
    started.current = true;
    void understand(start);
  }, [start]);

  async function switchSystem(next: string): Promise<void> {
    if (!next || next === chosenSystem || stage.kind !== 'review') return;
    const before = chosenSystem;
    setChosenSystem(next);
    setSwitching(next);
    setProblem(null);
    const said = lastSaid.current;
    const draft = await api.understandSpokenCards({ text: said, systemId: next, ...(ready && said === start.trim() ? { ready } : {}), ...(inboxId ? { inboxId } : {}), ...(taskId ? { taskId } : {}), ...attached }).catch(() => null);
    if (!mounted.current) return;
    setSwitching(null);
    if (!draft || draft.cards.length === 0) {
      if (before) setChosenSystem(before);
      setProblem(s.switchFailed);
      return;
    }
    setSwitched(true);
    setCards(draft.cards);
    setChosenSystem(draft.systemId ?? next);
    setStage({ kind: 'review', draft });
    void look(draft, draft.cards[0]!);
  }

  function again(): void {
    setText('');
    setProblem(null);
    setCards([]);
    setResearch(null);
    setJoined([]);
    researchRun.current++;
    setRound((n) => n + 1);
    setStage({ kind: 'say' });
  }

  async function create(first: SpokenDraft): Promise<void> {
    setCreating(true);
    setProblem(null);
    const draft: SpokenDraft = {
      ...first,
      cards,
      ...(chosenSystem ? { systemId: chosenSystem } : {}),
      ...(inboxId ? { inboxId } : {}),
      ...(taskId ? { taskId } : {}),
      ...(joined.length > 0 ? { joined } : {}),
      ...(requestId ? { requestId } : {}),
    };
    try {
      const result = await api.createSpokenCards(draft);
      if (!mounted.current) return;
      if (result.created.length === 0) {
        setProblem(result.problem ?? s.nothing);
        return;
      }
      const linkable = result.created.find((made) => made.cardId !== undefined);
      if (trailKey && linkable?.cardId !== undefined) await api.decideTrailLink(trailKey, `card:${linkable.cardId}`).catch(() => undefined);
      if (codeSessionId && linkable?.cardId !== undefined) await api.decideCodeSession({ sessionId: codeSessionId, link: { cardId: linkable.cardId } }).catch(() => undefined);
      if (!mounted.current) return;
      setStage({ kind: 'done', draft, created: result.created, ...(result.problem ? { problem: result.problem } : {}) });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      if (mounted.current) setCreating(false);
    }
  }

  if (stage.kind === 'review') {
    const valid = cleanSpokenCards(cards).length;
    const azure = stage.draft.goes === 'azure';
    return (
      <Modal
        title={s.review}
        kind="request"
        onClose={close}
        width="lg"
        footer={
          <>
            <Button variant="ghost" disabled={creating} icon={<Mic aria-hidden className="size-4" />} onClick={again}>
              {s.talkAgain}
            </Button>
            <Button variant="primary" busy={creating} disabled={creating || valid === 0 || switching !== null} onClick={() => void create(stage.draft)}>
              {creating ? s.creating : azure ? s.create(valid) : s.keep(valid)}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
        <AgentResearch
          research={research}
          loading={researching}
          card={cards[0]}
          onCard={(next) => setCards((current) => current.map((card, index) => (index === 0 ? next : card)))}
          joined={joined}
          onJoin={join}
          onComment={(similar) => void commentOn(similar)}
          onInside={inside}
          commenting={commenting}
        />
        {azure && (stage.draft.images?.length || stage.draft.files?.length) ? (
          <section aria-label={t.attachments.goesWithCard} className="flex items-start gap-2" data-testid="card-attachments">
            <span title={t.attachments.goesWithCard} className="mt-2 shrink-0 text-muted-foreground">
              <Paperclip aria-hidden className="size-4" />
            </span>
            <AttachmentChips
              images={stage.draft.images ?? []}
              files={stage.draft.files ?? []}
              onRemove={(at) => {
                const shown = stage.draft.images ?? [];
                const next =
                  at < shown.length
                    ? { ...stage.draft, images: shown.filter((_, index) => index !== at) }
                    : { ...stage.draft, files: (stage.draft.files ?? []).filter((_, index) => index !== at - shown.length) };
                setStage({ kind: 'review', draft: next });
              }}
            />
          </section>
        ) : null}
        <Review
          draft={stage.draft}
          cards={cards}
          setCards={setCards}
          systemId={chosenSystem}
          setSystemId={(next) => void switchSystem(next)}
          switching={switching}
          why={switched ? 'switched' : systemWhy}
          problem={problem}
          from={from}
        />
        </div>
      </Modal>
    );
  }

  if (stage.kind === 'done') {
    const azure = stage.draft.goes === 'azure';
    return (
      <Modal
        title={azure ? s.created(stage.created.filter((made) => !made.child).length) : s.kept(stage.created.length)}
        kind="request"
        onClose={close}
        width="lg"
        footer={
          <>
            <DismissButton />
            <Button variant="primary" icon={<Mic aria-hidden className="size-4" />} onClick={again}>
              {s.another}
            </Button>
          </>
        }
      >
        <Done draft={stage.draft} created={stage.created} problem={stage.problem} />
      </Modal>
    );
  }

  const understanding = stage.kind === 'understanding';
  return (
    <Modal
      title={from ? t.cardRequired.makeCard : s.title}
      kind="request"
      onClose={close}
      width="lg"
      footer={
        <>
          <CancelButton />
          <Button
            variant="primary"
            icon={<Sparkles aria-hidden className="size-4" />}
            busy={understanding}
            disabled={understanding || voiceBusy || !text.trim()}
            onClick={() => void understand(text)}
          >
            {understanding ? s.understanding : s.understand}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4" data-testid="spoken-card">
        <p className="text-muted-foreground">{s.intro}</p>
        {understanding ? (
          <p role="status" className="inline-flex items-center gap-2 text-sm">
            <Spinner />
            {s.understanding}
          </p>
        ) : (
          <VoiceInput
            key={round}
            label={s.talk}
            autoStart={listen || round > 0}
            onWorking={setVoiceBusy}
            onHeard={(heard) => {
              const said = text.trim() ? `${text.trim()} ${heard.text}` : heard.text;
              setText(said);
              // Ouvido é entendido na hora: a pessoa falou para criar, não para revisar o texto.
              void understand(said);
            }}
          />
        )}
        <Field label={s.saidLabel} htmlFor={textId}>
          <TextArea
            id={textId}
            grow
            disabled={understanding}
            placeholder={s.saidPlaceholder}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              void understand(text);
            }}
            className="min-h-[calc(3lh+1rem+2px)]"
          />
        </Field>
        <p className="text-caption text-muted-foreground">{s.example}</p>
        {problem ? (
          <p role="alert" className="flex items-start gap-2 text-sm">
            <ToneIcon tone="warn" className="mt-0.5 shrink-0" />
            <span>{problem}</span>
          </p>
        ) : null}
      </div>
    </Modal>
  );
}

/** "Fechar" no rodapé: de dentro do modal, para fechar com a animação e devolver o foco. */
function DismissButton(): ReactNode {
  const dismiss = useDismiss();
  return (
    <Button variant="ghost" onClick={() => dismiss()}>
      {s.close}
    </Button>
  );
}

/* ------------------------------------------------------------- o rascunho */

/** Os cards de cima lidos com o rascunho e os achados pela busca no Azure, sem repetir. */
function mergeParents(first: readonly ParentOption[], more: readonly ParentOption[]): ParentOption[] {
  if (more.length === 0) return [...first];
  const known = new Set(first.map((each) => each.id));
  return [...first, ...more.filter((each) => !known.has(each.id))];
}

/** Para o `<select>`: "d:c1" é um card do rascunho, "c:4521" um card que já existe. */
const parentValue = (parent: SpokenParent | undefined): string => (!parent ? '' : parent.kind === 'draft' ? `d:${parent.id}` : `c:${parent.id}`);
function parentOf(value: string): SpokenParent | undefined {
  if (value.startsWith('d:')) return { kind: 'draft', id: value.slice(2) };
  if (value.startsWith('c:')) return { kind: 'card', id: Number(value.slice(2)) };
  return undefined;
}

function Review({
  draft: first,
  cards,
  setCards,
  systemId,
  setSystemId,
  switching,
  why,
  problem,
  from,
}: {
  draft: SpokenDraft;
  cards: SpokenCard[];
  setCards: (change: (current: SpokenCard[]) => SpokenCard[]) => void;
  systemId: string | undefined;
  setSystemId: (id: string) => void;
  /** O sistema para onde o rascunho está sendo refeito. */
  switching: string | null;
  /** Por que este sistema; 'switched': a pessoa trocou. */
  why: SystemWhy | 'switched' | undefined;
  problem: string | null;
  from?: 'task' | 'request';
}): ReactNode {
  const { snapshot } = useApp();
  const systemFieldId = useId();
  const system = snapshot.systems.find((each) => each.id === systemId) ?? (first.goes === 'azure' && !systemId ? snapshot.systems[0] : undefined);
  const cardSystems = snapshot.systems.filter((each) => each.cards.azureProject);

  const change = (index: number, next: SpokenCard): void => setCards((current) => current.map((card, position) => (position === index ? next : card)));
  // Os ids seguem a posição; um pai que saiu deixa o filho solto.
  const renumber = (list: readonly SpokenCard[]): SpokenCard[] => {
    const ids = new Map(list.map((card, index) => [card.id, `c${index + 1}`]));
    return list.map((card, index) => {
      const { parent, ...rest } = card;
      const id = `c${index + 1}`;
      if (parent?.kind !== 'draft') return parent ? { ...rest, id, parent } : { ...rest, id };
      const to = ids.get(parent.id);
      return to && Number(to.slice(1)) - 1 < index ? { ...rest, id, parent: { kind: 'draft', id: to } } : { ...rest, id };
    });
  };
  const remove = (index: number): void => setCards((current) => renumber(current.filter((_, position) => position !== index)));
  const add = (): void => setCards((current) => [...current, { id: `c${current.length + 1}`, title: s.newTitle, summary: '', acceptance: [], type: '' }]);

  const azure = first.goes === 'azure';
  return (
    <div className="flex flex-col gap-4" data-testid="spoken-review">
      <div className="flex flex-col gap-1">
        {first.by === 'kept' || first.known ? null : <p className="text-sm">{s.saidQuote(first.said)}</p>}
        <p className="inline-flex items-center gap-1.5 text-caption text-muted-foreground">
          {first.by === 'ai' ? <Sparkles aria-hidden className="size-3.5 shrink-0" /> : null}
          {first.by === 'ai' ? s.byAi(first.model) : first.by === 'kept' ? t.cardRequired.kept : s.byRules[first.noAi ?? 'no-ai']}
        </p>
      </div>
      {azure ? (
        <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/40 p-3" data-testid="spoken-destination">
          <div className="flex flex-wrap items-end gap-3">
            {cardSystems.length > 1 ? (
              <Field label={s.system} htmlFor={systemFieldId}>
                <Select id={systemFieldId} value={system?.id ?? ''} disabled={switching !== null} onChange={(event) => setSystemId(event.target.value)} wrapperClassName="w-full sm:w-64">
                  {system ? null : <option value="">{s.systemPick}</option>}
                  {cardSystems.map((each) => (
                    <option key={each.id} value={each.id}>
                      {each.name}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}
            {system ? (
              <p className="inline-flex min-h-9 items-center gap-1.5 text-sm" data-testid="spoken-goes">
                <span className="sr-only">{s.goesAzure(system.cards.azureProject, system.cards.board)}</span>
                <SquareKanban aria-hidden className="size-4 shrink-0 text-kind-card" />
                <span aria-hidden className="font-medium">{system.cards.azureProject}</span>
                <ChevronRight aria-hidden className="size-3.5 text-muted-foreground" />
                <span aria-hidden>{system.cards.board}</span>
              </p>
            ) : null}
          </div>
          {switching ? (
            <p className="inline-flex items-center gap-1.5 text-caption text-muted-foreground" role="status">
              <Spinner className="size-3.5" />
              {s.switching(snapshot.systems.find((each) => each.id === switching)?.name ?? '')}
            </p>
          ) : why ? (
            <SystemReason why={why} />
          ) : null}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{s.goesInbox}</p>
      )}
      {azure && from ? (
        <p className="rounded-md bg-muted px-3.5 py-2.5 text-sm" data-testid="spoken-from">
          {from === 'task' ? t.cardRequired.forTask : t.cardRequired.fromRequest}
        </p>
      ) : null}
      <ol className="flex flex-col gap-3">
        {cards.map((card, index) => (
          <CardEditor
            key={card.id}
            card={card}
            index={index}
            all={cards}
            draft={first}
            single={cards.length === 1}
            onChange={(next) => change(index, next)}
            onRemove={() => remove(index)}
          />
        ))}
      </ol>
      {cards.length < MAX_SPOKEN_CARDS ? (
        <Button variant="secondary" icon={<Plus aria-hidden className="size-4" />} onClick={add} className="self-start">
          {s.add}
        </Button>
      ) : null}
      <p className="text-caption text-muted-foreground">{s.approval}</p>
      {problem ? (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      ) : null}
    </div>
  );
}

/** Por que o card vai para este sistema, numa linha com ícone. */
function SystemReason({ why }: { why: SystemWhy | 'switched' }): ReactNode {
  if (why === 'switched') {
    return (
      <p className="inline-flex items-center gap-1.5 text-caption text-muted-foreground" data-testid="spoken-system-why">
        <RefreshCw aria-hidden className="size-3.5 shrink-0" />
        {s.systemSwitched}
      </p>
    );
  }
  const warn = why.why === 'none';
  const Icon = warn ? TriangleAlert : why.why === 'task' ? ListChecks : GitBranch;
  return (
    <p className={cx('inline-flex items-center gap-1.5 text-caption', warn ? 'text-warning' : 'text-muted-foreground')} data-testid="spoken-system-why">
      <Icon aria-hidden className="size-3.5 shrink-0" />
      {s.systemWhy[why.why](why.repository)}
    </p>
  );
}

/** Um card do rascunho: tipo, título, descrição, critérios (recolhidos) e onde fica. */
function CardEditor({
  card,
  index,
  all,
  draft,
  single,
  onChange,
  onRemove,
}: {
  card: SpokenCard;
  index: number;
  all: readonly SpokenCard[];
  draft: SpokenDraft;
  single: boolean;
  onChange: (next: SpokenCard) => void;
  onRemove: () => void;
}): ReactNode {
  const id = useId();
  const before = all.slice(0, index);
  const typeIsKnown = !card.type || draft.types.includes(card.type);
  // "Fica dentro de": só os cards de cima do nível certo para o tipo, os mais parecidos primeiro (e o escolhido, sempre).
  const [allParents, setAllParents] = useState(false);
  // Filtros do "Fica dentro de": por Iniciativa/Épico (o que está debaixo dele) e por busca (número ou palavras).
  const [scope, setScope] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  // A busca vai também ao Azure (17/12): o card de cima que não veio na lista lida (de outra área, antigo) aparece pelo número ou nome.
  const { api } = useApp();
  const [remote, setRemote] = useState<ParentOption[]>([]);
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    const text = query.trim();
    if (draft.goes !== 'azure' || text.replace(/#/g, '').length < 2) return;
    let live = true;
    const timer = setTimeout(() => {
      setSearching(true);
      api
        .searchSpokenParents({ ...(draft.systemId ? { systemId: draft.systemId } : {}), text })
        .then((found) => {
          if (!live) return;
          setRemote((current) => {
            const known = new Set(current.map((each) => each.id));
            return [...current, ...found.filter((each) => !known.has(each.id))];
          });
        })
        .catch(() => undefined)
        .finally(() => live && setSearching(false));
    }, 400);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [api, draft.goes, draft.systemId, query]);
  const everyParent = mergeParents(draft.parents, remote);
  // Um pai fechado só serve para a trilha e o filtro.
  const choosable = everyParent.filter((parent) => !parent.closed);
  const ranked = parentsThatFit(card.type || 'User Story', card.title, choosable);
  const pool = allParents ? choosable : ranked;
  const scopes = parentScopes(everyParent, pool.length > 0 ? pool : choosable);
  const filtering = scope !== null || query.trim() !== '';
  // Com filtro, a busca olha todos os cards de cima (os do nível certo primeiro).
  const searched = filtering && !allParents ? [...ranked, ...choosable.filter((parent) => !ranked.includes(parent))] : pool;
  const filtered = searched.filter((parent) => (scope === null || parentsUnder(everyParent, scope).includes(parent)) && (!query.trim() || parentMatches(parent, query)));
  const fitting = filtering ? filtered.slice(0, PARENTS_FILTERED) : allParents ? filtered : filtered.slice(0, PARENTS_SHOWN);
  const chosenParent = card.parent?.kind === 'card' ? everyParent.find((parent) => parent.id === (card.parent as { id: number }).id) : undefined;
  const shownParents = chosenParent && !fitting.includes(chosenParent) ? [chosenParent, ...fitting] : fitting;
  const showFilters = choosable.length > PARENTS_SHOWN || filtering || draft.goes === 'azure';
  const titleOf = new Map(everyParent.map((parent) => [parent.id, parent.title]));
  const withParent = (value: string): SpokenCard => {
    const { parent: _old, ...rest } = card;
    const parent = parentOf(value);
    return parent ? { ...rest, parent } : rest;
  };
  return (
    <li className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4" data-spoken-card={card.id}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="inline-flex items-center gap-2 text-sm font-semibold">
          {single ? s.theCard : s.card(index + 1)}
          {card.proposed ? (
            <span className="rounded-full bg-primary/15 px-2 py-0.5 text-caption font-medium text-foreground" data-testid="spoken-proposed">
              {s.proposed}
            </span>
          ) : null}
        </h3>
        {single ? null : <Button size="sm" variant="ghost" aria-label={`${s.remove}: ${s.card(index + 1)}`} onClick={onRemove} icon={<Trash2 aria-hidden className="size-4" />} />}
      </div>
      {card.proposed ? <p className="text-caption text-muted-foreground">{s.proposedHint}</p> : null}
      <div className={cx('grid gap-3', draft.types.length > 0 && 'sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)]')}>
        {draft.types.length > 0 ? (
          <div className="flex min-w-0 flex-col gap-1.5">
            <label htmlFor={`${id}-type`} className="text-sm font-medium">
              {s.type}
            </label>
            <Select id={`${id}-type`} value={typeIsKnown ? card.type : ''} onChange={(event) => onChange({ ...card, type: event.target.value })} wrapperClassName="w-full">
              <option value="">{s.typeDefault('')}</option>
              {draft.types.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </Select>
          </div>
        ) : null}
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor={`${id}-title`} className="text-sm font-medium">
            {s.cardTitle}
          </label>
          <TextInput id={`${id}-title`} value={card.title} required onChange={(event) => onChange({ ...card, title: event.target.value })} />
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-summary`} className="text-sm font-medium">
          {s.summary}
        </label>
        <TextArea grow id={`${id}-summary`} className="min-h-12" value={card.summary} onChange={(event) => onChange({ ...card, summary: event.target.value })} />
      </div>
      {card.proposed && !card.story ? null : <StoryEditor card={card} onChange={onChange} />}
      <QuestionsEditor card={card} onChange={onChange} />
      {draft.goes === 'azure' ? <PeopleEditor card={card} onChange={onChange} /> : null}
      {draft.goes === 'azure' ? <PlanningEditor card={card} board={draft.board} onChange={onChange} /> : null}
      {draft.goes === 'azure' && !card.proposed ? <TasksEditor card={card} onChange={onChange} /> : null}
      <details className="group">
        <summary className="cursor-pointer text-sm font-medium text-muted-foreground hover:text-foreground">
          {s.criteriaCount(card.acceptance.filter((line) => line.trim()).length)}
        </summary>
        <div className="mt-2 flex flex-col gap-1.5">
          <label htmlFor={`${id}-criteria`} className="text-caption text-muted-foreground">
            {s.criteriaHint}
          </label>
          <TextArea
            grow
            id={`${id}-criteria`}
            className="min-h-16"
            value={card.acceptance.join('\n')}
            onChange={(event) => onChange({ ...card, acceptance: event.target.value.split('\n') })}
          />
        </div>
      </details>
      {before.length > 0 || draft.parents.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-parent`} className="text-sm font-medium">
            {s.parent}
          </label>
          {showFilters ? (
            <div className="flex flex-wrap items-center gap-2" data-testid="spoken-parent-filters">
              {scopes.length > 0 ? (
                <Select
                  aria-label={s.parentScope}
                  value={scope === null ? '' : String(scope)}
                  onChange={(event) => setScope(event.target.value ? Number(event.target.value) : null)}
                  wrapperClassName="w-full sm:w-auto sm:min-w-52 sm:max-w-72"
                  className="h-8 text-caption"
                >
                  <option value="">{s.parentScopeAll}</option>
                  {scopes.map((each) => (
                    <option key={each.id} value={each.id}>
                      {s.parentScopeOption(each.type, each.title)}
                    </option>
                  ))}
                </Select>
              ) : null}
              <div className="relative min-w-40 flex-1">
                <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <TextInput type="search" aria-label={s.parentSearch} placeholder={s.parentSearch} value={query} onChange={(event) => setQuery(event.target.value)} className="h-8 pl-8 text-caption" />
              </div>
            </div>
          ) : null}
          <Select id={`${id}-parent`} value={parentValue(card.parent)} onChange={(event) => onChange(withParent(event.target.value))} wrapperClassName="w-full">
            <option value="">{s.parentNone}</option>
            {before.length > 0 ? (
              <optgroup label={s.parentDraftGroup}>
                {before.map((other, position) => (
                  <option key={other.id} value={`d:${other.id}`}>
                    {s.parentDraft(position + 1, other.title)}
                  </option>
                ))}
              </optgroup>
            ) : null}
            {shownParents.length > 0 ? (
              <optgroup label={allParents || filtering ? s.parentCardGroup : s.parentFitGroup(card.type)}>
                {shownParents.map((parent) => (
                  <option key={parent.id} value={`c:${parent.id}`}>
                    {s.parentCard(parent.id, parent.type, parent.title, parent.parentId !== undefined ? titleOf.get(parent.parentId) : undefined)}
                  </option>
                ))}
              </optgroup>
            ) : null}
          </Select>
          {showFilters ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-caption text-muted-foreground" aria-live="polite">
                {searching ? s.parentSearching : filtering ? s.parentFound(filtered.length) : allParents ? null : s.parentHint(fitting.length, pool.length)}
              </span>
              <label className="inline-flex items-center gap-2 text-caption">
                <input type="checkbox" checked={allParents} onChange={(event) => setAllParents(event.target.checked)} className="size-4 accent-primary" />
                {s.parentShowAll}
              </label>
            </div>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

/** A descrição no padrão: o que foi pedido, o que foi feito, o que falta e o andamento. */
function StoryEditor({ card, onChange }: { card: SpokenCard; onChange: (next: SpokenCard) => void }): ReactNode {
  const id = useId();
  const story: CardStory = card.story ?? { asked: '', done: '', next: '', progress: 0 };
  const set = (patch: Partial<CardStory>): void => onChange({ ...card, story: { ...story, ...patch } });
  return (
    <fieldset className="flex flex-col gap-3 rounded-md bg-muted/50 p-3" data-testid="spoken-story">
      <legend className="sr-only">{s.story}</legend>
      <p aria-hidden className="text-caption font-medium text-muted-foreground">
        {s.story}
      </p>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-asked`} className="text-sm font-medium">
          {s.asked}
        </label>
        <TextArea grow id={`${id}-asked`} className="min-h-10" value={story.asked} onChange={(event) => set({ asked: event.target.value })} />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-done`} className="text-sm font-medium">
          {s.done}
        </label>
        <TextArea grow id={`${id}-done`} className="min-h-10" placeholder={s.donePlaceholder} value={story.done} onChange={(event) => set({ done: event.target.value })} />
      </div>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,11rem)]">
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor={`${id}-next`} className="text-sm font-medium">
            {s.next}
          </label>
          <TextInput id={`${id}-next`} value={story.next} onChange={(event) => set({ next: event.target.value })} />
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor={`${id}-progress`} className="text-sm font-medium">
            {s.progress} <span className="font-normal text-muted-foreground tabular-nums">{s.progressValue(story.progress)}</span>
          </label>
          <input
            id={`${id}-progress`}
            type="range"
            min={0}
            max={100}
            step={5}
            value={story.progress}
            onChange={(event) => set({ progress: Number(event.target.value) })}
            className="h-9 w-full accent-primary"
          />
        </div>
      </div>
    </fieldset>
  );
}

/** "Como o time preenche": tags, sprint, datas e esforço, e o que vai sozinho. */
function PlanningEditor({ card, board, onChange }: { card: SpokenCard; board: BoardPattern | undefined; onChange: (next: SpokenCard) => void }): ReactNode {
  const id = useId();
  const current = board?.iterations.find((each) => each.when === 'current');
  const sprint = card.iteration ?? current?.path ?? '';
  const habits = (board?.habits ?? []).map((habit) => `${habit.label}: ${habit.value}`).join(' · ');
  const without = (key: 'start' | 'target' | 'effort' | 'hours'): SpokenCard => {
    const { [key]: _gone, ...rest } = card;
    return rest;
  };
  const [tagsText, setTagsText] = useState((card.tags ?? []).join(', '));
  return (
    <fieldset className="flex flex-col gap-3" data-testid="spoken-planning">
      <legend className="sr-only">{s.planning}</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1.5 sm:col-span-2">
          <label htmlFor={`${id}-tags`} className="text-sm font-medium">
            {s.tags}
          </label>
          <TextInput
            id={`${id}-tags`}
            list={board?.tags.length ? `${id}-known-tags` : undefined}
            value={tagsText}
            aria-describedby={`${id}-tags-hint`}
            onChange={(event) => {
              setTagsText(event.target.value);
              const tags = event.target.value
                .split(/[,;]/)
                .map((tag) => tag.trim())
                .filter(Boolean);
              onChange({ ...card, tags });
            }}
          />
          {board?.tags.length ? (
            <datalist id={`${id}-known-tags`}>
              {board.tags.map((tag) => (
                <option key={tag} value={tag} />
              ))}
            </datalist>
          ) : null}
          <span id={`${id}-tags-hint`} className="text-caption text-muted-foreground">
            {s.tagsHint}
          </span>
        </div>
        {board?.iterations.length ? (
          <div className="flex min-w-0 flex-col gap-1.5">
            <label htmlFor={`${id}-sprint`} className="text-sm font-medium">
              {s.sprint}
            </label>
            <Select id={`${id}-sprint`} value={sprint} onChange={(event) => onChange({ ...card, iteration: event.target.value })} wrapperClassName="w-full">
              <option value="">{s.sprintNone}</option>
              {board.iterations.map((each) => (
                <option key={each.path} value={each.path}>
                  {each.when === 'current' ? s.sprintCurrent(each.name) : each.name}
                </option>
              ))}
            </Select>
          </div>
        ) : null}
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor={`${id}-effort`} className="text-sm font-medium">
            {s.effort(board?.effort?.label)}
          </label>
          <TextInput
            id={`${id}-effort`}
            type="number"
            min={0}
            step="any"
            inputMode="decimal"
            value={card.effort ?? ''}
            onChange={(event) => {
              const value = Number(event.target.value);
              onChange(event.target.value && value > 0 ? { ...card, effort: value } : without('effort'));
            }}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor={`${id}-hours`} className="text-sm font-medium">
            {s.hours}
          </label>
          <TextInput
            id={`${id}-hours`}
            type="number"
            min={HOURS_MIN}
            step={2}
            inputMode="numeric"
            aria-describedby={`${id}-hours-hint`}
            value={card.hours ?? ''}
            onChange={(event) => {
              const value = Number(event.target.value);
              onChange(event.target.value && value > 0 ? { ...card, hours: value } : without('hours'));
            }}
            // Ao sair do campo, um ímpar sobe para o par de cima: a regra do time.
            onBlur={() => (card.hours ? onChange({ ...card, hours: snapHours(card.hours) }) : undefined)}
          />
          <span id={`${id}-hours-hint`} className="text-caption text-muted-foreground">
            {[s.hoursRule, card.hours ? s.hoursLeft(Math.round(card.hours * (1 - (card.story?.progress ?? 0) / 100) * 10) / 10) : ''].filter(Boolean).join(' ')}
          </span>
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor={`${id}-start`} className="text-sm font-medium">
            {s.start}
          </label>
          <TextInput id={`${id}-start`} type="date" value={card.start ?? ''} onChange={(event) => onChange(event.target.value ? { ...card, start: event.target.value } : without('start'))} />
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor={`${id}-target`} className="text-sm font-medium">
            {s.target}
          </label>
          <TextInput
            id={`${id}-target`}
            type="date"
            min={card.start}
            value={card.target ?? ''}
            onChange={(event) => onChange(event.target.value ? { ...card, target: event.target.value } : without('target'))}
          />
        </div>
      </div>
      <p className="text-caption text-muted-foreground" data-testid="spoken-pattern">
        {board ? [habits ? s.habits(habits) : '', board.read > 0 ? s.patternRead(board.read) : ''].filter(Boolean).join(' ') || s.patternNone : s.patternNone}
      </p>
    </fieldset>
  );
}

/* -------------------------------------------------------------- criados */

function Done({ draft, created, problem }: { draft: SpokenDraft; created: SpokenCreated[]; problem?: string }): ReactNode {
  const azure = draft.goes === 'azure';
  return (
    <div className="flex flex-col gap-4" data-testid="spoken-done">
      <ul className="flex flex-col gap-2">
        {created.map((made) => (
          <li key={made.draftId} className={cx('flex min-w-0 items-center gap-2 rounded-md border border-border bg-card px-3 py-2 text-sm', made.child && 'ml-6 py-1.5 text-caption')} data-child={made.child ? 'true' : undefined}>
            <ToneIcon tone="ok" className="shrink-0" />
            {made.url ? (
              <a href={made.url} target="_blank" rel="noreferrer" className="inline-flex min-w-0 items-center gap-1 hover:underline">
                <span className="shrink-0 text-muted-foreground">#{made.cardId}</span>
                <span className="truncate">{made.title}</span>
                <ArrowUpRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
              </a>
            ) : (
              <span className="truncate">{made.title}</span>
            )}
          </li>
        ))}
      </ul>
      {problem ? (
        <div role="alert" className="flex flex-col gap-1 text-sm">
          <span className="font-medium">{s.partial(created.length, cleanSpokenCards(draft.cards).length)}</span>
          <span className="text-destructive">{problem}</span>
        </div>
      ) : null}
      {azure ? <p className="text-caption text-muted-foreground">{s.createdNote}</p> : null}
    </div>
  );
}
