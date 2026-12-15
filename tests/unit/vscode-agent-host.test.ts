import { afterEach, describe, expect, it } from 'vitest';
import { InMemoryTransport } from '@microsoft/agent-host-protocol/client';
import type { AhpTransport } from '@microsoft/agent-host-protocol/client';
import { createVsCodeAgents } from '../../src/main/adapters/vscode/agent-host';
import type { VsCodeAgentsService } from '@shared/application/ports';
import type { VsCodeAgentsReading } from '@shared/domain/vscode/agents';

/**
 * O Maestro como cliente do Agent Host Protocol, falando com um host de
 * mentira em memória: o aperto de mão, a lista das sessões, o que a sessão
 * espera e a resposta da pessoa. Nada abre rede.
 */

const SESSION = 'ahp-session:/s1';
const CHAT = 'ahp-chat:/c1';
const AT = '2026-12-15T13:00:00.000Z';

type Message = { id?: number; method?: string; params?: Record<string, unknown> };

const summary = { resource: SESSION, provider: 'copilot', title: '#4521 limite do PIX', status: 24, createdAt: AT, modifiedAt: AT, workingDirectories: ['file:///D:/projetos/portal-api'] };
const pendingTool = {
  id: 'in-1',
  kind: 'toolConfirmation',
  chat: CHAT,
  turnId: 't1',
  toolCall: { toolCallId: 'tc1', toolName: 'run_in_terminal', displayName: 'Terminal', status: 'pending-confirmation', invocationMessage: 'npm test', confirmationTitle: 'Rodar npm test' },
};

/** O host de mentira: responde o que o Maestro pergunta e guarda o que ele despacha. */
function fakeHost(server: AhpTransport, options: { refuseVersion?: boolean } = {}): { dispatched: Message[]; asked: string[] } {
  const dispatched: Message[] = [];
  const asked: string[] = [];
  const reply = (id: number | undefined, result: unknown): void => void server.send({ jsonrpc: '2.0', id: id!, result } as never);
  void (async () => {
    for (;;) {
      const frame = await server.recv().catch(() => null);
      if (!frame) return;
      const message = (frame.kind === 'parsed' ? frame.message : frame.kind === 'text' ? JSON.parse(frame.text) : null) as Message | null;
      if (!message?.method) continue;
      asked.push(message.method);
      if (message.method === 'initialize') {
        if (options.refuseVersion) {
          void server.send({ jsonrpc: '2.0', id: message.id!, error: { code: -32005, message: 'unsupported', data: { supportedVersions: ['9.0.0'] } } } as never);
          continue;
        }
        reply(message.id, { protocolVersion: '1.1.0', serverSeq: 0, snapshots: [{ resource: 'ahp-root://', state: { agents: [{ provider: 'copilot', displayName: 'GitHub Copilot', description: '', models: [] }] }, fromSeq: 0 }] });
      } else if (message.method === 'listSessions') {
        reply(message.id, { items: [summary] });
      } else if (message.method === 'subscribe') {
        reply(message.id, { snapshot: { resource: SESSION, state: { ...summary, lifecycle: 'ready', activeClients: [], chats: [], inputNeeded: [pendingTool] }, fromSeq: 0 } });
      } else if (message.method === 'dispatchAction') {
        dispatched.push(message);
      } else if (message.id !== undefined) {
        reply(message.id, {});
      }
    }
  })();
  return { dispatched, asked };
}

let service: VsCodeAgentsService | null = null;
afterEach(async () => {
  await service?.stop();
  service = null;
});

async function readingAfter(start: (onChange: (reading: VsCodeAgentsReading | null) => void) => void, ok: (reading: VsCodeAgentsReading | null) => boolean): Promise<VsCodeAgentsReading | null> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('no reading')), 3000);
    start((reading) => {
      if (ok(reading)) {
        clearTimeout(timer);
        resolve(reading);
      }
    });
  });
}

describe('o Maestro falando com o host de agentes do VS Code', () => {
  it('lê as sessões e o que esperam, e aprovar despacha chat/toolCallConfirmed', async () => {
    const [client, server] = InMemoryTransport.pair();
    const host = fakeHost(server);
    const opened: string[] = [];
    service = createVsCodeAgents({
      address: () => 'ws://127.0.0.1:8123/?tkn=abc',
      transport: async (address) => {
        opened.push(address);
        return client;
      },
    });
    const reading = await readingAfter((onChange) => service!.watch(onChange), (each) => (each?.sessions[0]?.pending.length ?? 0) > 0);
    expect(opened).toEqual(['ws://127.0.0.1:8123/?tkn=abc']);
    expect(host.asked.slice(0, 3)).toEqual(['initialize', 'listSessions', 'subscribe']);
    expect(reading).toMatchObject({ status: 'connected', sessions: [{ uri: SESSION, agent: 'GitHub Copilot', state: 'waiting', folder: 'D:/projetos/portal-api' }] });
    expect(reading!.sessions[0]!.pending[0]).toMatchObject({ id: 'in-1', chat: CHAT, turnId: 't1', toolCallId: 'tc1', title: 'Rodar npm test', tool: 'Terminal' });

    expect(await service.answer({ session: SESSION, chat: CHAT, turnId: 't1', toolCallId: 'tc1', approve: true })).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(host.dispatched).toHaveLength(1);
    expect(host.dispatched[0]!.params).toMatchObject({ channel: CHAT, action: { type: 'chat/toolCallConfirmed', turnId: 't1', toolCallId: 'tc1', approved: true, confirmed: 'user-action' } });
    // Um pedido que não está esperando não sai.
    expect(await service.answer({ session: SESSION, chat: CHAT, turnId: 't1', toolCallId: 'outro', approve: false })).toBe(false);
    expect(host.dispatched).toHaveLength(1);
  });

  it('nunca abre conexão para um endereço que não é deste computador', async () => {
    const opened: string[] = [];
    service = createVsCodeAgents({
      address: () => 'ws://10.0.0.5:8123',
      transport: async (address) => {
        opened.push(address);
        return InMemoryTransport.pair()[0];
      },
    });
    const reading = await readingAfter((onChange) => service!.watch(onChange), () => true);
    expect(reading).toBeNull();
    expect(opened).toEqual([]);
  });

  it('um VS Code de outra versão do protocolo vira aviso, sem ficar tentando', async () => {
    const [client, server] = InMemoryTransport.pair();
    fakeHost(server, { refuseVersion: true });
    service = createVsCodeAgents({ address: () => 'ws://localhost:8123', transport: async () => client, retryMs: 10 });
    const reading = await readingAfter((onChange) => service!.watch(onChange), (each) => each?.status === 'bad-version');
    expect(reading?.sessions).toEqual([]);
  });

  it('o host fora do ar vira "não respondeu"', async () => {
    service = createVsCodeAgents({ address: () => 'ws://127.0.0.1:1', transport: async () => Promise.reject(new Error('ECONNREFUSED')), retryMs: 60_000 });
    const reading = await readingAfter((onChange) => service!.watch(onChange), (each) => each?.status === 'unreachable');
    expect(reading?.sessions).toEqual([]);
  });
});
