/** O modelo deste contexto: o check-in (a Conversa). O resto do modelo está em `domain/model.ts`. */
import type { NoteKind } from '../brain/model';
import type { Focus, TaskStage } from '../tasks/model';

/* ---------------------------------------------------------------- Conversa */

/**
 * Sobre o que é uma pergunta da Conversa. As regras do app escolhem as perguntas,
 * pelo horário do dia; só a pergunta de volta vem da IA.
 */
export type QuestionKind =
  /** Um card que acabou de chegar: começar por ele? */
  | 'new-card'
  /** "Por onde começo?": começar por esta tarefa? */
  | 'start'
  /** Uma tarefa com prazo para hoje: como está indo? */
  | 'due'
  /** Perguntas da pré-validação, ainda por enviar a quem pediu. */
  | 'questions'
  /** As pendências abertas de uma tarefa: alguma delas foi resolvida? */
  | 'pending'
  /** Onde a pessoa parou numa tarefa. */
  | 'stopped'
  /** A primeira do check-in: o que há de novo, que tarefas chegaram ou começaram? */
  | 'news'
  /** A pergunta de volta da IA, quando faltou algo essencial. */
  | 'follow-up'
  /** O registro do dia, no horário que a pessoa marcou: o que ela fez hoje, em cada tarefa. */
  | 'day';

export interface Question {
  id: string;
  kind: QuestionKind;
  /** Só títulos de tarefas e números de cards: nunca o nome de uma reunião. */
  text: string;
  /** Basta "sim" ou "não", ou a resposta precisa de palavras. */
  expects: 'yes-no' | 'text';
  taskId?: string;
  pendingIds?: string[];
  findingIds?: string[];
}

/**
 * Como uma resposta está sendo entendida: só pelas regras, esperando a vez na IA,
 * sendo lida por ela, pronta, com falha, ou sem IA para lê-la.
 */
export type TurnReading = 'rules' | 'waiting' | 'reading' | 'done' | 'failed' | 'no-ai';

/** Uma pergunta e o que a pessoa disse, por voz ou digitando. */
export interface Turn {
  id: string;
  question: Question;
  askedAt: string;
  answer?: { text: string; by: 'voice' | 'typed'; at: string };
  /** "Pular". */
  skipped?: true;
  reading?: TurnReading;
  /** O que a IA entendeu, numa frase curta ("Entendi: …"). */
  heard?: string;
}

/** Uma mudança que a Conversa pode fazer, de uma lista fechada. */
export type ConversationUpdate =
  | { kind: 'stopped'; taskId: string; text: string }
  | { kind: 'focus'; taskId: string }
  | { kind: 'conclude'; taskId: string }
  | { kind: 'pending-add'; taskId: string; text: string }
  | { kind: 'pending-done'; pendingId: string }
  | { kind: 'request'; text: string; from?: string; systemId?: string }
  /**
   * Uma tarefa nova, dita no check-in: o app a cria na hora, escrita pela IA
   * como um Product Owner escreveria. `start`: a pessoa já está fazendo.
   */
  | {
      kind: 'task';
      title: string;
      summary: string;
      acceptance: string[];
      from?: string;
      systemId?: string;
      dueOn?: string;
      priority?: 1 | 2 | 3;
      start?: boolean;
    }
  /** O que faltava numa tarefa (descrição, critérios de pronto, quem pediu, sistema), coletado no check-in. */
  | { kind: 'details'; taskId: string; summary?: string; acceptance?: string[]; requestedBy?: string; systemId?: string }
  | { kind: 'due'; taskId: string; dueOn: string | null }
  | { kind: 'priority'; taskId: string; priority: 1 | 2 | 3 }
  | { kind: 'remember'; text: string; systemId?: string; noteKind: NoteKind }
  | { kind: 'questions-sent'; taskId: string; findingIds: string[] }
  | { kind: 'seen-card'; taskId: string };

/** Os campos de uma tarefa que o check-in completa, como estavam e como ficaram. */
export interface TaskDetails {
  summary: string;
  acceptance: string[];
  requestedBy?: string;
  systemId?: string;
}

/** Por que o app não fez uma mudança pedida pela Conversa. Dito em palavras simples, com "Abrir no Azure" quando o card manda. */
export type ChangeRefusal =
  /** A tarefa está feita, ou não existe mais. */
  | 'task-gone'
  /** A pendência não é desta tarefa. */
  | 'unknown-pending'
  /** O prazo e a urgência de uma tarefa com card são do card, no Azure. */
  | 'card-owns-it'
  /** O mesmo pedido já está na Caixa de entrada. */
  | 'already-there'
  /** Nada a fazer: já está assim. */
  | 'nothing-to-do'
  /** O juiz do segundo cérebro não quis guardar. */
  | 'judge'
  /** Mais mudanças do que uma resposta pode fazer. */
  | 'too-many';

/** O que é preciso para desfazer uma mudança, enquanto a Conversa está aberta. */
export type ChangeUndo =
  | { kind: 'stopped'; taskId: string; before?: { note: string; at: string }; written: string }
  | { kind: 'focus'; before?: Focus; taskId: string; stageBefore: TaskStage; cardMoved: boolean }
  | { kind: 'pending-add'; pendingId: string }
  | { kind: 'pending-done'; pendingId: string }
  | { kind: 'request'; inboxId: string }
  | { kind: 'task'; taskId: string; started: boolean; focusBefore?: Focus }
  | { kind: 'details'; taskId: string; before: TaskDetails; written: TaskDetails }
  | { kind: 'due'; taskId: string; before: string | null; written: string | null }
  | { kind: 'priority'; taskId: string; before: 1 | 2 | 3; written: 1 | 2 | 3 }
  | { kind: 'remember'; eventIds: string[] }
  | { kind: 'questions-sent'; taskId: string; findingIds: string[] }
  | { kind: 'seen-card'; taskId: string; arrivedAt: string };

export interface ConversationChange {
  id: string;
  turnId: string;
  update: ConversationUpdate;
  /** Entendida pelas regras ("sim" a um card novo) ou pela IA. */
  by: 'rules' | 'ai';
  /** Feita; esperando o clique da pessoa (ao concluir); clicada; recusada; ou desfeita. */
  state: 'applied' | 'proposed' | 'accepted' | 'refused' | 'undone';
  refused?: ChangeRefusal;
  undo?: ChangeUndo;
  at: string;
}

/**
 * Uma Conversa que a pessoa abriu. Guardada só na memória: nunca no arquivo de
 * dados, no diagnóstico ou no log de erros. O que ela mudou fica guardado onde
 * deve ficar (a tarefa, as pendências, a Caixa de entrada, o segundo cérebro).
 */
export interface Conversation {
  id: string;
  startedAt: string;
  turns: Turn[];
  /** A rodada que está na tela, enquanto uma pergunta espera a resposta. */
  current?: string;
  /** As perguntas que ainda faltam fazer, em ordem. */
  next: Question[];
  changes: ConversationChange[];
  /** Os créditos de IA que a Conversa usou. Eles contam no mês, nunca no dia do Automático. */
  credits: number;
  /** Aberta para registrar o dia (pelo lembrete, ou "Registrar o dia"): começa por "O que você fez hoje?". */
  day?: true;
  endedAt?: string;
}

/* --------------------------------------------------------- registro do dia */

/** O lembrete de registrar o dia: ligado ou não, a hora ("HH:mm", hora deste computador) e os dias da semana (0 é domingo). */
export interface DayLogSettings {
  on: boolean;
  at: string;
  weekdays: number[];
}

/** O que já aconteceu com o registro do dia: quando o lembrete apareceu, até quando ficou para depois, e quando foi feito. */
export interface DayLog {
  /** O dia ("AAAA-MM-DD") em que o lembrete apareceu pela última vez. */
  remindedOn?: string;
  /** "Lembrar mais tarde": o lembrete volta nesta hora (ISO). */
  snoozedUntil?: string;
  /** O dia em que a pessoa respondeu "O que você fez hoje?". */
  doneOn?: string;
}
