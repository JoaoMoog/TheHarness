import type { MaestroApi, Snapshot } from '../../contracts/api';
import { withOutsideSpend } from '../../domain/costs/spend-log';
import { monthAllowance } from '../../domain/costs/budget';
import { basicModel } from '../../domain/tasks/teams';
import { chatFacts, plainChatAnswer, readChatAnswer, sourcesOf } from '../../domain/chat/facts';
import type { ChatReply, ChatRequest } from '../../domain/chat/model';
import { keptChatRequests } from '../../domain/chat/requests';
import { redactSecrets } from '../../kernel/redact';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { aiOf } from '../ai/ai';
import type { Services } from '../ports';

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
  makeIncidentCard(incidentId: string): Promise<void>;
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
    write({ ...snapshot, chatRequests: (snapshot.chatRequests ?? []).map((request) => (request.id === id ? change(request) : request)) });
  }

  return {
    async chatAsk({ text, context, recent }) {
      const asked = text.trim().slice(0, 600);
      const snapshot = read();
      const today = new Date(now());
      const facts = chatFacts(snapshot, context, asked, today);
      const ai = snapshot.features.ai ? aiOf(services, snapshot) : null;
      const month = monthAllowance(snapshot, today);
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
            model: basicModel(snapshot),
          },
          AbortSignal.timeout(AI_TIMEOUT_MS),
        );
        if (answer.credits > 0) {
          const latest = read();
          write(withOutsideSpend({ ...latest, aiUsage: { ...latest.aiUsage, used: latest.aiUsage.used + Math.ceil(answer.credits) } }, 'chat', answer.credits, now()));
        }
        const read_ = readChatAnswer(answer.answer, facts);
        if (!read_) return { ...plainChatAnswer(facts, 'failed'), by: 'rules', noAi: 'failed', credits: answer.credits };
        const shown = sourcesOf([...read_.show, ...read_.used]);
        const reply: ChatReply = { text: read_.text, by: 'ai', sources: sourcesOf(read_.used).sources, cards: shown.cards, credits: answer.credits, ...(answer.model ? { model: answer.model } : {}) };
        return reply;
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
      const message = text.trim().slice(0, 4000);
      if (!message) return;
      setRequest(id, (request) => (request.status === 'waiting' && request.kind !== 'incident-card' ? { ...request, text: message } : request));
    },

    async approveChatRequest(id) {
      const request = (read().chatRequests ?? []).find((each) => each.id === id);
      if (!request || request.status !== 'waiting') return;
      try {
        if (request.kind === 'teams-message') {
          const teams = services.teams;
          if (!teams?.postToChat || read().connections.find((connection) => connection.id === 'teams')?.status !== 'connected') throw new Error('teams');
          await teams.postToChat({ chatId: request.chatId, html: asHtml(request.text) });
        } else if (request.kind === 'card-comment') {
          await host.commentOnCard(request.taskId, request.text);
        } else {
          await host.makeIncidentCard(request.incidentId);
        }
        setRequest(id, (each) => ({ ...each, status: 'done', decidedAt: now() }));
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
