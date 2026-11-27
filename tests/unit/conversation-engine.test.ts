import { describe, expect, it } from 'vitest';
import type { Task } from '@shared/domain';
import { createEngine } from '@shared/engine/engine';
import { createMemoryStore } from '@shared/engine/memory';
import { emptyState } from '@shared/engine/persisted';
import type { PersistedState } from '@shared/engine/persisted';
import type { AzureService, CardComment, CardFieldChange, CardNow, CardState } from '@shared/engine/services';

/**
 * The Conversa in the engine, with a pretend Azure and no AI: the rules alone
 * understand "sim", "não" and "nada", where the person stopped is kept, and
 * its comment reaches the card exactly once, when the Conversa ends.
 */

const ORG = 'https://dev.azure.com/empresa';
const STATES: CardState[] = [
  { name: 'New', category: 'proposed' },
  { name: 'Active', category: 'in-progress' },
  { name: 'Resolved', category: 'resolved' },
  { name: 'Closed', category: 'completed' },
];

function task(id: string, cardId: number, state: string, category: 'proposed' | 'in-progress', stage: Task['stage'], extra: Partial<Task> = {}): Task {
  return {
    id,
    cardId,
    title: `Card ${cardId}`,
    summary: '',
    acceptance: [],
    priority: 2,
    stage,
    lastActivityAt: '2026-11-25T11:00:00.000Z',
    repositories: [],
    review: { status: 'none' },
    promotions: { dev: { status: 'not-started' }, hml: { status: 'not-started' }, prod: { status: 'not-started' } },
    clientValidation: 'not-sent',
    documents: [],
    history: [],
    card: { url: `${ORG}/Pagamentos/_workitems/edit/${cardId}`, state, category, type: 'User Story', rev: 1 },
    ...extra,
  };
}

/** Azure as the test plays it: two cards and a call log. */
function scriptedAzure() {
  const cards = new Map<number, CardNow>([
    [102, { rev: 1, state: 'New', category: 'proposed' }],
    [101, { rev: 1, state: 'Active', category: 'in-progress' }],
  ]);
  const comments = new Map<number, CardComment[]>();
  const log: string[] = [];
  let commentId = 700;
  const azure: Partial<AzureService> = {
    async statesOf() {
      return STATES;
    },
    async cardNow(_org, id) {
      return { ...cards.get(id)! };
    },
    async changeCard(_org, id, changes: CardFieldChange[], rev) {
      log.push(`change ${id}@${rev} ${changes.map((change) => `${change.path.split('.').at(-1)}=${change.value}`).join(' ')}`);
      const card = cards.get(id)!;
      for (const change of changes) {
        if (change.path === '/fields/System.State') {
          card.state = String(change.value);
          card.category = STATES.find((state) => state.name === change.value)!.category;
        }
      }
      card.rev += 1;
      return { ...card };
    },
    async comments(_org, _project, id) {
      return [...(comments.get(id) ?? [])].reverse();
    },
    async saveComment(_org, _project, id, text, existing) {
      log.push(`comment ${id}${existing ? ` #${existing}` : ' new'}: ${text}`);
      const number = existing ?? ++commentId;
      comments.set(id, [...(comments.get(id) ?? []).filter((comment) => comment.id !== number), { id: number, text }]);
      return number;
    },
  };
  return { azure, log };
}

/** The app with Azure connected: a card that just arrived (102), and the story the person is on (101). */
async function open(start: Date) {
  let clock = start;
  let id = 0;
  const azure = scriptedAzure();
  const state: PersistedState = {
    ...emptyState(),
    tasks: [
      task('t-102', 102, 'New', 'proposed', 'todo', { card: { url: `${ORG}/Pagamentos/_workitems/edit/102`, state: 'New', category: 'proposed', type: 'User Story', rev: 1, arrivedAt: '2026-11-25T11:50:00.000Z' } }),
      task('t-101', 101, 'Active', 'in-progress', 'doing'),
    ],
    variables: { AZURE_DEVOPS_ORG: { value: ORG, source: 'connect' } },
    connections: [{ id: 'azure', connected: true, account: 'voce@empresa.com.br', method: 'pat', checkedAt: '2026-11-25T08:00:00.000Z' }],
  };
  const engine = await createEngine({ store: createMemoryStore(state), now: () => clock, newId: (prefix) => `${prefix}-${++id}`, services: { azure: azure.azure as AzureService } });
  const settle = async (): Promise<void> => {
    for (let round = 0; round < 20; round++) await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  const current = () => {
    const conversation = engine.getSnapshot().conversation;
    return conversation?.turns.find((turn) => turn.id === conversation.current);
  };
  return { engine, azure, settle, current, at: (hour: number, minute = 0) => (clock = new Date(2026, 10, 25, hour, minute)) };
}

describe('the Conversa, with the rules alone', () => {
  it('"sim" to the new card starts it and moves the card to "Active"; "Desfazer" takes the card back', async () => {
    const { engine, azure, settle, current } = await open(new Date(2026, 10, 25, 9, 30));
    await engine.startConversation();
    expect(current()?.question).toMatchObject({ kind: 'new-card', taskId: 't-102' });

    await engine.answerConversation('Sim, pode começar', 'voice');
    await settle();
    expect(engine.getSnapshot().focus?.taskId).toBe('t-102');
    expect(azure.log).toEqual(['change 102@1 State=Active']);
    expect(current()?.question.kind).toBe('news');

    const start = engine.getSnapshot().conversation?.changes.find((change) => change.update.kind === 'focus');
    await engine.undoConversationChange(start!.id);
    await settle();
    expect(azure.log).toEqual(['change 102@1 State=Active', 'change 102@2 State=New']);
    expect(engine.getSnapshot().focus).toBeUndefined();
    expect(engine.getSnapshot().conversation?.changes.find((change) => change.id === start!.id)?.state).toBe('undone');
  });

  it('where the person stopped is kept at once, and reaches the card exactly once, when the Conversa ends', async () => {
    const { engine, azure, settle, current, at } = await open(new Date(2026, 10, 25, 14, 0));
    await engine.focusTask('t-101');
    await engine.startConversation();
    expect(current()?.question).toMatchObject({ kind: 'stopped', taskId: 't-101' });

    // No AI: the answer about where the person stopped is kept as it was said.
    await engine.answerConversation('Parei na validação do valor, falta subir para homologação.', 'voice');
    await settle();
    const story = engine.getSnapshot().tasks.find((each) => each.id === 't-101')!;
    expect(story.stoppedAt).toMatchObject({ note: 'Parei na validação do valor, falta subir para homologação.', cardHeld: true });
    expect(azure.log.filter((line) => line.startsWith('comment'))).toEqual([]);
    expect(engine.getSnapshot().conversation?.turns[0]?.reading).toBe('no-ai');

    // The card that arrived comes up too; "Pular" leaves it.
    expect(current()?.question).toMatchObject({ kind: 'new-card', taskId: 't-102' });
    await engine.skipQuestion();
    // Something else the rules cannot place without the AI is offered, with a click.
    expect(current()?.question.kind).toBe('news');
    await engine.answerConversation('A Marina pediu para mudar o filtro do relatório até sexta.', 'typed');
    const offered = engine.getSnapshot().conversation?.changes.at(-1);
    expect(offered).toMatchObject({ state: 'proposed', update: { kind: 'request', text: 'A Marina pediu para mudar o filtro do relatório até sexta.' } });
    await engine.acceptConversationChange(offered!.id);
    expect(engine.getSnapshot().inbox[0]).toMatchObject({ source: 'conversation' });

    at(14, 10);
    await engine.endConversation();
    await settle();
    const sent = azure.log.filter((line) => line.startsWith('comment'));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatch(/^comment 101 new: .*Parei na validação do valor, falta subir para homologação\./);
    expect(engine.getSnapshot().conversation?.endedAt).toBeDefined();
  });

  it('"nada" to the last question ends the questions, with nothing changed', async () => {
    const { engine, current } = await open(new Date(2026, 10, 25, 17, 30));
    await engine.startConversation();
    while (current() && current()?.question.kind !== 'news') await engine.skipQuestion();
    await engine.answerConversation('Nada, obrigado.', 'voice');
    expect(current()).toBeUndefined();
    expect(engine.getSnapshot().conversation?.changes).toEqual([]);
    expect(engine.getSnapshot().conversation?.turns.at(-1)?.reading).toBe('rules');
    await engine.endConversation();
    // A new Conversa can start.
    await engine.startConversation();
    expect(engine.getSnapshot().conversation?.endedAt).toBeUndefined();
  });
});
