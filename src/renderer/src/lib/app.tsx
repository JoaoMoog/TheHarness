import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { PipelinePick } from '@shared/domain/delivery/release-desk';
import type { SessionSystemWhy } from '@shared/domain/vscode/sessions';
import type { FocusSeed } from '@shared/domain/tasks/notice';
import type { ReactNode } from 'react';
import type { MaestroApi, Snapshot, StartTaskResult } from '@shared/contracts/api';
import { taskBranchName } from '@shared/domain/tasks/naming';
import type { AgentId, AttachedFile, CapturedImage, EnvironmentId, Task } from '@shared/domain/model';
import { shouldAskFlow } from '@shared/domain/ai/flows';
import type { Features } from '@shared/domain/connections/features';
import type { RoomTarget } from '@shared/domain/control/room';
import type { GlossaryTermId } from '@shared/domain/help/help';
import { t } from '@shared/presentation/textos';
import type { ModalLink } from '@shared/contracts/routes';
import { rehearsalError, rehearsalText } from '@/lib/rehearsal';
import { workTasks } from '@shared/domain/tasks/card-tree';
import { asksBeforeSwitch } from '@shared/domain/control/thread';
import { scopeToMyBoards } from '@shared/domain/connections/my-boards';

/** A única camada que pode estar aberta de cada vez, e do que ela trata. */
export type Overlay =
  /** `pasted` é o texto que veio da área de transferência, para começar o pedido por ele. */
  | { kind: 'capture'; pasted?: string; listen?: boolean }
  /** A busca (Ctrl K); `query` já vem digitado, quando ela abre a partir da caixa "Peça ao Maestro". */
  | { kind: 'search'; query?: string }
  | { kind: 'attach'; inboxId: string }
  | { kind: 'image'; image: CapturedImage; caption: string }
  | { kind: 'start'; taskId: string }
  /** `scheduledFor`: o horário já escolhido (em Agendar subidas): o modal abre em "Marcar para depois" com ele. */
  | { kind: 'promote'; taskId: string; environment: EnvironmentId; scheduledFor?: string }
  | { kind: 'consent'; taskId: string }
  | { kind: 'release'; taskIds: string[]; scheduledFor?: string }
  | { kind: 'reschedule-release'; releaseId: string }
  /** "Mudar passo a passo" de uma Subida que ainda não começou. */
  | { kind: 'runbook'; releaseId: string }
  | { kind: 'run'; pipelineId: string; taskId?: string; environment?: EnvironmentId }
  | { kind: 'paste-variables' }
  | { kind: 'teach'; noteId?: string; systemId?: string }
  /** "Agendar Subida" da Sala de controle: escolhe as tarefas e a hora. */
  | { kind: 'release-desk'; target?: 'hml' | 'prod'; taskId?: string; taskIds?: string[] }
  | { kind: 'schedule-release'; taskIds?: string[]; scheduledFor?: string; pipelines?: PipelinePick[]; emergency?: string }
  /** "Rodar pipeline": qual pipeline, antes da janela de rodar. */
  | { kind: 'pick-pipeline' }
  /** "Avisar homologação": a janela em que ninguém do time sobe nada para homologação. */
  | { kind: 'homolog-notice' }
  /** A visão do líder: tudo de uma pessoa do time (Features, cards, branches). */
  | { kind: 'team-person'; personKey: string }
  /** A visão do líder: quem é e quem não é do time. */
  | { kind: 'team-roster' }
  /** O time inteiro (as frentes, os cards e as branches de cada um), aberto pela lista curta da Sala. */
  | { kind: 'team' }
  | { kind: 'datadog' }
  /** O "Agora" inteiro, com os botões (0.127.0: no Dashboard fica só o resumo). */
  | { kind: 'now' }
  /** O detalhe de algo da Sala de controle, por cima da tela. */
  | { kind: 'peek'; target: RoomTarget }
  /** A lista por trás de um número da Sala de controle. */
  | { kind: 'peek-list'; list: 'attention' | 'reviews' | 'agents' }
  /** Depois de "Fazer agora": deixar os agentes fazerem, com o fluxo do tipo do card. */
  | { kind: 'agent-flow'; taskId: string; fromButton?: boolean }
  /** "Pôr na esteira": as tarefas escolhidas em Tarefas › Várias. */
  | { kind: 'esteira-start'; taskIds: string[] }
  /** O quadro das subidas (calendário + caminho até produção), aberto pela faixa da Sala. */
  | { kind: 'release-board' }
  /** "Editar" um agente (ou o modelo padrão de todos): o que ele deve e não deve fazer. */
  | { kind: 'agent-guide'; agent: AgentId | 'base' }
  /** O estado de um card no Azure e os filhos dele: um card de cima, que não é tarefa da pessoa. */
  | { kind: 'card-status'; cardId: number; title?: string }
  | { kind: 'trail'; taskId: string }
  | { kind: 'close-card'; taskId: string }
  | { kind: 'loose-links' }
  /** "Sala do meu jeito": quais blocos da Sala aparecem e em que ordem. */
  | { kind: 'room-layout' }
  /** O glossário do app; aberto numa palavra, rola até ela. */
  | { kind: 'glossary'; term?: GlossaryTermId }
  /** "Novidades desta versão": as notas ainda não vistas, ou (`all`) as de todas as versões. */
  | { kind: 'whats-new'; all?: boolean }
  /** A caixa de avisos, e "O que o Maestro fez por você" na outra aba. */
  | { kind: 'alerts'; tab?: 'approve' | 'needs' | 'alerts' | 'done' }
  /** Todos os erros em produção, quando o "Agora" só cabe os primeiros. */
  | { kind: 'incidents' }
  /** "Meu dia": a daily pronta, as horas no card, a semana em números e a passagem de bastão. */
  | { kind: 'daily' }
  /** "Esperando alguém": quem a tarefa espera, e o card de outro time para vigiar. */
  | { kind: 'waiting-on'; taskId: string }
  /** A cobrança (ou o aviso para quem pediu), para revisar e copiar. */
  | { kind: 'follow-up-message'; taskId: string; message: 'nudge' | 'heads-up' }
  | { kind: 'tell-requester'; taskId: string }
  | { kind: 'wiki'; taskId: string }
  | { kind: 'demo-script' }
  /** As partes do card grande, para rever antes de criar os cards. */
  | { kind: 'slices'; taskId: string }
  | { kind: 'pr-env-settings' }
  /** "Criar card falando": `listen` começa a ouvir na hora (aberto pelo microfone); `text` já vem dito (da conversa). */
  /**
   * `inboxId`: o pedido anotado que vira card (com o Azure ligado, "Virar tarefa" abre aqui); ele sai quando o card é criado.
   * `taskId`: a tarefa que existe só no Maestro e ganha agora o seu card.
   */
  | { kind: 'spoken-card'; listen?: boolean; text?: string; inboxId?: string; taskId?: string; systemId?: string; /** Por que aquele sistema (o card de uma sessão): para a pessoa ver para onde vai e por quê. */ systemWhy?: SystemWhy; ready?: ReadyCard; /** A sessão do VS Code de onde o card nasce: criado, ele fica ligado a ela. */ codeSessionId?: string; /** O elo solto (branch ou execução) que o card novo adota. */ trailKey?: string; /** O rascunho pronto do "Para aprovar" (ideia 1), aberto para mexer. */ requestId?: string; /** O que a pessoa anexou ao anotar (17/12). */ images?: CapturedImage[]; files?: AttachedFile[] }
  /** "Sessões do VS Code": as sessões do Copilot ligadas a commit, branch, pedido e card. `only: 'big'` abre nas grandes sem card. */
  | { kind: 'code-sessions'; only?: 'big' }
  /** "Reorganizar o board": a conversa com o Maestro como PO, com as mudanças para aprovar. */
  | { kind: 'reorganize' }
  /** "Excluir tarefa": só do Maestro, ou também o card no Azure. */
  | { kind: 'delete-task'; taskId: string }
  /** O caminho do trabalho, do pedido à produção, em sete passos: o app inteiro numa figura. */
  | { kind: 'work-map' }
  /** A lupa (Ctrl Alt M): o que o Maestro sabe sobre o texto copiado em qualquer programa. */
  | { kind: 'magnifier'; text: string }
  /** Uma receita (0.50.0): sem `recipeId`, a sugestão "Você fez isso N vezes"; com ele, mudar, rodar ou apagar. */
  | { kind: 'recipe'; recipeId?: string }
  /** O modo daily na tela compartilhada. */
  | { kind: 'team-daily' }
  /** A retrospectiva pronta da sprint. */
  | { kind: 'retro' }
  /** O cartão de entrega de uma Subida que terminou bem. */
  | { kind: 'delivery-card'; releaseId?: string }
  /** A especificação antes do código; `start`: aprovar já começa o agente de código. */
  | { kind: 'spec'; taskId: string; start?: boolean }
  /** Os arquivos que mais quebram e quem conhece, de um sistema (ou de todos). */
  | { kind: 'hotspots'; systemId?: string }
  /** O AGENTS.md escrito pelo Cérebro, para conferir e mandar para aprovar. */
  | { kind: 'agents-md'; repositoryId?: string }
  /** Comparar dois modelos num agente, no mesmo card. */
  | { kind: 'compare-models'; agent: AgentId; taskId?: string }
  /** A máquina do tempo da Sala. */
  | { kind: 'time-machine' }
  /** "Quando fica pronto?" de uma Feature ou Épico. */
  | { kind: 'forecast'; cardId: number; title?: string }
  /**
   * "Antes de trocar de tarefa" (uma coisa por vez): onde parou e o próximo passo
   * da tarefa `from`. Sem `to`, só guarda (antes de uma reunião). `start`: a
   * troca começa a tarefa (branch), como "Começar".
   */
  | { kind: 'switch-thread'; from: string; to?: string; start?: boolean }
  /** As tarefas de hoje, até três. */
  | { kind: 'today' }
  /** O que a pessoa anotou para depois. */
  | { kind: 'later' }
  /** De volta depois de um tempo longe: onde estava. */
  | { kind: 'resume-thread'; away: number; since: string }
  /** O Plano da semana, o Primeiro dia e a sala de guerra de um incidente: modais, sem tela própria. */
  | ModalLink;

/** Um card já escrito (de uma tarefa, ou de um pedido que a IA entendeu), que vai para o rascunho como está. */
/** Por que o card de uma sessão vai para aquele sistema; 'none': não deu para saber, a pessoa escolhe. */
export interface SystemWhy {
  why: SessionSystemWhy | 'none';
  repository?: string;
}

export interface ReadyCard {
  title: string;
  summary: string;
  acceptance: string[];
  type?: string;
  /** Fatos a mais para a IA escrever o card (branch, commits, arquivos), uma linha cada. */
  facts?: string[];
}

export interface Toast {
  id: number;
  text: string;
}

interface AppState {
  api: MaestroApi;
  /** O app pelos boards da pessoa ("Meus boards", no cabeçalho): o que é dos outros boards fica de fora. */
  snapshot: Snapshot;
  /** Tudo, de todos os boards: para Conexões, onde os sistemas se configuram. */
  fullSnapshot: Snapshot;
  /** O que o app consegue fazer agora; veja `domain/connections/features`. */
  features: Features;
  /** Atualizado a cada minuto, para o "há 5 min" não ficar velho. */
  now: Date;
  /** `null` mostra todos os sistemas. */
  systemId: string | null;
  setSystemId: (systemId: string | null) => void;
  overlay: Overlay | null;
  open: (overlay: Overlay) => void;
  close: () => void;
  toasts: Toast[];
  notify: (text: string) => void;
  /** O pedido que acabou de ser pego da tela, enquanto o aviso do canto dele está aberto. */
  picked: string | null;
  setPicked: (inboxId: string | null) => void;
  /** Onde não há janela de canto (o protótipo), o aviso sobre a tarefa atual aparece na página. */
  focusNotice: FocusSeed | null;
  setFocusNotice: (seed: FocusSeed | null) => void;
  /** O fio já foi guardado (ou a pessoa preferiu não guardar): a próxima troca para `taskId` não pergunta de novo. */
  passSwitch: (taskId: string) => void;
}

const AppContext = createContext<AppState | null>(null);

/**
 * Todo pedido que o modo ensaio segura vira um aviso na hora, com o que o
 * Maestro teria feito, seja qual for o botão. O erro segue para quem chamou,
 * já só com a frase do ensaio.
 */
function withRehearsalNotice(api: MaestroApi, notify: (text: string) => void): MaestroApi {
  const wrapped: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(api)) {
    if (typeof value !== 'function' || name === 'getSnapshot' || name === 'subscribe') {
      wrapped[name] = value;
      continue;
    }
    wrapped[name] = async (...args: unknown[]) => {
      try {
        return await (value as (...given: unknown[]) => unknown).apply(api, args);
      } catch (error) {
        const said = rehearsalText(error);
        if (!said) throw error;
        notify(said);
        throw rehearsalError(said);
      }
    };
  }
  return wrapped as unknown as MaestroApi;
}

const TOAST_MS = 4500;
let toastSequence = 0;

export function AppProvider({ api, children }: { api: MaestroApi; children: ReactNode }): ReactNode {
  const fullSnapshot = useSyncExternalStore(api.subscribe, api.getSnapshot);
  // O filtro do alto é por sistema (19/12): as telas veem só o que é dos sistemas escolhidos.
  const snapshot = useMemo(() => scopeToMyBoards(fullSnapshot), [fullSnapshot]);
  const [now, setNow] = useState(() => new Date());
  // Um sistema só escolhido é "o sistema" de todas as telas (os padrões de card, Subida, pedido).
  const systemId = fullSnapshot.systems.length > 1 && snapshot.systems.length === 1 ? snapshot.systems[0]!.id : null;
  // Escolher um sistema (ou todos) fica guardado nos ajustes, como os outros filtros do alto.
  const setSystemId = useCallback((next: string | null) => void api.saveSettings({ mySystems: next ? [next] : undefined, myBoards: undefined }), [api]);
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [focusNotice, setFocusNotice] = useState<FocusSeed | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const notify = useCallback((text: string) => {
    const id = ++toastSequence;
    setToasts((current) => [...current, { id, text }]);
    setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), TOAST_MS);
  }, []);

  const close = useCallback(() => setOverlay(null), []);
  const features = snapshot.features;

  // "Fazer agora", de qualquer lugar do app: a tarefa vira a atual e, com uma IA
  // conectada, o app pergunta se a pessoa quer deixar os agentes fazerem.
  const latest = useRef(snapshot);
  latest.current = snapshot;
  // A troca que o modal "Antes de trocar" já liberou.
  const passed = useRef<string | null>(null);
  const passSwitch = useCallback((taskId: string) => {
    passed.current = taskId;
  }, []);
  const asking = useMemo<MaestroApi>(
    () => ({
      ...withRehearsalNotice(api, notify),
      async focusTask(taskId, how) {
        // Um clique para outra tarefa, saindo de uma começada: primeiro o fio (uma coisa por vez).
        const clicked = !how || how === 'click';
        if (clicked && passed.current !== taskId && asksBeforeSwitch(latest.current, taskId)) {
          setOverlay({ kind: 'switch-thread', from: latest.current.focus!.taskId, to: taskId });
          return;
        }
        if (passed.current === taskId) passed.current = null;
        await api.focusTask(taskId, how);
        if (how && how !== 'click') return;
        const now = latest.current;
        const task = now.tasks.find((candidate) => candidate.id === taskId);
        if (shouldAskFlow(now.settings, now.features.ai, task)) setOverlay({ kind: 'agent-flow', taskId });
      },
    }),
    [api, notify],
  );

  const value = useMemo<AppState>(
    () => ({
      api: asking,
      snapshot,
      fullSnapshot,
      features,
      now,
      systemId,
      setSystemId,
      overlay,
      open: setOverlay,
      close,
      toasts,
      notify,
      picked,
      setPicked,
      focusNotice,
      setFocusNotice,
      passSwitch,
    }),
    [asking, snapshot, fullSnapshot, features, now, systemId, overlay, close, toasts, notify, picked, focusNotice, passSwitch],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppState {
  const state = useContext(AppContext);
  if (!state) throw new Error('useApp must be used inside <AppProvider>.');
  return state;
}

/**
 * Começa uma tarefa, e ela vira a tarefa atual. Com as pastas conectadas há o
 * que escolher (repositórios, a branch), então uma janela pergunta; sem elas,
 * começar é só dizer "estou nela agora".
 */
/** O que "Começar" fez, numa notificação: a branch pronta, o editor aberto, e onde o checkout ficou para a pessoa. */
export function notifyStarted(notify: (text: string) => void, result: StartTaskResult): void {
  notify(t.start.started(result.editor));
  if (result.keptChanges.length > 0) notify(t.start.keptChanges(new Intl.ListFormat('pt-BR', { type: 'conjunction' }).format(result.keptChanges)));
}

/**
 * "Começar" e "Fazer agora" de uma tarefa: saindo de outra já começada, o
 * modal "Antes de trocar" vem primeiro, para guardar o fio (uma coisa por vez).
 */
export function useStartTask(): (task: Pick<Task, 'id'>) => void {
  const { snapshot, open } = useApp();
  const now = useStartTaskNow();
  return useCallback(
    (task) => {
      if (asksBeforeSwitch(snapshot, task.id)) {
        open({ kind: 'switch-thread', from: snapshot.focus!.taskId, to: task.id, start: true });
        return;
      }
      now(task);
    },
    [snapshot, open, now],
  );
}

/** Começa a tarefa sem perguntar pelo fio: quem chama já perguntou. */
export function useStartTaskNow(): (task: Pick<Task, 'id'>) => void {
  const { api, snapshot, features, open, notify } = useApp();
  return useCallback(
    (task) => {
      if (features.branches) {
        // Um sistema com um repositório só neste computador não tem o que perguntar: um clique começa.
        const full = snapshot.tasks.find((candidate) => candidate.id === task.id);
        const system = snapshot.systems.find((candidate) => candidate.id === full?.systemId);
        const clones = snapshot.repositories.filter((repository) => system?.repositoryIds.includes(repository.id) && repository.localPath);
        if (!full || clones.length !== 1) {
          open({ kind: 'start', taskId: task.id });
          return;
        }
        void api
          .startTask({ taskId: full.id, repositoryIds: [clones[0]!.id], branch: taskBranchName(full.cardId, full.title) })
          .then(async (result) => {
            await api.focusTask(full.id);
            notifyStarted(notify, result);
          })
          .catch(() => notify(t.start.failed));
        return;
      }
      const doing = workTasks(snapshot.tasks).filter((candidate) => candidate.stage === 'doing').length + 1;
      const limit = snapshot.settings.maxTasksInProgress;
      void api
        .startTask({ taskId: task.id, repositoryIds: [], branch: '' })
        .then(() => api.focusTask(task.id))
        .then(() => notify(doing > limit ? t.start.startedOverLimit(doing, limit) : t.start.startedPlain));
    },
    [api, snapshot.tasks, snapshot.systems, snapshot.repositories, snapshot.settings.maxTasksInProgress, features.branches, open, notify],
  );
}

/**
 * Fecha o modal quando a tela muda por baixo dele (o Voltar do navegador, um link
 * para uma tarefa de dentro do modal): o modal é de uma tela, e não segue para a outra.
 */
export function useCloseOnNavigation(): void {
  const { close } = useApp();
  useEffect(() => {
    window.addEventListener('hashchange', close);
    return () => window.removeEventListener('hashchange', close);
  }, [close]);
}

/** Verdadeiro quando uma tarefa, pipeline ou pedido é do sistema que está sendo mostrado. */
export function useSystemFilter(): (systemId: string | undefined) => boolean {
  const { systemId } = useApp();
  return useCallback((candidate) => systemId === null || candidate === systemId, [systemId]);
}

export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
}
