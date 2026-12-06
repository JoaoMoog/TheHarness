import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { SCHEDULER_VERSION_LINE, SCHEDULER_YAML, schedulerScript } from '@shared/domain/delivery/scheduler-yaml';
import { encodePlan } from '@shared/domain/delivery/scheduler';
import type { SchedulerPlan } from '@shared/domain/delivery/scheduler';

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

const SAVED = 'c0ffee0123456789abcdef0123456789abcdef01';
const MERGED = 'a11ce0123456789abcdef0123456789abcdef0ff';
type PrState = 'active' | 'completed' | 'abandoned' | { status: 'active' | 'completed' | 'abandoned'; source: string };

/** Um Azure de mentira: os pull requests mudam de estado (e de commit) como `prs` disser. */
async function fakeAzure(prs: Record<number, PrState[]>): Promise<{ url: string; calls: Call[] }> {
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
        const state = states[Math.min(index, states.length - 1)]!;
        const { status, source } = typeof state === 'string' ? { status: state, source: SAVED } : state;
        return send({ status, lastMergeSourceCommit: { commitId: source }, ...(status === 'completed' ? { lastMergeCommit: { commitId: MERGED } } : {}) });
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
  pullRequests: [{ project: 'Pagamentos MM', repository: 'portal-api', id: 4101, commit: SAVED }],
  pipelines: [{ project: 'Pagamentos MM', id: 700, branch: 'main', stagesToSkip: ['DeployDev', 'DeployHml'], pullRequest: 0 }],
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
      // No commit exato que o pull request criou em produção.
      body: { resources: { repositories: { self: { refName: 'refs/heads/main', version: MERGED } } }, stagesToSkip: ['DeployDev', 'DeployHml'] },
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

  it('a branch de release não está no commit guardado: não liga nada e não sobe', async () => {
    const azure = await fakeAzure({ 4101: [{ status: 'active', source: 'bad0000000000000000000000000000000000bad' }] });
    const { code, out } = await runScript(azure.url, PLAN);
    expect(code).toBe(1);
    expect(out).toContain('mudou depois do agendamento');
    expect(azure.calls.some((call) => call.method === 'PATCH' || call.method === 'POST')).toBe(false);
    expect(tagsOf(azure.calls)).toEqual(['mharness:moved']);
  });

  it('mudou enquanto esperava aprovação: desliga o juntar sozinho e não roda a pipeline', async () => {
    const azure = await fakeAzure({ 4101: ['active', 'active', { status: 'active', source: 'bad0000000000000000000000000000000000bad' }] });
    const { code } = await runScript(azure.url, PLAN);
    expect(code).toBe(1);
    const patches = azure.calls.filter((call) => call.method === 'PATCH');
    expect(patches.at(-1)).toMatchObject({ body: { autoCompleteSetBy: { id: '00000000-0000-0000-0000-000000000000' } } });
    expect(azure.calls.some((call) => call.method === 'POST')).toBe(false);
    expect(tagsOf(azure.calls)).toEqual(['mharness:moved']);
  });

  it('um plano de antes (sem commit guardado) segue como antes', async () => {
    const azure = await fakeAzure({ 4101: ['active', 'completed'] });
    const { code } = await runScript(azure.url, { ...PLAN, pullRequests: [{ project: 'Pagamentos MM', repository: 'portal-api', id: 4101 }], pipelines: [{ ...PLAN.pipelines[0]!, pullRequest: undefined }] });
    expect(code).toBe(0);
    expect(azure.calls.find((call) => call.method === 'POST')).toMatchObject({ body: { resources: { repositories: { self: { refName: 'refs/heads/main' } } } } });
    expect(tagsOf(azure.calls)).toEqual(['mharness:merged', 'mharness-run:0:8801', 'mharness:done']);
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
