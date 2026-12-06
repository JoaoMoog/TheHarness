import { describe, expect, it } from 'vitest';
import type { Task } from '@shared/domain/model';
import { cardNumbersIn, taskOfBranch, tasksCheckedOut } from '@shared/domain/delivery/branches';

function task(id: string, extra: Partial<Task> = {}): Task {
  return {
    id,
    title: id,
    summary: '',
    acceptance: [],
    priority: 2,
    stage: 'doing',
    lastActivityAt: '2026-11-25T12:00:00.000Z',
    repositories: [],
    review: { status: 'none' },
    promotions: { dev: { status: 'not-started' }, hml: { status: 'not-started' }, prod: { status: 'not-started' } },
    clientValidation: 'not-sent',
    documents: [],
    history: [],
    ...extra,
  };
}

const tasks = [
  task('t-4521', { cardId: 4521 }),
  task('t-4498', { cardId: 4498, stage: 'todo' }),
  task('t-101', { cardId: 101, stage: 'done' }),
  task('t-local', { repositories: [{ repositoryId: 'portal-api', branch: 'feature/ajuste-rodape', unsentChanges: 0, changedFiles: 0 }] }),
];

describe('a tarefa a que uma branch pertence', () => {
  it('lê os números de card no nome de uma branch, e só eles', () => {
    expect(cardNumbersIn('feature/4521-limite-pix')).toEqual([4521]);
    expect(cardNumbersIn('bugfix/AB#4498')).toEqual([4498]);
    expect(cardNumbersIn('users/ana/4521-ajuste')).toEqual([4521]);
    expect(cardNumbersIn('release/v2.10')).toEqual([]);
    expect(cardNumbersIn('hotfix/12345678')).toEqual([]);
  });

  it('encontra a tarefa pelo número do card, ou pela branch que o app criou para ela', () => {
    expect(taskOfBranch(tasks, 'feature/4521-limite-pix')).toBe('t-4521');
    expect(taskOfBranch(tasks, 'bugfix/AB#4498')).toBe('t-4498');
    expect(taskOfBranch(tasks, 'feature/ajuste-rodape')).toBe('t-local');
  });

  it('não move nada no chute: sem card, com dois cards ou com uma tarefa concluída', () => {
    expect(taskOfBranch(tasks, 'develop')).toBeUndefined();
    expect(taskOfBranch(tasks, 'feature/4521-e-4498')).toBeUndefined();
    expect(taskOfBranch(tasks, 'feature/101-pronta')).toBeUndefined();
  });

  it('diz quais tarefas estão com a branch em checkout agora', () => {
    expect([...tasksCheckedOut(tasks, ['feature/4521-x', undefined, 'main', 'feature/ajuste-rodape'])]).toEqual(['t-4521', 't-local']);
  });
});
