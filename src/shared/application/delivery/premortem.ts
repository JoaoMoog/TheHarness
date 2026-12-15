import type { MaestroApi, Snapshot } from '../../contracts/api';
import { modelFor } from '../../domain/ai/ai-provider';
import { healthConfig } from '../../domain/delivery/health';
import { PREMORTEM_RISKS, premortemByRules, readPremortemAnswer, watchableSignals } from '../../domain/delivery/premortem';
import type { Premortem, PremortemFacts, PremortemRisk } from '../../domain/delivery/premortem';
import type { RiskFacts } from '../../domain/delivery/risk';
import { monthAllowance } from '../../domain/costs/budget';
import { withOutsideSpend } from '../../domain/costs/spend-log';
import { redactSecrets } from '../../kernel/redact';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { t } from '../../presentation/textos';
import { aiOf } from '../ai/ai';
import type { Services } from '../ports';

/**
 * O pré-mortem da Subida (`domain/delivery/premortem`): junta o que o Git diz
 * do que sobe (o mesmo da nota de risco), os erros em produção do sistema, os
 * bugs que voltaram e as regras que a revisão aprendeu, e pede ao Copilot da
 * pessoa os três jeitos mais prováveis de dar errado. Sem a IA, as regras
 * escrevem os três. Nada é guardado aqui: o pré-mortem vai junto quando a
 * pessoa agenda.
 */

export interface PremortemHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  /** O que o Git diz do que sobe: o mesmo da nota de risco. */
  assessRisk(input: { taskIds: string[]; environment: 'prod' }): Promise<RiskFacts>;
}

export type PremortemActions = Pick<MaestroApi, 'premortemFor'>;

/** Quanto a IA pode levar. */
const PREMORTEM_TIMEOUT_MS = 60_000;
/** Quanto tempo para trás os erros em produção e os bugs que voltaram contam. */
const PAST_DAYS = 120;

export function premortemActions(host: PremortemHost): PremortemActions {
  const { read, write, services } = host;
  return {
    async premortemFor({ taskIds }) {
      const snapshot = read();
      const at = host.context().now;
      const tasks = snapshot.tasks.filter((task) => taskIds.includes(task.id));
      const systems = new Set(tasks.flatMap((task) => (task.systemId ? [task.systemId] : [])));
      const since = Date.parse(at) - PAST_DAYS * 86_400_000;
      const risk = await host.assessRisk({ taskIds, environment: 'prod' }).catch((): RiskFacts => ({ files: [], bugFixes: {}, historyDays: 0, unmeasured: [] }));
      const facts: PremortemFacts = {
        risk,
        incidents: (snapshot.incidents ?? [])
          .filter((incident) => Date.parse(incident.since) >= since && (systems.size === 0 || !incident.systemId || systems.has(incident.systemId)))
          .slice(0, 6)
          .map((incident) => ({ alarm: incident.alarm, at: incident.since })),
        returned: snapshot.tasks
          .filter((task) => (task.bugOrigins ?? []).some((origin) => origin.verdict === 'confirmed' && Date.parse(origin.at) >= since) && (systems.size === 0 || (task.systemId && systems.has(task.systemId))))
          .slice(0, 6)
          .map((task) => task.title),
        can: watchableSignals(snapshot, healthConfig(snapshot.variables).alarmPrefixes.length > 0),
      };
      const byRules = (): Premortem => ({ at, by: 'rules', watch: false, risks: withIds(premortemByRules(facts, t.premortem.rules)) });

      const ai = snapshot.features.ai ? aiOf(services, snapshot)?.service : undefined;
      const month = monthAllowance(snapshot, new Date(at));
      if (!ai?.assist || month?.over) return byRules();
      try {
        const answer = await ai.assist(
          {
            kind: 'premortem',
            tasks: tasks.map((task) => ({ title: task.title, ...(task.cardId ? { card: task.cardId } : {}) })),
            files: risk.files
              .slice()
              .sort((a, b) => b.added + b.removed - (a.added + a.removed))
              .slice(0, 40)
              .map((file) => ({ path: `${file.repository}:${file.path}`, lines: file.added + file.removed, fixes: risk.bugFixes[`${file.repository}:${file.path}`] ?? 0 })),
            incidents: facts.incidents.map((incident) => `${incident.at.slice(0, 10)}: ${redactSecrets(incident.alarm)}`),
            returned: facts.returned.map((title) => redactSecrets(title)),
            rules: (snapshot.reviewLessons ?? []).filter((lesson) => lesson.status === 'adopted').slice(0, 8).map((lesson) => lesson.rule),
            services: facts.can.services,
            alarms: facts.can.alarms,
            model: modelFor(snapshot, 'writer'),
          },
          AbortSignal.timeout(PREMORTEM_TIMEOUT_MS),
        );
        if (answer.credits > 0) {
          const latest = read();
          write(withOutsideSpend({ ...latest, aiUsage: { ...latest.aiUsage, used: latest.aiUsage.used + Math.ceil(answer.credits) } }, 'assist', answer.credits, host.context().now));
        }
        const risks = readPremortemAnswer(answer.answer, facts.can);
        if (!risks) return byRules();
        // A IA disse menos de três: as regras completam.
        const filled = [...risks, ...premortemByRules(facts, t.premortem.rules).filter((rule) => !risks.some((each) => each.title === rule.title))].slice(0, PREMORTEM_RISKS);
        return { at, by: 'ai', watch: false, risks: withIds(filled), credits: answer.credits, ...(answer.model ? { model: answer.model } : {}) };
      } catch {
        return byRules();
      }
    },
  };
}

const withIds = (risks: ReadonlyArray<Omit<PremortemRisk, 'id'>>): PremortemRisk[] => risks.map((risk, index) => ({ ...risk, id: `r${index + 1}` }));
