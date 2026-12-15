import type { Snapshot } from '../snapshot';
import type { Task } from '../model';
import type { ProductionIncident } from '../delivery/model';
import { plainWords } from '../tasks/naming';
import { looksLikeRequest } from '../tasks/teams';
import { historyFacts, rankFacts } from './history';
import { pickNotes } from '../brain/brain-search';
import { redactSecrets } from '../../kernel/redact';
import { t } from '../../presentation/textos';

/**
 * A lupa do Maestro (0.49.0): a pessoa copia um texto em qualquer programa (um
 * erro no navegador, uma mensagem do Teams, um log do DBeaver), aperta Ctrl Alt
 * M e um modal pequeno diz o que o Maestro já sabe sobre aquilo.
 *
 * Procura só no que o Maestro já tem, por regra e sem custo: os erros em
 * produção, as tarefas e cards, as pipelines, as Subidas, o histórico e o
 * Cérebro. Quando não acha nada, a IA não é chamada sozinha: o modal oferece
 * levar o texto para a conversa, que usa o Copilot só se a pessoa mandar. Nada
 * é criado sem o clique dela: "Virar pedido" abre o "Novo pedido ou card" já
 * preenchido.
 */

/** O texto copiado entra até aqui: um log enorme não trava a busca. */
export const MAGNIFIER_MAX_CHARS = 4000;
/** No máximo isto de achados: o modal é pequeno. */
export const MAGNIFIER_FINDINGS = 5;

export type MagnifierFinding =
  | { kind: 'incident'; incident: ProductionIncident; errors: number; active: boolean }
  | { kind: 'task'; task: Task; by: 'number' | 'words' }
  | { kind: 'run'; pipelineId: string; pipelineName: string; runId: string; status: 'running' | 'succeeded' | 'failed'; at: string }
  | { kind: 'release'; releaseId: string; name: string; at: string }
  | { kind: 'history'; id: string; text: string; at: string; taskId?: string; releaseId?: string }
  | { kind: 'note'; noteId: string; text: string };

export interface MagnifierLook {
  /** O texto copiado, limpo de segredos e cortado. */
  text: string;
  findings: MagnifierFinding[];
  /** Parece um pedido ("pode ajustar…", "está dando erro…"): o modal oferece "Virar pedido". */
  request: boolean;
}

/** Palavras que não ajudam a achar nada (as do português e as que todo log tem). */
const IGNORE = new Set([
  'o', 'a', 'os', 'as', 'um', 'uma', 'de', 'do', 'da', 'dos', 'das', 'em', 'no', 'na', 'que', 'e', 'eu', 'me', 'por', 'para', 'pra', 'com',
  'se', 'ao', 'nao', 'sim', 'oi', 'ola', 'bom', 'dia', 'novo', 'nova', 'de novo', 'ainda', 'mais', 'aqui', 'ali', 'isso', 'esse', 'essa', 'este', 'esta', 'the', 'at', 'in', 'of', 'to', 'is', 'and', 'or', 'on', 'for', 'null', 'undefined',
  'error', 'erro', 'exception', 'line', 'linha', 'http', 'https', 'www', 'com', 'br', 'js', 'ts', 'src', 'api', 'v1', 'v2',
]);

const stem = (word: string): string => (/^\d+$/.test(word) ? word : word.slice(0, Math.max(4, Math.min(word.length, 7))));

function stemsOf(text: string): string[] {
  return [...new Set(plainWords(text).filter((word) => word.length > 2 && !IGNORE.has(word) && !/^\d{1,2}$/.test(word)).map(stem))];
}

/** Quantas das palavras do texto copiado aparecem em `against`. */
function overlap(stems: readonly string[], against: string): number {
  const words = new Set(plainWords(against).map(stem));
  return stems.filter((each) => words.has(each)).length;
}

/** O que o texto copiado tem a ver com o que o Maestro sabe. */
export function lookUp(snapshot: Snapshot, copied: string, now: Date): MagnifierLook {
  const text = redactSecrets(copied.replace(/\r\n/g, '\n').trim().slice(0, MAGNIFIER_MAX_CHARS));
  if (!text) return { text: '', findings: [], request: false };
  const stems = stemsOf(text);
  // Um texto curto ("timeout no boleto") acha com uma palavra; um longo precisa de mais, para não achar tudo.
  const need = stems.length <= 3 ? 1 : stems.length <= 12 ? 2 : 3;
  const numbers = new Set([...text.matchAll(/#\s?(\d{2,})|\b(\d{3,})\b/g)].map((match) => match[1] ?? match[2]!));
  const scored: Array<{ finding: MagnifierFinding; points: number }> = [];

  // Os erros em produção: pelo nome do alarme, pelo motivo e pelas linhas de log.
  for (const incident of snapshot.incidents ?? []) {
    const logs = incident.logs.map((log) => `${log.group} ${log.samples.join(' ')}`).join(' ');
    const points = overlap(stems, `${incident.alarm} ${incident.reason ?? ''} ${logs}`);
    if (points < need) continue;
    const errors = incident.logs.reduce((sum, log) => sum + log.count, 0);
    const active = !incident.clearedAt;
    scored.push({ finding: { kind: 'incident', incident, errors, active }, points: points * 3 + (active ? 4 : 0) });
  }

  // As tarefas: pelo número do card (certeiro) ou pelas palavras do título e do resumo.
  for (const task of snapshot.tasks) {
    if (task.cardId !== undefined && numbers.has(String(task.cardId))) {
      scored.push({ finding: { kind: 'task', task, by: 'number' }, points: 100 });
      continue;
    }
    const points = overlap(stems, `${task.title} ${task.summary}`);
    if (points < Math.max(2, need)) continue;
    scored.push({ finding: { kind: 'task', task, by: 'words' }, points: points * 2 + (task.stage === 'done' ? 0 : 2) });
  }

  // As pipelines: pelo nome; a execução mais nova delas.
  for (const pipeline of snapshot.pipelines) {
    const named = plainWords(pipeline.name).join(' ');
    const said = ` ${plainWords(text).join(' ')} `;
    if (!named || !said.includes(` ${named} `)) continue;
    const run = snapshot.runs.filter((each) => each.pipelineId === pipeline.id).sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
    if (!run) continue;
    scored.push({ finding: { kind: 'run', pipelineId: pipeline.id, pipelineName: pipeline.name, runId: run.id, status: run.status, at: run.startedAt }, points: 8 + (run.status === 'failed' ? 3 : 0) });
  }

  // As Subidas: pelo nome da branch de release.
  for (const release of snapshot.releases) {
    if (!text.includes(release.name)) continue;
    scored.push({ finding: { kind: 'release', releaseId: release.id, name: release.name, at: release.scheduledFor ?? release.createdAt }, points: 20 });
  }

  // O histórico ("a Subida de ontem mexeu em cobranca.service.ts") e o Cérebro.
  if (stems.length > 0 || numbers.size > 0) {
    // Um fato só, e de algo que a lista ainda não tem: a tarefa achada já leva ao histórico dela.
    const found = new Set(scored.flatMap((each) => (each.finding.kind === 'task' ? [each.finding.task.id] : [])));
    const history = rankFacts(historyFacts(snapshot, (id) => t.environment[id]), stems.join(' ') + [...numbers].map((number) => ` #${number}`).join(''), now, 4)
      .facts.filter((fact) => !(fact.taskId && found.has(fact.taskId)))
      .slice(0, 1);
    for (const fact of history) {
      if (overlap(stems, fact.text) < need && ![...numbers].some((number) => fact.text.includes(number))) continue;
      scored.push({
        finding: { kind: 'history', id: fact.id, text: fact.text, at: fact.at, ...(fact.taskId ? { taskId: fact.taskId } : {}), ...(fact.releaseId ? { releaseId: fact.releaseId } : {}) },
        points: 5,
      });
    }
    const notes = pickNotes(snapshot.brain, { text: stems.join(' '), repositoryIds: [] }, { max: 1, chars: 600 });
    for (const note of notes) {
      // Uma nota do Cérebro precisa de pelo menos duas palavras em comum: com uma só, quase tudo parece parecido.
      if (overlap(stems, note.text) < Math.max(2, need)) continue;
      scored.push({ finding: { kind: 'note', noteId: note.id, text: note.text }, points: 4 });
    }
  }

  // A mesma tarefa só uma vez (o número e as palavras podem achá-la duas vezes).
  const seen = new Set<string>();
  const findings = scored
    .sort((a, b) => b.points - a.points)
    .map((each) => each.finding)
    .filter((finding) => {
      const key = keyOf(finding);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, MAGNIFIER_FINDINGS);
  return { text, findings, request: looksLikeRequest(text) };
}

/** Uma chave por achado, para a lista e para não repetir. */
export function keyOf(finding: MagnifierFinding): string {
  switch (finding.kind) {
    case 'incident':
      return `incident:${finding.incident.id}`;
    case 'task':
      return `task:${finding.task.id}`;
    case 'run':
      return `run:${finding.runId}`;
    case 'release':
      return `release:${finding.releaseId}`;
    case 'history':
      return `history:${finding.id}`;
    case 'note':
      return `note:${finding.noteId}`;
  }
}
