import { describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { Release, ReleaseHealth, RepositoryDef } from '@shared/domain/model';
import { healthActions } from '@shared/application/delivery/health';
import type { HealthService, Services } from '@shared/application/ports';
import { diagnose, mainSuspect, parseNumstatLog, wordsOf } from '@shared/domain/delivery/diagnosis';
import type { CommitChanges } from '@shared/domain/delivery/diagnosis';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { healthWarnings } from '../../src/main/jobs/health-notice';
import { t } from '@shared/presentation/textos';

const LIVE_AT = new Date('2026-12-02T14:00:00.000Z');
const minutes = (n: number): Date => new Date(LIVE_AT.getTime() + n * 60_000);

const JUROS: CommitChanges = {
  sha: 'aaaa1111bbbb2222',
  subject: 'Corrige o cálculo de juros da segunda via',
  files: [
    { path: 'src/Boletos/Juros.cs', added: 40, removed: 8 },
    { path: 'tests/Boletos/JurosTests.cs', added: 25, removed: 0 },
  ],
};
const EMAIL: CommitChanges = { sha: 'cccc3333dddd4444', subject: 'Texto novo no e-mail do boleto', files: [{ path: 'src/Emails/BoletoEmail.cshtml', added: 6, removed: 2 }] };
const CONFIG: CommitChanges = { sha: 'eeee5555ffff6666', subject: 'Aumenta o timeout do banco', files: [{ path: 'src/Api/appsettings.Production.json', added: 1, removed: 1 }] };

function release(extra: Partial<Release> = {}): Release {
  return {
    id: 'rel-1',
    name: 'release/2026-12-02-1100',
    createdAt: '2026-12-02T13:00:00.000Z',
    status: 'live',
    taskIds: ['t-4521'],
    updatedAt: LIVE_AT.toISOString(),
    branches: [
      {
        repository: 'portal-api',
        branch: 'release/2026-12-02-1100',
        base: 'main',
        picked: [{ taskId: 't-4521', commits: [{ sha: '0000aaaa', subject: JUROS.subject }, { sha: '0000cccc', subject: EMAIL.subject }, { sha: '0000eeee', subject: CONFIG.subject }] }],
        leftOut: [],
        pullRequest: { id: 7, url: 'https://dev.azure.com/x/_git/portal-api/pullrequest/7', done: true, mergeCommit: 'merge123' },
      },
    ],
    ...extra,
  };
}

const health = (samples: string[], alarms: Array<{ name: string; reason?: string }> = []): Pick<ReleaseHealth, 'firing' | 'firedAfter' | 'errors' | 'startedAt'> => ({
  startedAt: LIVE_AT.toISOString(),
  firing: alarms.map((alarm) => ({ ...alarm, since: minutes(3).toISOString() })),
  firedAfter: alarms.map((alarm) => alarm.name),
  errors: [{ group: '/ecs/portal-prod', count: samples.length, samples }],
});

describe('o diagnóstico de qual commit piorou produção', () => {
  it('lê o log do git com as linhas por arquivo, do mais antigo para o mais novo', () => {
    const output = [
      '\x1eb2\x1fSegundo commit',
      '',
      '3\t1\tsrc/{Velho => Novo}/Juros.cs',
      '-\t-\tdocs/logo.png',
      '\x1ea1\x1fPrimeiro commit',
      '',
      '10\t0\tsrc/a.ts',
      '',
    ].join('\n');
    expect(parseNumstatLog(output)).toEqual([
      { sha: 'a1', subject: 'Primeiro commit', files: [{ path: 'src/a.ts', added: 10, removed: 0 }] },
      {
        sha: 'b2',
        subject: 'Segundo commit',
        files: [
          { path: 'src/Novo/Juros.cs', added: 3, removed: 1 },
          { path: 'docs/logo.png', added: 0, removed: 0 },
        ],
      },
    ]);
  });

  it('separa as palavras de nomes de código e ignora as que não dizem nada', () => {
    expect([...wordsOf('totalComJuros em Boletos/Index.ts')]).toEqual(expect.arrayContaining(['total', 'juros', 'boletos', 'totalcomjuros']));
    expect(wordsOf('Index error prod')).toEqual(new Set());
  });

  it('aponta o commit cujo arquivo aparece no stack trace, com pista forte', () => {
    const diagnosis = diagnose({
      release: release(),
      health: health(['System.DivideByZeroException at Portal.Boletos.Juros.Calcular() in /src/Boletos/Juros.cs:line 42']),
      repositories: [{ repository: 'portal-api', changes: [JUROS, EMAIL, CONFIG] }],
      at: minutes(5).toISOString(),
    });
    expect(diagnosis.confidence).toBe('high');
    expect(diagnosis.suspects.map((each) => each.sha)).toEqual([JUROS.sha, CONFIG.sha, EMAIL.sha]);
    expect(diagnosis.suspects[0]).toMatchObject({ repository: 'portal-api', taskId: 't-4521', files: ['src/Boletos/Juros.cs', 'tests/Boletos/JurosTests.cs'] });
    expect(diagnosis.suspects[0]!.clues).toContainEqual({ kind: 'file-in-errors', file: 'src/Boletos/Juros.cs' });
    expect(t.diagnosis.why(diagnosis.suspects[0]!.clues)).toContain('Juros.cs aparece nos erros');
    expect(mainSuspect(diagnosis)?.sha).toBe(JUROS.sha);
  });

  it('cruza o nome do alarme com o que o commit mexeu', () => {
    const diagnosis = diagnose({
      release: release(),
      health: health([], [{ name: 'prod-emails-falhando' }]),
      repositories: [{ repository: 'portal-api', changes: [JUROS, EMAIL] }],
      at: minutes(5).toISOString(),
    });
    expect(diagnosis.suspects[0]).toMatchObject({ sha: EMAIL.sha, clues: [{ kind: 'alarm', alarm: 'prod-emails-falhando', word: 'emails' }] });
    expect(diagnosis.confidence).toBe('medium');
  });

  it('sem nada que aponte, diz que não há pista e lista os commits', () => {
    const diagnosis = diagnose({
      release: release(),
      health: health(['ERROR timeout ao chamar o gateway']),
      repositories: [{ repository: 'portal-api', changes: [JUROS, EMAIL] }],
      at: minutes(5).toISOString(),
    });
    expect(diagnosis.confidence).toBe('low');
    expect(mainSuspect(diagnosis)).toBeUndefined();
    // Empate: o que mudou mais linhas vem antes.
    expect(diagnosis.suspects[0]!.sha).toBe(JUROS.sha);
  });

  it('com um commit só, é ele', () => {
    const diagnosis = diagnose({ release: release(), health: health([]), repositories: [{ repository: 'portal-api', changes: [EMAIL] }], at: minutes(5).toISOString() });
    expect(diagnosis).toMatchObject({ confidence: 'high', suspects: [{ sha: EMAIL.sha, clues: [{ kind: 'only' }] }] });
  });
});

function host(services: Services, repositories: Partial<RepositoryDef>[] = [{ name: 'portal-api', localPath: 'D:\\projetos\\portal-api' }]) {
  const sample = buildSampleSnapshot(LIVE_AT);
  let snapshot: Snapshot = {
    ...sample,
    releases: [release()],
    repositories: sample.repositories.map((repo) => ({ ...repo, ...(repositories.find((each) => each.name === repo.name) ?? {}) })),
    variables: [{ name: 'SAUDE_LOGS', value: '/ecs/portal-prod', set: true, source: 'you' }],
  };
  let clock = minutes(5);
  const actions = healthActions({
    read: () => snapshot,
    write: (next) => {
      snapshot = next;
    },
    context: () => ({ now: clock.toISOString(), newId: (prefix: string) => `${prefix}-new` }),
    services,
  });
  return {
    actions,
    at: (when: Date) => {
      clock = when;
    },
    snapshot: () => snapshot,
    release: () => snapshot.releases[0]!,
    history: () => snapshot.tasks.find((task) => task.id === 't-4521')!.history.map((entry) => entry.text),
  };
}

const badAws = (): HealthService =>
  ({
    available: () => true,
    alarms: vi.fn(async () => []),
    logErrors: vi.fn(async () => ({ count: 50, samples: ['Unhandled exception at Juros.Calcular (Juros.cs:42)'], more: true })),
  }) as never;

describe('o diagnóstico quando a saúde fica ruim', () => {
  it('lê pelo git os commits que o merge levou, guarda o diagnóstico e conta a provável causa', async () => {
    const releaseChanges = vi.fn(async () => [JUROS, EMAIL]);
    const app = host({ health: badAws(), repos: { releaseChanges } as never });
    await app.actions.tick();
    expect(releaseChanges).toHaveBeenCalledWith({ path: 'D:\\projetos\\portal-api', base: 'main', commit: 'merge123' });
    expect(app.release().diagnosis).toMatchObject({ confidence: 'high', at: minutes(5).toISOString(), suspects: [{ sha: JUROS.sha }, { sha: EMAIL.sha }] });
    expect(app.history()[0]).toContain(`Provável causa: ${JUROS.sha.slice(0, 8)} "${JUROS.subject}".`);
    // O aviso do sistema também diz a provável causa.
    expect(healthWarnings(app.snapshot())[0]).toMatchObject({ suspect: JUROS.subject });
  });

  it('sem o git, diagnostica pelos títulos que a Subida guardou e diz por quê', async () => {
    const app = host({ health: badAws() });
    await app.actions.tick();
    const diagnosis = app.release().diagnosis!;
    expect(diagnosis.suspects.map((each) => each.sha)).toEqual(expect.arrayContaining(['0000aaaa', '0000cccc', '0000eeee']));
    expect(diagnosis.suspects[0]).toMatchObject({ sha: '0000aaaa', clues: [{ kind: 'word-in-errors', word: 'juros' }] });
    expect(diagnosis.problem).toContain('portal-api');
  });

  it('um git que falha não para a conferida', async () => {
    const releaseChanges = vi.fn(async () => {
      throw new Error('fatal: could not read from remote');
    });
    const app = host({ health: badAws(), repos: { releaseChanges } as never });
    await app.actions.tick();
    expect(app.release().health).toMatchObject({ verdict: 'bad', warnedAt: minutes(5).toISOString() });
    expect(app.release().diagnosis?.problem).toContain('could not read from remote');
  });

  it('no fim da janela, refaz o diagnóstico com o que se viu', async () => {
    const releaseChanges = vi.fn(async () => [JUROS, EMAIL]);
    const app = host({ health: badAws(), repos: { releaseChanges } as never });
    await app.actions.tick();
    app.at(minutes(31));
    await app.actions.tick();
    expect(releaseChanges).toHaveBeenCalledTimes(2);
    expect(app.release().diagnosis?.at).toBe(minutes(31).toISOString());
    expect(app.release().health?.status).toBe('done');
  });
});

describe('a reversão leva a provável causa', () => {
  it('no texto do pull request', () => {
    const line = t.diagnosis.pullRequest(JUROS.sha, JUROS.subject, 'Juros.cs aparece nos erros');
    expect(t.rollback.description('release/x', ['Juros errados'], true, line)).toContain('Provável causa, pelo mharness: `aaaa1111` Corrige o cálculo de juros da segunda via (Juros.cs aparece nos erros).');
  });
});
