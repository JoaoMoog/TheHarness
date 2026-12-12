import type { Snapshot } from '../../domain/snapshot';
import { withOutsideSpend } from '../../domain/costs/spend-log';
import type { BrainNote, RepositoryDef } from '../../domain/model';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { modelFor } from '../../domain/ai/ai-provider';
import { variableValue } from '../../domain/connections/variables';
import { aiShouldRead, applyStudy, fromStudyOf, ideasFromAi, ideasFromFacts, studiedRepositories, systemOf, withStudy } from '../../domain/brain/study';
import { aiOf } from '../ai/ai';
import { isAbort } from '../ports';
import type { Services } from '../ports';

/**
 * O Cérebro se monta sozinho a partir dos projetos escolhidos (veja
 * `domain/brain/study`). Aqui fica quando isso acontece: logo que o app abre,
 * quando um sistema ou repositório muda (projetos escolhidos, um clone novo,
 * um pull), e de tempos em tempos. Um repositório só é lido de novo quando o
 * commit dele mudou, então olhar é barato; a IA lê o código no máximo uma vez
 * por semana por repositório, e só onde o sistema permite.
 */

const DEFAULT_CREDITS = 50;
/** A leitura da IA é menor que uma pré-validação: ela só precisa achar o que vale lembrar. */
const STUDY_CREDITS_FACTOR = 0.5;
const STUDY_TIMEOUT_MS = 8 * 60_000;
/** Quanto esperar depois de uma mudança antes de olhar: escolher vários projetos de uma vez vira uma leitura só. */
const SETTLE_MS = 1_500;

export interface StudyHost {
  read: () => Snapshot;
  write: (snapshot: Snapshot) => void;
  context: () => ChangeContext;
  services: Services;
  now?: () => Date;
}

export function studyActions(host: StudyHost) {
  const { read, write, services } = host;
  const now = host.now ?? (() => new Date());
  let running: Promise<void> | null = null;
  let again = false;
  let forced = new Set<string>();
  let settle: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  const controller = new AbortController();

  /** Os repositórios que ficaram de fora dos projetos escolhidos não têm mais leitura guardada. */
  function forgetUnchosen(): void {
    const snapshot = read();
    const chosen = new Set(studiedRepositories(snapshot).map((repository) => repository.id));
    const list = snapshot.brainStudy ?? [];
    const kept = list.filter((study) => chosen.has(study.repositoryId));
    if (kept.length !== list.length) write({ ...snapshot, brainStudy: kept });
  }

  async function studyOne(repository: RepositoryDef, force: boolean): Promise<void> {
    const studyFacts = services.repos?.studyFacts;
    if (!studyFacts) return;
    const before = read();
    const previous = before.brainStudy?.find((study) => study.repositoryId === repository.id);
    if (!repository.localPath) {
      if (previous?.state !== 'not-cloned') write(withStudy(before, repository.id, { state: 'not-cloned' }));
      return;
    }
    if (!before.settings.learnAlone) return;
    let facts;
    try {
      facts = await studyFacts({ path: repository.localPath, signal: controller.signal });
    } catch (error) {
      if (isAbort(error) || disposed) return;
      write(withStudy(read(), repository.id, { state: 'failed' }));
      return;
    }
    if (disposed) return;
    const fresh = previous?.state === 'done' && previous.head === facts.head;
    const system = systemOf(read(), repository.id);
    if (!fresh || force) {
      write(withStudy(read(), repository.id, { state: 'reading' }));
      // Julgado contra o Cérebro como está agora: o repositório pode ter mudado de nome enquanto era lido.
      const latest = read().repositories.find((each) => each.id === repository.id) ?? repository;
      const studied = applyStudy(read(), repository.id, ideasFromFacts(facts, latest, system), false, host.context());
      write(withStudy(studied, repository.id, { state: 'done', head: facts.head, at: host.context().now }));
    }

    // A IA lê o código só onde o sistema deixa, com a IA conectada, e não toda vez que o código muda.
    const snapshot = read();
    const target = aiOf(services, snapshot);
    const study = snapshot.brainStudy?.find((each) => each.repositoryId === repository.id);
    if (!system?.aiAllowed || !snapshot.features.ai || !target?.service.studyRepository) return;
    if (!force && !aiShouldRead(study, facts.head, now())) return;
    write(withStudy(read(), repository.id, { state: 'reading' }));
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(STUDY_TIMEOUT_MS)]);
      const known = read().brain.filter((note: BrainNote) => note.status === 'active' && note.repositoryIds.includes(repository.id) && !fromStudyOf(note, repository.id, true));
      const answer = await target.service.studyRepository(
        {
          systemName: system.name,
          repository: { name: repository.name, path: repository.localPath, ...(repository.localBranch ? { branch: repository.localBranch } : {}) },
          known: known.map((note) => note.text),
          model: modelFor(snapshot, 'prevalidator'),
          maxCredits: (Number(variableValue(snapshot.variables, 'COPILOT_LIMITE_CREDITOS')) || DEFAULT_CREDITS) * STUDY_CREDITS_FACTOR,
        },
        () => undefined,
        signal,
      );
      if (disposed) return;
      let next = read();
      if (answer.credits > 0) next = withOutsideSpend({ ...next, aiUsage: { ...next.aiUsage, used: next.aiUsage.used + Math.ceil(answer.credits) } }, 'brain', answer.credits, host.context().now);
      next = applyStudy(next, repository.id, ideasFromAi(answer.ideas, repository, system), true, host.context());
      write(withStudy(next, repository.id, { state: 'done', aiAt: host.context().now, aiHead: facts.head }));
    } catch {
      if (disposed) return;
      // A IA não leu desta vez (fora do ar, sem créditos): a leitura sem IA continua valendo, e ela tenta de novo na próxima.
      write(withStudy(read(), repository.id, { state: 'done' }));
    }
  }

  async function round(): Promise<void> {
    do {
      again = false;
      const force = forced;
      forced = new Set();
      forgetUnchosen();
      for (const repository of studiedRepositories(read())) {
        if (disposed) return;
        await studyOne(repository, force.has(repository.id) || force.has('*'));
      }
    } while (again && !disposed);
  }

  /** Olha agora (ou logo depois da que está rodando). */
  function tick(): Promise<void> {
    if (disposed || !services.repos?.studyFacts) return Promise.resolve();
    if (running) {
      again = true;
      return running;
    }
    running = round().finally(() => {
      running = null;
    });
    return running;
  }

  return {
    tick,
    /** Uma mudança nos sistemas ou repositórios: olha daqui a pouco, uma vez só para várias mudanças seguidas. */
    kick(): void {
      if (disposed || !services.repos?.studyFacts) return;
      clearTimeout(settle);
      settle = setTimeout(() => void tick(), SETTLE_MS);
    },
    /** "Ler de novo": um repositório, ou todos, lidos mesmo sem o código ter mudado (com a IA, onde ela pode ler). */
    async studyAgain(repositoryId?: string): Promise<void> {
      forced.add(repositoryId ?? '*');
      again = true;
      await tick();
    },
    dispose(): void {
      disposed = true;
      clearTimeout(settle);
      controller.abort();
    },
  };
}
