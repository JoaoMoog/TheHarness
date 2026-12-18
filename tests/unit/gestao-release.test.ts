import { describe, expect, it } from 'vitest';
import { createSampleApi } from '@shared/adapters/sample/api';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { branchAsTitle, releaseBoard } from '@shared/domain/delivery/release-board';
import type { Task } from '@shared/domain/tasks/model';
import { branchOptions, linkOfBranch, chosenStages, defaultPick, deskGuardLine, guardHolds, isEmergency, lastChosenStage, pickProblem, readPipelinePicks, readReleaseGuard, releaseFindings, skipNamesOf } from '@shared/domain/delivery/release-desk';
import { SLOT_HOURS } from '@shared/domain/delivery/schedule-slots';
import { hasConsent } from '@shared/domain/delivery/release';
import { zonedToIso } from '@shared/domain/delivery/release';
import { t } from '@shared/presentation/textos';

const NOW = new Date(2026, 11, 18, 14, 0);

describe('gestão de release: pipeline e etapas', () => {
  const snapshot = buildSampleSnapshot(NOW);
  const pipeline = snapshot.pipelines.find((each) => each.stages.some((stage) => stage.environment === 'hml') && each.stages.some((stage) => stage.environment === 'prod'))!;

  it('homologação já vem até a etapa que publica em homologação', () => {
    const pick = defaultPick(pipeline, 'hml');
    expect(lastChosenStage(pipeline, pick)?.environment).toBe('hml');
    expect(chosenStages(pipeline, pick).some((stage) => stage.environment === 'prod')).toBe(false);
    expect(pickProblem(pipeline, pick, 'hml')).toBeNull();
  });

  it('produção vem sem os deploys dos outros ambientes, e tirar tudo é um problema', () => {
    const pick = defaultPick(pipeline, 'prod');
    expect(chosenStages(pipeline, pick).filter((stage) => stage.kind === 'deploy').map((stage) => stage.environment)).toEqual(['prod']);
    expect(skipNamesOf(pipeline, pick).length).toBe(pick.skipStageIds.length);
    expect(pickProblem(pipeline, { pipelineId: pipeline.id, skipStageIds: pipeline.stages.map((stage) => stage.id) }, 'prod')).toBe('empty');
    const noDeploy = { pipelineId: pipeline.id, skipStageIds: pipeline.stages.filter((stage) => stage.environment === 'prod').map((stage) => stage.id) };
    expect(pickProblem(pipeline, noDeploy, 'prod')).toBe('no-deploy');
  });

  it('as escolhas voltam iguais do arquivo', () => {
    expect(readPipelinePicks([{ pipelineId: 'p', skipStageIds: ['a', 3] }, 'lixo'])).toEqual([{ pipelineId: 'p', skipStageIds: ['a'] }]);
    expect(readPipelinePicks('x')).toBeUndefined();
  });
});

describe('gestão de release: horário de produção', () => {
  it('a grade de produção começa às 18 h, e antes disso é emergencial', () => {
    expect(Math.min(...SLOT_HOURS.prod)).toBe(18);
    expect(isEmergency(zonedToIso('2026-12-21T14:30')!)).toBe(true);
    expect(isEmergency(zonedToIso('2026-12-21T18:00')!)).toBe(false);
    expect(isEmergency(zonedToIso('2026-12-21T22:00')!)).toBe(false);
  });

  it('a Subida emergencial guarda o motivo e diz no histórico', async () => {
    const api = createSampleApi({ now: () => NOW, agentDelayMs: 0, stageDelayMs: 0 });
    const task = api.getSnapshot().tasks.find((each) => hasConsent(each) && each.promotions.hml.status === 'live' && each.promotions.prod.status === 'not-started')
      ?? api.getSnapshot().tasks.find((each) => each.promotions.hml.status === 'live')!;
    if (!hasConsent(task)) await api.recordConsent({ taskId: task.id, kind: 'client', by: 'Marina', evidence: 'ok no Teams' });
    const at = zonedToIso('2026-12-21T15:00')!;
    const release = await api.createRelease({ taskIds: [task.id], scheduledFor: at, emergency: 'PIX fora do ar' });
    const saved = (api.getSnapshot().releases ?? []).find((each) => each.id === release.id)!;
    expect(saved.emergency?.reason).toBe('PIX fora do ar');
    const after = api.getSnapshot().tasks.find((each) => each.id === task.id)!;
    expect(after.history.some((entry) => entry.text === t.agendar.history.emergency(saved.name, 'PIX fora do ar'))).toBe(true);
  });
});

describe('gestão de release: a conferência do que vai', () => {
  const tasks = [
    { id: 'a', cardId: 4521, consent: { by: 'x', evidence: 'y' } },
    { id: 'b', cardId: 4467 },
  ] as never;

  it('acha a homologação trazida junto e o commit de outro card', () => {
    const findings = releaseFindings(
      { tasks },
      {
        taskIds: ['a'],
        branches: [
          {
            repository: 'portal-api',
            picked: [
              {
                taskId: 'a',
                commits: [
                  { sha: '1', subject: '#4521 limite por horário' },
                  { sha: '2', subject: "Merge branch 'homologation' into feature/4521" },
                  { sha: '3', subject: 'ajuste do #4467 no extrato' },
                  { sha: '4', subject: 'corrige 2026 no rodapé' },
                ],
              },
            ],
          },
        ],
      },
      () => true,
    );
    expect(findings.map((each) => each.kind)).toEqual(['env-merge', 'other-card']);
    expect(guardHolds({ at: 'x', findings })).toBe(true);
    expect(guardHolds({ at: 'x', findings, accepted: { at: 'y', reason: 'sabido' } })).toBe(false);
    expect(readReleaseGuard({ at: 'x', findings, accepted: { at: 'y', reason: 'sabido' } })?.accepted?.reason).toBe('sabido');
  });

});

describe('gestão de release: a linha vermelha', () => {
  it('conta quem está na homologação sem de acordo', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const board = releaseBoard(snapshot, { now: NOW });
    const line = deskGuardLine(board.columns.testing);
    expect(line.waiting + line.noCard).toBeGreaterThan(0);
  });
});

describe('a branch escolhida no "+ Subir" acha a tarefa e o card', () => {
  const task = (id: string, cardId: number | undefined, repositoryId: string, branch: string) =>
    ({ id, cardId, title: `Tarefa ${id}`, stage: 'coding', repositories: [{ repositoryId, branch }] }) as unknown as Task;
  const tasks = [task('a', 4521, 'r1', 'feature/4521-pix'), task('b', 4600, 'r1', 'feature/4600-boleto')];

  it('pela branch da tarefa no repositório', () => {
    expect(linkOfBranch(tasks, 'r1', 'feature/4521-pix')).toMatchObject({ kind: 'task', task: { id: 'a' } });
  });
  it('pelo número do card no nome, quando a tarefa ainda não tem branch ali', () => {
    expect(linkOfBranch(tasks, 'r2', 'bugfix/4521-ajuste')).toMatchObject({ kind: 'task', task: { id: 'a' } });
  });
  it('o card com tarefa em outra branch do mesmo repositório não é a mesma coisa', () => {
    expect(linkOfBranch(tasks, 'r1', 'feature/4600-outra')).toMatchObject({ kind: 'card', cardId: 4600, otherBranch: 'feature/4600-boleto' });
  });
  it('só o card, ou nada', () => {
    expect(linkOfBranch(tasks, 'r1', 'feature/9999-x')).toEqual({ kind: 'card', cardId: 9999 });
    expect(linkOfBranch(tasks, 'r1', 'ajuste-css')).toEqual({ kind: 'none' });
  });
  it('as opções: primeiro as das tarefas, sem as branches de ambiente', () => {
    const repo = { id: 'r1', baseBranch: 'main', environmentBranches: { dev: 'develop', hml: 'homologation', prod: 'main' } };
    expect(branchOptions(tasks, repo, ['develop', 'homologation', 'feature/7-x', 'feature/4521-pix'])).toEqual(['feature/4521-pix', 'feature/4600-boleto', 'feature/7-x']);
  });
});

describe('o quadro mostra a tarefa, não a branch', () => {
  it('nome legível quando não há card', () => {
    expect(branchAsTitle('feature/5098-novo-layout_tela')).toBe('Novo layout tela');
    expect(branchAsTitle('hotfix')).toBe('Hotfix');
  });
});
