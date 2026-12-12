import type { Snapshot } from '../snapshot';
import type { Task } from '../model';
import { cleanText, compact, isRecord } from '../checkin/answers';

/**
 * "A revisão que aprende": os comentários que se repetem nas revisões (da IA e
 * das pessoas) viram regras do time. A pessoa aprova a regra; a partir daí o
 * revisor de IA passa a cobrá-la (ela entra no "deve" do revisor na tela
 * Agentes) e o Cérebro a guarda, para quem chega aprender sem perguntar.
 *
 * Sem IA: os comentários são lidos por temas conhecidos (nulo, log sem
 * contexto, erro engolido...) e, fora deles, agrupados pelas palavras em comum.
 */

/** De onde veio um comentário de revisão. */
export type RemarkSource =
  /** "Revisar antes do PR" (a IA, na tarefa). */
  | 'task-review'
  /** A revisão da IA no pull request de uma subida. */
  | 'release-review'
  /** "Revisar com a IA" num pull request de outra pessoa. */
  | 'pr-review'
  /** Um revisor (pessoa) comentou no pull request da tarefa. */
  | 'person';

export interface ReviewRemark {
  source: RemarkSource;
  text: string;
  at: string;
  /** Onde ele foi feito: uma tarefa, ou um pull request (`repositório#número`). */
  ref: string;
  /** O título do que foi revisado, para mostrar. */
  title: string;
  taskId?: string;
  systemId?: string;
  by?: string;
  path?: string;
}

/** Um tema conhecido de comentário de revisão e a regra que ele vira. */
export interface LessonTheme {
  id: string;
  /** O nome curto do tema, para a tela. */
  label: string;
  /** A regra, como entra no "deve" do revisor. */
  rule: string;
  patterns: RegExp[];
}

export const LESSON_THEMES: readonly LessonTheme[] = [
  {
    id: 'secret',
    label: 'Segredo no código',
    rule: 'Barre senha, chave ou token escrito no código ou em arquivo versionado; segredo vem do cofre ou de variável de ambiente.',
    patterns: [/\b(senha|password|secret|segredo|token|chave|api ?key|connection ?string)\b.*\b(no codigo|hard ?cod|fixa|exposta|versionad|commit)/, /\b(credencia\w*) (exposta|no codigo|fixa)/],
  },
  {
    id: 'sql-injection',
    label: 'SQL montado com texto',
    rule: 'Consultas ao banco usam parâmetros; nunca texto concatenado com o que vem de fora.',
    patterns: [/sql injection|injecao de sql|injec\w* sql/, /\b(concaten|interpol)\w*.*\b(sql|query|consulta)/, /\b(sql|query|consulta)\b.*\b(concaten|interpol)/],
  },
  {
    id: 'swallowed-error',
    label: 'Erro engolido',
    rule: 'Não aceite erro engolido: todo catch registra o erro ou o devolve, e quem chamou fica sabendo.',
    patterns: [/catch\b.*\b(vazio|engol|ignora|silencio)/, /\b(engol|ignora|silencia)\w* (o |a )?(erro|excec)/, /\bexcec\w* (generica|ignorad)/, /catch ?\( ?(exception|error|e)? ?\) ?\{ ?\}/, /erro (nao|sem) (e )?tratad/],
  },
  {
    id: 'tests',
    label: 'Faltou teste',
    rule: 'Cobre um teste para cada correção ou regra nova, que falha sem a mudança.',
    patterns: [/\b(falt|sem|nenhum|cri)\w* (um |o |os )?teste/, /\bteste\w* (falt|ausente|nao cobre|para (o|esse|este) caso)/, /\bmissing tests?\b/, /\bnao (ha|tem) teste/],
  },
  {
    id: 'log-context',
    label: 'Log sem contexto',
    rule: 'Peça logs com contexto: o que estava sendo feito e os identificadores (id do pedido, do cliente), sem dados sensíveis.',
    patterns: [/\blog(s|ar|ado)?\b.*\b(sem|faltou|falta|pouco|generico)/, /\b(sem|faltou|falta)\b.*\blog/, /console\.log/, /\blog generico/],
  },
  {
    id: 'async',
    label: 'Assíncrono sem esperar',
    rule: 'Toda chamada assíncrona é esperada (await) ou tem o erro tratado; nada de promessa solta.',
    patterns: [/\bsem await\b|\bfaltou (o )?await\b|\bmissing await\b/, /\bpromise\w* (solta|nao tratad|sem catch)/, /\bfloating promise/],
  },
  {
    id: 'query-loop',
    label: 'Consulta dentro de laço',
    rule: 'Evite consulta ao banco ou chamada externa dentro de laço (N+1); busque tudo de uma vez.',
    patterns: [/\bn ?\+ ?1\b/, /\b(consulta|query|select|chamada)\w* (dentro d[eo]|no|em) (um )?(laco|loop|for|foreach)/],
  },
  {
    id: 'transaction',
    label: 'Gravação sem transação',
    rule: 'Gravações que precisam andar juntas ficam numa transação; se uma falha, nenhuma fica pela metade.',
    patterns: [/\btransac/, /\brollback\b/, /\batomic/],
  },
  {
    id: 'external-call',
    label: 'Chamada externa sem tempo limite',
    rule: 'Chamadas a outros sistemas têm tempo limite e tratam a falha (tentar de novo quando faz sentido).',
    patterns: [/\btimeout\b/, /\btempo limite\b/, /\b(retry|retentativa|tentar de novo)\b/, /\bchamad\w* (externa|http)\b.*\b(sem|falha)/],
  },
  {
    id: 'input-validation',
    label: 'Entrada sem validar',
    rule: 'Valide o que chega de fora (tela, API, arquivo) antes de usar: tipo, tamanho e formato.',
    patterns: [/\bvalid\w* (a |o )?(entrada|input|parametro|payload|dado)/, /\b(entrada|input|parametro|payload)\w* (sem|nao) valid/, /\bsem validac/],
  },
  {
    id: 'null',
    label: 'Valor nulo ou vazio sem tratar',
    rule: 'Confira se valores que podem vir nulos, vazios ou ausentes são tratados antes de usar.',
    patterns: [/\bnul(?:l|o|a|os|as)\b/, /\bundefined\b/, /\bvazi[oa]s?\b/, /\bausente/, /null ?pointer|nullreference/, /\bpode vir sem\b/],
  },
  {
    id: 'hardcoded',
    label: 'Valor fixo no código',
    rule: 'Valores que mudam por ambiente (endereços, prazos, limites) vêm da configuração, não fixos no código.',
    patterns: [/hard ?cod/, /\bvalor\w* fix[oa]s?\b/, /\b(url|endereco|ambiente|prazo|limite)\w* fix[oa]/, /\bnumero magico|magic number/],
  },
  {
    id: 'duplicated',
    label: 'Código duplicado',
    rule: 'Aponte código copiado de outro lugar do projeto e indique o que já existe para reaproveitar.',
    patterns: [/\bduplica/, /\bcopiad\w* d[eo]/, /\bja existe (uma? )?(funcao|metodo|helper)/, /\breaproveit/],
  },
  {
    id: 'naming',
    label: 'Nome que não diz o que é',
    rule: 'Peça nomes que digam o que a coisa é (nada de "data", "aux", "temp", "x").',
    patterns: [/\bnome\w* (confus|generic|ruim|pouco claro|nao diz)/, /\brenome(ar|ie)\b/, /\bnaming\b/],
  },
  {
    id: 'dead-code',
    label: 'Código morto ou comentado',
    rule: 'Não aceite código comentado, morto ou de depuração esquecido no PR.',
    patterns: [/\bcodigo (morto|comentado|nao usado)/, /\b(remov|tir)\w* (o |os )?(console|print|debug)/, /\bunused\b|\bnao (e )?usad[oa]/],
  },
];

/** Quantos comentários de um mesmo tema viram uma regra sugerida. */
export const LESSON_MIN_COUNT = 3;
/** Em quantos lugares diferentes (tarefas ou pull requests) ele precisa ter aparecido. */
export const LESSON_MIN_PLACES = 2;
/** Os comentários mais velhos que isto não contam. */
export const LESSON_DAYS = 60;

/** Uma regra do time, aprovada pela pessoa (ou deixada de lado). */
export interface ReviewLesson {
  /** O tema (`null`, `log-context`...) ou `w:<palavras>` para um grupo sem tema. */
  key: string;
  rule: string;
  status: 'adopted' | 'dismissed';
  at: string;
  /** Quantos comentários havia quando a pessoa decidiu. */
  count: number;
  /** A nota do Cérebro que guarda a regra. */
  noteId?: string;
}

/** Uma regra sugerida: o tema, quantas vezes apareceu, onde e exemplos. */
export interface LessonCandidate {
  key: string;
  label: string;
  rule: string;
  count: number;
  /** Os lugares diferentes onde apareceu. */
  places: number;
  /** Os sistemas onde apareceu. */
  systemIds: string[];
  lastAt: string;
  examples: ReviewRemark[];
  /** O que a pessoa já decidiu, quando decidiu. */
  decided?: ReviewLesson;
  /** Comentários que chegaram depois de a regra ser adotada: ela não está pegando. */
  sinceAdopted?: number;
}

const plain = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ');

/** Todos os comentários de revisão que o app guarda: da IA e das pessoas. */
export function reviewRemarks(snapshot: Pick<Snapshot, 'tasks' | 'reviewRequests'>): ReviewRemark[] {
  const remarks: ReviewRemark[] = [];
  const fromTask = (task: Task): void => {
    const base = { ref: task.id, title: task.title, taskId: task.id, ...(task.systemId ? { systemId: task.systemId } : {}) };
    for (const finding of task.review.findings ?? []) {
      if (finding.severity === 'suggestion') continue;
      remarks.push(compact({ ...base, source: 'task-review' as const, text: finding.text, at: task.review.at ?? task.lastActivityAt, path: finding.path }));
    }
    for (const promotion of Object.values(task.promotions)) {
      const review = promotion.aiReview;
      if (!review || review.status !== 'done') continue;
      for (const finding of review.findings) {
        if (finding.severity === 'suggestion') continue;
        remarks.push(compact({ ...base, source: 'release-review' as const, text: finding.text, at: review.finishedAt ?? review.startedAt, path: finding.path }));
      }
    }
    for (const reply of task.prReplies?.replies ?? []) {
      remarks.push(compact({ ...base, source: 'person' as const, text: reply.comment, at: reply.sentAt ?? task.prReplies?.startedAt ?? task.lastActivityAt, by: reply.author, path: reply.path }));
    }
  };
  for (const task of snapshot.tasks) fromTask(task);
  for (const request of snapshot.reviewRequests ?? []) {
    if (request.ai?.status !== 'done') continue;
    for (const finding of request.ai.findings ?? []) {
      if (finding.severity === 'suggestion') continue;
      remarks.push(compact({ source: 'pr-review' as const, text: finding.text, at: request.ai.at, ref: request.id, title: request.title, by: request.author, path: finding.path }));
    }
  }
  return remarks;
}

/** O tema de um comentário, quando ele cai num conhecido. */
export function themeOf(text: string): LessonTheme | undefined {
  const said = plain(text);
  return LESSON_THEMES.find((theme) => theme.patterns.some((pattern) => pattern.test(said)));
}

const STOP = new Set(
  'para pelo pela com sem que uma uns umas dos das nos nas por como mais menos ser ter tem nao sim seu sua seus suas este esta esse essa isso aqui ali quando onde qual quais the and for from with into deve deveria pode poderia esta estao fica ficar caso aqui linha arquivo codigo metodo funcao classe usar usado usa'.split(' '),
);

/** As palavras que dizem algo de um comentário. */
function wordsOf(text: string): string[] {
  return [...new Set(plain(text).split(/[^a-z0-9_]+/).filter((word) => word.length >= 4 && !STOP.has(word) && !/^\d+$/.test(word)))];
}

const jaccard = (a: readonly string[], b: readonly string[]): number => {
  const setB = new Set(b);
  const both = a.filter((word) => setB.has(word)).length;
  const either = new Set([...a, ...b]).size;
  return either === 0 ? 0 : both / either;
};

/**
 * As regras sugeridas: temas (ou grupos de palavras) que apareceram pelo menos
 * `LESSON_MIN_COUNT` vezes, em `LESSON_MIN_PLACES` lugares, nos últimos
 * `LESSON_DAYS` dias. As adotadas e as deixadas de lado vêm junto, com a decisão.
 */
export function lessonCandidates(remarks: readonly ReviewRemark[], decided: readonly ReviewLesson[], now: Date): LessonCandidate[] {
  const oldest = now.getTime() - LESSON_DAYS * 86_400_000;
  const recent = remarks.filter((remark) => Date.parse(remark.at) >= oldest).sort((a, b) => b.at.localeCompare(a.at));
  const groups = new Map<string, { label: string; rule: string; remarks: ReviewRemark[] }>();
  const loose: Array<{ remark: ReviewRemark; words: string[] }> = [];
  for (const remark of recent) {
    const theme = themeOf(remark.text);
    if (theme) {
      const group = groups.get(theme.id) ?? { label: theme.label, rule: theme.rule, remarks: [] };
      group.remarks.push(remark);
      groups.set(theme.id, group);
    } else loose.push({ remark, words: wordsOf(remark.text) });
  }
  // Fora dos temas: comentários com metade das palavras em comum formam um grupo.
  const used = new Set<number>();
  loose.forEach((item, index) => {
    if (used.has(index) || item.words.length < 2) return;
    const members = [item];
    loose.forEach((other, otherIndex) => {
      if (otherIndex <= index || used.has(otherIndex)) return;
      if (jaccard(item.words, other.words) >= 0.5) {
        members.push(other);
        used.add(otherIndex);
      }
    });
    if (members.length < LESSON_MIN_COUNT) return;
    used.add(index);
    const common = item.words.filter((word) => members.every((member) => member.words.includes(word))).sort();
    const key = `w:${(common.length > 0 ? common : item.words).slice(0, 4).join('-')}`;
    const rule = cleanText(item.remark.text, 300, { oneLine: true });
    groups.set(key, { label: rule.length > 60 ? `${rule.slice(0, 57)}…` : rule, rule, remarks: members.map((member) => member.remark) });
  });

  const decisions = new Map(decided.map((lesson) => [lesson.key, lesson]));
  const candidates: LessonCandidate[] = [];
  for (const [key, group] of groups) {
    const places = new Set(group.remarks.map((remark) => remark.ref)).size;
    const decision = decisions.get(key);
    if (!decision && (group.remarks.length < LESSON_MIN_COUNT || places < LESSON_MIN_PLACES)) continue;
    const since = decision?.status === 'adopted' ? group.remarks.filter((remark) => remark.at > decision.at).length : 0;
    candidates.push({
      key,
      label: group.label,
      rule: decision?.rule ?? group.rule,
      count: group.remarks.length,
      places,
      systemIds: [...new Set(group.remarks.flatMap((remark) => (remark.systemId ? [remark.systemId] : [])))],
      lastAt: group.remarks[0]!.at,
      examples: group.remarks.slice(0, 5),
      ...(decision ? { decided: decision } : {}),
      ...(since > 0 ? { sinceAdopted: since } : {}),
    });
  }
  // As adotadas que não aparecem mais (nenhum comentário recente) continuam na lista.
  for (const lesson of decided) {
    if (lesson.status !== 'adopted' || candidates.some((candidate) => candidate.key === lesson.key)) continue;
    const theme = LESSON_THEMES.find((each) => each.id === lesson.key);
    candidates.push({ key: lesson.key, label: theme?.label ?? lesson.rule, rule: lesson.rule, count: 0, places: 0, systemIds: [], lastAt: lesson.at, examples: [], decided: lesson });
  }
  return candidates.sort((a, b) => b.count - a.count || b.lastAt.localeCompare(a.lastAt));
}

/** As sugeridas que ainda esperam a pessoa decidir. */
export const pendingLessons = (candidates: readonly LessonCandidate[]): LessonCandidate[] => candidates.filter((candidate) => !candidate.decided);

/** A linha que vai no "deve" do revisor: marcada, para dar para tirar depois. */
export const lessonLine = (rule: string): string => `${rule.trim()} (regra do time)`;

/** As regras gravadas, lidas do arquivo: o que não é uma regra sai. */
export function readReviewLessons(value: unknown): ReviewLesson[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const lessons = value.flatMap((entry): ReviewLesson[] => {
    if (!isRecord(entry) || typeof entry['key'] !== 'string' || typeof entry['rule'] !== 'string' || typeof entry['at'] !== 'string') return [];
    const status = entry['status'] === 'adopted' || entry['status'] === 'dismissed' ? entry['status'] : undefined;
    if (!status) return [];
    return [
      compact({
        key: entry['key'],
        rule: cleanText(entry['rule'], 600),
        status,
        at: entry['at'],
        count: typeof entry['count'] === 'number' ? entry['count'] : 0,
        noteId: typeof entry['noteId'] === 'string' ? entry['noteId'] : undefined,
      }),
    ];
  });
  return lessons.length > 0 ? lessons : undefined;
}
