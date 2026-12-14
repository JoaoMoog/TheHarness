import type { Release, RepositoryDef, Task } from '../model';
import type { Snapshot } from '../snapshot';
import { slugify } from '../tasks/naming';
import { productionBranch } from './team';

/**
 * O hotfix guiado: o caminho em que mais se erra, porque acontece com pressa.
 * São quatro passos, e o app mostra em qual a tarefa está:
 * 1. a branch sai de PRODUÇÃO (não da dev), num nome "hotfix/...";
 * 2. a correção (à mão, no editor, ou pelo agente de bug, na mesma branch);
 * 3. "Subir agora": o pull request para produção, fora da data, com o motivo
 *    registrado como exceção (o mesmo registro do congelamento);
 * 4. no ar, "Levar para a dev" já sai sozinho: o pull request da branch do
 *    hotfix para a dev, para a correção não sumir na próxima Subida.
 *
 * Puro: quem fala com o Git e o Azure é `application/delivery/hotfix`.
 */

export type HotfixStep = 'branch' | 'fix' | 'ship' | 'shipping' | 'bring-back' | 'done' | 'failed';

/** O nome da branch do hotfix: "hotfix/4521-boleto-vencido", ou com o id da tarefa sem card. */
export function hotfixBranchName(task: Pick<Task, 'id' | 'cardId' | 'title'>): string {
  const slug = slugify(task.title);
  const who = task.cardId !== undefined ? String(task.cardId) : task.id.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  return `hotfix/${slug ? `${who}-${slug}` : who}`;
}

/** Os repositórios do hotfix: os da tarefa, ou os do sistema dela; só os que têm uma branch de produção. */
export function hotfixRepositories(snapshot: Pick<Snapshot, 'repositories' | 'systems'>, task: Pick<Task, 'repositories' | 'systemId'>): { ready: RepositoryDef[]; noProd: RepositoryDef[] } {
  const own = task.repositories.map((entry) => snapshot.repositories.find((repository) => repository.id === entry.repositoryId)).filter((repository): repository is RepositoryDef => Boolean(repository));
  const system = snapshot.systems.find((each) => each.id === task.systemId);
  const ofSystem = system ? snapshot.repositories.filter((repository) => system.repositoryIds.includes(repository.id)) : [];
  const all = own.length > 0 ? own : ofSystem;
  // Produção é a branch descoberta sozinha, ou a padrão do repositório no Azure.
  return { ready: all.filter((repository) => Boolean(productionBranch(repository))), noProd: all.filter((repository) => !productionBranch(repository)) };
}

/** A Subida do hotfix da tarefa, quando já subiu (ou está subindo). */
export function hotfixRelease(snapshot: Pick<Snapshot, 'releases'>, task: Pick<Task, 'hotfix'>): Release | undefined {
  const id = task.hotfix?.releaseId;
  return id ? (snapshot.releases ?? []).find((release) => release.id === id) : undefined;
}

/**
 * A branch que sobe num repositório do hotfix: a do hotfix, ou a do agente de
 * bug quando ele corrigiu a partir de produção. Uma branch que saiu da dev
 * (o agente começou antes do hotfix) nunca sobe direto para produção.
 */
export function hotfixBranchOf(task: Pick<Task, 'id' | 'cardId' | 'title' | 'hotfix' | 'repositories' | 'fix'>, repository: Pick<RepositoryDef, 'id' | 'name'>): string {
  const own = hotfixBranchName(task);
  const entry = task.repositories.find((each) => each.repositoryId === repository.id);
  if (!entry?.branch || entry.branch === own || entry.branch.startsWith('hotfix/')) return entry?.branch || own;
  const base = task.hotfix?.bases.find((each) => each.repositoryId === repository.id)?.base;
  const byAgent = (task.fix?.branches ?? []).find((each) => each.repository === repository.name && each.branch === entry.branch);
  return byAgent && base && byAgent.base === base ? entry.branch : own;
}

/** Em qual dos quatro passos a tarefa está. */
export function hotfixStep(snapshot: Pick<Snapshot, 'releases'>, task: Task): HotfixStep {
  if (!task.hotfix) return 'branch';
  const release = hotfixRelease(snapshot, task);
  if (!release) {
    const sent = task.repositories.some((entry) => entry.branch.startsWith('hotfix/') || task.hotfix!.bases.some((base) => base.repositoryId === entry.repositoryId));
    return sent ? (hasWork(task) ? 'ship' : 'fix') : 'branch';
  }
  if (release.status === 'failed' || release.status === 'pipeline-failed' || release.status === 'conflict' || release.status === 'canceled') return 'failed';
  if (release.status !== 'live') return 'shipping';
  const back = release.hotfix?.bringBack;
  if (!back || back.some((each) => !each.pullRequest && !each.problem)) return 'bring-back';
  return 'done';
}

/** Já há o que subir: a correção mexeu em algo (arquivos mudados, enviados, ou a correção do agente terminou). */
export function hasWork(task: Task): boolean {
  if (task.fix?.status === 'done' && (task.fix.branches ?? []).some((branch) => branch.changedFiles.length > 0)) return true;
  return task.repositories.some((entry) => entry.changedFiles > 0 || entry.unsentChanges > 0) || Boolean(task.hotfix?.releaseId);
}

/** Quanto tempo o hotfix levou do começo até produção, em minutos (para o relatório). */
export function hotfixMinutes(task: Pick<Task, 'hotfix'>, release: Pick<Release, 'status' | 'updatedAt'> | undefined): number | undefined {
  if (!task.hotfix || !release || release.status !== 'live' || !release.updatedAt) return undefined;
  return Math.max(0, Math.round((new Date(release.updatedAt).getTime() - new Date(task.hotfix.startedAt).getTime()) / 60_000));
}
