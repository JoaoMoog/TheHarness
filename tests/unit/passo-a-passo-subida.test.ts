import { describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import { migrate, toPersisted, toSnapshot } from '@shared/application/persisted';
import { promotionActions } from '@shared/application/delivery/promotion';
import { releaseActions } from '@shared/application/delivery/release';
import { runbookActions } from '@shared/application/delivery/runbook';
import { dbPackageActions } from '@shared/application/delivery/db-package';
import { buildDbPackage } from '@shared/domain/delivery/db-package';
import type { Services } from '@shared/application/ports';
import { FAKE_RELEASE_COMMIT, createFakeServices } from '@shared/adapters/sample/fake-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import {
  blockersOf,
  draftRunbook,
  moveStep,
  personStepWaiting,
  readRunbookAnswer,
  reflow,
  repoTier,
  runbookStaged,
  runbookStates,
  runbookText,
  stepAt,
  validRunbook,
} from '@shared/domain/delivery/runbook';
import type { ReleaseRunbook, RunbookFacts, RunbookStep } from '@shared/domain/delivery/runbook';
import { forApproval } from '@shared/domain/control/room';
import { t } from '@shared/presentation/textos';

const NOW = new Date(2026, 10, 25, 9, 30);
const words = t.runbook.words;

const facts = (extra: Partial<RunbookFacts> = {}): RunbookFacts => ({
  tasks: [
    { id: 't1', title: 'Tela de juros', cardId: 4521, repositories: ['portal-web', 'portal-api'] },
    { id: 't2', title: 'Coluna de juros', repositories: ['portal-api'] },
  ],
  files: [
    { repository: 'portal-api', path: 'db/migrations/2026_11_20_juros.sql', added: 12, removed: 0 },
    { repository: 'portal-api', path: 'db/migrations/2026_11_02_base.sql', added: 4, removed: 0 },
    { repository: 'portal-api', path: 'src/Juros/Calculo.cs', added: 40, removed: 3 },
    { repository: 'portal-api', path: 'src/Api/Api.csproj', added: 1, removed: 1 },
    { repository: 'portal-web', path: 'src/app/juros/juros.component.tsx', added: 30, removed: 2 },
  ],
  withPipeline: ['portal-api', 'portal-web'],
  healthMinutes: 20,
  premortem: true,
  ...extra,
});

describe('o passo a passo pelas regras', () => {
  it('aviso antes, o pacote N de banco com os scripts na ordem do nome, a API antes da tela e a conferida no fim', () => {
    const runbook = draftRunbook(facts(), words, NOW.toISOString());
    expect(runbook.by).toBe('rules');
    expect(runbook.steps.map((step) => step.id)).toEqual(['notice', 'db-package', 'deploy-portal-api', 'deploy-portal-web', 'check']);
    expect(runbook.steps[1]).toMatchObject({
      kind: 'db',
      who: 'person',
      title: 'Subir o pacote N de banco (2 scripts)',
      scripts: ['portal-api:db/migrations/2026_11_02_base.sql', 'portal-api:db/migrations/2026_11_20_juros.sql'],
    });
    // O aviso vai antes da hora; o primeiro passo começa na hora; cada um quando o de cima termina.
    expect(runbook.steps.map((step) => step.offset)).toEqual([-30, 0, 10, 25, 40]);
    expect(runbook.steps.at(-1)).toMatchObject({ kind: 'check', minutes: 20, who: 'maestro' });
    expect(runbook.steps[2]?.detail).toContain('bibliotecas mudam');
    expect(validRunbook(runbook.steps)).toBeNull();
  });

  it('o tipo do repositório pelo nome e pelo que muda: infra, quem serve os dados, o resto e as telas', () => {
    expect(repoTier('infra-cloudformation', [])).toBe('infra');
    expect(repoTier('cobranca', [{ repository: 'cobranca', path: 'template.yaml', added: 1, removed: 0 }])).toBe('infra');
    expect(repoTier('approver-web', [])).toBe('frontend');
    expect(repoTier('approver-api', [])).toBe('backend');
    expect(repoTier('cobranca', [{ repository: 'cobranca', path: 'src/Boleto.cs', added: 1, removed: 0 }])).toBe('backend');
    expect(repoTier('cobranca', [{ repository: 'cobranca', path: 'src/Boleto.tsx', added: 1, removed: 0 }])).toBe('frontend');
  });

  it('infraestrutura que muda pede o SRE antes do repositório subir', () => {
    const runbook = draftRunbook(facts({ files: [...facts().files, { repository: 'portal-api', path: 'infra/cloudformation/api.yaml', added: 10, removed: 2 }] }), words, NOW.toISOString());
    const sre = runbook.steps.findIndex((step) => step.id === 'sre-portal-api');
    expect(runbook.steps[sre]).toMatchObject({ kind: 'manual', who: 'person', title: 'Chamar o SRE para portal-api' });
    expect(runbook.steps[sre]?.detail).toContain('api.yaml');
    expect(sre).toBeLessThan(runbook.steps.findIndex((step) => step.id === 'deploy-portal-api'));
    // O repositório espera o SRE liberar.
    expect(blockersOf(runbook.steps, sre + 1).map((step) => step.id)).toContain('sre-portal-api');
  });

  it('um repositório sem pipeline que o app saiba rodar é passo da pessoa', () => {
    const runbook = draftRunbook(facts({ withPipeline: ['portal-api'] }), words, NOW.toISOString());
    expect(runbook.steps.find((step) => step.repository === 'portal-web' && step.kind === 'deploy')).toMatchObject({ who: 'person', title: words.deploy.noPipeline('portal-web') });
  });

  it('junto com o anterior: dois repositórios começam na mesma hora, e o próximo espera o mais longo', () => {
    const steps: RunbookStep[] = [
      { id: 'a', kind: 'deploy', title: 'A', offset: 0, minutes: 15, who: 'maestro', repository: 'a' },
      { id: 'b', kind: 'deploy', title: 'B', offset: 0, minutes: 25, who: 'maestro', repository: 'b', withPrevious: true },
      { id: 'check', kind: 'check', title: 'C', offset: 0, minutes: 10, who: 'maestro' },
    ];
    expect(reflow(steps).map((step) => step.offset)).toEqual([0, 0, 25]);
    // B não espera A; a conferida espera os dois.
    expect(blockersOf(steps, 1)).toEqual([]);
    expect(blockersOf(steps, 2).map((step) => step.id)).toEqual(['a', 'b']);
    // O primeiro passo nunca fica "junto" de nada.
    expect(reflow([{ ...steps[1]! }])[0]).not.toHaveProperty('withPrevious');
  });

  it('não deixa o aviso sair do começo, a conferida sair do fim nem o script vir depois do repositório dele', () => {
    const runbook = draftRunbook(facts(), words, NOW.toISOString());
    const db = runbook.steps.findIndex((step) => step.id === 'db-package');
    expect(validRunbook(moveStep(runbook.steps, db, 1))).toBe('db-after-repo');
    expect(validRunbook([...runbook.steps.slice(1), runbook.steps[0]!])).toBe('notice-first');
    expect(validRunbook([runbook.steps.at(-1)!, ...runbook.steps.slice(0, -1)])).not.toBeNull();
    expect(validRunbook([])).toBe('size');
  });

  it('a resposta do Copilot: a ordem dele e o porquê, só com os mesmos passos e as regras de pé', () => {
    const draft = draftRunbook(facts(), words, NOW.toISOString());
    const swapped = ['notice', 'db-package', 'deploy-portal-api', 'deploy-portal-web', 'check'].map((id) => ({ id, minutes: id === 'deploy-portal-api' ? 25 : 10, withPrevious: false, why: `porque ${id}` }));
    const read = readRunbookAnswer(JSON.stringify({ steps: swapped }), draft);
    expect(read?.find((step) => step.id === 'deploy-portal-api')).toMatchObject({ minutes: 25, why: 'porque deploy-portal-api' });
    // Faltou um passo, inventou outro ou quebrou a regra do banco: vale o das regras.
    expect(readRunbookAnswer(JSON.stringify({ steps: swapped.slice(1) }), draft)).toBeNull();
    expect(readRunbookAnswer(JSON.stringify({ steps: [...swapped, { id: 'drop-table', minutes: 1, withPrevious: false, why: '' }] }), draft)).toBeNull();
    const broken = [swapped[0], swapped[2], swapped[1], swapped[3], swapped[4]];
    expect(readRunbookAnswer(JSON.stringify({ steps: broken }), draft)).toBeNull();
    expect(readRunbookAnswer('não é json', draft)).toBeNull();
  });

  it('em etapas quando há passo da pessoa antes de um repositório; tudo de uma vez sem isso', () => {
    expect(runbookStaged(draftRunbook(facts(), words, NOW.toISOString()))).toBe(true);
    const simple = draftRunbook(facts({ files: [], tasks: [{ id: 't1', title: 'X', repositories: ['portal-api'] }] }), words, NOW.toISOString());
    expect(runbookStaged(simple)).toBe(false);
    expect(runbookStaged(undefined)).toBe(false);
  });

  it('o texto para colar no Teams ou numa GMUD', () => {
    const runbook = draftRunbook(facts(), words, NOW.toISOString());
    const text = runbookText('release/2026-11-25-2000', '2026-11-25T23:00:00.000Z', runbook.steps, (iso) => iso.slice(11, 16), t.runbook.who);
    expect(text.split('\n')[0]).toBe('Passo a passo da release/2026-11-25-2000');
    expect(text).toContain('1. 22:30 (5 min) · Você · Avisar o time e quem pediu');
    expect(text).toContain('3. 23:10 (15 min) · Maestro · Subir portal-api');
  });
});

/* ---------------------------------------------------------- no motor */

/** A tarefa 4521 aprovada em homologação, mexendo na API (com um script de banco) e na tela. */
function approved(snapshot: Snapshot): Snapshot {
  return {
    ...snapshot,
    releases: [],
    settings: { ...snapshot.settings, releaseScheduler: { ...snapshot.settings.releaseScheduler, enabled: true } },
    variables: [...snapshot.variables.filter((each) => each.name !== 'BANCO_VOLTA'), { name: 'BANCO_VOLTA', value: 'avisar', set: true, source: 'you' as const }],
    tasks: snapshot.tasks.map((task) =>
      task.id === 't-4521'
        ? {
            ...task,
            stage: 'ready' as const,
            consent: { kind: 'client' as const, by: 'Marina Duarte', evidence: 'Aprovado no grupo de homologação (#H-4521).', at: new Date(2026, 10, 25, 9, 0).toISOString() },
            repositories: [
              { repositoryId: 'portal-web', branch: 'fix/4521-web', unsentChanges: 0, changedFiles: 2 },
              { repositoryId: 'portal-api', branch: 'fix/4521-api', unsentChanges: 0, changedFiles: 2 },
            ],
            promotions: { dev: { status: 'live' as const }, hml: { status: 'live' as const }, prod: { status: 'not-started' as const } },
          }
        : task,
    ),
  };
}

function host(services: Services) {
  let snapshot: Snapshot = approved(buildSampleSnapshot(NOW));
  let clock = NOW;
  const base = {
    read: () => snapshot,
    write: (next: Snapshot) => {
      snapshot = next;
    },
    context: () => ({ now: clock.toISOString(), newId: (prefix: string) => `${prefix}-new` }),
    services,
  };
  const promotion = promotionActions(base);
  const release = releaseActions({ ...base, refreshRun: promotion.refreshRun });
  const runbook = runbookActions({
    ...base,
    assessRisk: async () => ({
      files: [
        { repository: 'portal-api', path: 'db/migrations/2026_11_20_juros.sql', added: 12, removed: 0 },
        { repository: 'portal-api', path: 'src/Juros.cs', added: 30, removed: 1 },
        { repository: 'portal-web', path: 'src/juros.tsx', added: 20, removed: 1 },
      ],
      bugFixes: {},
      historyDays: 0,
      unmeasured: [],
    }),
  });
  return {
    release,
    runbook,
    promotion,
    get: () => snapshot,
    current: () => snapshot.releases[0]!,
    at: (when: Date) => {
      clock = when;
    },
  };
}

describe('a Subida pelo passo a passo', () => {
  it('o Maestro monta, a pessoa confere e agenda; na hora, cada repositório sobe na vez dele', async () => {
    const services = createFakeServices({ delayMs: 0, projects: () => buildSampleSnapshot(NOW).azureProjects });
    // Os pull requests só juntam depois de o app ligar o "juntar sozinho" de cada um.
    const armed = new Set<number>();
    const autoComplete = vi.spyOn(services.azure!, 'setAutoComplete').mockImplementation(async (_org, _project, _repo, id) => {
      armed.add(id);
    });
    vi.spyOn(services.azure!, 'pullRequestInfo').mockImplementation(async (_org, _project, _repo, id) =>
      armed.has(id) ? { status: 'completed', sourceCommit: FAKE_RELEASE_COMMIT, mergeCommit: `merge-${id}` } : { status: 'active', sourceCommit: FAKE_RELEASE_COMMIT },
    );
    const scheduler = vi.spyOn(services.azure!, 'queueScheduler');
    const run = vi.spyOn(services.azure!, 'runPipeline');
    const app = host(services);
    await app.promotion.findPipelines();

    // O agente monta pelo que sobe (com a IA de mentira, que diz o porquê).
    const runbook = await app.runbook.runbookFor({ taskIds: ['t-4521'] });
    expect(runbook.steps.map((step) => step.id)).toEqual(['notice', 'db-package', 'deploy-portal-api', 'deploy-portal-web', 'check']);
    expect(runbook.by).toBe('ai');
    expect(runbook.steps.find((step) => step.id === 'db-package')?.why).toBe('A coluna nova precisa existir antes do código.');

    const tonight = new Date(2026, 10, 25, 20, 0);
    await app.release.createRelease({ taskIds: ['t-4521'], scheduledFor: tonight.toISOString(), runbook });
    await app.release.settled();
    // Em etapas: fica com o app (o agendador no Azure sobe tudo de uma vez) e os pull requests abrem sem juntar sozinhos.
    expect(scheduler).not.toHaveBeenCalled();
    expect(app.current()).toMatchObject({ status: 'armed', runbook: { checkedAt: NOW.toISOString() } });
    expect(app.current().branches.every((branch) => branch.pullRequest && !branch.pullRequest.armed)).toBe(true);
    const prOf = (repository: string): number => app.current().branches.find((branch) => branch.repository === repository)!.pullRequest!.id;

    // Na hora: o script de banco é da pessoa; nada junta antes de ela marcar feito, e o "Precisa de mim" mostra.
    app.at(new Date(2026, 10, 25, 20, 1));
    await app.release.tick();
    expect(app.current().status).toBe('pr-open');
    expect(autoComplete).not.toHaveBeenCalled();
    const waiting = personStepWaiting(app.current(), new Date(2026, 10, 25, 20, 1), app.get().runs);
    expect(waiting?.id).toBe('db-package');
    expect(forApproval(app.get(), new Date(2026, 10, 25, 20, 1), null).find((item) => item.kind === 'runbook-step')).toMatchObject({ stepId: 'db-package', title: waiting?.title });

    await app.runbook.markRunbookStep({ releaseId: app.current().id, stepId: 'db-package', done: true });
    expect(app.get().tasks.find((task) => task.id === 't-4521')?.history[0]?.text).toContain('feito');
    // Ainda antes da hora do passo da API (20:10): espera.
    app.at(new Date(2026, 10, 25, 20, 5));
    await app.release.tick();
    expect(autoComplete).not.toHaveBeenCalled();

    // Na hora da API: só ela junta; a tela espera a API ficar no ar.
    app.at(new Date(2026, 10, 25, 20, 11));
    await app.release.tick();
    expect(autoComplete).toHaveBeenCalledTimes(1);
    expect(armed.has(prOf('portal-api'))).toBe(true);
    expect(armed.has(prOf('portal-web'))).toBe(false);

    // A API juntou: a pipeline dela roda já, no commit do merge.
    await app.release.tick();
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0]![3]).toMatchObject({ commit: `merge-${prOf('portal-api')}` });
    expect(app.current().branches.find((branch) => branch.repository === 'portal-api')?.runId).toBeDefined();

    // Pipeline da API rodando, depois no ar; a tela só junta depois disso (e na hora dela, 20:25).
    app.at(new Date(2026, 10, 25, 20, 26));
    await app.release.tick();
    await app.release.tick();
    expect(armed.has(prOf('portal-web'))).toBe(true);
    const states = runbookStates(app.current(), new Date(2026, 10, 25, 20, 26), app.get().runs);
    expect(states.slice(0, 3)).toEqual(['done', 'done', 'done']);

    // A tela juntou, roda a dela; com tudo junto, segue como a Subida de sempre até ficar no ar.
    for (let i = 0; i < 4; i += 1) await app.release.tick();
    expect(run).toHaveBeenCalledTimes(2);
    expect(app.current().status).toBe('live');
    expect(runbookStates(app.current(), new Date(2026, 10, 25, 21, 0), app.get().runs).every((state) => state === 'done')).toBe(true);
  });

  it('uma pipeline que falha para os passos de depois', async () => {
    const services = createFakeServices({ delayMs: 0, projects: () => buildSampleSnapshot(NOW).azureProjects, pipelineFails: true });
    const armed = new Set<number>();
    vi.spyOn(services.azure!, 'setAutoComplete').mockImplementation(async (_org, _project, _repo, id) => {
      armed.add(id);
    });
    vi.spyOn(services.azure!, 'pullRequestInfo').mockImplementation(async (_org, _project, _repo, id) =>
      armed.has(id) ? { status: 'completed', sourceCommit: FAKE_RELEASE_COMMIT, mergeCommit: `merge-${id}` } : { status: 'active', sourceCommit: FAKE_RELEASE_COMMIT },
    );
    const app = host(services);
    await app.promotion.findPipelines();
    const runbook = await app.runbook.runbookFor({ taskIds: ['t-4521'] });
    // Sem o script de banco: a API sobe na hora.
    const steps = reflow(runbook.steps.filter((step) => step.kind !== 'db'));
    await app.release.createRelease({ taskIds: ['t-4521'], runbook: { ...runbook, steps } });
    await app.release.settled();
    for (let i = 0; i < 4; i += 1) await app.release.tick();
    expect(app.current()).toMatchObject({ status: 'pipeline-failed', problem: t.runbook.stoppedAfterFailure('portal-api') });
    expect(armed.size).toBe(1);
  });

  it('a pessoa muda o passo a passo de uma Subida agendada, e ele fica guardado no arquivo de dados', async () => {
    const services = createFakeServices({ delayMs: 0, projects: () => buildSampleSnapshot(NOW).azureProjects, pullRequestStatus: 'active' });
    const app = host(services);
    await app.promotion.findPipelines();
    const runbook = await app.runbook.runbookFor({ taskIds: ['t-4521'] });
    const tonight = new Date(2026, 10, 25, 20, 0);
    await app.release.createRelease({ taskIds: ['t-4521'], scheduledFor: tonight.toISOString(), runbook });
    await app.release.settled();
    const extra: RunbookStep = { id: 'manual-1', kind: 'manual', title: 'Ligar a chave da funcionalidade', offset: 0, minutes: 5, who: 'person' };
    const steps = [...app.current().runbook!.steps.slice(0, -1), extra, app.current().runbook!.steps.at(-1)!];
    await app.runbook.saveRunbook({ releaseId: app.current().id, runbook: { ...app.current().runbook!, steps } });
    expect(app.current().runbook?.steps.map((step) => step.id)).toContain('manual-1');
    expect(stepAt(tonight.toISOString(), app.current().runbook!.steps.find((step) => step.id === 'manual-1')!)).toBe(new Date(2026, 10, 25, 20, 40).toISOString());
    // Um passo a passo que quebra as regras não é guardado.
    const broken: ReleaseRunbook = { ...app.current().runbook!, steps: [...app.current().runbook!.steps].reverse() };
    await expect(app.runbook.saveRunbook({ releaseId: app.current().id, runbook: broken })).rejects.toThrow();
    const back = toSnapshot(migrate(JSON.parse(JSON.stringify(toPersisted({ ...app.get(), isSampleData: false }, NOW)))), [], new Set(), NOW);
    expect(back.releases[0]?.runbook?.steps.map((step) => step.id)).toEqual(app.current().runbook?.steps.map((step) => step.id));
  });

  it('a Subida sugerida em "Para aprovar" diz quando veio do de acordo e não volta depois de recusada', () => {
    const snapshot = approved(buildSampleSnapshot(NOW));
    const plan = forApproval(snapshot, NOW, null).find((item) => item.kind === 'release-plan');
    expect(plan).toMatchObject({ at: new Date(2026, 10, 25, 9, 0).toISOString() });
    // Recusada, uma hora depois continua recusada (antes, a chave mudava a cada minuto).
    const dismissed = { ...snapshot, settings: { ...snapshot.settings, dismissedApprovals: [`release-plan:${(plan as { taskIds: string[] }).taskIds.join(',')}@${plan!.at}`] } };
    expect(forApproval(dismissed, new Date(NOW.getTime() + 3600_000), null).some((item) => item.kind === 'release-plan')).toBe(false);
  });
});

describe('o pacote H/N de banco', () => {
  const words = { letter: t.dbPackage.letter, file: t.dbPackage.file };
  it('junta os scripts na ordem de rodar, avisa o cortado e leva a volta comentada', () => {
    const pkg = buildDbPackage({
      environment: 'prod',
      name: 'release/2026-12-15-1100',
      at: NOW.toISOString(),
      when: () => 'hoje 09:30',
      cards: [{ cardId: 4467, title: 'Extrato em PDF' }],
      repositories: ['portal-api', 'portal-web'],
      scripts: [
        { repository: 'portal-web', path: 'db/01_tela.sql', text: 'UPDATE telas SET x = 1;' },
        { repository: 'portal-api', path: 'db/2026_12_02_b.sql', text: 'ALTER TABLE b ADD c int;', revert: { text: 'ALTER TABLE b DROP c;' } },
        { repository: 'portal-api', path: 'db/2026_12_01_a.sql', text: 'CREATE TABLE a (id int);', cut: true, revert: { path: 'db/2026_12_01_a.undo.sql' } },
      ],
      words,
    });
    expect(pkg).toMatchObject({ letter: 'N', fileName: 'N-release-2026-12-15-1100.sql' });
    expect(pkg.scripts.map((script) => script.path)).toEqual(['db/2026_12_01_a.sql', 'db/2026_12_02_b.sql', 'db/01_tela.sql']);
    expect(pkg.text).toContain('-- Pacote N de banco · produção · release/2026-12-15-1100');
    expect(pkg.text).toContain('#4467 Extrato em PDF');
    expect(pkg.text.indexOf('CREATE TABLE a')).toBeLessThan(pkg.text.indexOf('ALTER TABLE b ADD'));
    expect(pkg.text).toContain(t.dbPackage.file.cut);
    // A volta nunca roda sem querer: vai comentada, na ordem contrária.
    expect(pkg.text).toContain('-- ALTER TABLE b DROP c;');
    expect(pkg.text).not.toMatch(/^ALTER TABLE b DROP/m);
    expect(pkg.text).toContain('-- -> db/2026_12_01_a.undo.sql');
    expect(pkg.text).toContain(t.dbPackage.file.noRevert);
  });

  it('pelo app: o H da tarefa contra homologação e o N da Subida, só lendo o Git', async () => {
    const services = createFakeServices({ delayMs: 0, projects: () => buildSampleSnapshot(NOW).azureProjects });
    const snapshot = approved(buildSampleSnapshot(NOW));
    const read = vi.spyOn(services.repos!, 'releaseContents');
    const actions = dbPackageActions({ read: () => snapshot, services, now: () => NOW.toISOString() });
    const h = await actions.dbPackageFor({ environment: 'hml', taskIds: ['t-4521'] });
    expect(h).toMatchObject({ letter: 'H', fileName: 'H-4521.sql', scripts: [{ repository: 'portal-api', path: 'db/migrations/2026_12_juros_diarios.sql' }] });
    expect(h.text).toContain('ALTER TABLE boletos ADD COLUMN juros_diarios');
    expect(read).toHaveBeenCalledWith(expect.objectContaining({ repository: 'portal-api', base: 'homologation', branch: 'fix/4521-api' }));
    const n = await actions.dbPackageFor({ environment: 'prod', taskIds: ['t-4521'] });
    expect(n.letter).toBe('N');
    expect(read).toHaveBeenLastCalledWith(expect.objectContaining({ base: 'main' }));
  });
});
