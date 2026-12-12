import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { IncidentReport, ProductionIncident } from '../../domain/model';
import { NOTE_MAX, NOTES_KEPT, openedWar, postmortemFacts, rulesReport, statusDue, statusEveryMinutes } from '../../domain/delivery/war-room';
import { readPostmortemAnswer } from '../../domain/ai/assist';
import { addAlerts } from '../../domain/control/alerts';
import { modelFor, aiTarget } from '../../domain/ai/ai-provider';
import { withTaskSpend } from '../../domain/tasks/cost';
import { changeTask } from '../../domain/connections/connected-state';
import * as change from '../../domain/tasks/transitions';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { redactSecrets } from '../../kernel/redact';
import { t } from '../../presentation/textos';
import { aiOf } from '../ai/ai';
import type { Services } from '../ports';

/**
 * A sala de guerra do incidente e o relatório pós-incidente.
 *
 * Abrir, anotar e copiar a mensagem de status só mexem no que o app guarda.
 * Fechar chama a IA (se houver e o sistema deixar) para escrever o relatório;
 * sem ela, sai o das regras. Os cards de ação só vão para o Azure no clique.
 * O Teams continua só lido: a mensagem de status é copiada pela pessoa.
 */

export interface WarRoomHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  /** Cria o card da tarefa no board do sistema. */
  createCard(taskId: string): Promise<void>;
}

export type WarRoomActions = Pick<MaestroApi, 'openWarRoom' | 'addIncidentNote' | 'incidentStatusSent' | 'closeIncident' | 'makeIncidentActionCards'> & {
  /** O lembrete da mensagem de status, quando passou da hora. */
  tick(): Promise<void>;
  /** Espera o relatório que está sendo escrito (para os testes). */
  settled(): Promise<void>;
};

/** Quanto a IA pode levar para escrever o relatório. */
const REPORT_TIMEOUT_MS = 90_000;

export function warRoomActions(host: WarRoomHost): WarRoomActions {
  const { read, write, services } = host;
  const writing = new Map<string, Promise<void>>();

  const incidentOf = (id: string): ProductionIncident | undefined => (read().incidents ?? []).find((each) => each.id === id);
  const account = (): string | undefined => read().connections.find((connection) => connection.id === 'azure')?.account || undefined;

  function patch(id: string, edit: (incident: ProductionIncident) => ProductionIncident): void {
    const snapshot = read();
    write({ ...snapshot, incidents: (snapshot.incidents ?? []).map((incident) => (incident.id === id ? edit(incident) : incident)) });
  }

  function need(id: string): ProductionIncident {
    const incident = incidentOf(id);
    if (!incident) throw new Error(`Unknown incident "${id}".`);
    return incident;
  }

  /** O relatório pela IA, quando dá; senão, pelas regras. Fica guardado no incidente. */
  async function writeReport(id: string): Promise<void> {
    const context = host.context();
    const incident = incidentOf(id);
    if (!incident?.war) return;
    const snapshot = read();
    const fallback = rulesReport(snapshot, incident, context.now, context.newId);
    const system = snapshot.systems.find((each) => each.id === incident.systemId);
    const aiAllowed = snapshot.features.ai && (system ? system.aiAllowed : true);
    const ai = aiAllowed ? aiOf(services, snapshot) : null;
    let report: IncidentReport = fallback;
    if (ai?.service.assist) {
      try {
        const asked = await ai.service.assist(
          { kind: 'postmortem', alarm: incident.alarm, facts: postmortemFacts(snapshot, incident).map((fact) => redactSecrets(fact)), model: modelFor(snapshot, 'writer') },
          AbortSignal.timeout(REPORT_TIMEOUT_MS),
        );
        if (asked.credits > 0) {
          const latest = read();
          const counted = { ...latest, aiUsage: { ...latest.aiUsage, used: latest.aiUsage.used + Math.ceil(asked.credits) } };
          write(incident.taskId ? withTaskSpend(counted, incident.taskId, { kind: 'assist', provider: aiTarget(latest), credits: asked.credits, at: host.context().now }) : counted);
        }
        const read_ = readPostmortemAnswer(asked.answer);
        if (read_) {
          report = {
            status: 'done',
            at: host.context().now,
            by: 'ai',
            summary: read_.summary,
            impact: incident.war.impact?.trim() || read_.impact || fallback.impact,
            cause: read_.cause,
            lessons: read_.lessons,
            actions: read_.actions.length > 0 ? read_.actions.map((action) => ({ id: context.newId('act'), title: action.title, ...(action.why ? { why: action.why } : {}) })) : fallback.actions,
          };
        }
      } catch {
        // A IA não respondeu a tempo (ou recusou): fica o relatório das regras, para a pessoa completar.
      }
    }
    patch(id, (current) => (current.war ? { ...current, war: { ...current.war, report } } : current));
  }

  return {
    async openWarRoom(incidentId) {
      const incident = need(incidentId);
      if (incident.war) return;
      patch(incidentId, (current) => openedWar(current, host.context().now, account()));
    },

    async addIncidentNote(incidentId, text) {
      const said = redactSecrets(text.trim()).slice(0, NOTE_MAX);
      if (!said) throw new Error('A note needs text.');
      const incident = need(incidentId);
      if (incident.war?.closedAt) throw new Error(t.warRoom.problem.closed);
      const context = host.context();
      const by = account();
      patch(incidentId, (current) => {
        const war = (openedWar(current, context.now, by).war)!;
        return { ...current, war: { ...war, notes: [{ id: context.newId('note'), at: context.now, text: said, ...(by ? { by } : {}) }, ...war.notes].slice(0, NOTES_KEPT) } };
      });
    },

    async incidentStatusSent(incidentId, text) {
      const incident = need(incidentId);
      if (!incident.war) throw new Error(t.warRoom.problem.notOpen);
      const at = host.context().now;
      patch(incidentId, (current) => (current.war ? { ...current, war: { ...current.war, updates: [{ at, text: text.slice(0, 2000) }, ...current.war.updates].slice(0, NOTES_KEPT) } } : current));
    },

    async closeIncident(incidentId, input = {}) {
      const incident = need(incidentId);
      if (incident.war?.closedAt && incident.war.report) return;
      const context = host.context();
      const impact = input.impact?.trim() ? redactSecrets(input.impact.trim()).slice(0, NOTE_MAX) : undefined;
      patch(incidentId, (current) => {
        const war = openedWar(current, context.now, account()).war!;
        const placeholder: IncidentReport = { status: 'writing', at: context.now, by: 'rules', summary: '', impact: '', cause: '', lessons: [], actions: [] };
        return { ...current, war: { ...war, closedAt: context.now, ...(impact ? { impact } : {}), report: placeholder } };
      });
      const running = writeReport(incidentId).finally(() => writing.delete(incidentId));
      writing.set(incidentId, running);
      await running;
    },

    async makeIncidentActionCards(incidentId, actionIds) {
      const incident = need(incidentId);
      const report = incident.war?.report;
      if (!report || report.status !== 'done') return;
      const wanted = actionIds ? new Set(actionIds) : null;
      for (const action of report.actions) {
        if (action.taskId || (wanted && !wanted.has(action.id))) continue;
        const context = host.context();
        const draft = {
          title: action.title,
          summary: t.warRoom.report.cardSummary(incident.alarm, action.why),
          acceptance: [],
          priority: 2 as const,
          ...(incident.systemId ? { systemId: incident.systemId } : {}),
        };
        const item = change.addInboxItem(read(), { text: draft.summary, from: t.warRoom.title, source: 'other', ...(incident.systemId ? { systemId: incident.systemId } : {}) }, context);
        const made = change.convertInboxItem(item.snapshot, item.result.id, draft, context);
        const taskId = made.result.id;
        write(changeTask(made.snapshot, taskId, (task) => ({ ...task, history: [{ at: context.now, text: t.warRoom.report.history(incident.alarm) }, ...task.history] })));
        let problem: string | undefined;
        if (read().features.cardsCreate && incident.systemId) {
          try {
            await host.createCard(taskId);
          } catch (error) {
            problem = String((error as Error)?.message ?? error).slice(0, 300);
          }
        }
        patch(incidentId, (current) => {
          const war = current.war;
          if (!war?.report) return current;
          return { ...current, war: { ...war, report: { ...war.report, actions: war.report.actions.map((each) => (each.id === action.id ? { ...each, taskId, ...(problem ? { problem } : { problem: undefined }) } : each)) } } };
        });
      }
    },

    async tick() {
      const now = new Date(host.context().now);
      const snapshot = read();
      const every = statusEveryMinutes(snapshot.variables);
      const drafts = (snapshot.incidents ?? []).flatMap((incident) => {
        const due = statusDue(incident, every, now);
        if (!due?.due) return [];
        // Um aviso por janela: a chave muda a cada mensagem enviada.
        const last = incident.war!.updates[0]?.at ?? incident.war!.openedAt;
        return [{ key: `incident-status:${incident.id}:${last}`, group: 'health' as const, title: t.warRoom.status.alertTitle(incident.alarm), body: t.warRoom.status.alertBody, tone: 'warn' as const, target: { kind: 'incident' as const, incidentId: incident.id } }];
      });
      if (drafts.length > 0) write(addAlerts(read(), drafts, host.context()));
    },

    async settled() {
      while (writing.size > 0) await Promise.all([...writing.values()]);
    },
  };
}
