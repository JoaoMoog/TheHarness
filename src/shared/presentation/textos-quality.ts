import type { DoneCheck } from '../domain/quality/model';
import type { DoneRow } from '../domain/quality/done';
import type { ReviewTier, TierReason } from '../domain/quality/size';
import type { WorkKind } from '../domain/ai/model';

/**
 * As palavras da qualidade antes da homologação (`t.quality`): a aba
 * Qualidade da tarefa, a lista de pronto, os testes dos critérios, quem é
 * afetado, o tamanho do PR e a revisão pelo risco.
 */

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);
const n = (value: number): string => value.toLocaleString('pt-BR');

export const qualityTexts = {
  tab: 'Qualidade',
  tabMissing: (count: number) => plural(count, '1 item falta para homologação', `${count} itens faltam para homologação`),
  intro: 'O que é conferido antes de a tarefa ir para a homologação: o Maestro marca sozinho o que dá; o resto, você.',

  done: {
    title: 'Pronto para homologação?',
    kind: { bug: 'bug', feature: 'feature', other: 'ajuste' } satisfies Record<WorkKind, string>,
    listFor: (kind: string) => `A lista de pronto de ${kind}`,
    ready: 'Tudo pronto: pode ir para a homologação.',
    missing: (count: number) => plural(count, 'Falta 1 item.', `Faltam ${count} itens.`),
    blocks: 'A subida para homologação espera a lista fechar.',
    warns: 'A lista só avisa: dá para subir com itens faltando.',
    off: 'A lista de pronto está desligada em Ajustes.',
    edit: 'Mudar a lista',
    auto: 'O Maestro confere',
    manual: 'Você marca',
    tick: (label: string) => `Marcar como feito: ${label}`,
    untick: (label: string) => `Desmarcar: ${label}`,
    na: 'Não se aplica',
    state: { ok: 'Feito', missing: 'Falta', todo: 'Falta marcar', na: 'Não se aplica' } satisfies Record<DoneRow['state'], string>,
    why: {
      'not-measured': 'Ainda não medido: use "Conferir a mudança".',
      'tests-failed': 'Algum teste falhou na última revisão.',
      'tests-not-run': 'Os testes ainda não rodaram: peça a revisão antes do PR.',
      'review-old': 'A branch mudou depois da revisão: peça de novo.',
      big: 'O PR passou do limite de linhas.',
      'no-rollback': 'A mudança mexe no banco e não achei um script de volta.',
      'not-written': 'Ainda não feito.',
      'not-checked': 'Olhe a lista de quem pode ser afetado e marque "Conferi".',
    } satisfies Record<NonNullable<DoneRow['why']>, string>,
    rollbackTick: 'Tenho o script de volta',
    check: {
      'tests-passed': 'Os testes da última revisão passaram',
      'review-approved': 'A revisão antes do PR aprovou',
      'acceptance-tests': 'Os critérios viraram testes e estão na branch',
      'test-plan': 'O roteiro de teste está pronto',
      'impact-checked': 'A lista de quem pode ser afetado foi conferida',
      'small-change': 'O PR está abaixo do limite de linhas',
      'rollback-script': 'Há script de volta quando muda o banco',
      manual: 'Você marca na tarefa',
    } satisfies Record<DoneCheck, string>,
  },

  acceptance: {
    title: 'Critérios viram testes',
    hint: 'Cada critério de aceite vira um cenário (dado que, quando, então) e um teste automático que ainda falha. Quem programa faz até ele passar.',
    noCriteria: 'O card não tem critérios de aceite. Sem eles, não há o que virar teste.',
    write: 'Escrever os testes',
    again: 'Escrever de novo',
    stop: 'Parar',
    reading: 'Lendo o código e os critérios…',
    scenarios: (count: number) => plural(count, '1 cenário', `${count} cenários`),
    files: (count: number) => plural(count, '1 arquivo de teste', `${count} arquivos de teste`),
    byRules: 'Escritos a partir das frases dos critérios, sem ler o código: complete os detalhes. Para os testes automáticos, a IA precisa poder ler o código deste sistema.',
    framework: (name: string) => `No estilo de ${name}`,
    place: 'Criar os arquivos na branch',
    placeHint: 'Os arquivos são criados na branch da tarefa, sem commit. Um arquivo que já existe fica como está.',
    placed: (written: number, kept: number) =>
      [written > 0 ? plural(written, '1 arquivo criado', `${written} arquivos criados`) : '', kept > 0 ? plural(kept, '1 já existia e ficou como estava', `${kept} já existiam e ficaram como estavam`) : '']
        .filter(Boolean)
        .join('; ') + '.',
    notOpen: (repositories: string[]) => `Abra a branch da tarefa em ${repositories.join(', ')} e tente de novo.`,
    copy: 'Copiar os cenários',
    copied: 'Cenários copiados.',
    showFile: (path: string) => `Ver ${path}`,
    given: 'Dado que',
    when: 'Quando',
    then: 'Então',
    feature: 'Funcionalidade:',
    scenario: 'Cenário',
    rulesGiven: 'o sistema está como o card descreve',
    rulesWhen: (criterion: string) => `a pessoa faz o que o critério pede ("${criterion.length > 60 ? `${criterion.slice(0, 57)}…` : criterion}")`,
    failed: 'Não deu para escrever os testes. Tente de novo.',
    stopped: 'Parado.',
    history: {
      written: (count: number, files: number) => `Os critérios viraram ${plural(count, '1 cenário', `${count} cenários`)}${files > 0 ? ` e ${plural(files, '1 teste automático', `${files} testes automáticos`)}` : ''}.`,
      placed: (count: number) => `${plural(count, '1 arquivo de teste dos critérios foi criado', `${count} arquivos de teste dos critérios foram criados`)} na branch, sem commit.`,
      failed: 'Os testes dos critérios não saíram.',
    },
    toast: { started: 'A IA está escrevendo os testes dos critérios.', placed: 'Arquivos criados na branch.' },
  },

  impact: {
    title: 'Quem pode ser afetado',
    hint: 'O que a branch muda, procurado no código dos outros repositórios deste computador e no Cérebro. É o lado que ninguém lembra de testar.',
    check: 'Conferir a mudança',
    again: 'Conferir de novo',
    checking: 'Procurando…',
    none: 'Nada fora da mudança usa o que ela mexe, pelo que dá para ver aqui.',
    searched: (terms: string[]) => `Procurei: ${terms.join(', ')}`,
    outside: 'Fora desta tarefa',
    inside: 'Num repositório da tarefa',
    fromBrain: 'Do Cérebro',
    code: (term: string, path: string) => `Usa ${term} em ${path}`,
    seen: 'Conferi a lista',
    seenAt: 'Conferida',
    undoSeen: 'Desmarcar',
    unmeasured: (repositories: string[]) => `Sem clone neste computador, não olhei: ${repositories.join(', ')}.`,
    notYet: 'Ainda não conferido. A revisão antes do PR confere sozinha; ou use o botão.',
    noBranch: 'A tarefa ainda não tem branch com mudanças.',
    count: (count: number) => plural(count, '1 lugar', `${count} lugares`),
    page: (from: number, to: number, total: number) => `${from}–${to} de ${total}`,
    toPlan: 'A lista vai junto para o roteiro de teste e para o texto do PR.',
  },

  size: {
    title: 'Tamanho da mudança e revisão',
    lines: (lines: number, files: number) => `${plural(lines, '1 linha', `${n(lines)} linhas`)} em ${plural(files, '1 arquivo', `${n(files)} arquivos`)}`,
    limit: (limit: number) => `Limite: ${n(limit)} linhas`,
    ok: 'Num tamanho bom de revisar no mesmo dia.',
    big: (lines: number, limit: number) => `PR grande: ${n(lines)} linhas, acima de ${n(limit)}. PR grande espera mais e passa com defeito; dividir ajuda.`,
    biggest: 'Os arquivos que mais mudam',
    split: 'Como dividir?',
    splitAgain: 'Sugerir de novo',
    splitting: 'Pensando em como dividir…',
    splitTitle: 'Uma divisão possível',
    splitByRules: 'Sem a IA: uma parte por pasta. Ajuste como fizer sentido.',
    splitPart: (folder: string) => `Só o que muda em ${folder}`,
    splitRest: 'O restante',
    splitWhy: (lines: number) => plural(lines, '1 linha', `${n(lines)} linhas`),
    files: (count: number) => plural(count, '1 arquivo', `${count} arquivos`),
    notMeasured: 'Ainda não medido.',
    score: (score: number) => `Nota de risco ${score} de 100`,
    measuredAt: 'Medido',
  },

  tier: {
    title: 'Revisão pelo risco',
    name: { light: 'Revisão leve', normal: 'Revisão normal', double: 'Duas pessoas' } satisfies Record<ReviewTier, string>,
    what: {
      light: 'A revisão da IA e um ok rápido de uma pessoa bastam.',
      normal: 'As regras do repositório decidem quem revisa.',
      double: 'O PR pede duas pessoas obrigatórias, além da revisão da IA.',
    } satisfies Record<ReviewTier, string>,
    reason: {
      'low-risk': 'risco baixo',
      'tests-green': 'testes verdes',
      'text-or-config': 'só texto ou configuração',
      'high-risk': 'risco alto',
      sensitive: 'mexe no banco ou em segurança/dinheiro',
      big: 'PR grande',
      'medium-risk': 'risco médio',
      'tests-not-green': 'testes ainda não verdes',
    } satisfies Record<TierReason, string>,
    because: (reasons: string[]) => (reasons.length > 0 ? `Porque: ${reasons.join(', ')}.` : ''),
    off: 'Desligada em Ajustes: as regras do repositório decidem.',
    rules: (low: number, high: number) => `Risco baixo abaixo de ${low}; duas pessoas de ${high} para cima.`,
  },

  /** No texto do pull request para desenvolvimento. */
  pr: {
    impactTitle: 'Quem pode ser afetado',
    bigTitle: 'PR grande',
    big: (lines: number, limit: number) => `Este PR muda ${n(lines)} linhas (o limite do time é ${n(limit)}). Vale revisar por partes.`,
    tierTitle: 'Revisão pelo risco',
    tier: (name: string, what: string, reasons: string) => `${name}: ${what} ${reasons}`.trim(),
    acceptanceTitle: 'Critérios de aceite em teste',
    acceptance: (files: string[]) => `Testes dos critérios: ${files.join(', ')}.`,
  },

  /** Na janela de subir. */
  promote: {
    doneMissing: (items: string[]) => `Falta para homologação: ${items.join('; ')}.`,
    doneMissingWarn: (items: string[]) => `A lista de pronto avisa que falta: ${items.join('; ')}.`,
    doneOk: 'A lista de pronto está completa.',
    autoHeld: (items: string[]) => `O build de Desenvolvimento passou, mas a homologação automática esperou a lista de pronto. Falta: ${items.join('; ')}.`,
    bigWarning: (lines: number, limit: number) => `PR grande: ${n(lines)} linhas (limite ${n(limit)}). Veja como dividir na aba Agentes e qualidade da tarefa.`,
    tier: (name: string, what: string) => `${name}. ${what}`,
  },

  /** Os testes do que mudou, na revisão antes do PR. */
  quick: {
    title: 'Testes do que mudou',
    full: 'Suíte inteira',
    passed: (seconds?: number) => (seconds !== undefined ? `passaram em ${duration(seconds)}` : 'passaram'),
    failed: (seconds?: number) => (seconds !== undefined ? `falharam em ${duration(seconds)}` : 'falharam'),
    notRelated: 'nenhum teste ligado ao que mudou',
    targets: (count: number) => plural(count, '1 alvo', `${count} alvos`),
    runningQuick: 'Rodando os testes do que mudou…',
    runningFull: 'Testes do que mudou prontos. Rodando a suíte inteira…',
    runningAi: 'Testes prontos. A IA está lendo a mudança…',
  },

  settings: {
    title: 'O que é pronto',
    hint: 'Para cada tipo de card, o que precisa estar feito antes da homologação. Um item que o Maestro confere sozinho ganha a etiqueta dele; os outros, você marca na tarefa.',
    kinds: { bug: 'Bug', feature: 'Feature', other: 'Ajuste e outros' } satisfies Record<WorkKind, string>,
    add: 'Acrescentar item',
    newItem: 'Novo item',
    label: 'O que precisa estar feito',
    checkLabel: 'Quem confere',
    remove: (label: string) => `Tirar: ${label}`,
    up: (label: string) => `Subir: ${label}`,
    down: (label: string) => `Descer: ${label}`,
    reset: 'Voltar à lista de fábrica',
    saved: 'Lista salva.',
    restored: 'A lista voltou à de fábrica.',
    empty: 'Sem itens: nada é conferido para este tipo.',
    custom: 'mudada por você',
    factoryCount: (count: number) => plural(count, 'A de fábrica tem 1 item', `A de fábrica tem ${count} itens`),
  },

  help: {
    title: 'Qualidade antes da homologação',
    body: 'A aba Agentes e qualidade da tarefa junta o que garante que a homologação recebe trabalho completo: a lista de pronto do tipo do card, os critérios de aceite em testes, quem pode ser afetado pela mudança, o tamanho do PR e quanta revisão o risco pede. As regras ficam em Ajustes › Geral.',
  },
};

function duration(seconds: number): string {
  if (seconds < 60) return plural(Math.max(1, Math.round(seconds)), '1 segundo', `${Math.max(1, Math.round(seconds))} segundos`);
  const minutes = Math.round(seconds / 60);
  return plural(minutes, '1 minuto', `${minutes} minutos`);
}
