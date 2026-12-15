import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { RepositoryDef, Task } from '@shared/domain/model';
import { createSampleApi } from '@shared/adapters/sample/api';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { LOW_CERTAINTY, agentQuestions, choice, isLow, optionsOf, percent, surelyNotARequest, triageNeedsLook, triageQuestions, yesNo } from '@shared/domain/ai/decisions';
import type { DecisionResult, RequestTriage } from '@shared/domain/ai/decisions';
import { withTriage } from '@shared/application/tasks/teams';
import { reviewShowsOf, splitFindings, widest, withReviewShows } from '@shared/domain/review/review-filter';
import { AGENTS_MD_MAX, agentsMdBranch, agentsMdByRules, cleanAgentsMd } from '@shared/domain/brain/agents-md';
import { readChatRequests } from '@shared/domain/chat/requests';
import { approvalKeyOf, forApproval } from '@shared/domain/control/room';
import { linkSessions, liveSessions, localHostAddress, pendingOf, stateOfStatus } from '@shared/domain/vscode/agents';
import type { VsCodeAgentsReading, VsCodeSession } from '@shared/domain/vscode/agents';

const NOW = new Date('2026-12-15T14:00:00Z');
const AT = NOW.toISOString();

const result = (answers: DecisionResult['answers']): DecisionResult => ({ model: 'copilot-decision-mini', answers, credits: 0 });

describe('perguntas rápidas do Copilot (ideia 1)', () => {
  it('lê sim/não e escolha com a certeza, e abaixo de 75% é amarelo', () => {
    const answers: DecisionResult['answers'] = [
      { kind: 'boolean', name: 'isRequest', probability: 0.2 },
      { kind: 'choice', name: 'cardType', value: 'o2', tied: false, probabilities: [{ value: 'o1', probability: 0.1 }, { value: 'o2', probability: 0.9 }] },
    ];
    expect(yesNo(answers, 'isRequest')).toEqual({ value: false, certainty: 0.8 });
    expect(choice(answers, 'cardType')).toEqual({ value: 'o2', certainty: 0.9 });
    expect(yesNo(answers, 'nada')).toBeNull();
    expect(percent(0.874)).toBe(87);
    expect(isLow(LOW_CERTAINTY - 0.01)).toBe(true);
    expect(isLow(LOW_CERTAINTY)).toBe(false);
    const { options, nameOf } = optionsOf(['Bug', 'User Story']);
    expect(options.every((option) => /^[A-Za-z0-9._:/@-]{1,64}$/.test(option.value))).toBe(true);
    expect(nameOf(options[1]!.value)).toBe('User Story');
  });

  it('a triagem do Teams pergunta tudo de uma vez e devolve os nomes de verdade', () => {
    const systems = [{ id: 'portal', name: 'Portal do Cliente' }, { id: 'erp', name: 'ERP' }];
    const asked = triageQuestions('O boleto quebrou em produção', 'Carlos', ['Bug', 'Feature'], systems);
    expect(asked.input.questions.map((question) => question.name).sort()).toEqual(['cardType', 'isRequest', 'system', 'urgent']);
    // Com um sistema só, não há o que perguntar sobre ele.
    expect(triageQuestions('x', undefined, ['Bug'], [systems[0]!]).input.questions.map((question) => question.name)).not.toContain('system');
    const typeOption = asked.input.questions.find((question) => question.name === 'cardType')!;
    const bug = typeOption.kind === 'choice' ? typeOption.options[0]!.value : '';
    const sys = asked.input.questions.find((question) => question.name === 'system')!;
    const portal = sys.kind === 'choice' ? sys.options[0]!.value : '';
    const triage = asked.read(
      result([
        { kind: 'boolean', name: 'isRequest', probability: 0.97 },
        { kind: 'choice', name: 'cardType', value: bug, tied: false, probabilities: [{ value: bug, probability: 0.91 }] },
        { kind: 'boolean', name: 'urgent', probability: 0.68 },
        { kind: 'choice', name: 'system', value: portal, tied: false, probabilities: [{ value: portal, probability: 0.55 }] },
      ]),
    )!;
    expect(triage.cardType).toEqual({ value: 'Bug', certainty: 0.91 });
    expect(triage.system).toEqual({ value: 'portal', certainty: 0.55 });
    // Urgente com 68%: o Maestro pergunta antes. O sistema incerto só fica amarelo.
    expect(triageNeedsLook(triage)).toBe(true);
    expect(triageNeedsLook({ ...triage, urgent: { value: false, certainty: 0.9 } })).toBe(false);
    expect(surelyNotARequest({ ...triage, isRequest: { value: false, certainty: 0.96 } })).toBe(true);
    expect(surelyNotARequest({ ...triage, isRequest: { value: false, certainty: 0.6 } })).toBe(false);
  });

  it('só o que tem certeza entra no rascunho do card', () => {
    const triage: RequestTriage = { model: 'm', isRequest: { value: true, certainty: 0.97 }, cardType: { value: 'Bug', certainty: 0.91 }, urgent: { value: true, certainty: 0.6 } };
    const draft = withTriage({ title: 'Boleto' } as never, triage) as { cardType?: string; priority?: number };
    expect(draft.cardType).toBe('Bug');
    expect(draft.priority).toBeUndefined();
    const sure = withTriage({ title: 'Boleto' } as never, { ...triage, urgent: { value: true, certainty: 0.9 } }) as { priority?: number };
    expect(sure.priority).toBe(1);
  });

  it('"Quem pega este card" ordena os agentes pela chance', () => {
    const asked = agentQuestions({ title: 'Erro no boleto' }, [
      { id: 'bug', name: 'Fluxo de bug', does: 'corrige bugs' },
      { id: 'feature', name: 'Fluxo de feature', does: 'faz features' },
    ]);
    const [first, second] = asked.input.questions;
    const picks = asked.read(result([
      { kind: 'boolean', name: first!.name, probability: 0.3 },
      { kind: 'boolean', name: second!.name, probability: 0.8 },
    ]));
    expect(picks.map((pick) => pick.agentId)).toEqual(['feature', 'bug']);
  });

  it('no exemplo: responde quem pega, com chance', async () => {
    const api = createSampleApi({ now: () => NOW, agentDelayMs: 0, stageDelayMs: 0 });
    const answer = await api.whoTakesCard('t-4498');
    expect(answer.kind).toBe('answered');
    if (answer.kind === 'answered') expect(answer.picks[0]!.certainty).toBeGreaterThan(0.5);
  });
});

describe('comparar dois modelos no mesmo card (ideia 2)', () => {
  it('no exemplo: lê o card com os dois, sem guardar a leitura, e dá nota, custo e tempo', async () => {
    const api = createSampleApi({ now: () => NOW, agentDelayMs: 0, stageDelayMs: 0 });
    const before = (await api.getSnapshot()).tasks.find((task) => task.id === 't-4521')!.prevalidation;
    const comparison = await api.compareModels({ agent: 'prevalidator', taskId: 't-4521', other: 'claude-opus-4.6' });
    expect(comparison.sides).toHaveLength(2);
    expect(comparison.sides[1]!.model).toBe('claude-opus-4.6');
    for (const side of comparison.sides) expect(side.status).toBe('done');
    const after = (await api.getSnapshot()).tasks.find((task) => task.id === 't-4521')!.prevalidation;
    expect(after).toEqual(before);
  });
});

describe('revisão filtrada por repositório (ideia 3)', () => {
  const repo = { id: 'r1', name: 'portal-api' } as RepositoryDef;
  const findings = [
    { severity: 'blocker' as const, text: 'a' },
    { severity: 'warning' as const, text: 'b' },
    { severity: 'suggestion' as const, text: 'c' },
    { severity: 'suggestion' as const, text: 'd' },
  ];
  it('recolhe o que o repositório não quer ver, e conta o que ficou recolhido', () => {
    expect(splitFindings(findings, 'all').hidden).toHaveLength(0);
    const blockers = splitFindings(findings, 'blockers');
    expect(blockers.shown.map((each) => each.text)).toEqual(['a']);
    expect(blockers.hiddenWarnings).toBe(1);
    expect(blockers.hiddenSuggestions).toBe(2);
    expect(splitFindings(findings, 'blockers-and-warnings').shown).toHaveLength(2);
  });

  it('é guardado no repositório e o mais aberto vale quando há vários', () => {
    const quiet = withReviewShows(repo, 'blockers');
    expect(reviewShowsOf([quiet], 'portal-api')).toBe('blockers');
    expect(reviewShowsOf([repo], 'portal-api')).toBe('all');
    expect(withReviewShows(quiet, 'all')).not.toHaveProperty('reviewShows');
    expect(widest(['blockers', 'blockers-and-warnings'])).toBe('blockers-and-warnings');
  });
});

describe('AGENTS.md escrito pelo Cérebro (ideia 6)', () => {
  it('pelas regras: comandos, branches e o que o Cérebro sabe, sem segredo', () => {
    const text = agentsMdByRules({ repository: 'portal-api', system: 'Portal', test: 'npm test', base: 'develop', branches: { dev: 'develop', prod: 'main' }, notes: [{ kind: 'where', text: 'O extrato fica no ExtratoService.' }] });
    expect(text).toContain('# portal-api');
    expect(text).toContain('npm test');
    expect(text).toContain('develop');
    expect(text).toContain('ExtratoService');
    expect(cleanAgentsMd('   ')).toBeNull();
    expect(cleanAgentsMd(42)).toBeNull();
    expect(cleanAgentsMd('x'.repeat(AGENTS_MD_MAX + 50))!.length).toBeLessThanOrEqual(AGENTS_MD_MAX);
    expect(agentsMdBranch()).toBe('maestro/agents-md');
  });

  it('o pedido para aprovar volta do arquivo, e o texto tem limite', () => {
    const [request] = readChatRequests([{ id: 'cr-1', at: AT, status: 'waiting', origin: 'brain', kind: 'agents-md', repositoryId: 'r1', repository: 'portal-api', text: '# AGENTS.md\n' }]);
    expect(request).toMatchObject({ kind: 'agents-md', repository: 'portal-api', origin: 'brain' });
    expect(readChatRequests([{ id: 'cr-2', at: AT, status: 'waiting', origin: 'brain', kind: 'agents-md', repositoryId: 'r1', repository: 'p', text: '' }])).toHaveLength(0);
  });

  it('no exemplo: propõe, manda para aprovar e só o ok abre o PR', async () => {
    const api = createSampleApi({ now: () => NOW, agentDelayMs: 0, stageDelayMs: 0 });
    const snapshot = await api.getSnapshot();
    const repository = snapshot.repositories.find((each) => each.localPath)!;
    const proposal = await api.proposeAgentsMd(repository.id);
    expect(proposal.text).toContain(repository.name);
    await api.sendAgentsMd(repository.id, `${proposal.text}\nEditado.`);
    const waiting = (await api.getSnapshot()).chatRequests?.find((request) => request.kind === 'agents-md');
    expect(waiting?.status).toBe('waiting');
    const items = forApproval(await api.getSnapshot(), NOW, null);
    expect(items.some((item) => item.kind === 'chat-request' && item.request.id === waiting!.id)).toBe(true);
    // Mandar de novo troca o pedido que esperava, não junta outro.
    await api.sendAgentsMd(repository.id, proposal.text);
    expect((await api.getSnapshot()).chatRequests?.filter((request) => request.kind === 'agents-md' && request.status === 'waiting')).toHaveLength(1);
  });
});

describe('agentes do VS Code (ideia 4)', () => {
  const session = (extra: Partial<VsCodeSession> = {}): VsCodeSession => ({ uri: 'ahp-session:/a', title: 'Algo', agent: 'GitHub Copilot', state: 'working', modifiedAt: AT, pending: [], ...extra });

  it('só aceita o host deste computador', () => {
    expect(localHostAddress('ws://127.0.0.1:8123/?tkn=abc')).toBe('ws://127.0.0.1:8123/?tkn=abc');
    expect(localHostAddress('ws://localhost:9000')).toBe('ws://localhost:9000/');
    expect(localHostAddress('wss://[::1]:9000')).not.toBeNull();
    expect(localHostAddress('ws://192.168.0.10:8123')).toBeNull();
    expect(localHostAddress('ws://127.0.0.1.exemplo.com:8123')).toBeNull();
    expect(localHostAddress('http://127.0.0.1:8123')).toBeNull();
    expect(localHostAddress('ws://user:senha@127.0.0.1:8123')).toBeNull();
    expect(localHostAddress('qualquer coisa')).toBeNull();
  });

  it('lê o estado pelos bits do protocolo', () => {
    expect(stateOfStatus(24)).toBe('waiting');
    expect(stateOfStatus(8 | 32)).toBe('working');
    expect(stateOfStatus(2)).toBe('error');
    expect(stateOfStatus(1 | 32)).toBe('idle');
  });

  it('liga a sessão ao card pelo número ou pela branch', () => {
    const tasks = [
      { id: 't-1', cardId: 4521, stage: 'doing', repositories: [] },
      { id: 't-2', cardId: 4498, stage: 'doing', repositories: [{ repositoryId: 'r1', branch: 'feature/juros-segunda-via' }] },
      { id: 't-3', cardId: 1234, stage: 'done', repositories: [] },
    ] as unknown as Task[];
    const repos = [{ id: 'r1', name: 'portal-api' }] as RepositoryDef[];
    const linked = linkSessions(
      [session({ title: '#4521 limite' }), session({ uri: 'b', title: 'Juros', folder: 'D:\\projetos\\feature/juros-segunda-via' }), session({ uri: 'c', title: 'card 1234 antigo' }), session({ uri: 'd', title: 'nada' })],
      tasks,
      repos,
    );
    expect(linked.map((each) => each.taskId)).toEqual(['t-1', 't-2', undefined, undefined]);
    const reading: VsCodeAgentsReading = { status: 'connected', at: AT, sessions: [...linked, session({ uri: 'e', state: 'idle' })] };
    expect(liveSessions(reading).map((each) => each.uri)).toEqual(['ahp-session:/a', 'b', 'c', 'd']);
    expect(liveSessions({ ...reading, status: 'unreachable' })).toEqual([]);
  });

  it('o que o agente espera vai para "Para aprovar", e aprovar responde lá', async () => {
    const api = createSampleApi({ now: () => NOW, agentDelayMs: 0, stageDelayMs: 0 });
    const snapshot = await api.getSnapshot();
    const waiting = pendingOf(snapshot.vscodeAgents);
    expect(waiting).toHaveLength(1);
    expect(waiting[0]!.session.taskId).toBe('t-4521');
    const item = forApproval(snapshot, NOW, null).find((each) => each.kind === 'vscode');
    expect(item && approvalKeyOf(item)).toBe('vscode:confirm-1');
    expect(await api.answerVsCodeAgent('confirm-1', true)).toBe('answered');
    expect(pendingOf((await api.getSnapshot()).vscodeAgents)).toHaveLength(0);
    expect(await api.answerVsCodeAgent('confirm-1', true)).toBe('gone');
  });

  it('recusar no sino diz não ao agente do VS Code', async () => {
    const api = createSampleApi({ now: () => NOW, agentDelayMs: 0, stageDelayMs: 0 });
    const snapshot: Snapshot = await api.getSnapshot();
    const item = forApproval(snapshot, NOW, null).find((each) => each.kind === 'vscode')!;
    await api.dismissApprovals([`${approvalKeyOf(item)}@${item.at}`]);
    const after = await api.getSnapshot();
    expect(pendingOf(after.vscodeAgents)).toHaveLength(0);
    expect(after.settings.dismissedApprovals ?? []).not.toContain(`${approvalKeyOf(item)}@${item.at}`);
  });

  it('o exemplo não tem segredo nenhum do VS Code no retrato', () => {
    const snapshot = buildSampleSnapshot(NOW);
    expect(JSON.stringify(snapshot)).not.toContain('VSCODE_AGENT_HOST=');
  });
});
