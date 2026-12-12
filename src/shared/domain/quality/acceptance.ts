import { cleanText, isRecord, jsonIn } from '../checkin/answers';
import { redactSecrets } from '../../kernel/redact';
import type { Task } from '../model';
import type { AcceptanceFile, AcceptanceScenario } from './model';

/**
 * "Critérios viram testes antes do código": cada critério de aceite do card
 * vira um cenário (dado que… quando… então…) e, com a IA lendo o código, um
 * teste automático no estilo do repositório, que ainda falha. Quem programa
 * (a pessoa ou o agente) faz até ele passar.
 *
 * Variável CRITERIOS_VIRAM_TESTES: "ao-comecar" (padrão) escreve quando a
 * tarefa começa; "propor" só pelo botão; "desligado" esconde.
 */

export type AcceptanceMode = 'ao-comecar' | 'propor' | 'desligado';

export function acceptanceModeOf(value: string | undefined): AcceptanceMode {
  const said = value?.trim().toLowerCase();
  return said === 'propor' || said === 'desligado' ? said : 'ao-comecar';
}

const MAX_SCENARIOS = 20;
const MAX_FILES = 6;
const MAX_CONTENT = 40_000;
const MAX_LINE = 400;

/** Um caminho de arquivo de teste aceitável: relativo, sem subir pastas, e com cara de teste. */
const TEST_LIKE = /(^|\/)(tests?|__tests__|specs?|features?)(\/|$)|[._-](test|spec)s?\.[a-z]+$|Tests?\.(cs|java|kt|py|ts|js|go)$|^test_[^/]+\.py$|\/test_[^/]+\.py$|_test\.(go|py)$|\.feature$/i;

export function safeTestPath(path: string): string | null {
  const clean = path.trim().replaceAll('\\', '/').replace(/^\.\/+/, '');
  if (!clean || clean.length > 240) return null;
  if (clean.startsWith('/') || /^[a-z]:/i.test(clean)) return null;
  if (clean.split('/').some((part) => part === '..' || part === '' || part === '.git')) return null;
  if (!TEST_LIKE.test(clean)) return null;
  return clean;
}

const line = (value: unknown): string => redactSecrets(cleanText(value, MAX_LINE, { oneLine: true }));

export interface AcceptanceAnswer {
  framework?: string;
  scenarios: AcceptanceScenario[];
  files: AcceptanceFile[];
  credits: number;
  model: string;
}

/** O que a IA respondeu, conferido: sem cenário não vale; um arquivo fora de um repositório da tarefa, ou com caminho estranho, sai. */
export function readAcceptanceAnswer(raw: unknown, repositories: readonly string[]): Omit<AcceptanceAnswer, 'credits' | 'model'> | null {
  const answer = typeof raw === 'string' ? jsonIn(raw) : raw;
  if (!isRecord(answer)) return null;
  const scenarios = (Array.isArray(answer['scenarios']) ? answer['scenarios'] : [])
    .flatMap((entry): AcceptanceScenario[] => {
      if (!isRecord(entry)) return [];
      const scenario = { criterion: line(entry['criterion']), given: line(entry['given']), when: line(entry['when']), then: line(entry['then']) };
      return scenario.then && (scenario.given || scenario.when) ? [scenario] : [];
    })
    .slice(0, MAX_SCENARIOS);
  if (scenarios.length === 0) return null;
  const seen = new Set<string>();
  const files = (Array.isArray(answer['files']) ? answer['files'] : [])
    .flatMap((entry): AcceptanceFile[] => {
      if (!isRecord(entry) || typeof entry['content'] !== 'string') return [];
      const repository = repositories.find((name) => name === entry['repository']) ?? (repositories.length === 1 ? repositories[0] : undefined);
      const path = typeof entry['path'] === 'string' ? safeTestPath(entry['path']) : null;
      const content = entry['content'];
      if (!repository || !path || !content.trim() || content.length > MAX_CONTENT || seen.has(`${repository}:${path}`)) return [];
      seen.add(`${repository}:${path}`);
      return [{ repository, path, content: content.endsWith('\n') ? content : `${content}\n` }];
    })
    .slice(0, MAX_FILES);
  const framework = cleanText(answer['framework'], 60, { oneLine: true });
  return { ...(framework ? { framework } : {}), scenarios, files };
}

/**
 * Sem a IA (ou num sistema em que ela não pode ler o código): os cenários
 * saem das próprias frases dos critérios, para a pessoa completar. Sem
 * arquivos de teste: escrever um teste no estilo do repositório pede ler o
 * código.
 */
export function scenariosFromCriteria(acceptance: readonly string[], words: { given: string; when: (criterion: string) => string }): AcceptanceScenario[] {
  return acceptance
    .map((criterion) => criterion.trim())
    .filter(Boolean)
    .slice(0, MAX_SCENARIOS)
    .map((criterion) => {
      // "Dado que X, quando Y, então Z" já escrito no card fica como está.
      const match = /^dad[oa]s?\s+(?:que\s+)?(.+?),?\s+quando\s+(.+?),?\s+ent[ãa]o\s+(.+)$/i.exec(criterion);
      if (match) return { criterion, given: match[1]!, when: match[2]!, then: match[3]! };
      return { criterion, given: words.given, when: words.when(criterion), then: criterion };
    });
}

/** Os cenários como texto Gherkin, para copiar ou para ir junto com o agente que programa. */
export function gherkin(scenarios: readonly AcceptanceScenario[], words: { feature: string; scenario: string; given: string; when: string; then: string }): string {
  return [
    `${words.feature}`,
    ...scenarios.flatMap((scenario, index) => [
      '',
      `  ${words.scenario} ${index + 1}: ${scenario.criterion}`,
      `    ${words.given} ${scenario.given}`,
      `    ${words.when} ${scenario.when}`,
      `    ${words.then} ${scenario.then}`,
    ]),
  ].join('\n');
}

/** Para o agente que programa: os critérios já em teste, como frases. */
export function acceptanceLines(task: Pick<Task, 'quality'>): string[] {
  const acceptance = task.quality?.acceptance;
  if (acceptance?.status !== 'done') return [];
  return acceptance.scenarios.map((scenario) => `${scenario.criterion}: ${scenario.given} / ${scenario.when} / ${scenario.then}`);
}
