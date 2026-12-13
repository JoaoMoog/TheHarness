import type { AgentId } from './model';
import { isRecord, jsonIn } from '../checkin/answers';

/**
 * A prova dos agentes: casos guardados com o que se espera de cada agente,
 * para saber se uma troca de modelo, de raciocínio ou de prompt melhorou ou
 * piorou antes de ela valer para todos. Aqui ficam só as regras puras: o
 * formato de um caso, a conferência da resposta, a nota, a "versão" de um
 * agente e a comparação entre duas rodadas. Quem roda é
 * `application/ai/agent-proof`; o comando é `npm run prova:agentes`.
 *
 * Cada rodada gasta créditos de verdade do Copilot da pessoa, então nada aqui
 * roda sozinho: só quando alguém pede.
 */

/** Os agentes que têm prova. Os nomes são os da tela Agentes (`AgentId`). */
export const PROOF_AGENTS = ['organizer', 'prevalidator', 'code-reviewer', 'pipeline-explainer'] as const satisfies readonly AgentId[];
export type ProofAgent = (typeof PROOF_AGENTS)[number];

/** O arquivo de casos de cada agente, em `tests/eval/agentes/`. */
export const PROOF_FILES: Readonly<Record<ProofAgent, string>> = {
  organizer: 'organizador.json',
  prevalidator: 'pre-validacao.json',
  'code-reviewer': 'revisao.json',
  'pipeline-explainer': 'falha-pipeline.json',
};

/** Como a pessoa chama cada agente, para o relatório. */
export const PROOF_AGENT_NAMES: Readonly<Record<ProofAgent, string>> = {
  organizer: 'Organizador',
  prevalidator: 'Pré-validação',
  'code-reviewer': 'Revisor de código',
  'pipeline-explainer': 'Explica a falha do pipeline',
};

/* ------------------------------------------------------------- os casos */

/**
 * Uma conferência da resposta, escrita no arquivo do caso em português:
 *
 * - `campo`: onde olhar, como "kind", "summary" ou "findings[].text" (o `[]` pega cada item da lista);
 * - `igual` ou `umDe`: o valor certo (ou um dos certos);
 * - `fala` (todas as palavras), `falaUma` (pelo menos uma) e `naoFala` (nenhuma): sem diferença de acento nem de maiúscula;
 * - `minimo` e `maximo`: quantos itens a lista tem;
 * - `algumItem` e `nenhumItem`: conferências que valem para um item da lista (pelo menos um, ou nenhum);
 * - `peso` (1 se não disser) e `porque` (o que a conferência quer dizer, para o relatório).
 */
export interface ProofCheck {
  campo: string;
  igual?: unknown;
  umDe?: unknown[];
  fala?: string[];
  falaUma?: string[];
  naoFala?: string[];
  minimo?: number;
  maximo?: number;
  algumItem?: ProofCheck[];
  nenhumItem?: ProofCheck[];
  peso?: number;
  porque?: string;
}

/** Um caso da prova: o que vai para o agente (`entrada`, diferente para cada agente) e o que se espera dele. */
export interface ProofCase {
  id: string;
  titulo: string;
  entrada: Record<string, unknown>;
  /** As conferências exatas, que não gastam nada. */
  confere?: ProofCheck[];
  /** O que uma boa resposta tem, em frases: um modelo barato dá a nota a partir disto. */
  boaResposta?: string[];
}

/** Os casos de um arquivo, conferidos: um caso mal escrito é dito pelo nome, não ignorado. */
export function readProofCases(raw: unknown, file: string): ProofCase[] {
  if (!Array.isArray(raw)) throw new Error(`${file}: o arquivo precisa ser uma lista de casos`);
  const seen = new Set<string>();
  return raw.map((item, index) => {
    const where = `${file}, caso ${index + 1}`;
    if (!item || typeof item !== 'object') throw new Error(`${where}: não é um caso`);
    const one = item as Partial<ProofCase>;
    if (typeof one.id !== 'string' || !one.id.trim()) throw new Error(`${where}: falta "id"`);
    if (seen.has(one.id)) throw new Error(`${where}: o id "${one.id}" se repete`);
    seen.add(one.id);
    if (typeof one.titulo !== 'string' || !one.titulo.trim()) throw new Error(`${where} (${one.id}): falta "titulo"`);
    if (!one.entrada || typeof one.entrada !== 'object') throw new Error(`${where} (${one.id}): falta "entrada"`);
    const checks = one.confere ?? [];
    const rubric = one.boaResposta ?? [];
    if (!Array.isArray(checks) || !Array.isArray(rubric)) throw new Error(`${where} (${one.id}): "confere" e "boaResposta" são listas`);
    if (checks.length === 0 && rubric.length === 0) throw new Error(`${where} (${one.id}): diga o que se espera em "confere" ou "boaResposta"`);
    checks.forEach((check) => checkShape(check, `${where} (${one.id})`));
    return { id: one.id, titulo: one.titulo, entrada: one.entrada, confere: checks, boaResposta: rubric.map(String) };
  });
}

const CHECK_KEYS = new Set(['campo', 'igual', 'umDe', 'fala', 'falaUma', 'naoFala', 'minimo', 'maximo', 'algumItem', 'nenhumItem', 'peso', 'porque']);

function checkShape(check: unknown, where: string): void {
  if (!check || typeof check !== 'object') throw new Error(`${where}: uma conferência não é um objeto`);
  const one = check as Record<string, unknown>;
  const unknownKey = Object.keys(one).find((key) => !CHECK_KEYS.has(key));
  if (unknownKey) throw new Error(`${where}: "${unknownKey}" não é uma conferência conhecida`);
  if (typeof one['campo'] !== 'string') throw new Error(`${where}: toda conferência diz o "campo"`);
  for (const inner of ['algumItem', 'nenhumItem'] as const) {
    const list = one[inner];
    if (list !== undefined) {
      if (!Array.isArray(list)) throw new Error(`${where}: "${inner}" é uma lista de conferências`);
      list.forEach((each) => checkShape(each, where));
    }
  }
}

/* --------------------------------------------------- conferir a resposta */

/** Sem acento, sem maiúscula e com os espaços juntos: "Injeção  SQL" e "injecao sql" são o mesmo. */
export const plain = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/** Os valores de um campo: "findings[].text" dá o texto de cada achado; um campo que não existe dá lista vazia. */
export function valuesAt(value: unknown, path: string): unknown[] {
  let current: unknown[] = [value];
  for (const part of path.split('.').filter(Boolean)) {
    const each = part.endsWith('[]');
    const key = each ? part.slice(0, -2) : part;
    current = current.flatMap((item) => {
      const next = key === '' ? item : item && typeof item === 'object' ? (item as Record<string, unknown>)[key] : undefined;
      if (next === undefined) return [];
      if (each) return Array.isArray(next) ? next : [];
      return [next];
    });
  }
  return current;
}

const asText = (value: unknown): string => (typeof value === 'string' ? value : value === null || value === undefined ? '' : JSON.stringify(value));

/** Quantos itens: o tamanho da lista, quando o campo é uma lista só; senão quantos valores ele deu. */
const countOf = (values: unknown[]): number => (values.length === 1 && Array.isArray(values[0]) ? values[0].length : values.filter((each) => each !== null).length);

const same = (a: unknown, b: unknown): boolean => (typeof a === 'string' && typeof b === 'string' ? plain(a) === plain(b) : JSON.stringify(a) === JSON.stringify(b));

/** Se a resposta passa numa conferência. */
export function passes(answer: unknown, check: ProofCheck): boolean {
  const values = valuesAt(answer, check.campo);
  const text = plain(values.map(asText).join(' \n '));
  if (check.igual !== undefined && !(values.length > 0 && values.every((value) => same(value, check.igual)))) return false;
  if (check.umDe && !(values.length > 0 && values.every((value) => check.umDe!.some((option) => same(value, option))))) return false;
  if (check.fala && !check.fala.every((word) => text.includes(plain(word)))) return false;
  if (check.falaUma && !check.falaUma.some((word) => text.includes(plain(word)))) return false;
  if (check.naoFala && check.naoFala.some((word) => text.includes(plain(word)))) return false;
  if (check.minimo !== undefined && countOf(values) < check.minimo) return false;
  if (check.maximo !== undefined && countOf(values) > check.maximo) return false;
  const items = values.length === 1 && Array.isArray(values[0]) ? values[0] : values;
  if (check.algumItem && !items.some((item) => check.algumItem!.every((inner) => passes(item, inner)))) return false;
  if (check.nenhumItem && items.some((item) => check.nenhumItem!.every((inner) => passes(item, inner)))) return false;
  return true;
}

/** Como uma conferência aparece no relatório quando falha. */
export function describeCheck(check: ProofCheck): string {
  if (check.porque) return check.porque;
  const parts: string[] = [];
  if (check.igual !== undefined) parts.push(`= ${JSON.stringify(check.igual)}`);
  if (check.umDe) parts.push(`um de ${JSON.stringify(check.umDe)}`);
  if (check.fala) parts.push(`fala ${check.fala.map((word) => `"${word}"`).join(' e ')}`);
  if (check.falaUma) parts.push(`fala ${check.falaUma.map((word) => `"${word}"`).join(' ou ')}`);
  if (check.naoFala) parts.push(`não fala ${check.naoFala.map((word) => `"${word}"`).join(' nem ')}`);
  if (check.minimo !== undefined) parts.push(`pelo menos ${check.minimo}`);
  if (check.maximo !== undefined) parts.push(`no máximo ${check.maximo}`);
  if (check.algumItem) parts.push(`algum item: ${check.algumItem.map(describeCheck).join('; ')}`);
  if (check.nenhumItem) parts.push(`nenhum item: ${check.nenhumItem.map(describeCheck).join('; ')}`);
  return `${check.campo} ${parts.join(', ')}`.trim();
}

export interface CheckResult {
  /** De 0 a 1, pelo peso de cada conferência. */
  fraction: number;
  passed: number;
  total: number;
  failed: string[];
}

export function checkAnswer(answer: unknown, checks: readonly ProofCheck[]): CheckResult {
  let got = 0;
  let all = 0;
  let passed = 0;
  const failed: string[] = [];
  for (const check of checks) {
    const weight = check.peso ?? 1;
    all += weight;
    if (passes(answer, check)) {
      got += weight;
      passed += 1;
    } else {
      failed.push(describeCheck(check));
    }
  }
  return { fraction: all === 0 ? 1 : got / all, passed, total: checks.length, failed };
}

/* ---------------------------------------------------------------- a nota */

/**
 * A nota de um caso, de 0 a 10. Com as duas partes, metade vem das
 * conferências exatas e metade da nota do juiz; com uma só, ela vale tudo.
 * Uma resposta que não pôde ser lida tira 0.
 */
export function caseScore(parts: { valid: boolean; checks?: CheckResult; judge?: number }): number {
  if (!parts.valid) return 0;
  const checked = parts.checks && parts.checks.total > 0 ? parts.checks.fraction * 10 : undefined;
  const judged = parts.judge === undefined ? undefined : Math.max(0, Math.min(10, parts.judge));
  if (checked !== undefined && judged !== undefined) return round((checked + judged) / 2);
  return round(checked ?? judged ?? 0);
}

const round = (value: number, digits = 1): number => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

/** A nota que o juiz deu (0 a 10) e o porquê; `null` quando a resposta dele não pode ser lida. */
export function readJudgeAnswer(raw: unknown): { score: number; why: string } | null {
  const said = typeof raw === 'string' ? jsonIn(raw) : raw;
  if (!isRecord(said) || typeof said['score'] !== 'number' || !Number.isFinite(said['score'])) return null;
  return { score: Math.max(0, Math.min(10, said['score'])), why: typeof said['why'] === 'string' ? said['why'].trim().slice(0, 400) : '' };
}

/* ------------------------------------------------------------ as versões */

/**
 * A versão de um agente numa rodada: o modelo (com o raciocínio e o nível) e
 * a impressão do prompt. A impressão muda quando o texto mandado ao agente
 * muda (o prompt do app ou as regras da tela Agentes), com os mesmos casos.
 */
export interface ProofVersion {
  model: string;
  /** 8 letras que mudam quando o prompt muda. */
  prompt: string;
  /** Um nome livre para a rodada ("cache nas perguntas curtas"), quando quem rodou deu um. */
  label?: string;
}

/** FNV-1a de 32 bits em hexadecimal: basta para ver que o texto mudou, sem precisar do Node. */
export function fingerprint(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export const versionKey = (version: ProofVersion): string => `${version.model}|${version.prompt}`;

export const versionName = (version: ProofVersion): string =>
  `${version.model || 'auto'} · prompt ${version.prompt}${version.label ? ` · "${version.label}"` : ''}`;

/* ------------------------------------------------------------ as rodadas */

export interface ProofCaseResult {
  id: string;
  title: string;
  /** De 0 a 10. */
  score: number;
  valid: boolean;
  checks?: CheckResult;
  judge?: { score: number; why: string };
  /** Créditos do Copilot gastos pelo agente (1 crédito = US$ 0,01). */
  credits: number;
  /** Créditos gastos pelo juiz. */
  judgeCredits: number;
  seconds: number;
  /** O modelo que o Copilot disse que usou. */
  model: string;
  error?: string;
}

export interface ProofRun {
  at: string;
  agent: ProofAgent;
  version: ProofVersion;
  /** O modelo que deu as notas, quando houve juiz. */
  judgeModel?: string;
  cases: ProofCaseResult[];
  /** A média das notas, de 0 a 10. */
  score: number;
  credits: number;
  judgeCredits: number;
  seconds: number;
}

export function summarizeRun(run: Omit<ProofRun, 'score' | 'credits' | 'judgeCredits' | 'seconds'>): ProofRun {
  const sum = (pick: (each: ProofCaseResult) => number): number => run.cases.reduce((total, each) => total + pick(each), 0);
  return {
    ...run,
    score: run.cases.length === 0 ? 0 : round(sum((each) => each.score) / run.cases.length),
    credits: round(sum((each) => each.credits), 3),
    judgeCredits: round(sum((each) => each.judgeCredits), 3),
    seconds: round(sum((each) => each.seconds)),
  };
}

/** Lê o histórico (uma rodada por linha, JSON). Uma linha quebrada fica de fora. */
export function readHistory(text: string): ProofRun[] {
  return text
    .split('\n')
    .filter((line) => line.trim())
    .flatMap((line) => {
      try {
        const run = JSON.parse(line) as ProofRun;
        return run && typeof run.agent === 'string' && Array.isArray(run.cases) && run.version ? [run] : [];
      } catch {
        return [];
      }
    });
}

/**
 * A rodada para comparar com uma nova: a última do mesmo agente com outra
 * versão; sem nenhuma, a última com a mesma versão (para ver se a nota oscila).
 */
export function previousRun(history: readonly ProofRun[], run: ProofRun): ProofRun | undefined {
  const mine = history.filter((each) => each.agent === run.agent && each.at < run.at);
  const other = mine.filter((each) => versionKey(each.version) !== versionKey(run.version));
  return (other.length > 0 ? other : mine).at(-1);
}

/** Uma diferença de nota menor do que isto é o modelo oscilando, não melhora nem piora. */
export const SCORE_NOISE = 0.5;
/** Um custo que muda menos do que isto (em proporção) é igual. */
export const COST_NOISE = 0.1;

export interface ProofComparison {
  before: ProofRun;
  scoreDelta: number;
  /** Em proporção: 0,25 é 25% mais caro. `null` quando antes não custou nada. */
  costChange: number | null;
  verdict: 'better' | 'worse' | 'same';
  cost: 'cheaper' | 'pricier' | 'same';
  /** Casos que perderam (ou ganharam) pelo menos 2 pontos, só os que existem nas duas rodadas. */
  worse: Array<{ id: string; title: string; before: number; after: number }>;
  better: Array<{ id: string; title: string; before: number; after: number }>;
}

export function compareRuns(before: ProofRun, after: ProofRun): ProofComparison {
  const scoreDelta = round(after.score - before.score);
  const costChange = before.credits > 0 ? (after.credits - before.credits) / before.credits : null;
  const old = new Map(before.cases.map((each) => [each.id, each]));
  const moved = after.cases.flatMap((each) => {
    const was = old.get(each.id);
    return was ? [{ id: each.id, title: each.title, before: was.score, after: each.score }] : [];
  });
  return {
    before,
    scoreDelta,
    costChange,
    verdict: scoreDelta >= SCORE_NOISE ? 'better' : scoreDelta <= -SCORE_NOISE ? 'worse' : 'same',
    cost: costChange === null ? 'same' : costChange <= -COST_NOISE ? 'cheaper' : costChange >= COST_NOISE ? 'pricier' : 'same',
    worse: moved.filter((each) => each.after <= each.before - 2),
    better: moved.filter((each) => each.after >= each.before + 2),
  };
}

/* ------------------------------------------------------------ o relatório */

const number = (value: number, digits = 1): string => value.toFixed(digits).replace('.', ',');
/** 1 crédito = US$ 0,01. */
const dollars = (credits: number): string => `US$ ${number(credits / 100, 2)}`;
const credits = (value: number): string => `${number(value, value < 10 ? 2 : 1)} créditos (${dollars(value)})`;

const VERDICT: Record<ProofComparison['verdict'], string> = { better: 'melhorou', worse: 'piorou', same: 'ficou igual na nota' };
const COST: Record<ProofComparison['cost'], string> = { cheaper: 'mais barata', pricier: 'mais cara', same: 'com o mesmo custo' };

/** O relatório de uma rodada de um agente, em Markdown, com a comparação quando há uma rodada anterior. */
export function proofReport(run: ProofRun, comparison?: ProofComparison): string {
  const lines = [
    `## ${PROOF_AGENT_NAMES[run.agent]}`,
    '',
    `- Versão: ${versionName(run.version)}`,
    `- Nota: **${number(run.score)} de 10** em ${run.cases.length} casos.`,
    `- Custo do agente: ${credits(run.credits)}; por caso, ${credits(run.cases.length ? run.credits / run.cases.length : 0)}.`,
    ...(run.judgeModel ? [`- Custo do juiz (${run.judgeModel}): ${credits(run.judgeCredits)}.`] : ['- Sem juiz: só as conferências exatas.']),
    `- Tempo: ${number(run.seconds, 0)} s.`,
  ];
  if (comparison) {
    const before = comparison.before;
    const change = comparison.costChange === null ? '' : ` (${comparison.costChange >= 0 ? '+' : ''}${Math.round(comparison.costChange * 100)}%)`;
    lines.push(
      '',
      `Comparada com ${versionName(before.version)}, de ${before.at.slice(0, 16).replace('T', ' ')}: **${VERDICT[comparison.verdict]}** (${number(before.score)} → ${number(run.score)}) e ficou **${COST[comparison.cost]}** (${credits(before.credits)} → ${credits(run.credits)}${change}).`,
      ...(versionKey(before.version) === versionKey(run.version) ? ['A versão é a mesma: a diferença mostra o quanto a nota oscila de uma rodada para outra.'] : []),
      ...(comparison.worse.length > 0 ? ['', 'Pioraram:', ...comparison.worse.map((each) => `- ${each.title} (${each.id}): ${number(each.before)} → ${number(each.after)}`)] : []),
      ...(comparison.better.length > 0 ? ['', 'Melhoraram:', ...comparison.better.map((each) => `- ${each.title} (${each.id}): ${number(each.before)} → ${number(each.after)}`)] : []),
    );
  }
  lines.push('', '| caso | nota | conferências | juiz | créditos | modelo |', '|---|---|---|---|---|---|');
  for (const each of run.cases) {
    lines.push(
      `| ${each.title} | ${number(each.score)} | ${each.checks && each.checks.total > 0 ? `${each.checks.passed}/${each.checks.total}` : '—'} | ${each.judge ? number(each.judge.score) : '—'} | ${number(each.credits, 2)} | ${each.model || '—'} |`,
    );
  }
  const problems = run.cases.filter((each) => each.error || (each.checks?.failed.length ?? 0) > 0 || (each.judge && each.judge.score < 7));
  if (problems.length > 0) {
    lines.push('', 'O que faltou:');
    for (const each of problems) {
      const said = [
        ...(each.error ? [`erro: ${each.error}`] : []),
        ...(each.checks?.failed ?? []).map((text) => `não passou: ${text}`),
        ...(each.judge && each.judge.score < 7 ? [`juiz: ${each.judge.why}`] : []),
      ];
      lines.push(`- ${each.title} (${each.id}): ${said.join('; ')}`);
    }
  }
  return lines.join('\n');
}
