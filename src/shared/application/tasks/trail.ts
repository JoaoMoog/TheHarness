import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { ChatRequest, ChatRequestDraft, RequestBatch } from '../../domain/chat/model';
import { keptChatRequests } from '../../domain/chat/requests';
import { knownChatWith } from '../../domain/chat/intent';
import type { RunbookStep } from '../../domain/delivery/runbook';
import type { TaskCommits } from '../../domain/tasks/task-board';
import type { ArtifactLink, CloseStep } from '../../domain/tasks/trail';
import { NOT_WORK, artifactKey, artifactLinksFor, closeFacts, decideLink, nextProdCheck, pickState, readStepRef, stateCue } from '../../domain/tasks/trail';
import { requesterOf, tellRequesterText } from '../../domain/delivery/tell-requester';
import { projectOfCard } from '../../domain/tasks/cards';
import { variableValue } from '../../domain/connections/variables';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { t } from '../../presentation/textos';
import type { Services } from '../ports';

/**
 * O caminho do card (17/12), nas ações: ligar o que a pessoa fez fora do
 * Maestro a um card (ou dizer que não é trabalho), e montar o que vai para o
 * Azure. Nada daqui escreve fora sozinho: o estado sugerido, a parte
 * "Desenvolvimento" do card, o comentário da conferência de produção e o
 * fechamento viram pedidos em "Para aprovar".
 */

export interface TrailHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  /** Os commits da tarefa, lidos do Git deste computador. */
  taskCommits?(taskId: string): Promise<TaskCommits>;
}

export type TrailApi = Pick<MaestroApi, 'decideTrailLink' | 'proposeCardLinks' | 'proposeCloseCard' | 'setRunbookRef'>;

export interface TrailActions extends TrailApi {
  /** Na conferida: os estados que o caminho sugere, a conferência de produção e o estado dos pacotes/chamados. */
  tick(): Promise<void>;
  /** Aprovado em "Para aprovar": liga no card do Azure e anota o que foi. */
  linkArtifacts(taskId: string, links: ArtifactLink[]): Promise<void>;
}

const PROPOSED_KEPT = 200;

export function trailActions(host: TrailHost): TrailActions {
  const { read, write, services } = host;
  const now = (): string => host.context().now;
  const orgOf = (): string | undefined => variableValue(read().variables, 'AZURE_DEVOPS_ORG');
  const newId = (): string => globalThis.crypto.randomUUID();
  let ticking: Promise<void> | null = null;

  function queue(drafts: ChatRequestDraft[], asked: string, batch?: RequestBatch): ChatRequest[] {
    const at = now();
    const made: ChatRequest[] = drafts.map((draft) => ({ ...draft, id: newId(), at, asked: asked.slice(0, 600), status: 'waiting', origin: 'card-trail', ...(batch ? { batch } : {}) }));
    if (made.length === 0) return made;
    const latest = read();
    write({ ...latest, chatRequests: keptChatRequests([...made, ...(latest.chatRequests ?? [])]) });
    return made;
  }

  const waitingFor = (taskId: string, kind: ChatRequest['kind']): boolean =>
    (read().chatRequests ?? []).some((request) => request.status === 'waiting' && request.kind === kind && 'taskId' in request && request.taskId === taskId);

  /** Os estados que o caminho sugere (PR aberto, em homologação, voltou), um por momento de cada tarefa. */
  async function proposeStates(): Promise<void> {
    const org = orgOf();
    const azure = services.azure;
    const snapshot = read();
    if (!org || !azure?.cardStatus || !snapshot.features.cardsMove) return;
    const proposed = new Set(snapshot.settings.trailProposed ?? []);
    const fresh: string[] = [];
    const drafts: Array<{ draft: ChatRequestDraft; why: string }> = [];
    for (const task of snapshot.tasks) {
      if (task.archivedAt || task.stage === 'done' || !task.cardId || !task.card || !projectOfCard(task.card.url)) continue;
      const cue = stateCue(task, snapshot);
      if (!cue) continue;
      const key = `${task.id}:${cue}:${task.card.state}`;
      if (proposed.has(key)) continue;
      const pending = (snapshot.chatRequests ?? []).some((request) => request.status === 'waiting' && request.kind === 'card-state' && request.cardId === task.cardId);
      if (pending) continue;
      const status = await azure.cardStatus(org, task.cardId).catch(() => null);
      fresh.push(key);
      if (!status) continue;
      const to = pickState(cue, status.moves);
      if (!to || to === status.state) continue;
      drafts.push({ draft: { kind: 'card-state', cardId: task.cardId, title: task.title, from: status.state, to }, why: t.trail.stateWhy[cue] });
    }
    if (fresh.length === 0) return;
    const latest = read();
    write({ ...latest, settings: { ...latest.settings, trailProposed: [...fresh, ...(latest.settings.trailProposed ?? [])].slice(0, PROPOSED_KEPT) } });
    if (drafts.length === 0) return;
    const day = now().slice(0, 10);
    const batch = { id: `caminho-${day}`, name: t.trail.statesBatch };
    for (const each of drafts) queue([each.draft], each.why, batch);
  }

  /** A conferência de produção das Subidas no ar: os erros que aparecem, e o comentário "sem erro novo" no fim. */
  function checkProduction(): void {
    const snapshot = read();
    const at = new Date(now());
    let changed = false;
    const ready: Array<{ releaseId: string; name: string; from: string; taskIds: string[] }> = [];
    const releases = (snapshot.releases ?? []).map((release) => {
      if (release.status !== 'live') return release;
      // Uma Subida antiga (de antes desta versão) não começa a conferência agora.
      if (!release.prodCheck && release.updatedAt && at.getTime() - Date.parse(release.updatedAt) > 3 * 86_400_000) return release;
      const next = nextProdCheck(release, snapshot, at);
      if (!next) return release;
      if (next.status === 'clean' && !next.proposedAt) {
        ready.push({ releaseId: release.id, name: release.name, from: next.from, taskIds: release.taskIds });
        next.proposedAt = now();
      }
      if (JSON.stringify(next) === JSON.stringify(release.prodCheck)) return release;
      changed = true;
      return { ...release, prodCheck: next };
    });
    if (!changed) return;
    write({ ...snapshot, releases });
    for (const each of ready) {
      const tasks = read().tasks.filter((task) => each.taskIds.includes(task.id) && task.cardId !== undefined);
      queue(
        tasks.map((task) => ({ kind: 'card-comment', taskId: task.id, text: t.trail.prodClean(each.from, each.name) })),
        t.trail.prodCleanAsked(each.name),
        { id: `producao-${each.releaseId}`, name: t.trail.prodBatch(each.name), releaseId: each.releaseId },
      );
    }
  }

  /** O estado dos cards de pacote H/N e de chamado colados nos passos das Subidas que ainda não terminaram. */
  async function followRefs(): Promise<void> {
    const org = orgOf();
    const azure = services.azure;
    if (!org || !azure) return;
    const snapshot = read();
    const watched = (snapshot.releases ?? []).filter((release) => release.status !== 'live' && release.status !== 'failed' && release.runbook?.steps.some((step) => step.ref?.cardId && !step.ref.closed));
    for (const release of watched) {
      for (const step of release.runbook!.steps) {
        const ref = step.ref;
        if (!ref?.cardId || ref.closed) continue;
        const card = await azure.cardNow(org, ref.cardId).catch(() => null);
        if (!card || card.state === ref.state) continue;
        const closed = card.category === 'completed' || card.category === 'resolved';
        setStep(release.id, step.id, (each) => ({ ...each, ref: { ...ref, state: card.state, ...(closed ? { closed: true } : {}) } }));
      }
    }
  }

  function setStep(releaseId: string, stepId: string, change: (step: RunbookStep) => RunbookStep): void {
    const snapshot = read();
    write({
      ...snapshot,
      releases: (snapshot.releases ?? []).map((release) =>
        release.id === releaseId && release.runbook ? { ...release, runbook: { ...release.runbook, steps: release.runbook.steps.map((each) => (each.id === stepId ? change(each) : each)) } } : release,
      ),
    });
  }

  async function tickOnce(): Promise<void> {
    checkProduction();
    await proposeStates().catch(() => undefined);
    await followRefs().catch(() => undefined);
  }

  return {
    tick() {
      ticking ??= tickOnce().finally(() => {
        ticking = null;
      });
      return ticking;
    },

    async decideTrailLink(key, value) {
      if (!/^(run|branch):/.test(key)) throw new Error(`Unknown link "${key}".`);
      const snapshot = read();
      if (value && value !== NOT_WORK && !/^card:\d+$/.test(value) && !snapshot.tasks.some((task) => task.id === value)) throw new Error(`Unknown task "${value}".`);
      write({ ...snapshot, settings: { ...snapshot.settings, trailLinks: decideLink(snapshot.settings.trailLinks, key, value) } });
    },

    async proposeCardLinks(taskId) {
      const snapshot = read();
      const task = snapshot.tasks.find((each) => each.id === taskId);
      if (!task?.cardId) throw new Error('no-card');
      if (waitingFor(taskId, 'card-links')) return { count: 0, waiting: true };
      const commits = host.taskCommits ? await host.taskCommits(taskId).catch(() => null) : null;
      const found = (commits?.repositories ?? []).flatMap((repo) => repo.commits.map((commit) => ({ repositoryId: repo.repositoryId, sha: commit.sha })));
      const links = artifactLinksFor(task, read(), found);
      if (links.length === 0) return { count: 0 };
      queue([{ kind: 'card-links', taskId, cardId: task.cardId, title: task.title, links }], t.trail.linksAsked(links.length));
      return { count: links.length };
    },

    async linkArtifacts(taskId, links) {
      const org = orgOf();
      const task = read().tasks.find((each) => each.id === taskId);
      if (!org || !task?.cardId || !services.azure?.linkArtifacts) throw new Error(t.trail.linksUnavailable);
      await services.azure.linkArtifacts(org, task.cardId, links);
      const latest = read();
      const keys = links.map(artifactKey);
      write({ ...latest, tasks: latest.tasks.map((each) => (each.id === taskId ? { ...each, trailSent: [...new Set([...(each.trailSent ?? []), ...keys])].slice(-200) } : each)) });
    },

    async proposeCloseCard(taskId, steps) {
      const snapshot = read();
      const task = snapshot.tasks.find((each) => each.id === taskId);
      if (!task?.cardId) throw new Error('no-card');
      const wanted = new Set<CloseStep>(steps);
      const drafts: ChatRequestDraft[] = [];
      let tells: string | undefined;
      const at = new Date(now());
      if (wanted.has('summary')) drafts.push({ kind: 'card-comment', taskId, text: t.trail.closeSummary(task, closeFacts(task, snapshot, at)) });
      if (wanted.has('links')) {
        const commits = host.taskCommits ? await host.taskCommits(taskId).catch(() => null) : null;
        const found = (commits?.repositories ?? []).flatMap((repo) => repo.commits.map((commit) => ({ repositoryId: repo.repositoryId, sha: commit.sha })));
        const links = artifactLinksFor(task, read(), found);
        if (links.length > 0) drafts.push({ kind: 'card-links', taskId, cardId: task.cardId, title: task.title, links });
      }
      const closed = task.card?.category === 'completed' || task.card?.category === 'resolved';
      if (wanted.has('done') && !closed) drafts.push({ kind: 'card-done', taskId });
      let skippedTell: string | undefined;
      if (wanted.has('tell')) {
        const who = requesterOf(task);
        const chat = who ? knownChatWith(snapshot, who) : undefined;
        if (who && chat && !task.requesterTold) {
          drafts.push({ kind: 'teams-message', to: chat.name, chatId: chat.chatId, text: tellRequesterText(snapshot, task, who) });
          tells = taskId;
        } else if (who && !task.requesterTold) skippedTell = who;
      }
      if (drafts.length === 0) return { count: 0, ...(skippedTell ? { noChatWith: skippedTell } : {}) };
      const batch = { id: `fechar-${task.id}-${now().slice(0, 16)}`, name: t.trail.closeBatch(task.cardId) };
      const asked = t.trail.closeAsked(task.cardId);
      const made = queue(drafts, asked, batch);
      if (tells) {
        const latest = read();
        const ids = new Set(made.filter((request) => request.kind === 'teams-message').map((request) => request.id));
        write({ ...latest, chatRequests: (latest.chatRequests ?? []).map((request) => (ids.has(request.id) ? { ...request, tellsTaskId: tells } : request)) });
      }
      return { count: made.length, batchId: batch.id, ...(skippedTell ? { noChatWith: skippedTell } : {}) };
    },

    async setRunbookRef({ releaseId, stepId, text }) {
      const snapshot = read();
      const release = (snapshot.releases ?? []).find((each) => each.id === releaseId);
      const step = release?.runbook?.steps.find((each) => each.id === stepId);
      if (!release?.runbook || !step) throw new Error(`Unknown runbook step "${stepId}".`);
      const ref = text === null ? null : readStepRef(text, now());
      setStep(releaseId, stepId, (each) => {
        if (!ref) {
          const { ref: _drop, ...rest } = each;
          return rest;
        }
        return { ...each, ref };
      });
      if (!ref) return { count: 0 };
      // O número vai para o card de cada tarefa da Subida, como comentário: espera o "Aprovar".
      const tasks = read().tasks.filter((task) => release.taskIds.includes(task.id) && task.cardId !== undefined);
      const what = step.kind === 'db' ? t.trail.refWhat.db : t.trail.refWhat.manual;
      const made = queue(
        tasks.map((task) => ({ kind: 'card-comment', taskId: task.id, text: t.trail.refComment(what, step.title, ref.text) })),
        t.trail.refAsked(what, ref.text),
        { id: `passo-${releaseId}-${stepId}`, name: t.trail.refBatch(release.name), releaseId },
      );
      return { count: made.length };
    },
  };
}
