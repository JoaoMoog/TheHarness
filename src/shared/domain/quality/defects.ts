/**
 * "Defeitos plantados" (18/12, plano da visão de subidas; teste de mutação):
 * a nota dos testes de uma tarefa não é quantas linhas eles passam, é quantos
 * defeitos eles pegam. O Maestro troca, numa pasta à parte, um sinal de cada
 * vez nas linhas que a tarefa mudou (">" por ">=", "&&" por "||", true
 * por false), roda os testes e vê se algum reclama. Um defeito que passa
 * calado é um teste que falta.
 *
 * Teste escrito olhando o código tende a aceitar o defeito que está nele (o
 * "efeito de desorientação" do ISSTA 2026): por isso os testes da tarefa
 * nascem dos critérios do card, e esta nota confere se eles servem.
 *
 * Aqui ficam as regras puras: quais linhas dá para mexer, quais trocas e a
 * nota. Quem planta e roda é o adaptador do Git.
 */

/** Uma troca que vira um defeito: o que procura, o que põe no lugar. */
interface Swap {
  find: RegExp;
  put: string;
  label: string;
}

/** As trocas, da mais comum de virar bug para a menos. Com espaços em volta, para não pegar "=>" nem "->". */
const SWAPS: readonly Swap[] = [
  { find: / === /, put: ' !== ', label: '=== → !==' },
  { find: / !== /, put: ' === ', label: '!== → ===' },
  { find: / >= /, put: ' > ', label: '>= → >' },
  { find: / <= /, put: ' < ', label: '<= → <' },
  { find: / > /, put: ' >= ', label: '> → >=' },
  { find: / < /, put: ' <= ', label: '< → <=' },
  { find: / && /, put: ' || ', label: '&& → ||' },
  { find: / \|\| /, put: ' && ', label: '|| → &&' },
  { find: / == /, put: ' != ', label: '== → !=' },
  { find: / != /, put: ' == ', label: '!= → ==' },
  { find: /\btrue\b/, put: 'false', label: 'true → false' },
  { find: /\bfalse\b/, put: 'true', label: 'false → true' },
  { find: / \+ /, put: ' - ', label: '+ → -' },
  { find: / - /, put: ' + ', label: '- → +' },
];

/** Quantos defeitos, no máximo: cada um roda os testes inteiros. */
export const DEFECTS_MAX = 8;
/** Daqui para cima, a nota é boa. */
export const DEFECTS_GOOD = 0.8;

/** Uma linha que a tarefa mudou, como está na branch. */
export interface ChangedLine {
  file: string;
  /** O número da linha no arquivo, a partir de 1. */
  line: number;
  text: string;
}

/** Um defeito para plantar: onde, a linha como está e como fica. */
export interface Defect {
  file: string;
  line: number;
  before: string;
  after: string;
  label: string;
}

/** Arquivos de teste, gerados ou que não são código: ali não se planta nada. */
const NOT_CODE = /(^|\/)(tests?|__tests__|spec|specs|e2e|fixtures?|mocks?|migrations?|dist|build|bin|obj|node_modules)(\/|$)|\.(test|spec)\.[a-z]+$|Tests?\.[a-z]+$|\.(md|json|ya?ml|xml|csproj|sln|lock|txt|sql|css|scss|html|svg|png|jpg)$/i;
/** Linhas que não valem: comentários, imports, textos de log. */
const SKIP_LINE = /^\s*(\/\/|\/\*|\*|#|import |using |export \{|console\.|logger\.|log\.)/;

/** As linhas que a branch acrescenta, por arquivo, lidas de um diff unificado (git diff base...branch). */
export function changedLines(diff: string): ChangedLine[] {
  const out: ChangedLine[] = [];
  let file = '';
  let line = 0;
  for (const raw of diff.split(/\r?\n/)) {
    if (raw.startsWith('+++ ')) {
      const path = raw.slice(4).trim();
      file = path === '/dev/null' ? '' : path.replace(/^b\//, '');
      continue;
    }
    if (raw.startsWith('--- ')) continue;
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw);
    if (hunk) {
      line = Number(hunk[1]);
      continue;
    }
    if (!file || line === 0) continue;
    if (raw.startsWith('+')) {
      out.push({ file, line, text: raw.slice(1) });
      line += 1;
    } else if (!raw.startsWith('-') && !raw.startsWith('\\')) {
      line += 1;
    }
  }
  return out;
}

/** Fora de aspas: a troca não pode cair dentro de um texto. */
function outsideStrings(text: string, index: number): boolean {
  const before = text.slice(0, index);
  return [`'`, `"`, '`'].every((quote) => (before.split(quote).length - 1) % 2 === 0);
}

/**
 * Os defeitos para plantar: um por linha, espalhados pelos arquivos (um de
 * cada arquivo antes de repetir), até `max`.
 */
export function planDefects(lines: readonly ChangedLine[], max = DEFECTS_MAX): Defect[] {
  const byFile = new Map<string, Defect[]>();
  for (const each of lines) {
    if (NOT_CODE.test(each.file) || SKIP_LINE.test(each.text) || each.text.trim().length < 4) continue;
    for (const swap of SWAPS) {
      const match = swap.find.exec(each.text);
      if (!match || !outsideStrings(each.text, match.index)) continue;
      const after = each.text.slice(0, match.index) + swap.put + each.text.slice(match.index + match[0].length);
      const list = byFile.get(each.file) ?? [];
      list.push({ file: each.file, line: each.line, before: each.text, after, label: swap.label });
      byFile.set(each.file, list);
      break;
    }
  }
  const out: Defect[] = [];
  const queues = [...byFile.values()];
  while (out.length < max && queues.some((queue) => queue.length > 0)) {
    for (const queue of queues) {
      const next = queue.shift();
      if (next && out.length < max) out.push(next);
    }
  }
  return out;
}

/** O que voltou de plantar os defeitos numa pasta à parte. */
export interface DefectRun {
  /** Os testes antes de plantar nada: se já falham, não dá para dar nota. */
  baseline: 'passed' | 'failed' | 'not-run';
  command?: string;
  reason?: 'no-command' | 'timeout' | 'no-lines';
  defects: Array<Defect & { caught: boolean }>;
}

/** A nota guardada na tarefa. */
export interface DefectScore {
  at: string;
  status: 'running' | 'done' | 'failed';
  /** Por repositório: o que voltou. */
  runs: Array<DefectRun & { repository: string }>;
  problem?: string;
}

/** Quantos foram plantados e quantos os testes pegaram, somando os repositórios. */
export function defectTotals(score: Pick<DefectScore, 'runs'> | undefined): { planted: number; caught: number } {
  const all = (score?.runs ?? []).filter((run) => run.baseline === 'passed').flatMap((run) => run.defects);
  return { planted: all.length, caught: all.filter((each) => each.caught).length };
}

/** Como a nota fica no portão: boa, fraca, os testes já falhavam, ou não dá para dizer. */
export function defectTone(score: DefectScore | undefined): 'ok' | 'warn' | 'fail' | 'none' {
  if (!score || score.status === 'running') return 'none';
  if (score.status === 'failed' || score.runs.some((run) => run.baseline === 'failed')) return 'fail';
  const { planted, caught } = defectTotals(score);
  if (planted === 0) return 'none';
  return caught / planted >= DEFECTS_GOOD ? 'ok' : 'warn';
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const short = (value: unknown, max = 400): string => (typeof value === 'string' ? value.slice(0, max) : '');

/** Lê a nota do arquivo de dados; uma que rodava quando o app fechou volta como falha. */
export function readDefectScore(value: unknown, closed: string): DefectScore | undefined {
  if (!isRecord(value) || typeof value['at'] !== 'string') return undefined;
  const runs = (Array.isArray(value['runs']) ? value['runs'] : []).filter(isRecord).slice(0, 20).map((run): DefectRun & { repository: string } => ({
    repository: short(run['repository'], 200),
    baseline: run['baseline'] === 'passed' ? 'passed' : run['baseline'] === 'failed' ? 'failed' : 'not-run',
    ...(short(run['command']) ? { command: short(run['command']) } : {}),
    ...(run['reason'] === 'no-command' || run['reason'] === 'timeout' || run['reason'] === 'no-lines' ? { reason: run['reason'] as DefectRun['reason'] } : {}),
    defects: (Array.isArray(run['defects']) ? run['defects'] : []).filter(isRecord).slice(0, DEFECTS_MAX * 2).map((each) => ({
      file: short(each['file']),
      line: typeof each['line'] === 'number' ? each['line'] : 0,
      before: short(each['before']),
      after: short(each['after']),
      label: short(each['label'], 40),
      caught: each['caught'] === true,
    })),
  }));
  const running = value['status'] === 'running';
  const status = running ? 'failed' : value['status'] === 'failed' ? 'failed' : 'done';
  const problem = running ? closed : short(value['problem']) || undefined;
  return { at: value['at'], status, runs, ...(problem ? { problem } : {}) };
}
