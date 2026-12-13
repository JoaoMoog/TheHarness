import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { AwsAccountService, ExtraProbes, Services } from '@shared/application/ports';
import { proofActions } from '@shared/application/proof/proof';
import { RehearsalError, watchService, watchServices } from '@shared/application/proof/watched-services';
import type { WatchHooks } from '@shared/application/proof/watched-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { METHOD_FEATURES, writesOutside } from '@shared/domain/proof/catalog';
import { describeWrite } from '@shared/domain/proof/describe';
import { readProof, useStatus } from '@shared/domain/proof/proof-state';
import { t } from '@shared/presentation/textos';
import { cloudformationTools } from '../../src/main/adapters/aws/cloudformation-tools';
import type { CloudFormationClient } from '../../src/main/adapters/aws/cloudformation';
import { createPollyVoice } from '../../src/main/workers/reading/polly';
import { createMcpServer } from '../../src/main/adapters/mcp/server';
// @ts-expect-error: substituto em JavaScript puro, compartilhado com os testes do app de verdade.
import { startFakeAws, FAKE_AWS_KEYS } from '../fixtures/fake-aws.mjs';

/**
 * "Pôr à prova" cobrindo o que ficava de fora até a 0.35: o especialista em
 * CloudFormation (com o rascunho segurado pelo ensaio da AWS), a voz do
 * Polly, as skills dos agentes e o servidor MCP do VS Code.
 */

const NOW = new Date('2026-12-13T13:00:00.000Z');
const at = (minutes: number): string => new Date(NOW.getTime() + minutes * 60_000).toISOString();

function base(connected: string[], extra: Partial<Snapshot> = {}): Snapshot {
  const sample = buildSampleSnapshot(NOW);
  return {
    ...sample,
    proof: undefined,
    alerts: [],
    connections: sample.connections.map((connection) => ({ ...connection, status: connected.includes(connection.id) ? 'connected' : 'disconnected' })),
    ...extra,
  };
}

function harness(snapshot: Snapshot, given: Services) {
  let current = snapshot;
  let clock = 0;
  const context = () => ({ now: at(clock), newId: (prefix: string) => `${prefix}-${++clock}` });
  const proof = proofActions({ read: () => current, write: (next) => (current = next), context, services: () => services });
  const services = watchServices(given, proof.hooks);
  return { proof, services, read: () => current };
}

/** Um CloudFormation de mentira, só com o que as ferramentas pedem. */
function fakeClient(calls: string[]): CloudFormationClient {
  return {
    async whoAmI() {
      calls.push('whoAmI');
      return { account: '123456789012', arn: 'arn:aws:iam::123456789012:user/maestro' };
    },
    async validate() {
      calls.push('validate');
      return null;
    },
    async describeStack() {
      calls.push('describeStack');
      return null;
    },
    async dryRun() {
      calls.push('dryRun');
      return { status: 'ok', mode: 'create', changes: [], validations: [], cleaned: true };
    },
  } as unknown as CloudFormationClient;
}

describe('o ensaio da AWS segura o rascunho do CloudFormation', () => {
  it('o catálogo sabe que o change set escreve e o resto só lê', () => {
    expect(writesOutside('cloudformation', 'dryRun', [])).toBe('aws');
    for (const method of ['whoAmI', 'validate', 'describeStack']) expect(writesOutside('cloudformation', method, [])).toBeUndefined();
    // Toda função nova tem nome na tela.
    for (const features of Object.values(METHOD_FEATURES)) for (const feature of Object.values(features)) expect(t.proof.use.feature[feature]).toBeTruthy();
    expect(t.proof.rehearsal.target.aws).toContain('CloudFormation');
  });

  it('descreve o rascunho sem os valores dos parâmetros', () => {
    const said = describeWrite('cloudformation', 'dryRun', [{ stack: 'portal-api-hml', region: 'sa-east-1', templateBody: 'x', parameters: { Senha: 'segredo-123', Ambiente: 'hml' }, sam: true }]);
    expect(said.title).toBe('fazer o rascunho da subida na pilha portal-api-hml (sa-east-1)');
    expect(said.details.join(' ')).toContain('Senha, Ambiente');
    expect(said.details.join(' ')).not.toContain('segredo-123');
  });

  it('com o ensaio ligado, a ferramenta não cria nada na AWS e diz por quê', async () => {
    const h = harness(base(['bedrock']), {});
    await h.proof.setRehearsal('aws', true);
    const calls: string[] = [];
    // Os ganchos pedidos na hora, como o app de computador faz: o especialista é montado antes do motor.
    let hooks: WatchHooks | undefined;
    const client = watchService('cloudformation', fakeClient(calls), () => hooks);
    // Antes de o motor abrir, passa direto e não conta nada.
    await client.whoAmI('sa-east-1');
    hooks = h.proof.hooks;
    const folder = await mkdtemp(join(tmpdir(), 'cfn-ensaio-'));
    await mkdir(join(folder, 'infra'));
    await writeFile(join(folder, 'infra', 'api.yaml'), 'AWSTemplateFormatVersion: "2010-09-09"\nResources:\n  Fila:\n    Type: AWS::SQS::Queue\n');
    const evidence: unknown[] = [];
    const tools = cloudformationTools({ client, canSign: () => true, region: () => 'sa-east-1', repositories: [{ name: 'portal', path: folder }], record: (entry) => evidence.push(entry), now: () => at(0) });
    const dry = tools.find((tool) => tool.name === 'cfn_rascunho_subida')!;
    const answer = await dry.run({ repositorio: 'portal', arquivo: 'infra/api.yaml', pilha: 'portal-api-hml' }, undefined);
    expect(answer.isError).toBe(false);
    expect(JSON.parse(answer.text)).toMatchObject({ feito: false, ensaio: true });
    expect(calls).not.toContain('dryRun');
    expect(evidence.at(-1)).toMatchObject({ kind: 'dry-run', status: 'skipped', stack: 'portal-api-hml' });
    const proof = h.read().proof;
    expect(proof?.rehearsed?.[0]).toMatchObject({ target: 'aws', feature: 'aws-cfn-change-set', title: 'fazer o rascunho da subida na pilha portal-api-hml (sa-east-1)' });
    expect(useStatus(proof?.use['aws-cfn-change-set'])).toBe('rehearsed');

    // Conferir o modelo continua valendo, e conta como uso real.
    const lint = tools.find((tool) => tool.name === 'cfn_conferir_modelo')!;
    await lint.run({ repositorio: 'portal', arquivo: 'infra/api.yaml' }, undefined);
    expect(calls).toContain('validate');
    expect(useStatus(h.read().proof?.use['aws-cfn-read'])).toBe('ok');

    // Desligado, o rascunho vai de verdade.
    await h.proof.setRehearsal('aws', false);
    const real = JSON.parse((await dry.run({ repositorio: 'portal', arquivo: 'infra/api.yaml', pilha: 'portal-api-hml' }, undefined)).text);
    expect(real.feito).toBe(true);
    expect(calls).toContain('dryRun');
    expect(useStatus(h.read().proof?.use['aws-cfn-change-set'])).toBe('ok');
  });

  it('um pedido segurado vira RehearsalError com a frase da tela', async () => {
    const h = harness(base(['bedrock']), {});
    await h.proof.setRehearsal('aws', true);
    const client = watchService('cloudformation', fakeClient([]), h.proof.hooks);
    const error = await client.dryRun({ stack: 'x', region: 'us-east-1', templateBody: '', parameters: {}, templateParameters: [], sam: false }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(RehearsalError);
    expect(String((error as Error).message)).toContain(t.proof.rehearsal.mark);
  });
});

describe('Conferir de verdade: CloudFormation, Polly, skills e MCP', () => {
  const aws = { async test() { return { account: '1234••••9012' }; } } as unknown as AwsAccountService;

  it('lê cada um e conta como uso real', async () => {
    const probes: ExtraProbes = {
      async cloudformation() {
        return { account: '1234••••9012', region: 'sa-east-1' };
      },
      async polly() {
        return { voices: 3, region: 'us-east-1' };
      },
      async skills() {
        return { count: 2, repositories: 1 };
      },
      async mcp() {
        return { on: true, tools: 4, address: '127.0.0.1:47615' };
      },
    };
    const snapshot = base(['bedrock']);
    snapshot.settings = { ...snapshot.settings, mcpServer: true };
    const h = harness(snapshot, { aws, probes });
    await h.proof.checkForReal();
    const byId = Object.fromEntries((h.read().proof?.check?.items ?? []).map((item) => [item.id, item]));
    expect(byId['aws-account']).toMatchObject({ status: 'ok', connection: 'bedrock' });
    expect(byId['aws-cloudformation']).toMatchObject({ status: 'ok', said: 'Conta 1234••••9012: a AWS validou um modelo em sa-east-1' });
    expect(byId['polly']).toMatchObject({ status: 'ok', said: '3 vozes em português em us-east-1' });
    expect(byId['skills']).toMatchObject({ status: 'ok', said: '2 skills em 1 repositório e no Cérebro' });
    expect(byId['mcp-server']).toMatchObject({ status: 'ok', connection: 'vscode', said: '4 ferramentas em 127.0.0.1:47615' });
    const use = h.read().proof?.use;
    for (const feature of ['aws-cfn-read', 'polly', 'skills', 'mcp-server', 'aws-sign-in'] as const) expect(useStatus(use?.[feature])).toBe('ok');
    // Toda leitura tem nome na tela.
    for (const id of ['aws-account', 'aws-cloudformation', 'polly', 'skills', 'mcp-server'] as const) expect(t.proof.check.label[id]).toBeTruthy();
  });

  it('pula o que não está ligado e diz o motivo da falha da AWS', async () => {
    const probes: ExtraProbes = {
      async cloudformation() {
        throw new Error('AccessDenied: User is not authorized to perform: cloudformation:ValidateTemplate');
      },
      async polly() {
        return { voices: 0, region: 'eu-north-1' };
      },
      async skills() {
        return { count: 0, repositories: 0 };
      },
      async mcp() {
        return { on: false };
      },
    };
    const off = harness(base([]), { aws, probes });
    await off.proof.checkForReal();
    const skipped = Object.fromEntries((off.read().proof?.check?.items ?? []).map((item) => [item.id, item]));
    expect(skipped['aws-cloudformation']).toMatchObject({ status: 'skipped', said: t.proof.check.skip.noAws });
    expect(skipped['polly']?.status).toBe('skipped');
    expect(skipped['mcp-server']).toMatchObject({ status: 'skipped', said: t.proof.check.skip.mcpOff });
    expect(skipped['skills']).toMatchObject({ status: 'ok', said: t.proof.check.readNoSkills });

    const snapshot = base(['bedrock']);
    snapshot.settings = { ...snapshot.settings, mcpServer: true };
    const on = harness(snapshot, { aws, probes });
    await on.proof.checkForReal();
    const byId = Object.fromEntries((on.read().proof?.check?.items ?? []).map((item) => [item.id, item]));
    expect(byId['aws-cloudformation']).toMatchObject({ status: 'fail', reason: 'Falta permissão: cloudformation:ValidateTemplate na AWS.' });
    expect(byId['polly']?.status).toBe('warn');
    expect(byId['mcp-server']).toMatchObject({ status: 'fail', reason: t.proof.check.mcpNotRunning });
    expect(useStatus(on.read().proof?.use['aws-cfn-read'])).toBe('failed');
  });

  it('quem guardou com os nomes antigos (até a 0.35) continua vendo o que rodou', () => {
    const back = readProof({
      use: { bedrock: { firstOkAt: at(0), lastOkAt: at(0) } },
      check: { startedAt: at(0), finishedAt: at(1), items: [{ id: 'bedrock', connection: 'bedrock', status: 'ok', said: 'Conta 1234' }] },
    });
    expect(back?.use['aws-sign-in']?.lastOkAt).toBe(at(0));
    expect(back?.check?.items[0]?.id).toBe('aws-account');
  });
});

describe('a voz do Polly e o servidor MCP contam o uso real', () => {
  it('o Polly lista as vozes (DescribeVoices) e anota cada leitura', async () => {
    const fake = await startFakeAws();
    try {
      const outcomes: unknown[] = [];
      const polly = createPollyVoice({
        settings: () => ({ region: 'us-east-1', voice: 'Camila', ...FAKE_AWS_KEYS }),
        connected: () => true,
        fetch,
        endpoint: () => fake.url,
        used: (outcome) => outcomes.push(outcome),
      });
      expect(await polly.voices()).toEqual({ voices: 3, region: 'us-east-1' });
      expect(fake.requests.at(-1)).toMatchObject({ service: 'polly', region: 'us-east-1' });
      // A fala, que a AWS de mentira não sabe fazer, conta como falha, sem o texto.
      expect(await polly.say('Bom dia')).toBeNull();
      expect(outcomes).toEqual([{ ok: false, problem: expect.stringMatching(/^400/) }]);
    } finally {
      await fake.close();
    }
  });

  it('o MCP avisa quando o VS Code chama uma ferramenta', async () => {
    const calls: boolean[] = [];
    const server = createMcpServer({ snapshot: () => buildSampleSnapshot(NOW), token: () => 'segredo', port: 0, onToolCall: (ok) => calls.push(ok) });
    const url = await server.start();
    try {
      const ask = (body: unknown) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer segredo' }, body: JSON.stringify(body) });
      await ask({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
      expect(calls).toEqual([]);
      await ask({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'nao_existe', arguments: {} } });
      expect(calls).toEqual([false]);
    } finally {
      await server.stop();
    }
  });
});
