import type { EnvironmentId, Pipeline, PipelineRun, PipelineStage, RunStatus, StageRunState } from '../model';

/**
 * Uma pipeline roda "até" uma etapa que a pessoa escolhe. Estas regras
 * transformam essa escolha no que roda, no que é pulado e em qual ambiente é
 * alcançado.
 */

function indexOfStage(pipeline: Pipeline, stageId: string): number {
  const index = pipeline.stages.findIndex((stage) => stage.id === stageId);
  if (index === -1) throw new Error(`Stage "${stageId}" is not part of pipeline "${pipeline.name}".`);
  return index;
}

export function stagesUpTo(pipeline: Pipeline, upToStageId: string): PipelineStage[] {
  return pipeline.stages.slice(0, indexOfStage(pipeline, upToStageId) + 1);
}

/** As etapas deixadas de fora de uma execução que para em `upToStageId`. */
export function stagesSkipped(pipeline: Pipeline, upToStageId: string): PipelineStage[] {
  return pipeline.stages.slice(indexOfStage(pipeline, upToStageId) + 1);
}

/** O último ambiente onde uma execução que para em `upToStageId` publica. */
export function environmentReached(pipeline: Pipeline, upToStageId: string): EnvironmentId | undefined {
  return stagesUpTo(pipeline, upToStageId)
    .map((stage) => stage.environment)
    .filter((environment) => environment !== undefined)
    .at(-1);
}

/** A etapa que publica num ambiente, usada como o "até" padrão. */
export function stageForEnvironment(pipeline: Pipeline, environment: EnvironmentId): PipelineStage | undefined {
  return pipeline.stages.find((stage) => stage.environment === environment);
}

export function initialStageStates(pipeline: Pipeline, upToStageId: string): Record<string, StageRunState> {
  const last = indexOfStage(pipeline, upToStageId);
  return Object.fromEntries(
    pipeline.stages.map((stage, index): [string, StageRunState] => {
      if (index > last) return [stage.id, 'skipped'];
      return [stage.id, index === 0 ? 'running' : 'waiting'];
    }),
  );
}

/** Avança uma etapa numa execução em andamento: a etapa em andamento termina, a próxima começa. */
export function advanceRun(run: PipelineRun, pipeline: Pipeline): PipelineRun {
  if (run.status !== 'running') return run;
  const stages = { ...run.stages };
  const running = pipeline.stages.find((stage) => stages[stage.id] === 'running');
  if (running) stages[running.id] = 'done';
  const next = pipeline.stages.find((stage) => stages[stage.id] === 'waiting');
  if (next) {
    stages[next.id] = 'running';
    return { ...run, stages };
  }
  return { ...run, stages, status: 'succeeded' };
}

/* ---------------------------------------------- pipelines do Azure (YAML) */

/** Os stages de uma pipeline YAML, na ordem: o nome técnico e o nome de exibição, quando há. */
export function stagesInYaml(yaml: string): Array<{ name: string; displayName?: string }> {
  const lines = yaml.split(/\r?\n/);
  const found: Array<{ name: string; displayName?: string }> = [];
  let current: { name: string; displayName?: string; indent: number } | null = null;
  for (const line of lines) {
    const item = /^(\s*)-\s+stage:\s*['"]?([^'"#\s]+)['"]?\s*(?:#.*)?$/.exec(line);
    if (item) {
      if (current) found.push(current.displayName ? { name: current.name, displayName: current.displayName } : { name: current.name });
      current = { name: item[2]!, indent: item[1]!.length };
      continue;
    }
    if (!current) continue;
    const indent = /^(\s*)/.exec(line)![1]!.length;
    // Um item no mesmo nível (ou acima) que não é stage encerra o stage atual.
    if (line.trim() && indent <= current.indent) {
      found.push(current.displayName ? { name: current.name, displayName: current.displayName } : { name: current.name });
      current = null;
      continue;
    }
    const named = /^\s+displayName:\s*['"]?(.*?)['"]?\s*$/.exec(line);
    if (named && indent === current.indent + 2 && !current.displayName) current.displayName = named[1];
  }
  if (current) found.push(current.displayName ? { name: current.name, displayName: current.displayName } : { name: current.name });
  return found;
}

const ENVIRONMENT_WORDS: ReadonlyArray<[EnvironmentId, RegExp]> = [
  ['prod', /(^|[^a-z])(prd|prod|production|producao|produção)([^a-z]|$)/i],
  ['hml', /(^|[^a-z])(hml|hom|homolog\w*|staging|stg|uat|qa)([^a-z]|$)/i],
  ['dev', /(^|[^a-z])(dev|desenv\w*|develop\w*)([^a-z]|$)/i],
];

/** O que um stage parece ser, pelo nome: build, teste ou deploy, e em qual ambiente. A pessoa pode corrigir em Pipelines. */
export function guessStage(stage: { name: string; displayName?: string }): Pick<PipelineStage, 'kind' | 'environment'> {
  const text = `${stage.name} ${stage.displayName ?? ''}`.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_.-]/g, ' ');
  const environment = ENVIRONMENT_WORDS.find(([, words]) => words.test(text))?.[0];
  if (/deploy|release|publica|implanta|subida|rollout/i.test(text) || environment) return environment ? { kind: 'deploy', environment } : { kind: 'deploy' };
  if (/test|qualidade|sonar|scan|lint|check/i.test(text)) return { kind: 'test' };
  return { kind: 'build' };
}

/**
 * Os stages a pular para chegar a um ambiente: tudo o que vem depois do deploy
 * nele. Com `onlyBuildAndDeploy` (desenvolvimento), também os testes e os
 * deploys em outros ambientes antes dele: só o build e o deploy. Sem um deploy
 * no ambiente, `null`: não há o que rodar.
 */
export function stagesToSkipFor(
  pipeline: Pipeline,
  environment: EnvironmentId,
  options: { onlyBuildAndDeploy?: boolean; skipOtherDeploys?: boolean } = {},
): string[] | null {
  const deploy = stageForEnvironment(pipeline, environment);
  if (!deploy) return null;
  const after = stagesSkipped(pipeline, deploy.id);
  const otherDeploy = (stage: PipelineStage): boolean => stage.kind === 'deploy' && stage.environment !== environment;
  const before = stagesUpTo(pipeline, deploy.id).filter(
    (stage) =>
      stage.id !== deploy.id &&
      ((options.onlyBuildAndDeploy && (stage.kind === 'test' || otherDeploy(stage))) || (options.skipOtherDeploys && otherDeploy(stage))),
  );
  return [...before, ...after].map((stage) => stage.technicalName);
}

/** Um registro da linha do tempo de uma execução do Azure (stage, job, tarefa ou aprovação). */
export interface TimelineRecord {
  id?: string;
  parentId?: string;
  type?: string;
  identifier?: string;
  name?: string;
  state?: string;
  result?: string;
}

/**
 * Uma execução do Azure (o build e a linha do tempo dele) no formato do app.
 * `awaiting` é o stage parado esperando uma aprovação (ou outra conferência
 * do Azure), pelo nome técnico.
 */
export function runStateOf(
  build: { status?: string; result?: string; _links?: { web?: { href?: string } } },
  records: readonly TimelineRecord[],
  fallbackUrl: string,
): { status: RunStatus; stages: Record<string, StageRunState>; url: string; awaiting?: string; canceled?: true } {
  const stages: Record<string, StageRunState> = {};
  for (const record of records) {
    if (record.type !== 'Stage') continue;
    const name = record.identifier ?? record.name;
    if (!name) continue;
    stages[name] =
      record.state === 'completed'
        ? record.result === 'skipped'
          ? 'skipped'
          : record.result === 'succeeded' || record.result === 'succeededWithIssues'
            ? 'done'
            : 'failed'
        : record.state === 'inProgress'
          ? 'running'
          : 'waiting';
  }
  const status: RunStatus =
    build.status !== 'completed' ? 'running' : build.result === 'succeeded' || build.result === 'partiallySucceeded' ? 'succeeded' : 'failed';
  const awaiting = status === 'running' ? awaitingStage(records) : undefined;
  return {
    status,
    stages,
    url: build._links?.web?.href ?? fallbackUrl,
    ...(awaiting ? { awaiting } : {}),
    ...(build.status === 'completed' && build.result === 'canceled' ? { canceled: true as const } : {}),
  };
}

/** O stage com uma conferência do Azure em andamento (aprovação, validação manual): subindo pelos pais até o stage. */
function awaitingStage(records: readonly TimelineRecord[]): string | undefined {
  const byId = new Map(records.filter((record) => record.id).map((record) => [record.id!, record]));
  const waiting = records.find(
    (record) =>
      record.state === 'inProgress' &&
      (record.type?.startsWith('Checkpoint') || (record.type === 'Task' && /manualvalidation|aprova|approv/i.test(record.name ?? ''))),
  );
  let at = waiting;
  for (let hops = 0; at && hops < 6; hops += 1) {
    if (at.type === 'Stage') return at.identifier ?? at.name;
    at = at.parentId ? byId.get(at.parentId) : undefined;
  }
  return undefined;
}

/**
 * As branches de cada ambiente, adivinhadas pelos nomes das branches do
 * repositório: develop/dev, homolog/hml/staging, e a padrão para produção.
 * Uma que já foi dita pela pessoa fica como está.
 */
export function guessEnvironmentBranches(
  names: readonly string[],
  defaultBranch: string,
  current: Readonly<Record<EnvironmentId, string>>,
): Record<EnvironmentId, string> {
  const pick = (patterns: readonly RegExp[]): string =>
    patterns.map((pattern) => names.find((name) => pattern.test(name))).find((name): name is string => Boolean(name)) ?? '';
  return {
    dev: current.dev || pick([/^develop$/i, /^dev$/i, /^development$/i, /^desenvolvimento$/i]),
    hml: current.hml || pick([/^homolog(acao|ação|ation)?$/i, /^hml$/i, /^hom$/i, /^staging$/i, /^release$/i, /^uat$/i]),
    prod: current.prod || pick([/^main$/i, /^master$/i, /^producao$/i, /^prod(uction)?$/i]) || defaultBranch,
  };
}
