import type { Snapshot } from '../snapshot';
import type { Task } from '../model';
import { canUndo as canReturnTask } from '../tasks/auto';

/**
 * "O que o Maestro fez por você": uma linha do tempo do que os agentes e as
 * automações fizeram sozinhos (um PR aberto, uma pipeline rodada de novo, um
 * card movido, um comentário escrito), com "Desfazer" onde dá para desfazer.
 *
 * Cada registro diz o que foi feito em palavras simples e, quando há volta,
 * como voltar (`DoneUndo`). Quem desfaz é `application/control/done`; aqui só
 * ficam as regras de quando dá.
 */

export type DoneKind =
  /** O agente de bug ou o de build quebrado abriu o PR da correção. */
  | 'fix-pr'
  /** Um commit de hotfix ganhou o PR de volta para a dev (a divergência saiu na 0.69.0; fica para o que já está no histórico). */
  | 'drift-pr'
  /** Uma pipeline que quebrou por instabilidade rodou de novo. */
  | 'pipeline-rerun'
  /** O card andou no Azure: a tarefa começou, ou chegou em homologação. */
  | 'card-moved'
  /** O roteiro de teste foi anexado ao card, com um comentário. */
  | 'card-comment'
  /** Um recado do card virou pendência ou critério de aceite. */
  | 'card-message'
  /** A branch da tarefa ficou em dia com a dev. */
  | 'branch-updated'
  /** O que estava sem commit virou um commit, com a mensagem da IA. */
  | 'commit'
  /** As respostas aos revisores foram escritas no PR. */
  | 'pr-replies'
  /** "Onde parei" escrito pela IA. */
  | 'stopped-note'
  /** Um pedido virou tarefa sozinho (o Automático). */
  | 'task-made'
  /** Uma mensagem do Teams virou pedido. */
  | 'request-made'
  /** O roteiro de teste foi escrito sozinho. */
  | 'test-plan'
  /** Um agente consultou um banco de dados (só leitura). Não tem o que desfazer: nada mudou lá. */
  | 'db-query';

/** Como desfazer o que foi feito. Ausente: não tem volta pelo app (o link leva até lá). */
export type DoneUndo =
  | { kind: 'abandon-pr'; project: string; repository: string; pullRequestId: number }
  | { kind: 'cancel-run'; runId: string }
  | { kind: 'card-move'; taskId: string; from: string; to: string }
  | { kind: 'delete-comment'; project: string; cardId: number; commentId: number }
  | { kind: 'card-message'; taskId: string; pendingId?: string; acceptance: string[] }
  | { kind: 'remove-task'; taskId: string }
  | { kind: 'discard-request'; inboxId: string }
  | { kind: 'stopped-note'; taskId: string; at: string };

export interface DoneEntry {
  id: string;
  at: string;
  kind: DoneKind;
  /** O que foi feito, numa frase. */
  text: string;
  taskId?: string;
  /** O título da tarefa na hora: a tarefa pode sumir depois. */
  taskTitle?: string;
  /** Onde ver: o PR, a execução, o card. */
  url?: string;
  undo?: DoneUndo;
  /** Desfeito pelo app, e quando. */
  undoneAt?: string;
  /** Não deu para desfazer: o motivo, nas palavras de quem recusou. */
  undoProblem?: string;
}

export type DoneDraft = Omit<DoneEntry, 'id' | 'at' | 'undoneAt' | 'undoProblem'>;

export interface DoneContext {
  now: string;
  newId: (prefix: string) => string;
}

/** Quantos registros ficam guardados: os mais novos. */
export const DONE_KEEP = 500;

/** Os grupos da tela, para filtrar: o que mexeu no código, nos cards, nas pipelines, nas tarefas; e o que foi lido nos bancos. */
export type DoneArea = 'code' | 'cards' | 'pipelines' | 'tasks' | 'data';
export const DONE_AREAS: readonly DoneArea[] = ['code', 'cards', 'pipelines', 'tasks', 'data'];

export const AREA_OF: Record<DoneKind, DoneArea> = {
  'fix-pr': 'code',
  'drift-pr': 'code',
  'branch-updated': 'code',
  commit: 'code',
  'pr-replies': 'code',
  'pipeline-rerun': 'pipelines',
  'card-moved': 'cards',
  'card-comment': 'cards',
  'card-message': 'cards',
  'stopped-note': 'tasks',
  'task-made': 'tasks',
  'request-made': 'tasks',
  'test-plan': 'tasks',
  'db-query': 'data',
};

/** Guarda o que foi feito, o mais novo primeiro. */
export function recordDone(snapshot: Snapshot, draft: DoneDraft, context: DoneContext): Snapshot {
  const task = draft.taskId ? snapshot.tasks.find((candidate) => candidate.id === draft.taskId) : undefined;
  const entry: DoneEntry = { id: context.newId('fez'), at: context.now, ...draft, ...(task && !draft.taskTitle ? { taskTitle: task.title } : {}) };
  return { ...snapshot, doneForYou: [entry, ...(snapshot.doneForYou ?? [])].slice(0, DONE_KEEP) };
}

export function changeDone(snapshot: Snapshot, id: string, patch: (entry: DoneEntry) => DoneEntry): Snapshot {
  return { ...snapshot, doneForYou: (snapshot.doneForYou ?? []).map((entry) => (entry.id === id ? patch(entry) : entry)) };
}

/**
 * Se ainda dá para desfazer, pelo que o app sabe agora. O que mora no Azure (um
 * PR, um comentário) é tentado: o Azure diz se não dá mais. O que mora aqui é
 * conferido: um card que alguém já mexeu depois, uma tarefa que a pessoa já
 * começou, uma pipeline que já terminou.
 */
export function canUndo(entry: DoneEntry, snapshot: Pick<Snapshot, 'tasks' | 'inbox' | 'pending' | 'runs'>): boolean {
  const undo = entry.undo;
  if (!undo || entry.undoneAt) return false;
  const taskOf = (taskId: string): Task | undefined => snapshot.tasks.find((candidate) => candidate.id === taskId);
  switch (undo.kind) {
    case 'abandon-pr':
    case 'delete-comment':
      return true;
    case 'cancel-run': {
      const run = snapshot.runs.find((candidate) => candidate.id === undo.runId);
      return run?.status === 'running';
    }
    case 'card-move': {
      const task = taskOf(undo.taskId);
      return Boolean(task?.card && task.cardId !== undefined && task.card.state === undo.to && !task.board?.move);
    }
    case 'card-message': {
      const task = taskOf(undo.taskId);
      if (!task) return false;
      const pending = undo.pendingId ? snapshot.pending.some((item) => item.id === undo.pendingId && !item.doneAt) : false;
      return pending || undo.acceptance.some((line) => task.acceptance.includes(line));
    }
    case 'remove-task': {
      // Uma tarefa que a pessoa já pegou é dela: desfazer apagaria o trabalho.
      const task = taskOf(undo.taskId);
      return Boolean(task && canReturnTask(snapshot, task));
    }
    case 'discard-request':
      return snapshot.inbox.some((item) => item.id === undo.inboxId);
    case 'stopped-note': {
      const task = taskOf(undo.taskId);
      return task?.stoppedAt?.at === undo.at && task.stoppedAt.by === 'ai';
    }
  }
}

export interface DoneFilter {
  area?: DoneArea | 'all';
  /** Procura no texto e no título da tarefa. */
  text?: string;
  /** Só o que ainda dá para desfazer. */
  undoable?: boolean;
}

const fold = (value: string): string => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

export function filterDone(entries: readonly DoneEntry[], filter: DoneFilter, snapshot: Pick<Snapshot, 'tasks' | 'inbox' | 'pending' | 'runs'>): DoneEntry[] {
  const words = fold(filter.text ?? '').split(/\s+/).filter(Boolean);
  return entries.filter((entry) => {
    if (filter.area && filter.area !== 'all' && AREA_OF[entry.kind] !== filter.area) return false;
    if (filter.undoable && !canUndo(entry, snapshot)) return false;
    if (words.length === 0) return true;
    const haystack = fold(`${entry.text} ${entry.taskTitle ?? ''}`);
    return words.every((word) => haystack.includes(word));
  });
}

/** O que foi feito, dia a dia ("AAAA-MM-DD" do computador), o dia mais novo primeiro. */
export function doneByDay(entries: readonly DoneEntry[]): Array<{ day: string; entries: DoneEntry[] }> {
  const days = new Map<string, DoneEntry[]>();
  for (const entry of entries) {
    const at = new Date(entry.at);
    const day = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;
    days.set(day, [...(days.get(day) ?? []), entry]);
  }
  return [...days.entries()].map(([day, list]) => ({ day, entries: list }));
}
