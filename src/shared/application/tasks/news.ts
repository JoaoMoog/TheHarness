import type { MaestroApi, Snapshot } from '../../contracts/api';
import { withOutsideSpend } from '../../domain/costs/spend-log';
import type { CardChangeAi, Task } from '../../domain/model';
import { modelFor } from '../../domain/ai/ai-provider';
import { cardChangeOf, readCardChangeAnswer, textChanged, withCardChangeSeen } from '../../domain/tasks/card-change';
import { actionable, buildNews, newsKey, newsSince, readBriefingAnswer } from '../../domain/tasks/news';
import type { BriefingAi, NewsItem } from '../../domain/tasks/news';
import { variableValue } from '../../domain/connections/variables';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { dayAndTime } from '../../presentation/format/dates';
import { newsLine } from '../../presentation/format/news';
import { t } from '../../presentation/textos';
import { aiOf } from '../ai/ai';
import { ConnectError } from '../ports';
import type { Services } from '../ports';

/**
 * "Novidades": sem a pessoa pedir, a IA resume o que mudou desde a última
 * visita e diz por onde começar; e explica, em linguagem simples, o que mudou
 * no texto de um card. Só vão para ela títulos e textos de cards (nunca código),
 * e nada de um sistema em que a pessoa não deixou a IA ler. Desligado
 * (`RESUMO_IA=desligado`) ou sem IA, a tela mostra a mesma lista, na ordem do app.
 */

export interface NewsHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  timeoutMs?: number;
}

export type NewsActions = Pick<MaestroApi, 'refreshNews' | 'seenNews' | 'seenCardChange'> & {
  /** Espera o que está em andamento terminar. */
  idle(): Promise<void>;
  dispose(): void;
};

const NEWS_TIMEOUT_MS = 90_000;
/** Um resumo que falhou é tentado de novo, para as mesmas novidades, só depois disto. */
const RETRY_AFTER_MS = 10 * 60_000;

export function newsActions(host: NewsHost): NewsActions {
  const { read, write, services } = host;
  const working = new Map<string, { controller: AbortController; done: Promise<void> }>();
  let disposed = false;

  const now = (): Date => new Date(host.context().now);
  const on = (snapshot: Snapshot): boolean => variableValue(snapshot.variables, 'RESUMO_IA') !== 'desligado';

  function spend(credits: number): void {
    if (credits <= 0) return;
    const current = read();
    write(withOutsideSpend({ ...current, aiUsage: { ...current.aiUsage, used: current.aiUsage.used + Math.ceil(credits) } }, 'news', credits, host.context().now));
  }

  /** A IA pode ler o que é deste sistema: sem sistema, ou num em que a pessoa deixou. */
  function allowed(snapshot: Snapshot, systemId: string | undefined): boolean {
    if (!systemId) return true;
    return snapshot.systems.find((system) => system.id === systemId)?.aiAllowed !== false;
  }

  function systemOfItem(snapshot: Snapshot, item: NewsItem): string | undefined {
    if ('taskId' in item && item.taskId) return snapshot.tasks.find((task) => task.id === item.taskId)?.systemId;
    if (item.kind === 'build-broke') {
      const run = snapshot.runs.find((candidate) => candidate.id === item.runId);
      return snapshot.pipelines.find((pipeline) => pipeline.id === run?.pipelineId)?.systemId;
    }
    if (item.kind === 'review-waiting') {
      const request = snapshot.reviewRequests?.find((candidate) => candidate.id === item.requestId);
      const repository = snapshot.repositories.find((candidate) => candidate.name === request?.repository);
      return snapshot.systems.find((system) => repository && system.repositoryIds.includes(repository.id))?.id;
    }
    return undefined;
  }

  function track(key: string, work: (signal: AbortSignal) => Promise<void>): void {
    if (working.has(key)) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(host.timeoutMs ?? NEWS_TIMEOUT_MS)]);
    const done = work(signal)
      .catch(() => undefined)
      .finally(() => {
        if (working.get(key)?.controller === controller) working.delete(key);
      });
    working.set(key, { controller, done });
  }

  /* ------------------------------------------------------------- o resumo */

  function setBriefingAi(ai: BriefingAi | undefined): void {
    const current = read();
    const { ai: _old, ...rest } = current.briefing ?? {};
    write({ ...current, briefing: ai ? { ...rest, ai } : rest });
  }

  function summarize(systemId: string | null): void {
    const snapshot = read();
    const ai = aiOf(services, snapshot)?.service;
    if (!on(snapshot) || !ai?.writeBriefing) return;
    const since = newsSince(snapshot.briefing, now());
    const items = buildNews(snapshot, since, systemId);
    if (!items.some(actionable)) return;
    const key = `${systemId ?? '*'}:${newsKey(items)}`;
    const last = snapshot.briefing?.ai;
    if (last?.key === key && (last.status !== 'failed' || now().getTime() - new Date(last.at).getTime() < RETRY_AFTER_MS)) return;

    const lines = items
      .filter((item) => allowed(snapshot, systemOfItem(snapshot, item)))
      .flatMap((item) => {
        const line = newsLine(item, snapshot);
        return line ? [{ id: item.id, text: `${line.title}: ${line.reason}` }] : [];
      });
    if (lines.length === 0) return;
    const focus = snapshot.focus ? snapshot.tasks.find((task) => task.id === snapshot.focus?.taskId)?.title : undefined;
    const at = host.context().now;
    setBriefingAi({ key, status: 'running', at });
    const stillMine = (): boolean => read().briefing?.ai?.key === key && read().briefing?.ai?.at === at;

    track(`briefing:${key}`, async (signal) => {
      try {
        const asked = await ai.writeBriefing!(
          { since: dayAndTime(since.toISOString(), now()).toLowerCase(), ...(focus ? { focus } : {}), items: lines, model: modelFor(read(), 'writer') },
          signal,
        );
        spend(asked.credits);
        if (disposed || !stillMine()) return;
        const answer = readBriefingAnswer(asked.answer, new Set(lines.map((line) => line.id)));
        setBriefingAi(
          answer
            ? { key, status: 'done', at, ...answer, credits: asked.credits, model: asked.model }
            : { key, status: 'failed', at, problem: t.news.problem.unexpected, credits: asked.credits },
        );
      } catch (error) {
        if (disposed || !stillMine()) return;
        setBriefingAi({ key, status: 'failed', at, problem: error instanceof ConnectError && error.kind === 'offline' ? t.news.problem.offline : t.news.problem.unexpected });
      }
    });
  }

  /* ----------------------------------------------------- o card mudou */

  function changeTask(taskId: string, change: (task: Task) => Task): void {
    const current = read();
    write({ ...current, tasks: current.tasks.map((task) => (task.id === taskId ? change(task) : task)) });
  }

  function setCardAi(taskId: string, since: string, ai: CardChangeAi): void {
    // Só vale para a mesma mudança: uma que chegou no meio pede outra leitura.
    changeTask(taskId, (task) => (task.cardChange?.since === since ? { ...task, cardChange: { ...task.cardChange, ai } } : task));
  }

  function explainCardChanges(): void {
    const snapshot = read();
    const ai = aiOf(services, snapshot)?.service;
    if (!on(snapshot) || !ai?.explainCardChange) return;
    for (const task of snapshot.tasks) {
      const change = task.cardChange;
      const diff = cardChangeOf(task);
      const retry = change?.ai?.status === 'failed' && now().getTime() - new Date(change.ai.at).getTime() >= RETRY_AFTER_MS;
      if (!change || !diff || (change.ai && !retry) || !textChanged(diff) || !allowed(snapshot, task.systemId)) continue;
      const taskId = task.id;
      const since = change.since;
      const at = host.context().now;
      setCardAi(taskId, since, { status: 'running', at });
      track(`card:${taskId}:${since}`, async (signal) => {
        try {
          const asked = await ai.explainCardChange!(
            {
              task: { title: task.title, stage: t.stage[task.stage] },
              before: { title: change.before.title, summary: change.before.summary, acceptance: change.before.acceptance },
              after: { title: task.title, summary: task.summary, acceptance: task.acceptance },
              model: modelFor(read(), 'writer'),
            },
            signal,
          );
          spend(asked.credits);
          if (disposed) return;
          const answer = readCardChangeAnswer(asked.answer);
          setCardAi(
            taskId,
            since,
            answer
              ? { status: 'done', at, ...answer, credits: asked.credits, model: asked.model }
              : { status: 'failed', at, problem: t.cardChange.problem.unexpected, credits: asked.credits },
          );
        } catch (error) {
          if (disposed) return;
          setCardAi(taskId, since, { status: 'failed', at, problem: error instanceof ConnectError && error.kind === 'offline' ? t.cardChange.problem.offline : t.cardChange.problem.unexpected });
        }
      });
    }
  }

  return {
    async refreshNews(systemId = null) {
      if (disposed) return;
      explainCardChanges();
      summarize(systemId);
    },
    async seenNews() {
      const current = read();
      const at = host.context().now;
      write({
        ...current,
        briefing: { seenAt: at },
        tasks: current.tasks.some((task) => task.cardChange) ? current.tasks.map(withCardChangeSeen) : current.tasks,
      });
    },
    async seenCardChange(taskId) {
      const at = host.context().now;
      changeTask(taskId, (task) => (task.cardChange ? { ...withCardChangeSeen(task), history: [{ at, text: t.cardChange.history }, ...task.history] } : task));
    },
    async idle() {
      await Promise.all([...working.values()].map((each) => each.done));
    },
    dispose() {
      disposed = true;
      for (const { controller } of working.values()) controller.abort();
    },
  };
}
