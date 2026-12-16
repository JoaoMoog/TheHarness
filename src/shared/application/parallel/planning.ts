import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { Task } from '../../domain/model';
import { aiTarget, modelFor } from '../../domain/ai/ai-provider';
import { variableValue } from '../../domain/connections/variables';
import { withTaskSpend } from '../../domain/tasks/cost';
import { systemSummary } from '../../domain/brain/brain-search';
import { cardProjects, escapeHtml, projectOfCard, systemOfCard, textOfHtml } from '../../domain/tasks/cards';
import type { AzureCard, CardFieldChange } from '../../domain/tasks/cards';
import { boardFieldsOf } from '../../domain/tasks/board-pattern';
import type { BoardPattern } from '../../domain/tasks/board-pattern';
import { cardTypesIn } from '../tasks/card-types';
import { MAX_SLICES, cleanOrder, plainSlices, readSliceAnswer, sliceCardType, sliceDescription } from '../../domain/tasks/slicing';
import type { CardSlice, Slicing } from '../../domain/tasks/slicing';
import { mondayOf, planWeek, readPlanAnswer, whoKnows } from '../../domain/delivery/week-plan';
import type { PlanCard, WeekPlan } from '../../domain/delivery/week-plan';
import { teamPeople } from '../../domain/delivery/team';
import { plainFirstDay, readFirstDayAnswer } from '../../domain/brain/first-day';
import type { FirstDayGuide } from '../../domain/brain/first-day';
import { redactSecrets } from '../../kernel/redact';
import { jsonIn } from '../../domain/checkin/answers';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { t } from '../../presentation/textos';
import { aiOf } from '../ai/ai';
import { CardChangedError, CardRefusedError, ConnectError } from '../ports';
import type { AssistInput, OrganizeAnswer, Services } from '../ports';

/**
 * Planejar para andar em paralelo: fatiar o card grande em partes que sobem
 * sozinhas, o plano de quem faz o quê na semana e o primeiro dia de quem chega.
 *
 * Nada aqui escreve no Azure sem um clique: as partes viram cards só depois
 * de a pessoa rever, e um card só passa para alguém do plano quando ela pede.
 */

export interface PlanningHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
}

export type PlanningActions = Pick<MaestroApi, 'proposeSlices' | 'saveSlices' | 'createSlices' | 'dismissSlices' | 'makeWeekPlan' | 'assignPlanCard' | 'makeFirstDay'>;

/** Quanto a IA pode levar em cada pedido. */
const AI_TIMEOUT_MS = 90_000;

/** O que o Azure (ou a rede) disse, em palavras simples. */
function saidOf(error: unknown): string {
  if (error instanceof CardRefusedError) return redactSecrets(error.reason);
  if (error instanceof CardChangedError) return t.parallel.common.changed;
  if (error instanceof ConnectError) return error.detail?.replace(/^\d{3}\s*/, '') || t.parallel.common.offline;
  return error instanceof Error ? error.message : String(error);
}

export function planningActions(host: PlanningHost): PlanningActions {
  const { read, write, services } = host;
  const now = (): string => host.context().now;
  const orgOf = (): string | undefined => variableValue(read().variables, 'AZURE_DEVOPS_ORG');
  const taskOf = (taskId: string): Task | undefined => read().tasks.find((task) => task.id === taskId);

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
        write(taskId ? withTaskSpend(counted, taskId, { kind: 'assist', provider: aiTarget(latest), credits: answer.credits, at: now() }) : counted);
      }
      return answer;
    } catch {
      return null;
    }
  }

  const parse = (answer: OrganizeAnswer | null): unknown => (answer ? (typeof answer.answer === 'string' ? jsonIn(answer.answer) : answer.answer) : null);

  /* ------------------------------------------------- fatiar o card grande */

  function setSlicing(taskId: string, slicing: Slicing | undefined): void {
    changeTask(taskId, (task) => {
      const { slicing: _old, ...rest } = task;
      return slicing ? { ...rest, slicing } : rest;
    });
  }

  async function proposeSlices(taskId: string): Promise<void> {
    const task = taskOf(taskId);
    if (!task) throw new Error(`Unknown task "${taskId}".`);
    const startedAt = now();
    setSlicing(taskId, { status: 'writing', slices: [], by: 'rules', startedAt });
    const snapshot = read();
    const notes = systemSummary(snapshot.brain, task.systemId).map((note) => note.text);
    const answer = await ask(
      { kind: 'slice-card', task: { title: task.title, summary: task.summary, acceptance: task.acceptance, ...(task.card?.type ? { type: task.card.type } : {}) }, notes, model: modelFor(snapshot, 'organizer') },
      taskId,
    );
    const read_ = readSliceAnswer(parse(answer));
    if (read_) {
      setSlicing(taskId, { status: 'ready', slices: read_.slices, by: 'ai', startedAt, finishedAt: now(), ...(read_.why ? { why: read_.why } : {}), ...(answer ? { credits: answer.credits, model: answer.model } : {}) });
      return;
    }
    const plain = plainSlices(task);
    if (plain.length < 2) {
      setSlicing(taskId, { status: 'failed', slices: [], by: 'rules', startedAt, finishedAt: now(), problem: t.parallel.slicing.noCriteria });
      return;
    }
    setSlicing(taskId, { status: 'ready', slices: plain, by: 'rules', startedAt, finishedAt: now() });
  }

  async function saveSlices(taskId: string, slices: CardSlice[]): Promise<void> {
    const current = taskOf(taskId)?.slicing;
    if (!current || current.status === 'created' || current.status === 'creating') return;
    const kept = cleanOrder(
      slices
        .map((slice) => ({ ...slice, title: slice.title.trim().slice(0, 160), summary: slice.summary.trim(), acceptance: slice.acceptance.map((line) => line.trim()).filter(Boolean) }))
        .filter((slice) => slice.title)
        .slice(0, MAX_SLICES),
    );
    setSlicing(taskId, { ...current, status: 'ready', slices: kept });
  }

  async function createSlices(taskId: string): Promise<{ created: number }> {
    const task = taskOf(taskId);
    const slicing = task?.slicing;
    const azure = services.azure;
    const org = orgOf();
    if (!task || !slicing || slicing.status !== 'ready' || slicing.slices.length < 2) throw new Error(t.parallel.slicing.nothing);
    if (!azure || !org || task.cardId === undefined || !read().features.cardsCreate) throw new Error(t.parallel.slicing.noCard);
    const snapshot = read();
    const system = snapshot.systems.find((each) => each.id === task.systemId);
    const project = task.card ? projectOfCard(task.card.url) || system?.cards.azureProject : system?.cards.azureProject;
    if (!project) throw new Error(t.parallel.slicing.noCard);
    let defaultType: string | undefined;
    let areaPath: string | undefined;
    let pattern: BoardPattern | undefined;
    if (system) {
      const target = await azure.cardTarget(org, project, system.cards.board).catch(() => undefined);
      defaultType = target?.type;
      areaPath = target?.areaPath;
      pattern = await azure.boardPattern?.(org, project, system.cards.board, AbortSignal.timeout(10_000)).catch(() => undefined);
    }
    const type = sliceCardType(task.card?.type, defaultType);
    const typeFields = pattern ? (await cardTypesIn(read(), services, project)).find((each) => each.name === type)?.fields : undefined;
    setSlicing(taskId, { ...slicing, status: 'creating', cardType: type });
    // Uma parte já criada (numa tentativa que parou no meio) não é criada de novo.
    const created = [...(slicing.created ?? [])];
    try {
      for (const slice of slicing.slices) {
        if (created.some((made) => made.sliceId === slice.id)) continue;
        const after = slice.after.flatMap((id) => created.filter((made) => made.sliceId === id).map((made) => made.cardId));
        const fields: CardFieldChange[] = [
          { op: 'add' as const, path: '/fields/System.Title', value: slice.title },
          { op: 'add' as const, path: '/fields/System.Description', value: sliceDescription(slice, { cardId: task.cardId, title: task.title }, slicing.slices) },
          ...(slice.acceptance.length > 0 ? [{ op: 'add' as const, path: '/fields/Microsoft.VSTS.Common.AcceptanceCriteria', value: `<ul>${slice.acceptance.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ul>` }] : []),
          ...(areaPath ? [{ op: 'add' as const, path: '/fields/System.AreaPath', value: areaPath }] : []),
          { op: 'add' as const, path: '/fields/Microsoft.VSTS.Common.Priority', value: task.priority },
        ];
        // A sprint de agora e os campos que o time sempre preenche, como nos outros cards do board.
        // Um campo que o tipo não tem fica de fora (sem a lista de campos, só os do próprio Azure).
        fields.push(...boardFieldsOf({}, pattern, typeFields, fields));
        const card = await azure.createCard(org, project, type, fields, { links: [{ kind: 'parent', id: task.cardId }, ...after.map((id) => ({ kind: 'after' as const, id }))] });
        created.push({ sliceId: slice.id, cardId: card.id, url: card.url });
        setSlicing(taskId, { ...slicing, status: 'creating', cardType: type, created: [...created] });
      }
    } catch (error) {
      setSlicing(taskId, { ...slicing, status: 'ready', cardType: type, ...(created.length > 0 ? { created } : {}), problem: saidOf(error) });
      throw error;
    }
    const at = now();
    changeTask(taskId, (current) => ({
      ...current,
      slicing: { ...slicing, status: 'created', cardType: type, created, finishedAt: at },
      history: [{ at, text: t.parallel.slicing.history(created.map((made) => made.cardId)) }, ...current.history],
    }));
    return { created: created.length };
  }

  async function dismissSlices(taskId: string): Promise<void> {
    const slicing = taskOf(taskId)?.slicing;
    if (slicing?.status === 'creating') return;
    setSlicing(taskId, undefined);
  }

  /* ----------------------------------------------------- os cards do time */

  /** Os cards abertos do time pelo Azure; sem ele, as tarefas da pessoa que ainda estão "A fazer". */
  async function openCards(): Promise<PlanCard[]> {
    const snapshot = read();
    const org = orgOf();
    const projects = cardProjects(snapshot);
    if (services.azure?.teamCards && org && projects.length > 0 && snapshot.features.cards) {
      const cards: AzureCard[] = await services.azure.teamCards(org, projects).catch(() => []);
      if (cards.length > 0) {
        return cards.map((card) => {
          const system = systemOfCard(snapshot.systems, card);
          const mine = card.assignedTo && /^(você|voce)$/i.test(card.assignedTo);
          return {
            id: card.id,
            title: card.title,
            type: card.type,
            summary: textOfHtml(card.description).slice(0, 600),
            url: card.url,
            ...(system ? { systemId: system.id } : {}),
            ...(card.assignedTo ? { assignedTo: mine ? t.parallel.common.you : card.assignedTo } : {}),
            ...(card.dueOn ? { dueOn: card.dueOn } : {}),
            ...(card.priority !== undefined ? { priority: card.priority } : {}),
          };
        });
      }
    }
    return snapshot.tasks
      .filter((task) => task.stage === 'todo' && task.cardId !== undefined && task.card)
      .map((task) => ({
        id: task.cardId!,
        title: task.title,
        type: task.card?.type ?? '',
        summary: task.summary.slice(0, 600),
        url: task.card!.url,
        ...(task.systemId ? { systemId: task.systemId } : {}),
        assignedTo: t.parallel.common.you,
        ...(task.dueOn ? { dueOn: task.dueOn } : {}),
        priority: task.priority,
      }));
  }

  /* ----------------------------------------------------- o plano da semana */

  async function makeWeekPlan(): Promise<WeekPlan> {
    const cards = await openCards();
    const snapshot = read();
    const at = now();
    const plan = planWeek({ cards, notes: snapshot.brain, repositories: snapshot.repositories, systems: snapshot.systems, team: snapshot.team, at, week: mondayOf(new Date(at)) });
    const knows = whoKnows(snapshot.team);
    const people = teamPeople(snapshot.team, { includeMine: true }).map((person) => ({
      name: person.name,
      areas: [...knows.entries()]
        .flatMap(([area, counts]) => (counts.has(person.name) ? [{ area, count: counts.get(person.name)! }] : []))
        .sort((a, b) => b.count - a.count)
        .slice(0, 5)
        .map((each) => each.area),
    }));
    const systemName = (id?: string): string | undefined => snapshot.systems.find((system) => system.id === id)?.name;
    const answer =
      plan.items.length > 0 && people.length > 0
        ? await ask({
            kind: 'week-plan',
            cards: plan.items.map((item) => {
              const card = plan.cards.find((each) => each.id === item.cardId)!;
              const system = systemName(card.systemId);
              return { id: card.id, title: card.title, type: card.type, areas: item.areas, clashes: item.clashes, wave: item.wave, ...(system ? { system } : {}), ...(item.person ? { person: item.person } : {}) };
            }),
            people,
            model: modelFor(snapshot, 'writer'),
          })
        : null;
    const withAi = readPlanAnswer(parse(answer), plan, people.map((person) => person.name));
    const final: WeekPlan = withAi ? { ...withAi, ...(answer ? { credits: answer.credits, model: answer.model } : {}) } : plan;
    write({ ...read(), weekPlan: final });
    return final;
  }

  /** O e-mail de quem o plano sugeriu, pelo que o Git diz das branches: assim o Azure acha a pessoa certa. */
  function identityOf(name: string): string {
    const person = teamPeople(read().team, { includeMine: true }).find((each) => each.name === name);
    const email = person?.branches.find((branch) => branch.authorEmail)?.authorEmail;
    return email ? `${name} <${email}>` : name;
  }

  async function assignPlanCard(cardId: number): Promise<{ ok: true } | { ok: false; said: string }> {
    const plan = read().weekPlan;
    const item = plan?.items.find((each) => each.cardId === cardId);
    const azure = services.azure;
    const org = orgOf();
    if (!plan || !item?.person) return { ok: false, said: t.parallel.plan.nobody };
    if (!azure || !org) return { ok: false, said: t.parallel.common.offline };
    try {
      for (let attempt = 0; ; attempt++) {
        const { rev } = await azure.cardNow(org, cardId);
        try {
          await azure.changeCard(org, cardId, [{ op: 'add', path: '/fields/System.AssignedTo', value: identityOf(item.person) }], rev);
          break;
        } catch (error) {
          if (error instanceof CardChangedError && attempt === 0) continue;
          throw error;
        }
      }
    } catch (error) {
      return { ok: false, said: saidOf(error) };
    }
    const latest = read().weekPlan;
    if (latest) write({ ...read(), weekPlan: { ...latest, assigned: [...new Set([...(latest.assigned ?? []), cardId])], cards: latest.cards.map((card) => (card.id === cardId ? { ...card, assignedTo: item.person } : card)) } });
    return { ok: true };
  }

  /* ----------------------------------------------------- o primeiro dia */

  async function makeFirstDay(input: { systemId: string; newcomer?: string }): Promise<FirstDayGuide> {
    const snapshot = read();
    const system = snapshot.systems.find((each) => each.id === input.systemId);
    if (!system) throw new Error(`Unknown system "${input.systemId}".`);
    const cards = await openCards();
    const newcomer = input.newcomer?.trim().slice(0, 80);
    const guide = plainFirstDay({ system, repositories: snapshot.repositories, notes: snapshot.brain, team: snapshot.team, cards, at: now(), ...(newcomer ? { newcomer } : {}) });
    const answer = await ask({
      kind: 'first-day',
      system: system.name,
      ...(newcomer ? { newcomer } : {}),
      facts: {
        howTo: guide.howTo,
        where: guide.where.map((each) => (each.paths.length > 0 ? `${each.text} (${each.paths.join(', ')})` : each.text)),
        rules: guide.rules,
        careful: guide.careful,
        who: guide.whoNotes,
        people: guide.people,
        repositories: guide.repositories.map((repository) => repository.name),
      },
      candidates: guide.firstTasks.map((task) => ({ id: task.cardId, title: task.title, type: task.type })),
      model: modelFor(snapshot, 'writer'),
    });
    const withAi = readFirstDayAnswer(parse(answer), guide);
    const final: FirstDayGuide = withAi ? { ...withAi, ...(answer ? { credits: answer.credits, model: answer.model } : {}) } : guide;
    write({ ...read(), firstDay: final });
    return final;
  }

  return { proposeSlices, saveSlices, createSlices, dismissSlices, makeWeekPlan, assignPlanCard, makeFirstDay };
}
