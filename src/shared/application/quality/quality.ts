import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { AcceptanceTests, RepositoryDef, SystemDef, Task, TaskQuality } from '../../domain/model';
import type { PrevalidationProblem } from '../../domain/ai/model';
import { aiTarget, modelFor } from '../../domain/ai/ai-provider';
import { guideText } from '../../domain/ai/agent-guides';
import { variableValue } from '../../domain/connections/variables';
import { changeTask } from '../../domain/connections/connected-state';
import { withTaskSpend } from '../../domain/tasks/cost';
import type { AiSpendKind } from '../../domain/tasks/cost';
import { noteLabel, pickNotes, systemSummary } from '../../domain/brain/brain-search';
import { RISK_HISTORY_DAYS, mergeRiskFacts, scoreRisk } from '../../domain/delivery/risk';
import type { RiskFacts } from '../../domain/delivery/risk';
import { acceptanceModeOf, scenariosFromCriteria } from '../../domain/quality/acceptance';
import { criteriaOf } from '../../domain/ai/spec';
import { impactItems, impactTerms } from '../../domain/quality/impact';
import type { CodeHit } from '../../domain/quality/impact';
import { changeSize, readSplitAnswer, splitByFolder } from '../../domain/quality/size';
import { prLimitOf } from '../../domain/quality/rules';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { t } from '../../presentation/textos';
import { aiOf } from '../ai/ai';
import { ConnectError, PrevalidationError, isAbort } from '../ports';
import type { Services } from '../ports';

/**
 * A qualidade antes da homologação (ideias 7 a 12 do documento "mais
 * entregas, com qualidade e em paralelo"):
 *
 * - **Critérios viram testes**: a IA lê o código (só lendo) e escreve os
 *   cenários e os testes que ainda falham; "Criar os arquivos na branch" os
 *   põe na branch da tarefa, sem commit. Sem IA, os cenários saem das frases.
 * - **Conferir a mudança**: o Git mede o tamanho (a mesma conta da nota de
 *   risco) e procura o que mudou nos outros repositórios deste computador; o
 *   Cérebro diz quais notas falam disso. Nada vai para a IA nem para a rede.
 * - **Como dividir?**: para um PR grande, a IA sugere as partes só pelos
 *   nomes e tamanhos dos arquivos (sem código); sem ela, uma parte por pasta.
 * - A lista de pronto: os itens manuais que a pessoa marca.
 */

export interface QualityHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  timeoutMs?: number;
}

export type QualityActions = Pick<
  MaestroApi,
  'writeAcceptanceTests' | 'stopAcceptanceTests' | 'placeAcceptanceTests' | 'checkChange' | 'markImpactChecked' | 'tickDoneItem' | 'suggestSplit'
> & {
  /** Começa a escrever os testes dos critérios; resolve quando termina, de qualquer jeito. */
  beginAcceptance(taskId: string, options?: { auto?: boolean }): { done: Promise<void> };
  /** A tarefa começou: com CRITERIOS_VIRAM_TESTES=ao-comecar, os critérios viram testes sozinhos. */
  taskStarted(taskId: string): void;
  /** Espera o que está rodando terminar. */
  idle(): Promise<void>;
  dispose(): void;
};

const ACCEPTANCE_TIMEOUT_MS = 10 * 60_000;
const SPLIT_TIMEOUT_MS = 90_000;
const DEFAULT_CREDITS = 50;
/** Por termo, quantos arquivos o Git devolve: o bastante para mostrar quem usa, sem virar uma lista do repositório inteiro. */
const SEARCH_LIMIT = 30;

export function qualityActions(host: QualityHost): QualityActions {
  const { read, write, services } = host;
  const runs = new Map<string, { runId: string; controller: AbortController; done: Promise<void> }>();
  const checking = new Map<string, Promise<void>>();
  let disposed = false;
  const now = (): string => host.context().now;

  function changeQuality(taskId: string, edit: (quality: TaskQuality, task: Task) => TaskQuality): void {
    write(changeTask(read(), taskId, (task) => ({ ...task, quality: edit(task.quality ?? {}, task) })));
  }

  function spend(credits: number, taskId: string, kind: AiSpendKind, snapshot: Snapshot): void {
    if (credits <= 0) return;
    const latest = read();
    const counted = { ...latest, aiUsage: { ...latest.aiUsage, used: latest.aiUsage.used + Math.ceil(credits) } };
    write(withTaskSpend(counted, taskId, { kind, provider: aiTarget(snapshot), credits, at: now() }));
  }

  function scope(snapshot: Snapshot, taskId: string): { task: Task; system?: SystemDef; repositories: RepositoryDef[] } {
    const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
    if (!task) throw new Error(`Unknown task "${taskId}".`);
    const system = snapshot.systems.find((candidate) => candidate.id === task.systemId);
    const repositories = system ? snapshot.repositories.filter((repository) => system.repositoryIds.includes(repository.id) && repository.localPath) : [];
    return { task, system, repositories };
  }

  /** Os repositórios da tarefa com clone neste computador e a branch dela. */
  function branchesOf(snapshot: Snapshot, task: Task): Array<{ repository: RepositoryDef; branch: string }> {
    return task.repositories.flatMap((entry) => {
      const repository = snapshot.repositories.find((candidate) => candidate.id === entry.repositoryId && candidate.localPath);
      return repository && entry.branch ? [{ repository, branch: entry.branch }] : [];
    });
  }

  /* ----------------------------------------- critérios viram testes */

  function readingProblem(error: unknown, timedOut: boolean): PrevalidationProblem {
    if (timedOut) return 'timeout';
    if (error instanceof PrevalidationError) return error.kind;
    if (error instanceof ConnectError && error.kind === 'copilot-policy') return 'policy';
    if (error instanceof ConnectError && error.kind === 'offline') return 'offline';
    return 'unexpected';
  }

  function setAcceptance(taskId: string, runId: string, edit: (current: AcceptanceTests) => AcceptanceTests, history?: string): void {
    write(
      changeTask(read(), taskId, (task) => {
        const current = task.quality?.acceptance;
        if (!current || current.runId !== runId) return task;
        return {
          ...task,
          quality: { ...task.quality, acceptance: edit(current) },
          ...(history ? { history: [{ at: now(), text: history }, ...task.history] } : {}),
        };
      }),
    );
  }

  function beginAcceptance(taskId: string, options: { auto?: boolean } = {}): { done: Promise<void> } {
    const snapshot = read();
    const { task, system, repositories } = scope(snapshot, taskId);
    const runId = host.context().newId('ac');
    const startedAt = now();
    const a = t.quality.acceptance;
    changeQuality(taskId, (quality) => ({ ...quality, acceptance: { runId, status: 'running', startedAt, progress: a.reading, scenarios: [], files: [] } }));

    const ai = snapshot.features.ai ? aiOf(services, snapshot)?.service : undefined;
    // Sem a IA (ou sem poder ler o código): os cenários saem das frases dos critérios, sem arquivos.
    if (!ai?.writeAcceptanceTests || !system?.aiAllowed || repositories.length === 0) {
      const scenarios = scenariosFromCriteria(criteriaOf(task), { given: a.rulesGiven, when: a.rulesWhen });
      setAcceptance(
        taskId,
        runId,
        (current) => ({ ...current, status: 'done', by: 'rules', finishedAt: now(), progress: undefined, scenarios, files: [] }),
        a.history.written(scenarios.length, 0),
      );
      return { done: Promise.resolve() };
    }

    runs.get(taskId)?.controller.abort();
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, host.timeoutMs ?? ACCEPTANCE_TIMEOUT_MS);

    const followUps = snapshot.pending.filter((item) => item.taskId === task.id).map((item) => item.text);
    const summary = systemSummary(snapshot.brain, system.id);
    const inSummary = new Set(summary.map((note) => note.id));
    const matching = pickNotes(snapshot.brain, {
      systemId: system.id, systemName: system.name,
      repositoryIds: repositories.map((repository) => repository.id),
      text: [task.title, task.summary, ...criteriaOf(task), ...followUps].join('\n'),
      exclude: inSummary,
    });
    const instructions = guideText(snapshot.settings, 'tester');
    let last = 0;
    const progress = (text: string): void => {
      const at = Date.now();
      if (at - last < 700) return;
      last = at;
      setAcceptance(taskId, runId, (current) => (current.status === 'running' ? { ...current, progress: text } : current));
    };

    const done = ai
      .writeAcceptanceTests(
        {
          task: { title: task.title, summary: task.summary, acceptance: criteriaOf(task), requestedBy: task.requestedBy, followUps },
          systemName: system.name,
          notes: [...summary, ...matching].map((note) => ({ id: note.id, text: note.text, label: noteLabel(note), ...(inSummary.has(note.id) ? { summary: true } : {}) })),
          repositories: repositories.map((repository) => ({ name: repository.name, path: repository.localPath, branch: repository.localBranch })),
          model: modelFor(snapshot, 'tester'),
          maxCredits: Number(variableValue(snapshot.variables, 'COPILOT_LIMITE_CREDITOS')) || DEFAULT_CREDITS,
          ...(instructions ? { instructions } : {}),
        },
        progress,
        controller.signal,
      )
      .then((answer) => {
        if (controller.signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
        setAcceptance(
          taskId,
          runId,
          (current) => ({
            ...current,
            status: 'done',
            by: 'ai',
            finishedAt: now(),
            progress: undefined,
            ...(answer.framework ? { framework: answer.framework } : {}),
            scenarios: answer.scenarios,
            files: answer.files,
            credits: answer.credits,
            model: answer.model,
          }),
          a.history.written(answer.scenarios.length, answer.files.length),
        );
        spend(answer.credits, taskId, 'test-plan', snapshot);
      })
      .catch((error: unknown) => {
        if (error instanceof PrevalidationError) spend(error.credits, taskId, 'test-plan', snapshot);
        if (!timedOut && (controller.signal.aborted || isAbort(error))) {
          setAcceptance(taskId, runId, (current) => ({ ...current, status: disposed ? 'interrupted' : 'cancelled', progress: undefined, finishedAt: now() }));
          return;
        }
        setAcceptance(taskId, runId, (current) => ({ ...current, status: 'failed', progress: undefined, finishedAt: now(), problem: readingProblem(error, timedOut) }), a.history.failed);
      })
      .finally(() => {
        clearTimeout(timer);
        if (runs.get(taskId)?.runId === runId) runs.delete(taskId);
      });
    runs.set(taskId, { runId, controller, done });
    void options;
    return { done };
  }

  async function placeAcceptanceTests(taskId: string): Promise<void> {
    const snapshot = read();
    const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
    const acceptance = task?.quality?.acceptance;
    if (!task || acceptance?.status !== 'done' || acceptance.files.length === 0) throw new Error('This task has no acceptance tests to place.');
    const writeFiles = services.repos?.writeFiles?.bind(services.repos);
    if (!writeFiles) throw new Error('writeFiles is not available.');
    const written: Array<{ repository: string; path: string }> = [];
    const kept: Array<{ repository: string; path: string }> = [];
    const notOpen: string[] = [];
    for (const { repository, branch } of branchesOf(snapshot, task)) {
      const files = acceptance.files.filter((file) => file.repository === repository.name);
      if (files.length === 0) continue;
      const result = await writeFiles({ path: repository.localPath, branch, files: files.map(({ path, content }) => ({ path, content })) });
      if (!result.open) {
        notOpen.push(repository.name);
        continue;
      }
      written.push(...result.written.map((path) => ({ repository: repository.name, path })));
      kept.push(...result.kept.map((path) => ({ repository: repository.name, path })));
    }
    // Um repositório dos testes que a tarefa não tem branch: conta como não aberto, para a pessoa saber.
    for (const name of new Set(acceptance.files.map((file) => file.repository))) {
      if (!branchesOf(snapshot, task).some(({ repository }) => repository.name === name) && !notOpen.includes(name)) notOpen.push(name);
    }
    setAcceptance(
      taskId,
      acceptance.runId,
      (current) => ({ ...current, placed: { at: now(), written, kept, notOpen } }),
      written.length > 0 ? t.quality.acceptance.history.placed(written.length) : undefined,
    );
  }

  /* ------------------------------------------------ conferir a mudança */

  async function measure(taskId: string): Promise<void> {
    const snapshot = read();
    const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
    if (!task) throw new Error(`Unknown task "${taskId}".`);
    const repos = services.repos;
    const places = branchesOf(snapshot, task);
    if (places.length === 0 || !repos) return;

    // O tamanho: a mesma conta da nota de risco, da branch para a de desenvolvimento.
    const parts: RiskFacts[] = [];
    const changed: Array<{ repository: string; files: string[] }> = [];
    let diff = '';
    for (const { repository, branch } of places) {
      const target = repository.environmentBranches.dev || repository.baseBranch;
      if (repos.riskFacts && target) {
        try {
          const found = await repos.riskFacts({ path: repository.localPath, repository: repository.name, source: branch, target, historyDays: RISK_HISTORY_DAYS });
          parts.push({ ...found, historyDays: RISK_HISTORY_DAYS, unmeasured: [] });
        } catch {
          parts.push({ files: [], bugFixes: {}, historyDays: RISK_HISTORY_DAYS, unmeasured: [repository.name] });
        }
      }
      if (repos.workingChanges) {
        const work = await repos.workingChanges({ path: repository.localPath, branch, base: target }).catch(() => ({ files: [] as string[], diff: '' }));
        changed.push({ repository: repository.name, files: work.files });
        diff += `${work.diff}\n`;
      }
    }
    const facts = mergeRiskFacts(parts);
    const at = now();
    if (facts.files.length > 0) {
      const risk = scoreRisk(facts, { at, environment: 'dev' });
      changeQuality(taskId, (quality) => ({ ...quality, size: changeSize(facts.files, risk, at) }));
    }

    // Quem é afetado: os termos do diff, procurados nos clones deste computador, e o Cérebro.
    const files = changed.flatMap((each) => each.files);
    const sizeFiles = facts.files.map((file) => file.path);
    const allFiles = files.length > 0 ? files : sizeFiles;
    if (allFiles.length === 0) return;
    const terms = impactTerms(diff, allFiles);
    const hits: CodeHit[] = [];
    const unmeasured: string[] = [];
    if (terms.length > 0 && repos.searchCode) {
      for (const repository of snapshot.repositories) {
        if (!repository.localPath) {
          unmeasured.push(repository.name);
          continue;
        }
        const found = await repos.searchCode({ path: repository.localPath, terms }).catch(() => null);
        if (!found) {
          unmeasured.push(repository.name);
          continue;
        }
        hits.push(...found.slice(0, SEARCH_LIMIT * terms.length).map((hit) => ({ repository: repository.name, term: hit.term, path: hit.path })));
      }
    }
    const latest = read();
    const items = impactItems(
      {
        changed: changed.length > 0 ? changed : places.map(({ repository }) => ({ repository: repository.name, files: facts.files.filter((file) => file.repository === repository.name).map((file) => file.path) })),
        terms,
        hits,
        notes: latest.brain,
        systems: latest.systems,
        repositories: latest.repositories,
        ...(task.systemId ? { systemId: task.systemId } : {}),
      },
      { code: t.quality.impact.code },
    );
    const before = task.quality?.impact;
    // O que já foi conferido continua conferido enquanto a lista é a mesma.
    const same = before?.checkedAt && before.items.length === items.length && before.items.every((item, index) => item.path === items[index]?.path && item.text === items[index]?.text);
    changeQuality(taskId, (quality) => ({
      ...quality,
      impact: { at, changedFiles: allFiles.length, terms, items, unmeasured, ...(same ? { checkedAt: before.checkedAt } : {}) },
    }));
  }

  async function checkChange(taskId: string): Promise<void> {
    const running = checking.get(taskId);
    if (running) return running;
    const work = measure(taskId).finally(() => checking.delete(taskId));
    checking.set(taskId, work);
    return work;
  }

  /* --------------------------------------------------------- dividir */

  async function suggestSplit(taskId: string): Promise<void> {
    const snapshot = read();
    const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
    if (!task) throw new Error(`Unknown task "${taskId}".`);
    if (!task.quality?.size) await checkChange(taskId);
    const latest = read();
    const size = latest.tasks.find((candidate) => candidate.id === taskId)?.quality?.size;
    if (!size) return;
    const s = t.quality.size;
    const at = now();
    // Os arquivos com tamanho: os maiores que foram guardados bastam para as partes.
    const files = size.biggest.map((file) => ({ repository: file.repository, path: file.path, added: file.lines, removed: 0 }));
    const plain = splitByFolder(size, files, at, { part: s.splitPart, rest: s.splitRest, why: s.splitWhy });
    const ai = latest.features.ai ? aiOf(services, latest)?.service : undefined;
    let suggestion = plain;
    if (ai?.assist) {
      try {
        const asked = await ai.assist(
          {
            kind: 'split-pr',
            task: { title: task.title, summary: task.summary, acceptance: task.acceptance },
            files: size.biggest,
            limit: prLimitOf(latest.variables),
            model: modelFor(latest, 'writer'),
          },
          AbortSignal.timeout(SPLIT_TIMEOUT_MS),
        );
        spend(asked.credits, taskId, 'assist', latest);
        const parts = readSplitAnswer(asked.answer);
        if (parts) suggestion = { at, by: 'ai', parts, credits: asked.credits, model: asked.model };
      } catch {
        suggestion = plain;
      }
    }
    changeQuality(taskId, (quality) => ({ ...quality, split: suggestion }));
  }

  return {
    async writeAcceptanceTests(taskId) {
      beginAcceptance(taskId);
    },
    async stopAcceptanceTests(taskId) {
      runs.get(taskId)?.controller.abort();
    },
    placeAcceptanceTests,
    checkChange,
    async markImpactChecked(taskId, checked) {
      changeQuality(taskId, (quality) => (quality.impact ? { ...quality, impact: { ...quality.impact, ...(checked ? { checkedAt: now() } : { checkedAt: undefined }) } } : quality));
    },
    async tickDoneItem(taskId, itemId, done) {
      changeQuality(taskId, (quality) => {
        const ticks = new Set(quality.doneTicks ?? []);
        if (done) ticks.add(itemId);
        else ticks.delete(itemId);
        return { ...quality, doneTicks: [...ticks] };
      });
    },
    suggestSplit,
    beginAcceptance,
    taskStarted(taskId) {
      const snapshot = read();
      const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
      if (!task || task.acceptance.length === 0 || task.quality?.acceptance) return;
      if (acceptanceModeOf(variableValue(snapshot.variables, 'CRITERIOS_VIRAM_TESTES')) !== 'ao-comecar') return;
      // Só com a IA lendo o código: os cenários pelas frases ficam para quando a pessoa pedir.
      const system = snapshot.systems.find((candidate) => candidate.id === task.systemId);
      if (!snapshot.features.ai || !system?.aiAllowed) return;
      try {
        beginAcceptance(taskId, { auto: true });
      } catch {
        // A tarefa sumiu nesse meio-tempo: nada a fazer.
      }
    },
    async idle() {
      await Promise.allSettled([...[...runs.values()].map((run) => run.done), ...checking.values()]);
    },
    dispose() {
      disposed = true;
      for (const run of runs.values()) run.controller.abort();
    },
  };
}
