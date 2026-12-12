import type { Snapshot } from '../../contracts/api';
import type { Alert } from '../../domain/control/alerts';
import { roomAlerts } from '../../domain/control/alerts';
import type { DoneEntry } from '../../domain/control/done';
import { t } from '../../presentation/textos';

/**
 * A caixa de avisos e "O que o Maestro fez por você" do exemplo: alguns avisos
 * do Windows, os alertas que a Sala já mostra (os de ontem para trás, lidos) e
 * uma semana do que os agentes fizeram, com o que dá e o que não dá mais para
 * desfazer.
 */

const ago = (now: Date, minutes: number): string => new Date(now.getTime() - minutes * 60_000).toISOString();

export function sampleAlerts(snapshot: Snapshot, now: Date): Alert[] {
  const system: Alert[] = [
    {
      id: 'alr-s1',
      key: 'health:sample',
      group: 'health',
      at: ago(now, 18),
      title: t.health.notice.title,
      body: `${t.health.notice.body('Subida de quinta', '14 erros em 10 minutos no log de portal-api')}${t.health.notice.suspect('Ajusta o limite do PIX noturno')}`,
      tone: 'danger',
      system: true,
      target: { kind: 'screen', screen: 'promotions' },
    },
    {
      id: 'alr-s2',
      key: 'release-heads-up:sample',
      group: 'releases',
      at: ago(now, 70),
      title: t.releaseWork.headsUpTitle,
      body: t.releaseWork.headsUp('Subida de quinta', 'hoje às 19:00'),
      tone: 'info',
      system: true,
      target: { kind: 'screen', screen: 'promotions' },
    },
    {
      id: 'alr-s3',
      key: 'day-log:sample',
      group: 'day',
      at: ago(now, 60 * 24 + 30),
      title: t.dayLog.notice.title,
      body: t.dayLog.notice.body,
      tone: 'info',
      system: true,
      target: { kind: 'day-log' },
      readAt: ago(now, 60 * 24),
    },
  ];
  // Os alertas da Sala: os primeiros chegaram há pouco; do quinto em diante, ontem ou antes, e já foram vistos.
  const room = roomAlerts(snapshot, now).map((draft, index): Alert => {
    const minutes = index < 4 ? 25 + index * 35 : 60 * 20 + index * 90;
    return { id: `alr-r${index}`, at: ago(now, minutes), ...draft, ...(index >= 4 ? { readAt: ago(now, minutes - 10) } : {}) };
  });
  return [...system, ...room].sort((a, b) => b.at.localeCompare(a.at));
}

export function sampleDone(snapshot: Snapshot, now: Date): DoneEntry[] {
  const title = (taskId: string): string => snapshot.tasks.find((task) => task.id === taskId)?.title ?? '';
  const lastCriterion = snapshot.tasks.find((task) => task.id === 't-4521')?.acceptance.at(-1);
  const card = (id: number): string => `https://dev.azure.com/empresa/Gest%C3%A3o%20de%20Demandas/_workitems/edit/${id}`;
  const pr = (repository: string, id: number): string => `https://dev.azure.com/empresa/Pagamentos/_git/${repository}/pullrequest/${id}`;
  const entries: Array<Omit<DoneEntry, 'taskTitle'>> = [
    {
      id: 'fez-14',
      at: ago(now, 12),
      kind: 'card-moved',
      text: t.done.did.cardMoved(4467, 'Active', 'Em homologação'),
      taskId: 't-4467',
      url: card(4467),
      undo: { kind: 'card-move', taskId: 't-4467', from: 'Active', to: 'Em homologação' },
    },
    { id: 'fez-13', at: ago(now, 24), kind: 'pipeline-rerun', text: t.done.did.rerun('portal-conciliacao'), url: 'https://dev.azure.com/empresa/Pagamentos/_build/results?buildId=5', undo: { kind: 'cancel-run', runId: 'run-5' } },
    {
      id: 'fez-12',
      at: ago(now, 95),
      kind: 'fix-pr',
      text: t.done.did.fixPr(318, 'portal-api', true),
      taskId: 't-4540',
      url: pr('portal-api', 318),
      undo: { kind: 'abandon-pr', project: 'Pagamentos', repository: 'portal-api', pullRequestId: 318 },
    },
    ...(lastCriterion
      ? [
          {
            id: 'fez-11',
            at: ago(now, 150),
            kind: 'card-message' as const,
            text: t.done.did.cardMessage('Marina Costa', false, 1),
            taskId: 't-4521',
            url: card(4521),
            undo: { kind: 'card-message' as const, taskId: 't-4521', acceptance: [lastCriterion] },
          },
        ]
      : []),
    { id: 'fez-10', at: ago(now, 60 * 20), kind: 'test-plan', text: t.done.did.testPlan(7), taskId: 't-4467' },
    {
      id: 'fez-9',
      at: ago(now, 60 * 20 - 3),
      kind: 'card-comment',
      text: t.done.did.testPlanAttached(4467),
      taskId: 't-4467',
      url: card(4467),
      undo: { kind: 'delete-comment', project: 'Gestão de Demandas', cardId: 4467, commentId: 905 },
    },
    { id: 'fez-8', at: ago(now, 60 * 22), kind: 'branch-updated', text: t.done.did.branchMerged('portal-api', 'develop'), taskId: 't-4498' },
    {
      id: 'fez-7',
      at: ago(now, 60 * 23),
      kind: 'stopped-note',
      text: t.done.did.stoppedNote,
      taskId: 't-5120',
      undo: { kind: 'stopped-note', taskId: 't-5120', at: ago(now, 60 * 23) },
      undoneAt: ago(now, 60 * 22 + 50),
    },
    { id: 'fez-6', at: ago(now, 60 * 26), kind: 'commit', text: t.done.did.commit('portal-api', '#4521 Ajusta o limite do PIX noturno por faixa de horário'), taskId: 't-4521' },
    { id: 'fez-5', at: ago(now, 60 * 45), kind: 'pr-replies', text: t.done.did.prReplies(2), taskId: 't-4498', url: pr('portal-api', 305) },
    {
      id: 'fez-4',
      at: ago(now, 60 * 50),
      kind: 'drift-pr',
      text: t.done.did.driftPr(322, 'portal-web', 'Corrige o cálculo da taxa no boleto'),
      url: pr('portal-web', 322),
      undo: { kind: 'abandon-pr', project: 'Pagamentos', repository: 'portal-web', pullRequestId: 322 },
      undoProblem: 'o PR já foi juntado na develop',
    },
    { id: 'fez-3', at: ago(now, 60 * 52), kind: 'request-made', text: t.done.did.requestMade('Marina Costa'), undo: { kind: 'discard-request', inboxId: 'in-gone' } },
    { id: 'fez-2', at: ago(now, 60 * 70), kind: 'task-made', text: t.done.did.taskMade(title('t-5133')), taskId: 't-5133' },
    { id: 'fez-1', at: ago(now, 60 * 74), kind: 'pipeline-rerun', text: t.done.did.rerun('portal-api'), url: 'https://dev.azure.com/empresa/Pagamentos/_build/results?buildId=1', undo: { kind: 'cancel-run', runId: 'run-1' } },
  ];
  return entries.map((entry) => ({ ...entry, ...(entry.taskId ? { taskTitle: title(entry.taskId) } : {}) }));
}
