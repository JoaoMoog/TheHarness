import type { Snapshot } from '../../domain/snapshot';
import type { Task } from '../../domain/model';

/**
 * O exemplo "sem-card" (`?cenario=sem-card`, 0.65.0): uma tarefa de antes de
 * "tarefa sempre no Azure", que ficou só no Maestro. Ela mostra a marca "Só no
 * Maestro", o aviso em Minhas tarefas, o pedido na caixa "Para aprovar" e o
 * "Excluir tarefa".
 */
export function withSampleLocalTask(snapshot: Snapshot, now: Date): Snapshot {
  const base = snapshot.tasks.find((task) => task.cardId !== undefined && task.stage === 'todo' && task.systemId === 'portal') ?? snapshot.tasks[0]!;
  const { cardId: _card, card: _info, cardCreation: _creation, prevalidation: _read, flowRun: _flow, ...rest } = base;
  const at = new Date(now.getTime() - 2 * 86_400_000).toISOString();
  const task: Task = {
    ...rest,
    id: 't-so-aqui',
    title: 'Trocar o texto do botão de pagar',
    summary: 'O botão do resumo diz "Enviar" e devia dizer "Pagar agora".',
    acceptance: ['O botão diz "Pagar agora".'],
    requestedBy: 'Paula Reis',
    priority: 2,
    stage: 'todo',
    lastActivityAt: at,
    repositories: [],
    history: [{ at, text: 'Tarefa criada a partir de um pedido.' }],
  };
  return { ...snapshot, tasks: [...snapshot.tasks, task] };
}
