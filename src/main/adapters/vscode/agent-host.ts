import { randomUUID } from 'node:crypto';
import { SUPPORTED_PROTOCOL_VERSIONS } from '@microsoft/agent-host-protocol';
import type { ActionEnvelope, SessionState, SessionSummary, StateAction } from '@microsoft/agent-host-protocol';
import { AhpClient, AhpStateMirror, RpcError } from '@microsoft/agent-host-protocol/client';
import type { AhpTransport, Subscription } from '@microsoft/agent-host-protocol/client';
import { WebSocketTransport } from '@microsoft/agent-host-protocol/ws';
import type { VsCodeAgentsService } from '@shared/application/ports';
import { VSCODE_SESSIONS_MAX, folderOf, localHostAddress, plainOf, stateOfStatus } from '@shared/domain/vscode/agents';
import type { VsCodeAgentsReading, VsCodeHostStatus, VsCodePending, VsCodeSession } from '@shared/domain/vscode/agents';

/**
 * O Maestro como cliente do Agent Host Protocol (AHP) do VS Code: liga ao host
 * deste computador (`code agent host`), lê as sessões dos agentes e o que cada
 * uma espera da pessoa, e responde quando ela aprova ou recusa no Maestro.
 *
 * Travas:
 *   - só endereço local (127.0.0.1, localhost, [::1]): qualquer outro é recusado
 *     antes de abrir conexão;
 *   - só despacha `chat/toolCallConfirmed`, e só para um pedido que está
 *     esperando agora; nunca cria sessão, nunca manda mensagem ao agente;
 *   - caiu, tenta de novo a cada meio minuto, em silêncio.
 */

const ROOT = 'ahp-root://';
/** `ActionType.ChatToolCallConfirmed` (um const enum, que não chega ao código compilado). */
const TOOL_CALL_CONFIRMED = 'chat/toolCallConfirmed';
const RETRY_MS = 30_000;
const EMIT_DELAY_MS = 250;
/** -32005 no AHP: o host não fala nenhuma das versões oferecidas. */
const UNSUPPORTED_VERSION = -32005;

export interface VsCodeAgentsOptions {
  /** O endereço guardado (VSCODE_AGENT_HOST), com o token do host. */
  address(): string | undefined;
  note?: (what: string, detail?: Record<string, unknown>) => void;
  /** Como abrir a conexão: o WebSocket de verdade; os testes passam um par em memória. */
  transport?: (address: string) => Promise<AhpTransport>;
  /** Quanto esperar para tentar de novo depois de cair (meio minuto). */
  retryMs?: number;
}

export function createVsCodeAgents(options: VsCodeAgentsOptions): VsCodeAgentsService {
  const note = options.note ?? (() => undefined);
  const clientId = `maestro-${randomUUID()}`;
  let listener: (reading: VsCodeAgentsReading | null) => void = () => undefined;
  let client: AhpClient | null = null;
  let mirror = new AhpStateMirror();
  let summaries = new Map<string, SessionSummary>();
  let subscribed = new Set<string>();
  let status: VsCodeHostStatus = 'unreachable';
  let retry: ReturnType<typeof setTimeout> | null = null;
  let emitTimer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  /** Quando cada pedido apareceu, para a ordem do "Para aprovar". */
  const seenAt = new Map<string, string>();
  let generation = 0;

  const agentName = (provider: string): string => mirror.root.agents?.find((agent) => agent.provider === provider)?.displayName ?? provider;

  function pendingOf(state: SessionState | undefined): VsCodePending[] {
    return (state?.inputNeeded ?? []).flatMap((request) => {
      if (request.kind !== 'toolConfirmation' || request.toolCall.status !== 'pending-confirmation') return [];
      const call = request.toolCall;
      const key = request.id;
      if (!seenAt.has(key)) seenAt.set(key, new Date().toISOString());
      const title = plainOf(call.confirmationTitle) || plainOf(call.invocationMessage) || call.intention || call.displayName;
      return [{ id: request.id, chat: request.chat, turnId: request.turnId, toolCallId: call.toolCallId, title: title.slice(0, 300), tool: call.displayName || call.toolName, at: seenAt.get(key)! }];
    });
  }

  function reading(): VsCodeAgentsReading {
    const sessions: VsCodeSession[] = [...summaries.values()]
      .sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt))
      .slice(0, VSCODE_SESSIONS_MAX)
      .map((summary) => {
        const state = mirror.getSession(summary.resource);
        const folder = folderOf(summary.workingDirectories?.[0] ?? summary.project?.uri);
        const activity = state?.activity ?? summary.activity;
        return {
          uri: summary.resource,
          title: (state?.title ?? summary.title) || summary.resource,
          agent: agentName(summary.provider),
          state: stateOfStatus(state?.status ?? summary.status),
          ...(activity ? { activity } : {}),
          ...(folder ? { folder } : {}),
          modifiedAt: summary.modifiedAt,
          pending: pendingOf(state),
        };
      });
    return { status, at: new Date().toISOString(), sessions };
  }

  function emit(): void {
    if (emitTimer) return;
    emitTimer = setTimeout(() => {
      emitTimer = null;
      if (!stopped) listener(reading());
    }, EMIT_DELAY_MS);
  }

  async function follow(subscription: Subscription, mine: number): Promise<void> {
    try {
      for await (const event of subscription) {
        if (mine !== generation) return;
        if (event.type === 'action') mirror.apply(event.params as ActionEnvelope);
        else if (event.type === 'sessionAdded') {
          summaries.set(event.params.summary.resource, event.params.summary);
          void watchSession(event.params.summary.resource, mine);
        } else if (event.type === 'sessionRemoved') summaries.delete(event.params.session);
        else if (event.type === 'sessionSummaryChanged') {
          const known = summaries.get(event.params.session);
          if (known) summaries.set(event.params.session, { ...known, ...event.params.changes, resource: known.resource, provider: known.provider, createdAt: known.createdAt });
        }
        emit();
      }
    } catch {
      // A conexão caiu: `lost` cuida.
    }
    if (mine === generation) lost();
  }

  /** Assina uma sessão para saber o que ela espera (as mais recentes, até o limite). */
  async function watchSession(uri: string, mine: number): Promise<void> {
    if (!client || subscribed.has(uri) || subscribed.size >= VSCODE_SESSIONS_MAX) return;
    subscribed.add(uri);
    try {
      const { result, subscription } = await client.subscribe(uri);
      if (mine !== generation) return;
      if (result.snapshot) mirror.applySnapshot(result.snapshot);
      emit();
      void (async () => {
        try {
          for await (const event of subscription) {
            if (mine !== generation) return;
            if (event.type === 'action') {
              mirror.apply(event.params as ActionEnvelope);
              emit();
            }
          }
        } catch {
          // Fecha junto com a conexão.
        }
      })();
    } catch {
      subscribed.delete(uri);
    }
  }

  function lost(): void {
    if (stopped) return;
    status = 'unreachable';
    void close();
    listener(reading());
    schedule();
  }

  function schedule(): void {
    if (retry || stopped) return;
    retry = setTimeout(() => {
      retry = null;
      void connect();
    }, options.retryMs ?? RETRY_MS);
  }

  async function close(): Promise<void> {
    generation += 1;
    const open = client;
    client = null;
    subscribed = new Set();
    if (open) await open.shutdown().catch(() => undefined);
  }

  async function connect(): Promise<void> {
    if (stopped) return;
    await close();
    const address = localHostAddress(options.address() ?? '');
    if (!address) {
      summaries = new Map();
      mirror = new AhpStateMirror();
      listener(null);
      return;
    }
    const mine = generation;
    try {
      const transport = await (options.transport ?? ((url) => WebSocketTransport.connect(url)))(address);
      const next = new AhpClient(transport);
      client = next;
      next.connect();
      const root = next.attachSubscription(ROOT);
      const init = await next.initialize({ clientId, protocolVersions: [...SUPPORTED_PROTOCOL_VERSIONS], initialSubscriptions: [ROOT] });
      mirror = new AhpStateMirror();
      for (const snapshot of init.snapshots) mirror.applySnapshot(snapshot);
      const listed = await next.request('listSessions', { channel: ROOT, limit: VSCODE_SESSIONS_MAX });
      summaries = new Map(listed.items.map((summary) => [summary.resource, summary]));
      status = 'connected';
      note('vscode agent host connected', { sessions: summaries.size });
      void follow(root, mine);
      for (const summary of listed.items) void watchSession(summary.resource, mine);
      emit();
    } catch (error) {
      if (mine !== generation) return;
      status = error instanceof RpcError && error.code === UNSUPPORTED_VERSION ? 'bad-version' : 'unreachable';
      note('vscode agent host unreachable', { status });
      await close();
      summaries = new Map();
      listener(reading());
      if (status === 'unreachable') schedule();
    }
  }

  return {
    watch(onChange) {
      listener = onChange;
      void connect();
    },
    async refresh() {
      if (retry) clearTimeout(retry);
      retry = null;
      await connect();
    },
    async answer({ session, chat, turnId, toolCallId, approve }) {
      const open = client;
      if (!open || status !== 'connected') return false;
      const waiting = pendingOf(mirror.getSession(session)).some((pending) => pending.chat === chat && pending.toolCallId === toolCallId && pending.turnId === turnId);
      if (!waiting) return false;
      const action = approve
        ? { type: TOOL_CALL_CONFIRMED, turnId, toolCallId, approved: true, confirmed: 'user-action' }
        : { type: TOOL_CALL_CONFIRMED, turnId, toolCallId, approved: false, reason: 'denied', reasonMessage: 'Recusado no Maestro.' };
      open.dispatch(chat, action as unknown as StateAction);
      note('vscode agent answered', { approve });
      return true;
    },
    async stop() {
      stopped = true;
      if (retry) clearTimeout(retry);
      if (emitTimer) clearTimeout(emitTimer);
      await close();
    },
  };
}
