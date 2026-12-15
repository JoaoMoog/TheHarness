import { useCallback } from 'react';
import { parseHash } from '@shared/contracts/routes';
import { chatIntent } from '@shared/domain/chat/intent';
import type { ChatContext, ChatReply, ChatTurn } from '@shared/domain/chat/model';
import { useApp } from '@/lib/app';
import { addMessages, chatState, currentThread, startGuide, updateMessage } from '@/lib/chat';
import { t } from '@/textos';

/**
 * Manda uma mensagem na conversa com o Maestro e põe a resposta. As regras
 * vêm primeiro, sem IA e sem custo (um ajuste, um pedido para escrever fora,
 * "me mostra onde", uma ordem do app); o resto vai para o Copilot da pessoa,
 * com os fatos do app. A resposta nunca faz nada sozinha: ela traz o botão.
 */

const ch = t.chat;

/** Onde a pessoa está agora, pelo endereço. */
export function chatContextNow(subject: ChatContext['subject']): ChatContext {
  const route = parseHash(window.location.hash);
  return { screen: route.screen, ...(route.screen === 'task' ? { taskRef: route.ref } : {}), ...(subject ? { subject } : {}) };
}

const rulesReply = (text: string, extra: Partial<ChatReply> = {}): ChatReply => ({ text, by: 'rules', sources: [], cards: [], ...extra });

export function useChatSend(): (text: string, options?: { byVoice?: boolean }) => Promise<string | undefined> {
  const { api, snapshot, now } = useApp();
  return useCallback(
    async (text: string, options: { byVoice?: boolean } = {}) => {
      const said = text.trim();
      if (!said) return undefined;
      const before = currentThread(chatState());
      const recent: ChatTurn[] = (before?.messages ?? []).filter((message) => !message.pending && !message.firstDay).slice(-6).map((message) => ({ role: message.role, text: message.text }));
      const subject = chatState().subject;
      const [, pendingId] = addMessages([
        { role: 'me', text: said, ...(options.byVoice ? { byVoice: true } : {}) },
        { role: 'maestro', text: '', pending: true },
      ]);
      const answer = (reply: ChatReply, extra: { setting?: boolean } = {}): string => {
        updateMessage(pendingId!, (message) => ({ ...message, text: reply.text, reply, pending: false, ...(extra.setting ? { setting: { state: 'proposed' } } : {}) }), reply.credits ?? 0);
        return pendingId!;
      };

      const latest = api.getSnapshot();
      const intent = chatIntent(said, latest, now, subject);
      try {
        switch (intent.kind) {
          case 'setting':
            return answer(rulesReply(ch.setting.reply, { action: { kind: 'setting', change: intent.change } }), { setting: true });
          case 'db-write':
            return answer(rulesReply(ch.refused.dbWrite, { action: { kind: 'refused', why: 'db-write' } }));
          case 'request': {
            const request = await api.requestFromChat(intent.draft, said);
            return answer(rulesReply(ch.request.reply, { action: { kind: 'request', requestId: request.id } }));
          }
          case 'copy':
            return answer(rulesReply(ch.request.copy.reply(intent.to), { action: { kind: 'copy', to: intent.to, text: intent.text } }));
          case 'which-incident':
            return answer(rulesReply(ch.request.whichIncident));
          case 'guide':
            startGuide(intent.placeId);
            return answer(rulesReply(ch.guide.reply, { action: { kind: 'guide', placeId: intent.placeId } }));
          case 'command':
            return answer(rulesReply(ch.command.reply, { action: { kind: 'command', command: intent.command } }));
          case 'maybe-command': {
            if (latest.features.ai) {
              const reading = await api.understandCommand(said).catch(() => null);
              if (reading?.command) return answer(rulesReply(ch.command.reply, { action: { kind: 'command', command: reading.command, byAi: true }, ...(reading.credits ? { credits: reading.credits } : {}) }));
            }
            break;
          }
          case 'ask':
            break;
        }
        const reply = await api.chatAsk({ text: said, context: chatContextNow(subject), recent });
        return answer(reply);
      } catch {
        return answer(rulesReply(ch.failed));
      }
    },
    // `snapshot` entra para a mensagem usar o retrato mais novo pelo `api.getSnapshot()`.
    [api, snapshot, now],
  );
}
