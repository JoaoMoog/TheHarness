import type { PrEnvStatus, PrEnvStop } from '../domain/delivery/pr-environments';

/**
 * As palavras do ambiente de teste por PR (`t.prEnv`). O custo é sempre uma
 * estimativa (horas ligado × custo por hora informado) e a tela diz isso.
 */

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);
const usd = (value: number): string => `US$ ${value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const hours = (value: number): string => {
  if (value < 1) return `${Math.max(1, Math.round(value * 60))} min`;
  const whole = Math.floor(value);
  const minutes = Math.round((value - whole) * 60);
  return minutes > 0 ? `${whole} h ${minutes} min` : `${whole} h`;
};

export const prEnvTexts = {
  title: 'Ambientes de teste por PR',
  intro: 'Um ambiente temporário para testar um PR antes de juntar. Quem cria e apaga é a pipeline do seu time; o Maestro liga, mostra quanto está custando e desliga sozinho o que não está em uso.',
  usd,
  hours,
  month: 'Neste mês',
  spent: (value: number, cap: number) => `${usd(value)} de ${usd(cap)}`,
  projection: (value: number) => `Deve fechar o mês em ${usd(value)} se nada mais for ligado.`,
  estimateNote: 'Estimativa: horas ligado × o custo por hora que vocês informaram. O valor de verdade é o da conta da AWS.',
  capReached: 'O teto do mês foi atingido: nada novo liga e o que estava ligado desliga. Aumente o teto em Configurar, se precisar.',
  configure: 'Configurar',
  notConfigured: 'Nenhum repositório tem ambiente por PR ainda. Configure qual pipeline cria e apaga o ambiente e quanto ele custa por hora.',
  notConfiguredTitle: 'Para começar',
  live: 'Ligados agora',
  noneLive: 'Nenhum ambiente ligado. Nada custando agora.',
  liveCount: (count: number) => plural(count, '1 ligado', `${count} ligados`),
  candidates: 'Pode ligar',
  noCandidates: 'Nenhuma tarefa em andamento ou PR para revisar nos repositórios configurados.',
  history: 'Desligados neste mês',
  noHistory: 'Nenhum ambiente desligado neste mês.',
  start: 'Ligar ambiente',
  startHint: (estimate: number) => `≈ ${usd(estimate)} até desligar sozinho`,
  started: (name: string) => `Ligando o ambiente ${name}. Leva alguns minutos.`,
  stop: 'Desligar',
  stopAgain: 'Desligar de novo',
  stopped: (name: string) => `Desligando o ambiente ${name}.`,
  keep: 'Ainda estou usando',
  kept: 'Certo: o relógio de falta de uso recomeçou.',
  open: 'Abrir ambiente',
  run: 'Ver na pipeline',
  pr: (id: number) => `PR ${id}`,
  author: (name: string) => `de ${name}`,
  on: (time: string) => `Ligado há ${time}`,
  cost: (value: number) => `${usd(value)} até agora`,
  totalCost: (value: number, time: string) => `${usd(value)} (${time} ligado)`,
  autoStop: (time: string) => `Desliga sozinho às ${time}`,
  status: {
    creating: 'Ligando',
    up: 'Ligado',
    stopping: 'Desligando',
    down: 'Desligado',
    failed: 'Falhou',
  } as Record<PrEnvStatus, string>,
  reason: {
    manual: 'Desligado por você',
    idle: 'Desligou sozinho: ninguém usando',
    max: 'Desligou sozinho: tempo máximo',
    closed: 'Desligou sozinho: o PR fechou',
    'end-of-day': 'Desligou sozinho: fim do dia',
    cap: 'Desligou sozinho: teto do mês',
  } as Record<PrEnvStop, string>,
  refused: {
    cap: 'Ligar este ambiente passaria do teto do mês. Desligue outro ou aumente o teto em Configurar.',
    already: 'Esta branch já tem um ambiente ligado.',
    'not-configured': 'Este repositório ainda não tem pipeline de ambiente. Configure primeiro.',
    refused: 'O Azure não rodou a pipeline.',
  } as Record<string, string>,
  offline: 'Não deu para falar com o Azure DevOps agora.',
  createFailed: 'A pipeline falhou ao criar o ambiente. O Maestro mandou apagar o que tiver sobrado.',
  pipelineFailed: 'a pipeline de desligar falhou',
  stopFailed: (said: string) => `Não deu para desligar (${said}). O ambiente pode seguir ligado e custando: desligue de novo ou confira na AWS.`,
  dialog: {
    title: 'Ambiente de teste por PR',
    intro: 'Escolha, para cada repositório, a pipeline que cria e apaga o ambiente. Ela recebe três parâmetros: action (create ou destroy), name e branch. O modelo abaixo serve de ponto de partida.',
    repos: 'Repositórios',
    use: (name: string) => `Ambiente por PR no ${name}`,
    pipeline: 'Pipeline',
    noPipeline: 'Escolha a pipeline',
    hourly: 'Custo por hora (US$)',
    hourlyHint: 'Some o que a pipeline sobe: máquina, banco, balanceador. Ex.: um Fargate pequeno + RDS t4g.micro fica perto de US$ 0,10 a 0,30/h.',
    url: 'Endereço do ambiente',
    urlHint: 'Use {nome} onde entra o nome do ambiente (pr-123).',
    rules: 'Quando desliga sozinho',
    idle: 'Sem uso por (horas)',
    max: 'Ligado no máximo por (horas)',
    endOfDay: 'No fim do dia, às',
    endOfDayNever: 'Não desligar no fim do dia',
    cap: 'Teto do mês (US$)',
    capHint: 'Com o teto atingido, nada novo liga e o que está ligado desliga.',
    template: 'Modelo da pipeline (YAML)',
    copy: 'Copiar modelo',
    copied: 'Modelo copiado.',
    save: 'Guardar',
    saved: 'Ambiente por PR guardado.',
    noRepos: 'Nenhum repositório escolhido nos sistemas ainda.',
  },
};
