import { redactSecrets } from '../../kernel/redact';
import { t } from '../../presentation/textos';
import type { ServiceKey } from './catalog';

/**
 * O que o ensaio mostra: o pedido que iria lá fora, em palavras. Lê só os
 * argumentos que o próprio app montou; um formato que mudou vira uma frase
 * genérica, nunca um erro.
 */

export interface WriteDescription {
  title: string;
  details: string[];
}

const MAX_TEXT = 280;

/** Um texto curto, sem marcação e sem segredo nenhum. */
export function shortText(value: unknown, max = MAX_TEXT): string {
  const plain = String(value ?? '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, ' · ')
    .trim();
  const safe = redactSecrets(plain);
  return safe.length > max ? `${safe.slice(0, max - 1)}…` : safe;
}

const record = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' ? (value as Record<string, unknown>) : {});
const str = (value: unknown): string => (typeof value === 'string' ? value : value === undefined || value === null ? '' : String(value));
const num = (value: unknown): number => (typeof value === 'number' ? value : Number(value) || 0);

/** O nome de um campo do Azure como a pessoa o vê ("System.State" vira "State"). */
const fieldName = (path: string): string => path.replace(/^\/fields\//, '').split('.').pop() ?? path;

function fieldLines(changes: unknown): string[] {
  if (!Array.isArray(changes)) return [];
  return changes
    .map(record)
    .filter((change) => typeof change['path'] === 'string')
    .slice(0, 6)
    .map((change) => t.proof.write.field(fieldName(str(change['path'])), shortText(change['value'], 120)));
}

export interface DescribeContext {
  /** O nome de uma conversa do Teams, pelo id (o grupo de homologação). */
  chatName?: (chatId: string) => string | undefined;
}

export function describeWrite(service: ServiceKey, method: string, args: readonly unknown[], context: DescribeContext = {}): WriteDescription {
  const w = t.proof.write;
  const a = args;
  switch (`${service}.${method}`) {
    case 'azure.createCard': {
      const fields = fieldLines(a[3]);
      const title = record((Array.isArray(a[3]) ? a[3] : []).map(record).find((change) => str(change['path']).endsWith('System.Title')))['value'];
      return { title: w.createCard(str(a[2]), str(a[1]), shortText(title, 100)), details: fields.filter((line) => !line.startsWith('Title:')) };
    }
    case 'azure.changeCard':
      return { title: w.changeCard(num(a[1])), details: fieldLines(a[2]) };
    case 'azure.saveComment':
      return { title: w.comment(num(a[2])), details: [w.text(shortText(a[3]))] };
    case 'azure.deleteComment':
      return { title: w.deleteComment(num(a[2])), details: [] };
    case 'azure.attachFile': {
      const file = record(a[3]);
      return { title: w.attach(num(a[2]), str(file['name'])), details: file['comment'] ? [w.text(shortText(file['comment']))] : [] };
    }
    case 'azure.saveWikiPage':
      return { title: w.wiki(str(a[3])), details: [w.text(shortText(a[4]))] };
    case 'azure.createPullRequest': {
      const input = record(a[3]);
      const reviewers = Array.isArray(input['reviewers']) ? (input['reviewers'] as unknown[]).map(str).filter(Boolean) : [];
      return {
        title: w.pr(str(input['source']).replace(/^refs\/heads\//, ''), str(input['target']).replace(/^refs\/heads\//, ''), str(a[2])),
        details: [shortText(input['title'], 160), ...(input['description'] ? [w.text(shortText(input['description']))] : []), ...(reviewers.length > 0 ? [w.reviewers(reviewers.join(', '))] : [])],
      };
    }
    case 'azure.setAutoComplete':
      return { title: w.prAuto(num(a[3]), true), details: [] };
    case 'azure.clearAutoComplete':
      return { title: w.prAuto(num(a[3]), false), details: [] };
    case 'azure.abandonPullRequest':
      return { title: w.prAbandon(num(a[3])), details: [] };
    case 'azure.pullRequestThread':
      return { title: w.prComment(num(a[3])), details: [w.text(shortText(record(a[4])['text']))] };
    case 'azure.voteOnPullRequest': {
      const input = record(a[1]);
      return { title: w.prVote(num(input['pullRequestId']), w.vote[String(num(input['vote']))] ?? String(input['vote'])), details: [] };
    }
    case 'azure.runPipeline': {
      const input = record(a[3]);
      const skip = Array.isArray(input['stagesToSkip']) ? (input['stagesToSkip'] as unknown[]).map(str).filter(Boolean) : [];
      return { title: w.runPipeline(num(a[2]), str(input['branch'])), details: skip.length > 0 ? [w.skipped(skip.join(', '))] : [] };
    }
    case 'azure.runPipelineWith': {
      const input = record(a[3]);
      const parameters = Object.entries(record(input['parameters'])).map(([key, value]) => `${key}=${shortText(value, 60)}`);
      return { title: w.runPipeline(num(a[2]), str(input['branch'])), details: parameters.length > 0 ? [w.parameters(parameters.join(', '))] : [] };
    }
    case 'azure.ensureScheduler':
      return { title: w.scheduler(str(a[1])), details: [] };
    case 'azure.queueScheduler':
      return { title: w.queueScheduler(num(record(a[3])['delayMinutes'])), details: [] };
    case 'azure.cancelRun':
      return { title: w.cancelRun(num(a[2])), details: [] };
    case 'azure.createHomologNotice': {
      const input = record(a[2]);
      return { title: w.homologNotice(str(input['start']), str(input['end'])), details: input['reason'] ? [w.text(shortText(input['reason']))] : [] };
    }
    case 'azure.endHomologNotice':
      return { title: w.endHomologNotice(num(a[2])), details: a[3] ? [w.text(shortText(a[3]))] : [] };
    case 'teams.postToChat': {
      const input = record(a[0]);
      const chatId = str(input['chatId']);
      const file = record(input['file']);
      return {
        title: w.teamsPost(context.chatName?.(chatId) ?? chatId),
        details: [w.text(shortText(input['html'], 400)), ...(file['name'] ? [w.file(str(file['name']))] : [])],
      };
    }
    case 'teams.shareFile':
      return { title: w.teamsFile(str(record(a[0])['name'])), details: [] };
    case 'calendar.blockTime': {
      const input = record(a[0]);
      return { title: w.calendarBlock(shortText(input['subject'], 100)), details: [`${str(input['start'])} → ${str(input['end'])}`] };
    }
    case 'calendar.endBlock':
      return { title: w.calendarEnd, details: [] };
    case 'cloudformation.dryRun': {
      // Os nomes dos parâmetros, nunca os valores: podem ser de produção.
      const input = record(a[0]);
      const names = Object.keys(record(input['parameters']));
      return {
        title: w.changeSet(str(input['stack']) || '?', str(input['region']) || '?'),
        details: [w.changeSetKept, ...(input['sam'] ? [w.sam] : []), ...(names.length > 0 ? [w.parameterNames(names.slice(0, 12).join(', '))] : [])],
      };
    }
    default: {
      if (service === 'repos') {
        const input = record(a[0]);
        const branch = str(input['branch'] ?? input['name']);
        return { title: w.push(branch || '?'), details: input['message'] ? [w.text(shortText(input['message'], 160))] : [] };
      }
      return { title: w.other(`${service}.${method}`), details: [] };
    }
  }
}
