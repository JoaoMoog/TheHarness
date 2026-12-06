import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import { agentActions } from '@shared/application/ai/agents';
import type { Services } from '@shared/application/ports';
import { fixBranchName, fixTitle, readFixAnswer, readReproduceAnswer } from '@shared/domain/ai/agents';
import { variableValue } from '@shared/domain/connections/variables';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { interruptAll } from '@shared/domain/connections/connected-state';

const NOW = new Date(2026, 10, 25, 9, 30);

function host(services: Services, change: (snapshot: Snapshot) => Snapshot = (snapshot) => snapshot) {
  let snapshot = change(buildSampleSnapshot(NOW));
  let sequence = 0;
  const actions = agentActions({
    read: () => snapshot,
    write: (next) => {
      snapshot = next;
    },
    context: () => ({ now: NOW.toISOString(), newId: (prefix) => `${prefix}-new-${++sequence}` }),
    services,
    progressEveryMs: 0,
  });
  return { actions, get: () => snapshot, task: (id = 't-4521') => snapshot.tasks.find((task) => task.id === id)! };
}

const fakes = (extra: Partial<Parameters<typeof createFakeServices>[0]> = {}): Services =>
  createFakeServices({ delayMs: 0, projects: () => buildSampleSnapshot(NOW).azureProjects, ...extra });

describe('"Validar com IA"', () => {
  it('segue o cenário pelo código e diz se acontece, onde e como ver', async () => {
    const app = host(fakes());
    const before = app.get().aiUsage.used;
    await app.actions.beginReproduction('t-4521').done;
    const reproduction = app.task().reproduction;
    expect(reproduction).toMatchObject({ status: 'done', verdict: 'reproduced', credits: 1.8 });
    expect(reproduction?.steps).toHaveLength(3);
    expect(reproduction?.where?.[0]).toMatchObject({ repository: 'portal-api', path: 'src/Pedidos/Validacao.cs', line: 42 });
    expect(app.task().history[0]?.text).toBe('A IA confirmou o cenário no código.');
    expect(app.get().aiUsage.used).toBe(before + 2);
  });

  it('não lê o código de um sistema em que a IA não pode ler', async () => {
    const app = host(fakes(), (snapshot) => ({ ...snapshot, systems: snapshot.systems.map((system) => ({ ...system, aiAllowed: false })) }));
    await app.actions.beginReproduction('t-4521').done;
    expect(app.task().reproduction).toMatchObject({ status: 'failed', problem: 'not-allowed' });
  });

  it('para quando pedem, e o que ficou rodando quando o app fechou é dito como interrompido', async () => {
    const app = host(createFakeServices({ delayMs: 50, projects: () => [] }));
    const run = app.actions.beginReproduction('t-4521');
    await app.actions.stopAgentWork('t-4521', 'reproduction');
    await run.done;
    expect(app.task().reproduction?.status).toBe('cancelled');

    const fixing = host(createFakeServices({ delayMs: 50, projects: () => [] }));
    void fixing.actions.beginFix('t-4521');
    expect(fixing.task().fix?.status).toBe('running');
    const reopened = interruptAll(fixing.get(), { now: NOW.toISOString(), newId: () => 'x' });
    expect(reopened.tasks.find((task) => task.id === 't-4521')?.fix?.status).toBe('interrupted');
    fixing.actions.dispose();
  });
});

describe('"Pode iniciar"', () => {
  it('corrige numa branch fix/<card>-<data>, envia só o que mudou e abre o pull request ligado ao card', async () => {
    const app = host(fakes());
    expect(variableValue(app.get().variables, 'AZURE_DEVOPS_ORG')).toBeTruthy();
    await app.actions.beginReproduction('t-4521').done;
    await app.actions.beginFix('t-4521').done;
    const fix = app.task().fix;
    expect(fix).toMatchObject({ status: 'done', summary: expect.stringContaining('desconto'), check: expect.arrayContaining(['Um pedido com desconto passa.']) });
    // Só o repositório que a validação citou; e ele mudou.
    expect(fix?.branches).toEqual([
      {
        repository: 'portal-api',
        branch: 'fix/4521-20261125',
        base: 'develop',
        changedFiles: ['src/Pedidos/Validacao.cs', 'tests/Pedidos/ValidacaoTests.cs'],
        pullRequest: { id: expect.any(Number), url: expect.stringContaining('/_git/portal-api/pullrequest/') },
      },
    ]);
    // A branch da correção vira a da tarefa nesse repositório.
    expect(app.task().repositories.find((entry) => entry.repositoryId === 'portal-api')).toMatchObject({ branch: 'fix/4521-20261125', changedFiles: 2 });
    expect(app.task().history[0]?.text).toBe('A IA corrigiu na branch fix/4521-20261125 e o pull request foi aberto.');

    // De novo: o mesmo pull request, nunca dois.
    const first = fix?.branches[0]?.pullRequest?.id;
    await app.actions.beginFix('t-4521').done;
    expect(app.task().fix?.branches[0]?.pullRequest?.id).toBe(first);
  });

  it('sem mudança, nada é enviado e o porquê da IA fica', async () => {
    const app = host(fakes({ fixChangesNothing: true }));
    await app.actions.beginFix('t-4521').done;
    expect(app.task().fix).toMatchObject({ status: 'failed', problem: 'no-changes', branches: [], summary: expect.stringContaining('Não mudei nada') });
  });

  it('diz o que faltou no Git: sem ele, ou sem conseguir enviar', async () => {
    const without = host(fakes({ fail: { fix: 'git-missing' } }));
    await without.actions.beginFix('t-4521').done;
    expect(without.task().fix).toMatchObject({ status: 'failed', problem: 'git-missing' });

    const refused = host(fakes({ fail: { fix: 'push-failed' } }));
    await refused.actions.beginFix('t-4521').done;
    expect(refused.task().fix).toMatchObject({ status: 'failed', problem: 'push-failed' });
  });
});

describe('as regras dos agentes', () => {
  it('a branch leva o card e a data; sem card, o título sem acentos', () => {
    const day = new Date(2026, 0, 7);
    expect(fixBranchName({ id: 't-1', cardId: 4521, title: 'x' }, day)).toBe('fix/4521-20260107');
    expect(fixBranchName({ id: 't-1', title: 'Limite do PIX à noite: valor máximo' }, day)).toBe('fix/limite-do-pix-a-noite-valor-maximo-20260107');
    expect(fixTitle({ cardId: 4521, title: '  Limite  do PIX ' })).toBe('#4521 Limite do PIX');
  });

  it('a resposta da validação só cita repositórios conhecidos e caminhos simples', () => {
    const read = readReproduceAnswer(
      JSON.stringify({
        verdict: 'reproduced',
        explanation: 'Acontece.',
        steps: ['Abrir', ''],
        where: [
          { repository: 'portal-api', path: 'src/a.cs', line: 3, text: 'aqui' },
          { repository: 'outro', path: '../../etc/passwd', line: -1, text: 'fora' },
          { repository: null, path: null, line: null, text: '' },
        ],
      }),
      ['portal-api'],
    );
    expect(read).toEqual({
      verdict: 'reproduced',
      explanation: 'Acontece.',
      steps: ['Abrir'],
      where: [{ repository: 'portal-api', path: 'src/a.cs', line: 3, text: 'aqui' }, { text: 'fora' }],
    });
    expect(readReproduceAnswer('{"verdict":"talvez","explanation":"x"}', [])).toBeNull();
    expect(readFixAnswer('{"summary":"","check":[]}')).toBeNull();
    expect(readFixAnswer('{"summary":"Mudei.","check":["Teste"]}')).toEqual({ summary: 'Mudei.', check: ['Teste'] });
  });
});
