import { describe, expect, it } from 'vitest';
import type { Task } from '@shared/domain/model';
import type { FlowRun } from '@shared/domain/ai/model';
import { DEFAULT_FLOWS, newFlowRun } from '@shared/domain/ai/flows';
import { CREW_LINGER_MS, crewOf, moodOfStep } from '@shared/domain/ai/mascots';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { t } from '@shared/presentation/textos';

const NOW = new Date(2026, 11, 18, 9, 30);
const base = (): Task => {
  const task = buildSampleSnapshot(NOW).tasks.find((each) => each.id === 't-4521')!;
  const { flowRun: _flow, prevalidation: _pre, reproduction: _rep, fix: _fix, testPlan: _test, cloudCheck: _cloud, ...rest } = task;
  return rest as Task;
};
const bugFlow = DEFAULT_FLOWS.find((flow) => flow.id === 'bug')!;

/** Um fluxo de bug com os dois primeiros prontos e o terceiro (quem corrige) trabalhando. */
function runningRun(): FlowRun {
  const run = newFlowRun(bugFlow, 'r1', NOW.toISOString());
  run.steps[0]!.status = 'done';
  run.steps[1]!.status = 'done';
  run.steps[2]!.status = 'running';
  return run;
}

describe('mascotes dos agentes', () => {
  it('cada agente tem nome e apresentação, e o Maestro também', () => {
    for (const id of Object.keys(t.agents.names)) {
      expect(t.mascots.names[id as keyof typeof t.mascots.names]).toBeTruthy();
      expect(t.mascots.hello[id as keyof typeof t.mascots.hello]).toBeTruthy();
    }
    expect(t.mascots.names.maestro).toBe('Maestro');
    expect(t.mascots.names.helper).toBe('Maestrinho');
    // Nomes diferentes: cada um é um personagem.
    expect(new Set(Object.values(t.mascots.names)).size).toBe(Object.values(t.mascots.names).length);
  });

  it('o humor segue o estado do passo', () => {
    expect(moodOfStep('running')).toBe('working');
    expect(moodOfStep('waiting')).toBe('waiting');
    expect(moodOfStep('done')).toBe('done');
    expect(moodOfStep('failed')).toBe('failed');
    expect(moodOfStep('pending')).toBe('queued');
    expect(moodOfStep('skipped')).toBe('queued');
  });

  it('sem ninguém trabalhando, não há equipe embaixo do card', () => {
    expect(crewOf(base(), NOW)).toBeNull();
  });

  it('um fluxo rodando mostra a equipe toda, e quem fala é o da vez, com o que ele contou', () => {
    const task: Task = { ...base(), flowRun: runningRun(), fix: { status: 'running', progress: 'Mexendo em boleto.ts', branches: [] } as unknown as Task['fix'] };
    const crew = crewOf(task, NOW)!;
    expect(crew.kind).toBe('flow');
    expect(crew.members.map((member) => member.agent)).toEqual(['prevalidator', 'reproducer', 'fixer', 'code-reviewer', 'tester']);
    expect(crew.members.map((member) => member.mood)).toEqual(['done', 'done', 'working', 'queued', 'queued']);
    expect(crew.members[crew.speaker]!.agent).toBe('fixer');
    expect(crew.saying).toBe('Mexendo em boleto.ts');
    expect(crew.step).toEqual({ at: 3, of: 5 });
  });

  it('esperando a pessoa: fala quem espera, com o porquê do fluxo', () => {
    const run = runningRun();
    run.steps[2]!.status = 'waiting';
    run.status = 'waiting';
    run.note = 'Leia o plano e diga "Pode seguir".';
    const crew = crewOf({ ...base(), flowRun: run }, NOW)!;
    expect(crew.members[crew.speaker]!.mood).toBe('waiting');
    expect(crew.saying).toBe('Leia o plano e diga "Pode seguir".');
  });

  it('um fluxo que terminou fica meia hora, e depois some; parado pela pessoa some na hora', () => {
    const run = newFlowRun(bugFlow, 'r1', NOW.toISOString());
    for (const step of run.steps) step.status = 'done';
    run.status = 'done';
    run.finishedAt = NOW.toISOString();
    const task = { ...base(), flowRun: run };
    expect(crewOf(task, new Date(NOW.getTime() + 60_000))?.status).toBe('done');
    expect(crewOf(task, new Date(NOW.getTime() + CREW_LINGER_MS + 1))).toBeNull();
    expect(crewOf({ ...base(), flowRun: { ...run, status: 'stopped' } }, NOW)).toBeNull();
  });

  it('um agente sozinho, sem fluxo, aparece sozinho', () => {
    const task: Task = { ...base(), prevalidation: { status: 'running', progress: 'Lendo o card' } as unknown as Task['prevalidation'] };
    const crew = crewOf(task, NOW)!;
    expect(crew.kind).toBe('alone');
    expect(crew.members).toEqual([{ agent: 'prevalidator', mood: 'working' }]);
    expect(crew.saying).toBe('Lendo o card');
  });
});
