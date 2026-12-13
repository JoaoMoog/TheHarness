import type { MaestroApi, Snapshot } from '../../contracts/api';
import { withOutsideSpend } from '../../domain/costs/spend-log';
import type { Task, WikiDraft } from '../../domain/model';
import { modelFor, aiTarget } from '../../domain/ai/ai-provider';
import { variableValue } from '../../domain/connections/variables';
import { withTaskSpend } from '../../domain/tasks/cost';
import { systemSummary } from '../../domain/brain/brain-search';
import { demoCandidates, plainDemoScript, readDemoAnswer } from '../../domain/delivery/demo-script';
import type { DemoScript } from '../../domain/delivery/demo-script';
import { requesterOf } from '../../domain/delivery/tell-requester';
import { WIKI_MAX_BEFORE, defaultWikiPath, normalizeWikiPath, plainWikiPage, readWikiAnswer, systemOf } from '../../domain/brain/wiki';
import { HISTORY_FACTS_FOR_AI, historyFacts, periodDays, rankFacts, readHistoryAnswer } from '../../domain/control/history';
import type { HistoryAnswer } from '../../domain/control/history';
import { commandContextOf, commandFromAi } from '../../domain/control/command';
import { basicModel } from '../../domain/tasks/teams';
import { redactSecrets } from '../../kernel/redact';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { t } from '../../presentation/textos';
import { aiOf } from '../ai/ai';
import { CardChangedError, CardRefusedError, ConnectError } from '../ports';
import type { AssistInput, OrganizeAnswer, Services } from '../ports';

/**
 * Pessoas e comunicação: avisar quem pediu quando o pedido chega em produção,
 * o roteiro da demo da sprint, a wiki viva e as perguntas ao histórico.
 *
 * Nada aqui fala com alguém em nome da pessoa: a mensagem para quem pediu é
 * copiada por ela, e a wiki só é gravada depois que ela aprova a proposta.
 */

export interface PeopleHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
}

export type PeopleActions = Pick<MaestroApi, 'tellRequester' | 'makeDemoScript' | 'proposeWiki' | 'publishWiki' | 'dismissWiki' | 'askHistory' | 'understandCommand'> & {
  /** Espera as propostas da wiki em andamento terminarem. */
  idle(): Promise<void>;
};

/** Quanto a IA pode levar em cada pedido. */
const AI_TIMEOUT_MS = 90_000;

/** O que o Azure (ou a rede) disse, em palavras simples para a tela da wiki. */
function wikiProblem(error: unknown, project: string): string {
  const w = t.people.wiki;
  if (error instanceof CardChangedError) return w.changed;
  if (error instanceof CardRefusedError) return redactSecrets(error.reason);
  if (error instanceof ConnectError) {
    if (error.kind === 'no-access' || error.kind === 'token-invalid') return error.detail?.startsWith('404') ? w.noWiki(project) : w.noAccess;
    return w.offline;
  }
  return w.offline;
}

export function peopleActions(host: PeopleHost): PeopleActions {
  const { read, write, services } = host;
  const working = new Map<string, Promise<void>>();
  const now = (): string => host.context().now;

  function changeTask(taskId: string, edit: (task: Task) => Task): void {
    const snapshot = read();
    write({ ...snapshot, tasks: snapshot.tasks.map((task) => (task.id === taskId ? edit(task) : task)) });
  }

  /** Um pedido curto à IA, contado nos créditos (e na tarefa, quando há uma). `null` quando não há IA ou ela não respondeu. */
  async function ask(input: AssistInput, taskId?: string): Promise<OrganizeAnswer | null> {
    const snapshot = read();
    const ai = snapshot.features.ai ? aiOf(services, snapshot) : null;
    if (!ai?.service.assist) return null;
    try {
      const answer = await ai.service.assist(input, AbortSignal.timeout(AI_TIMEOUT_MS));
      if (answer.credits > 0) {
        const latest = read();
        const counted = { ...latest, aiUsage: { ...latest.aiUsage, used: latest.aiUsage.used + Math.ceil(answer.credits) } };
        write(taskId ? withTaskSpend(counted, taskId, { kind: 'assist', provider: aiTarget(latest), credits: answer.credits, at: now() }) : withOutsideSpend(counted, 'people', answer.credits, now()));
      }
      return answer;
    } catch {
      return null;
    }
  }

  /* ------------------------------------------------ a wiki */

  function setDraft(taskId: string, draft: WikiDraft): void {
    changeTask(taskId, (task) => ({ ...task, wikiDraft: draft }));
  }

  /** Os assuntos dos commits que levaram a tarefa, pelas Subidas. */
  const commitsOf = (snapshot: Snapshot, taskId: string): string[] =>
    snapshot.releases.flatMap((release) => release.branches.flatMap((branch) => branch.picked.filter((picked) => picked.taskId === taskId).flatMap((picked) => picked.commits.map((commit) => commit.subject))));

  async function writeProposal(taskId: string, path: string): Promise<void> {
    const snapshot = read();
    const task = snapshot.tasks.find((each) => each.id === taskId);
    const system = task ? systemOf(snapshot, task) : undefined;
    if (!task || !system) return;
    const project = system.code.azureProject || system.cards.azureProject;
    const startedAt = now();
    setDraft(taskId, { status: 'writing', project, path, before: '', after: '', changes: [], startedAt });
    const fail = (problem: string): void => setDraft(taskId, { status: 'failed', project, path, before: '', after: '', changes: [], startedAt, finishedAt: now(), problem });

    const org = variableValue(snapshot.variables, 'AZURE_DEVOPS_ORG');
    const azure = services.azure;
    if (!org || !azure?.wikis || !azure.wikiPage || !snapshot.features.azure) return fail(t.people.wiki.noAzure);
    let wikiId: string;
    let before = '';
    let version: string | undefined;
    try {
      const wikis = await azure.wikis(org, project);
      const wiki = wikis.find((each) => each.type === 'projectWiki') ?? wikis[0];
      if (!wiki) return fail(t.people.wiki.noWiki(project));
      wikiId = wiki.id;
      const page = await azure.wikiPage(org, project, wiki.id, path);
      before = page?.content ?? '';
      version = page?.version;
    } catch (error) {
      return fail(wikiProblem(error, project));
    }

    const latest = read();
    const type = task.card?.type ?? task.cardType;
    // As notas do Cérebro vêm do código: só vão para a IA de um sistema em que a pessoa deixou.
    const notes = system.aiAllowed ? systemSummary(latest.brain, system.id, { max: 12, chars: 3000 }).map((note) => note.text.replace(/\s+/g, ' ')) : [];
    const answer = await ask(
      {
        kind: 'wiki-page',
        system: system.name,
        path,
        page: before.slice(0, WIKI_MAX_BEFORE),
        task: { title: task.title, summary: task.summary, acceptance: task.acceptance, ...(task.cardId !== undefined ? { cardId: task.cardId } : {}), ...(type ? { type } : {}) },
        commits: commitsOf(latest, taskId),
        notes,
        model: modelFor(latest, 'writer'),
      },
      taskId,
    );
    const byAi = answer ? readWikiAnswer(answer.answer) : null;
    // Uma página maior que o que a IA leu não pode ser reescrita por ela: perderia o fim.
    const proposal = byAi && before.length <= WIKI_MAX_BEFORE ? byAi : plainWikiPage(before, task, now());
    setDraft(taskId, {
      status: 'ready',
      project,
      wikiId,
      path,
      before,
      after: proposal.page,
      changes: proposal.changes,
      ...(version ? { version } : {}),
      startedAt,
      finishedAt: now(),
      by: byAi && proposal === byAi ? 'ai' : 'rules',
      ...(answer && byAi && proposal === byAi ? { credits: answer.credits, model: answer.model } : {}),
    });
  }

  return {
    async tellRequester(taskId, how) {
      const at = now();
      changeTask(taskId, (task) => {
        const who = requesterOf(task) ?? '';
        return {
          ...task,
          requesterTold: { at, how },
          ...(how === 'told' ? { history: [{ at, text: t.people.tell.history(who) }, ...task.history] } : {}),
        };
      });
    },

    async makeDemoScript(request) {
      const snapshot = read();
      const today = new Date(now());
      const days = Math.min(Math.max(Math.round(request.days) || 14, 1), 62);
      const asked = { days, withHomologation: request.withHomologation === true };
      const candidates = demoCandidates(snapshot, today, asked);
      let script: DemoScript = plainDemoScript(candidates, asked, today);
      if (candidates.length > 0) {
        const answer = await ask({
          kind: 'demo-script',
          period: { from: script.from, to: script.to },
          items: candidates.map((each) => ({
            id: each.taskId,
            ...(each.cardId !== undefined ? { card: each.cardId } : {}),
            title: each.title,
            ...(each.type ? { type: each.type } : {}),
            ...(each.system ? { system: each.system } : {}),
            ...(each.who ? { who: each.who } : {}),
            summary: each.summary,
            acceptance: each.acceptance,
            where: each.where,
          })),
          model: modelFor(snapshot, 'writer'),
        });
        const byAi = answer ? readDemoAnswer(answer.answer, candidates, asked, today) : null;
        if (byAi && answer) script = { ...byAi, credits: answer.credits, model: answer.model };
      }
      write({ ...read(), demoScript: script });
      return script;
    },

    async proposeWiki(taskId, path) {
      const snapshot = read();
      const task = snapshot.tasks.find((each) => each.id === taskId);
      if (!task || working.has(taskId)) return;
      if (!systemOf(snapshot, task)) {
        const project = '';
        setDraft(taskId, { status: 'failed', project, path: path ?? '/', before: '', after: '', changes: [], startedAt: now(), finishedAt: now(), problem: t.people.wiki.noSystem });
        return;
      }
      const where = normalizeWikiPath(path?.trim() || task.wikiDraft?.path || defaultWikiPath(snapshot, task));
      const done = writeProposal(taskId, where).finally(() => working.delete(taskId));
      working.set(taskId, done);
      await done;
    },

    async publishWiki(taskId, content) {
      const snapshot = read();
      const task = snapshot.tasks.find((each) => each.id === taskId);
      const draft = task?.wikiDraft;
      if (!task || !draft || draft.status !== 'ready' || !draft.wikiId) throw new Error('No wiki proposal to publish.');
      const org = variableValue(snapshot.variables, 'AZURE_DEVOPS_ORG');
      const azure = services.azure;
      if (!org || !azure?.saveWikiPage) {
        setDraft(taskId, { ...draft, problem: t.people.wiki.noAzure });
        return { ok: false, said: t.people.wiki.noAzure };
      }
      const page = redactSecrets(content).trim();
      try {
        const saved = await azure.saveWikiPage(org, draft.project, draft.wikiId, draft.path, page, draft.version);
        const at = now();
        changeTask(taskId, (latest) => ({
          ...latest,
          wikiDraft: { ...draft, status: 'published', after: page, finishedAt: at, ...(saved.url ? { url: saved.url } : {}), ...(saved.version ? { version: saved.version } : {}), problem: undefined },
          history: [{ at, text: t.people.wiki.history(draft.path) }, ...latest.history],
        }));
        return { ok: true };
      } catch (error) {
        const said = wikiProblem(error, draft.project);
        setDraft(taskId, { ...draft, after: page, problem: said });
        return { ok: false, said };
      }
    },

    async dismissWiki(taskId) {
      const task = read().tasks.find((each) => each.id === taskId);
      if (!task) return;
      const at = now();
      const draft: WikiDraft = task.wikiDraft
        ? { ...task.wikiDraft, status: 'dismissed', finishedAt: at }
        : { status: 'dismissed', project: '', path: '/', before: '', after: '', changes: [], startedAt: at, finishedAt: at };
      setDraft(taskId, draft);
    },

    async askHistory(question) {
      const asked = question.trim().slice(0, 300);
      const snapshot = read();
      const today = new Date(now());
      const facts = historyFacts(snapshot, (id) => t.environment[id]);
      const ranked = rankFacts(facts, asked, today, HISTORY_FACTS_FOR_AI);
      const period = ranked.period ? periodDays(ranked.period) : undefined;
      const base: HistoryAnswer = { question: asked, by: 'search', sources: ranked.facts.slice(0, 8), ...(period ? { period } : {}) };
      if (!asked || ranked.facts.length === 0) return base;
      const answer = await ask({
        kind: 'history',
        question: asked,
        today: today.toISOString().slice(0, 10),
        facts: ranked.facts.map((fact) => ({ id: fact.id, at: fact.at, text: fact.text })),
        model: modelFor(snapshot, 'writer'),
      });
      const byAi = answer ? readHistoryAnswer(answer.answer, ranked.facts) : null;
      if (!byAi || !answer) return base;
      return { question: asked, answer: byAi.answer, by: 'ai', sources: byAi.sources, ...(period ? { period } : {}), credits: answer.credits, model: answer.model };
    },

    async understandCommand(text) {
      const said = text.trim().slice(0, 300);
      const snapshot = read();
      if (!said) return { command: null, why: 'not-understood' };
      const ai = snapshot.features.ai ? aiOf(services, snapshot) : null;
      if (!ai?.service.assist) return { command: null, why: 'no-ai' };
      const today = new Date(now());
      // O modelo barato (o mesmo de ler o Teams): é só traduzir uma frase curta.
      const answer = await ask({ kind: 'command', text: redactSecrets(said), ...commandContextOf(snapshot, today), model: basicModel(snapshot) });
      if (!answer) return { command: null, why: 'failed' };
      const command = commandFromAi(answer.answer, read(), today);
      return command ? { command, credits: answer.credits, ...(answer.model ? { model: answer.model } : {}) } : { command: null, why: 'not-understood', credits: answer.credits };
    },

    async idle() {
      await Promise.allSettled([...working.values()]);
    },
  };
}
