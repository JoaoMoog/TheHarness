import { variableValue } from '../../domain/connections/variables';
import type { ArtifactLink } from '../../domain/tasks/trail';
import type { DraftSource, SpokenDraft } from '../../domain/tasks/spoken-cards';
import type { HoursEntry, HoursResult, MaestroApi, Snapshot } from '../../contracts/api';
import { t } from '../../presentation/textos';
import { withOutsideSpend } from '../../domain/costs/spend-log';
import { monthAllowance } from '../../domain/costs/budget';
import { basicModel } from '../../domain/tasks/teams';
import { chatFacts, plainChatAnswer, readChatAnswer, sourcesOf } from '../../domain/chat/facts';
import type { ChatReply, ChatRequest } from '../../domain/chat/model';
import { keptChatRequests, settledRequest } from '../../domain/chat/requests';
import { redactSecrets } from '../../kernel/redact';
import { askedToRemember, chatCandidates } from '../../domain/chat/remember';
import type { ChatIdea } from '../../domain/chat/remember';
import type { ChatContext } from '../../domain/chat/model';
import { learn } from '../../domain/brain/brain-state';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { aiOf } from '../ai/ai';
import type { Services } from '../ports';
import type { ReorganizeWriters } from '../tasks/reorganize';

/**
 * A conversa com o Maestro (`domain/chat`): responder com os fatos do app, pelo
 * Copilot da pessoa (o modelo básico), e cuidar dos pedidos que ela fez para
 * escrever fora do app. Nada aqui escreve lá fora sem o "Aprovar": o pedido
 * fica guardado esperando, e aprovar chama a mesma ação de sempre (comentar no
 * card, criar o card do erro) ou manda a mensagem na conversa do Teams que o app
 * já conhece.
 */

export interface ChatHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  /** As ações que já existem e que um pedido aprovado chama. */
  commentOnCard(taskId: string, text: string): Promise<unknown>;
  /** Lança as horas de um dia no card (o Completed Work, e o Remaining Work com a estimativa). */
  sendHours?(entries: HoursEntry[]): Promise<HoursResult[]>;
  /** Liga no card do Azure as branches, os commits, as execuções e os PRs da tarefa (caminho do card). */
  linkArtifacts?(taskId: string, links: ArtifactLink[]): Promise<void>;
  makeIncidentCard(incidentId: string): Promise<void>;
  /** Conclui a tarefa e muda o card para concluído no Azure (o mesmo "Concluir" da tarefa). */
  concludeTask(taskId: string): Promise<void>;
  /** Marca que quem pediu a tarefa foi avisado (a mensagem aprovada era o aviso). */
  tellRequester?(taskId: string): Promise<void>;
  /** O AGENTS.md aprovado vira um PR no repositório (ideia 6 de dezembro). */
  publishAgentsMd?(repositoryId: string, text: string): Promise<void>;
  /** As mudanças do "Reorganizar o board": estado, pai, descrição e card novo. */
  reorganize?: ReorganizeWriters;
  /** O rascunho pronto aprovado (ideias 1 e 2): os cards vão para o Azure como no "Criar" do modal. */
  createDraft?(request: { draft: SpokenDraft; source: DraftSource; sourceId: string; id: string }): Promise<{ created: unknown[]; problem?: string }>;
  /** "O que foi feito" e "Como está" novos na descrição do card (ideia 12). */
  updateStory?(request: { taskId: string; cardId: number; done: string; next: string; progress: number }): Promise<void>;
  /** A esteira: o ok do envio (branch, PR rascunho, pipeline da dev) de uma pista. */
  sendLane?(taskId: string): Promise<void>;
}

export type ChatActions = Pick<MaestroApi, 'chatAsk' | 'requestFromChat' | 'approveChatRequest' | 'refuseChatRequest' | 'editChatRequest'>;

/** Quanto a IA pode levar numa resposta. */
const AI_TIMEOUT_MS = 60_000;

/** O texto da mensagem para o Teams, como HTML simples: só o texto, escapado. */
const asHtml = (text: string): string =>
  `<p>${text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n/g, '<br>')}</p>`;

export function chatActions(host: ChatHost): ChatActions {
  const { read, write, services } = host;
  const now = (): string => host.context().now;

  function setRequest(id: string, change: (request: ChatRequest) => ChatRequest): void {
    const snapshot = read();
    write({ ...snapshot, chatRequests: (snapshot.chatRequests ?? []).map((request) => (request.id === id ? settledRequest(change(request)) : request)) });
  }

  /**
   * O que a pessoa contou vira memória do Maestro: o juiz do Cérebro decide o
   * que vale guardar, e a resposta diz o que ficou (com "Esquecer").
   */
  function remember(reply: ChatReply, ideas: readonly ChatIdea[], context: ChatContext): ChatReply {
    if (ideas.length === 0) return reply;
    let next = read();
    const learned: NonNullable<ChatReply['learned']> = [];
    for (const candidate of chatCandidates(next, context, ideas)) {
      const changed = learn(next, candidate, host.context());
      next = changed.snapshot;
      const note = changed.result;
      if (note && !learned.some((each) => each.noteId === note.id)) learned.push({ noteId: note.id, text: note.text });
    }
    write(next);
    return learned.length > 0 ? { ...reply, learned } : reply;
  }

  return {
    async chatAsk({ text, context, recent }) {
      const asked = text.trim().slice(0, 600);
      const snapshot = read();
      const today = new Date(now());
      const facts = chatFacts(snapshot, context, asked, today);
      const ai = snapshot.features.ai ? aiOf(services, snapshot) : null;
      const month = monthAllowance(snapshot, today);
      // "Lembra que…": a pessoa pediu para guardar.
      const told = askedToRemember(asked);
      const toldIdea: ChatIdea[] = told ? [{ kind: 'how-it-works', text: told }] : [];
      // Pediu para guardar: guarda sem gastar IA e diz o que ficou (ou por que não ficou).
      if (told) {
        const kept = remember({ text: t.chat.remembered.kept, by: 'rules', sources: [], cards: [] }, toldIdea, context);
        return kept.learned ? kept : { ...kept, text: t.chat.remembered.notKept };
      }
      if (!ai?.service.assist || month?.over) {
        const why = month?.over && ai?.service.assist ? 'budget' : 'no-ai';
        return { ...plainChatAnswer(facts, why), by: 'rules', noAi: why };
      }
      try {
        const answer = await ai.service.assist(
          {
            kind: 'chat',
            question: redactSecrets(asked),
            today: today.toISOString().slice(0, 16),
            screen: context.screen,
            recent: (recent ?? []).slice(-6).map((turn) => ({ role: turn.role, text: redactSecrets(turn.text.slice(0, 400)) })),
            facts: facts.map((fact) => ({ id: fact.id, text: redactSecrets(fact.text) })),
            systems: snapshot.systems.map((system) => system.name),
            model: basicModel(snapshot),
          },
          AbortSignal.timeout(AI_TIMEOUT_MS),
        );
        if (answer.credits > 0) {
          const latest = read();
          write(withOutsideSpend({ ...latest, aiUsage: { ...latest.aiUsage, used: latest.aiUsage.used + Math.ceil(answer.credits) } }, 'chat', answer.credits, now()));
        }
        const read_ = readChatAnswer(
          answer.answer,
          facts,
          snapshot.systems.map((system) => system.name),
        );
        if (!read_) return { ...plainChatAnswer(facts, 'failed'), by: 'rules', noAi: 'failed', credits: answer.credits };
        const shown = sourcesOf([...read_.show, ...read_.used]);
        const reply: ChatReply = { text: read_.text, by: 'ai', sources: sourcesOf(read_.used).sources, cards: shown.cards, credits: answer.credits, ...(answer.model ? { model: answer.model } : {}) };
        // O que a IA notou de fato de trabalho no que a pessoa contou.
        return remember(reply, read_.remember, context);
      } catch {
        return { ...plainChatAnswer(facts, 'failed'), by: 'rules', noAi: 'failed' };
      }
    },

    async requestFromChat(draft, asked) {
      const snapshot = read();
      const request: ChatRequest = { ...draft, id: globalThis.crypto.randomUUID(), at: now(), asked: asked.trim().slice(0, 600), status: 'waiting' };
      write({ ...snapshot, chatRequests: keptChatRequests([request, ...(snapshot.chatRequests ?? [])]) });
      return request;
    },

    async editChatRequest(id, text) {
      const trimmed = text.trim();
      if (!trimmed) return;
      // O AGENTS.md é um arquivo: cabe mais que uma mensagem.
      setRequest(id, (request) => (request.status === 'waiting' && 'text' in request ? { ...request, text: trimmed.slice(0, request.kind === 'agents-md' ? 12_000 : 4000) } : request));
    },

    async approveChatRequest(id) {
      const request = (read().chatRequests ?? []).find((each) => each.id === id);
      if (!request || request.status !== 'waiting') return;
      try {
        if (request.kind === 'teams-message' || request.kind === 'teams-post') {
          const teams = services.teams;
          if (!teams?.postToChat || read().connections.find((connection) => connection.id === 'teams')?.status !== 'connected') throw new Error('teams');
          const image = request.kind === 'teams-post' ? request.image : undefined;
          // O cartão de entrega vai junto, como imagem na própria mensagem.
          const html = image ? `${asHtml(request.text)}<p><img src="../hostedContents/1/$value" alt="" width="600"></p>` : asHtml(request.text);
          await teams.postToChat({ chatId: request.chatId, html, ...(image ? { image: { base64: image, type: 'image/png' } } : {}) });
        } else if (request.kind === 'card-comment') {
          await host.commentOnCard(request.taskId, request.text);
        } else if (request.kind === 'card-done') {
          await host.concludeTask(request.taskId);
        } else if (request.kind === 'card-state' || request.kind === 'card-parent' || request.kind === 'card-detail' || request.kind === 'card-new') {
          const writers = host.reorganize;
          if (!writers) throw new Error('O Maestro não consegue mudar o card por aqui.');
          if (request.kind === 'card-state') await writers.applyCardState(request.cardId, request.to);
          else if (request.kind === 'card-parent') await writers.applyCardParent(request.cardId, request.parentId);
          else if (request.kind === 'card-detail') await writers.applyCardDetail(request.cardId, request.summary, request.acceptance);
          else await writers.applyCardNew(request);
        } else if (request.kind === 'card-hours') {
          if (!host.sendHours) throw new Error('O Maestro não consegue lançar horas por aqui.');
          const [result] = await host.sendHours([{ taskId: request.taskId, day: request.day, hours: request.hours, ...(request.estimate ? { estimate: request.estimate } : {}) }]);
          if (!result?.ok) throw new Error(result && !result.ok ? result.said : 'Não deu para lançar as horas.');
          // O resumo do dia vai junto, como comentário: o andamento fica no card.
          if (request.facts) await host.commentOnCard(request.taskId, t.realTime.comment(request.day, request.facts));
        } else if (request.kind === 'card-links') {
          if (!host.linkArtifacts) throw new Error('O Maestro não consegue ligar no card por aqui.');
          await host.linkArtifacts(request.taskId, request.links);
        } else if (request.kind === 'card-draft') {
          if (!host.createDraft) throw new Error('O Maestro não consegue criar o card por aqui.');
          const result = await host.createDraft(request);
          if (result.problem) throw new Error(result.problem);
        } else if (request.kind === 'card-story') {
          if (!host.updateStory) throw new Error('O Maestro não consegue mudar o card por aqui.');
          await host.updateStory(request);
        } else if (request.kind === 'lane-send') {
          if (!host.sendLane) throw new Error('O Maestro não consegue enviar por aqui.');
          await host.sendLane(request.taskId);
        } else if (request.kind === 'branch-delete') {
          // Branches mortas: o Azure apaga só as que ainda estão no commit que a pessoa viu.
          const azure = services.azure;
          const org = variableValue(read().variables, 'AZURE_DEVOPS_ORG');
          const repository = read().repositories.find((each) => each.id === request.repositoryId);
          if (!azure?.deleteBranches || !org || !repository) throw new Error('O Maestro não consegue apagar branches por aqui.');
          await azure.deleteBranches(org, repository.azureProject, repository.name, request.branches);
        } else if (request.kind === 'agents-md') {
          if (!host.publishAgentsMd) throw new Error('O Maestro não consegue abrir o PR por aqui.');
          await host.publishAgentsMd(request.repositoryId, request.text);
        } else {
          await host.makeIncidentCard(request.incidentId);
        }
        setRequest(id, (each) => ({ ...each, status: 'done', decidedAt: now() }));
        if (request.tellsTaskId) await host.tellRequester?.(request.tellsTaskId);
      } catch (error) {
        const said = error instanceof Error && error.message !== 'teams' ? redactSecrets(error.message).slice(0, 300) : 'o Teams não está conectado.';
        setRequest(id, (each) => ({ ...each, status: 'failed', decidedAt: now(), problem: said }));
        throw error;
      }
    },

    async refuseChatRequest(id) {
      setRequest(id, (request) => (request.status === 'waiting' ? { ...request, status: 'refused', decidedAt: now() } : request));
    },
  };
}
