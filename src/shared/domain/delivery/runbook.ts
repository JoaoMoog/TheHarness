import type { StepRef } from '../tasks/trail';
import type { Release, ReleaseBranch, PipelineRun } from './model';
import type { RiskFile } from './risk';
import { sensitiveKindOf } from './risk';
import { isDatabaseScript } from './db-revert';

/**
 * O roteiro da Subida: a ordem e o horário de cada coisa que sobe, montado pelo
 * agente e conferido pela pessoa antes de agendar.
 *
 * Cada passo é de quem faz: do Maestro (o pull request de um repositório junta
 * e a pipeline dele publica; a conferida de produção depois) ou da pessoa (o
 * script de banco, que os agentes nunca rodam; avisar o time; um passo que ela
 * escreveu). Um passo do Maestro só começa na hora dele e depois que os passos
 * de antes terminaram: o do repositório anterior no ar, o script marcado como
 * feito. "Junto com o anterior" faz dois passos começarem ao mesmo tempo.
 *
 * As horas são guardadas em minutos a partir da hora marcada: mudar o horário
 * da Subida leva o roteiro inteiro junto. Puro: quem lê o Git e pergunta ao
 * Copilot é `application/delivery/runbook`.
 */

export type RunbookStepKind =
  /** Avisar o time e quem pediu, antes. Não segura nada. */
  | 'notice'
  /** Um script de banco: a pessoa (ou o DBA) roda; o Maestro só espera o "feito". */
  | 'db'
  /** Um repositório sobe: o pull request junta e a pipeline publica. */
  | 'deploy'
  /** Um passo que a pessoa escreveu (ligar uma chave, avisar um cliente). */
  | 'manual'
  /** Depois de tudo: o Maestro confere produção (alarmes, erros, os sinais do pré-mortem). */
  | 'check';

export type RunbookWho = 'maestro' | 'person';

export interface RunbookStep {
  id: string;
  kind: RunbookStepKind;
  title: string;
  /** O que o passo leva ou por que está ali, em uma frase. */
  detail?: string;
  /** Por que nesta ordem, nas palavras do agente. */
  why?: string;
  /** Minutos a partir da hora marcada (negativo: antes dela). Recalculado por `reflow`, menos o aviso. */
  offset: number;
  /** Quanto o passo leva, em minutos. */
  minutes: number;
  who: RunbookWho;
  /** O repositório (deploy e script de banco). */
  repository?: string;
  /** O caminho do script de banco (um só). */
  path?: string;
  /** O pacote de banco: os scripts, como "repositório:caminho", na ordem em que rodam. */
  scripts?: string[];
  /** Começa junto com o passo de cima, sem esperar por ele. */
  withPrevious?: boolean;
  /** Feito: quando e por quem (a pessoa marca os dela; o Maestro marca os dele). */
  done?: { at: string; by: string };
  /** O número ou o link do pacote H/N ou do chamado do SRE, colado pela pessoa (`domain/tasks/trail`). */
  ref?: StepRef;
}

export interface ReleaseRunbook {
  steps: RunbookStep[];
  /** Quem montou: o Copilot ou as regras (sem a IA, ou ela não respondeu). */
  by: 'ai' | 'rules';
  at: string;
  /** Quando a pessoa conferiu (agendou com ele). */
  checkedAt?: string;
  model?: string;
  credits?: number;
}

/** O que o agente sabe para montar o roteiro. */
export interface RunbookFacts {
  /** As tarefas da Subida e os repositórios de cada uma. */
  tasks: Array<{ id: string; title: string; cardId?: number; repositories: string[] }>;
  /** O que muda, pelo Git (o mesmo da nota de risco). */
  files: RiskFile[];
  /** Os repositórios com pipeline de produção que o app sabe rodar. */
  withPipeline: string[];
  /** Minutos que o app confere produção depois (SAUDE_JANELA_MINUTOS), quando há alarmes ou logs; senão nada. */
  healthMinutes: number | null;
  /** Os sinais do pré-mortem são vigiados na primeira hora. */
  premortem: boolean;
}

/** As palavras dos passos, vindas de `presentation/textos`. */
export interface RunbookWords {
  notice: { title: string; detail: string };
  db: { title: (count: number) => string; detail: (scripts: string[]) => string };
  sre: { title: (repository: string) => string; detail: (paths: string[]) => string };
  deploy: {
    title: (repository: string) => string;
    noPipeline: (repository: string) => string;
    detail: (facts: { tasks: number; files: number; dependencies: boolean; infra: boolean; config: boolean }) => string;
  };
  check: { title: string; detail: (minutes: number, premortem: boolean) => string };
  why: {
    infra: string;
    backend: string;
    frontend: string;
    other: string;
    db: string;
    sre: string;
    notice: string;
    check: string;
  };
}

/** Quanto cada passo leva, quando ninguém disse outra coisa. */
export const RUNBOOK_MINUTES = { notice: 5, db: 10, deploy: 15, manual: 10, check: 30 } as const;
/** O aviso vai este tanto antes da hora marcada. */
export const NOTICE_LEAD_MINUTES = 30;
/** Quantos scripts de banco entram no pacote, no máximo. */
export const RUNBOOK_DB_MAX = 40;
/** Quantos passos um roteiro pode ter. */
export const RUNBOOK_MAX_STEPS = 40;

export type RepoTier = 'infra' | 'backend' | 'other' | 'frontend';
const TIER_ORDER: Record<RepoTier, number> = { infra: 0, backend: 1, other: 2, frontend: 3 };

const FRONT = /(^|[-_.\s])(front|frontend|web|ui|app|portal|site|spa|mobile|angular|react|vue)([-_.\s]|$)/i;
const BACK = /(^|[-_.\s])(api|apis|back|backend|service|services|svc|server|core|lib|libs|shared|common|worker|workers|job|jobs|lambda|functions?|bff|gateway)([-_.\s]|$)/i;
const INFRA = /(^|[-_.\s])(infra|iac|cloudformation|cfn|terraform|cdk|platform|devops|pipelines?)([-_.\s]|$)/i;

/**
 * O tipo de um repositório, pelo nome e pelo que ele muda: infraestrutura
 * primeiro (o resto depende dela), depois o que serve dados (APIs, serviços),
 * depois o resto, e as telas por último (elas chamam o que subiu antes).
 */
export function repoTier(repository: string, files: readonly RiskFile[]): RepoTier {
  const mine = files.filter((file) => file.repository === repository);
  if (INFRA.test(repository)) return 'infra';
  if (mine.length > 0 && mine.every((file) => sensitiveKindOf(file.path) === 'infra')) return 'infra';
  // "portal-api": o "api" vale mais que o "portal".
  if (BACK.test(repository)) return 'backend';
  if (FRONT.test(repository)) return 'frontend';
  const front = mine.filter((file) => /\.(tsx|jsx|vue|svelte|html|css|scss|less)$/i.test(file.path)).length;
  const back = mine.filter((file) => /\.(cs|java|go|py|rb|php|kt|sql)$/i.test(file.path)).length;
  if (front > back && front > 0) return 'frontend';
  if (back > 0) return 'backend';
  return 'other';
}

const isDbScript = (path: string): boolean => sensitiveKindOf(path) === 'database' && /\.(sql|psql|mysql)$/i.test(path) && isDatabaseScript(path);

/** Os scripts de banco de um repositório, na ordem do nome (as migrações costumam começar pela data ou pelo número). */
export function dbScriptsOf(repository: string, files: readonly RiskFile[]): string[] {
  return files
    .filter((file) => file.repository === repository && isDbScript(file.path) && !(file.added === 0 && file.removed > 0))
    .map((file) => file.path)
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

/**
 * Recalcula as horas: cada passo começa quando o de cima termina (ou junto com
 * ele, quando "junto com o anterior"). O aviso fica antes da hora marcada e não
 * empurra ninguém. O primeiro passo depois dele começa na hora marcada.
 */
export function reflow(steps: readonly RunbookStep[]): RunbookStep[] {
  let previousStart = 0;
  let previousEnd = 0;
  let first = true;
  return steps.map((step) => {
    if (step.kind === 'notice') return { ...step, offset: Math.min(step.offset, -step.minutes) };
    const { withPrevious, ...rest } = step;
    const together = Boolean(withPrevious) && !first;
    const offset = first ? 0 : together ? previousStart : previousEnd;
    first = false;
    previousStart = offset;
    // Passos juntos terminam quando o mais longo termina.
    previousEnd = together ? Math.max(previousEnd, offset + step.minutes) : offset + step.minutes;
    return together ? { ...rest, withPrevious: true, offset } : { ...rest, offset };
  });
}

/**
 * O roteiro pelas regras: aviso antes; por repositório, na ordem infra → APIs →
 * resto → telas, os scripts de banco dele e depois ele; e a conferida de
 * produção no fim.
 */
export function draftRunbook(facts: RunbookFacts, words: RunbookWords, at: string): ReleaseRunbook {
  const repositories = [...new Set(facts.tasks.flatMap((task) => task.repositories))];
  const ordered = repositories
    .map((repository, index) => ({ repository, tier: repoTier(repository, facts.files), index }))
    .sort((a, b) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier] || a.index - b.index);
  const steps: RunbookStep[] = [
    { id: 'notice', kind: 'notice', title: words.notice.title, detail: words.notice.detail, why: words.why.notice, offset: -NOTICE_LEAD_MINUTES, minutes: RUNBOOK_MINUTES.notice, who: 'person' },
  ];
  // O banco vai num pacote só (o "N" de produção): os scripts de todos os repositórios, antes do primeiro que precisa deles.
  const scripts = ordered.flatMap(({ repository }) => dbScriptsOf(repository, facts.files).map((path) => `${repository}:${path}`)).slice(0, RUNBOOK_DB_MAX);
  const dbRepos = [...new Set(scripts.map((script) => script.slice(0, script.indexOf(':'))))];
  let dbPlaced = false;
  for (const { repository, tier } of ordered) {
    if (!dbPlaced && dbRepos.includes(repository)) {
      dbPlaced = true;
      steps.push({ id: 'db-package', kind: 'db', title: words.db.title(scripts.length), detail: words.db.detail(scripts), why: words.why.db, offset: 0, minutes: RUNBOOK_MINUTES.db, who: 'person', repository, scripts });
    }
    // Infraestrutura mexe em coisa que o time não cuida sozinho: chamar o SRE antes de subir.
    const infra = facts.files.filter((file) => file.repository === repository && sensitiveKindOf(file.path) === 'infra').map((file) => file.path);
    if (infra.length > 0) {
      steps.push({ id: `sre-${repository}`, kind: 'manual', title: words.sre.title(repository), detail: words.sre.detail(infra), why: words.why.sre, offset: 0, minutes: RUNBOOK_MINUTES.manual, who: 'person', repository });
    }
    const mine = facts.files.filter((file) => file.repository === repository);
    const tasks = facts.tasks.filter((task) => task.repositories.includes(repository)).length;
    const has = (kind: string): boolean => mine.some((file) => sensitiveKindOf(file.path) === kind);
    const piped = facts.withPipeline.includes(repository);
    steps.push({
      id: `deploy-${repository}`,
      kind: 'deploy',
      title: piped ? words.deploy.title(repository) : words.deploy.noPipeline(repository),
      detail: words.deploy.detail({ tasks, files: mine.length, dependencies: has('dependencies'), infra: has('infra'), config: has('config') }),
      why: words.why[tier],
      offset: 0,
      minutes: RUNBOOK_MINUTES.deploy,
      // Sem pipeline que o app saiba rodar: o pull request junta na hora, e quem publica (e marca feito) é a pessoa.
      who: piped ? 'maestro' : 'person',
      repository,
    });
  }
  const check = facts.healthMinutes ?? RUNBOOK_MINUTES.check;
  steps.push({ id: 'check', kind: 'check', title: words.check.title, detail: words.check.detail(check, facts.premortem), why: words.why.check, offset: 0, minutes: check, who: 'maestro' });
  return { steps: reflow(steps), by: 'rules', at };
}

/**
 * Confere um roteiro que voltou da tela ou da IA: ids únicos, minutos que
 * fazem sentido, o aviso primeiro, a conferida por último, e o script de
 * banco de um repositório antes dele. Um roteiro que quebra isso volta `null`.
 */
export function validRunbook(steps: readonly RunbookStep[]): string | null {
  if (steps.length === 0 || steps.length > RUNBOOK_MAX_STEPS) return 'size';
  const ids = new Set(steps.map((step) => step.id));
  if (ids.size !== steps.length) return 'ids';
  if (steps.some((step) => !(step.minutes >= 1 && step.minutes <= 24 * 60) || !step.title.trim())) return 'minutes';
  const notice = steps.findIndex((step) => step.kind === 'notice');
  if (notice > 0) return 'notice-first';
  const check = steps.findIndex((step) => step.kind === 'check');
  if (check >= 0 && check !== steps.length - 1) return 'check-last';
  for (const [index, step] of steps.entries()) {
    if (step.kind !== 'db') continue;
    const repositories = new Set([...(step.repository ? [step.repository] : []), ...(step.scripts ?? []).map((script) => script.slice(0, script.indexOf(':')))]);
    const deploy = steps.findIndex((each) => each.kind === 'deploy' && each.repository !== undefined && repositories.has(each.repository));
    if (deploy >= 0 && deploy < index) return 'db-after-repo';
  }
  return null;
}

/** A hora (ISO) em que um passo começa. */
export const stepAt = (scheduledFor: string, step: Pick<RunbookStep, 'offset'>): string => new Date(new Date(scheduledFor).getTime() + step.offset * 60_000).toISOString();

/** Quando o roteiro todo termina (ISO). */
export function runbookEnd(scheduledFor: string, steps: readonly RunbookStep[]): string {
  const last = Math.max(0, ...steps.map((step) => step.offset + step.minutes));
  return new Date(new Date(scheduledFor).getTime() + last * 60_000).toISOString();
}

/** Os passos que seguram este: os de antes que não são aviso nem conferida, menos os que começam junto com ele. */
export function blockersOf(steps: readonly RunbookStep[], index: number): RunbookStep[] {
  // O grupo de passos que começam juntos: este e os "junto com o anterior" logo acima dele.
  let groupStart = index;
  while (groupStart > 0 && steps[groupStart]!.withPrevious) groupStart -= 1;
  return steps.slice(0, groupStart).filter((step) => step.kind === 'db' || step.kind === 'deploy' || step.kind === 'manual');
}

/**
 * O roteiro manda na Subida: ele tem um passo da pessoa antes de um
 * repositório, ou repositórios em horas diferentes. Aí quem conduz é o app
 * (passo a passo), não o agendador no Azure, que sobe tudo de uma vez.
 */
export function runbookStaged(runbook: ReleaseRunbook | undefined): boolean {
  if (!runbook) return false;
  const deploys = runbook.steps.filter((step) => step.kind === 'deploy');
  if (deploys.length === 0) return false;
  return runbook.steps.some((step, index) => step.kind === 'deploy' && (step.offset > 0 || blockersOf(runbook.steps, index).length > 0));
}

/** O estado de um passo durante a Subida. */
export type StepState = 'done' | 'now' | 'waiting' | 'later' | 'failed';

/** Um repositório está no ar: o pull request dele juntou e a pipeline publicou. Sem pipeline, só a pessoa diz (marcando feito). */
export function deployDone(branch: ReleaseBranch | undefined, runs: readonly PipelineRun[]): boolean | 'failed' {
  if (!branch?.pullRequest?.done || !branch.runId) return false;
  const run = runs.find((each) => each.id === branch.runId);
  if (run?.status === 'failed') return 'failed';
  return run?.status === 'succeeded';
}

/** Um passo terminou, do jeito de cada um. */
export function stepDone(release: Pick<Release, 'branches' | 'status'>, step: RunbookStep, runs: readonly PipelineRun[]): boolean | 'failed' {
  if (step.done) return true;
  if (step.kind === 'deploy') {
    const branch = release.branches.find((each) => each.repository === step.repository);
    // Repositório sem nada para subir (nenhum commit): não segura ninguém.
    if (!branch?.pullRequest && release.branches.length > 0 && release.status !== 'scheduled' && release.status !== 'preparing') return true;
    if (release.status === 'live') return true;
    return deployDone(branch, runs);
  }
  if (step.kind === 'check') return release.status === 'live';
  return false;
}

/** Um passo do Maestro pode começar: chegou a hora dele e os de antes terminaram. */
export function stepReady(release: Pick<Release, 'branches' | 'status' | 'scheduledFor'> & { runbook?: ReleaseRunbook }, stepIndex: number, now: Date, runs: readonly PipelineRun[], startedAt?: string): boolean {
  const runbook = release.runbook;
  if (!runbook) return true;
  const step = runbook.steps[stepIndex];
  if (!step) return true;
  const base = release.scheduledFor ?? startedAt;
  if (base && now.getTime() < new Date(stepAt(base, step)).getTime()) return false;
  return blockersOf(runbook.steps, stepIndex).every((each) => stepDone(release, each, runs) === true);
}

/** O estado de cada passo, para a tela: feito, agora, esperando a pessoa, mais tarde ou falhou. */
export function runbookStates(release: Pick<Release, 'branches' | 'status' | 'scheduledFor' | 'createdAt'> & { runbook?: ReleaseRunbook }, now: Date, runs: readonly PipelineRun[]): StepState[] {
  const runbook = release.runbook;
  if (!runbook) return [];
  const started = !['scheduled', 'preparing', 'armed'].includes(release.status) || (release.scheduledFor !== undefined && now.getTime() >= new Date(release.scheduledFor).getTime());
  return runbook.steps.map((step, index) => {
    const done = stepDone(release, step, runs);
    if (done === 'failed') return 'failed';
    if (done) return 'done';
    if (step.kind === 'notice') return started ? 'done' : 'now';
    if (!started || release.status === 'canceled' || release.status === 'failed') return 'later';
    const ready = blockersOf(runbook.steps, index).every((each) => stepDone(release, each, runs) === true);
    if (!ready) return 'later';
    const base = release.scheduledFor ?? release.createdAt;
    if (now.getTime() < new Date(stepAt(base, step)).getTime()) return 'later';
    return step.who === 'person' ? 'waiting' : 'now';
  });
}

/** O passo da pessoa que a Subida espera agora, quando há um. */
export function personStepWaiting(release: Pick<Release, 'branches' | 'status' | 'scheduledFor' | 'createdAt'> & { runbook?: ReleaseRunbook }, now: Date, runs: readonly PipelineRun[]): RunbookStep | null {
  const states = runbookStates(release, now, runs);
  const index = states.findIndex((state, i) => state === 'waiting' && release.runbook!.steps[i]!.kind !== 'notice');
  return index >= 0 ? release.runbook!.steps[index]! : null;
}

/** O roteiro em texto, para colar no Teams, num e-mail ou numa GMUD. */
export function runbookText(name: string, scheduledFor: string, steps: readonly RunbookStep[], when: (iso: string) => string, who: Record<RunbookWho, string>): string {
  return [
    `Passo a passo da ${name}`,
    '',
    ...steps.map((step, index) => {
      const line = `${index + 1}. ${when(stepAt(scheduledFor, step))} (${step.minutes} min) · ${who[step.who]} · ${step.title}`;
      return [line, ...(step.detail ? [`   ${step.detail}`] : [])].join('\n');
    }),
  ].join('\n');
}

/** A resposta da IA: a ordem dos passos e o porquê de cada um. Fora do formato, `null`. */
export function readRunbookAnswer(answer: unknown, draft: ReleaseRunbook): RunbookStep[] | null {
  let parsed: unknown = answer;
  if (typeof answer === 'string') {
    try {
      parsed = JSON.parse(answer);
    } catch {
      return null;
    }
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const value = parsed as { steps?: unknown };
  if (!Array.isArray(value.steps)) return null;
  const byId = new Map(draft.steps.map((step) => [step.id, step]));
  const seen = new Set<string>();
  const steps: RunbookStep[] = [];
  for (const raw of value.steps) {
    if (!raw || typeof raw !== 'object') return null;
    const item = raw as { id?: unknown; why?: unknown; minutes?: unknown; withPrevious?: unknown };
    if (typeof item.id !== 'string' || seen.has(item.id)) return null;
    const step = byId.get(item.id);
    if (!step) return null;
    seen.add(item.id);
    const minutes = typeof item.minutes === 'number' && item.minutes >= 1 && item.minutes <= 240 ? Math.round(item.minutes) : step.minutes;
    const why = typeof item.why === 'string' && item.why.trim() ? item.why.trim().slice(0, 240) : step.why;
    // Só um deploy junto de outro deploy (dois repositórios que não dependem um do outro).
    const together = item.withPrevious === true && step.kind === 'deploy' && steps.at(-1)?.kind === 'deploy';
    steps.push({ ...step, minutes, ...(why ? { why } : {}), ...(together ? { withPrevious: true } : {}) });
  }
  // A IA tem de devolver todos os passos: nenhum some.
  if (steps.length !== draft.steps.length) return null;
  const flowed = reflow(steps);
  return validRunbook(flowed) ? null : flowed;
}

/** Move um passo para cima ou para baixo, sem tirar o aviso do começo nem a conferida do fim. */
export function moveStep(steps: readonly RunbookStep[], index: number, by: -1 | 1): RunbookStep[] {
  const target = index + by;
  if (target < 0 || target >= steps.length) return [...steps];
  const next = [...steps];
  [next[index], next[target]] = [next[target]!, next[index]!];
  return reflow(next);
}

/** O número colado num passo, como ficou guardado. */
function stepRefOf(value: unknown): StepRef | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  if (typeof raw['text'] !== 'string' || !raw['text'].trim() || typeof raw['at'] !== 'string') return undefined;
  return {
    text: raw['text'].slice(0, 300),
    at: raw['at'],
    ...(typeof raw['url'] === 'string' && /^https?:\/\//i.test(raw['url']) ? { url: raw['url'].slice(0, 600) } : {}),
    ...(typeof raw['cardId'] === 'number' && Number.isInteger(raw['cardId']) && raw['cardId'] > 0 ? { cardId: raw['cardId'] } : {}),
    ...(typeof raw['state'] === 'string' ? { state: raw['state'].slice(0, 120) } : {}),
    ...(raw['closed'] === true ? { closed: true } : {}),
  };
}

const KINDS = new Set<RunbookStepKind>(['notice', 'db', 'deploy', 'manual', 'check']);

/** Um roteiro lido do disco ou da tela: o que não é um passo válido sai; nada sobra, nada volta. */
export function readRunbook(value: unknown): ReleaseRunbook | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  if (!Array.isArray(raw['steps'])) return undefined;
  const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);
  const steps: RunbookStep[] = raw['steps'].slice(0, RUNBOOK_MAX_STEPS).flatMap((item): RunbookStep[] => {
    if (!item || typeof item !== 'object') return [];
    const s = item as Record<string, unknown>;
    const id = str(s['id']);
    const title = str(s['title']);
    const kind = s['kind'] as RunbookStepKind;
    if (!id || !title || !KINDS.has(kind)) return [];
    const minutes = typeof s['minutes'] === 'number' && Number.isFinite(s['minutes']) ? Math.min(24 * 60, Math.max(1, Math.round(s['minutes']))) : RUNBOOK_MINUTES[kind];
    const offset = typeof s['offset'] === 'number' && Number.isFinite(s['offset']) ? Math.round(s['offset']) : 0;
    const done = s['done'] && typeof s['done'] === 'object' ? (s['done'] as Record<string, unknown>) : undefined;
    return [
      {
        id,
        kind,
        title: title.slice(0, 200),
        offset,
        minutes,
        who: s['who'] === 'person' ? 'person' : 'maestro',
        ...(str(s['detail']) ? { detail: str(s['detail'])!.slice(0, 400) } : {}),
        ...(str(s['why']) ? { why: str(s['why'])!.slice(0, 400) } : {}),
        ...(str(s['repository']) ? { repository: str(s['repository'])! } : {}),
        ...(str(s['path']) ? { path: str(s['path'])! } : {}),
        ...(Array.isArray(s['scripts']) ? { scripts: (s['scripts'] as unknown[]).filter((each): each is string => typeof each === 'string').slice(0, RUNBOOK_DB_MAX) } : {}),
        ...(s['withPrevious'] === true ? { withPrevious: true } : {}),
        ...(done && str(done['at']) ? { done: { at: str(done['at'])!, by: str(done['by']) ?? '' } } : {}),
        ...(stepRefOf(s['ref']) ? { ref: stepRefOf(s['ref'])! } : {}),
      },
    ];
  });
  if (steps.length === 0) return undefined;
  return {
    steps,
    by: raw['by'] === 'ai' ? 'ai' : 'rules',
    at: str(raw['at']) ?? new Date(0).toISOString(),
    ...(str(raw['checkedAt']) ? { checkedAt: str(raw['checkedAt'])! } : {}),
    ...(str(raw['model']) ? { model: str(raw['model'])! } : {}),
    ...(typeof raw['credits'] === 'number' ? { credits: raw['credits'] } : {}),
  };
}
