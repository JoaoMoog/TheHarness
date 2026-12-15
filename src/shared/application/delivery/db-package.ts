import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { Release } from '../../domain/model';
import { DB_SCRIPT_CHARS } from '../../domain/delivery/release-contents';
import { dbScripts, revertKey } from '../../domain/delivery/db-revert';
import type { DbScript } from '../../domain/delivery/db-revert';
import { buildDbPackage } from '../../domain/delivery/db-package';
import type { DbPackageScript } from '../../domain/delivery/db-package';
import { productionBranch } from '../../domain/delivery/team';
import { repoTier } from '../../domain/delivery/runbook';
import { dayAndTime } from '../../presentation/format/dates';
import { t } from '../../presentation/textos';
import { releaseDbScripts } from './db-revert';
import type { Services } from '../ports';

/**
 * O pacote H (homologação) ou N (produção) de banco (`domain/delivery/db-package`):
 * o Git deste computador diz quais scripts a entrega leva e o texto de cada
 * um, com a volta. Numa Subida montada, lê a branch de release (o que vai de
 * fato); antes disso, a branch de cada tarefa contra o ambiente. Só lê: nada
 * roda no banco e nada sai do app.
 */

export interface DbPackageHost {
  read(): Snapshot;
  services: Services;
  now(): string;
}

export type DbPackageActions = Pick<MaestroApi, 'dbPackageFor'>;

const TIER = { infra: 0, backend: 1, other: 2, frontend: 3 } as const;

function toPackage(scripts: readonly DbScript[], texts: ReadonlyMap<string, string>, release?: Pick<Release, 'dbReverts'>): DbPackageScript[] {
  return scripts.flatMap((script) => {
    const text = texts.get(revertKey(script.repository, script.path));
    if (text === undefined) return [];
    const given = release?.dbReverts?.[revertKey(script.repository, script.path)];
    const coverage = script.coverage;
    const revert = given
      ? { text: given.script }
      : coverage.kind === 'pair'
        ? { ...(texts.has(revertKey(script.repository, coverage.undo)) ? { text: texts.get(revertKey(script.repository, coverage.undo))! } : {}), path: coverage.undo }
        : coverage.kind === 'given'
          ? { text: coverage.revert.script }
          : undefined;
    return [{ repository: script.repository, path: script.path, text, ...(text.length >= DB_SCRIPT_CHARS ? { cut: true } : {}), ...(revert ? { revert } : {}) }];
  });
}

export function dbPackageActions(host: DbPackageHost): DbPackageActions {
  return {
    async dbPackageFor({ environment, taskIds, releaseId }) {
      const snapshot = host.read();
      const release = releaseId ? (snapshot.releases ?? []).find((each) => each.id === releaseId) : undefined;
      const tasks = snapshot.tasks.filter((task) => (release?.taskIds ?? taskIds).includes(task.id));
      const read = host.services.repos?.releaseContents?.bind(host.services.repos);
      if (!read) throw new Error('no-git');
      let scripts: DbScript[] = [];
      const texts = new Map<string, string>();
      const files: Array<{ repository: string; path: string; added: number; removed: number }> = [];
      if (release && environment === 'prod' && release.branches.some((branch) => branch.commit || branch.pullRequest)) {
        const found = await releaseDbScripts(snapshot, host.services, release);
        if (!found) throw new Error('unreadable');
        scripts = found.scripts;
        for (const [key, value] of found.texts) texts.set(key, value);
      } else {
        for (const task of tasks) {
          for (const entry of task.repositories) {
            const repository = snapshot.repositories.find((each) => each.id === entry.repositoryId);
            if (!repository || !entry.branch) continue;
            if (!repository.localPath) throw new Error('unreadable');
            const base = environment === 'prod' ? release?.target || productionBranch(repository) : repository.environmentBranches.hml || productionBranch(repository);
            if (!base) continue;
            const found = await read({ path: repository.localPath, repository: repository.name, base, branch: entry.branch });
            files.push(...found.files);
            for (const script of found.scripts ?? []) texts.set(revertKey(repository.name, script.path), script.text);
            for (const script of dbScripts(repository.name, found.files, undefined)) {
              if (!scripts.some((each) => each.repository === script.repository && each.path === script.path)) scripts.push(script);
            }
          }
        }
      }
      const repositories = [...new Set(scripts.map((script) => script.repository))].sort((a, b) => TIER[repoTier(a, files)] - TIER[repoTier(b, files)]);
      const now = new Date(host.now());
      const cards = tasks.map((task) => ({ ...(task.cardId !== undefined ? { cardId: task.cardId } : {}), title: task.title }));
      const name = release?.name ?? tasks.map((task) => (task.cardId !== undefined ? String(task.cardId) : task.id)).join('-');
      return buildDbPackage({ environment, name, at: host.now(), when: (iso) => dayAndTime(iso, now), cards, scripts: toPackage(scripts, texts, release), repositories, words: { letter: t.dbPackage.letter, file: t.dbPackage.file } });
    },
  };
}
