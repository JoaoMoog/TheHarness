import { describe, expect, it } from 'vitest';
import { initials, isValidBranchName, slugify, taskBranchName, taskFolderPath, taskSlug } from '@shared/rules/naming';
import { byUrgency } from '@shared/rules/order';
import { matchesShortcut } from '@shared/rules/shortcut';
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
  const cards = (stage: string): number[] =>
    snapshot.tasks.filter((task) => task.stage === stage).sort(byUrgency).map((task) => task.cardId);

  it('puts urgent ahead of normal, then the nearest due date, then the oldest card', () => {
    // 4521 and 4498 are urgent (4521 has a date); then 4540 (due in 5 days) and 5120 (due in 8).
    expect(cards('doing')).toEqual([4521, 4498, 4540, 5120]);
    expect(cards('todo')).toEqual([5133, 4533]);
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
});
