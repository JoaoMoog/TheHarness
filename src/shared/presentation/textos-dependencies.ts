import type { VulnerabilitySeverity } from '../domain/model';

/**
 * As palavras das dependências velhas ou com falha (`t.dependencies`). Mesmas
 * regras da casa: frases curtas, botões dizem o que acontece.
 */

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);

export const dependencyTexts = {
  title: 'Bibliotecas e falhas de segurança',
  intro: 'Por projeto, as bibliotecas velhas ou com falha conhecida. Abra um projeto para ver os repositórios. O agente atualiza numa branch à parte e só leva ao pull request o que passou nos testes.',
  projects: {
    search: 'Procurar projeto ou repositório',
    show: 'Mostrar projetos',
    attention: 'Com problema',
    all: 'Todos',
    openAll: 'Abrir todos',
    closeAll: 'Recolher todos',
    repos: (count: number) => plural(count, '1 repositório', `${count} repositórios`),
    allGood: 'Em dia',
    notChecked: 'Ainda não conferido',
    problem: 'Não deu para conferir',
    noMatch: 'Nenhum projeto ou repositório com esse nome.',
    noProblems: (count: number) => plural(count, 'O projeto está em dia.', `Nenhum projeto com problema: os ${count} estão em dia.`),
    page: 'Projetos',
    checkProject: (name: string) => `Conferir agora: ${name}`,
  },
  check: 'Conferir agora',
  checking: 'Conferindo…',
  checkedAt: (when: string) => `Conferido ${when}`,
  never: 'Ainda não conferido.',
  notCloned: (repository: string) => `${repository} não está neste computador. Clone em Conexões para conferir.`,
  noManifests: 'Nenhum package.json, .csproj, requirements.txt ou go.mod encontrado.',
  allGood: 'Tudo em dia e sem falha conhecida.',
  failed: (said: string) => `Não deu para conferir: ${said}`,
  noSystems: 'Nenhum sistema com repositório neste computador ainda.',
  counts: {
    vulnerable: (count: number) => plural(count, '1 com falha', `${count} com falha`),
    outdated: (count: number) => plural(count, '1 desatualizada', `${count} desatualizadas`),
    ok: 'em dia',
  },
  severity: {
    critical: 'Falha crítica',
    high: 'Falha alta',
    medium: 'Falha média',
    low: 'Falha baixa',
    unknown: 'Falha conhecida',
  } satisfies Record<VulnerabilitySeverity, string>,
  behind: {
    major: 'Versão nova grande',
    minor: 'Desatualizada',
    patch: 'Correção disponível',
  },
  majorHint: 'Muda a versão principal: costuma quebrar. Só vai se você marcar.',
  columns: { name: 'Biblioteca', now: 'Em uso', to: 'Mais nova', what: 'Situação', pick: 'Atualizar' },
  pick: (name: string) => `Atualizar ${name}`,
  fixedIn: (version: string) => `corrigida na ${version}`,
  dev: 'só para desenvolver',
  filter: { label: 'Mostrar', attention: 'Pedem atenção', all: 'Todas' },
  search: 'Buscar biblioteca',
  noMatch: 'Nenhuma biblioteca com esse nome.',
  inPr: 'Já no pull request do agente',
  update: (count: number) => (count === 0 ? 'Nada para atualizar' : plural(count, 'Atualizar 1 com o agente', `Atualizar ${count} com o agente`)),
  updateHint: 'Com falha e desatualizadas já vêm marcadas. As de versão grande, só se você marcar.',
  needsAi: 'Precisa do Azure DevOps conectado para abrir o pull request.',
  running: 'Agente atualizando',
  progress: {
    preparing: 'Preparando uma branch à parte…',
    baseline: 'Rodando os testes antes de mudar…',
    trying: (name: string, to: string) => `Testando ${name} ${to}…`,
    sending: 'Enviando a branch e abrindo o pull request…',
  },
  result: {
    title: 'O que o agente fez',
    applied: (count: number) => plural(count, '1 atualização passou nos testes', `${count} atualizações passaram nos testes`),
    leftOut: (count: number) => plural(count, '1 ficou de fora porque quebrou', `${count} ficaram de fora porque quebraram`),
    none: 'Nenhuma atualização passou nos testes: nada foi enviado.',
    pr: (id: number) => `Pull request !${id}`,
    branch: (branch: string) => `Branch ${branch}`,
    testedWith: 'Testado com:',
    why: 'Por que ficou de fora',
  },
  problem: {
    'tests-fail-before': 'Os testes já falham sem mudar nada. Conserte os testes antes, senão não dá para saber o que a atualização quebra.',
    'no-tests': 'Não achei como rodar os testes deste repositório. Diga o comando dele em Conexões › Sistemas › Branches e testes por repositório.',
  } as Record<string, string>,
  pr: {
    title: (count: number) => plural(count, 'Atualiza 1 biblioteca', `Atualiza ${count} bibliotecas`),
    intro: 'O agente de dependências do Maestro atualizou estas bibliotecas, uma por vez, e rodou os testes depois de cada uma. Só entrou o que passou.',
    applied: 'Atualizadas:',
    line: (name: string, from: string, to: string, why?: string) => `- ${name}: ${from} → ${to}${why ? ` (${why})` : ''}`,
    leftOut: 'Ficaram de fora porque quebraram os testes:',
    tested: (command: string) => `Testes: \`${command}\``,
    footer: 'Revise o changelog das bibliotecas antes de aprovar.',
  },
  history: {
    updated: (repository: string, count: number) => `Agente de dependências: ${plural(count, '1 atualização', `${count} atualizações`)} em ${repository}.`,
  },
  vulnLink: 'Ver a falha',
  page: 'Bibliotecas',
};
