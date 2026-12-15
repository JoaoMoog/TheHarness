import type { MaestroApi, Snapshot } from '../../contracts/api';
import { linkSessions } from '../../domain/vscode/agents';
import type { VsCodeAgentsReading } from '../../domain/vscode/agents';
import type { Services } from '../ports';

/**
 * Os agentes do VS Code no Maestro (ideia 4 de dezembro): o que o host do VS
 * Code diz vira `snapshot.vscodeAgents` (só na memória), cada sessão ligada à
 * sua tarefa; e "Aprovar"/"Recusar" no "Para aprovar" responde o pedido lá.
 */

export interface VsCodeAgentsHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  services: Services;
}

export interface VsCodeAgentsActions extends Pick<MaestroApi, 'answerVsCodeAgent'> {
  /** Começa a ouvir o host (uma vez, ao abrir). */
  start(): void;
  /** O endereço mudou: liga de novo. */
  refresh(): Promise<void>;
}

export function vscodeAgentsActions(host: VsCodeAgentsHost): VsCodeAgentsActions {
  const service = host.services.vscodeAgents;
  let started = false;

  function show(reading: VsCodeAgentsReading | null): void {
    const snapshot = host.read();
    if (!reading) {
      if (snapshot.vscodeAgents) {
        const { vscodeAgents: _gone, ...rest } = snapshot;
        host.write(rest);
      }
      return;
    }
    host.write({ ...snapshot, vscodeAgents: { ...reading, sessions: linkSessions(reading.sessions, snapshot.tasks, snapshot.repositories) } });
  }

  return {
    start() {
      if (started || !service) return;
      started = true;
      service.watch(show);
    },
    async refresh() {
      await service?.refresh();
    },
    async answerVsCodeAgent(pendingId, approve) {
      const snapshot = host.read();
      const session = snapshot.vscodeAgents?.sessions.find((each) => each.pending.some((pending) => pending.id === pendingId));
      const pending = session?.pending.find((each) => each.id === pendingId);
      if (!service || !session || !pending) return 'gone';
      const answered = await service.answer({ session: session.uri, chat: pending.chat, turnId: pending.turnId, toolCallId: pending.toolCallId, approve });
      // Some daqui já, sem esperar o VS Code contar: o pedido foi respondido (ou já não esperava).
      const now = host.read();
      if (now.vscodeAgents) {
        host.write({
          ...now,
          vscodeAgents: { ...now.vscodeAgents, sessions: now.vscodeAgents.sessions.map((each) => (each.uri === session.uri ? { ...each, pending: each.pending.filter((one) => one.id !== pendingId) } : each)) },
        });
      }
      return answered ? 'answered' : 'gone';
    },
  };
}
