import { describe, expect, it } from 'vitest';
import { PLACES, hashFor, isSameTab, parseHash, placeOf } from '../../src/shared/contracts/routes';
import type { Route } from '../../src/shared/contracts/routes';
import {
  COMPLETE_LAYOUT,
  DEFAULT_LAYOUT,
  ROOM_BLOCKS,
  hiddenCount,
  moveBlock,
  normalizeLayout,
  canCollapse,
  setMode,
  toggleBlock,
  visibleBlocks,
} from '../../src/shared/domain/control/layout';
import { QUESTION_GROUPS, QUESTION_VARIABLES, answersOf, checkAnswer, currentAnswer } from '../../src/shared/domain/settings/questions';
import { VARIABLES, variablesOf } from '../../src/shared/domain/connections/variables';
import { t } from '../../src/shared/presentation/textos';

describe('o menu com 5 lugares', () => {
  it('tem cinco lugares: Dashboard, Tarefas (0.77.0), Entregas, Inteligência e Ajustes (a Hoje saiu)', () => {
    expect(PLACES.map((place) => t.nav.place[place.id])).toEqual(['Dashboard', 'Tarefas', 'Gestão de release', 'Pipelines', 'Inteligência', 'Ajustes']);
  });

  it('cada tela fica num lugar: a tarefa em Tarefas, as Conexões em Ajustes', () => {
    const cases: Array<[Route, string]> = [
      [{ screen: 'control' }, 'room'],
      [{ screen: 'task', ref: '4521' }, 'tasks'],
      [{ screen: 'tasks' }, 'tasks'],
      [{ screen: 'promotions' }, 'schedule'],
      [{ screen: 'environments' }, 'schedule'],
      [{ screen: 'pipelines', pipelineId: 'p1' }, 'delivery'],
      [{ screen: 'agents' }, 'intelligence'],
      [{ screen: 'brain' }, 'intelligence'],
      [{ screen: 'settings' }, 'settings'],
      [{ screen: 'settings', part: 'advanced' }, 'settings'],
      [{ screen: 'connections' }, 'settings'],
    ];
    for (const [route, place] of cases) expect(placeOf(route)).toBe(place);
  });

  it('os links antigos continuam chegando na mesma tela', () => {
    expect(parseHash('#hoje')).toEqual({ screen: 'control' });
    expect(parseHash('#visao-geral')).toEqual({ screen: 'control' });
    expect(parseHash('#subidas')).toEqual({ screen: 'promotions' });
    expect(parseHash('#ambientes')).toEqual({ screen: 'environments' });
    expect(parseHash('#pipeline-42')).toEqual({ screen: 'pipelines', pipelineId: '42' });
    expect(parseHash('#agentes')).toEqual({ screen: 'agents' });
    expect(parseHash('#cerebro')).toEqual({ screen: 'brain' });
    expect(parseHash('#conexoes')).toEqual({ screen: 'connections' });
    expect(parseHash('#ajustes')).toEqual({ screen: 'settings' });
    expect(parseHash('#tarefa-4521')).toEqual({ screen: 'task', ref: '4521' });
  });

  it('os nomes dos lugares também são endereços', () => {
    // "Trabalho" saiu do menu junto com a Hoje: o endereço antigo leva à Sala.
    expect(parseHash('#trabalho')).toEqual({ screen: 'control' });
    expect(parseHash('#entregas')).toEqual({ screen: 'promotions' });
    expect(parseHash('#inteligencia')).toEqual({ screen: 'agents' });
  });

  it('o Avançado dos Ajustes tem endereço próprio, ida e volta', () => {
    const advanced: Route = { screen: 'settings', part: 'advanced' };
    expect(hashFor(advanced)).toBe('#ajustes-avancado');
    expect(parseHash('#ajustes-avancado')).toEqual(advanced);
    expect(hashFor({ screen: 'settings' })).toBe('#ajustes');
  });

  it('a aba aberta: Geral e Avançado são abas diferentes da mesma tela', () => {
    expect(isSameTab({ screen: 'settings' }, { screen: 'settings' })).toBe(true);
    expect(isSameTab({ screen: 'settings' }, { screen: 'settings', part: 'advanced' })).toBe(false);
    expect(isSameTab({ screen: 'pipelines' }, { screen: 'pipelines', pipelineId: 'x' })).toBe(true);
  });
});

describe('Ajustes em perguntas', () => {
  it('toda pergunta tem texto, explicação e um nome para cada resposta', () => {
    for (const group of QUESTION_GROUPS) {
      expect(t.questions.group[group.id]).toBeTruthy();
      for (const question of group.questions) {
        expect(t.questions.ask[question.variable], question.variable).toMatch(/\?$/);
        expect(t.questions.why[question.variable], question.variable).toBeTruthy();
        if (question.kind === 'choice') {
          expect(question.answers.length).toBeGreaterThan(1);
          for (const answer of question.answers) expect(t.questions.answer[question.variable]?.[answer], `${question.variable}=${answer}`).toBeTruthy();
        }
      }
    }
  });

  it('só vira pergunta o que existe no Avançado e não é segredo', () => {
    for (const name of QUESTION_VARIABLES) {
      const def = VARIABLES.find((each) => each.name === name);
      expect(def, name).toBeDefined();
      expect(def?.secret).toBe(false);
    }
  });

  it('a resposta de agora é o padrão até alguém mudar', () => {
    const fresh = variablesOf({}, new Set());
    expect(currentAnswer(fresh, 'REVISAO_IA')).toEqual({ value: 'bloquear', changed: false });
    const changed = variablesOf({ REVISAO_IA: { value: 'avisar', source: 'you' } }, new Set());
    expect(currentAnswer(changed, 'REVISAO_IA')).toEqual({ value: 'avisar', changed: true });
  });

  it('marca a resposta padrão', () => {
    const question = QUESTION_GROUPS.flatMap((group) => group.questions).find((each) => each.variable === 'TEAMS_CARD');
    if (question?.kind !== 'choice') throw new Error('TEAMS_CARD devia ser escolha');
    expect(answersOf(question)).toEqual([
      { value: 'propor', isDefault: true },
      { value: 'fazer', isDefault: false },
    ]);
  });

  it('confere os números pelo que a pergunta aceita', () => {
    // Um orçamento só (0.36.0): os limites em créditos saíram das perguntas e ficam em Avançado.
    const all = QUESTION_GROUPS.flatMap((group) => group.questions);
    expect(all.some((each) => each.variable === 'COPILOT_LIMITE_DIA' || each.variable === 'COPILOT_LIMITE_CREDITOS')).toBe(false);
    const budget = all.find((each) => each.variable === 'IA_ORCAMENTO_MES')!;
    expect(checkAnswer(budget, '150')).toEqual({ value: '150' });
    expect(checkAnswer(budget, '-1')).toEqual({ problem: 'not-a-number' });
    expect(checkAnswer(budget, '1,5')).toEqual({ problem: 'not-a-number' });
    expect(checkAnswer(budget, '')).toEqual({ problem: 'empty' });
    const window = QUESTION_GROUPS.flatMap((group) => group.questions).find((each) => each.variable === 'SAUDE_JANELA_MINUTOS')!;
    expect(checkAnswer(window, '0')).toEqual({ value: '0' });
  });

  it('uma escolha aceita só as respostas dela, sem ligar para maiúsculas', () => {
    const card = QUESTION_GROUPS.flatMap((group) => group.questions).find((each) => each.variable === 'TEAMS_CARD')!;
    expect(checkAnswer(card, 'PROPOR')).toEqual({ value: 'propor' });
    expect(checkAnswer(card, 'talvez')).toEqual({ problem: 'not-an-option' });
    expect(QUESTION_GROUPS.flatMap((group) => group.questions).some((each) => each.variable === 'POLLY_VOZ')).toBe(false);
  });

  it('explica o número na unidade dele', () => {
    expect(t.questions.unit.credits(100)).toMatch(/^100 créditos \(US\$\s?1,00\)$/);
    expect(t.questions.unit.minutes(0)).toBe('Desligado: não vigia');
    expect(t.questions.unit.minutes(90)).toBe('90 minutos');
    expect(t.questions.unit.minutes(120)).toBe('2 horas');
  });
});

describe('Dashboard do meu jeito', () => {
  it('a Completa mostra tudo; a Simples, só o que precisa de mim, as tarefas e os erros em produção (0.61.0)', () => {
    const all = ['top', 'side', 'main'].flatMap((column) => visibleBlocks(COMPLETE_LAYOUT, column as 'top'));
    expect(new Set(all)).toEqual(new Set(ROOM_BLOCKS));
    const simple = setMode(COMPLETE_LAYOUT, 'simple');
    expect(visibleBlocks(simple, 'top')).toEqual(['incidents', 'needsMe']);
    // Na 0.115.0 o time entrou no Simples, uma linha por pessoa; Minhas tarefas saiu da Sala.
    expect(visibleBlocks(simple, 'side')).toEqual(['team']);
    expect(visibleBlocks(simple, 'main')).toEqual([]);
    expect(hiddenCount(simple)).toBe(ROOM_BLOCKS.length - 3);
  });

  it('esconder um bloco passa para "Do meu jeito", partindo do que se via', () => {
    const fromSimple = toggleBlock(setMode(COMPLETE_LAYOUT, 'simple'), 'awsCost', false);
    expect(fromSimple.mode).toBe('custom');
    // Na 0.115.0 a coluna da esquerda virou o painel dos ambientes, com o time embaixo.
    expect(visibleBlocks(fromSimple, 'side')).toEqual(['team']);
    expect(visibleBlocks(fromSimple, 'main')).toEqual([]);
    const shownAgain = toggleBlock(fromSimple, 'awsCost', true);
    expect(visibleBlocks(shownAgain, 'main')).toEqual(['awsCost']);
  });

  it('reordena dentro do lugar do bloco, e para nas pontas', () => {
    expect(moveBlock(COMPLETE_LAYOUT, 'team', -1)).toBe(COMPLETE_LAYOUT);
    expect(moveBlock(COMPLETE_LAYOUT, 'awsCost', 1)).toBe(COMPLETE_LAYOUT);
    // Na 0.119.0 os serviços no Datadog viraram indicador: a área principal tem um bloco só, o topo tem dois.
    const upOnce = moveBlock(COMPLETE_LAYOUT, 'needsMe', -1);
    expect(upOnce.mode).toBe('custom');
    expect(visibleBlocks(upOnce, 'top')).toEqual(['needsMe', 'incidents']);
    expect(visibleBlocks(upOnce, 'side')).toEqual(['team']);
  });

  it('voltar a "Do meu jeito" recupera o que foi escolhido', () => {
    const mine = toggleBlock(COMPLETE_LAYOUT, 'team', false);
    const back = setMode(setMode(mine, 'simple'), 'custom');
    expect(visibleBlocks(back, 'side')).toEqual([]);
    expect(visibleBlocks(back, 'main')).toEqual(['awsCost']);
  });

  it('Dashboard como painel (0.115.0): a esquerda é dos ambientes e do time, sem Minhas tarefas, e só os fixos não recolhem', () => {
    expect(visibleBlocks(COMPLETE_LAYOUT, 'side')).toEqual(['team']);
    // A Saúde por repositório saiu na 0.109.0.
    // Os serviços no Datadog viraram um indicador no alto na 0.119.0.
    expect(visibleBlocks(COMPLETE_LAYOUT, 'main')).toEqual(['awsCost']);
    expect(canCollapse('team')).toBe(false);
    expect(canCollapse('awsCost')).toBe(true);
    expect(canCollapse('needsMe')).toBe(false);
    expect(canCollapse('incidents')).toBe(false);
  });

  it('lê o que foi guardado sem perder blocos: os desconhecidos saem, os que faltam entram', () => {
    // 'feed', 'timeline' e 'stats' saíram da Sala na 0.64.0: um jeito guardado com eles só os perde.
    // A Saúde por repositório ('health') saiu na 0.109.0: some do mesmo jeito.
    // Minhas tarefas ('tasks') saiu na 0.115.0 e os Serviços no Datadog ('services') na 0.119.0: também somem.
    const read = normalizeLayout({ mode: 'custom', order: ['awsCost', 'nada', 'feed', 'tasks', 'awsCost', 'stats', 'health', 'services'], hidden: ['team', 'nada', 'timeline', 'health', 'tasks'] });
    expect(read.mode).toBe('custom');
    expect(read.order[0]).toBe('awsCost');
    expect(new Set(read.order)).toEqual(new Set(ROOM_BLOCKS));
    expect(read.order).toHaveLength(ROOM_BLOCKS.length);
    expect(read.hidden).toEqual(['team']);
    expect(normalizeLayout('lixo')).toEqual(DEFAULT_LAYOUT);
    expect(normalizeLayout({ mode: 'outro' }).mode).toBe('simple');
    // Quem chega agora começa no Simples.
    expect(DEFAULT_LAYOUT.mode).toBe('simple');
  });

  it('todo bloco tem nome na tela', () => {
    for (const block of ROOM_BLOCKS) expect(t.roomLayout.block[block]).toBeTruthy();
  });
});
