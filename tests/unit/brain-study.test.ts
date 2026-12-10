import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { RepositoryDef } from '@shared/domain/model';
import { createEngine } from '@shared/application/engine';
import { createMemoryStore } from '@shared/application/memory-store';
import { toPersisted } from '@shared/application/persisted';
import type { Services } from '@shared/application/ports';
import { createFakeServices, sampleFacts } from '@shared/adapters/sample/fake-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { noteFromFile, noteToFile } from '@shared/domain/brain/brain-file';
import { codeFolders, nodeCommands, pipelineFiles, readmeSummary, stacksOf, usualCommands } from '@shared/domain/brain/repo-facts';
import { aiShouldRead, applyStudy, ideasFromFacts, readStudyAnswer, shortReadme, withStudy } from '@shared/domain/brain/study';
import type { RepoFacts } from '@shared/domain/brain/study';

/**
 * O Cérebro se montando sozinho a partir dos projetos escolhidos: cada
 * repositório lido (sem IA e, onde o sistema deixa, com IA), e lido de novo
 * quando o código muda. Quarta-feira, 9 de dezembro de 2026, 18:00.
 */

const NOW = new Date(2026, 11, 9, 18, 0);
let sequence = 0;
const context = () => ({ now: NOW.toISOString(), newId: (prefix: string) => `${prefix}-t-${++sequence}` });

const until = async (check: () => boolean, ms = 4000): Promise<void> => {
  const giveUpAt = Date.now() + ms;
  while (!check()) {
    if (Date.now() > giveUpAt) throw new Error('waited too long');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
};

/** O exemplo sem as notas nem as leituras: um Cérebro em branco, com os projetos já escolhidos. */
function blank(): Snapshot {
  const sample = buildSampleSnapshot(NOW);
  return { ...sample, brain: [], brainLog: [], brainStudy: [] };
}

const repo = (snapshot: Snapshot, id: string): RepositoryDef => snapshot.repositories.find((each) => each.id === id)!;

describe('o que o topo de um clone diz', () => {
  it('lê o primeiro parágrafo de verdade do README, sem título, selos nem código', () => {
    const readme = [
      '# portal-api',
      '',
      '[![build](https://x/badge.svg)](https://x)',
      '',
      '```bash',
      'npm install',
      '```',
      '',
      'API do Portal de Pagamentos: recebe os pedidos das telas e fala com o [banco](https://b).',
      '',
      '## Como rodar',
    ].join('\n');
    expect(readmeSummary(readme)).toBe('API do Portal de Pagamentos: recebe os pedidos das telas e fala com o banco.');
    expect(readmeSummary('# só um título')).toBeUndefined();
  });

  it('reconhece a linguagem pelos arquivos do topo', () => {
    expect(stacksOf(['Portal.sln', 'src', 'README.md'])).toEqual(['dotnet']);
    expect(stacksOf(['package.json', 'pyproject.toml'])).toEqual(['node', 'python']);
    expect(stacksOf(['docs'])).toEqual([]);
  });

  it('tira os comandos do package.json, sem inventar o teste que o npm cria sozinho', () => {
    expect(nodeCommands(JSON.stringify({ scripts: { test: 'vitest run', build: 'vite build', dev: 'vite' } }))).toEqual({
      test: 'npm test',
      build: 'npm run build',
      start: 'npm run dev',
    });
    expect(nodeCommands(JSON.stringify({ scripts: { test: 'echo "Error: no test specified" && exit 1' } }))).toEqual({});
    expect(nodeCommands(JSON.stringify({ scripts: { test: 'jest' } }), 'pnpm')).toEqual({ test: 'pnpm run test' });
    expect(nodeCommands('não é json')).toEqual({});
    expect(usualCommands(['dotnet'], [])).toEqual({ test: 'dotnet test', build: 'dotnet build' });
  });

  it('acha a pipeline e deixa de fora as pastas que não são código', () => {
    expect(pipelineFiles(['azure-pipelines.yml', 'README.md', 'pipelines/deploy.yaml', 'src/app.yml'])).toEqual(['azure-pipelines.yml', 'pipelines/deploy.yaml']);
    expect(codeFolders(['.git', 'src', 'node_modules', 'tests', 'bin', 'Reports'])).toEqual(['src', 'tests', 'Reports']);
  });

  it('corta um README longo numa frase inteira', () => {
    const long = `${'Uma frase sobre o sistema de pagamentos. '.repeat(10)}`;
    const short = shortReadme(long);
    expect(short.length).toBeLessThanOrEqual(300);
    expect(short.endsWith('.')).toBe(true);
  });
});

describe('a leitura de um repositório', () => {
  it('vira notas do que um dev pergunta no primeiro dia, presas ao repositório e ao sistema', () => {
    const snapshot = blank();
    const ideas = ideasFromFacts(sampleFacts('portal-api'), repo(snapshot, 'portal-api'), snapshot.systems[0]);
    const studied = applyStudy(snapshot, 'portal-api', ideas, false, context());
    const notes = studied.brain;
    expect(notes.length).toBeGreaterThanOrEqual(6);
    expect(notes.every((note) => note.source.kind === 'study' && note.repositoryIds[0] === 'portal-api' && note.systemId === 'portal')).toBe(true);
    expect(notes.every((note) => note.trust === 'medium' && note.status === 'active')).toBe(true);
    expect(notes.map((note) => note.text)).toEqual(
      expect.arrayContaining([
        'Para rodar os testes do portal-api, use dotnet test.',
        'No portal-api, o código fica organizado nas pastas src, tests, Reports e Migrations.',
        'O portal-api sobe para os ambientes pela pipeline definida em azure-pipelines.yml.',
      ]),
    );
    expect(notes.find((note) => note.kind === 'where')?.paths).toEqual(['src', 'tests', 'Reports', 'Migrations']);
    // O diário diz de onde veio.
    expect(studied.brainLog[0]?.why).toBe('Aprendi com a leitura do projeto.');
  });

  it('lido de novo sem mudança, não muda nada; com mudança, o novo toma o lugar e o que sumiu vai para as arquivadas', () => {
    const snapshot = blank();
    const portal = repo(snapshot, 'portal-api');
    const facts = sampleFacts('portal-api');
    const first = applyStudy(snapshot, 'portal-api', ideasFromFacts(facts, portal, snapshot.systems[0]), false, context());
    const again = applyStudy(first, 'portal-api', ideasFromFacts(facts, portal, snapshot.systems[0]), false, context());
    expect(again.brain.filter((note) => note.status === 'active')).toHaveLength(first.brain.length);

    const changed: RepoFacts = { ...facts, commands: { test: 'dotnet test Portal.Tests' }, pipelines: [], docker: undefined };
    const after = applyStudy(again, 'portal-api', ideasFromFacts(changed, portal, snapshot.systems[0]), false, context());
    const active = after.brain.filter((note) => note.status === 'active').map((note) => note.text);
    expect(active).not.toContain('O portal-api sobe para os ambientes pela pipeline definida em azure-pipelines.yml.');
    expect(after.brain.find((note) => note.text.includes('pipeline'))?.status).toBe('archived');
    expect(after.brainLog.some((event) => event.why === 'O código do portal-api mudou e isto não vale mais: foi para as arquivadas.')).toBe(true);
    expect(active).not.toContain('Para compilar o portal-api, use dotnet build.');
  });

  it('nunca confunde dois repositórios, nem mexe no que a pessoa ensinou', () => {
    const snapshot = blank();
    const system = snapshot.systems[0];
    let next = applyStudy(snapshot, 'portal-api', ideasFromFacts(sampleFacts('portal-api'), repo(snapshot, 'portal-api'), system), false, context());
    next = applyStudy(next, 'portal-web', ideasFromFacts(sampleFacts('portal-web'), repo(snapshot, 'portal-web'), system), false, context());
    const where = next.brain.filter((note) => note.kind === 'where' && note.status === 'active');
    expect(where.map((note) => note.repositoryIds[0]).sort()).toEqual(['portal-api', 'portal-web']);

    const taught = { ...next.brain[0]!, id: 'nt-taught', source: { kind: 'taught' as const }, trust: 'high' as const, text: 'O extrato em PDF sai do portal-api.' };
    const withTaught = { ...next, brain: [taught, ...next.brain] };
    const emptied = applyStudy(withTaught, 'portal-api', [], false, context());
    expect(emptied.brain.find((note) => note.id === 'nt-taught')?.status).toBe('active');
  });

  it('guarda no arquivo da nota que ela veio da leitura do projeto, e se foi a IA que leu', () => {
    const snapshot = blank();
    const [idea] = ideasFromFacts(sampleFacts('portal-api'), repo(snapshot, 'portal-api'), snapshot.systems[0]);
    const studied = applyStudy(snapshot, 'portal-api', [{ ...idea!, source: { kind: 'study', ai: true } }], true, context());
    const note = studied.brain[0]!;
    const text = noteToFile(note);
    expect(text).toContain('fonte: leitura-do-projeto');
    expect(text).toContain('lida-pela-ia: sim');
    const read = noteFromFile(text, `${note.id}.md`, NOW.toISOString());
    expect('note' in read ? read.note.source : read).toEqual({ kind: 'study', ai: true });
  });

  it('a IA lê de novo só quando o código mudou, e no máximo uma vez por semana', () => {
    const at = new Date(NOW.getTime() - 2 * 24 * 60 * 60 * 1000).toISOString();
    expect(aiShouldRead(undefined, 'abc', NOW)).toBe(true);
    expect(aiShouldRead({ repositoryId: 'r', state: 'done', aiAt: at, aiHead: 'abc' }, 'abc', NOW)).toBe(false);
    expect(aiShouldRead({ repositoryId: 'r', state: 'done', aiAt: at, aiHead: 'abc' }, 'def', NOW)).toBe(false);
    const old = new Date(NOW.getTime() - 8 * 24 * 60 * 60 * 1000).toISOString();
    expect(aiShouldRead({ repositoryId: 'r', state: 'done', aiAt: old, aiHead: 'abc' }, 'def', NOW)).toBe(true);
  });

  it('lê a resposta da IA como dados: só os tipos conhecidos, presos ao repositório', () => {
    const answer = readStudyAnswer(
      JSON.stringify({
        ideas: [
          { kind: 'where', text: 'O cálculo de juros fica em src/Juros.', path: 'src/Juros' },
          { kind: 'qualquer', text: 'ignorado' },
          { kind: 'careful', text: 'Valores em centavos.', path: '../fora' },
        ],
      }),
      'portal-api',
    );
    expect(answer?.ideas).toEqual([
      { kind: 'where', text: 'O cálculo de juros fica em src/Juros.', repository: 'portal-api', path: 'src/Juros' },
      { kind: 'careful', text: 'Valores em centavos.', repository: 'portal-api' },
    ]);
    expect(readStudyAnswer('nada', 'portal-api')).toBeNull();
  });

  it('guarda em que pé está cada leitura', () => {
    const snapshot = withStudy(blank(), 'portal-api', { state: 'reading' });
    expect(withStudy(snapshot, 'portal-api', { state: 'done', head: 'abc' }).brainStudy).toEqual([{ repositoryId: 'portal-api', state: 'done', head: 'abc' }]);
  });
});

describe('o Cérebro no app', () => {
  async function open(prepare: (snapshot: Snapshot) => Snapshot = (each) => each) {
    const state = toPersisted(prepare(blank()), NOW);
    const fakes = createFakeServices({ delayMs: 0, projects: () => [] });
    const services: Services = { ...fakes };
    let count = 0;
    return createEngine({ store: createMemoryStore(state), now: () => NOW, newId: (prefix) => `${prefix}-e-${++count}`, services });
  }

  it('lê sozinho cada repositório dos projetos escolhidos, e a IA lê onde o sistema deixa', async () => {
    const engine = await open();
    try {
      await engine.studyBrain();
      const snapshot = engine.getSnapshot();
      expect(snapshot.brainStudy?.map((study) => study.repositoryId).sort()).toEqual(['approver-api', 'approver-web', 'portal-api', 'portal-conciliacao', 'portal-web']);
      expect(snapshot.brainStudy?.every((study) => study.state === 'done' && study.head)).toBe(true);
      const studied = snapshot.brain.filter((note) => note.source.kind === 'study');
      expect(new Set(studied.map((note) => note.repositoryIds[0])).size).toBe(5);
      // Os sistemas do exemplo deixam a IA ler: ela acrescentou o que não é óbvio.
      expect(studied.some((note) => note.source.ai && note.kind === 'careful')).toBe(true);
    } finally {
      engine.dispose();
    }
  });

  it('um repositório que ainda não foi clonado espera, e é lido quando chega', async () => {
    const engine = await open((snapshot) => ({
      ...snapshot,
      repositories: snapshot.repositories.map((each) => (each.id === 'approver-web' ? { ...each, localPath: '' } : each)),
    }));
    try {
      await engine.studyBrain();
      expect(engine.getSnapshot().brainStudy?.find((study) => study.repositoryId === 'approver-web')?.state).toBe('not-cloned');
      expect(engine.getSnapshot().brain.some((note) => note.repositoryIds.includes('approver-web'))).toBe(false);
    } finally {
      engine.dispose();
    }
  });

  it('não lê nada quando "Aprender sozinho" está desligado', async () => {
    const engine = await open((snapshot) => ({ ...snapshot, settings: { ...snapshot.settings, learnAlone: false } }));
    try {
      await engine.studyBrain();
      expect(engine.getSnapshot().brain).toHaveLength(0);
    } finally {
      engine.dispose();
    }
  });

  it('lê sozinho logo que os projetos mudam, sem ninguém pedir', async () => {
    const engine = await open((snapshot) => ({ ...snapshot, systems: [] }));
    try {
      expect(engine.getSnapshot().brain).toHaveLength(0);
      // Os projetos escolhidos viram sistemas: o Cérebro percebe e lê.
      const systems = buildSampleSnapshot(NOW).systems;
      await engine.saveSystem(systems[0]!);
      await until(() => (engine.getSnapshot().brainStudy ?? []).filter((study) => study.state === 'done').length === 3);
      expect(engine.getSnapshot().brain.some((note) => note.repositoryIds.includes('portal-api'))).toBe(true);
    } finally {
      engine.dispose();
    }
  });
});
