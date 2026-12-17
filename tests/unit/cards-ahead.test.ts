import { describe, expect, it } from 'vitest';
import { hoursHint, looksLikeBug, rankSimilar, repeatedRequests, subjectWords } from '@shared/domain/tasks/card-research';
import { readStoredDraft, rulesPeople, storableDraft, teamTasksFor } from '@shared/domain/tasks/spoken-cards';
import type { SpokenDraft } from '@shared/domain/tasks/spoken-cards';
import { progressIn, storyHtml, withStoryUpdate } from '@shared/domain/tasks/board-pattern';
import { storyFromTrail, storyKey } from '@shared/domain/tasks/card-story';
import type { Trail } from '@shared/domain/tasks/trail';
import { batchMessages } from '@shared/domain/tasks/teams';
import { readChatRequests } from '@shared/domain/chat/requests';
import { readMeetingItems } from '@shared/application/tasks/cards-ahead';
import { plainTranscript } from '../../src/main/adapters/microsoft365/m365';
import { imagesOfMessage } from '../../src/main/adapters/microsoft365/teams';
import { t } from '@shared/presentation/textos';

describe('a busca do agente (já existe?, pedidos repetidos, horas com prova)', () => {
  it('tira as palavras do assunto, sem as que não dizem nada', () => {
    const words = subjectWords('Preciso que o extrato do cliente saia em PDF');
    expect(words).toContain('extrato');
    expect(words).not.toContain('preciso');
  });

  it('o card parecido do board vem antes, e o que não parece fica de fora', () => {
    const ranked = rankSimilar(
      'Extrato mensal em PDF',
      [
        { id: 1, title: 'Extrato mensal em PDF para o cliente', type: 'User Story', state: 'Active', closed: false },
        { id: 2, title: 'Trocar a cor do botão', type: 'User Story', state: 'New', closed: false },
      ],
      [],
    );
    expect(ranked.map((each) => each.id)).toEqual([1]);
  });

  it('o pedido repetido em Minhas tarefas aparece; o próprio pedido não', () => {
    const inbox = [
      { id: 'a', text: 'Extrato do mês em PDF para o cliente baixar', source: 'teams' as const, receivedAt: '2026-12-16T10:00:00Z', from: 'Marina' },
      { id: 'b', text: 'Extrato em PDF para o cliente, por favor', source: 'teams' as const, receivedAt: '2026-12-16T11:00:00Z', from: 'Rafael' },
      { id: 'c', text: 'Mudar a senha do banco de homologação', source: 'teams' as const, receivedAt: '2026-12-16T11:00:00Z' },
    ];
    const repeated = repeatedRequests('Extrato em PDF para o cliente', inbox, 'a');
    expect(repeated.map((each) => each.inboxId)).toEqual(['b']);
  });

  it('as horas das parecidas viram faixa e sugestão em número par', () => {
    const hint = hoursHint([
      { title: 'A', hours: 6 },
      { title: 'B', hours: 10 },
      { title: 'C', hours: 9 },
    ]);
    expect(hint?.count).toBe(3);
    expect(hint!.suggest % 2).toBe(0);
    expect(hint!.suggest).toBeGreaterThanOrEqual(hint!.high);
  });

  it('um erro descrito em palavras conta como bug', () => {
    expect(looksLikeBug('', 'o boleto está dando erro ao gerar')).toBe(true);
    expect(looksLikeBug('User Story', 'tela nova de extrato')).toBe(false);
  });
});

describe('o card completo (tarefas, pessoas e perguntas)', () => {
  it('mexer no banco pede Script H e N; infra pede o SRE', () => {
    const tasks = teamTasksFor({ title: 'Nova coluna na tabela de boletos', summary: 'Criar coluna e liberar porta no security group', type: 'User Story' });
    expect(tasks.map((task) => task.kind)).toEqual(expect.arrayContaining(['db-h', 'db-n', 'sre']));
    expect(tasks.every((task) => task.hours % 2 === 0)).toBe(true);
  });

  it('quem pediu, prazo e prioridade vêm do que já se sabia', () => {
    const card = rulesPeople({ id: 'c1', title: 'Arrumar juros', summary: '', acceptance: [], type: '' }, 'urgente, produção parada', new Date(2026, 11, 17), { requester: 'Marina', due: '2026-12-19' });
    expect(card.requester).toBe('Marina');
    expect(card.due).toBe('2026-12-19');
    expect(card.priority).toBe(1);
  });
});

describe('rascunhos prontos em "Para aprovar"', () => {
  const draft: SpokenDraft = {
    said: 'Extrato em PDF',
    cards: [{ id: 'c1', title: 'Extrato em PDF', summary: 'Baixar o extrato.', acceptance: ['Baixa'], type: 'User Story', hours: 8, priority: 2, tasks: [{ title: 'Fazer', hours: 6, kind: 'dev' }], questions: [{ text: 'Para quando?', options: ['Já'] }] }],
    by: 'ai',
    goes: 'azure',
    types: ['User Story', 'Task'],
    parents: [{ id: 10, type: 'Feature', title: 'Extratos' }],
    systemId: 'portal',
    inboxId: 'in-1',
    from: 'teams',
  };

  it('guarda sem as listas grandes e lê de volta igual', () => {
    const stored = storableDraft(draft);
    expect(stored.parents).toEqual([]);
    const back = readStoredDraft(JSON.parse(JSON.stringify(stored)));
    expect(back?.cards[0]).toEqual(draft.cards[0]);
    expect(back?.inboxId).toBe('in-1');
    expect(back?.from).toBe('teams');
  });

  it('o pedido card-draft sobrevive ao disco; um rascunho sem card, não', () => {
    const request = { id: 'r1', at: '2026-12-17T10:00:00Z', asked: 'x', status: 'waiting', kind: 'card-draft', title: 'Extrato em PDF', source: 'teams', sourceId: 'in-1', draft: storableDraft(draft) };
    expect(readChatRequests([request])).toHaveLength(1);
    expect(readChatRequests([{ ...request, draft: { ...storableDraft(draft), cards: [] } }])).toHaveLength(0);
  });

  it('o card em dia sobrevive ao disco', () => {
    const story = { id: 'r2', at: '2026-12-17T10:00:00Z', asked: 'x', status: 'waiting', kind: 'card-story', taskId: 't1', cardId: 5, title: 'X', done: 'PR aberto.', next: 'Rodar a pipeline.', progress: 80 };
    expect(readChatRequests([story])[0]).toMatchObject({ kind: 'card-story', progress: 80 });
  });

  it('os combinados da reunião: o que não tem título fica de fora', () => {
    expect(readMeetingItems({ items: [{ title: 'Exportar PDF', summary: 'x', requester: 'Marina', due: null, quote: 'q' }, { title: '' }] })).toEqual([
      { title: 'Exportar PDF', summary: 'x', requester: 'Marina', quote: 'q' },
    ]);
  });
});

describe('o card em dia (ideia 12)', () => {
  const step = (id: Trail['steps'][number]['id'], state: Trail['steps'][number]['state']): Trail['steps'][number] => ({ id, state, counts: { branches: 1, prs: 1 }, links: [] });

  it('o caminho diz o que foi feito, o que falta e o andamento', () => {
    const trail: Trail = { steps: [step('card', 'done'), step('code', 'done'), step('pr', 'now'), step('pipeline', 'todo'), step('homolog', 'todo'), step('release', 'todo'), step('prod', 'todo')], inAzure: 0, askRuns: [] };
    const story = storyFromTrail(trail, t.cardsAhead.story)!;
    expect(story.done.join(' ')).toContain('PR em revisão');
    expect(story.next).toBe(t.cardsAhead.story.next.pipeline);
    expect(story.progress).toBe(80);
    expect(storyKey('t1', story)).toBe('t1:80:2');
  });

  it('nada feito: nada a atualizar', () => {
    const trail: Trail = { steps: [step('card', 'done'), step('code', 'todo')], inAzure: 0, askRuns: [] };
    expect(storyFromTrail(trail, t.cardsAhead.story)).toBeNull();
  });

  it('troca só "O que foi feito" e "Como está"; fora do padrão, nada', () => {
    const html = storyHtml('Resumo do card.', { asked: 'Marina pediu.', done: '', next: 'Começar.', progress: 0 });
    const updated = withStoryUpdate(html, { done: 'PR aberto.', next: 'Rodar a pipeline.', progress: 85 })!;
    expect(updated).toContain('Marina pediu.');
    expect(updated).toContain('PR aberto.');
    expect(progressIn(updated)).toBe(85);
    expect(withStoryUpdate('<p>texto solto</p>', { done: 'x', next: '', progress: 10 })).toBeNull();
  });
});

describe('Teams e reunião', () => {
  it('o print colado vai junto do texto da mesma pessoa', () => {
    const batches = batchMessages([
      { id: '1', chatId: 'c', chatName: 'Marina', from: 'Marina', text: '', at: '2026-12-17T10:00:00Z', images: ['https://graph.microsoft.com/v1.0/chats/c/messages/1/hostedContents/a/$value'] },
      { id: '2', chatId: 'c', chatName: 'Marina', from: 'Marina', text: 'Olha esse erro no boleto', at: '2026-12-17T10:01:00Z' },
    ]);
    expect(batches).toHaveLength(1);
    expect(batches[0]!.images).toHaveLength(1);
    expect(batches[0]!.messageIds).toEqual(['1', '2']);
  });

  it('só print, sem texto: não vira pedido', () => {
    expect(batchMessages([{ id: '1', chatId: 'c', chatName: 'M', from: 'M', text: '', at: '2026-12-17T10:00:00Z', images: ['x'] }])).toEqual([]);
  });

  it('acha as imagens do próprio Teams na mensagem, e ignora as de fora', () => {
    const body = {
      contentType: 'html',
      content: '<p>veja</p><img src="https://graph.microsoft.com/v1.0/chats/c/messages/1/hostedContents/aW1n/$value"><img src="https://evil.example.com/x.png">',
    };
    expect(imagesOfMessage(body)).toEqual(['https://graph.microsoft.com/v1.0/chats/c/messages/1/hostedContents/aW1n/$value']);
  });

  it('a transcrição vira "quem: o que disse", sem tempos, juntando falas seguidas', () => {
    const vtt = 'WEBVTT\n\n0f1e-2\n00:00:01.000 --> 00:00:03.000\n<v Marina Duarte>Dá para baixar em PDF?</v>\n\n00:00:03.000 --> 00:00:05.000\n<v Marina Duarte>Com o logo.</v>\n\n00:00:05.000 --> 00:00:06.000\n<v Você>Dá sim.</v>';
    expect(plainTranscript(vtt)).toBe('Marina Duarte: Dá para baixar em PDF? Com o logo.\nVocê: Dá sim.');
  });
});
