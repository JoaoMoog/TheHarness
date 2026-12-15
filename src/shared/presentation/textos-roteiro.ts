import type { RunbookWho, RunbookWords, StepState } from '../domain/delivery/runbook';

/**
 * As palavras do roteiro da Subida (15/12): a ordem e a hora de cada passo,
 * montado pelo agente e conferido pela pessoa; e a ponte da homologação no
 * grupo do Teams até a Subida sugerida.
 */

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
const fileName = (path: string): string => path.split('/').pop() ?? path;

const words: RunbookWords = {
  notice: { title: 'Avisar o time e quem pediu', detail: 'Que a Subida começa e o que muda. O texto está em "Copiar passo a passo".' },
  db: {
    title: (count) => `Subir o pacote N de banco (${plural(count, 'script', 'scripts')})`,
    detail: (scripts) => `${scripts.map((script) => fileName(script.slice(script.indexOf(':') + 1))).join(', ')}. O Maestro monta o pacote; você abre a N, acompanha e marca feito. Os agentes nunca rodam nada no banco.`,
  },
  sre: {
    title: (repository) => `Chamar o SRE para ${repository}`,
    detail: (paths) => `Mexe na infraestrutura: ${paths.slice(0, 3).map(fileName).join(', ')}${paths.length > 3 ? ` e mais ${paths.length - 3}` : ''}. Combine a hora e marque feito quando o SRE liberar.`,
  },
  deploy: {
    title: (repository) => `Subir ${repository}`,
    noPipeline: (repository) => `Subir ${repository} (publicar à mão)`,
    detail: ({ tasks, files, dependencies, infra, config }) =>
      [
        `${plural(tasks, 'tarefa', 'tarefas')}, ${plural(files, 'arquivo', 'arquivos')}`,
        dependencies ? 'bibliotecas mudam' : null,
        infra ? 'mexe na infraestrutura' : null,
        config ? 'muda configuração' : null,
      ]
        .filter(Boolean)
        .join(' · '),
  },
  check: {
    title: 'Conferir produção',
    detail: (minutes, premortem) => `${minutes} min olhando alarmes e erros${premortem ? ' e os sinais do pré-mortem' : ''}. Se piorar, o Maestro avisa e sugere voltar.`,
  },
  why: {
    infra: 'Infraestrutura primeiro: o resto depende dela.',
    backend: 'Quem serve os dados sobe antes de quem chama.',
    frontend: 'Telas por último: chamam o que já subiu.',
    other: 'Depois de quem serve os dados.',
    db: 'O banco muda antes do código que usa as colunas novas.',
    sre: 'A infraestrutura precisa estar pronta antes do código.',
    notice: 'Quem usa fica sabendo antes.',
    check: 'Fecha a Subida só depois de ver produção bem.',
  },
};

export const roteiroTexts = {
  runbook: {
    words,
    title: 'Passo a passo da subida',
    intro: 'A ordem e a hora de cada passo. O Maestro montou; confira, mude o que quiser e agende.',
    making: 'Montando o passo a passo pelo que sobe…',
    byAi: (model?: string) => (model ? `Montado pelo Copilot (${model.split('#')[0]}).` : 'Montado pelo Copilot.'),
    byRules: 'Montado pelas regras (sem a IA).',
    failed: 'Não deu para ler o que sobe; o passo a passo saiu só com as tarefas.',
    who: { maestro: 'Maestro', person: 'Você' } satisfies Record<RunbookWho, string>,
    whoHint: { maestro: 'O Maestro faz sozinho, na hora.', person: 'Você faz e marca feito; o Maestro espera.' } satisfies Record<RunbookWho, string>,
    minutes: (n: number) => `${n} min`,
    minutesLabel: (title: string) => `Minutos de "${title}"`,
    up: (title: string) => `Subir "${title}" na ordem`,
    down: (title: string) => `Descer "${title}" na ordem`,
    remove: (title: string) => `Tirar "${title}"`,
    together: 'junto com o de cima',
    togetherLabel: (title: string) => `"${title}" começa junto com o passo de cima`,
    add: 'Adicionar passo',
    addPlaceholder: 'Ex.: ligar a chave da funcionalidade nova',
    addButton: 'Adicionar',
    ends: (when: string) => `Termina por volta de ${when}`,
    staged: 'Com passos seus ou em horas diferentes, quem conduz é o app: deixe o Maestro aberto na hora.',
    allAtOnce: 'Tudo sobe de uma vez, na hora marcada.',
    copy: 'Copiar passo a passo',
    copied: 'Passo a passo copiado.',
    reset: 'Montar de novo',
    invalid: {
      size: 'Precisa de pelo menos um passo.',
      ids: 'Há passos repetidos.',
      minutes: 'Cada passo precisa de um nome e de 1 a 1.440 minutos.',
      'notice-first': 'O aviso fica no começo.',
      'check-last': 'A conferida de produção fica no fim.',
      'db-after-repo': 'O script de banco de um repositório vem antes dele.',
    } as Record<string, string>,
    state: { done: 'Feito', now: 'Agora', waiting: 'Esperando você', later: 'Depois', failed: 'Falhou' } satisfies Record<StepState, string>,
    markDone: 'Marcar feito',
    see: 'Ver passo a passo',
    undo: 'Desfazer',
    doneBy: (who: string, when: string) => (who ? `Feito por ${who}, ${when}` : `Feito ${when}`),
    edit: 'Mudar passo a passo',
    editTitle: 'Mudar o passo a passo da subida',
    save: 'Salvar passo a passo',
    saved: 'Passo a passo salvo.',
    marked: (title: string) => `"${title}" marcado como feito.`,
    none: 'Esta Subida foi agendada sem passo a passo: tudo sobe de uma vez.',
    progress: (done: number, total: number) => `${done} de ${total} passos feitos`,
    waitingYou: (title: string) => `A Subida espera você: ${title}`,
    waitingYouDetail: 'Marque feito no passo a passo para o Maestro seguir.',
    history: {
      done: (title: string, release: string) => `Passo a passo da ${release}: "${title}" feito.`,
      holding: (title: string) => `A Subida espera: ${title}.`,
      saved: (release: string) => `Passo a passo da ${release} mudado.`,
    },
    stoppedAfterFailure: (repository: string) => `A pipeline de ${repository} falhou: os próximos passos esperam.`,
  },
  /** O pacote de banco: H para homologação, N para produção. Os agentes só leem o banco; o Maestro monta o arquivo. */
  dbPackage: {
    letter: { hml: 'H', prod: 'N' } as const,
    title: (letter: string) => `Pacote ${letter} de banco`,
    download: (letter: string) => `Baixar pacote ${letter}`,
    copy: (letter: string) => `Copiar pacote ${letter}`,
    making: 'Montando o pacote pelo Git…',
    copied: (letter: string) => `Pacote ${letter} copiado.`,
    downloaded: (file: string) => `Pacote salvo como ${file}.`,
    none: 'Nenhum script de banco nesta entrega.',
    failed: 'Não deu para ler os scripts no Git deste computador.',
    scripts: (n: number) => plural(n, 'script', 'scripts'),
    cut: 'grande demais, veio cortado: pegue o arquivo inteiro do repositório',
    noRevert: 'sem volta',
    hint: {
      hml: 'Em dev você roda direto. Para homologação, abra a H com este pacote.',
      prod: 'Para produção, abra a N com este pacote. A volta de cada script vai junto, comentada.',
    } as const,
    file: {
      header: (letter: string, where: string, name: string) => `Pacote ${letter} de banco · ${where} · ${name}`,
      cards: 'Cards',
      made: (when: string) => `Montado pelo Maestro em ${when}. Confira antes de rodar. Rode na ordem abaixo.`,
      order: 'Ordem',
      script: (index: number, total: number, where: string) => `${index}/${total} · ${where}`,
      cut: 'ATENÇÃO: o script é maior que o Maestro lê; veio cortado. Pegue o arquivo inteiro do repositório.',
      revert: 'Volta (só se precisar desfazer). Tire os "-- " para rodar.',
      noRevert: 'Sem script de volta: escreva antes de rodar em produção.',
      where: { hml: 'homologação', prod: 'produção' } as const,
    },
  },
  /** A ponte do grupo de homologação até a Subida sugerida. */
  homologBridge: {
    approvedBy: (who: string) => `${who} aprovou no grupo de homologação`,
    approvedMany: (n: number) => `${n} aprovadas no grupo de homologação`,
    consentBy: (who: string) => `De acordo de ${who}`,
    consentMany: (n: number) => `${n} com de acordo`,
  },
} as const;
