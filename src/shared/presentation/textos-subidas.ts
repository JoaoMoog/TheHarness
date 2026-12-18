import type { BoardColumn, GateId, GateState } from '../domain/delivery/release-board';
import type { RehearsalEnvironment, RehearsalStatus } from '../domain/delivery/rehearsal';
import type { DefectRun } from '../domain/quality/defects';
import type { ModelRole } from '../domain/ai/model';

/**
 * As palavras das subidas numa visão só (18/12, `t.subidas`): o quadro do
 * caminho até produção, o ensaio da junção, a fila de homologação, a nota dos
 * testes e os dois modelos de IA. Pouco texto na tela: o resto fica na dica.
 */

const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

const where: Record<RehearsalEnvironment, string> = { hml: 'homologação', prod: 'produção' };

export const subidasTexts = {
  board: {
    title: 'Subidas',
    hint: 'O caminho da homologação até produção, do time todo: o que está entrando, em teste, com de acordo, agendado e o que subiu. Os ícones de cada linha são as conferências.',
    open: 'Ver as subidas',
    calendar: 'Próximos dias',
    today: 'hoje',
    weekdays: ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'] as const,
    frozen: 'Produção fechada',
    nothingThisDay: 'Livre',
    events: {
      release: 'Subida',
      hotfix: 'Correção urgente',
      homolog: 'Entra em homologação',
      notice: 'Aviso do time',
    },
    columns: {
      queue: 'Entrando',
      testing: 'Testando',
      consent: 'De acordo',
      scheduled: 'Agendado',
      live: 'Em produção',
    } satisfies Record<BoardColumn, string>,
    columnHint: {
      queue: 'Indo para homologação: na fila, na revisão ou na pipeline.',
      testing: 'Em homologação, esperando o teste de quem pediu.',
      consent: 'Testada e aprovada: pronta para entrar numa Subida.',
      scheduled: 'Subidas marcadas para produção.',
      live: 'O que subiu nas últimas 24 horas.',
    } satisfies Record<BoardColumn, string>,
    empty: 'Nada',
    you: 'Você',
    tasks: (count: number) => plural(count, 'tarefa', 'tarefas'),
    stale: (days: number) => `Em homologação há mais de ${days} dias sem mudar: talvez esquecida.`,
    clash: (other: string, files: readonly string[]) => `Mexe nos mesmos arquivos que ${other}: ${files.join(', ')}.`,
    hotfix: 'Correção urgente',
    openTask: (title: string) => `Abrir ${title}`,
    more: (count: number) => `+${count}`,
    less: 'Mostrar menos',
    clashLegend: 'Mesmos arquivos de outra',
  },
  strip: {
    label: 'Subidas: o caminho até produção',
    testing: (count: number) => plural(count, 'testando', 'testando'),
    consent: (count: number) => plural(count, 'com de acordo', 'com de acordo'),
    next: (when: string, count: number) => `${when} · ${plural(count, 'tarefa', 'tarefas')}`,
    noNext: 'Nada agendado',
    clashes: (count: number) => plural(count, 'choque', 'choques'),
    noClash: 'Sem choques',
    tip: {
      testing: 'Em homologação agora (suas e do time)',
      consent: 'Prontas para uma Subida',
      next: 'A próxima Subida para produção',
      clashes: 'Mexem nos mesmos arquivos de outra que também está na homologação',
    },
  },
  gates: {
    names: {
      fresh: 'Em dia com produção',
      tests: 'Os testes pegam defeitos',
      rehearsal: 'Ensaio da junção',
      review: 'Revisão da IA',
      consent: 'De acordo de quem pediu',
    } satisfies Record<GateId, string>,
    states: {
      ok: 'ok',
      warn: 'atenção',
      fail: 'parou',
      run: 'rodando',
      none: 'ainda não',
    } satisfies Record<GateState, string>,
    line: (name: string, state: string) => `${name}: ${state}`,
  },
  rehearsal: {
    title: 'Ensaio da junção',
    titleProd: 'Ensaio da Subida',
    hint: 'Numa pasta à parte deste computador: a homologação de agora + a sua branch, depois o build e os testes. Nada vai para o servidor.',
    hintProd: 'Numa pasta à parte deste computador: produção + só as tarefas desta Subida, depois o build e os testes. Nada vai para o servidor.',
    run: 'Ensaiar',
    again: 'Ensaiar de novo',
    running: 'Ensaiando…',
    status: {
      running: 'Ensaiando',
      passed: 'Juntou e os testes passaram',
      failed: 'Juntou, mas os testes quebraram',
      conflict: 'Não junta: choque de código',
      'not-run': 'Não deu para ensaiar',
    } satisfies Record<RehearsalStatus, string>,
    conflicts: (branch: string, files: readonly string[]) => `${branch} choca em ${files.join(', ')}`,
    tests: (passed: number, failed: number) => (failed > 0 ? `${failed} ${failed === 1 ? 'teste quebrou' : 'testes quebraram'} de ${passed + failed}` : `${plural(passed, 'teste passou', 'testes passaram')}`),
    noTests: 'Juntou sem choque. Sem comando de testes no repositório, só a junção foi ensaiada.',
    noClone: 'O repositório não está clonado neste computador.',
    history: (environment: RehearsalEnvironment, status: RehearsalStatus) =>
      `Ensaio da ${environment === 'prod' ? 'Subida' : 'junção'} com ${where[environment]}: ${
        {
          running: 'começou',
          passed: 'juntou e os testes passaram',
          failed: 'os testes quebraram',
          conflict: 'choque de código',
          'not-run': 'não deu para ensaiar',
        }[status]
      }.`,
    failed: 'O ensaio não terminou. Tente de novo.',
  },
  defects: {
    title: 'Os testes pegam defeitos?',
    hint: 'O app planta pequenos defeitos nas linhas que a tarefa mudou (troca um > por >=, um true por false) e vê quantos os testes pegam. Tudo numa pasta à parte, nada vai para o servidor.',
    run: 'Conferir os testes',
    running: 'Conferindo…',
    score: (caught: number, planted: number) => `Pegaram ${caught} de ${planted}`,
    none: 'Ainda não conferido',
    reason: {
      'no-command': 'Sem comando de testes neste repositório (Sistemas › Comando de testes).',
      timeout: 'Os testes demoraram demais.',
      'no-lines': 'A tarefa não mudou linhas que dê para conferir.',
    } satisfies Record<NonNullable<DefectRun['reason']>, string>,
    escaped: (file: string, line: number) => `Passou sem ninguém ver: ${file}:${line}`,
    history: (planted: number, caught: number) => (planted === 0 ? 'Conferência dos testes: nenhuma linha para conferir.' : `Conferência dos testes: pegaram ${caught} de ${planted} defeitos plantados.`),
    askTests: 'Pedir mais testes à IA',
  },
  queue: {
    title: 'Fila da homologação',
    hint: 'Um por vez em cada repositório: quem está na frente entra primeiro, depois o ensaio da junção, e só então o PR abre.',
    join: 'Entrar na fila',
    joinHint: 'Sobe sozinha na sua vez, depois do ensaio. Conflito ou teste quebrado devolve para você, sem abrir nada.',
    empty: 'Ninguém na frente.',
    ahead: (count: number) => (count === 1 ? '1 na frente' : `${count} na frente`),
    queued: 'Na fila',
    stopped: (status: RehearsalStatus) => (status === 'conflict' ? 'Saiu da fila: o ensaio achou choque de código com a homologação.' : 'Saiu da fila: os testes quebraram no ensaio da junção.'),
    joined: 'Entrou na fila da homologação.',
    history: {
      joined: 'Entrou na fila da homologação.',
      turn: 'Chegou a vez na fila e o ensaio passou: subindo para homologação.',
      stopped: (status: RehearsalStatus) => (status === 'conflict' ? 'Saiu da fila da homologação: choque de código no ensaio.' : 'Saiu da fila da homologação: os testes quebraram no ensaio.'),
    },
  },
  together: {
    title: 'Testadas juntas',
    hint: 'Estas tarefas passaram no teste junto com outras que mexem nos mesmos arquivos e não vão subir agora. Sozinhas, podem se comportar diferente.',
    line: (title: string, other: string, owner: string | undefined, files: readonly string[]) => `${title} foi testada junto com ${other}${owner ? ` (${owner})` : ''}, que fica: ${files.join(', ')}`,
  },
  roles: {
    title: 'Dois modelos',
    intro: 'Um para quem escreve código e um para o resto. Os agentes seguem estes dois, a não ser que você escolha um nível no agente.',
    names: { code: 'Para código', general: 'Para o resto' } satisfies Record<ModelRole, string>,
    hint: {
      code: 'Programar, corrigir, revisar o código e a AWS.',
      general: 'Ler cards, resumir, escrever, explicar e conferir.',
    } satisfies Record<ModelRole, string>,
    factory: (name: string) => `De fábrica (${name})`,
    saved: 'Modelos guardados.',
  },
};
