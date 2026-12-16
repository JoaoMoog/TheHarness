import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { taskTree } from '@shared/domain/tasks/card-tree';
import { EMPTY_FILTER, attentionOf, cardTypesOf, doneTasks, fitsBoard, matchesQuery, parseCommitLog, stageCounts, treePage } from '@shared/domain/tasks/task-board';
import { taskCommitsActions } from '@shared/application/tasks/task-commits';
import { hashFor, parseHash, placeOf } from '@shared/contracts/routes';
import type { Task } from '@shared/domain/model';
import { findGit, runGit } from '../../src/main/adapters/git/git';
import { createReposService } from '../../src/main/adapters/git/repos';

/** A tela "Tarefas" (0.77.0): filtros, contagens, a árvore em páginas e os commits da branch. */

const NOW = new Date(2026, 11, 16, 10, 0);
const sample = buildSampleSnapshot(NOW);
const base = sample.tasks.find((task) => task.cardId !== undefined && task.stage !== 'done')!;
const make = (id: string, extra: Partial<Task> = {}): Task => ({ ...base, id, cardId: undefined, card: undefined, title: id, dueOn: undefined, waitingOn: undefined, lastActivityAt: NOW.toISOString(), ...extra });

describe('a tela Tarefas', () => {
  it('tem endereço próprio (#tarefas) e um lugar no menu; a tela de uma tarefa fica nela', () => {
    expect(hashFor({ screen: 'tasks' })).toBe('#tarefas');
    expect(parseHash('#tarefas')).toEqual({ screen: 'tasks' });
    expect(placeOf({ screen: 'tasks' })).toBe('tasks');
    expect(placeOf({ screen: 'task', ref: '4521' })).toBe('tasks');
    expect(placeOf({ screen: 'control' })).toBe('room');
  });

  it('o que pede atenção: atrasada, prazo até amanhã, parada, sem card (com o Azure) e esperando alguém', () => {
    expect(attentionOf(make('a', { dueOn: '2026-12-15' }), NOW)).toEqual(['late']);
    expect(attentionOf(make('b', { dueOn: '2026-12-17' }), NOW)).toEqual(['due-soon']);
    expect(attentionOf(make('c', { dueOn: '2026-12-30' }), NOW)).toEqual([]);
    expect(attentionOf(make('d', { lastActivityAt: new Date(2026, 11, 12).toISOString() }), NOW)).toEqual(['stalled']);
    expect(attentionOf(make('e'), NOW, true)).toEqual(['no-card']);
    expect(attentionOf(make('f', { waitingOn: { who: 'Time de API', since: NOW.toISOString() } as Task['waitingOn'] }), NOW)).toEqual(['waiting']);
    expect(attentionOf(make('g', { stage: 'done', dueOn: '2026-12-01' }), NOW)).toEqual([]);
  });

  it('procura por título, número (com ou sem #), branch, quem pediu e Iniciativa de cima', () => {
    const task = make('x', {
      title: 'Limite do PIX',
      cardId: 4521,
      requestedBy: 'Marina',
      repositories: [{ repositoryId: 'r', branch: 'feature/4521-limite', unsentChanges: 0, changedFiles: 0 }],
      card: { url: '', state: 'Active', category: 'in-progress', type: 'User Story', path: [{ id: 1, type: 'Initiative', title: 'Pagamentos 2027', url: '' }] },
    });
    for (const query of ['limite', '#45', '4521', 'feature/4521', 'marina', 'pagamentos 2027', '']) expect(matchesQuery(task, query), query).toBe(true);
    for (const query of ['boleto', '#99']) expect(matchesQuery(task, query), query).toBe(false);
  });

  it('filtra por estado, tipo, tamanho e atenção, e conta cada estado sem o card que só agrupa', () => {
    const tasks = [make('a', { stage: 'todo', cardType: 'Bug', effort: 'quick' }), make('b', { stage: 'doing', cardType: 'User Story', dueOn: '2026-12-01' }), make('c', { stage: 'done' })];
    expect(tasks.filter((task) => fitsBoard(task, { ...EMPTY_FILTER, stage: 'todo' }, NOW)).map((task) => task.id)).toEqual(['a']);
    expect(tasks.filter((task) => fitsBoard(task, { ...EMPTY_FILTER, type: 'User Story' }, NOW)).map((task) => task.id)).toEqual(['b']);
    expect(tasks.filter((task) => fitsBoard(task, { ...EMPTY_FILTER, effort: 'quick' }, NOW)).map((task) => task.id)).toEqual(['a']);
    expect(tasks.filter((task) => fitsBoard(task, { ...EMPTY_FILTER, attention: true }, NOW)).map((task) => task.id)).toEqual(['b']);
    expect(stageCounts(tasks)).toEqual({ open: 2, todo: 1, doing: 1, homologation: 0, ready: 0, done: 1 });
    expect(cardTypesOf(tasks)).toEqual(['Bug', 'User Story']);
    expect(doneTasks([...tasks, make('d', { stage: 'done', archivedAt: NOW.toISOString() })]).map((task) => task.id)).toEqual(['c']);
  });

  it('a árvore em páginas não parte um grupo: cada página leva grupos de cima inteiros', () => {
    const rows = taskTree(sample.tasks);
    const roots = rows.filter((row) => row.depth === 0).length;
    expect(roots).toBeGreaterThan(1);
    const first = treePage(rows, 0, 1);
    expect(first.page.total).toBe(roots);
    expect(first.rows[0]!.depth).toBe(0);
    expect(first.rows.slice(1).every((row) => row.depth > 0)).toBe(true);
    const all = Array.from({ length: roots }, (_, page) => treePage(rows, page, 1).rows).flat();
    expect(all).toEqual(rows);
  });

  it('lê a saída do git log em commits', () => {
    const sha = 'a41f9c2e7b1d4f0a9c3e5b7d1f2a4c6e8b0d2f41';
    expect(parseCommitLog(`\x1e${sha}\x1fVocê\x1f2026-12-16T10:00:00-03:00\x1fAjusta o limite\n\x1elixo`)).toEqual([{ sha, author: 'Você', at: '2026-12-16T10:00:00-03:00', subject: 'Ajusta o limite' }]);
  });

  it('commits por repositório da tarefa; sem clone ou sem Git, diz o motivo e segue', async () => {
    const services = createFakeServices({ delayMs: 0, projects: () => sample.azureProjects });
    const task = sample.tasks.find((each) => each.repositories.length > 0)!;
    const actions = taskCommitsActions({ read: () => sample, services, now: () => NOW.toISOString() });
    const found = await actions.taskCommits(task.id);
    expect(found.repositories).toHaveLength(task.repositories.length);
    expect(found.repositories[0]!.commits.length).toBeGreaterThan(0);

    const noClone = { ...sample, repositories: sample.repositories.map((each) => ({ ...each, localPath: '' })) };
    expect((await taskCommitsActions({ read: () => noClone, services, now: () => NOW.toISOString() }).taskCommits(task.id)).repositories[0]!.problem).toBe('no-clone');
    expect((await taskCommitsActions({ read: () => sample, services: {}, now: () => NOW.toISOString() }).taskCommits(task.id)).repositories[0]!.problem).toBe('no-git');
    expect((await actions.taskCommits('nao-existe')).repositories).toEqual([]);
  });
});

describe('o Git de verdade', () => {
  it('mostra só os commits da branch que a base ainda não tem, sem ir ao servidor', async () => {
    const git = findGit();
    if (!git) return;
    const root = await mkdtemp(join(tmpdir(), 'harness-task-commits-'));
    const origin = join(root, 'origem.git');
    const mine = join(root, 'meu', 'portal-api');
    const run = async (args: string[], cwd?: string) => {
      const ran = await runGit(git, ['-c', 'user.name=Ana', '-c', 'user.email=a@a', ...args], { cwd });
      expect(ran.code, ran.stderr).toBe(0);
      return ran;
    };
    const commit = async (file: string, message: string) => {
      await writeFile(join(mine, file), message);
      await run(['add', '-A'], mine);
      await run(['commit', '--quiet', '-m', message], mine);
    };
    await run(['init', '--quiet', '--bare', '-b', 'main', origin]);
    await mkdir(mine, { recursive: true });
    await run(['clone', '--quiet', origin, mine]);
    await commit('a.txt', 'primeiro');
    await run(['push', '--quiet', 'origin', 'HEAD:main'], mine);
    await run(['fetch', '--quiet', 'origin'], mine);
    await run(['checkout', '--quiet', '-b', 'feature/4521-limite'], mine);
    await commit('b.txt', 'começa o limite');
    await commit('c.txt', 'testes do limite');

    const service = createReposService({ home: root, git: () => git, worktrees: join(root, 'pastas') });
    const found = await service.taskCommits!({ path: mine, branch: 'feature/4521-limite', base: 'main', max: 1 });
    expect(found?.commits.map((each) => each.subject)).toEqual(['testes do limite']);
    expect(found?.more).toBe(true);
    expect(found?.base).toBe('main');
    expect(found?.commits[0]!.author).toBe('Ana');
    expect(await service.taskCommits!({ path: mine, branch: 'nao-existe', base: 'main', max: 5 })).toBeNull();
  }, 30_000);
});
