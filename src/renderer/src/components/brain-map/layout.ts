import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY } from 'd3-force';
import type { Simulation, SimulationLinkDatum, SimulationNodeDatum } from 'd3-force';
import type { BrainGraph, GraphLink, GraphLinkKind, GraphNode, GraphNodeKind } from '@shared/domain/brain/graph';

/**
 * Onde cada nó do mapa do Cérebro fica. Uma simulação de forças (d3-force):
 * os nós se empurram, as ligações puxam, e cada sistema fica no centro de um
 * lado (como os dois lados de um cérebro), com o que vale para todos no meio.
 * A simulação roda inteira de uma vez antes de desenhar, com a mesma semente,
 * então o mesmo Cérebro dá sempre o mesmo mapa; quando ele muda, cada nó parte
 * de onde estava.
 */

export interface MapNode extends SimulationNodeDatum {
  id: string;
  kind: GraphNodeKind;
  group?: string;
  radius: number;
  x: number;
  y: number;
}

export type MapLink = SimulationLinkDatum<MapNode> & { id: string; kind: GraphLinkKind };

export interface MapLayout {
  simulation: Simulation<MapNode, MapLink>;
  nodes: MapNode[];
  byId: Map<string, MapNode>;
  /** O centro de cada lado do cérebro, por sistema. */
  centers: Map<string, { x: number; y: number }>;
}

/** O tamanho de um nó: os mais ligados ficam maiores, sem passar de um limite. */
export function radiusOf(node: Pick<GraphNode, 'kind' | 'degree'>): number {
  switch (node.kind) {
    case 'hub':
      return 13;
    case 'system':
      return 17;
    case 'repository':
      return 9 + Math.min(node.degree, 12) * 0.35;
    case 'note':
      return 5 + Math.min(node.degree, 6) * 0.55;
    case 'path':
      return 3;
  }
}

const CHARGE: Record<GraphNodeKind, number> = { hub: -520, system: -480, repository: -240, note: -130, path: -30 };
const DISTANCE: Record<GraphLinkKind, number> = { 'part-of': 95, about: 68, cites: 28, conflict: 60, related: 60, mentions: 80 };
const STRENGTH: Record<GraphLinkKind, number> = { 'part-of': 0.5, about: 0.7, cites: 0.9, conflict: 0.15, related: 0.12, mentions: 0.05 };
/** O quanto cada tipo de nó é puxado para o centro do lado dele. */
const PULL: Record<GraphNodeKind, number> = { hub: 0.6, system: 0.45, repository: 0.07, note: 0.05, path: 0.03 };

/** Um número de 0 a 1 que sai sempre igual do mesmo texto, para o primeiro lugar de um nó novo. */
function hashOf(text: string): number {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
  return ((hash >>> 0) % 10000) / 10000;
}

/** O centro de cada lado: um sistema à esquerda, o próximo à direita, e assim por diante, de cima para baixo. */
export function centersOf(groups: readonly string[]): Map<string, { x: number; y: number }> {
  const centers = new Map<string, { x: number; y: number }>();
  if (groups.length === 1) centers.set(groups[0]!, { x: 0, y: 0 });
  const left = groups.filter((_, index) => index % 2 === 0);
  const right = groups.filter((_, index) => index % 2 === 1);
  const place = (side: readonly string[], x: number): void =>
    side.forEach((group, index) => centers.set(group, { x, y: side.length === 1 ? 0 : -170 + (340 * index) / (side.length - 1) }));
  if (groups.length > 1) {
    place(left, -185);
    place(right, 185);
  }
  return centers;
}

/** Monta e roda a simulação. `previous` guarda onde cada nó estava, para o mapa não pular quando o Cérebro muda. */
export function layoutOf(graph: BrainGraph, previous?: ReadonlyMap<string, { x: number; y: number }>): MapLayout {
  const groups = graph.nodes.filter((node) => node.kind === 'system').map((node) => node.ref);
  const centers = centersOf(groups);
  const centerOf = (group: string | undefined): { x: number; y: number } => (group ? (centers.get(group) ?? { x: 0, y: 0 }) : { x: 0, y: 0 });

  const nodes: MapNode[] = graph.nodes.map((node) => {
    const before = previous?.get(node.id);
    const center = centerOf(node.group);
    const angle = hashOf(node.id) * Math.PI * 2;
    const spread = node.kind === 'system' || node.kind === 'hub' ? 0 : node.kind === 'repository' ? 70 : 130;
    return {
      id: node.id,
      kind: node.kind,
      group: node.group,
      radius: radiusOf(node),
      x: before?.x ?? center.x + Math.cos(angle) * spread,
      y: before?.y ?? center.y + Math.sin(angle) * spread,
    };
  });
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const links: MapLink[] = graph.links.map((link: GraphLink) => ({ id: link.id, source: link.source, target: link.target, kind: link.kind }));

  const simulation = forceSimulation<MapNode, MapLink>(nodes)
    .stop()
    .force(
      'link',
      forceLink<MapNode, MapLink>(links)
        .id((node) => node.id)
        .distance((link) => DISTANCE[link.kind])
        .strength((link) => STRENGTH[link.kind]),
    )
    .force('charge', forceManyBody<MapNode>().strength((node) => CHARGE[node.kind]).distanceMax(420))
    .force('collide', forceCollide<MapNode>().radius((node) => node.radius + (node.kind === 'path' ? 4 : node.kind === 'note' ? 11 : 8)))
    .force('x', forceX<MapNode>((node) => centerOf(node.group).x).strength((node) => PULL[node.kind] * 1.4))
    .force('y', forceY<MapNode>((node) => centerOf(node.group).y).strength((node) => PULL[node.kind] * 0.6));

  // Um Cérebro que já tinha mapa só se ajeita; um novo assenta do zero.
  const settled = previous && nodes.every((node) => previous.has(node.id));
  simulation.alpha(settled ? 0.05 : previous ? 0.4 : 1).tick(settled ? 20 : previous ? 160 : 320);
  return { simulation, nodes, byId, centers };
}

/** O retângulo que cabe todos os nós, com folga. */
export function boundsOf(nodes: readonly MapNode[], padding = 60, labelRoom = 0): { x: number; y: number; width: number; height: number } {
  if (nodes.length === 0) return { x: -300, y: -200, width: 600, height: 400 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of nodes) {
    minX = Math.min(minX, node.x - node.radius);
    minY = Math.min(minY, node.y - node.radius);
    maxX = Math.max(maxX, node.x + node.radius);
    maxY = Math.max(maxY, node.y + node.radius);
  }
  // À direita, espaço para os nomes das notas, que saem do lado do ponto.
  return { x: minX - padding, y: minY - padding, width: maxX - minX + padding * 2 + labelRoom, height: maxY - minY + padding * 2 };
}
