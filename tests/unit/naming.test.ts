import { describe, expect, it } from 'vitest';
import {
  findTask,
  initials,
  isValidBranchName,
  slugify,
  taskBranchName,
  taskFolderPath,
  taskRef,
  taskSlug,
} from '@shared/rules/naming';
import { byUrgency } from '@shared/rules/order';
import { matchesShortcut, shortcutFromPress, toAccelerator } from '@shared/rules/shortcut';
import type { KeyPress } from '@shared/rules/shortcut';
import { buildSampleSnapshot } from '@shared/sample/snapshot';

describe('names the app gives', () => {
  it('writes a title as lower-case words joined by hyphens, without accents or small words', () => {
    expect(slugify('Limite do PIX por horário')).toBe('limite-pix-horario');
    expect(slugify('Erro ao gerar a 2ª via de boleto')).toBe('erro-gerar-2a-via-boleto');
    expect(slugify('  Aprovação   em lote!!  ')).toBe('aprovacao-lote');
  });

  it('keeps the small words when they are all there is', () => {
    expect(slugify('De para')).toBe('de-para');
  });

  it('stops at whole words when the title is long', () => {
    const slug = slugify('Relatório mensal de pagamentos não mostra os estornos do período anterior');
    expect(slug).toBe('relatorio-mensal-pagamentos-nao-mostra');
    expect(slug.length).toBeLessThanOrEqual(40);
    expect(slugify('Pneumoultramicroscopicossilicovulcanoconiotico')).toHaveLength(40);
  });

  it('builds the branch and the folder from the card number and the title', () => {
    expect(taskSlug(5133, 'Filtro por centro de custo')).toBe('5133-filtro-centro-custo');
    expect(taskBranchName(5133, 'Filtro por centro de custo')).toBe('feature/5133-filtro-centro-custo');
    expect(taskBranchName(77, '???')).toBe('feature/77');
    expect(taskFolderPath('D:\\tarefas', 5133, 'Filtro por centro de custo')).toBe('D:\\tarefas\\5133-filtro-centro-custo');
    expect(taskFolderPath('/home/dev/tarefas/', 5133, 'Filtro')).toBe('/home/dev/tarefas/5133-filtro');
  });

  it('names a task that has no card yet by its words alone', () => {
    expect(taskSlug(undefined, 'Filtro por centro de custo')).toBe('filtro-centro-custo');
    expect(taskBranchName(undefined, 'Filtro por centro de custo')).toBe('feature/filtro-centro-custo');
    expect(taskBranchName(undefined, '???')).toBe('feature/tarefa');
  });

  it('addresses a task by its card number, or by its own id until it has one', () => {
    const withCard = { id: 't-4521', cardId: 4521 };
    const local = { id: 't-k3x9' };
    expect(taskRef(withCard)).toBe('4521');
    expect(taskRef(local)).toBe('t-k3x9');

    const tasks = [withCard, local];
    expect(findTask(tasks, '4521')).toBe(withCard);
    expect(findTask(tasks, 't-k3x9')).toBe(local);
    // A link written before the task had a card keeps working afterwards.
    expect(findTask(tasks, 't-4521')).toBe(withCard);
    expect(findTask(tasks, '9999')).toBeUndefined();
  });

  it('names every sample branch by the same rule', () => {
    for (const task of buildSampleSnapshot(new Date(2026, 10, 25, 9, 30)).tasks) {
      for (const repository of task.repositories) {
        expect(repository.branch).toBe(taskBranchName(task.cardId, task.title));
        expect(isValidBranchName(repository.branch)).toBe(true);
      }
    }
  });

  it('knows a branch name git would refuse', () => {
    for (const good of ['feature/5133-filtro', 'bugfix/4498', 'hotfix/v1.2', 'main', 'Feature_X']) {
      expect(isValidBranchName(good), good).toBe(true);
    }
    for (const bad of ['', ' ', 'minha branch', 'feature/', '/feature', 'a..b', 'a//b', 'feat:1', 'a~1', 'x.lock', 'fim.', '.oculta/x', '@', 'a@{b', 'a\\b', 'a*b', 'a?b', 'a[b']) {
      expect(isValidBranchName(bad), JSON.stringify(bad)).toBe(false);
    }
  });

  it('stands for a person with two letters', () => {
    expect(initials('Marina Duarte')).toBe('MD');
    expect(initials('Equipe de conciliação')).toBe('EC');
    expect(initials('Carlos Lima (gestor)')).toBe('CL');
    expect(initials('ana paula da silva')).toBe('AS');
    expect(initials('Rafael')).toBe('R');
    expect(initials('  ')).toBe('?');
  });
});

describe('what to pick up first', () => {
  const snapshot = buildSampleSnapshot(new Date(2026, 10, 25, 9, 30));
  const cards = (stage: string): Array<number | undefined> =>
    snapshot.tasks.filter((task) => task.stage === stage).sort(byUrgency).map((task) => task.cardId);

  it('puts urgent ahead of normal, then the nearest due date, then the oldest card', () => {
    // 4521 and 4498 are urgent (4521 has a date); then 4540 (due in 5 days) and 5120 (due in 8).
    expect(cards('doing')).toEqual([4521, 4498, 4540, 5120]);
    expect(cards('todo')).toEqual([5133, 4533]);
  });

  it('keeps tasks without a card in a stable order, after the ones that have it', () => {
    const [first] = snapshot.tasks;
    const local = (id: string) => ({ ...first!, id, cardId: undefined, priority: 2 as const, dueOn: undefined });
    const sorted = [local('t-b'), { ...first!, priority: 2 as const, dueOn: undefined }, local('t-a')].sort(byUrgency);
    expect(sorted.map((task) => task.id)).toEqual([first!.id, 't-a', 't-b']);
  });
});

describe('keyboard shortcuts as people read them', () => {
  const press = (key: string, modifiers: Partial<KeyPress> = {}): KeyPress => ({
    key,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    metaKey: false,
    ...modifiers,
  });

  it('matches the written shortcut, whatever the case of the key', () => {
    expect(matchesShortcut(press('n', { ctrlKey: true, altKey: true }), 'Ctrl + Alt + N')).toBe(true);
    expect(matchesShortcut(press('N', { ctrlKey: true, altKey: true }), 'ctrl+alt+n')).toBe(true);
    expect(matchesShortcut(press(' ', { ctrlKey: true, shiftKey: true }), 'Ctrl + Shift + Espaço')).toBe(true);
  });

  it('needs exactly the written modifiers', () => {
    expect(matchesShortcut(press('n', { ctrlKey: true }), 'Ctrl + Alt + N')).toBe(false);
    expect(matchesShortcut(press('n', { ctrlKey: true, altKey: true, shiftKey: true }), 'Ctrl + Alt + N')).toBe(false);
    expect(matchesShortcut(press('m', { ctrlKey: true, altKey: true }), 'Ctrl + Alt + N')).toBe(false);
  });

  it('never matches a shortcut with no key', () => {
    expect(matchesShortcut(press('Control', { ctrlKey: true }), 'Ctrl')).toBe(false);
    expect(matchesShortcut(press('n'), '')).toBe(false);
  });

  it('writes down the shortcut a key press spells, ready to be registered', () => {
    expect(shortcutFromPress(press('m', { ctrlKey: true, altKey: true }))).toBe('Ctrl + Alt + M');
    expect(shortcutFromPress(press('7', { altKey: true, shiftKey: true }))).toBe('Alt + Shift + 7');
    expect(shortcutFromPress(press('F9', { ctrlKey: true }))).toBe('Ctrl + F9');
    // What it writes is what matches the same press later, and what the system accepts.
    const written = shortcutFromPress(press('m', { ctrlKey: true, altKey: true }))!;
    expect(matchesShortcut(press('m', { ctrlKey: true, altKey: true }), written)).toBe(true);
    expect(toAccelerator(written)).toBe('Control+Alt+M');
  });

  it('does not take a plain key, or keys that are only held', () => {
    expect(shortcutFromPress(press('m'))).toBeNull();
    expect(shortcutFromPress(press('M', { shiftKey: true }))).toBeNull();
    expect(shortcutFromPress(press('Control', { ctrlKey: true }))).toBeNull();
    expect(shortcutFromPress(press('ç', { ctrlKey: true, altKey: true }))).toBeNull();
    expect(shortcutFromPress(press('Enter', { ctrlKey: true }))).toBeNull();
  });
});
