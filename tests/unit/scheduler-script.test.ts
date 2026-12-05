import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { SCHEDULER_VERSION_LINE, SCHEDULER_YAML, schedulerScript } from '@shared/rules/scheduler-yaml';
import { encodePlan } from '@shared/rules/scheduler';
import type { SchedulerPlan } from '@shared/rules/scheduler';

/**
 * O passo "Sobe" do agendador, rodado de verdade com o Node, contra um Azure
 * DevOps de mentira: o mesmo script que vai no YAML da pipeline.
 */

interface Call {
  method: string;
  path: string;
  body: unknown;
}

let close: (() => void) | undefined;
afterEach(() => close?.());

/** Um Azure de mentira: os pull requests mudam de estado como `prs` disser. */
async function fakeAzure(prs: Record<number, Array<'active' | 'completed' | 'abandoned'>>): Promise<{ url: string; calls: Call[] }> {
  const calls: Call[] = [];
  const seen = new Map<number, number>();
  const server = createServer((request, response) => {
    let raw = '';
    request.on('data', (chunk) => (raw += chunk));
    request.on('end', () => {
      const path = decodeURIComponent((request.url ?? '').split('?')[0]!);
      calls.push({ method: request.method ?? '', path, body: raw ? JSON.parse(raw) : undefined });
      const send = (value: unknown): void => {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify(value));
      };
      if (request.headers.authorization !== 'Bearer token-da-pipeline') return void response.writeHead(401).end();
      if (path.endsWith('/_apis/connectionData')) return send({ authenticatedUser: { id: 'build-service' } });
      const pr = /pullrequests\/(\d+)$/.exec(path);
      if (pr) {
        const id = Number(pr[1]);
        const states = prs[id] ?? ['active'];
        const index = seen.get(id) ?? 0;
        if (request.method === 'GET') seen.set(id, index + 1);
        return send({ status: states[Math.min(index, states.length - 1)] });
      }
      if (/\/_apis\/pipelines\/\d+\/runs$/.test(path)) return send({ id: 8800 + calls.filter((call) => call.path.endsWith('/runs')).length });
      if (path.includes('/tags/')) return send([]);
      response.writeHead(404).end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  close = () => server.close();
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/empresa/`, calls };
}

function runScript(url: string, plan: SchedulerPlan): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['-e', 'eval(process.env.MHARNESS_SOBE)'], {
      env: {
        PATH: process.env['PATH'] ?? '',
        SYSTEM_COLLECTIONURI: url,
        SYSTEM_ACCESSTOKEN: 'token-da-pipeline',
        SYSTEM_TEAMPROJECT: 'Boards Projeto',
        BUILD_BUILDID: '42',
        PLAN: encodePlan(plan),
        MHARNESS_SOBE: schedulerScript(),
        MHARNESS_PAUSE_MS: '5',
      },
    });
    let out = '';
    child.stdout.on('data', (chunk) => (out += chunk));
    child.stderr.on('data', (chunk) => (out += chunk));
    child.on('close', (code) => resolve({ code, out }));
  });
}

const PLAN: SchedulerPlan = {
  deadline: new Date(Date.now() + 30 * 60_000).toISOString(),
  mergeWaitMinutes: 60,
  pullRequests: [{ project: 'Pagamentos MM', repository: 'portal-api', id: 4101 }],
  pipelines: [{ project: 'Pagamentos MM', id: 700, branch: 'main', stagesToSkip: ['DeployDev', 'DeployHml'] }],
};

const tagsOf = (calls: Call[]): string[] => calls.filter((call) => call.path.includes('/tags/')).map((call) => call.path.split('/tags/')[1]!);

describe('o passo "Sobe" do agendador', () => {
  it('liga o juntar sozinho, espera o pull request entrar e roda a pipeline de produção', async () => {
    const azure = await fakeAzure({ 4101: ['active', 'active', 'completed'] });
    const { code, out } = await runScript(azure.url, PLAN);
    expect(out).not.toContain('##vso[task.logissue');
    expect(code).toBe(0);
    const patch = azure.calls.find((call) => call.method === 'PATCH');
    expect(patch).toMatchObject({
      path: '/empresa/Pagamentos MM/_apis/git/repositories/portal-api/pullrequests/4101',
      body: { autoCompleteSetBy: { id: 'build-service' }, completionOptions: { mergeStrategy: 'noFastForward', deleteSourceBranch: false } },
    });
    const run = azure.calls.find((call) => call.method === 'POST');
    expect(run).toMatchObject({
      path: '/empresa/Pagamentos MM/_apis/pipelines/700/runs',
      body: { resources: { repositories: { self: { refName: 'refs/heads/main' } } }, stagesToSkip: ['DeployDev', 'DeployHml'] },
    });
    expect(tagsOf(azure.calls)).toEqual(['mharness:merged', 'mharness-run:0:8801', 'mharness:done']);
    expect(azure.calls.filter((call) => call.path.includes('/tags/')).every((call) => call.path.startsWith('/empresa/Boards Projeto/_apis/build/builds/42/'))).toBe(true);
  });

  it('começou tarde demais: não mexe em nada', async () => {
    const azure = await fakeAzure({});
    const { code, out } = await runScript(azure.url, { ...PLAN, deadline: new Date(Date.now() - 60_000).toISOString() });
    expect(code).toBe(1);
    expect(out).toContain('A hora marcada passou');
    expect(azure.calls.filter((call) => call.method !== 'PUT')).toEqual([]);
    expect(tagsOf(azure.calls)).toEqual(['mharness:late']);
  });

  it('sem aprovação a tempo: deixa o juntar sozinho ligado e não roda a pipeline', async () => {
    const azure = await fakeAzure({ 4101: ['active'] });
    const { code, out } = await runScript(azure.url, { ...PLAN, mergeWaitMinutes: 0 });
    expect(code).toBe(1);
    expect(out).toContain('portal-api #4101');
    expect(azure.calls.some((call) => call.method === 'PATCH')).toBe(true);
    expect(azure.calls.some((call) => call.method === 'POST')).toBe(false);
    expect(tagsOf(azure.calls)).toEqual(['mharness:not-merged']);
  });

  it('um pull request abandonado para tudo', async () => {
    const azure = await fakeAzure({ 4101: ['abandoned'] });
    const { code } = await runScript(azure.url, PLAN);
    expect(code).toBe(1);
    expect(tagsOf(azure.calls)).toEqual(['mharness:abandoned']);
  });

  it('o YAML diz a versão na primeira linha e espera num job sem agente', () => {
    expect(SCHEDULER_YAML.split('\n')[0]).toBe(SCHEDULER_VERSION_LINE);
    expect(SCHEDULER_YAML).toContain('pool: server');
    expect(SCHEDULER_YAML).toContain("delayForMinutes: '${{ parameters.delayMinutes }}'");
    expect(SCHEDULER_YAML).toContain('timeoutInMinutes: 43200');
    // Nada no script que o Azure trocaria antes de rodar.
    expect(schedulerScript()).not.toMatch(/\$\(|\$\{\{/);
  });
});
