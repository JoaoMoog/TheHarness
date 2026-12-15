import type { Task } from '../model';
import { cleanText, isRecord, jsonIn } from '../checkin/answers';

/**
 * Especificação antes do código (ideia 4, 15/12): antes de o agente de código
 * mexer em nada, o Maestro escreve uma especificação curta a partir do card (o
 * que muda, o que não muda, quando está pronto, os arquivos que vai tocar e os
 * passos). A pessoa corrige e aprova num modal; só então o agente começa, e ele
 * segue a especificação. No fim, a revisão mostra o prometido ao lado do feito.
 *
 * É o jeito "especificação primeiro" (GitHub Spec Kit), em pequeno: uma folha,
 * não um documento.
 */

export interface TaskSpec {
  status: 'writing' | 'ready' | 'approved' | 'failed';
  /** Quando foi escrita (ou começou a ser). */
  at: string;
  /** O que muda, uma frase por item. */
  changes: string[];
  /** O que não pode mudar. */
  keeps: string[];
  /** Os critérios de pronto. Ao aprovar, viram os critérios da tarefa (aba Qualidade). */
  done: string[];
  /** Os arquivos que o agente vai tocar, como "repositório:caminho" ou só o caminho. */
  files: string[];
  /** O plano, em passos curtos. */
  steps: string[];
  /** Quem escreveu: a IA (pelo Copilot) ou as regras, sem ela. */
  by: 'ai' | 'rules';
  approvedAt?: string;
  credits?: number;
  model?: string;
  /** O que a pessoa pediu para mudar na versão anterior ("Pedir outra versão"). */
  asked?: string;
  problem?: string;
}

/** O que vai para a tela e para o agente: só as listas. */
export type SpecLists = Pick<TaskSpec, 'changes' | 'keeps' | 'done' | 'files' | 'steps'>;

export const SPEC_LIMITS = { item: 240, changes: 6, keeps: 5, done: 8, files: 12, steps: 8 } as const;

const listOf = (value: unknown, max: number): string[] =>
  (Array.isArray(value) ? value : [])
    .map((item) => cleanText(item, SPEC_LIMITS.item, { oneLine: true }))
    .filter((item) => item.length > 0)
    .filter((item, index, all) => all.indexOf(item) === index)
    .slice(0, max);

/** As listas limpas: sem vazios, sem repetidos, curtas. Usado na resposta da IA e no que a pessoa editou. */
export function cleanSpec(value: Partial<Record<keyof SpecLists, unknown>>): SpecLists {
  return {
    changes: listOf(value.changes, SPEC_LIMITS.changes),
    keeps: listOf(value.keeps, SPEC_LIMITS.keeps),
    done: listOf(value.done, SPEC_LIMITS.done),
    files: listOf(value.files, SPEC_LIMITS.files),
    steps: listOf(value.steps, SPEC_LIMITS.steps),
  };
}

/** A resposta da IA, conferida: precisa dizer o que muda e quando está pronto. `null` quando não serve. */
export function readSpecAnswer(raw: unknown): SpecLists | null {
  const parsed = typeof raw === 'string' ? jsonIn(raw) : raw;
  if (!isRecord(parsed)) return null;
  const spec = cleanSpec(parsed);
  return spec.changes.length > 0 && spec.done.length > 0 ? spec : null;
}

/**
 * A especificação sem IA, pelo que o app já sabe: o título vira o que muda, os
 * critérios do card viram o pronto, os arquivos que a pré-validação apontou
 * viram os que serão tocados.
 */
export function specByRules(task: Pick<Task, 'title' | 'summary' | 'acceptance' | 'prevalidation' | 'reproduction'>): SpecLists {
  const files = [
    ...(task.prevalidation?.findings ?? []).flatMap((finding) => (finding.path ? [finding.repository ? `${finding.repository}:${finding.path}` : finding.path] : [])),
    ...(task.reproduction?.where ?? []).flatMap((point) => (point.path ? [point.repository ? `${point.repository}:${point.path}` : point.path] : [])),
  ];
  const done = task.acceptance && task.acceptance.length > 0 ? task.acceptance : (task.prevalidation?.cardDraft?.acceptance ?? []);
  return cleanSpec({
    changes: [task.title],
    keeps: [],
    done: done.length > 0 ? done : [task.title],
    files,
    steps: [],
  });
}

/** O texto que vai junto para o agente de código: as listas, numeradas, para ele seguir. */
export function specForAgent(spec: SpecLists): string {
  const block = (title: string, items: readonly string[]): string[] => (items.length === 0 ? [] : [title, ...items.map((item, index) => `${index + 1}. ${item}`), '']);
  return [
    ...block('O que muda:', spec.changes),
    ...block('O que NÃO muda (não mexa nisso):', spec.keeps),
    ...block('Pronto quando:', spec.done),
    ...block('Arquivos que você vai tocar:', spec.files),
    ...block('Plano:', spec.steps),
  ]
    .join('\n')
    .trim();
}

/** A especificação como texto para o card ou o pull request: Markdown simples. */
export function specAsText(spec: SpecLists, heading: string, labels: { changes: string; keeps: string; done: string; files: string; steps: string }): string {
  const block = (title: string, items: readonly string[], check = false): string[] => (items.length === 0 ? [] : ['', `**${title}**`, ...items.map((item) => (check ? `- [ ] ${item}` : `- ${item}`))]);
  return [
    `### ${heading}`,
    ...block(labels.changes, spec.changes),
    ...block(labels.keeps, spec.keeps),
    ...block(labels.done, spec.done, true),
    ...block(labels.files, spec.files.map((file) => `\`${file}\``)),
    ...block(labels.steps, spec.steps),
  ].join('\n');
}

/** A especificação valendo para o agente: só a aprovada. */
export const approvedSpec = (task: Pick<Task, 'spec'>): TaskSpec | undefined => (task.spec?.status === 'approved' ? task.spec : undefined);

/** O nome de um arquivo, sem o repositório e sem as pastas, em minúsculas: para comparar o prometido com o feito. */
const baseName = (file: string): string => (file.split(':').pop() ?? file).split(/[\\/]/).pop()!.toLowerCase();
/** O caminho sem o repositório, em minúsculas. */
const pathOf = (file: string): string => (file.includes(':') ? file.slice(file.indexOf(':') + 1) : file).replace(/\\/g, '/').toLowerCase();

const sameFile = (promised: string, touched: string): boolean => {
  const a = pathOf(promised);
  const b = pathOf(touched);
  // A IA às vezes diz só o nome do arquivo; o Git diz o caminho inteiro.
  return a === b || b.endsWith(`/${a}`) || a.endsWith(`/${b}`) || (!a.includes('/') && baseName(a) === baseName(b));
};

/** Um arquivo de teste: numa pasta de testes, ou com o nome de teste (.test.ts, _test.go, JurosTests.cs). */
const TEST_FILE = /(^|\/)(tests?|__tests__|specs?)(\/|$)|[._-](test|spec)s?\.\w+$|tests?\.cs$/i;

/** Prometido × feito, arquivo por arquivo. */
export interface SpecVsDone {
  /** Os prometidos que o agente tocou. */
  kept: string[];
  /** Os prometidos que ficaram sem mexer. */
  missing: string[];
  /** Os tocados que a especificação não dizia: o agente saiu do combinado. */
  extra: string[];
  /** Os critérios de pronto, para a pessoa conferir ao lado do "confira" do agente. */
  done: string[];
}

/** Compara os arquivos da especificação com os que a correção mudou. Testes tocados a mais não contam como sair do combinado. */
export function specVsDone(spec: Pick<TaskSpec, 'files' | 'done'>, changed: readonly string[]): SpecVsDone {
  const kept = spec.files.filter((promised) => changed.some((touched) => sameFile(promised, touched)));
  const missing = spec.files.filter((promised) => !kept.includes(promised));
  const extra = changed.filter((touched) => !spec.files.some((promised) => sameFile(promised, touched))).filter((touched) => !TEST_FILE.test(pathOf(touched)));
  return { kept, missing, extra, done: spec.done };
}

/**
 * Os critérios de pronto da tarefa: os do card e os da especificação aprovada
 * que o card não tem. É o que a aba Qualidade transforma em testes.
 */
export function criteriaOf(task: Pick<Task, 'acceptance' | 'spec'>): string[] {
  const fromCard = task.acceptance ?? [];
  const known = new Set(fromCard.map((line) => line.trim().toLowerCase()));
  const fromSpec = (approvedSpec(task)?.done ?? []).filter((line) => !known.has(line.trim().toLowerCase()));
  return [...fromCard, ...fromSpec];
}
