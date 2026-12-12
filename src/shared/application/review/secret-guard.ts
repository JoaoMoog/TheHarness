import type { Snapshot } from '../../domain/snapshot';
import type { Task, TaskSecretScan } from '../../domain/model';
import { variableValue } from '../../domain/connections/variables';
import { findSecretsInDiff, pendingFindings, secretGuardMode } from '../../domain/review/secret-scan';
import type { SecretGuardMode } from '../../domain/review/secret-scan';
import type { AlertDraft } from '../../domain/control/alerts';
import { t } from '../../presentation/textos';
import type { Services } from '../ports';

/**
 * Segredo barrado antes do PR: antes de o app enviar código (o pull request da
 * tarefa, "Enviar" a branch, a correção de um agente), ele lê o que vai sair e
 * procura segredos. No modo "bloquear" (o padrão), o envio para e a tarefa
 * mostra onde está cada um; no "avisar", segue e mostra; no "desligado", nem
 * procura (SEGREDOS_NO_CODIGO, em Ajustes › Avançado).
 */

/** Um lugar de onde algo vai sair: a pasta à parte de um agente, ou a branch da tarefa num clone. */
export interface OutgoingPlace {
  repository: string;
  path: string;
  worktree?: boolean;
  branch?: string;
  base?: string;
}

export interface SecretCheck {
  mode: SecretGuardMode;
  findings: TaskSecretScan['findings'];
  /** Verdadeiro quando o envio deve parar. */
  blocked: boolean;
}

export const SECRET_GUARD_VARIABLE = 'SEGREDOS_NO_CODIGO';

/** Procura nos lugares. Um Git que falha não para o envio: quem decide é o próprio envio, que vai falhar também. */
export async function checkSecrets(
  services: Services,
  snapshot: Snapshot,
  places: readonly OutgoingPlace[],
  allowed: readonly string[] = [],
  signal?: AbortSignal,
): Promise<SecretCheck> {
  const mode = secretGuardMode(variableValue(snapshot.variables, SECRET_GUARD_VARIABLE));
  const read = services.repos?.outgoingDiff?.bind(services.repos);
  if (mode === 'desligado' || !read) return { mode, findings: [], blocked: false };
  const findings: SecretCheck['findings'] = [];
  for (const place of places) {
    let diff = '';
    try {
      diff = await read({ path: place.path, ...(place.worktree ? { worktree: true } : {}), ...(place.branch ? { branch: place.branch } : {}), ...(place.base ? { base: place.base } : {}), ...(signal ? { signal } : {}) });
    } catch {
      continue;
    }
    for (const finding of pendingFindings(findSecretsInDiff(diff), allowed)) findings.push({ ...finding, repository: place.repository });
  }
  return { mode, findings, blocked: mode === 'bloquear' && findings.length > 0 };
}

/** A tarefa com o resultado guardado: o que foi achado (ou nada, quando o envio passou limpo), sem perder o que a pessoa liberou. */
export function withSecretScan(task: Task, check: SecretCheck, where: TaskSecretScan['where'], at: string, environment?: TaskSecretScan['environment']): Task {
  if (check.findings.length === 0) {
    if (!task.secretScan) return task;
    // Passou limpo: o aviso some, mas o que a pessoa liberou continua valendo.
    const { secretScan, ...rest } = task;
    return secretScan.allowed?.length ? { ...rest, secretScan: { ...secretScan, findings: [], blocked: false, at } } : rest;
  }
  return {
    ...task,
    secretScan: {
      at,
      where,
      ...(environment ? { environment } : {}),
      findings: check.findings,
      blocked: check.blocked,
      ...(task.secretScan?.allowed?.length ? { allowed: task.secretScan.allowed } : {}),
    },
  };
}

/** O que a pessoa já disse ser falso alarme nesta tarefa. */
export const allowedOf = (task: Task | undefined): string[] => task?.secretScan?.allowed ?? [];

/** Um erro que diz que o envio parou por causa de segredos: a tela mostra o que a tarefa guardou. */
export class SecretsFoundError extends Error {
  constructor(readonly count: number) {
    super(`secrets-found:${count}`);
    this.name = 'SecretsFoundError';
  }
}

/** O aviso na caixa (o sino): uma vez por tarefa e por conjunto de achados. */
export function secretAlert(task: Task, check: SecretCheck, where: string): AlertDraft {
  const key = `secrets:${task.id}:${check.findings.map((finding) => finding.fingerprint).sort().join(',')}`;
  return {
    key,
    group: 'branches',
    title: t.app.secrets.alert.title(task.title),
    body: check.blocked ? t.app.secrets.alert.body(check.findings.length, where) : t.app.secrets.alert.warnBody(check.findings.length, where),
    tone: check.blocked ? 'danger' : 'warn',
    target: { kind: 'task', taskId: task.id },
  };
}
