import { describe, expect, it, onTestFinished, vi } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { BrainNote } from '@shared/domain/model';
import { connectedActions } from '@shared/application/connections/connected';
import { createEngine } from '@shared/application/engine';
import { createMemoryStore } from '@shared/application/memory-store';
import { emptyState, migrate, toPersisted, toSnapshot } from '@shared/application/persisted';
import { ConnectError, PrevalidationError } from '@shared/application/ports';
import type { AiService, Services } from '@shared/application/ports';
import { repositoryKey, sameRepository } from '@shared/domain/connections/azure-urls';
import { pickNotes } from '@shared/domain/brain/brain-search';
import { featuresOf } from '@shared/domain/connections/features';
import { checkVariable, exportVariables, importVariables, variableValue, variablesOf } from '@shared/domain/connections/variables';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import * as connected from '@shared/domain/connections/connected-state';

const NOW = new Date(2026, 10, 25, 9, 30);
// Os quatro repositórios de sempre do Pagamentos MM; os esquecidos do exemplo ficam de fora destes testes.
const PROJECTS = buildSampleSnapshot(NOW).azureProjects.map((project) =>
  project.name === 'Pagamentos MM' ? { ...project, repositories: ['portal-api', 'portal-web', 'portal-conciliacao', 'portal-documentos'] } : project,
);
const until = async (check: () => boolean, ms = 2000): Promise<void> => {
  const giveUpAt = Date.now() + ms;
  while (!check()) {
    if (Date.now() > giveUpAt) throw new Error('waited too long');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
};

describe('os valores em Ajustes › Administração', () => {
  it('aceita a organização escrita de qualquer jeito, e recusa o que não é endereço', () => {
    for (const given of ['empresa', 'https://dev.azure.com/empresa', 'dev.azure.com/Empresa/', 'https://empresa.visualstudio.com', 'https://dev.azure.com/empresa/Projeto/_git/repo']) {
      expect(checkVariable('AZURE_DEVOPS_ORG', given)).toEqual({ value: 'https://dev.azure.com/empresa' });
    }
    expect(checkVariable('AZURE_DEVOPS_ORG', 'http://example.com/empresa')).toEqual({ problem: 'not-an-address' });
    expect(checkVariable('AZURE_DEVOPS_ORG', 'http://127.0.0.1:4100/empresa')).toEqual({ value: 'http://127.0.0.1:4100/empresa' });
    expect(checkVariable('AZURE_TENANT_ID', 'A1B2C3D4-0000-4000-8000-00000000C0DE')).toEqual({ value: 'a1b2c3d4-0000-4000-8000-00000000c0de' });
    expect(checkVariable('AZURE_TENANT_ID', 'banco')).toEqual({ problem: 'not-an-id' });
    expect(checkVariable('COPILOT_LIMITE_CREDITOS', '0')).toEqual({ problem: 'not-a-number' });
    // O motor da IA recusa um teto abaixo de 30 créditos.
    expect(checkVariable('COPILOT_LIMITE_CREDITOS', '29')).toEqual({ problem: 'not-a-number' });
    expect(checkVariable('COPILOT_LIMITE_CREDITOS', '30')).toEqual({ value: '30' });
    expect(checkVariable('AZURE_DEVOPS_PAT', 'abc')).toEqual({ problem: 'secret' });
    expect(checkVariable('QUALQUER_COISA', 'x')).toEqual({ problem: 'unknown' });
  });

  it('copia só o que foi informado e não é segredo, e cola só o que conhece', () => {
    const variables = variablesOf(
      { AZURE_DEVOPS_ORG: { value: 'https://dev.azure.com/empresa', source: 'connect' }, COPILOT_LIMITE_CREDITOS: { value: '40', source: 'you' } },
      new Set(['AZURE_DEVOPS_PAT']),
    );
    const copied = exportVariables(variables);
    expect(copied).toContain('AZURE_DEVOPS_ORG=https://dev.azure.com/empresa');
    expect(copied).toContain('COPILOT_LIMITE_CREDITOS=40');
    expect(copied).not.toContain('PAT');
    expect(copied).not.toContain('COPILOT_MODELO');

    const pasted = importVariables(`${copied}AZURE_DEVOPS_PAT=segredo\nexport PASTA_REPOSITORIOS="C:\\src"\nNAO_EXISTE=1\nAZURE_TENANT_ID=errado\n`);
    expect(pasted.values).toEqual({
      AZURE_DEVOPS_ORG: 'https://dev.azure.com/empresa',
      COPILOT_LIMITE_CREDITOS: '40',
      PASTA_REPOSITORIOS: 'C:\\src',
    });
    expect(pasted.skipped).toEqual(['AZURE_DEVOPS_PAT', 'NAO_EXISTE', 'AZURE_TENANT_ID']);
  });

  it('nunca guarda um segredo no arquivo de dados, nem um escrito lá à mão', () => {
    const snapshot = connected.setSecretPresence(toSnapshot(emptyState()), 'AZURE_DEVOPS_PAT', true);
    const kept = toPersisted(snapshot);
    expect(JSON.stringify(kept)).not.toContain('AZURE_DEVOPS_PAT');
    const sneaked = migrate({ ...kept, variables: { AZURE_DEVOPS_PAT: { value: 'segredo', source: 'you' } } });
    expect(sneaked.variables).toEqual({});
  });
});

describe('reconhecendo um clone neste computador', () => {
  it('entende todos os jeitos de escrever o mesmo repositório', () => {
    const same = [
      'https://dev.azure.com/empresa/Pagamentos%20MM/_git/portal-api',
      'https://empresa@dev.azure.com/empresa/Pagamentos MM/_git/portal-api',
      'https://empresa.visualstudio.com/Pagamentos%20MM/_git/portal-api',
      'https://empresa.visualstudio.com/DefaultCollection/Pagamentos%20MM/_git/portal-api.git',
      'git@ssh.dev.azure.com:v3/empresa/Pagamentos%20MM/portal-api',
      'empresa@vs-ssh.visualstudio.com:v3/empresa/Pagamentos MM/portal-api',
    ];
    for (const address of same) expect(repositoryKey(address)).toEqual({ org: 'empresa', project: 'pagamentos mm', repo: 'portal-api' });
    expect(sameRepository(same[0]!, same[4]!)).toBe(true);
    expect(sameRepository(same[0]!, 'https://dev.azure.com/empresa/Pagamentos%20MM/_git/portal-web')).toBe(false);
    // A forma curta, em que o repositório tem o nome do projeto.
    expect(sameRepository('https://dev.azure.com/empresa/_git/Approver', 'https://dev.azure.com/empresa/Approver/_git/Approver')).toBe(true);
    expect(repositoryKey('https://github.com/empresa/portal-api')).toBeNull();
  });
});

describe('o que vai junto com um pedido para a IA', () => {
  const note = (id: string, text: string, extra: Partial<BrainNote> = {}): BrainNote => ({
    id,
    text,
    kind: 'how-it-works',
    source: { kind: 'taught' },
    trust: 'high',
    status: 'active',
    repositoryIds: [],
    paths: [],
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    uses: 0,
    ...extra,
  });

  it('pega as notas sobre o mesmo sistema e com as mesmas palavras, nunca as de outro sistema', () => {
    const notes = [
      note('pdf', 'O PDF do extrato é gerado no portal-api, pasta Reports.', { systemId: 'portal', repositoryIds: ['portal-api'] }),
      note('people', 'Marina é a dona do produto no Portal.'),
      note('other', 'O PDF do Approver é gerado no approver-web.', { systemId: 'approver' }),
      note('unrelated', 'O café fica no terceiro andar.'),
    ];
    const chosen = pickNotes(notes, { systemId: 'portal', repositoryIds: ['portal-api'], text: 'No extrato em PDF, o total precisa vir em negrito.' });
    expect(chosen.map((each) => each.id)).toEqual(['pdf']);
    // Uma nota que vale para todo sistema conta quando as palavras combinam.
    const withPeople = pickNotes(notes, { systemId: 'portal', repositoryIds: [], text: 'A Marina pediu: dona do produto quer o total em negrito.' });
    expect(withPeople.map((each) => each.id)).toContain('people');
  });

  it('fica dentro dos limites, as mais úteis primeiro', () => {
    const many = Array.from({ length: 12 }, (_, index) => note(`n${index}`, `Extrato em PDF: detalhe ${index}.`, { systemId: 'portal', uses: index }));
    const chosen = pickNotes(many, { systemId: 'portal', repositoryIds: [], text: 'Extrato em PDF' }, { max: 3, chars: 10_000 });
    expect(chosen.map((each) => each.id)).toEqual(['n11', 'n10', 'n9']);
    expect(pickNotes(many, { systemId: 'portal', repositoryIds: [], text: 'Extrato em PDF' }, { max: 8, chars: 60 })).toHaveLength(2);
  });
});

/** Um retrato novo com o Azure, a IA e os repositórios disponíveis, e um ambiente para conduzir os fluxos. */
function host(services: Services, start?: Snapshot, options: { timeoutMs?: number } = {}) {
  let snapshot = start ?? toSnapshot(emptyState(), [], new Set(['azure', 'copilot', 'calendar', 'folders']), NOW);
  let sequence = 0;
  const actions = connectedActions({
    read: () => snapshot,
    write: (next) => {
      snapshot = next;
    },
    // Nunca um dos ids do próprio exemplo (nt-1, nt-2…), como no app.
    context: () => ({ now: NOW.toISOString(), newId: (prefix) => `${prefix}-new-${++sequence}` }),
    services,
    progressEveryMs: 0,
    prevalidationTimeoutMs: options.timeoutMs,
  });
  return { actions, get: () => snapshot, set: (next: Snapshot) => (snapshot = next) };
}

const fakes = (extra: Partial<Parameters<typeof createFakeServices>[0]> = {}): Services =>
  createFakeServices({ delayMs: 0, projects: () => PROJECTS, notCloned: ['portal-conciliacao'], ...extra });

describe('"Conectar"', () => {
  it('pede a organização quando não há nenhuma, e passa pelo login e pelos projetos quando há', async () => {
    const app = host(fakes());
    await app.actions.connect('azure');
    expect(app.get().connections.find((connection) => connection.id === 'azure')).toMatchObject({ status: 'attention', problem: { kind: 'org-missing' } });

    await app.actions.connect('azure', { org: 'empresa' });
    const azure = app.get().connections.find((connection) => connection.id === 'azure');
    expect(azure).toMatchObject({ status: 'connecting', account: 'voce@empresa.com.br', method: 'az' });
    expect(azure?.step).toMatchObject({ kind: 'choose-projects' });
    // O que a pessoa digitou é dela; o que o botão encontrou é do botão.
    expect(app.get().variables.find((variable) => variable.name === 'AZURE_DEVOPS_ORG')).toMatchObject({ value: 'https://dev.azure.com/empresa', source: 'you' });
    expect(app.get().variables.find((variable) => variable.name === 'AZURE_TENANT_ID')).toMatchObject({ source: 'connect' });

    await app.actions.connect('azure', { projects: ['Pagamentos MM'] });
    const after = app.get();
    expect(after.connections.find((connection) => connection.id === 'azure')).toMatchObject({ status: 'connected', detail: 'dev.azure.com/empresa' });
    expect(after.systems).toHaveLength(1);
    expect(after.systems[0]).toMatchObject({ name: 'Pagamentos MM', aiAllowed: false, cards: { azureProject: 'Pagamentos MM', board: 'Pagamentos MM' } });
    // Os repositórios foram procurados no computador: todos, menos o que não está clonado.
    const repositories = after.repositories.filter((repository) => after.systems[0]!.repositoryIds.includes(repository.id));
    expect(repositories.map((repository) => [repository.name, Boolean(repository.localPath)])).toEqual([
      ['portal-api', true],
      ['portal-web', true],
      ['portal-conciliacao', false],
      ['portal-documentos', true],
    ]);
    expect(after.connections.find((connection) => connection.id === 'folders')).toMatchObject({ status: 'connected' });
    expect(variableValue(after.variables, 'PASTA_REPOSITORIOS')).toBe('D:\\projetos');

    // Conectar de novo deixa o sistema como a pessoa o configurou.
    app.set(connected.setVariables(app.get(), {}, 'you'));
    await app.actions.connect('azure');
    expect(app.get().connections.find((connection) => connection.id === 'azure')?.step).toMatchObject({
      kind: 'choose-projects',
      projects: expect.arrayContaining([expect.objectContaining({ name: 'Pagamentos MM', chosen: true })]),
    });
  });

  it('pergunta quais repositórios de cada projeto usar e deixa os outros de fora', async () => {
    const app = host(fakes());
    await app.actions.connect('azure', { org: 'empresa' });
    const step = app.get().connections.find((connection) => connection.id === 'azure')?.step;
    expect(step?.kind === 'choose-projects' && step.projects.find((project) => project.name === 'Pagamentos MM')?.repositories).toEqual([
      'portal-api',
      'portal-conciliacao',
      'portal-documentos',
      'portal-web',
    ]);

    await app.actions.connect('azure', { projects: ['Pagamentos MM'], repositories: { 'Pagamentos MM': ['portal-api', 'portal-web'] } });
    const after = app.get();
    const used = after.repositories.filter((repository) => after.systems[0]!.repositoryIds.includes(repository.id)).map((repository) => repository.name);
    expect(used).toEqual(['portal-api', 'portal-web']);
    // Os outros ficam conhecidos, para serem marcados depois em Sistemas, mas não são clonados.
    expect(after.repositories.map((repository) => repository.name)).toEqual(expect.arrayContaining(['portal-conciliacao', 'portal-documentos']));
    expect(await app.actions.cloneRepositories()).toEqual({ cloned: [], failed: [] });
  });

  it('o projeto que só guarda cards não vira sistema e passa a guardar os cards dos outros', async () => {
    const app = host(fakes());
    await app.actions.connect('azure', { org: 'empresa' });
    const step = app.get().connections.find((connection) => connection.id === 'azure')?.step;
    expect(step?.kind === 'choose-projects' && step.projects.find((project) => project.name === 'Gestão de Demandas')?.boards).toBe(true);

    await app.actions.connect('azure', { projects: ['Pagamentos MM', 'Gestão de Demandas'], cardsProject: 'Gestão de Demandas' });
    const after = app.get();
    expect(after.settings.cardsProject).toBe('Gestão de Demandas');
    expect(after.systems.map((system) => system.name)).toEqual(['Pagamentos MM']);
    // O time de mesmo nome no projeto dos cards.
    expect(after.systems[0]!.cards).toEqual({ azureProject: 'Gestão de Demandas', board: 'Pagamentos' });
    expect(after.repositories.some((repository) => repository.azureProject === 'Gestão de Demandas')).toBe(false);

    // Conectar de novo lembra a escolha, e o projeto dos cards não aparece como "já em uso".
    app.set(connected.setVariables(app.get(), {}, 'you'));
    await app.actions.connect('azure');
    const again = app.get().connections.find((connection) => connection.id === 'azure')?.step;
    expect(again).toMatchObject({ kind: 'choose-projects', cardsProject: 'Gestão de Demandas' });
    expect(again?.kind === 'choose-projects' && again.projects.find((project) => project.name === 'Gestão de Demandas')?.chosen).toBe(false);
  });

  it('clona os repositórios que faltam e já os liga ao sistema', async () => {
    const app = host(fakes());
    await app.actions.connect('azure', { org: 'empresa' });
    await app.actions.connect('azure', { projects: ['Pagamentos MM'] });
    const result = await app.actions.cloneRepositories();
    expect(result).toEqual({ cloned: ['portal-conciliacao'], failed: [] });
    const clone = app.get().repositories.find((repository) => repository.name === 'portal-conciliacao');
    expect(clone?.localPath).toBe('D:\\projetos\\pagamentos-mm\\portal-conciliacao');
    // Clonar de novo não faz nada: já está no computador.
    expect(await app.actions.cloneRepositories()).toEqual({ cloned: [], failed: [] });
  });

  it('sem o Git, tenta uma vez só e diz que todos ficaram por isso', async () => {
    const services = fakes({ notCloned: ['portal-conciliacao', 'portal-web'], fail: { clone: 'git-missing' } });
    const tried = vi.spyOn(services.repos!, 'clone');
    const app = host(services);
    await app.actions.connect('azure', { org: 'empresa' });
    await app.actions.connect('azure', { projects: ['Pagamentos MM'] });
    const result = await app.actions.cloneRepositories();
    expect(tried).toHaveBeenCalledTimes(1);
    expect(result.cloned).toEqual([]);
    expect(result.failed.map((failure) => failure.problem)).toEqual(['git-missing', 'git-missing']);
  });

  it('mostra o login do GitHub, ou um código quando pedem, e diz com clareza o que deu errado', async () => {
    const app = host(createFakeServices({ delayMs: 20, projects: () => PROJECTS }));
    const copilot = () => app.get().connections.find((connection) => connection.id === 'copilot');
    const connecting = app.actions.connect('copilot');
    await until(() => copilot()?.step?.kind === 'waiting-browser');
    await connecting;
    expect(copilot()).toMatchObject({ status: 'connected', account: 'voce-empresa', method: 'github', detail: 'Plano Business' });

    const withCode = app.actions.connect('copilot', { deviceCode: true });
    await until(() => copilot()?.step?.kind === 'device-code');
    expect(copilot()?.step).toMatchObject({ code: 'B7F4-29QK' });
    await withCode;
    expect(copilot()).toMatchObject({ status: 'connected', method: 'device' });

    const blocked = host(fakes({ fail: { ai: 'copilot-policy' } }));
    await blocked.actions.connect('copilot');
    expect(blocked.get().connections.find((connection) => connection.id === 'copilot')).toMatchObject({ status: 'attention', problem: { kind: 'copilot-policy' } });
  });

  it('a conta do GitHub escolhida no cartão: o GitHub da empresa precisa do endereço, e a EMU entra pelo login da Microsoft', async () => {
    const app = host(fakes());
    const copilot = () => app.get().connections.find((connection) => connection.id === 'copilot');
    await app.actions.connect('copilot', { githubLogin: 'ghe', githubHost: '' });
    expect(copilot()).toMatchObject({ status: 'attention', problem: { kind: 'github-host-missing' } });
    await app.actions.connect('copilot', { githubLogin: 'ghe', githubHost: 'https://empresa.ghe.com' });
    expect(variableValue(app.get().variables, 'GITHUB_ENTRADA')).toBe('ghe');
    expect(variableValue(app.get().variables, 'GITHUB_HOST')).toBe('https://empresa.ghe.com');
    await app.actions.connect('copilot', { githubLogin: 'entra' });
    expect(variableValue(app.get().variables, 'GITHUB_ENTRADA')).toBe('entra');
    expect(copilot()?.status).toBe('connected');
  });

  it('conecta a AWS (que não é IA) com a região e o perfil digitados, e diz o que a AWS recusou', async () => {
    const app = host(fakes());
    const aws = () => app.get().connections.find((connection) => connection.id === 'bedrock');
    await app.actions.connect('bedrock', { region: 'SA-EAST-1', profile: 'empresa-dev' });
    expect(aws()).toMatchObject({ status: 'connected', method: 'aws-profile', detail: 'us-east-1' });
    expect(variableValue(app.get().variables, 'AWS_REGION')).toBe('sa-east-1');
    expect(variableValue(app.get().variables, 'AWS_PROFILE')).toBe('empresa-dev');
    // Um campo apagado volta ao padrão.
    await app.actions.connect('bedrock', { profile: '' });
    expect(variableValue(app.get().variables, 'AWS_PROFILE')).toBeUndefined();
    // Testar a AWS não gasta crédito de IA nenhum: só pergunta quem é a conta.
    const before = app.get().aiUsage.used;
    await app.actions.testConnection('bedrock');
    expect(aws()).toMatchObject({ status: 'connected' });
    expect(app.get().aiUsage.used).toBe(before);

    const refused = host(fakes({ fail: { bedrock: 'aws-credentials' } }));
    await refused.actions.connect('bedrock');
    expect(refused.get().connections.find((connection) => connection.id === 'bedrock')).toMatchObject({ status: 'attention', problem: { kind: 'aws-credentials' } });
  });

  it('com só a AWS conectada, a IA não trabalha: ela é sempre o Copilot', async () => {
    const services = fakes();
    const copilot = vi.spyOn(services.ai!, 'prevalidate');
    const start = buildSampleSnapshot(NOW);
    const onlyAws = {
      ...start,
      connections: start.connections.map((connection) =>
        connection.id === 'copilot' ? { ...connection, status: 'disconnected' as const } : connection.id === 'bedrock' ? { ...connection, status: 'connected' as const } : connection,
      ),
    };
    const features = featuresOf(onlyAws.connections);
    expect(features.ai).toBe(false);
    expect(features.prevalidate).toBe(false);
    const app = host(services, { ...onlyAws, features });
    await app.actions.prevalidateTask('t-4533').catch(() => undefined);
    expect(copilot).not.toHaveBeenCalled();
  });

  it('conecta o calendário do Microsoft 365 com o app da TI, lê as reuniões e as esquece ao desconectar', async () => {
    // O calendário de mentira monta as reuniões em volta da hora de agora, e o app as procura no dia do
    // teste (NOW). Sem isto, o teste só passava nos dias perto de 25/11/2026.
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    onTestFinished(() => void vi.useRealTimers());
    const app = host(fakes());
    const calendar = () => app.get().connections.find((connection) => connection.id === 'calendar');
    await app.actions.connect('calendar');
    expect(calendar()).toMatchObject({ status: 'attention', problem: { kind: 'm365-app-id-missing' } });
    await app.actions.connect('calendar', { clientId: 'o app da TI' });
    expect(calendar()).toMatchObject({ status: 'attention', problem: { kind: 'm365-app-id-missing' } });

    await app.actions.connect('calendar', { clientId: ' 7C1D2E3F-4A5B-4C6D-8E9F-0A1B2C3D4E5F ' });
    expect(calendar()).toMatchObject({ status: 'connected', account: 'voce@empresa.com.br', method: 'm365' });
    expect(app.get().variables.find((variable) => variable.name === 'M365_CLIENT_ID')).toMatchObject({ value: '7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f', source: 'you' });
    expect(app.get().meetings?.items.map((meeting) => meeting.subject)).toContain('Refinamento do backlog');
    // A conexão com o calendário fica guardada; as reuniões, nunca.
    const kept = toPersisted(app.get());
    expect(kept.connections).toContainEqual(expect.objectContaining({ id: 'calendar', connected: true, method: 'm365' }));
    expect(JSON.stringify(kept)).not.toContain('Refinamento');

    await app.actions.disconnect('calendar');
    expect(calendar()).toMatchObject({ status: 'disconnected' });
    expect(app.get().meetings).toBeUndefined();
  });

  it('pede um login novo quando o calendário deixa de aceitar o antigo, e mantém o que já tinha lido', async () => {
    const services = fakes();
    let refuse = false;
    const app = host({
      ...services,
      calendar: {
        ...services.calendar!,
        meetings: async (input) => {
          if (refuse) throw new ConnectError('m365-login-again', '401');
          return services.calendar!.meetings(input);
        },
      },
    });
    await app.actions.connect('calendar', { clientId: '7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f' });
    const read = app.get().meetings;
    refuse = true;
    await app.actions.refreshMeetings();
    expect(app.get().connections.find((connection) => connection.id === 'calendar')).toMatchObject({ status: 'attention', problem: { kind: 'm365-login-again' } });
    expect(app.get().meetings).toBe(read);
    // Enquanto precisa da pessoa, nada mais é pedido à Microsoft.
    await app.actions.refreshMeetings();
    expect(app.get().meetings).toBe(read);
  });

  it('interrompe um login quando pedem, e não deixa nada pela metade', async () => {
    const app = host(createFakeServices({ delayMs: 200, projects: () => PROJECTS }));
    const connecting = app.actions.connect('azure', { org: 'empresa' });
    await until(() => app.get().connections.find((connection) => connection.id === 'azure')?.step?.kind === 'waiting-login');
    await app.actions.disconnect('azure');
    await connecting;
    expect(app.get().connections.find((connection) => connection.id === 'azure')).toMatchObject({ status: 'disconnected' });
    expect(app.get().systems).toEqual([]);
  });
});

describe('a pré-validação e o Cérebro', () => {
  const sample = (): Snapshot => buildSampleSnapshot(NOW);

  it('lê só o que a pessoa permitiu, e diz por quê quando não pode', async () => {
    const start = sample();
    const blocked = { ...start, systems: start.systems.map((system) => ({ ...system, aiAllowed: false })) };
    const app = host(fakes(), blocked);
    await app.actions.prevalidateTask('t-4533');
    expect(app.get().tasks.find((task) => task.id === 't-4533')?.prevalidation).toMatchObject({ status: 'failed', problem: 'not-allowed' });
  });

  it('põe a resposta na tarefa, com as notas que usou e o que custou', async () => {
    const app = host(fakes(), sample());
    const usedBefore = app.get().aiUsage.used;
    await app.actions.prevalidateTask('t-4533');
    expect(app.get().tasks.find((task) => task.id === 't-4533')?.prevalidation?.status).toBe('running');
    await until(() => app.get().tasks.find((task) => task.id === 't-4533')?.prevalidation?.status === 'done');

    const run = app.get().tasks.find((task) => task.id === 't-4533')!.prevalidation!;
    expect(run.findings.map((finding) => finding.section)).toEqual(expect.arrayContaining(['where', 'changes', 'questions', 'risks']));
    expect(run.codeRead.map((code) => code.repository)).toEqual(['portal-api', 'portal-web', 'portal-conciliacao']);
    // A nota sobre o arquivo de retorno noturno combina com "pagamento recusado"; a de outro sistema não vai.
    expect(run.usedNoteIds).toContain('nt-4');
    expect(run.usedNoteIds).not.toContain('nt-1');
    expect(app.get().brain.find((note) => note.id === 'nt-4')?.uses).toBe(2);
    expect(app.get().aiUsage.used).toBe(usedBefore + Math.ceil(run.credits!));
    expect(app.get().tasks.find((task) => task.id === 't-4533')?.history[0]?.text).toBe('A IA pré-validou a tarefa.');
  });

  it('não paga duas vezes: com o mesmo card e o mesmo código, a leitura anterior continua valendo', async () => {
    const base = fakes();
    let code = 'abc123';
    let paid = 0;
    const services: Services = {
      ...base,
      repos: { ...base.repos!, codeVersion: async () => code },
      ai: { ...base.ai!, prevalidate: (...args) => (paid++, base.ai!.prevalidate(...args)) },
    };
    const app = host(services, sample());
    const run = () => app.get().tasks.find((task) => task.id === 't-4533')!.prevalidation!;
    await app.actions.prevalidateTask('t-4533');
    await until(() => run().status === 'done');
    const first = run();
    const usedBefore = app.get().aiUsage.used;
    expect(first.key).toBeTruthy();

    // Nada mudou: a mesma resposta volta, sem chamar a IA nem gastar.
    await app.actions.prevalidateTask('t-4533');
    await until(() => run().status === 'done');
    expect(paid).toBe(1);
    expect(run()).toMatchObject({ runId: first.runId, findings: first.findings, keptAt: expect.any(String) });
    expect(app.get().aiUsage.used).toBe(usedBefore);
    expect(app.get().tasks.find((task) => task.id === 't-4533')?.history[0]?.text).toMatch(/Nada mudou no card nem no código/);

    // O código mudou: a IA lê de novo.
    code = 'def456';
    await app.actions.prevalidateTask('t-4533');
    await until(() => run().status === 'done' && run().runId !== first.runId);
    expect(paid).toBe(2);
  });

  it('transforma uma correção em nota, e a próxima pré-validação a leva junto', async () => {
    const app = host(fakes(), sample());
    await app.actions.prevalidateTask('t-4533');
    await until(() => app.get().tasks.find((task) => task.id === 't-4533')?.prevalidation?.status === 'done');
    const where = app.get().tasks.find((task) => task.id === 't-4533')!.prevalidation!.findings.find((finding) => finding.section === 'where')!;

    await app.actions.judgeFinding('t-4533', where.id, { kind: 'wrong', correction: 'O aviso de recusa sai do portal-conciliacao, no job noturno.' });
    const note = app.get().brain[0]!;
    expect(note).toMatchObject({
      text: 'O aviso de recusa sai do portal-conciliacao, no job noturno.',
      systemId: 'portal',
      repositoryIds: ['portal-api'],
      kind: 'where',
      source: { kind: 'correction', taskId: 't-4533', findingId: where.id, said: where.text },
      trust: 'high',
      status: 'active',
    });
    expect(app.get().tasks.find((task) => task.id === 't-4533')!.prevalidation!.findings.find((finding) => finding.id === where.id)).toMatchObject({
      verdict: { kind: 'wrong' },
      noteId: note.id,
    });

    await app.actions.prevalidateTask('t-4533');
    await until(() => app.get().tasks.find((task) => task.id === 't-4533')?.prevalidation?.status === 'done');
    expect(app.get().tasks.find((task) => task.id === 't-4533')!.prevalidation!.usedNoteIds).toContain(note.id);

    // Retirar uma correção esquece a nota.
    const again = app.get().tasks.find((task) => task.id === 't-4533')!.prevalidation!.findings.find((finding) => finding.section === 'questions')!;
    await app.actions.judgeFinding('t-4533', again.id, { kind: 'answered', answer: 'Só para quem tem agendamento.' });
    const answer = app.get().brain[0]!;
    expect(answer).toMatchObject({ text: 'Só para quem tem agendamento.', kind: 'how-it-works', source: { kind: 'answer' } });
    await app.actions.judgeFinding('t-4533', again.id, null);
    expect(app.get().brain.some((each) => each.id === answer.id)).toBe(false);
  });

  it('pode ser cancelada, desiste quando demora demais e avisa quando o pedido mudou nesse meio-tempo', async () => {
    const slow = host(createFakeServices({ delayMs: 40, projects: () => PROJECTS }), sample());
    await slow.actions.prevalidateTask('t-4533');
    await slow.actions.cancelPrevalidation('t-4533');
    await until(() => slow.get().tasks.find((task) => task.id === 't-4533')?.prevalidation?.status === 'cancelled');

    const hangs: AiService = { ...createFakeServices({ delayMs: 0, projects: () => PROJECTS }).ai!, prevalidate: (_input, _progress, signal) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))) };
    const late = host({ ...fakes(), ai: hangs }, sample(), { timeoutMs: 30 });
    await late.actions.prevalidateTask('t-4533');
    await until(() => late.get().tasks.find((task) => task.id === 't-4533')?.prevalidation?.status === 'failed');
    expect(late.get().tasks.find((task) => task.id === 't-4533')?.prevalidation?.problem).toBe('timeout');

    const changing = host(createFakeServices({ delayMs: 20, projects: () => PROJECTS }), sample());
    await changing.actions.prevalidateTask('t-4533');
    changing.set({ ...changing.get(), tasks: changing.get().tasks.map((task) => (task.id === 't-4533' ? { ...task, summary: 'Outra coisa.' } : task)) });
    await until(() => changing.get().tasks.find((task) => task.id === 't-4533')?.prevalidation?.status === 'stale');

    const closing = host(createFakeServices({ delayMs: 40, projects: () => PROJECTS }), sample());
    await closing.actions.prevalidateTask('t-4533');
    closing.actions.dispose();
    await until(() => closing.get().tasks.find((task) => task.id === 't-4533')?.prevalidation?.status === 'interrupted');
  });

  it('abre sem nada rodando: uma pré-validação cortada pelo fechamento do app aparece como interrompida', async () => {
    const running = { ...toPersisted(sample()) };
    running.tasks = running.tasks.map((task) =>
      task.id === 't-4533' ? { ...task, prevalidation: { runId: 'pv-x', status: 'running', startedAt: NOW.toISOString(), findings: [], usedNoteIds: [], codeRead: [] } } : task,
    );
    const engine = await createEngine({ store: createMemoryStore(running), now: () => NOW });
    expect(engine.getSnapshot().tasks.find((task) => task.id === 't-4533')?.prevalidation?.status).toBe('interrupted');
  });

  it('transforma uma falha da IA em palavras simples', async () => {
    const policy: AiService = {
      ...createFakeServices({ delayMs: 0, projects: () => PROJECTS }).ai!,
      prevalidate: async () => {
        throw new ConnectError('copilot-policy');
      },
    };
    const app = host({ ...fakes(), ai: policy }, sample());
    await app.actions.prevalidateTask('t-4533');
    await until(() => app.get().tasks.find((task) => task.id === 't-4533')?.prevalidation?.status === 'failed');
    expect(app.get().tasks.find((task) => task.id === 't-4533')?.prevalidation?.problem).toBe('policy');
  });

  it('conta o que a IA gastou antes de parar no teto', async () => {
    const ceiling: AiService = {
      ...createFakeServices({ delayMs: 0, projects: () => PROJECTS }).ai!,
      prevalidate: async () => {
        throw new PrevalidationError('over-limit', undefined, 50.4);
      },
    };
    const app = host({ ...fakes(), ai: ceiling }, sample());
    const before = app.get().aiUsage.used;
    await app.actions.prevalidateTask('t-4533');
    await until(() => app.get().tasks.find((task) => task.id === 't-4533')?.prevalidation?.status === 'failed');
    expect(app.get().tasks.find((task) => task.id === 't-4533')?.prevalidation?.problem).toBe('over-limit');
    expect(app.get().aiUsage.used).toBe(before + 51);
  });
});
