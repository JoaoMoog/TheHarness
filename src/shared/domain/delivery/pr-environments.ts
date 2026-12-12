/**
 * Ambiente de teste por pull request: um ambiente temporário criado pela
 * pipeline do próprio time (o Maestro não cria nada na nuvem sozinho), com o
 * custo à vista e desligado sozinho quando não está em uso.
 *
 * O custo é uma estimativa: horas ligado × o custo por hora que a pessoa
 * informou para aquele repositório. O valor de verdade é o da conta da nuvem.
 */

/** Um repositório que pode ter ambiente por PR: a pipeline que cria e desliga, e quanto custa por hora. */
export interface PrEnvRepo {
  repositoryId: string;
  /** O id da pipeline no Maestro (a lista de Entregas › Pipelines). */
  pipelineId: string;
  /** Em dólares por hora, como a pessoa estimou (o que a pipeline sobe: máquina, banco, etc.). */
  hourlyCost: number;
  /** O endereço do ambiente, com {nome} no lugar do nome dele. Ex.: https://{nome}.teste.empresa.com */
  urlPattern?: string;
}

export interface PrEnvSettings {
  repos: PrEnvRepo[];
  /** Sem ninguém dizer "ainda estou usando" por tantas horas, desliga. */
  idleHours: number;
  /** Ligado no máximo por tantas horas, mesmo em uso. */
  maxHours: number;
  /** Desliga no fim do dia, a partir desta hora (0–23). Sem valor, não desliga por isso. */
  endOfDay?: number;
  /** O teto do mês, em dólares: com ele estourado, nada novo liga e o que está ligado desliga. */
  monthlyCap: number;
}

export const PR_ENV_DEFAULTS: Omit<PrEnvSettings, 'repos'> = { idleHours: 2, maxHours: 8, endOfDay: 19, monthlyCap: 50 };
/** Quantos ambientes (ligados ou não) ficam guardados para o custo do mês e o histórico. */
export const PR_ENV_KEEP = 60;

export type PrEnvStatus = 'creating' | 'up' | 'stopping' | 'down' | 'failed';
export type PrEnvStop = 'manual' | 'idle' | 'max' | 'closed' | 'end-of-day' | 'cap';

export interface PrEnvironment {
  id: string;
  repositoryId: string;
  branch: string;
  /** O nome do ambiente, que vai para a pipeline (pr-123 ou o nome da branch). */
  name: string;
  title: string;
  taskId?: string;
  pullRequestId?: number;
  status: PrEnvStatus;
  /** Quando a pipeline foi mandada criar: o custo conta daqui. */
  startedAt: string;
  upAt?: string;
  /** Quando a pipeline terminou de desligar: o custo para aqui. */
  stoppedAt?: string;
  /** A última vez que alguém disse que está usando (ou ligou). */
  usedAt: string;
  hourlyCost: number;
  runId?: number;
  runUrl?: string;
  stopRunId?: number;
  url?: string;
  stopReason?: PrEnvStop;
  /** O que deu errado, em palavras simples. Num desligar que falhou, o ambiente pode seguir ligado (e custando). */
  problem?: string;
  /** Falhou ao desligar: o custo segue contando até desligar de verdade. */
  stopFailed?: boolean;
}

/** Um PR (ou branch de tarefa) que pode ganhar ambiente. */
export interface PrEnvCandidate {
  key: string;
  repositoryId: string;
  repositoryName: string;
  branch: string;
  title: string;
  taskId?: string;
  pullRequestId?: number;
  /** Quem abriu, quando é de outra pessoa (um PR para revisar). */
  author?: string;
}

const HOUR = 3_600_000;
export const candidateKey = (repositoryId: string, branch: string): string => `${repositoryId}#${branch}`;
export const envKey = (env: Pick<PrEnvironment, 'repositoryId' | 'branch'>): string => candidateKey(env.repositoryId, env.branch);
export const isLive = (env: Pick<PrEnvironment, 'status' | 'stopFailed'>): boolean =>
  env.status === 'creating' || env.status === 'up' || env.status === 'stopping' || Boolean(env.stopFailed);

/** O nome do ambiente: curto, só letras minúsculas, números e hífen (serve de nome de recurso na nuvem). */
export function envName(branch: string, pullRequestId?: number): string {
  if (pullRequestId !== undefined) return `pr-${pullRequestId}`;
  const tail = branch.replace(/^refs\/heads\//, '').split('/').slice(-1)[0] ?? branch;
  const slug = tail
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 30)
    .replace(/-+$/, '');
  return `br-${slug || 'branch'}`;
}

/** O endereço do ambiente pelo modelo da pessoa ({nome} ou {name}). Sem modelo, sem endereço. */
export function envUrl(pattern: string | undefined, name: string): string | undefined {
  const clean = pattern?.trim();
  if (!clean || !/^https?:\/\//i.test(clean)) return undefined;
  return clean.replace(/\{(nome|name)\}/gi, name);
}

const ms = (iso: string | undefined): number => (iso ? Date.parse(iso) : Number.NaN);

/** Horas cobradas entre dois instantes (só a parte depois de `from`). */
function hoursBetween(start: number, end: number, from = Number.NEGATIVE_INFINITY): number {
  const begin = Math.max(start, from);
  return end > begin ? (end - begin) / HOUR : 0;
}

/** Até quando o ambiente conta: desligado conta até desligar; ligado (ou com desligar falho) conta até agora. */
const endOf = (env: PrEnvironment, now: number): number => (env.stoppedAt && !env.stopFailed ? ms(env.stoppedAt) : now);

/** Quanto este ambiente já custou, pela estimativa. */
export function costOf(env: PrEnvironment, now: string): number {
  return hoursBetween(ms(env.startedAt), endOf(env, ms(now))) * env.hourlyCost;
}

export function hoursOn(env: PrEnvironment, now: string): number {
  return hoursBetween(ms(env.startedAt), endOf(env, ms(now)));
}

const monthStart = (now: string): number => {
  const date = new Date(now);
  return new Date(date.getFullYear(), date.getMonth(), 1).getTime();
};

/** O que os ambientes custaram neste mês (só a parte deste mês de cada um). */
export function monthSpent(envs: readonly PrEnvironment[], now: string): number {
  const from = monthStart(now);
  const at = ms(now);
  return envs.reduce((sum, env) => sum + hoursBetween(ms(env.startedAt), endOf(env, at), from) * env.hourlyCost, 0);
}

/** Até quando um ambiente ligado fica, se ninguém fizer nada: o primeiro entre o máximo, o ocioso e o fim do dia. */
export function autoStopAt(env: PrEnvironment, settings: Omit<PrEnvSettings, 'repos'>): number {
  const limits = [ms(env.startedAt) + settings.maxHours * HOUR, ms(env.usedAt) + settings.idleHours * HOUR];
  if (settings.endOfDay !== undefined) {
    const day = new Date(env.usedAt);
    const end = new Date(day.getFullYear(), day.getMonth(), day.getDate(), settings.endOfDay).getTime();
    if (end > ms(env.usedAt)) limits.push(end);
  }
  return Math.min(...limits);
}

/** O que o mês deve fechar: o gasto até agora mais o que os ligados custam até desligarem sozinhos. */
export function monthProjection(envs: readonly PrEnvironment[], settings: Omit<PrEnvSettings, 'repos'>, now: string): number {
  const at = ms(now);
  const ahead = envs
    .filter((env) => env.status === 'creating' || env.status === 'up')
    .reduce((sum, env) => sum + hoursBetween(at, Math.max(at, autoStopAt(env, settings))) * env.hourlyCost, 0);
  return monthSpent(envs, now) + ahead;
}

/** Por que um ambiente ligado deve desligar agora; null se pode ficar. */
export function stopReasonOf(env: PrEnvironment, settings: Omit<PrEnvSettings, 'repos'>, now: string, open: boolean, spent: number): PrEnvStop | null {
  if (env.status !== 'up' && env.status !== 'creating') return null;
  if (!open) return 'closed';
  if (spent >= settings.monthlyCap) return 'cap';
  const at = ms(now);
  if (at - ms(env.startedAt) >= settings.maxHours * HOUR) return 'max';
  if (at - ms(env.usedAt) >= settings.idleHours * HOUR) return 'idle';
  if (settings.endOfDay !== undefined) {
    const day = new Date(env.usedAt);
    const end = new Date(day.getFullYear(), day.getMonth(), day.getDate(), settings.endOfDay).getTime();
    if (end > ms(env.usedAt) && at >= end) return 'end-of-day';
  }
  return null;
}

export type StartCheck = { ok: true; estimate: number } | { ok: false; reason: 'cap' | 'already' | 'not-configured'; estimate: number };

/**
 * Pode ligar um ambiente novo? Não, se já há um para a mesma branch, se o
 * repositório não foi configurado, ou se ele faria o mês passar do teto.
 * `estimate`: quanto este ambiente deve custar até desligar sozinho.
 */
export function canStart(envs: readonly PrEnvironment[], settings: PrEnvSettings, candidate: Pick<PrEnvCandidate, 'repositoryId' | 'branch'>, now: string): StartCheck {
  const repo = settings.repos.find((each) => each.repositoryId === candidate.repositoryId);
  if (!repo) return { ok: false, reason: 'not-configured', estimate: 0 };
  const probe: PrEnvironment = {
    id: 'probe',
    repositoryId: candidate.repositoryId,
    branch: candidate.branch,
    name: '',
    title: '',
    status: 'creating',
    startedAt: now,
    usedAt: now,
    hourlyCost: repo.hourlyCost,
  };
  const estimate = hoursBetween(ms(now), autoStopAt(probe, settings)) * repo.hourlyCost;
  if (envs.some((env) => isLive(env) && envKey(env) === candidateKey(candidate.repositoryId, candidate.branch))) return { ok: false, reason: 'already', estimate };
  if (monthProjection(envs, settings, now) + estimate > settings.monthlyCap) return { ok: false, reason: 'cap', estimate };
  return { ok: true, estimate };
}

/** As tarefas em andamento (branch de cada repositório) e os PRs para revisar, só dos repositórios configurados. */
export function prEnvCandidates(input: {
  settings: PrEnvSettings | undefined;
  repositories: ReadonlyArray<{ id: string; name: string; azureProject: string }>;
  tasks: ReadonlyArray<{ id: string; title: string; stage: string; repositories: ReadonlyArray<{ repositoryId: string; branch: string }>; promotions?: Partial<Record<string, { pullRequests?: ReadonlyArray<{ repository: string; id: number; done?: boolean }> }>> }>;
  reviewRequests?: ReadonlyArray<{ pullRequestId: number; repository: string; project: string; title: string; author: string; source: string }>;
}): PrEnvCandidate[] {
  const configured = new Set((input.settings?.repos ?? []).map((repo) => repo.repositoryId));
  const found = new Map<string, PrEnvCandidate>();
  for (const task of input.tasks) {
    if (task.stage === 'done') continue;
    for (const where of task.repositories) {
      const repository = input.repositories.find((each) => each.id === where.repositoryId);
      if (!repository || !configured.has(repository.id) || !where.branch) continue;
      const pr = Object.values(task.promotions ?? {})
        .flatMap((promotion) => promotion?.pullRequests ?? [])
        .find((each) => each.repository === repository.name && !each.done);
      const key = candidateKey(repository.id, where.branch);
      found.set(key, { key, repositoryId: repository.id, repositoryName: repository.name, branch: where.branch, title: task.title, taskId: task.id, ...(pr ? { pullRequestId: pr.id } : {}) });
    }
  }
  for (const request of input.reviewRequests ?? []) {
    const repository = input.repositories.find((each) => each.name === request.repository && each.azureProject === request.project) ?? input.repositories.find((each) => each.name === request.repository);
    if (!repository || !configured.has(repository.id)) continue;
    const branch = request.source.replace(/^refs\/heads\//, '');
    const key = candidateKey(repository.id, branch);
    if (found.has(key)) continue;
    found.set(key, { key, repositoryId: repository.id, repositoryName: repository.name, branch, title: request.title, pullRequestId: request.pullRequestId, author: request.author });
  }
  return [...found.values()].sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
}

/* ------------------------------------------------------------ leitura */

const text = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value : undefined);
const num = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);
const record = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;

const STATUSES: readonly PrEnvStatus[] = ['creating', 'up', 'stopping', 'down', 'failed'];
const STOPS: readonly PrEnvStop[] = ['manual', 'idle', 'max', 'closed', 'end-of-day', 'cap'];
const clamp = (value: number | undefined, min: number, max: number, fallback: number): number =>
  value === undefined ? fallback : Math.min(max, Math.max(min, value));

export function readPrEnvSettings(value: unknown): PrEnvSettings | undefined {
  const raw = record(value);
  if (!raw) return undefined;
  const repos = (Array.isArray(raw['repos']) ? raw['repos'] : []).flatMap((entry): PrEnvRepo[] => {
    const repo = record(entry);
    const repositoryId = text(repo?.['repositoryId']);
    const pipelineId = text(repo?.['pipelineId']);
    if (!repo || !repositoryId || !pipelineId) return [];
    const urlPattern = text(repo['urlPattern']);
    return [{ repositoryId, pipelineId, hourlyCost: clamp(num(repo['hourlyCost']), 0, 1000, 0), ...(urlPattern ? { urlPattern } : {}) }];
  });
  const endOfDay = num(raw['endOfDay']);
  return {
    repos,
    idleHours: clamp(num(raw['idleHours']), 0.5, 24, PR_ENV_DEFAULTS.idleHours),
    maxHours: clamp(num(raw['maxHours']), 1, 72, PR_ENV_DEFAULTS.maxHours),
    ...(endOfDay !== undefined && endOfDay >= 0 && endOfDay <= 23 ? { endOfDay: Math.round(endOfDay) } : {}),
    monthlyCap: clamp(num(raw['monthlyCap']), 0, 100_000, PR_ENV_DEFAULTS.monthlyCap),
  };
}

export function readPrEnvironments(value: unknown): PrEnvironment[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const list = value.flatMap((entry): PrEnvironment[] => {
    const raw = record(entry);
    const id = text(raw?.['id']);
    const repositoryId = text(raw?.['repositoryId']);
    const branch = text(raw?.['branch']);
    const startedAt = text(raw?.['startedAt']);
    const status = raw?.['status'] as PrEnvStatus;
    if (!raw || !id || !repositoryId || !branch || !startedAt || !STATUSES.includes(status)) return [];
    const stopReason = raw['stopReason'] as PrEnvStop;
    const optional = (key: string): Record<string, string> => (text(raw[key]) ? { [key]: raw[key] as string } : {});
    const optionalNumber = (key: string): Record<string, number> => (num(raw[key]) !== undefined ? { [key]: raw[key] as number } : {});
    return [
      {
        id,
        repositoryId,
        branch,
        name: text(raw['name']) ?? envName(branch),
        title: text(raw['title']) ?? branch,
        status,
        startedAt,
        usedAt: text(raw['usedAt']) ?? startedAt,
        hourlyCost: num(raw['hourlyCost']) ?? 0,
        ...optional('taskId'),
        ...optionalNumber('pullRequestId'),
        ...optional('upAt'),
        ...optional('stoppedAt'),
        ...optionalNumber('runId'),
        ...optional('runUrl'),
        ...optionalNumber('stopRunId'),
        ...optional('url'),
        ...optional('problem'),
        ...(STOPS.includes(stopReason) ? { stopReason } : {}),
        ...(raw['stopFailed'] === true ? { stopFailed: true } : {}),
      },
    ];
  });
  return list.slice(0, PR_ENV_KEEP);
}

/**
 * Um modelo de pipeline para o time adaptar: recebe a ação (create/destroy),
 * o nome do ambiente e a branch. Os passos de criar e apagar são do time: o
 * Maestro só chama a pipeline e mede o tempo ligado.
 */
export const PR_ENV_PIPELINE_YAML = `# Ambiente de teste por PR, chamado pelo Maestro.
# O Maestro roda esta pipeline com action=create para ligar e action=destroy para desligar.
# Troque os passos de exemplo pelos do seu time (CloudFormation, Terraform, CDK, ECS, Amplify...).
trigger: none
pr: none

parameters:
  - name: action
    type: string
    default: create
    values: [create, destroy]
  - name: name
    type: string
    default: pr-0
  - name: branch
    type: string
    default: main

pool:
  vmImage: ubuntu-latest

steps:
  - checkout: self
  - script: echo "Ambiente \${{ parameters.name }} (\${{ parameters.action }}) para \${{ parameters.branch }}"
    displayName: O que vai acontecer
  # Exemplo com a AWS (ajuste a conexão de serviço e o template):
  # - task: AWSShellScript@1
  #   inputs:
  #     awsCredentials: 'aws-teste'
  #     regionName: 'us-east-1'
  #     scriptType: inline
  #     inlineScript: |
  #       if [ "\${{ parameters.action }}" = "create" ]; then
  #         aws cloudformation deploy --stack-name maestro-\${{ parameters.name }} --template-file infra/teste.yml \\
  #           --tags maestro=pr-env --parameter-overrides Name=\${{ parameters.name }}
  #       else
  #         aws cloudformation delete-stack --stack-name maestro-\${{ parameters.name }}
  #       fi
`;
