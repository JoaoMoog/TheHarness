import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { FinishedWork } from '../../domain/model';
import { withOutsideSpend } from '../../domain/costs/spend-log';
import { monthAllowance } from '../../domain/costs/budget';
import { basicModel } from '../../domain/tasks/teams';
import { variableValue } from '../../domain/connections/variables';
import { healthConfig } from '../../domain/delivery/health';
import { candidatesFor } from '../../domain/tasks/estimate';
import {
  cloudwatchPattern,
  datadogQuery,
  emptyResearch,
  hoursHint,
  looksLikeBug,
  rankCodeHits,
  rankSimilar,
  repeatedRequests,
  subjectWords,
  tablesFor,
} from '../../domain/tasks/card-research';
import type { CardResearch, CodeFinding, CodeHit, LogHit, ResearchState, TableHit } from '../../domain/tasks/card-research';
import { jsonIn } from '../../domain/checkin/answers';
import { discardInboxItem } from '../../domain/tasks/transitions';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { redactSecrets } from '../../kernel/redact';
import { aiOf } from '../ai/ai';
import type { Services } from '../ports';

/**
 * "Cards que chegam prontos" (17/12): a busca do agente enquanto a pessoa
 * confere o rascunho (`domain/tasks/card-research`). Tudo aqui só lê: o board
 * do Azure, os pedidos, o código do disco (git grep), o nome das tabelas dos
 * bancos e os logs de produção. Cada lugar tem um tempo curto: o que não
 * responde a tempo fica de fora, e o rascunho continua.
 */

export interface CardResearchHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  /** As entregas terminadas, para "Horas com prova". */
  history?: () => Promise<FinishedWork[]>;
}

export type CardResearchActions = Pick<MaestroApi, 'researchCard' | 'commentOnExistingCard'>;

/** Quanto cada lugar pode levar: a pessoa está com o modal aberto. */
const SOURCE_TIMEOUT_MS = 12_000;
/** A IA lendo os trechos do código. */
const AI_TIMEOUT_MS = 30_000;
/** Os logs de produção olhados para trás. */
const LOG_DAYS = 7;
/** Linhas de cada arquivo que vão para a IA. */
const LINES_PER_FILE = 6;

/** Espera no máximo `ms`; passado isso, `undefined` (e quem chamou segue sem). */
async function inTime<T>(work: (signal: AbortSignal) => Promise<T>, ms = SOURCE_TIMEOUT_MS): Promise<T | undefined> {
  const signal = AbortSignal.timeout(ms);
  return Promise.race([
    work(signal),
    new Promise<undefined>((resolve) => signal.addEventListener('abort', () => resolve(undefined), { once: true })),
  ]);
}

export function cardResearchActions(host: CardResearchHost): CardResearchActions {
  const { read, write, services } = host;
  const now = (): string => host.context().now;

  return {
    async researchCard(input) {
      const snapshot = read();
      const at = now();
      const research = emptyResearch(at, 'none');
      const states = research.states;
      const text = `${input.title} ${input.summary}`.slice(0, 2000);
      const words = subjectWords(`${input.title} ${input.title} ${input.summary}`);
      const system = snapshot.systems.find((each) => each.id === input.systemId);
      const org = variableValue(snapshot.variables, 'AZURE_DEVOPS_ORG');
      const project = system?.cards.azureProject;

      const board = async (): Promise<void> => {
        if (!services.azure?.similarCards || !org || !project || words.length === 0) {
          states.board = services.azure && org ? 'none' : 'off';
          research.similar = rankSimilar(input.title, [], snapshot.tasks, input.type);
          if (research.similar.length > 0) states.board = 'found';
          return;
        }
        try {
          const found = await inTime((signal) => services.azure!.similarCards!(org, project, words, signal));
          research.similar = rankSimilar(input.title, found ?? [], snapshot.tasks, input.type);
          states.board = research.similar.length > 0 ? 'found' : found ? 'none' : 'failed';
        } catch {
          research.similar = rankSimilar(input.title, [], snapshot.tasks, input.type);
          states.board = research.similar.length > 0 ? 'found' : 'failed';
        }
      };

      const requests = async (): Promise<void> => {
        research.repeated = repeatedRequests(text, snapshot.inbox, input.inboxId);
        states.requests = research.repeated.length > 0 ? 'found' : 'none';
      };

      const code = async (): Promise<void> => {
        const repos = (system?.repositoryIds ?? [])
          .map((id) => snapshot.repositories.find((each) => each.id === id))
          .filter((each): each is NonNullable<typeof each> => Boolean(each?.localPath));
        if (!services.repos?.grepCode || repos.length === 0 || words.length === 0) {
          states.code = 'off';
          return;
        }
        try {
          const hits: CodeHit[] = [];
          for (const repository of repos.slice(0, 3)) {
            const found = await inTime((signal) => services.repos!.grepCode!({ path: repository.localPath, words, signal }));
            for (const hit of found ?? []) hits.push({ repository: repository.name, path: hit.path, words: hit.words, lines: hit.lines.map((line) => redactSecrets(line).slice(0, 200)) });
          }
          const ranked = rankCodeHits(hits);
          if (ranked.length === 0) return;
          const rules: CodeFinding = { files: ranked.map((hit) => ({ repository: hit.repository, path: hit.path })), by: 'rules' };
          research.code = (system?.aiAllowed ? await withAi(ranked) : null) ?? rules;
          states.code = 'found';
        } catch {
          states.code = 'failed';
        }
      };

      /** A IA lê os trechos (só com o sistema liberado para ela): diz quais mudam, por quê, e o risco. */
      const withAi = async (hits: readonly CodeHit[]): Promise<CodeFinding | null> => {
        const latest = read();
        const ai = latest.features.ai ? aiOf(services, latest) : null;
        const month = monthAllowance(latest, new Date(now()));
        if (!ai?.service.assist || month?.over) return null;
        try {
          const answer = await ai.service.assist(
            {
              kind: 'card-code',
              card: { title: redactSecrets(input.title), summary: redactSecrets(input.summary.slice(0, 1200)), ...(input.type ? { type: input.type } : {}) },
              files: hits.map((hit) => ({ repository: hit.repository, path: hit.path, lines: hit.lines.slice(0, LINES_PER_FILE) })),
              model: basicModel(latest),
            },
            AbortSignal.timeout(AI_TIMEOUT_MS),
          );
          if (answer.credits > 0) {
            const after = read();
            write(withOutsideSpend({ ...after, aiUsage: { ...after.aiUsage, used: after.aiUsage.used + Math.ceil(answer.credits) } }, 'organize', answer.credits, now()));
          }
          return readCodeAnswer(typeof answer.answer === 'string' ? jsonIn(answer.answer) : answer.answer, hits);
        } catch {
          return null;
        }
      };

      const database = async (): Promise<void> => {
        // Só os bancos que os agentes podem consultar; produção só com o "entendo" da pessoa. Desenvolvimento e homologação primeiro.
        const order = { dev: 0, hml: 1, prod: 2 } as const;
        const allowed = (snapshot.databases ?? [])
          .filter((each) => each.agents && (each.environment !== 'prod' || each.productionOkAt))
          .sort((a, b) => order[a.environment] - order[b.environment])
          .slice(0, 2);
        if (!services.databases || allowed.length === 0 || words.length === 0) {
          states.database = 'off';
          return;
        }
        try {
          const tables: TableHit[] = [];
          for (const each of allowed) {
            const all = await inTime((signal) => services.databases!.tables({ database: each, signal }));
            for (const table of tablesFor(words, all ?? [])) {
              if (tables.some((seen) => seen.table === table.name)) continue;
              const name = table.schema ? `${table.schema}.${table.name}` : table.name;
              const columns = await inTime((signal) => services.databases!.columns({ database: each, table: name, signal })).catch(() => undefined);
              tables.push({
                databaseId: each.id,
                database: each.name,
                environment: each.environment,
                table: name,
                columns: (columns ?? []).map((column) => column.name).slice(0, 12),
                ...(table.rows !== undefined ? { rows: table.rows } : {}),
              });
            }
          }
          research.tables = tables.slice(0, 4);
          states.database = research.tables.length > 0 ? 'found' : 'none';
        } catch {
          states.database = 'failed';
        }
      };

      const logs = async (): Promise<void> => {
        if (!looksLikeBug(input.type, `${input.title} ${input.summary} ${input.said ?? ''}`)) {
          states.logs = 'off';
          return;
        }
        const to = new Date(now());
        const from = new Date(to.getTime() - LOG_DAYS * 86_400_000);
        const since = from.toISOString();
        const found: LogHit[] = [];
        let tried = false;
        let failed = false;
        const datadogOn = snapshot.connections.find((connection) => connection.id === 'datadog')?.status === 'connected';
        if (services.datadog && datadogOn && words.length > 0) {
          tried = true;
          const query = datadogQuery(words, variableValue(snapshot.variables, 'DATADOG_AMBIENTE')?.trim() || undefined);
          try {
            const got = await inTime(() => services.datadog!.errorLogs({ query, from: since, to: to.toISOString() }));
            if (got && got.count > 0) found.push({ source: 'datadog', where: query, count: got.count, more: got.more, samples: got.samples.slice(0, 3).map((line) => redactSecrets(line).slice(0, 300)), since });
          } catch {
            failed = true;
          }
        }
        const groups = healthConfig(snapshot.variables).logGroups.slice(0, 2);
        if (services.health?.available() && groups.length > 0 && words.length > 0) {
          tried = true;
          for (const group of groups) {
            try {
              const got = await inTime(() => services.health!.logErrors({ group, pattern: cloudwatchPattern(words), from: since, to: to.toISOString() }));
              if (got && got.count > 0) found.push({ source: 'cloudwatch', where: group, count: got.count, more: got.more, samples: got.samples.slice(0, 3).map((line) => redactSecrets(line).slice(0, 300)), since });
            } catch {
              failed = true;
            }
          }
        }
        research.logs = found;
        // A última Subida que foi ao ar com tarefa deste sistema: o que mudou antes do erro.
        const live = (snapshot.releases ?? [])
          .filter((release) => release.status === 'live' && release.taskIds.some((id) => snapshot.tasks.find((task) => task.id === id)?.systemId === input.systemId))
          .sort((a, b) => (b.updatedAt ?? b.createdAt).localeCompare(a.updatedAt ?? a.createdAt))[0];
        if (live) research.release = { id: live.id, name: live.name, at: live.updatedAt ?? live.createdAt };
        states.logs = found.length > 0 || live ? 'found' : !tried ? 'off' : failed ? 'failed' : 'none';
      };

      const history = async (): Promise<void> => {
        if (!host.history) {
          states.history = 'off';
          return;
        }
        try {
          const items = (await inTime(() => host.history!())) ?? [];
          const similar = candidatesFor({ title: input.title, summary: input.summary, ...(input.type ? { type: input.type } : {}), ...(input.systemId ? { systemId: input.systemId } : {}), ...(project ? { project } : {}) }, items, 5);
          const hint = hoursHint(similar);
          if (hint) research.hours = hint;
          states.history = hint ? 'found' : 'none';
        } catch {
          states.history = 'failed';
        }
      };

      await Promise.all([board(), requests(), code(), database(), logs(), history()]);
      return research satisfies CardResearch;
    },

    async commentOnExistingCard({ cardId, text, inboxId }) {
      const snapshot = read();
      const org = variableValue(snapshot.variables, 'AZURE_DEVOPS_ORG');
      const azure = services.azure;
      if (!azure || !org) throw new Error('O Azure DevOps não está ligado.');
      const card = await azure.card(org, cardId);
      const html = redactSecrets(text)
        .split(/\r?\n/)
        .filter((line) => line.trim())
        .map((line) => `<p>${line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`)
        .join('');
      await azure.saveComment(org, card.project, cardId, html);
      // O pedido agora vive no card que já existia: ele sai de "Minhas tarefas".
      if (inboxId && read().inbox.some((item) => item.id === inboxId)) write(discardInboxItem(read(), inboxId));
      return card.url ? { url: card.url } : {};
    },
  };
}

/** O que a IA disse dos arquivos: só arquivos que foram mandados, com o porquê curto. `null`: nada aproveitável. */
export function readCodeAnswer(raw: unknown, sent: readonly CodeHit[]): CodeFinding | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as { files?: unknown; risk?: unknown };
  if (!Array.isArray(value.files)) return null;
  const known = new Set(sent.map((hit) => `${hit.repository}\u0000${hit.path}`));
  const files: CodeFinding['files'] = [];
  for (const entry of value.files) {
    if (!entry || typeof entry !== 'object') continue;
    const { repository, path, why } = entry as Record<string, unknown>;
    if (typeof repository !== 'string' || typeof path !== 'string' || !known.has(`${repository}\u0000${path}`)) continue;
    const reason = typeof why === 'string' ? redactSecrets(why.replace(/\s+/g, ' ').trim()).slice(0, 160) : '';
    files.push({ repository, path, ...(reason ? { why: reason } : {}) });
    if (files.length >= 5) break;
  }
  if (files.length === 0) return null;
  const risk = typeof value.risk === 'string' ? redactSecrets(value.risk.replace(/\s+/g, ' ').trim()).slice(0, 240) : '';
  return { files, ...(risk ? { risk } : {}), by: 'ai' };
}

export type { ResearchState };
