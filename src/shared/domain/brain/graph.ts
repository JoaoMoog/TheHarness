import type { BrainActor, BrainNote } from './model';
import type { FlowAgentId } from '../ai/model';
import type { Snapshot } from '../snapshot';
import { FLOW_AGENTS, workRunning } from '../ai/flows';
import { pickNotes, systemSummary } from './brain-search';
import { stemsOf } from './brain';

/**
 * O Cérebro desenhado como um mapa (um grafo, como a visão de grafo do
 * Obsidian): os sistemas no meio de cada lado, os repositórios em volta deles,
 * as notas em volta dos repositórios e os arquivos que as notas citam na ponta.
 * Duas notas que citam o mesmo arquivo ficam ligadas por ele; duas que
 * discordam, por uma linha própria.
 *
 * Por cima do mapa vão os agentes: quem está lendo quais notas agora (as que
 * vão junto com o pedido da tarefa), quem está lendo um repositório e quem
 * acabou de escrever no Cérebro. Tudo sai do retrato, então muda sozinho.
 */

export type GraphNodeKind = 'hub' | 'system' | 'repository' | 'note' | 'path';

export interface GraphNode {
  /** `hub`, `sys:<id>`, `repo:<id>`, `note:<id>` ou `path:<repo>:<caminho>`. */
  id: string;
  kind: GraphNodeKind;
  label: string;
  /** O id da coisa de verdade: o sistema, o repositório, a nota ou o caminho. */
  ref: string;
  /** O sistema em volta do qual o nó fica (o lado do cérebro); `undefined` fica no meio. */
  group?: string;
  /** Para uma nota: o tipo e se espera pela pessoa. */
  note?: Pick<BrainNote, 'kind' | 'status' | 'trust'>;
  /** Quantas ligações o nó tem: os mais ligados ficam maiores. */
  degree: number;
}

export type GraphLinkKind = 'part-of' | 'about' | 'cites' | 'conflict' | 'related' | 'mentions';

export interface GraphLink {
  id: string;
  source: string;
  target: string;
  kind: GraphLinkKind;
}

export interface BrainGraph {
  nodes: GraphNode[];
  links: GraphLink[];
}

/** O nó do meio: as notas que valem para todos os sistemas. */
export const HUB_ID = 'hub';
export const systemNode = (id: string): string => `sys:${id}`;
export const repositoryNode = (id: string): string => `repo:${id}`;
export const noteNode = (id: string): string => `note:${id}`;
export const pathNode = (repositoryId: string, path: string): string => `path:${repositoryId}:${path}`;

/** As notas que entram no mapa: as que estão em uso e as que esperam pela pessoa. */
export const onMap = (note: BrainNote): boolean => note.status === 'active' || note.status === 'review';

/** O fim de um caminho, para caber num nó pequeno: "src/Reports/Extrato" vira "Extrato". */
export function shortPath(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts.at(-1) ?? path;
}

/** O mapa do Cérebro, montado das notas em uso, dos sistemas e dos repositórios. */
export function brainGraph(snapshot: Pick<Snapshot, 'brain' | 'systems' | 'repositories'>, labels: { hub: string }): BrainGraph {
  const nodes = new Map<string, GraphNode>();
  const links = new Map<string, GraphLink>();
  const add = (node: Omit<GraphNode, 'degree'>): void => {
    if (!nodes.has(node.id)) nodes.set(node.id, { ...node, degree: 0 });
  };
  const link = (source: string, target: string, kind: GraphLinkKind): void => {
    if (source === target) return;
    const id = [source, target].sort().join('|');
    if (links.has(id)) return;
    links.set(id, { id, source, target, kind });
  };

  const notes = snapshot.brain.filter(onMap);
  const repositoryById = new Map(snapshot.repositories.map((repository) => [repository.id, repository]));
  /** O sistema de cada repositório (o primeiro que o tiver). */
  const systemOfRepository = new Map<string, string>();
  for (const system of snapshot.systems) {
    add({ id: systemNode(system.id), kind: 'system', label: system.name, ref: system.id, group: system.id });
    for (const repositoryId of system.repositoryIds) {
      const repository = repositoryById.get(repositoryId);
      if (!repository) continue;
      if (!systemOfRepository.has(repositoryId)) systemOfRepository.set(repositoryId, system.id);
      add({ id: repositoryNode(repositoryId), kind: 'repository', label: repository.name, ref: repositoryId, group: systemOfRepository.get(repositoryId) });
      link(systemNode(system.id), repositoryNode(repositoryId), 'part-of');
    }
  }

  const loose = notes.some((note) => !(note.systemId && nodes.has(systemNode(note.systemId))) && note.repositoryIds.every((id) => !repositoryById.has(id)));
  if (loose) add({ id: HUB_ID, kind: 'hub', label: labels.hub, ref: HUB_ID });

  for (const note of notes) {
    const id = noteNode(note.id);
    const repositories = note.repositoryIds.filter((repositoryId) => repositoryById.has(repositoryId));
    const group = note.systemId && nodes.has(systemNode(note.systemId)) ? note.systemId : repositories.map((each) => systemOfRepository.get(each)).find(Boolean);
    add({ id, kind: 'note', label: note.text, ref: note.id, group, note: { kind: note.kind, status: note.status, trust: note.trust } });
    if (repositories.length > 0) {
      for (const repositoryId of repositories) {
        if (!nodes.has(repositoryNode(repositoryId))) {
          add({ id: repositoryNode(repositoryId), kind: 'repository', label: repositoryById.get(repositoryId)!.name, ref: repositoryId, group });
        }
        link(id, repositoryNode(repositoryId), 'about');
      }
    } else if (group) link(id, systemNode(group), 'about');
    else {
      // Sem sistema nem repositório no mapa (um sistema que saiu, ou de um board que não é o seu): fica no meio.
      add({ id: HUB_ID, kind: 'hub', label: labels.hub, ref: HUB_ID });
      link(id, HUB_ID, 'about');
    }

    // Os arquivos citados: dois avisos sobre o mesmo arquivo ficam perto um do outro.
    const where = repositories[0] ?? '';
    for (const path of note.paths) {
      const target = pathNode(where, path);
      add({ id: target, kind: 'path', label: path, ref: path, group });
      link(id, target, 'cites');
    }
  }

  // Uma nota que fala de outro repositório pelo nome ("gerado no portal-web") fica ligada a ele.
  for (const note of notes) {
    const text = note.text.toLocaleLowerCase('pt-BR');
    for (const repository of snapshot.repositories) {
      if (note.repositoryIds.includes(repository.id) || !nodes.has(repositoryNode(repository.id))) continue;
      if (repository.name.length >= 4 && text.includes(repository.name.toLocaleLowerCase('pt-BR'))) link(noteNode(note.id), repositoryNode(repository.id), 'mentions');
    }
  }

  // Duas notas que discordam: uma linha entre elas.
  for (const note of notes) {
    if (note.review?.why === 'conflict' && nodes.has(noteNode(note.review.with))) link(noteNode(note.id), noteNode(note.review.with), 'conflict');
  }

  // Duas notas que tratam do mesmo assunto (as mesmas palavras raras) ficam ligadas, como os links do Obsidian.
  for (const [a, b] of relatedPairs(notes)) link(noteNode(a), noteNode(b), 'related');

  // Os sistemas de lado a lado ficam ligados ao meio, para o mapa ser um só (como os dois lados do cérebro).
  if (nodes.has(HUB_ID)) for (const system of snapshot.systems) link(HUB_ID, systemNode(system.id), 'part-of');

  // Uma ligação só entra com as duas pontas no mapa: uma ponta que falta derrubava a tela inteira.
  const drawn = [...links.values()].filter((each) => nodes.has(each.source) && nodes.has(each.target));
  for (const each of drawn) {
    nodes.get(each.source)!.degree += 1;
    nodes.get(each.target)!.degree += 1;
  }
  return { nodes: [...nodes.values()], links: drawn };
}

/** Quantas palavras de assunto duas notas precisam ter em comum para ficarem ligadas. */
const RELATED_WORDS = 2;
/** Cada nota se liga no máximo a estas, as mais parecidas: o mapa fica legível com muitas notas. */
const RELATED_MOST = 3;
/** Uma palavra que aparece em mais desta fração das notas não diz o assunto ("sistema", "código"). */
const TOO_COMMON = 0.34;

/** Os pares de notas que tratam do mesmo assunto, contando só as palavras que não estão em todo lugar. */
export function relatedPairs(notes: readonly BrainNote[]): Array<[string, string]> {
  const words = new Map(notes.map((note) => [note.id, new Set(stemsOf(note.text).filter((stem) => stem.length >= 4))]));
  const spread = new Map<string, number>();
  for (const set of words.values()) for (const stem of set) spread.set(stem, (spread.get(stem) ?? 0) + 1);
  const limit = Math.max(3, Math.floor(notes.length * TOO_COMMON));
  const candidates: Array<{ a: string; b: string; score: number }> = [];
  for (let i = 0; i < notes.length; i += 1) {
    for (let j = i + 1; j < notes.length; j += 1) {
      const a = notes[i]!;
      const b = notes[j]!;
      let shared = 0;
      for (const stem of words.get(a.id)!) if (words.get(b.id)!.has(stem) && spread.get(stem)! <= limit) shared += 1;
      if (shared >= RELATED_WORDS) candidates.push({ a: a.id, b: b.id, score: shared });
    }
  }
  candidates.sort((x, y) => y.score - x.score || x.a.localeCompare(y.a) || x.b.localeCompare(y.b));
  const count = new Map<string, number>();
  const pairs: Array<[string, string]> = [];
  for (const { a, b } of candidates) {
    if ((count.get(a) ?? 0) >= RELATED_MOST || (count.get(b) ?? 0) >= RELATED_MOST) continue;
    count.set(a, (count.get(a) ?? 0) + 1);
    count.set(b, (count.get(b) ?? 0) + 1);
    pairs.push([a, b]);
  }
  return pairs;
}

/* ----------------------------------------------- os agentes sobre o mapa */

/** Quem mexe no Cérebro: um agente de tarefa, o leitor dos projetos ou um dos agentes do próprio Cérebro. */
export type BrainWorker = FlowAgentId | 'reader' | Exclude<BrainActor, 'person'>;

export interface BrainActivity {
  id: string;
  worker: BrainWorker;
  /** `reading`: está lendo agora; `writing`: acabou de escrever. */
  action: 'reading' | 'writing';
  /** Os nós que ele está lendo ou acabou de escrever. */
  targets: string[];
  /** A tarefa em que o agente está, para um agente de tarefa. */
  taskId?: string;
  at?: string;
}

/** Até quando o que um agente escreveu no Cérebro ainda acende o nó. */
export const WROTE_RECENTLY_MS = 15 * 60 * 1000;

/** O que acontece no Cérebro agora: quem lê o quê, e quem acabou de escrever. */
export function brainActivity(snapshot: Pick<Snapshot, 'brain' | 'brainLog' | 'brainStudy' | 'tasks' | 'systems' | 'repositories' | 'pending'>, now: Date): BrainActivity[] {
  const activity: BrainActivity[] = [];
  const visible = new Set(snapshot.brain.filter(onMap).map((note) => note.id));

  // Um agente numa tarefa lê as notas que vão junto com o pedido, e o código dos repositórios do sistema.
  for (const task of snapshot.tasks) {
    const agents = FLOW_AGENTS.filter((agent) => workRunning(task, agent));
    if (agents.length === 0) continue;
    const system = snapshot.systems.find((candidate) => candidate.id === task.systemId);
    const repositoryIds = system ? system.repositoryIds.filter((id) => snapshot.repositories.some((repository) => repository.id === id)) : [];
    const followUps = snapshot.pending.filter((item) => item.taskId === task.id).map((item) => item.text);
    const text = [task.title, task.summary, ...task.acceptance, ...followUps].join('\n');
    const summary = systemSummary(snapshot.brain, system?.id);
    const matching = pickNotes(snapshot.brain, { systemId: system?.id, repositoryIds, text, exclude: new Set(summary.map((note) => note.id)) });
    const targets = [...summary, ...matching].filter((note) => visible.has(note.id)).map((note) => noteNode(note.id));
    for (const agent of agents) {
      activity.push({ id: `${task.id}:${agent}`, worker: agent, action: 'reading', targets: [...targets, ...repositoryIds.map(repositoryNode)], taskId: task.id });
    }
  }

  // O leitor dos projetos, lendo um repositório agora.
  for (const study of snapshot.brainStudy ?? []) {
    if (study.state === 'reading') activity.push({ id: `study:${study.repositoryId}`, worker: 'reader', action: 'reading', targets: [repositoryNode(study.repositoryId)] });
  }

  // Quem acabou de escrever: os agentes do próprio Cérebro, nos últimos minutos.
  const since = now.getTime() - WROTE_RECENTLY_MS;
  const wrote = new Map<Exclude<BrainActor, 'person'>, { targets: Set<string>; at: string }>();
  for (const event of snapshot.brainLog) {
    if (event.by === 'person' || event.action === 'discarded' || event.action === 'undone' || event.action === 'removed') continue;
    const at = Date.parse(event.at);
    if (!(at >= since && at <= now.getTime() + 60_000)) continue;
    const noteId = event.after?.id ?? event.noteId;
    if (!noteId || !visible.has(noteId)) continue;
    const entry = wrote.get(event.by) ?? { targets: new Set<string>(), at: event.at };
    entry.targets.add(noteNode(noteId));
    if (event.at > entry.at) entry.at = event.at;
    wrote.set(event.by, entry);
  }
  for (const [worker, { targets, at }] of wrote) activity.push({ id: `wrote:${worker}`, worker, action: 'writing', targets: [...targets], at });

  return activity.filter((each) => each.targets.length > 0);
}
