import type { MaestroApi, RunPipelineInput, Snapshot } from '../../contracts/api';
import type { PipelineRun, Task } from '../../domain/model';
import type { ChatRequest } from '../../domain/chat/model';
import {
  canJoinLane,
  devAddresses,
  devCheckByRules,
  devStageOf,
  devUrlOf,
  laneActive,
  laneBusy,
  laneDefaultModel,
  laneModelSpec,
  laneRepositories,
  laneSlots,
  moveLane,
  newLane,
  pipelinesState,
  readDevCheckAnswer,
  redoFrom,
  suggestPipelines,
  withLanePipeline,
} from '../../domain/ai/esteira';
import type { Lane, LaneDevTest, LaneStation } from '../../domain/ai/esteira';
import { keptChatRequests } from '../../domain/chat/requests';
import { changeTask } from '../../domain/connections/connected-state';
import { criteriaOf } from '../../domain/ai/spec';
import { aiTarget, modelFor } from '../../domain/ai/ai-provider';
import { withTaskSpend } from '../../domain/tasks/cost';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { redactSecrets } from '../../kernel/redact';
import { t } from '../../presentation/textos';
import { aiOf } from './ai';
import type { Services } from '../ports';

/**
 * A esteira andando (18/12): cada pista é uma tarefa, e a cada batida
 * (`tick`) o app olha onde cada uma está e dá o próximo passo, sem segurar
 * nada: planejar e codificar rodam no fundo, pelos mesmos agentes dos botões
 * da tarefa (a leitura do card e o "Pode iniciar"), até o limite de agentes
 * juntos. O código fica só neste computador até a pessoa aprovar o envio em
 * "Para aprovar" (ou no botão da própria pista, que é a mesma aprovação).
 *
 * Nada aqui junta, aprova ou sobe para homologação: depois da dev, a pista
 * espera o "Subir para homologação" de sempre.
 */

export interface EsteiraHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  /** A leitura do card e do código (a pré-validação). */
  beginPlan(taskId: string): { done: Promise<void> };
  /** O "Pode iniciar", guardando o código aqui (`hold`). */
  beginCode(taskId: string): { done: Promise<void> };
  stopWork(taskId: string, station: 'plan' | 'code'): Promise<void>;
  /** Envia o código guardado: a branch, o PR rascunho e a revisão da IA. */
  sendHeldFix(taskId: string): Promise<void>;
  runPipeline(input: RunPipelineInput): Promise<PipelineRun>;
}

export type EsteiraActions = Pick<MaestroApi, 'startLanes' | 'laneAction' | 'setLanePipeline'> & {
  tick(): Promise<void>;
  /** O ok do envio, pelo "Para aprovar" ou pelo botão da pista. */
  sendLane(taskId: string): Promise<void>;
  /** Resolve quando nada da esteira está rodando no fundo (para os testes). */
  idle(): Promise<void>;
};

const DEV_CHECK_TIMEOUT_MS = 3 * 60_000;

export function esteiraActions(host: EsteiraHost): EsteiraActions {
  const { read, write } = host;
  const now = (): string => host.context().now;
  /** O que está rodando no fundo agora, por tarefa: nunca dois passos da mesma pista ao mesmo tempo. */
  const inflight = new Map<string, Promise<void>>();
  let ticking = false;
  let again = false;

  const taskOf = (taskId: string): Task | undefined => read().tasks.find((candidate) => candidate.id === taskId);

  function setLane(taskId: string, change: (lane: Lane, task: Task) => Lane | undefined, history?: string): void {
    write(
      changeTask(read(), taskId, (task) => {
        if (!task.lane) return task;
        const lane = change(task.lane, task);
        if (!lane || lane === task.lane) return task;
        return { ...task, lane, ...(history ? { history: [{ at: now(), text: history }, ...task.history] } : {}) };
      }),
    );
  }

  const move = (taskId: string, station: LaneStation, status: Lane['status'], note?: string, extra: Partial<Lane> = {}, history?: string): void =>
    setLane(taskId, (lane) => ({ ...moveLane(lane, station, status, now(), note), ...extra }), history);

  /** Roda algo da pista no fundo; quando termina, a esteira dá mais uma batida. */
  function inBackground(taskId: string, work: () => Promise<void>): void {
    const running = work()
      .catch(() => undefined)
      .finally(() => {
        inflight.delete(taskId);
        void tick();
      });
    inflight.set(taskId, running);
  }

  /* ------------------------------------------------------------ planejar */

  function plan(task: Task, lane: Lane): void {
    const reading = task.prevalidation;
    if (lane.planRunId) {
      if (reading?.runId !== lane.planRunId) return move(task.id, 'plan', 'failed', t.esteira.notes.planFailed);
      if (reading.status === 'running' || reading.status === 'queued') return;
      if (reading.status === 'done' || reading.status === 'stale') return move(task.id, 'code', 'working');
      return move(task.id, 'plan', 'failed', t.esteira.notes.planFailed);
    }
    // Uma leitura que já estava pronta vale: não paga de novo.
    if ((reading?.status === 'done' || reading?.status === 'stale') && !lane.redo) return move(task.id, 'code', 'working');
    if (reading?.status === 'running' || reading?.status === 'queued') return;
    let started: { done: Promise<void> };
    try {
      started = host.beginPlan(task.id);
    } catch (error) {
      return move(task.id, 'plan', 'failed', noteOf(error, t.esteira.notes.noAi));
    }
    const runId = taskOf(task.id)?.prevalidation?.runId;
    setLane(task.id, (current) => ({ ...current, ...(runId ? { planRunId: runId } : {}) }));
    inBackground(task.id, () => started.done);
  }

  /* ----------------------------------------------------------- codificar */

  function code(task: Task, lane: Lane): void {
    const fix = task.fix;
    if (lane.fixRunId) {
      if (fix?.runId !== lane.fixRunId) return move(task.id, 'code', 'failed', t.esteira.notes.codeFailed);
      if (fix.status === 'running') return;
      if (fix.status === 'done' && fix.held && fix.held.length > 0) return askToSend(task.id);
      if (fix.status === 'done') return move(task.id, 'pipeline', 'working');
      return move(task.id, 'code', 'failed', fix.problem === 'no-changes' ? t.esteira.notes.noChanges : t.esteira.notes.codeFailed);
    }
    if (fix?.status === 'running') return;
    let started: { done: Promise<void> };
    try {
      started = host.beginCode(task.id);
    } catch (error) {
      return move(task.id, 'code', 'failed', noteOf(error, t.esteira.notes.noAi));
    }
    const runId = taskOf(task.id)?.fix?.runId;
    setLane(task.id, (current) => ({ ...current, ...(runId ? { fixRunId: runId } : {}) }));
    inBackground(task.id, () => started.done);
  }

  /* -------------------------------------------------------------- enviar */

  /** O código ficou pronto aqui: o agente escolhe a pipeline e pede o ok em "Para aprovar". */
  function askToSend(taskId: string): void {
    const snapshot = read();
    const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
    if (!task?.lane) return;
    const repositoryIds = laneRepositories(task, snapshot.repositories);
    const system = snapshot.systems.find((each) => each.id === task.systemId);
    // A escolha da pessoa fica; o que falta, o agente sugere.
    const chosen = task.lane.pipelines.filter((each) => repositoryIds.includes(each.repositoryId));
    const missing = repositoryIds.filter((id) => !chosen.some((each) => each.repositoryId === id));
    const pipelines = [...chosen, ...suggestPipelines({ pipelines: snapshot.pipelines, runs: snapshot.runs, ...(system ? { system } : {}) }, missing)].map(({ runId: _run, ...rest }) => rest);
    const branch = task.fix?.branches[0]?.branch ?? '';
    const request: ChatRequest = {
      kind: 'lane-send',
      taskId,
      title: task.cardId ? `#${task.cardId} ${task.title}` : task.title,
      branch,
      pipelines: pipelineNames(snapshot, pipelines),
      id: host.context().newId('rq'),
      at: now(),
      asked: t.esteira.request.title(task.title),
      status: 'waiting',
      origin: 'esteira',
      batch: { id: task.lane.batchId, name: t.esteira.request.lot },
    };
    const previous = task.lane.requestId;
    const others = (snapshot.chatRequests ?? []).map((each) => (each.id === previous && each.status === 'waiting' ? { ...each, status: 'refused' as const, decidedAt: now() } : each));
    write({ ...read(), chatRequests: keptChatRequests([request, ...others]) });
    move(taskId, 'send', 'waiting', t.esteira.notes.waitingSend, { pipelines, requestId: request.id });
  }

  function send(task: Task, lane: Lane): void {
    const request = (read().chatRequests ?? []).find((each) => each.id === lane.requestId);
    if (!request) return askToSend(task.id);
    if (request.status === 'refused') return move(task.id, 'send', 'failed', t.esteira.notes.refused);
    if (request.status === 'failed') return move(task.id, 'send', 'failed', request.problem ?? t.esteira.notes.sendFailed);
  }

  async function sendLane(taskId: string): Promise<void> {
    const task = taskOf(taskId);
    const lane = task?.lane;
    if (!task || !lane || !laneActive(lane)) throw new Error(t.esteira.nothingToSend);
    move(taskId, 'pipeline', 'working');
    try {
      if (task.fix?.held && task.fix.held.length > 0) await host.sendHeldFix(taskId);
      const latest = taskOf(taskId)!;
      const branch = latest.fix?.branches[0]?.branch ?? latest.repositories[0]?.branch;
      const snapshot = read();
      const started: Lane['pipelines'] = [];
      for (const each of latest.lane?.pipelines ?? []) {
        const pipeline = snapshot.pipelines.find((candidate) => candidate.id === each.pipelineId);
        const stage = pipeline ? devStageOf(pipeline) : undefined;
        if (!pipeline || !stage || !branch) continue;
        const run = await host.runPipeline({ pipelineId: pipeline.id, branch, upToStageId: stage, taskId });
        started.push({ ...each, runId: run.id });
      }
      const names = pipelineNames(read(), started);
      setLane(taskId, (current) => ({ ...current, pipelines: started }), t.esteira.history.sent(names));
      if (started.length === 0) move(taskId, 'dev-test', 'working');
    } catch (error) {
      move(taskId, 'send', 'failed', noteOf(error, t.esteira.notes.sendFailed));
      throw error;
    } finally {
      void tick();
    }
  }

  /* ------------------------------------------------------------ pipeline */

  function pipeline(task: Task, lane: Lane): void {
    const state = pipelinesState(lane, read().runs);
    if (state === 'running') return;
    if (state === 'failed') {
      const failed = lane.pipelines.map((each) => read().runs.find((run) => run.id === each.runId)).find((run) => run?.status === 'failed');
      return move(task.id, 'pipeline', 'failed', failed?.failure?.summary ? `${t.esteira.notes.pipelineFailed} ${failed.failure.summary}` : t.esteira.notes.pipelineFailed);
    }
    // Terminou bem, ou foi enviada sem pipeline.
    move(task.id, 'dev-test', 'working');
  }

  /* ------------------------------------------------------- testar na dev */

  function devTest(task: Task): void {
    const urls = task.systemId ? devAddresses(devUrlOf(read().settings, task.systemId)) : [];
    if (urls.length === 0) return move(task.id, 'dev-test', 'waiting', t.esteira.notes.noAddress);
    inBackground(task.id, async () => {
      const result = await checkDev(task.id, urls);
      const history = result.verdict === 'pass' ? t.esteira.history.devPassed : result.verdict === 'fail' ? t.esteira.history.devFailed : undefined;
      if (result.verdict === 'pass') move(task.id, 'staging', 'waiting', t.esteira.notes.waitingStaging, { devTest: result }, history);
      else if (result.verdict === 'fail') move(task.id, 'dev-test', 'failed', result.looked.every((page) => page.status === 0 || page.status >= 500) ? t.esteira.notes.devDown : t.esteira.notes.devFailed, { devTest: result }, history);
      else move(task.id, 'dev-test', 'waiting', t.esteira.notes.devUnsure, { devTest: result });
    });
  }

  /** Abre a dev (só lendo) e, com a IA, confere cada critério do card no que as páginas mostram. */
  async function checkDev(taskId: string, urls: readonly string[]): Promise<LaneDevTest> {
    const signal = AbortSignal.timeout(DEV_CHECK_TIMEOUT_MS);
    const web = host.services.web;
    const pages = web
      ? await Promise.all(urls.map((url) => web.look({ url, signal }).then((page) => ({ url, ...page }), () => ({ url, status: 0, ms: 0, text: '' }))))
      : urls.map((url) => ({ url, status: 0, ms: 0, text: '' }));
    const looked = pages.map(({ url, status, ms }) => ({ url, status, ms }));
    const at = now();
    const snapshot = read();
    const task = snapshot.tasks.find((candidate) => candidate.id === taskId)!;
    const ai = snapshot.features.ai ? aiOf(host.services, snapshot) : null;
    const up = pages.some((page) => page.status > 0 && page.status < 400);
    if (ai?.service.assist && up) {
      try {
        const answer = await ai.service.assist(
          {
            kind: 'dev-check',
            task: { title: task.title, acceptance: criteriaOf(task).slice(0, 8) },
            changed: { summary: redactSecrets(task.fix?.summary ?? ''), check: (task.fix?.check ?? []).slice(0, 6).map((line) => redactSecrets(line)) },
            cases: (task.testPlan?.cases ?? []).slice(0, 8).map((each) => redactSecrets(each.title)),
            pages: pages.map((page) => ({ ...page, text: redactSecrets(page.text) })),
            model: modelFor(snapshot, 'tester'),
          },
          signal,
        );
        if (answer.credits > 0) {
          // Conta na tarefa, como o roteiro de teste.
          const latest = read();
          write(withTaskSpend({ ...latest, aiUsage: { ...latest.aiUsage, used: latest.aiUsage.used + Math.ceil(answer.credits) } }, taskId, { kind: 'test-plan', provider: aiTarget(latest), credits: answer.credits, at: now() }));
        }
        const read_ = readDevCheckAnswer(answer.answer);
        if (read_) return { ...read_, at, looked, by: 'ai', credits: answer.credits, ...(answer.model ? { model: answer.model } : {}) };
      } catch {
        // Sem a IA, fica a conferência de que a dev abre.
      }
    }
    return { ...devCheckByRules(pages, t.esteira.devRules), at, looked, by: 'rules' };
  }

  /* --------------------------------------------------------- homologação */

  function staging(task: Task): void {
    const status = task.promotions.hml.status;
    if (status === 'live') return move(task.id, 'staging', 'done', undefined, {}, t.esteira.history.done);
    if (status !== 'not-started' && task.lane?.status === 'waiting') move(task.id, 'staging', 'working');
  }

  /* -------------------------------------------------------------- a batida */

  async function tick(): Promise<void> {
    if (ticking) {
      again = true;
      return;
    }
    ticking = true;
    try {
      do {
        again = false;
        step();
      } while (again);
    } finally {
      ticking = false;
    }
  }

  function step(): void {
    const snapshot = read();
    const lanes = snapshot.tasks.filter((task) => laneActive(task.lane));
    let free = laneSlots(snapshot.settings) - lanes.filter((task) => laneBusy(task.lane)).length;
    // Quem chegou antes pega a vaga primeiro.
    for (const task of [...lanes].sort((a, b) => a.lane!.startedAt.localeCompare(b.lane!.startedAt))) {
      const lane = task.lane!;
      if (inflight.has(task.id)) continue;
      if (lane.status === 'queued') {
        if (free <= 0) continue;
        free -= 1;
        move(task.id, lane.station, 'working');
        const moved = taskOf(task.id);
        if (moved?.lane) plan(moved, moved.lane);
        continue;
      }
      if (lane.status === 'working') {
        if (lane.station === 'plan') plan(task, lane);
        else if (lane.station === 'code') code(task, lane);
        else if (lane.station === 'pipeline') pipeline(task, lane);
        else if (lane.station === 'dev-test') devTest(task);
        else if (lane.station === 'staging') staging(task);
      } else if (lane.status === 'waiting') {
        if (lane.station === 'send') send(task, lane);
        else if (lane.station === 'staging') staging(task);
      }
    }
  }

  return {
    tick,
    sendLane,

    async startLanes({ taskIds, model }) {
      const snapshot = read();
      const batchId = host.context().newId('es');
      const spec = laneModelSpec(model ?? laneDefaultModel(snapshot.settings));
      const at = now();
      let next = snapshot;
      for (const taskId of taskIds) {
        next = changeTask(next, taskId, (task) => {
          if (!canJoinLane(task)) return task;
          return {
            ...task,
            lane: newLane({ batchId, now: at, ...(spec ? { model: spec } : {}) }),
            // Cada tarefa parte de produção, na pasta à parte do agente (a que já começou segue a dela).
            ...(task.solve || task.repositories.length > 0 ? {} : { solve: { from: { environment: 'prod' as const }, status: 'started' as const, at } }),
            history: [{ at, text: t.esteira.history.joined(spec) }, ...task.history],
          };
        });
      }
      write(next);
      await tick();
    },

    async laneAction(taskId, action) {
      const task = taskOf(taskId);
      const lane = task?.lane;
      if (!task || !lane) return;
      if (action === 'stop') {
        if (lane.status === 'working' && (lane.station === 'plan' || lane.station === 'code')) await host.stopWork(taskId, lane.station).catch(() => undefined);
        const request = lane.requestId;
        write({ ...read(), chatRequests: (read().chatRequests ?? []).map((each) => (each.id === request && each.status === 'waiting' ? { ...each, status: 'refused' as const, decidedAt: now() } : each)) });
        setLane(taskId, (current) => moveLane(current, current.station, 'stopped', now()), t.esteira.history.stopped);
        return;
      }
      if (action === 'skip-test') {
        if (lane.station === 'dev-test') move(taskId, 'staging', 'waiting', t.esteira.notes.waitingStaging);
        return;
      }
      if (action === 'fix') {
        const redo = lane.devTest ? redoFrom(lane.devTest) : lane.note ? [lane.note] : [];
        const { fixRunId: _fix, requestId: _request, ...rest } = lane;
        setLane(taskId, () => ({ ...moveLane(rest as Lane, 'code', 'queued', now()), redo }));
        await tick();
        return;
      }
      // "De novo": volta à estação onde parou. A pipeline que falhou pede o ok de novo (rodar é escrever lá fora).
      if (lane.status !== 'failed' && !(lane.status === 'waiting' && lane.station === 'dev-test')) return;
      if (lane.station === 'plan') {
        const { planRunId: _plan, ...rest } = lane;
        setLane(taskId, () => moveLane(rest as Lane, 'plan', 'queued', now()));
      } else if (lane.station === 'code') {
        const { fixRunId: _fix, ...rest } = lane;
        setLane(taskId, () => moveLane(rest as Lane, 'code', 'queued', now()));
      } else if (lane.station === 'send' || lane.station === 'pipeline') {
        const { requestId: _request, ...rest } = lane;
        setLane(taskId, () => ({ ...rest, pipelines: rest.pipelines.map(({ runId: _run, ...each }) => each) }));
        askToSend(taskId);
      } else {
        move(taskId, lane.station, 'working');
      }
      await tick();
    },

    async setLanePipeline(taskId, repositoryId, pipelineId) {
      setLane(taskId, (lane) => (lane.station === 'send' || lane.station === 'code' || lane.station === 'plan' ? withLanePipeline(lane, repositoryId, pipelineId) : lane));
      const task = taskOf(taskId);
      if (!task?.lane?.requestId) return;
      const names = pipelineNames(read(), task.lane.pipelines);
      write({ ...read(), chatRequests: (read().chatRequests ?? []).map((each) => (each.id === task.lane!.requestId && each.kind === 'lane-send' && each.status === 'waiting' ? { ...each, pipelines: names } : each)) });
    },

    async idle() {
      while (inflight.size > 0) await Promise.allSettled([...inflight.values()]);
    },
  };
}

/** "portal-api-ci, portal-web-ci": as pipelines da pista, pelo nome. */
function pipelineNames(snapshot: Snapshot, pipelines: Lane['pipelines']): string {
  return pipelines.map((each) => snapshot.pipelines.find((pipeline) => pipeline.id === each.pipelineId)?.name ?? each.pipelineId).join(', ');
}

const noteOf = (error: unknown, fallback: string): string => (error instanceof Error && error.message && !/^Unknown|not available/i.test(error.message) ? redactSecrets(error.message).slice(0, 200) : fallback);
