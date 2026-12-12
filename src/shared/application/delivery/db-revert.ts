import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { Release } from '../../domain/model';
import { REVERT_MAX, bancoVolta, dbScripts, missingReverts, revertKey } from '../../domain/delivery/db-revert';
import type { DbScript } from '../../domain/delivery/db-revert';
import { readDbRevertAnswer } from '../../domain/ai/assist';
import { modelFor } from '../../domain/ai/ai-provider';
import { variableValue } from '../../domain/connections/variables';
import { redactSecrets } from '../../kernel/redact';
import { aiOf } from '../ai/ai';
import type { Services } from '../ports';
import type { ChangeContext } from '../../domain/tasks/transitions';

/**
 * Script de banco com volta (`domain/delivery/db-revert`): o que a Subida leva
 * de banco, com o script que desfaz cada um. A IA só sugere; a volta vale
 * quando a pessoa salva. Com BANCO_VOLTA em "exigir", o pull request para
 * produção espera (sem "juntar sozinho") até todos terem volta.
 */

export interface DbRevertHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
}

export type DbRevertActions = Pick<MaestroApi, 'suggestDbRevert' | 'saveDbRevert' | 'rollbackDatabaseDone'>;

/** Quanto a IA pode levar para sugerir uma volta. */
const SUGGEST_TIMEOUT_MS = 60_000;

/**
 * Os scripts de banco de uma Subida, pelo Git deste computador, com a volta de
 * cada um. `null` quando não deu para ler (sem Git, sem clone, sem rede): aí
 * nada é segurado, para um problema daqui não travar produção.
 */
export async function releaseDbScripts(snapshot: Snapshot, services: Services, release: Pick<Release, 'branches' | 'dbReverts'>): Promise<{ scripts: DbScript[]; texts: Map<string, string> } | null> {
  const read = services.repos?.releaseContents?.bind(services.repos);
  if (!read) return null;
  const scripts: DbScript[] = [];
  const texts = new Map<string, string>();
  for (const branch of release.branches) {
    const repository = snapshot.repositories.find((each) => each.name === branch.repository);
    if (!repository?.localPath) return null;
    try {
      const found = await read({ path: repository.localPath, repository: branch.repository, base: branch.base, branch: branch.branch, head: branch.pullRequest?.mergeCommit ?? branch.commit });
      scripts.push(...dbScripts(branch.repository, found.files, release.dbReverts));
      for (const script of found.scripts ?? []) texts.set(revertKey(branch.repository, script.path), script.text);
    } catch {
      return null;
    }
  }
  return { scripts, texts };
}

/** O que falta, como chaves, quando BANCO_VOLTA exige: o que segura o pull request. Vazio quando não exige ou não deu para ler. */
export async function heldScripts(snapshot: Snapshot, services: Services, release: Pick<Release, 'branches' | 'dbReverts'>): Promise<string[]> {
  if (bancoVolta(snapshot.variables) !== 'exigir') return [];
  const found = await releaseDbScripts(snapshot, services, release);
  return found ? missingReverts(found.scripts).map((script) => revertKey(script.repository, script.path)) : [];
}

export function dbRevertActions(host: DbRevertHost): DbRevertActions {
  const { read, write, services } = host;
  const releaseOf = (id: string): Release | undefined => (read().releases ?? []).find((release) => release.id === id);

  function setRelease(id: string, edit: (release: Release) => Release): Release | undefined {
    const snapshot = read();
    const releases = (snapshot.releases ?? []).map((release) => (release.id === id ? edit(release) : release));
    write({ ...snapshot, releases });
    return releases.find((release) => release.id === id);
  }

  /** O pull request que esperava a volta do banco pode juntar sozinho de novo (só o de uma Subida de agora). */
  async function release_(release: Release): Promise<void> {
    const azure = services.azure;
    const org = variableValue(read().variables, 'AZURE_DEVOPS_ORG');
    if (release.status !== 'pr-open' || !azure?.setAutoComplete || !org) return;
    for (const branch of release.branches) {
      const pr = branch.pullRequest;
      if (!pr || pr.done) continue;
      const project = read().repositories.find((each) => each.name === branch.repository)?.azureProject ?? '';
      await azure.setAutoComplete(org, project, branch.repository, pr.id).catch(() => undefined);
    }
  }

  return {
    async suggestDbRevert({ releaseId, repository, path }) {
      const release = releaseOf(releaseId);
      if (!release) throw new Error(`Unknown release "${releaseId}".`);
      const snapshot = read();
      const ai = snapshot.features.ai ? aiOf(services, snapshot) : null;
      const allowed = release.taskIds.every((taskId) => {
        const systemId = snapshot.tasks.find((task) => task.id === taskId)?.systemId;
        const system = snapshot.systems.find((each) => each.id === systemId);
        return !system || system.aiAllowed;
      });
      if (!ai?.service.assist || !allowed) return null;
      const found = await releaseDbScripts(snapshot, services, release);
      const text = found?.texts.get(revertKey(repository, path));
      if (!text) return null;
      const asked = await ai.service.assist({ kind: 'db-revert', path, script: redactSecrets(text), model: modelFor(snapshot, 'writer') }, AbortSignal.timeout(SUGGEST_TIMEOUT_MS));
      if (asked.credits > 0) {
        const latest = read();
        write({ ...latest, aiUsage: { ...latest.aiUsage, used: latest.aiUsage.used + Math.ceil(asked.credits) } });
      }
      return readDbRevertAnswer(asked.answer);
    },

    async saveDbRevert({ releaseId, repository, path, script, by, note }) {
      const release = releaseOf(releaseId);
      if (!release) throw new Error(`Unknown release "${releaseId}".`);
      const key = revertKey(repository, path);
      const text = redactSecrets(script.trim()).slice(0, REVERT_MAX);
      const at = host.context().now;
      const saved = setRelease(releaseId, (current) => {
        const reverts = { ...(current.dbReverts ?? {}) };
        if (text) reverts[key] = { script: text, by, at, ...(note?.trim() ? { note: note.trim().slice(0, 400) } : {}) };
        else delete reverts[key];
        const missing = (current.dbHold?.missing ?? []).filter((each) => each !== key || !text);
        const { dbHold: _hold, dbReverts: _reverts, ...rest } = current;
        return {
          ...rest,
          ...(Object.keys(reverts).length > 0 ? { dbReverts: reverts } : {}),
          ...(current.dbHold && missing.length > 0 ? { dbHold: { ...current.dbHold, missing } } : {}),
          updatedAt: at,
        };
      });
      // Era o último que faltava: o pull request volta a juntar sozinho.
      if (saved && release.dbHold && !saved.dbHold) await release_(saved);
    },

    async rollbackDatabaseDone(releaseId) {
      const at = host.context().now;
      setRelease(releaseId, (release) => (release.rollback?.database ? { ...release, rollback: { ...release.rollback, database: { ...release.rollback.database, doneAt: at } } } : release));
    },
  };
}
