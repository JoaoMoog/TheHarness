import type { Snapshot } from '../snapshot';
import { screenTestOfRun } from '../quality/screen-test';
import type { Task } from '../model';
import { autoModeOf, looksLikeBug } from '../ai/autopilot';
import { buildFixModeOf, fixableFailure, latestFailureOf } from '../delivery/build-failure';
import { needsBringBack } from '../delivery/drift';
import { homologGroupOf, notesForCard } from '../delivery/homolog-group';
import { needsYou } from '../delivery/incident';
import { envKey, monthSpent, prEnvCandidates, stopReasonOf } from '../delivery/pr-environments';
import type { PrEnvStop } from '../delivery/pr-environments';
import { mayActAlone } from './consent';

/**
 * O que o Maestro faria sozinho e agora espera a pessoa aprovar
 * (`domain/control/consent`). Cada proposta sai do estado, como as outras
 * coisas para aprovar: nada novo é guardado. Aprovar chama a mesma ação do
 * botão que já existia; recusar guarda a chave da proposta
 * (`Settings.dismissedApprovals`), e ela não volta até mudar.
 */

export type Proposal =
  /** O agente de bug reproduziu o problema: a correção (com o PR rascunho) espera o ok. */
  | { kind: 'bug-fix'; at: string; task: Task }
  /** A pipeline da tarefa quebrou por código ou teste: a correção pela IA (com o PR) espera o ok. */
  | { kind: 'build-fix'; at: string; task: Task; runId: string; pipeline: string }
  /** A pipeline quebrou por instabilidade ou infraestrutura: rodar de novo espera o ok. */
  | { kind: 'flaky'; at: string; task: Task; runId: string; pipeline: string }
  /** A IA resolveu o conflito com a dev numa cópia: juntar na branch da tarefa espera o ok. */
  | { kind: 'branch-resolution'; at: string; task: Task; repositoryId: string; repository: string; base: string }
  /** Um commit de hotfix está em produção e falta na dev: o PR de volta espera o ok. */
  | { kind: 'drift-back'; at: string; repositoryId: string; repository: string; sha: string; subject: string }
  /** Um hotfix subiu: os PRs de volta para a dev esperam o ok. */
  | { kind: 'hotfix-back'; at: string; releaseId: string; name: string }
  /** Chegou em homologação: o post no grupo do Teams espera o ok. */
  | { kind: 'homolog-post'; at: string; task: Task; chat: string }
  /** O card no Azure tem o que receber (mudar de coluna, a nota do dia, o que veio do grupo de homologação). */
  | { kind: 'card-sync'; at: string; task: Task; move?: { from?: string; to?: string }; notes: number; homolog: number }
  /** Um ambiente de teste do PR pode desligar (PR fechado, parado, fim do dia, orçamento). */
  | { kind: 'pr-env-off'; at: string; envId: string; name: string; reason: PrEnvStop }
  /** Um alarme de produção disparou: o card de bug espera o ok. */
  | { kind: 'incident'; at: string; incidentId: string; alarm: string };

const open = (task: Task): boolean => task.stage !== 'done';

/** O agente de bug deixou o problema reproduzido e ninguém corrigiu ainda. */
function bugFixes(snapshot: Snapshot): Proposal[] {
  if (autoModeOf(snapshot.settings, 'bug') !== 'propor') return [];
  return snapshot.tasks
    .filter((task) => open(task) && task.stage === 'todo' && looksLikeBug(task) && !task.fix && !task.autopilot?.fixedAt)
    .filter((task) => task.reproduction?.status === 'done' && task.reproduction.verdict === 'reproduced')
    .filter((task) => !(task.flowRun?.status === 'running' || task.flowRun?.status === 'waiting'))
    .map((task) => ({ kind: 'bug-fix', at: task.reproduction?.finishedAt ?? task.reproduction!.startedAt, task }));
}

/** A falha mais nova de cada tarefa que a IA pode corrigir, sem correção rodando nem feita para ela. */
function buildFixes(snapshot: Snapshot): Proposal[] {
  if (buildFixModeOf(snapshot) !== 'propor' || !snapshot.features.fix) return [];
  const out: Proposal[] = [];
  for (const task of snapshot.tasks) {
    if (!open(task) || task.fix?.status === 'running') continue;
    const run = latestFailureOf(snapshot.runs, task.id);
    if (!run || !fixableFailure(run) || run.autoFixAt || task.fix?.fromRunId === run.id) continue;
    // Um teste de tela do Playwright tem o conserto próprio ("Consertar o teste de tela", `domain/quality/screen-test`).
    if (screenTestOfRun(run)) continue;
    // Uma correção feita depois desta falha já cuida dela.
    if (task.fix && task.fix.startedAt >= run.startedAt) continue;
    const pipeline = snapshot.pipelines.find((each) => each.id === run.pipelineId)?.name ?? run.pipelineId;
    out.push({ kind: 'build-fix', at: run.startedAt, task, runId: run.id, pipeline });
  }
  return out;
}

/** Uma execução que quebrou por instabilidade e ainda não rodou de novo. */
function flakyRuns(snapshot: Snapshot): Proposal[] {
  if (autoModeOf(snapshot.settings, 'flaky') !== 'propor') return [];
  const out: Proposal[] = [];
  for (const task of snapshot.tasks) {
    if (!open(task)) continue;
    for (const environment of ['dev', 'hml'] as const) {
      const promotion = task.promotions[environment];
      if (promotion.status !== 'pipeline-failed') continue;
      for (const runId of promotion.runIds ?? []) {
        const run = snapshot.runs.find((each) => each.id === runId);
        const cause = run?.failure?.status === 'done' ? run.failure.cause : undefined;
        if (!run || run.status !== 'failed' || run.retryOf || run.autoRetryAt || (cause !== 'flaky' && cause !== 'infra')) continue;
        const pipeline = snapshot.pipelines.find((each) => each.id === run.pipelineId)?.name ?? run.pipelineId;
        out.push({ kind: 'flaky', at: run.startedAt, task, runId: run.id, pipeline });
      }
    }
  }
  return out;
}

/** O conflito com a dev que a IA resolveu e ainda não entrou na branch. */
function branchResolutions(snapshot: Snapshot): Proposal[] {
  if (autoModeOf(snapshot.settings, 'branchSync') !== 'propor') return [];
  const out: Proposal[] = [];
  for (const task of snapshot.tasks) {
    if (!open(task)) continue;
    for (const entry of task.repositories) {
      if (entry.resolution?.status !== 'ready') continue;
      const repository = snapshot.repositories.find((each) => each.id === entry.repositoryId)?.name ?? entry.repositoryId;
      out.push({ kind: 'branch-resolution', at: entry.resolution.at, task, repositoryId: entry.repositoryId, repository, base: entry.resolution.base });
    }
  }
  return out;
}

/** Os commits de hotfix que faltam na dev e ainda não têm PR de volta. */
function driftBacks(snapshot: Snapshot): Proposal[] {
  if (autoModeOf(snapshot.settings, 'driftBack') !== 'propor') return [];
  const out: Proposal[] = [];
  for (const drift of snapshot.drift ?? []) {
    const repository = snapshot.repositories.find((each) => each.id === drift.repositoryId);
    if (!repository) continue;
    for (const commit of drift.commits) {
      if (!needsBringBack(commit) || drift.bringBack?.[commit.sha]) continue;
      out.push({ kind: 'drift-back', at: commit.at, repositoryId: drift.repositoryId, repository: repository.name, sha: commit.sha, subject: commit.subject });
    }
  }
  return out;
}

/** Um hotfix em produção que ainda não voltou para a dev. */
function hotfixBacks(snapshot: Snapshot): Proposal[] {
  if (mayActAlone(snapshot.settings, 'hotfixBack')) return [];
  return (snapshot.releases ?? [])
    .filter((release) => release.hotfix && release.status === 'live' && !release.hotfix.bringBack)
    .map((release) => ({ kind: 'hotfix-back', at: release.updatedAt ?? release.createdAt, releaseId: release.id, name: release.name }));
}

/** As tarefas que chegaram em homologação e ainda não foram para o grupo do Teams (o mesmo filtro do post sozinho). */
export function waitingHomologPost(snapshot: Snapshot): Task[] {
  return snapshot.tasks.filter(
    (task) =>
      task.promotions.hml.status === 'live' &&
      task.promotions.prod.status !== 'live' &&
      !task.consent &&
      task.clientValidation !== 'approved' &&
      !task.homologPost,
  );
}

function homologPosts(snapshot: Snapshot): Proposal[] {
  const group = homologGroupOf(snapshot.variables);
  if (!group || group.mode !== 'propor' || !snapshot.connections.some((connection) => connection.id === 'teams' && connection.status === 'connected')) return [];
  return waitingHomologPost(snapshot).map((task) => ({ kind: 'homolog-post', at: task.promotions.hml.updatedAt ?? task.lastActivityAt, task, chat: group.chatName }));
}

/** O que espera para ir ao card de cada tarefa: a mudança de coluna, as notas do dia e o que veio do grupo de homologação. */
export function cardSyncOf(task: Task, settings: Snapshot['settings']): { move?: { from?: string; to?: string }; notes: number; homolog: number } | null {
  if (task.cardId === undefined || !task.card) return null;
  const move = task.board?.move;
  const notes = settings.cardNotes ? (task.board?.notes ?? []).reduce((sum, note) => sum + Math.max(0, note.lines.length - note.sent), 0) : 0;
  const homolog = task.homologPost ? notesForCard(task.homologPost).length : 0;
  if (!move && notes === 0 && homolog === 0) return null;
  return { ...(move ? { move: { ...(move.from ? { from: move.from } : {}), ...(move.state ? { to: move.state } : {}) } } : {}), notes, homolog };
}

function cardSyncs(snapshot: Snapshot): Proposal[] {
  if (mayActAlone(snapshot.settings, 'cards') || !snapshot.features.azure) return [];
  const out: Proposal[] = [];
  for (const task of snapshot.tasks) {
    const sync = cardSyncOf(task, snapshot.settings);
    if (!sync) continue;
    const at = task.board?.move?.at ?? task.board?.notes?.at(-1)?.lines.at(-1)?.at ?? task.homologPost?.notes.at(-1)?.at ?? task.lastActivityAt;
    out.push({ kind: 'card-sync', at, task, ...sync });
  }
  return out;
}

/** Os ambientes de teste por PR que desligariam sozinhos agora. */
function prEnvOffs(snapshot: Snapshot, now: Date): Proposal[] {
  const settings = snapshot.settings.prEnvironments;
  const envs = snapshot.prEnvironments ?? [];
  if (!settings || envs.length === 0 || mayActAlone(snapshot.settings, 'prEnvOff')) return [];
  const openKeys = new Set(prEnvCandidates({ settings, repositories: snapshot.repositories, tasks: snapshot.tasks, reviewRequests: snapshot.reviewRequests }).map((each) => each.key));
  const at = now.toISOString();
  const spent = monthSpent(envs, at);
  const out: Proposal[] = [];
  for (const env of envs) {
    if (env.status !== 'up') continue;
    const reason = stopReasonOf(env, settings, at, openKeys.has(envKey(env)), spent);
    if (reason) out.push({ kind: 'pr-env-off', at: env.usedAt, envId: env.id, name: env.name, reason });
  }
  return out;
}

function incidents(snapshot: Snapshot): Proposal[] {
  if (!snapshot.features.cardsCreate) return [];
  return (snapshot.incidents ?? []).filter((incident) => incident.status === 'new' && !incident.clearedAt && !incident.taskId && needsYou(incident)).map((incident) => ({ kind: 'incident', at: incident.detectedAt, incidentId: incident.id, alarm: incident.alarm }));
}

/** Tudo o que o Maestro faria sozinho e agora espera a pessoa, no sistema escolhido. */
export function proposals(snapshot: Snapshot, now: Date, systemId: string | null): Proposal[] {
  const all = [
    ...bugFixes(snapshot),
    ...buildFixes(snapshot),
    ...flakyRuns(snapshot),
    ...branchResolutions(snapshot),
    ...driftBacks(snapshot),
    ...hotfixBacks(snapshot),
    ...homologPosts(snapshot),
    ...cardSyncs(snapshot),
    ...prEnvOffs(snapshot, now),
    ...incidents(snapshot),
  ];
  if (systemId === null) return all;
  const repos = new Set(snapshot.systems.find((system) => system.id === systemId)?.repositoryIds ?? []);
  return all.filter((item) => {
    if ('task' in item) return item.task.systemId === systemId;
    if (item.kind === 'drift-back') return repos.has(item.repositoryId);
    if (item.kind === 'pr-env-off') return repos.has(snapshot.prEnvironments?.find((env) => env.id === item.envId)?.repositoryId ?? '');
    return true;
  });
}
