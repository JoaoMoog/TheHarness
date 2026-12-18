import type { Snapshot } from '../snapshot';
import type { SystemDef, Task } from '../model';
import { t } from '../../presentation/textos';
import { redactSecrets } from '../../kernel/redact';
import { pickNotes } from '../brain/brain-search';
import { doneReport, doneListsOf } from '../quality/done';
import { prLimitOf } from '../quality/rules';
import { RELEASE_ACTIVE } from '../delivery/release';
import { CARD_APP_URI, cardFacts, type CardFacts } from './card-app';
import { briefingOf } from '../tasks/pilot';

/**
 * O que o Copilot do VS Code (ou qualquer cliente MCP) pode perguntar ao
 * Maestro: as tarefas, o que falta numa tarefa, o que sobe para produção e o
 * que o Cérebro sabe. Só leitura: nenhuma ferramenta muda nada, nem fala com o
 * Azure, a AWS ou a IA. A resposta é texto curto, do jeito que um dev leria.
 */

export interface ReadTool {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /** O cartão que o editor mostra com a resposta (MCP Apps), quando a ferramenta tem um. */
  app?: string;
}

export const READ_TOOLS: readonly ReadTool[] = [
  {
    name: 'minhas_tarefas',
    title: 'Minhas tarefas no Maestro',
    description: 'Lista as tarefas abertas no Maestro (card, título, etapa, sistema, prazo), da mais urgente para a menos. Use para saber em que trabalhar ou achar o número de uma tarefa.',
    inputSchema: {
      type: 'object',
      properties: { sistema: { type: 'string', description: 'Só as tarefas deste sistema (o nome, ou parte dele).' } },
      additionalProperties: false,
    },
  },
  {
    name: 'ver_tarefa',
    title: 'O que falta numa tarefa',
    description:
      'Mostra uma tarefa do Maestro: o pedido, os critérios de aceite, o que falta para ficar pronta, o que a IA achou no código (onde mexer, dúvidas, cuidados), as branches e a Subida. Aceita o número do card, o id da tarefa ou parte do título.',
    inputSchema: {
      type: 'object',
      properties: { tarefa: { type: 'string', description: 'O número do card (ex.: 123), o id da tarefa ou parte do título.' } },
      required: ['tarefa'],
      additionalProperties: false,
    },
    app: CARD_APP_URI,
  },
  {
    name: 'card_atual',
    title: 'O resumo do card para começar',
    description:
      'O resumo do card em que a pessoa está trabalhando (ou do card pedido), pronto para o agente começar: o que foi pedido, critérios de aceite, branch, onde mexer, arquivos que mais quebram, especificação e onde parou. Use antes de mexer no código de uma tarefa.',
    inputSchema: {
      type: 'object',
      properties: { tarefa: { type: 'string', description: 'O número do card, o id da tarefa ou parte do título. Sem ele: a tarefa atual no Maestro.' } },
      additionalProperties: false,
    },
  },
  {
    name: 'o_que_sobe',
    title: 'O que sobe para produção',
    description: 'Lista as Subidas para produção em andamento ou agendadas: quando, a situação e as tarefas de cada uma.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'buscar_no_cerebro',
    title: 'Buscar no Cérebro',
    description:
      'Procura no Cérebro do Maestro (o que o time sabe sobre os sistemas: onde fica, como funciona, como testar, cuidados) as notas que combinam com o texto.',
    inputSchema: {
      type: 'object',
      properties: {
        texto: { type: 'string', description: 'O assunto, em palavras simples (ex.: "estorno do PIX", "como rodar os testes").' },
        sistema: { type: 'string', description: 'Só as notas deste sistema (o nome, ou parte dele).' },
      },
      required: ['texto'],
      additionalProperties: false,
    },
  },
];

/** O que uma ferramenta respondeu: o texto, e se foi um erro de quem pediu (uma tarefa que não existe). */
export interface ReadAnswer {
  text: string;
  isError: boolean;
  /** Os mesmos fatos em campos, para o cartão do editor. */
  structured?: CardFacts;
}

type ReadSnapshot = Pick<Snapshot, 'tasks' | 'systems' | 'repositories' | 'releases' | 'brain' | 'settings' | 'variables'> & Partial<Pick<Snapshot, 'hotspots' | 'focus'>>;

const MAX_TASKS = 30;
const MAX_NOTES = 8;
const MAX_FINDINGS = 12;

const plain = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();

/** O sistema pelo nome que a pessoa escreveu: igual, ou que contém. */
function systemNamed(systems: readonly SystemDef[], name: unknown): SystemDef | null | undefined {
  if (typeof name !== 'string' || !name.trim()) return undefined;
  const wanted = plain(name);
  return systems.find((system) => plain(system.name) === wanted) ?? systems.find((system) => plain(system.name).includes(wanted)) ?? null;
}

const systemName = (snapshot: ReadSnapshot, task: Task): string => snapshot.systems.find((system) => system.id === task.systemId)?.name ?? '';
const cardOf = (task: Task): string => (task.cardId ? `#${task.cardId} ` : '');

function taskLine(snapshot: ReadSnapshot, task: Task): string {
  const parts = [t.stage[task.stage], systemName(snapshot, task), task.dueOn ? `prazo ${task.dueOn}` : ''].filter(Boolean);
  return `- ${cardOf(task)}${task.title} (${parts.join(' · ')}) [id ${task.id}]`;
}

/** A tarefa pelo que a pessoa disse: o número do card, o id ou parte do título. */
export function findTask(tasks: readonly Task[], said: string): Task | undefined {
  const given = said.trim().replace(/^#/, '');
  if (!given) return undefined;
  if (/^\d+$/.test(given)) {
    const byCard = tasks.find((task) => task.cardId === Number(given));
    if (byCard) return byCard;
  }
  const byId = tasks.find((task) => task.id === given);
  if (byId) return byId;
  const wanted = plain(given);
  const open = (task: Task): boolean => task.stage !== 'done';
  return tasks.find((task) => open(task) && plain(task.title).includes(wanted)) ?? tasks.find((task) => plain(task.title).includes(wanted));
}

function myTasks(snapshot: ReadSnapshot, args: Record<string, unknown>): ReadAnswer {
  const system = systemNamed(snapshot.systems, args['sistema']);
  if (system === null) return { text: `Nenhum sistema com o nome "${String(args['sistema'])}". Sistemas: ${snapshot.systems.map((each) => each.name).join(', ') || 'nenhum'}.`, isError: true };
  const open = snapshot.tasks
    .filter((task) => task.stage !== 'done' && (!system || task.systemId === system.id))
    .sort((a, b) => a.priority - b.priority || (a.dueOn ?? '9999').localeCompare(b.dueOn ?? '9999') || b.lastActivityAt.localeCompare(a.lastActivityAt));
  if (open.length === 0) return { text: 'Nenhuma tarefa aberta no Maestro.', isError: false };
  const shown = open.slice(0, MAX_TASKS);
  return {
    text: [`Tarefas abertas (${open.length}):`, ...shown.map((task) => taskLine(snapshot, task)), ...(open.length > shown.length ? [`… e mais ${open.length - shown.length}.`] : [])].join('\n'),
    isError: false,
  };
}

function showTask(snapshot: ReadSnapshot, args: Record<string, unknown>): ReadAnswer {
  const said = typeof args['tarefa'] === 'string' ? args['tarefa'] : typeof args['tarefa'] === 'number' ? String(args['tarefa']) : '';
  const task = findTask(snapshot.tasks, said);
  if (!task) return { text: `Nenhuma tarefa encontrada para "${said}". Use minhas_tarefas para ver os números.`, isError: true };
  const lines: string[] = [`# ${cardOf(task)}${task.title}`, `Etapa: ${t.stage[task.stage]}${systemName(snapshot, task) ? ` · Sistema: ${systemName(snapshot, task)}` : ''}${task.requestedBy ? ` · Pediu: ${task.requestedBy}` : ''}${task.dueOn ? ` · Prazo: ${task.dueOn}` : ''}`];
  if (task.summary.trim()) lines.push('', '## Pedido', task.summary.trim());
  if (task.acceptance.length > 0) lines.push('', '## Critérios de aceite', ...task.acceptance.map((line) => `- ${line}`));

  const report = doneReport(task, doneListsOf(snapshot.settings), prLimitOf(snapshot.variables));
  lines.push('', '## O que falta para ficar pronta', ...(report.ready ? ['- Nada: a lista de pronto está completa.'] : report.missing.map((item) => `- ${item.label}`)));

  const reading = task.prevalidation;
  if (reading?.status === 'done' && (reading.understanding || reading.findings.length > 0)) {
    lines.push('', '## O que a IA achou no código');
    if (reading.understanding) lines.push(reading.understanding);
    for (const finding of reading.findings.slice(0, MAX_FINDINGS)) {
      const where = finding.repository ? ` (${finding.repository}${finding.path ? `/${finding.path}` : ''})` : '';
      lines.push(`- ${t.prevalidation.section[finding.section]}: ${finding.text}${where}`);
    }
  }

  const branches = task.repositories
    .map((each) => {
      const repository = snapshot.repositories.find((candidate) => candidate.id === each.repositoryId);
      return repository && each.branch ? `- ${repository.name}: ${each.branch}` : '';
    })
    .filter(Boolean);
  if (branches.length > 0) lines.push('', '## Branches', ...branches);

  const release = snapshot.releases.find((each) => each.taskIds.includes(task.id) && RELEASE_ACTIVE.includes(each.status));
  if (release) lines.push('', `## Subida`, `${release.name}: ${t.release.status[release.status]}${release.scheduledFor ? `, ${release.scheduledFor}` : ''}`);
  return { text: lines.join('\n'), isError: false, structured: cardFacts(snapshot, task) };
}

function whatShips(snapshot: ReadSnapshot): ReadAnswer {
  const active = snapshot.releases
    .filter((release) => RELEASE_ACTIVE.includes(release.status))
    .sort((a, b) => (a.scheduledFor ?? a.createdAt).localeCompare(b.scheduledFor ?? b.createdAt));
  if (active.length === 0) return { text: 'Nenhuma Subida para produção em andamento ou agendada.', isError: false };
  const lines: string[] = [];
  for (const release of active) {
    lines.push(`## ${release.name}`, `${t.release.status[release.status]}${release.scheduledFor ? ` · ${release.scheduledFor}` : ''}`);
    for (const id of release.taskIds) {
      const task = snapshot.tasks.find((each) => each.id === id);
      lines.push(task ? `- ${cardOf(task)}${task.title}` : `- tarefa ${id}`);
    }
    lines.push('');
  }
  return { text: lines.join('\n').trim(), isError: false };
}

function searchBrain(snapshot: ReadSnapshot, args: Record<string, unknown>): ReadAnswer {
  const text = typeof args['texto'] === 'string' ? args['texto'].trim() : '';
  if (!text) return { text: 'Diga o assunto em "texto".', isError: true };
  const system = systemNamed(snapshot.systems, args['sistema']);
  if (system === null) return { text: `Nenhum sistema com o nome "${String(args['sistema'])}".`, isError: true };
  const found = pickNotes(snapshot.brain, { text, repositoryIds: [], ...(system ? { systemId: system.id } : {}) }, { max: MAX_NOTES, chars: 6000 });
  if (found.length === 0) return { text: 'O Cérebro não tem nada sobre isso ainda.', isError: false };
  return {
    text: found
      .map((note) => {
        const where = note.paths.length > 0 ? ` (${note.paths.join(', ')})` : '';
        const owner = note.systemId ? snapshot.systems.find((each) => each.id === note.systemId)?.name : undefined;
        return `- ${t.brain.kinds[note.kind]}${owner ? ` · ${owner}` : ''}: ${note.text}${where}`;
      })
      .join('\n'),
    isError: false,
  };
}

/** O piloto do card, ideia 2 (18/12): o resumo do card para o agente do VS Code começar. */
function currentCard(snapshot: ReadSnapshot, given: Record<string, unknown>): ReadAnswer {
  const said = typeof given['tarefa'] === 'string' ? given['tarefa'] : '';
  const task = said ? findTask(snapshot.tasks, said) : snapshot.tasks.find((each) => each.id === snapshot.focus?.taskId);
  if (!task) return { text: said ? `Não achei a tarefa "${said}" no Maestro.` : 'Nenhuma tarefa está aberta agora no Maestro. Diga o número do card.', isError: true };
  return { text: briefingOf(task, snapshot), isError: false };
}

/** Responde uma ferramenta pelo nome. `undefined` quando a ferramenta não existe. Segredos nunca saem. */
export function answerRead(snapshot: ReadSnapshot, name: string, args: unknown): ReadAnswer | undefined {
  const given = typeof args === 'object' && args !== null && !Array.isArray(args) ? (args as Record<string, unknown>) : {};
  const answer =
    name === 'minhas_tarefas'
      ? myTasks(snapshot, given)
      : name === 'ver_tarefa'
        ? showTask(snapshot, given)
        : name === 'card_atual'
          ? currentCard(snapshot, given)
        : name === 'o_que_sobe'
          ? whatShips(snapshot)
          : name === 'buscar_no_cerebro'
            ? searchBrain(snapshot, given)
            : undefined;
  return answer ? { ...answer, text: redactSecrets(answer.text), ...(answer.structured ? { structured: { ...answer.structured, title: redactSecrets(answer.structured.title) } } : {}) } : undefined;
}
