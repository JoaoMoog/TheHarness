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

describe('os nomes que o app dá', () => {
  it('escreve um título como palavras minúsculas ligadas por hífen, sem acentos nem palavras pequenas', () => {
    expect(slugify('Limite do PIX por horário')).toBe('limite-pix-horario');
    expect(slugify('Erro ao gerar a 2ª via de boleto')).toBe('erro-gerar-2a-via-boleto');
    expect(slugify('  Aprovação   em lote!!  ')).toBe('aprovacao-lote');
  });

  it('mantém as palavras pequenas quando só há elas', () => {
    expect(slugify('De para')).toBe('de-para');
  });

  it('para em palavras inteiras quando o título é longo', () => {
    const slug = slugify('Relatório mensal de pagamentos não mostra os estornos do período anterior');
    expect(slug).toBe('relatorio-mensal-pagamentos-nao-mostra');
    expect(slug.length).toBeLessThanOrEqual(40);
    expect(slugify('Pneumoultramicroscopicossilicovulcanoconiotico')).toHaveLength(40);
  });

  it('monta a branch e a pasta a partir do número do card e do título', () => {
    expect(taskSlug(5133, 'Filtro por centro de custo')).toBe('5133-filtro-centro-custo');
    expect(taskBranchName(5133, 'Filtro por centro de custo')).toBe('feature/5133-filtro-centro-custo');
    expect(taskBranchName(77, '???')).toBe('feature/77');
    expect(taskFolderPath('D:\\tarefas', 5133, 'Filtro por centro de custo')).toBe('D:\\tarefas\\5133-filtro-centro-custo');
    expect(taskFolderPath('/home/dev/tarefas/', 5133, 'Filtro')).toBe('/home/dev/tarefas/5133-filtro');
  });

  it('dá nome a uma tarefa ainda sem card só pelas palavras dela', () => {
    expect(taskSlug(undefined, 'Filtro por centro de custo')).toBe('filtro-centro-custo');
    expect(taskBranchName(undefined, 'Filtro por centro de custo')).toBe('feature/filtro-centro-custo');
    expect(taskBranchName(undefined, '???')).toBe('feature/tarefa');
  });

  it('identifica uma tarefa pelo número do card, ou pelo próprio id enquanto não tiver card', () => {
    const withCard = { id: 't-4521', cardId: 4521 };
    const local = { id: 't-k3x9' };
    expect(taskRef(withCard)).toBe('4521');
    expect(taskRef(local)).toBe('t-k3x9');

    const tasks = [withCard, local];
    expect(findTask(tasks, '4521')).toBe(withCard);
    expect(findTask(tasks, 't-k3x9')).toBe(local);
    // Um link escrito antes de a tarefa ter card continua funcionando depois.
    expect(findTask(tasks, 't-4521')).toBe(withCard);
    expect(findTask(tasks, '9999')).toBeUndefined();
  });

  it('dá nome a toda branch do exemplo pela mesma regra', () => {
    for (const task of buildSampleSnapshot(new Date(2026, 10, 25, 9, 30)).tasks) {
      for (const repository of task.repositories) {
        expect(repository.branch).toBe(taskBranchName(task.cardId, task.title));
        expect(isValidBranchName(repository.branch)).toBe(true);
      }
    }
  });

  it('reconhece um nome de branch que o git recusaria', () => {
    for (const good of ['feature/5133-filtro', 'bugfix/4498', 'hotfix/v1.2', 'main', 'Feature_X']) {
      expect(isValidBranchName(good), good).toBe(true);
    }
    for (const bad of ['', ' ', 'minha branch', 'feature/', '/feature', 'a..b', 'a//b', 'feat:1', 'a~1', 'x.lock', 'fim.', '.oculta/x', '@', 'a@{b', 'a\\b', 'a*b', 'a?b', 'a[b']) {
      expect(isValidBranchName(bad), JSON.stringify(bad)).toBe(false);
    }
  });

  it('representa uma pessoa com duas letras', () => {
    expect(initials('Marina Duarte')).toBe('MD');
    expect(initials('Equipe de conciliação')).toBe('EC');
    expect(initials('Carlos Lima (gestor)')).toBe('CL');
    expect(initials('ana paula da silva')).toBe('AS');
    expect(initials('Rafael')).toBe('R');
    expect(initials('  ')).toBe('?');
  });
});

describe('o que pegar primeiro', () => {
  const snapshot = buildSampleSnapshot(new Date(2026, 10, 25, 9, 30));
  const cards = (stage: string): Array<number | undefined> =>
    snapshot.tasks.filter((task) => task.stage === stage).sort(byUrgency).map((task) => task.cardId);

  it('põe o urgente antes do normal, depois o prazo mais próximo, depois o card mais antigo', () => {
    // 4521 e 4498 são urgentes (4521 tem data); depois 4540 (vence em 5 dias) e 5120 (vence em 8).
    expect(cards('doing')).toEqual([4521, 4498, 4540, 5120]);
    expect(cards('todo')).toEqual([5133, 4533]);
  });

  it('mantém as tarefas sem card numa ordem estável, depois das que têm card', () => {
    const [first] = snapshot.tasks;
    const local = (id: string) => ({ ...first!, id, cardId: undefined, priority: 2 as const, dueOn: undefined });
    const sorted = [local('t-b'), { ...first!, priority: 2 as const, dueOn: undefined }, local('t-a')].sort(byUrgency);
    expect(sorted.map((task) => task.id)).toEqual([first!.id, 't-a', 't-b']);
  });
});

describe('atalhos de teclado como as pessoas os leem', () => {
  const press = (key: string, modifiers: Partial<KeyPress> = {}): KeyPress => ({
    key,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    metaKey: false,
    ...modifiers,
  });

  it('reconhece o atalho escrito, seja a tecla maiúscula ou minúscula', () => {
    expect(matchesShortcut(press('n', { ctrlKey: true, altKey: true }), 'Ctrl + Alt + N')).toBe(true);
    expect(matchesShortcut(press('N', { ctrlKey: true, altKey: true }), 'ctrl+alt+n')).toBe(true);
    expect(matchesShortcut(press(' ', { ctrlKey: true, shiftKey: true }), 'Ctrl + Shift + Espaço')).toBe(true);
  });

  it('exige exatamente os modificadores escritos', () => {
    expect(matchesShortcut(press('n', { ctrlKey: true }), 'Ctrl + Alt + N')).toBe(false);
    expect(matchesShortcut(press('n', { ctrlKey: true, altKey: true, shiftKey: true }), 'Ctrl + Alt + N')).toBe(false);
    expect(matchesShortcut(press('m', { ctrlKey: true, altKey: true }), 'Ctrl + Alt + N')).toBe(false);
  });

  it('nunca reconhece um atalho sem tecla', () => {
    expect(matchesShortcut(press('Control', { ctrlKey: true }), 'Ctrl')).toBe(false);
    expect(matchesShortcut(press('n'), '')).toBe(false);
  });

  it('escreve o atalho que um toque de teclas forma, pronto para ser registrado', () => {
    expect(shortcutFromPress(press('m', { ctrlKey: true, altKey: true }))).toBe('Ctrl + Alt + M');
    expect(shortcutFromPress(press('7', { altKey: true, shiftKey: true }))).toBe('Alt + Shift + 7');
    expect(shortcutFromPress(press('F9', { ctrlKey: true }))).toBe('Ctrl + F9');
    // O que ele escreve é o que reconhece o mesmo toque depois, e o que o sistema aceita.
    const written = shortcutFromPress(press('m', { ctrlKey: true, altKey: true }))!;
    expect(matchesShortcut(press('m', { ctrlKey: true, altKey: true }), written)).toBe(true);
    expect(toAccelerator(written)).toBe('Control+Alt+M');
  });

  it('não aceita uma tecla sozinha, nem teclas que só ficam apertadas', () => {
    expect(shortcutFromPress(press('m'))).toBeNull();
    expect(shortcutFromPress(press('M', { shiftKey: true }))).toBeNull();
    expect(shortcutFromPress(press('Control', { ctrlKey: true }))).toBeNull();
    expect(shortcutFromPress(press('ç', { ctrlKey: true, altKey: true }))).toBeNull();
    expect(shortcutFromPress(press('Enter', { ctrlKey: true }))).toBeNull();
  });
});
