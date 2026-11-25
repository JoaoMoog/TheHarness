import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/api';
import type { BrainNote } from '@shared/domain';
import { connectedActions } from '@shared/engine/connected';
import { createEngine } from '@shared/engine/engine';
import { createMemoryStore } from '@shared/engine/memory';
import { emptyState, migrate, toPersisted, toSnapshot } from '@shared/engine/persisted';
import { ConnectError, PrevalidationError } from '@shared/engine/services';
import type { AiService, Services } from '@shared/engine/services';
import { organizationOf, repositoryKey, sameRepository } from '@shared/rules/azure-urls';
import { pickNotes } from '@shared/rules/brain';
import { checkVariable, exportVariables, importVariables, variableValue, variablesOf } from '@shared/rules/variables';
import { createFakeServices } from '@shared/sample/fake-services';
import { buildSampleSnapshot } from '@shared/sample/snapshot';
import * as connected from '@shared/state/connected';

const NOW = new Date(2026, 10, 25, 9, 30);
const PROJECTS = buildSampleSnapshot(NOW).azureProjects;
const until = async (check: () => boolean, ms = 2000): Promise<void> => {
  const giveUpAt = Date.now() + ms;
  while (!check()) {
    if (Date.now() > giveUpAt) throw new Error('waited too long');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
};

describe('the values in Ajustes › Administração', () => {
  it('takes the organization however it is written, and refuses what is not an address', () => {
    for (const given of ['empresa', 'https://dev.azure.com/empresa', 'dev.azure.com/Empresa/', 'https://empresa.visualstudio.com', 'https://dev.azure.com/empresa/Projeto/_git/repo']) {
      expect(checkVariable('AZURE_DEVOPS_ORG', given)).toEqual({ value: 'https://dev.azure.com/empresa' });
    }
    expect(checkVariable('AZURE_DEVOPS_ORG', 'http://example.com/empresa')).toEqual({ problem: 'not-an-address' });
    expect(checkVariable('AZURE_DEVOPS_ORG', 'http://127.0.0.1:4100/empresa')).toEqual({ value: 'http://127.0.0.1:4100/empresa' });
    expect(checkVariable('AZURE_TENANT_ID', 'A1B2C3D4-0000-4000-8000-00000000C0DE')).toEqual({ value: 'a1b2c3d4-0000-4000-8000-00000000c0de' });
    expect(checkVariable('AZURE_TENANT_ID', 'banco')).toEqual({ problem: 'not-an-id' });
    expect(checkVariable('COPILOT_LIMITE_CREDITOS', '0')).toEqual({ problem: 'not-a-number' });
    // The AI engine refuses a ceiling under 30 credits.
    expect(checkVariable('COPILOT_LIMITE_CREDITOS', '29')).toEqual({ problem: 'not-a-number' });
    expect(checkVariable('COPILOT_LIMITE_CREDITOS', '30')).toEqual({ value: '30' });
    expect(checkVariable('AZURE_DEVOPS_PAT', 'abc')).toEqual({ problem: 'secret' });
    expect(checkVariable('QUALQUER_COISA', 'x')).toEqual({ problem: 'unknown' });
  });

  it('copies only what was given and is not secret, and pastes only what it knows', () => {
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

  it('never keeps a secret in the data file, even one written there by hand', () => {
    const snapshot = connected.setSecretPresence(toSnapshot(emptyState()), 'AZURE_DEVOPS_PAT', true);
    const kept = toPersisted(snapshot);
    expect(JSON.stringify(kept)).not.toContain('AZURE_DEVOPS_PAT');
    const sneaked = migrate({ ...kept, variables: { AZURE_DEVOPS_PAT: { value: 'segredo', source: 'you' } } });
    expect(sneaked.variables).toEqual({});
  });
});

describe('recognizing a clone on this computer', () => {
  it('reads every way the same repository is written', () => {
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
    // The short form, where the repository has the project's name.
    expect(sameRepository('https://dev.azure.com/empresa/_git/Approver', 'https://dev.azure.com/empresa/Approver/_git/Approver')).toBe(true);
    expect(repositoryKey('https://github.com/empresa/portal-api')).toBeNull();
    expect(organizationOf(same[3]!)).toBe('https://dev.azure.com/empresa');
  });
});

describe('what goes with a request to the AI', () => {
  const note = (id: string, text: string, extra: Partial<BrainNote> = {}): BrainNote => ({
    id,
    text,
    repositoryIds: [],
    paths: [],
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    uses: 0,
    ...extra,
  });

  it("takes the notes about the same system and the same words, never another system's", () => {
    const notes = [
      note('pdf', 'O PDF do extrato é gerado no portal-api, pasta Reports.', { systemId: 'portal', repositoryIds: ['portal-api'] }),
      note('people', 'Marina é a dona do produto no Portal.'),
      note('other', 'O PDF do Approver é gerado no approver-web.', { systemId: 'approver' }),
      note('unrelated', 'O café fica no terceiro andar.'),
    ];
    const chosen = pickNotes(notes, { systemId: 'portal', repositoryIds: ['portal-api'], text: 'No extrato em PDF, o total precisa vir em negrito.' });
    expect(chosen.map((each) => each.id)).toEqual(['pdf']);
    // A note for every system counts when its words match.
    const withPeople = pickNotes(notes, { systemId: 'portal', repositoryIds: [], text: 'A Marina pediu: dona do produto quer o total em negrito.' });
    expect(withPeople.map((each) => each.id)).toContain('people');
  });

  it('keeps within the limits, the most useful first', () => {
    const many = Array.from({ length: 12 }, (_, index) => note(`n${index}`, `Extrato em PDF: detalhe ${index}.`, { systemId: 'portal', uses: index }));
    const chosen = pickNotes(many, { systemId: 'portal', repositoryIds: [], text: 'Extrato em PDF' }, { max: 3, chars: 10_000 });
    expect(chosen.map((each) => each.id)).toEqual(['n11', 'n10', 'n9']);
    expect(pickNotes(many, { systemId: 'portal', repositoryIds: [], text: 'Extrato em PDF' }, { max: 8, chars: 60 })).toHaveLength(2);
  });
});

/** A fresh picture with Azure, the AI and the repositories available, and a host to drive the flows. */
function host(services: Services, start?: Snapshot, options: { timeoutMs?: number } = {}) {
  let snapshot = start ?? toSnapshot(emptyState(), [], new Set(['azure', 'copilot', 'folders']), NOW);
  let sequence = 0;
  const actions = connectedActions({
    read: () => snapshot,
    write: (next) => {
      snapshot = next;
    },
    context: () => ({ now: NOW.toISOString(), newId: (prefix) => `${prefix}-${++sequence}` }),
    services,
    progressEveryMs: 0,
    prevalidationTimeoutMs: options.timeoutMs,
  });
  return { actions, get: () => snapshot, set: (next: Snapshot) => (snapshot = next) };
}

const fakes = (extra: Partial<Parameters<typeof createFakeServices>[0]> = {}): Services =>
  createFakeServices({ delayMs: 0, projects: () => PROJECTS, notCloned: ['portal-conciliacao'], ...extra });

describe('"Conectar"', () => {
  it('asks for the organization when there is none, and goes through sign-in and projects when there is', async () => {
    const app = host(fakes());
    await app.actions.connect('azure');
    expect(app.get().connections.find((connection) => connection.id === 'azure')).toMatchObject({ status: 'attention', problem: { kind: 'org-missing' } });

    await app.actions.connect('azure', { org: 'empresa' });
    const azure = app.get().connections.find((connection) => connection.id === 'azure');
    expect(azure).toMatchObject({ status: 'connecting', account: 'voce@empresa.com.br', method: 'az' });
    expect(azure?.step).toMatchObject({ kind: 'choose-projects' });
    // What the person typed is theirs; what the button found is the button's.
    expect(app.get().variables.find((variable) => variable.name === 'AZURE_DEVOPS_ORG')).toMatchObject({ value: 'https://dev.azure.com/empresa', source: 'you' });
    expect(app.get().variables.find((variable) => variable.name === 'AZURE_TENANT_ID')).toMatchObject({ source: 'connect' });

    await app.actions.connect('azure', { projects: ['Pagamentos MM'] });
    const after = app.get();
    expect(after.connections.find((connection) => connection.id === 'azure')).toMatchObject({ status: 'connected', detail: 'dev.azure.com/empresa' });
    expect(after.systems).toHaveLength(1);
    expect(after.systems[0]).toMatchObject({ name: 'Pagamentos MM', aiAllowed: false, cards: { azureProject: 'Pagamentos MM', board: 'Pagamentos MM' } });
    // The repositories were looked for on the computer: all but the one that is not cloned.
    const repositories = after.repositories.filter((repository) => after.systems[0]!.repositoryIds.includes(repository.id));
    expect(repositories.map((repository) => [repository.name, Boolean(repository.localPath)])).toEqual([
      ['portal-api', true],
      ['portal-web', true],
      ['portal-conciliacao', false],
      ['portal-documentos', true],
    ]);
    expect(after.connections.find((connection) => connection.id === 'folders')).toMatchObject({ status: 'connected' });
    expect(variableValue(after.variables, 'PASTA_REPOSITORIOS')).toBe('D:\\projetos');

    // Connecting again leaves the system as the person set it up.
    app.set(connected.setVariables(app.get(), {}, 'you'));
    await app.actions.connect('azure');
    expect(app.get().connections.find((connection) => connection.id === 'azure')?.step).toMatchObject({
      kind: 'choose-projects',
      projects: expect.arrayContaining([{ name: 'Pagamentos MM', chosen: true }]),
    });
  });

  it("shows GitHub's sign-in, or a code when asked for one, and says plainly what went wrong", async () => {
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

  it('stops a sign-in when asked, and leaves nothing half done', async () => {
    const app = host(createFakeServices({ delayMs: 200, projects: () => PROJECTS }));
    const connecting = app.actions.connect('azure', { org: 'empresa' });
    await until(() => app.get().connections.find((connection) => connection.id === 'azure')?.step?.kind === 'waiting-login');
    await app.actions.disconnect('azure');
    await connecting;
    expect(app.get().connections.find((connection) => connection.id === 'azure')).toMatchObject({ status: 'disconnected' });
    expect(app.get().systems).toEqual([]);
  });
});

describe('the organizer', () => {
  const sample = (): Snapshot => buildSampleSnapshot(NOW);
  const withRequest = (text: string, from?: string): Snapshot => {
    const start = sample();
    return { ...start, inbox: [{ id: 'in-9', text, from, source: 'teams', receivedAt: NOW.toISOString() }, ...start.inbox] };
  };

  it('drafts the task from what the AI read, and counts what it cost', async () => {
    const app = host(fakes(), withRequest('O PDF do extrato precisa mostrar a data de emissão no rodapé.', 'Paula Reis'));
    const before = app.get().aiUsage.used;
    await app.actions.organizeInboxItem('in-9');
    expect(app.get().inbox.find((item) => item.id === 'in-9')?.suggestion).toMatchObject({
      title: 'O PDF do extrato precisa mostrar a data de emissão no rodapé',
      acceptance: ['O pedido funciona como descrito.', 'O que já existia continua funcionando.'],
    });
    expect(app.get().aiUsage.used).toBe(before + 1);
  });

  it('asked with a click, there is always a draft: from the rules when the AI thinks it is not a request', async () => {
    const app = host(fakes(), withRequest('Obrigado!', 'Paula Reis'));
    await app.actions.organizeInboxItem('in-9');
    expect(app.get().inbox.find((item) => item.id === 'in-9')?.suggestion).toMatchObject({ title: 'Obrigado', summary: 'Obrigado!', acceptance: [] });
  });

  it('when the AI cannot answer, the draft comes from the rules, and a problem of the connection shows on it', async () => {
    const app = host(fakes({ fail: { ai: 'copilot-policy' } }), withRequest('É urgente: o PDF sai sem o total.', 'Paula Reis'));
    await app.actions.organizeInboxItem('in-9');
    expect(app.get().inbox.find((item) => item.id === 'in-9')?.suggestion).toMatchObject({ title: 'É urgente: o PDF sai sem o total', priority: 1 });
    expect(app.get().connections.find((connection) => connection.id === 'copilot')).toMatchObject({ status: 'attention', problem: { kind: 'copilot-policy' } });

    // Without a network nothing is wrong with the connection itself: only the draft comes from the rules.
    const offline = host(fakes({ fail: { ai: 'offline' } }), withRequest('O PDF sai sem o total.'));
    const before = offline.get().connections.find((connection) => connection.id === 'copilot');
    await offline.actions.organizeInboxItem('in-9');
    expect(offline.get().inbox.find((item) => item.id === 'in-9')?.suggestion?.title).toBe('O PDF sai sem o total');
    expect(offline.get().connections.find((connection) => connection.id === 'copilot')).toEqual(before);
  });
});

describe('the pre-validation and the second brain', () => {
  const sample = (): Snapshot => buildSampleSnapshot(NOW);

  it('reads only what the person allowed, and says why when it cannot', async () => {
    const start = sample();
    const blocked = { ...start, systems: start.systems.map((system) => ({ ...system, aiAllowed: false })) };
    const app = host(fakes(), blocked);
    await app.actions.prevalidateTask('t-4533');
    expect(app.get().tasks.find((task) => task.id === 't-4533')?.prevalidation).toMatchObject({ status: 'failed', problem: 'not-allowed' });
  });

  it('puts the answer on the task, with the notes it used and what it cost', async () => {
    const app = host(fakes(), sample());
    const usedBefore = app.get().aiUsage.used;
    await app.actions.prevalidateTask('t-4533');
    expect(app.get().tasks.find((task) => task.id === 't-4533')?.prevalidation?.status).toBe('running');
    await until(() => app.get().tasks.find((task) => task.id === 't-4533')?.prevalidation?.status === 'done');

    const run = app.get().tasks.find((task) => task.id === 't-4533')!.prevalidation!;
    expect(run.findings.map((finding) => finding.section)).toEqual(expect.arrayContaining(['where', 'changes', 'questions', 'risks']));
    expect(run.codeRead.map((code) => code.repository)).toEqual(['portal-api', 'portal-web', 'portal-conciliacao']);
    // The note about the nightly return file matches "pagamento recusado"; the one about another system does not go.
    expect(run.usedNoteIds).toContain('nt-4');
    expect(run.usedNoteIds).not.toContain('nt-1');
    expect(app.get().brain.find((note) => note.id === 'nt-4')?.uses).toBe(2);
    expect(app.get().aiUsage.used).toBe(usedBefore + Math.ceil(run.credits!));
    expect(app.get().tasks.find((task) => task.id === 't-4533')?.history[0]?.text).toBe('A IA pré-validou a tarefa.');
  });

  it('turns a correction into a note, and the next pre-validation takes it along', async () => {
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
      from: { taskId: 't-4533', findingId: where.id, said: where.text },
    });
    expect(app.get().tasks.find((task) => task.id === 't-4533')!.prevalidation!.findings.find((finding) => finding.id === where.id)).toMatchObject({
      verdict: { kind: 'wrong' },
      noteId: note.id,
    });

    await app.actions.prevalidateTask('t-4533');
    await until(() => app.get().tasks.find((task) => task.id === 't-4533')?.prevalidation?.status === 'done');
    expect(app.get().tasks.find((task) => task.id === 't-4533')!.prevalidation!.usedNoteIds).toContain(note.id);

    // Taking a correction back forgets the note.
    const again = app.get().tasks.find((task) => task.id === 't-4533')!.prevalidation!.findings.find((finding) => finding.section === 'questions')!;
    await app.actions.judgeFinding('t-4533', again.id, { kind: 'answered', answer: 'Só para quem tem agendamento.' });
    const answer = app.get().brain[0]!;
    expect(answer.text).toBe('Só para quem tem agendamento.');
    await app.actions.judgeFinding('t-4533', again.id, null);
    expect(app.get().brain.some((each) => each.id === answer.id)).toBe(false);
  });

  it('can be cancelled, gives up when it takes too long, and says when the request changed meanwhile', async () => {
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

  it('opens with nothing running: a pre-validation cut short by closing the app is said to be interrupted', async () => {
    const running = { ...toPersisted(sample()) };
    running.tasks = running.tasks.map((task) =>
      task.id === 't-4533' ? { ...task, prevalidation: { runId: 'pv-x', status: 'running', startedAt: NOW.toISOString(), findings: [], usedNoteIds: [], codeRead: [] } } : task,
    );
    const engine = await createEngine({ store: createMemoryStore(running), now: () => NOW });
    expect(engine.getSnapshot().tasks.find((task) => task.id === 't-4533')?.prevalidation?.status).toBe('interrupted');
  });

  it('turns a failure from the AI into plain words', async () => {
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

  it('counts what the AI spent before it stopped at its ceiling', async () => {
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
