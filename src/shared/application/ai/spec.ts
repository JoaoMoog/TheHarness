import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { Task } from '../../domain/model';
import { aiTarget, modelFor } from '../../domain/ai/ai-provider';
import { changeTask } from '../../domain/connections/connected-state';
import { withTaskSpend } from '../../domain/tasks/cost';
import { pickNotes, systemSummary } from '../../domain/brain/brain-search';
import { cleanSpec, readSpecAnswer, specByRules } from '../../domain/ai/spec';
import type { SpecLists, TaskSpec } from '../../domain/ai/spec';
import { monthAllowance } from '../../domain/costs/budget';
import { redactSecrets } from '../../kernel/redact';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { t } from '../../presentation/textos';
import { aiOf } from './ai';
import type { Services } from '../ports';

/**
 * A especificação antes do código (`domain/ai/spec`): a IA (o Copilot da
 * pessoa, num pedido curto, sem ler o código) escreve a folha a partir do card,
 * da pré-validação e do Cérebro; a pessoa muda o que quiser e aprova. Nada sai
 * do app aqui: a folha fica na tarefa e só vai para o card com o "Aprovar" do
 * sino (um pedido de comentário, como os do chat).
 */

export interface SpecHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
}

export type SpecActions = Pick<MaestroApi, 'writeSpec' | 'saveSpec' | 'approveSpec' | 'dropSpec'>;

/** Quanto a IA pode levar para escrever a folha. */
const SPEC_TIMEOUT_MS = 90_000;

export function specActions(host: SpecHost): SpecActions {
  const { read, write, services } = host;
  const now = (): string => host.context().now;

  function setSpec(taskId: string, change: (spec: TaskSpec | undefined, task: Task) => TaskSpec | undefined): void {
    write(changeTask(read(), taskId, (task) => {
      const spec = change(task.spec, task);
      return spec === task.spec ? task : { ...task, spec };
    }));
  }

  return {
    async writeSpec(taskId, asked) {
      const snapshot = read();
      const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
      if (!task) throw new Error(`Unknown task "${taskId}".`);
      const at = now();
      const previous = task.spec && task.spec.status !== 'writing' ? cleanSpec(task.spec) : undefined;
      const said = asked?.trim().slice(0, 600) || undefined;
      setSpec(taskId, () => ({ ...(previous ?? specByRules(task)), status: 'writing', at, by: 'rules', ...(said ? { asked: said } : {}) }));

      const system = snapshot.systems.find((candidate) => candidate.id === task.systemId);
      const ai = snapshot.features.ai ? aiOf(services, snapshot)?.service : undefined;
      const month = monthAllowance(snapshot, new Date(at));
      // Sem a IA (ou com o orçamento do mês acabado), a folha sai das regras: a pessoa completa.
      if (!ai?.assist || month?.over || (system && !system.aiAllowed)) {
        setSpec(taskId, () => ({ ...specByRules(task), status: 'ready', at, by: 'rules', ...(said ? { asked: said } : {}) }));
        return;
      }
      const notes = system
        ? [...systemSummary(snapshot.brain, system.id), ...pickNotes(snapshot.brain, { systemId: system.id, systemName: system.name, repositoryIds: system.repositoryIds, text: [task.title, task.summary, ...task.acceptance].join('\n') })]
        : [];
      try {
        const answer = await ai.assist(
          {
            kind: 'spec',
            task: {
              title: task.title,
              summary: redactSecrets(task.summary),
              acceptance: task.acceptance,
              ...(task.cardType ? { type: task.cardType } : {}),
            },
            systemName: system?.name ?? '',
            findings: (task.prevalidation?.findings ?? []).slice(0, 20).map((finding) => ({ text: redactSecrets(finding.text), ...(finding.repository ? { repository: finding.repository } : {}), ...(finding.path ? { path: finding.path } : {}) })),
            where: (task.reproduction?.where ?? []).slice(0, 10).map((point) => ({ text: redactSecrets(point.text), ...(point.repository ? { repository: point.repository } : {}), ...(point.path ? { path: point.path } : {}) })),
            notes: [...new Map(notes.map((note) => [note.id, note])).values()].slice(0, 12).map((note) => redactSecrets(note.text.slice(0, 400))),
            rules: (snapshot.reviewLessons ?? []).filter((lesson) => lesson.status === 'adopted').slice(0, 8).map((lesson) => lesson.rule),
            ...(previous && said ? { previous, asked: said } : {}),
            model: modelFor(snapshot, 'writer'),
          },
          AbortSignal.timeout(SPEC_TIMEOUT_MS),
        );
        if (answer.credits > 0) {
          const latest = read();
          const counted = { ...latest, aiUsage: { ...latest.aiUsage, used: latest.aiUsage.used + Math.ceil(answer.credits) } };
          write(withTaskSpend(counted, taskId, { kind: 'assist', provider: aiTarget(snapshot), credits: answer.credits, at: now() }));
        }
        const lists = readSpecAnswer(answer.answer);
        setSpec(taskId, (current) =>
          current?.at !== at
            ? current
            : lists
              ? { ...lists, status: 'ready', at, by: 'ai', credits: answer.credits, ...(answer.model ? { model: answer.model } : {}), ...(said ? { asked: said } : {}) }
              : { ...specByRules(task), status: 'ready', at, by: 'rules', problem: t.spec.aiUnreadable },
        );
      } catch (error) {
        const problem = error instanceof Error ? redactSecrets(error.message).slice(0, 200) : t.spec.aiFailed;
        setSpec(taskId, (current) => (current?.at !== at ? current : { ...specByRules(task), status: 'ready', at, by: 'rules', problem }));
      }
    },

    async saveSpec(taskId, lists) {
      const clean = cleanSpec(lists);
      // Mexer na folha aprovada a devolve para "pronta": precisa aprovar de novo.
      setSpec(taskId, (current) => (current && current.status !== 'writing' ? { ...current, ...clean, status: 'ready', approvedAt: undefined } : current));
    },

    async approveSpec(taskId, lists) {
      const clean: SpecLists = cleanSpec(lists);
      const at = now();
      setSpec(taskId, (current) => ({ ...(current ?? { at, by: 'rules' as const }), ...clean, status: 'approved', approvedAt: at, problem: undefined }));
      write(changeTask(read(), taskId, (task) => ({ ...task, history: [{ at, text: t.spec.history.approved(clean.done.length) }, ...task.history] })));
    },

    async dropSpec(taskId) {
      setSpec(taskId, () => undefined);
    },
  };
}
