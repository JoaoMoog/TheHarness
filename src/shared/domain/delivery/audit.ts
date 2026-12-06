import type { Snapshot } from '../snapshot';
import { ENVIRONMENT_ORDER } from '../model';
import type {
  AuditApproval,
  AuditEntry,
  AuditHow,
  AuditTask,
  EnvironmentId,
  Promotion,
  Release,
  ReleaseConsent,
  Task,
} from '../model';
import { redactSecrets } from '../../kernel/redact';

/**
 * O histórico e a auditoria das subidas: quem subiu o quê, para onde, quando e
 * com qual aprovação.
 *
 * Nada no motor precisa se lembrar de escrever aqui. Cada mudança no retrato é
 * comparada com a anterior (`withAudit`): uma subida que mudou de estado, uma
 * Subida para produção que andou, um de acordo registrado, o cliente que
 * aprovou. Assim, o que acontece por um clique, pelo horário marcado ou pelo
 * Azure entra do mesmo jeito, e o registro nunca é mudado depois.
 */

/** Quantos registros ficam no arquivo de dados: os mais novos. */
export const AUDIT_KEEP = 2000;

/** Quanto da evidência de um de acordo vai para o registro. A evidência inteira fica na tarefa. */
const EVIDENCE_CHARS = 280;

export interface AuditContext {
  now: string;
  newId: (prefix: string) => string;
}

const auditTask = (task: Task): AuditTask => ({ id: task.id, title: task.title, ...(task.cardId === undefined ? {} : { cardId: task.cardId }) });

/** A conta da pessoa no Azure, quando ele está conectado. */
function personOf(snapshot: Snapshot): string | undefined {
  const azure = snapshot.connections.find((connection) => connection.id === 'azure');
  return azure?.status === 'connected' && azure.account ? azure.account : undefined;
}

function consentApproval(consent: ReleaseConsent, taskId?: string): AuditApproval {
  const evidence = redactSecrets(consent.evidence.trim()).replace(/\s+/g, ' ');
  return {
    kind: consent.kind,
    by: consent.by,
    at: consent.at,
    ...(evidence ? { evidence: evidence.length > EVIDENCE_CHARS ? `${evidence.slice(0, EVIDENCE_CHARS - 1)}…` : evidence } : {}),
    ...(taskId ? { taskId } : {}),
  };
}

/** As aprovações que valem para uma subida: o pull request juntado, o cliente em homologação, o de acordo em produção. */
function approvalsFor(task: Task, environment: EnvironmentId, promotion: Promotion): AuditApproval[] {
  const approvals: AuditApproval[] = [];
  if (environment === 'prod' && task.consent) approvals.push(consentApproval(task.consent, task.id));
  if (environment === 'prod' && task.clientValidation === 'approved') {
    approvals.push({ kind: 'client-validation', by: task.requestedBy ?? '', ...(task.clientValidationSince ? { at: task.clientValidationSince } : {}), taskId: task.id });
  }
  if (promotion.status === 'live' && (promotion.pullRequests?.length || promotion.pullRequestId)) {
    approvals.push({ kind: 'pull-request', by: '', taskId: task.id });
  }
  return approvals;
}

function promotionLinks(snapshot: Snapshot, promotion: Promotion): AuditEntry['links'] {
  const links: NonNullable<AuditEntry['links']> = [];
  for (const pr of promotion.pullRequests ?? []) if (pr.url) links.push({ label: `PR ${pr.id} · ${pr.repository}`, url: pr.url });
  for (const runId of promotion.runIds ?? []) {
    const run = snapshot.runs.find((each) => each.id === runId);
    if (run?.url) links.push({ label: `Pipeline ${run.azureRunId ?? run.id}`, url: run.url });
  }
  return links.length > 0 ? links : undefined;
}

function repositoriesOf(snapshot: Snapshot, task: Task): string[] {
  return task.repositories.flatMap((entry) => {
    const repository = snapshot.repositories.find((candidate) => candidate.id === entry.repositoryId);
    return repository ? [repository.name] : [];
  });
}

/** Se a hora marcada já chegou. */
const dueBy = (scheduledFor: string | undefined, now: string): boolean => Boolean(scheduledFor) && new Date(scheduledFor!).getTime() <= new Date(now).getTime();

/** Quem fez a subida de uma tarefa mudar de estado. */
function promotionHow(from: Promotion | undefined, to: Promotion, now: string): AuditHow {
  if (to.status === 'scheduled') return 'person';
  // Marcada e já na hora: foi o agendamento. Antes da hora, a pessoa subiu agora.
  // A IA segurou e a pessoa pediu de novo, ou a pessoa subiu mesmo assim; a IA aprovou sozinha conta como do Azure.
  if (to.status === 'reviewing' && from?.status === 'review-blocked') return 'person';
  if (to.status === 'pr-open' && (from?.status === 'reviewing' || from?.status === 'review-blocked')) return to.aiReview?.overriddenAt ? 'person' : 'azure';
  // Abrir o pull request (com ou sem a revisão da IA antes).
  if (to.status === 'pr-open' || to.status === 'reviewing') return from?.status === 'scheduled' && dueBy(from.scheduledFor, now) ? 'schedule' : 'person';
  // Desmarcada pela pessoa; com um problema, foi o Azure que recusou ou abandonou.
  if (to.status === 'not-started') return to.problem ? 'azure' : 'person';
  return 'azure';
}

/** Quem fez uma Subida para produção mudar de estado. */
function releaseHow(from: Release | undefined, to: Release, now: string): AuditHow {
  if (!from) return 'person';
  if (to.status === 'canceled') return 'person';
  // Passou da hora com o app fechado: quem sobe depois é a pessoa.
  if (from.status === 'missed' && to.status !== 'missed') return 'person';
  // Marcada (ou já montada esperando a hora): na hora, foi o agendamento; antes, a pessoa.
  if ((from.status === 'scheduled' || from.status === 'armed') && to.status !== from.status) return dueBy(from.scheduledFor, now) ? 'schedule' : 'person';
  if (from.status === 'conflict' && to.status === 'preparing') return 'person';
  return 'azure';
}

/** Os registros novos entre dois retratos. */
export function auditChanges(before: Snapshot, after: Snapshot, context: AuditContext): AuditEntry[] {
  const entries: AuditEntry[] = [];
  const person = personOf(after);
  const add = (entry: Omit<AuditEntry, 'id' | 'at' | 'by' | 'how'>, how: AuditHow): void => {
    entries.push({ id: context.newId('aud'), at: context.now, ...entry, how, ...(person && how !== 'azure' ? { by: person } : {}) });
  };

  if (after.tasks !== before.tasks) {
    const was = new Map(before.tasks.map((task) => [task.id, task]));
    for (const task of after.tasks) {
      const old = was.get(task.id);
      if (old === task) continue;

      // Produção anda pela Subida, que tem o próprio registro; uma tarefa que sobe sem uma Subida também conta.
      for (const environment of ENVIRONMENT_ORDER) {
        const to = task.promotions[environment];
        const from = old?.promotions[environment];
        if (!to || to.status === from?.status) continue;
        if (!old && to.status === 'not-started') continue;
        if (environment === 'prod' && inRelease(after, task.id)) continue;
        add(
          {
            kind: 'promotion',
            environment,
            status: to.status,
            ...(from ? { from: from.status } : {}),
            ...(task.systemId ? { systemId: task.systemId } : {}),
            tasks: [auditTask(task)],
            repositories: repositoriesOf(after, task),
            ...nonEmpty('approvals', approvalsFor(task, environment, to)),
            ...nonEmpty('links', promotionLinks(after, to)),
            ...(to.problem && to.problem !== from?.problem ? { problem: to.problem } : {}),
          },
          promotionHow(from, to, context.now),
        );
      }

      if (old && task.consent && task.consent !== old.consent && (task.consent.at !== old.consent?.at || task.consent.by !== old.consent?.by)) {
        add(
          {
            kind: 'consent',
            environment: 'prod',
            status: 'recorded',
            ...(task.systemId ? { systemId: task.systemId } : {}),
            tasks: [auditTask(task)],
            approvals: [consentApproval(task.consent, task.id)],
          },
          'person',
        );
      }

      if (old && task.clientValidation !== old.clientValidation && (task.clientValidation === 'approved' || task.clientValidation === 'rejected')) {
        add(
          {
            kind: 'client-validation',
            environment: 'hml',
            status: task.clientValidation,
            from: old.clientValidation,
            ...(task.systemId ? { systemId: task.systemId } : {}),
            tasks: [auditTask(task)],
            approvals: [{ kind: 'client-validation', by: task.requestedBy ?? '', at: context.now, taskId: task.id }],
          },
          'person',
        );
      }
    }
  }

  if (after.releases !== before.releases) {
    const was = new Map((before.releases ?? []).map((release) => [release.id, release]));
    for (const release of after.releases ?? []) {
      const old = was.get(release.id);
      if (old?.status === release.status) continue;
      const tasks = release.taskIds.flatMap((id) => {
        const task = after.tasks.find((candidate) => candidate.id === id);
        return task ? [task] : [];
      });
      const links: NonNullable<AuditEntry['links']> = [];
      for (const branch of release.branches) {
        if (branch.pullRequest?.url) links.push({ label: `PR ${branch.pullRequest.id} · ${branch.repository}`, url: branch.pullRequest.url });
      }
      for (const runId of release.runIds ?? []) {
        const run = after.runs.find((each) => each.id === runId);
        if (run?.url) links.push({ label: `Pipeline ${run.azureRunId ?? run.id}`, url: run.url });
      }
      const systemIds = [...new Set(tasks.map((task) => task.systemId).filter((id): id is string => Boolean(id)))];
      add(
        {
          kind: 'release',
          environment: 'prod',
          status: release.status,
          ...(old ? { from: old.status } : {}),
          ...(systemIds.length === 1 ? { systemId: systemIds[0] } : {}),
          tasks: tasks.length > 0 ? tasks.map(auditTask) : release.taskIds.map((id) => ({ id, title: id })),
          release: release.name,
          repositories: release.branches.length > 0 ? release.branches.map((branch) => branch.repository) : [...new Set(tasks.flatMap((task) => repositoriesOf(after, task)))],
          ...nonEmpty('approvals', tasks.flatMap((task) => (task.consent ? [consentApproval(task.consent, task.id)] : []))),
          ...nonEmpty('links', links),
          ...(release.problem && release.problem !== old?.problem ? { problem: release.problem } : {}),
        },
        releaseHow(old, release, context.now),
      );
    }
  }

  return entries;
}

/** O retrato depois de uma mudança, com os registros que ela fez. */
export function withAudit(before: Snapshot, after: Snapshot, context: AuditContext): Snapshot {
  if (after === before || (after.tasks === before.tasks && after.releases === before.releases)) return after;
  const entries = auditChanges(before, after, context);
  if (entries.length === 0) return after;
  return { ...after, audit: [...entries.reverse(), ...(after.audit ?? [])].slice(0, AUDIT_KEEP) };
}

function inRelease(snapshot: Snapshot, taskId: string): boolean {
  return (snapshot.releases ?? []).some((release) => release.taskIds.includes(taskId));
}

function nonEmpty<K extends string, V>(key: K, value: V[] | undefined): Partial<Record<K, V[]>> {
  return value && value.length > 0 ? ({ [key]: value } as Record<K, V[]>) : {};
}

/**
 * Para quem já usava o app antes do histórico: o que as tarefas já dizem
 * (onde cada uma está no ar, e quando) vira os primeiros registros, marcados
 * como recuperados. Quem fez não é inventado.
 */
export function recoverAudit(snapshot: Pick<Snapshot, 'tasks' | 'repositories' | 'runs'>): AuditEntry[] {
  const entries: AuditEntry[] = [];
  for (const task of snapshot.tasks) {
    for (const environment of ENVIRONMENT_ORDER) {
      const promotion = task.promotions[environment];
      if (promotion?.status !== 'live' || !promotion.updatedAt) continue;
      entries.push({
        id: `aud-rec-${task.id}-${environment}`,
        at: promotion.updatedAt,
        kind: 'promotion',
        environment,
        status: 'live',
        how: 'recovered',
        ...(task.systemId ? { systemId: task.systemId } : {}),
        tasks: [auditTask(task)],
        repositories: repositoriesOf(snapshot as Snapshot, task),
        ...nonEmpty('approvals', approvalsFor(task, environment, promotion)),
      });
    }
  }
  return entries.sort((a, b) => b.at.localeCompare(a.at));
}

/** Um registro chegou a algum lugar: no ar, ou falhou. É o que o painel chama de "subida". */
export const isLanding = (entry: AuditEntry): boolean => entry.status === 'live';
export const isFailure = (entry: AuditEntry): boolean => entry.status === 'pipeline-failed' || entry.status === 'failed' || entry.status === 'conflict';

export interface AuditFilter {
  environment?: EnvironmentId | 'all';
  systemId?: string | null;
  /** Só o que chegou a um ambiente (no ar ou falhou), sem os passos do meio. */
  onlyOutcomes?: boolean;
  /** Procura no título, no número do card, no nome da Subida e em quem aprovou. */
  text?: string;
}

const fold = (value: string): string => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

export function filterAudit(entries: readonly AuditEntry[], filter: AuditFilter): AuditEntry[] {
  const words = fold(filter.text ?? '').split(/\s+/).filter(Boolean);
  return entries.filter((entry) => {
    if (filter.environment && filter.environment !== 'all' && entry.environment !== filter.environment) return false;
    if (filter.systemId && entry.systemId && entry.systemId !== filter.systemId) return false;
    if (filter.onlyOutcomes && !isLanding(entry) && !isFailure(entry) && entry.kind !== 'consent' && entry.kind !== 'client-validation') return false;
    if (words.length === 0) return true;
    const haystack = fold(
      [
        ...entry.tasks.flatMap((task) => [task.title, task.cardId === undefined ? '' : String(task.cardId)]),
        entry.release ?? '',
        entry.by ?? '',
        ...(entry.repositories ?? []),
        ...(entry.approvals ?? []).map((approval) => approval.by),
      ].join(' '),
    );
    return words.every((word) => haystack.includes(word));
  });
}

/** Um campo do CSV, entre aspas quando precisa. Uma fórmula nunca começa um campo (Excel). */
function csvField(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[";\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * O histórico como CSV, separado por ponto e vírgula (o Excel em português
 * abre assim), com as palavras que a tela usa.
 */
export function auditCsv(
  entries: readonly AuditEntry[],
  words: {
    header: readonly string[];
    environment: (environment: EnvironmentId) => string;
    what: (entry: AuditEntry) => string;
    how: (entry: AuditEntry) => string;
    approval: (approval: AuditApproval) => string;
  },
): string {
  const rows = [words.header.map(csvField).join(';')];
  for (const entry of entries) {
    rows.push(
      [
        entry.at,
        words.environment(entry.environment),
        words.what(entry),
        entry.tasks.map((task) => (task.cardId === undefined ? task.title : `${task.cardId} ${task.title}`)).join(' | '),
        entry.release ?? '',
        (entry.repositories ?? []).join(', '),
        words.how(entry),
        (entry.approvals ?? []).map(words.approval).join(' | '),
        (entry.links ?? []).map((link) => link.url).join(' '),
        entry.problem ?? '',
      ]
        .map(csvField)
        .join(';'),
    );
  }
  return `${rows.join('\r\n')}\r\n`;
}
