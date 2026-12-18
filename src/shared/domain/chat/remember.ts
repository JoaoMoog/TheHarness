import type { Snapshot } from '../snapshot';
import type { NoteKind, NoteSource, Task } from '../model';
import type { Candidate } from '../brain/brain-judge';
import { readIdeas } from '../brain/brain-judge';
import { compact } from '../checkin/answers';
import { plain } from './intent';
import type { ChatContext } from './model';

/**
 * A memória que nasce da conversa (18/12): o que a pessoa conta ao Maestro
 * vira uma nota do Cérebro, para qualquer tarefa depois ("o Pagamentos é
 * ligado ao SAP"). Dois caminhos: a pessoa pede ("lembra que…", "anota
 * que…"), ou a IA nota um fato de trabalho no que ela disse. Nos dois, quem
 * decide se vale guardar é o mesmo juiz do Cérebro (nada de segredo, dado
 * pessoal, ordem ou coisa do dia), e a fonte é `conversation` (confiança
 * média: o microfone pode pegar outra pessoa).
 */

/** O que a conversa pode guardar de uma vez: pouco, para nunca encher o Cérebro. */
export const MOST_FROM_CHAT = 2;

/** Uma ideia da conversa: o fato e, quando ele fala de um, o sistema (pelo nome). */
export interface ChatIdea {
  kind: NoteKind;
  text: string;
  system?: string;
}

/** "lembra que", "anota que", "guarda que", "saiba que", "fica sabendo que", "aprende que"... sempre com "que" ou dois-pontos. */
const ASKED_TO_REMEMBER =
  /^(?:maestro[,:]?\s+)?(?:(?:por favor|pfv|pf)[,:]?\s+)?(?:lembr[ae](?:-se)?(?: de)?|anot[ae]|guard[ae]|grav[ae]|salv[ae]|memoriz[ae]|saiba|fica sabendo|fique sabendo|aprend[ae]|registr[ae])(?: (?:ai|isso|isto|no cerebro|na memoria))?(?:,?\s*que\s+|:\s*)/;

/**
 * O fato que a pessoa pediu para guardar, sem o "lembra que" do começo.
 * `undefined` quando ela não pediu isso.
 */
export function askedToRemember(text: string): string | undefined {
  const trimmed = text.trim();
  // "Lembra que horas sobe?" é pergunta, não fato.
  if (trimmed.endsWith('?')) return undefined;
  const match = ASKED_TO_REMEMBER.exec(plain(trimmed));
  if (!match) return undefined;
  // O que vem depois do pedido, nas palavras dela (com acentos): conta as palavras já lidas.
  const words = match[0].trim().split(' ').length;
  const rest = trimmed
    .split(/\s+/)
    .slice(words)
    .join(' ')
    .replace(/^[,:]\s*/, '')
    .trim();
  if (!rest) return undefined;
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

/** As ideias que a IA tirou do que a pessoa disse, lidas como dados, com o sistema quando é um dos conhecidos. */
export function readChatIdeas(value: unknown, systems: readonly string[]): ChatIdea[] {
  const raw = Array.isArray(value) ? value : [];
  return raw
    .flatMap((entry): ChatIdea[] => {
      const [idea] = readIdeas([entry]);
      if (!idea) return [];
      const named = typeof (entry as Record<string, unknown>)['system'] === 'string' ? ((entry as Record<string, unknown>)['system'] as string) : undefined;
      const system = named ? systems.find((each) => plain(each) === plain(named)) : undefined;
      return [compact({ kind: idea.kind, text: idea.text, system })];
    })
    .slice(0, MOST_FROM_CHAT);
}

/** A tarefa de que a conversa trata: a tela dela, ou o assunto escolhido. */
function taskOf(snapshot: Snapshot, context: ChatContext): Task | undefined {
  const ref = context.subject?.kind === 'task' ? context.subject.id : context.taskRef;
  if (!ref) return undefined;
  return snapshot.tasks.find((task) => task.id === ref || String(task.cardId ?? '') === ref.replace(/^#/, ''));
}

/** As ideias como candidatas a nota, ditas pela pessoa numa conversa. */
export function chatCandidates(snapshot: Snapshot, context: ChatContext, ideas: readonly ChatIdea[]): Candidate[] {
  const task = taskOf(snapshot, context);
  const source: NoteSource = compact({ kind: 'conversation' as const, taskId: task?.id });
  return ideas.slice(0, MOST_FROM_CHAT).map((idea) => {
    const named = idea.system ? snapshot.systems.find((system) => plain(system.name) === plain(idea.system!)) : undefined;
    // O sistema que a IA disse; senão o da tarefa aberta; senão o primeiro que o fato cita pelo nome. Os outros sistemas citados acham a nota pelo nome.
    const cited = snapshot.systems.find((system) => ` ${plain(idea.text)} `.includes(` ${plain(system.name)} `));
    return { kind: idea.kind, text: idea.text, systemId: named?.id ?? task?.systemId ?? cited?.id, repositoryIds: [], paths: [], source };
  });
}
