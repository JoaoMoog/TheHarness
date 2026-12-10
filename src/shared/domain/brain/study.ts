import type { Snapshot } from '../snapshot';
import type { BrainNote, RepoStudy, RepositoryDef, SystemDef } from '../model';
import type { RememberIdea } from './brain-judge';
import { readIdeas } from './brain-judge';
import { isRecord, jsonIn } from '../checkin/answers';
import type { Candidate } from './brain-judge';
import type { ChangeContext } from '../tasks/transitions';
import { brainEvent, learn, logged, putNote } from './brain-state';
import { fileOf } from './brain-file';
import { t } from '../../presentation/textos';

/**
 * O Cérebro se monta sozinho a partir dos projetos escolhidos: cada
 * repositório clonado dos sistemas é lido (o README, as pastas, como testar e
 * compilar, a pipeline, as branches de cada ambiente) e vira notas, sem a
 * pessoa precisar ensinar nada. Quando o código muda (outro commit), ele é
 * lido de novo: o que mudou toma o lugar do que era, e o que sumiu vai para
 * as arquivadas. Com a IA permitida no sistema, ela também lê o código e
 * acrescenta o que não é óbvio (onde fica cada coisa, regras, armadilhas).
 *
 * Tudo aqui é puro: quem lê os arquivos é o serviço dos repositórios, e quem
 * decide o que fica é o juiz, como para qualquer outra nota.
 */

/** As linguagens e ferramentas que dão para reconhecer pelos arquivos do topo. */
export type RepoStack = 'node' | 'dotnet' | 'python' | 'java' | 'go' | 'php' | 'ruby';

/** O que o serviço dos repositórios achou num clone, sem abrir nada além do topo dele. */
export interface RepoFacts {
  /** O commit em que o clone está: quando muda, o repositório é lido de novo. */
  head: string;
  /** O primeiro parágrafo do README, em texto simples. */
  readme?: string;
  stacks: RepoStack[];
  /** As pastas do topo, fora as escondidas e as geradas. */
  folders: string[];
  /** Os comandos para testar, compilar e rodar, quando o projeto diz quais são. */
  commands: { test?: string; build?: string; start?: string };
  /** Os arquivos de pipeline (YAML) do Azure. */
  pipelines: string[];
  /** Os arquivos de contêiner, quando há. */
  docker?: string;
}

/** Quantas pastas uma nota cita, no máximo. */
const MOST_FOLDERS = 6;
/** De quanto em quanto tempo, no máximo, a IA lê de novo o mesmo repositório. */
export const AI_STUDY_EVERY_MS = 7 * 24 * 60 * 60 * 1000;
/** Quantas ideias a IA pode trazer de uma leitura. */
export const MOST_STUDY_IDEAS = 8;

const STACK_NAMES: Readonly<Record<RepoStack, string>> = {
  node: 'Node.js',
  dotnet: '.NET',
  python: 'Python',
  java: 'Java',
  go: 'Go',
  php: 'PHP',
  ruby: 'Ruby',
};

/** O README cabe numa nota: até a última frase inteira que cabe em 300 letras. */
export function shortReadme(text: string): string {
  const plain = text.replace(/\s+/g, ' ').trim();
  if (plain.length <= 300) return plain;
  const cut = plain.slice(0, 300);
  const end = cut.lastIndexOf('. ');
  return end > 80 ? cut.slice(0, end + 1) : `${cut.slice(0, 297).trimEnd()}…`;
}

/** Uma lista dita em português: "a, b e c". */
export function listed(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`;
}

/** As notas que os fatos de um repositório dão, sem IA: o que qualquer dev pergunta no primeiro dia. */
export function ideasFromFacts(facts: RepoFacts, repository: RepositoryDef, system: SystemDef | undefined): Candidate[] {
  const base = { systemId: system?.id, repositoryIds: [repository.id], source: { kind: 'study' as const } };
  const name = repository.name;
  const ideas: Candidate[] = [];
  if (facts.readme) ideas.push({ ...base, kind: 'how-it-works', text: t.brain.study.readme(name, shortReadme(facts.readme)), paths: [] });
  if (facts.stacks.length > 0) {
    ideas.push({ ...base, kind: 'how-it-works', text: t.brain.study.stack(name, listed(facts.stacks.map((stack) => STACK_NAMES[stack]))), paths: [] });
  }
  const folders = facts.folders.slice(0, MOST_FOLDERS);
  if (folders.length > 0) ideas.push({ ...base, kind: 'where', text: t.brain.study.folders(name, listed(folders)), paths: folders });
  if (facts.commands.test) ideas.push({ ...base, kind: 'how-to', text: t.brain.study.test(name, facts.commands.test), paths: [] });
  if (facts.commands.build) ideas.push({ ...base, kind: 'how-to', text: t.brain.study.build(name, facts.commands.build), paths: [] });
  if (facts.commands.start) ideas.push({ ...base, kind: 'how-to', text: t.brain.study.start(name, facts.commands.start), paths: [] });
  if (facts.pipelines.length > 0) {
    ideas.push({ ...base, kind: 'how-to', text: t.brain.study.pipeline(name, listed(facts.pipelines.slice(0, 3))), paths: facts.pipelines.slice(0, 3) });
  }
  if (facts.docker) ideas.push({ ...base, kind: 'how-it-works', text: t.brain.study.docker(name, facts.docker), paths: [facts.docker] });
  const branches = repository.environmentBranches;
  if (branches.dev && branches.hml && branches.prod) {
    ideas.push({
      ...base,
      kind: 'how-it-works',
      text: t.brain.study.branches(name, repository.baseBranch || branches.dev, branches.dev, branches.hml, branches.prod),
      paths: [],
    });
  }
  return ideas;
}

/** As ideias que a IA teve lendo um repositório, presas a ele: um caminho só vale dentro dele. */
export function ideasFromAi(ideas: readonly RememberIdea[], repository: RepositoryDef, system: SystemDef | undefined): Candidate[] {
  return ideas.map((idea) => ({
    kind: idea.kind,
    text: idea.text,
    systemId: system?.id,
    repositoryIds: [repository.id],
    paths: idea.path ? [idea.path] : [],
    source: { kind: 'study' as const, ai: true },
  }));
}

/** O sistema de que um repositório faz parte. */
export const systemOf = (snapshot: Pick<Snapshot, 'systems'>, repositoryId: string): SystemDef | undefined =>
  snapshot.systems.find((system) => system.repositoryIds.includes(repositoryId));

/** Os repositórios dos projetos escolhidos: os que fazem parte de algum sistema. */
export const studiedRepositories = (snapshot: Pick<Snapshot, 'systems' | 'repositories'>): RepositoryDef[] =>
  snapshot.repositories.filter((repository) => snapshot.systems.some((system) => system.repositoryIds.includes(repository.id)));

/** Uma nota que a leitura de um repositório escreveu. */
export const fromStudyOf = (note: BrainNote, repositoryId: string, ai: boolean): boolean =>
  note.source.kind === 'study' && Boolean(note.source.ai) === ai && note.repositoryIds.includes(repositoryId);

/**
 * O que uma leitura do repositório achou vai para o juiz, uma ideia de cada
 * vez. O que a leitura anterior (do mesmo tipo: sem IA ou com IA) tinha dito e
 * esta não diz mais vai para as arquivadas: o código mudou. Nenhuma nota da
 * pessoa é tocada aqui.
 */
export function applyStudy(snapshot: Snapshot, repositoryId: string, candidates: readonly Candidate[], ai: boolean, context: ChangeContext): Snapshot {
  const repository = snapshot.repositories.find((each) => each.id === repositoryId);
  if (!repository) return snapshot;
  let next = snapshot;
  const kept = new Set<string>();
  for (const candidate of candidates) {
    const learned = learn(next, candidate, context);
    next = learned.snapshot;
    if (learned.result) kept.add(learned.result.id);
  }
  const gone = next.brain.filter((note) => note.status === 'active' && fromStudyOf(note, repositoryId, ai) && !kept.has(note.id));
  if (gone.length === 0) return next;
  const events = [];
  for (const note of gone) {
    const archived: BrainNote = { ...note, status: 'archived', updatedAt: context.now };
    next = putNote(next, archived);
    events.push(brainEvent(context, 'archived', 'collector', t.brain.log.studyGone(repository.name), { noteId: note.id, before: fileOf(note), after: fileOf(archived) }));
  }
  return logged(next, events, context.now);
}

/** A leitura de um repositório como está agora, com o que mudou. */
export function withStudy(snapshot: Snapshot, repositoryId: string, patch: Omit<Partial<RepoStudy>, 'repositoryId'>): Snapshot {
  const list = snapshot.brainStudy ?? [];
  const had = list.find((each) => each.repositoryId === repositoryId);
  const study: RepoStudy = { ...(had ?? { repositoryId, state: 'not-cloned' }), ...patch };
  return { ...snapshot, brainStudy: had ? list.map((each) => (each.repositoryId === repositoryId ? study : each)) : [...list, study] };
}

/** Quantas notas em uso a leitura de um repositório deixou no Cérebro. */
export const studyNotes = (notes: readonly BrainNote[], repositoryId: string): number =>
  notes.filter((note) => note.status === 'active' && note.repositoryIds.includes(repositoryId)).length;

/** Se a IA deve ler o código de novo: nunca leu, ou leu outro commit há mais de uma semana. */
export function aiShouldRead(study: RepoStudy | undefined, head: string, now: Date): boolean {
  if (!study?.aiAt) return true;
  if (study.aiHead === head) return false;
  return now.getTime() - new Date(study.aiAt).getTime() >= AI_STUDY_EVERY_MS;
}

/* ------------------------------------------------------- a IA lendo o código */

/** O que vai para a IA quando ela lê um repositório: o código (só lendo) e o que o Cérebro já sabe dele, para não repetir. */
export interface StudyInput {
  systemName?: string;
  repository: { name: string; path: string; branch?: string };
  /** O que o Cérebro já sabe deste repositório. */
  known: string[];
  model: string;
  maxCredits: number;
}

export interface StudyAnswer {
  ideas: RememberIdea[];
  credits: number;
  model: string;
}

/** A resposta da IA, lida como dados: só ideias com um tipo conhecido, e caminhos dentro do repositório. */
export function readStudyAnswer(raw: unknown, repository: string): Omit<StudyAnswer, 'credits' | 'model'> | null {
  const answer = typeof raw === 'string' ? jsonIn(raw) : raw;
  if (!isRecord(answer) || !Array.isArray(answer['ideas'])) return null;
  const withRepository = answer['ideas'].map((idea: unknown) => (isRecord(idea) ? { ...idea, repository } : idea));
  return { ideas: readIdeas(withRepository, new Set([repository]), MOST_STUDY_IDEAS) };
}
