import { BookOpenText, Library, Maximize2, Minus, Plus, Scale, Sparkles, Sprout } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode, WheelEvent as ReactWheelEvent } from 'react';
import type { NoteKind } from '@shared/domain/model';
import type { BrainActivity, BrainGraph, BrainWorker, GraphNode } from '@shared/domain/brain/graph';
import { shortPath } from '@shared/domain/brain/graph';
import { AGENT_ICON } from '@/components/agent-flow';
import { cx } from '@/components/kit';
import { t } from '@/textos';
import { boundsOf, layoutOf } from './layout';
import type { MapLayout, MapNode } from './layout';

/**
 * O mapa do Cérebro: cada nota, repositório e sistema é um ponto, e as ligações
 * entre eles são linhas, como a visão de grafo do Obsidian. Os sistemas ficam
 * um de cada lado (os dois lados do cérebro), e o que vale para todos no meio.
 *
 * Os agentes aparecem por cima: um crachá perto do que está lendo, com linhas
 * "passando" do que ele lê para ele (ou dele para o que acabou de escrever), e
 * os pontos tocados acendem. Passar o mouse num ponto apaga o que não é ligado
 * a ele; clicar escolhe o ponto, e o detalhe aparece ao lado.
 */

export const NOTE_KINDS: readonly NoteKind[] = ['where', 'how-it-works', 'how-to', 'careful', 'who', 'preference'];

export const WORKER_ICON: Record<BrainWorker, LucideIcon> = {
  prevalidator: AGENT_ICON.prevalidator,
  reproducer: AGENT_ICON.reproducer,
  fixer: AGENT_ICON.fixer,
  'code-reviewer': AGENT_ICON['code-reviewer'],
  tester: AGENT_ICON.tester,
  cloudformation: AGENT_ICON.cloudformation,
  reader: BookOpenText,
  collector: Sparkles,
  judge: Scale,
  librarian: Library,
  gardener: Sprout,
};

export function workerName(worker: BrainWorker): string {
  switch (worker) {
    case 'reader':
    case 'collector':
    case 'judge':
    case 'librarian':
    case 'gardener':
      return t.brain.map.workers[worker];
    default:
      return t.agents.names[worker];
  }
}

/** A cor de um ponto, pelo tipo. */
function fillOf(node: GraphNode): string {
  switch (node.kind) {
    case 'note':
      return `var(--brain-${node.note!.kind})`;
    case 'system':
      return 'var(--brain-system)';
    case 'hub':
      return 'var(--brain-system)';
    case 'repository':
      return 'var(--brain-repository)';
    case 'path':
      return 'var(--brain-path)';
  }
}

/** Como um leitor de tela chama um ponto. */
function nameOf(node: GraphNode): string {
  switch (node.kind) {
    case 'system':
      return t.brain.map.node.system(node.label);
    case 'repository':
      return t.brain.map.node.repository(node.label);
    case 'note':
      return t.brain.map.node.note(t.brain.kinds[node.note!.kind], node.label);
    case 'path':
      return t.brain.map.node.path(node.label);
    case 'hub':
      return t.brain.map.node.hub;
  }
}

const clip = (text: string, size: number): string => (text.length > size ? `${text.slice(0, size - 1)}…` : text);

interface View {
  k: number;
  x: number;
  y: number;
}
/** Até quantas notas o mapa mostra o nome de todas sem aproximar. */
const FEW_NOTES = 16;
const MIN_ZOOM = 0.4;
const MAX_ZOOM = 4;
const clampZoom = (k: number): number => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, k));

/** O que cada agente faz por cima do mapa, já com onde o crachá dele fica. */
interface AgentMark {
  activity: BrainActivity;
  x: number;
  y: number;
  targets: MapNode[];
}

function agentMarks(activity: readonly BrainActivity[], layout: MapLayout, box: { x: number; y: number; width: number; height: number }): AgentMark[] {
  const marks: AgentMark[] = [];
  activity.forEach((each, index) => {
    const targets = each.targets.map((id) => layout.byId.get(id)).filter((node): node is MapNode => node !== undefined);
    if (targets.length === 0) return;
    const cx = targets.reduce((sum, node) => sum + node.x, 0) / targets.length;
    const cy = targets.reduce((sum, node) => sum + node.y, 0) / targets.length;
    const length = Math.hypot(cx, cy);
    const [dx, dy] = length < 1 ? [0, -1] : [cx / length, cy / length];
    // Fora do miolo, longe o bastante para não cobrir as notas, e um ao lado do outro quando são vários.
    const away = 120;
    const side = (index - (activity.length - 1) / 2) * 64;
    // Sempre dentro do quadro, para o crachá não ficar cortado.
    const x = Math.min(box.x + box.width - 50, Math.max(box.x + 50, cx + dx * away - dy * side));
    const y = Math.min(box.y + box.height - 60, Math.max(box.y + 30, cy + dy * away + dx * side));
    marks.push({ activity: each, x, y, targets });
  });
  return marks;
}

/** Uma elipse suave atrás de cada sistema e do que é dele: os "lobos" do cérebro. */
function lobesOf(layout: MapLayout): Array<{ group: string; x: number; y: number; rx: number; ry: number }> {
  const byGroup = new Map<string, MapNode[]>();
  for (const node of layout.nodes) {
    if (!node.group) continue;
    byGroup.set(node.group, [...(byGroup.get(node.group) ?? []), node]);
  }
  return [...byGroup].map(([group, nodes]) => {
    const x = nodes.reduce((sum, node) => sum + node.x, 0) / nodes.length;
    const y = nodes.reduce((sum, node) => sum + node.y, 0) / nodes.length;
    const rx = Math.max(110, ...nodes.map((node) => Math.abs(node.x - x))) + 50;
    const ry = Math.max(110, ...nodes.map((node) => Math.abs(node.y - y))) + 50;
    return { group, x, y, rx, ry };
  });
}

export interface BrainMapProps {
  graph: BrainGraph;
  activity: readonly BrainActivity[];
  selected?: string;
  onSelect: (id: string | undefined) => void;
  /** Os pontos que combinam com a busca; `undefined` sem busca. */
  found?: ReadonlySet<string>;
  className?: string;
}

export function BrainMap({ graph, activity, selected, onSelect, found, className }: BrainMapProps): ReactNode {
  const svgRef = useRef<SVGSVGElement>(null);
  const positions = useRef<Map<string, { x: number; y: number }>>(undefined);
  const layout = useMemo(() => {
    const next = layoutOf(graph, positions.current);
    positions.current = new Map(next.nodes.map((node) => [node.id, { x: node.x, y: node.y }]));
    return next;
  }, [graph]);
  // O enquadramento muda só quando entram ou saem pontos, não a cada passo da simulação.
  const box = useMemo(() => boundsOf(layout.nodes, 80, layout.nodes.filter((node) => node.kind === 'note').length <= FEW_NOTES ? 130 : 40), [layout]);
  const [view, setView] = useState<View>({ k: 1, x: 0, y: 0 });
  const [hover, setHover] = useState<string>();
  const [, setFrame] = useState(0);

  // Enquanto um ponto é arrastado, a simulação roda de verdade e o mapa redesenha a cada passo.
  useEffect(() => {
    const simulation = layout.simulation;
    simulation.on('tick', () => {
      positions.current = new Map(layout.nodes.map((node) => [node.id, { x: node.x, y: node.y }]));
      setFrame((frame) => frame + 1);
    });
    return () => {
      simulation.on('tick', null);
      simulation.stop();
    };
  }, [layout]);

  const neighbors = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const link of graph.links) {
      map.set(link.source, (map.get(link.source) ?? new Set()).add(link.target));
      map.set(link.target, (map.get(link.target) ?? new Set()).add(link.source));
    }
    return map;
  }, [graph]);

  const focus = hover ?? selected;
  const near = focus ? new Set([focus, ...(neighbors.get(focus) ?? [])]) : undefined;
  const lit = new Map<string, 'reading' | 'writing'>();
  for (const each of activity) for (const target of each.targets) if (!lit.has(target) || each.action === 'writing') lit.set(target, each.action);
  const marks = agentMarks(activity, layout, box);
  const lobes = lobesOf(layout);

  const fewNotes = graph.nodes.filter((node) => node.kind === 'note').length <= FEW_NOTES;
  const dimmed = (id: string): boolean => (near ? !near.has(id) : found ? !found.has(id) : false);
  const showLabel = (node: GraphNode): boolean => {
    if (node.kind === 'system' || node.kind === 'hub' || node.kind === 'repository') return true;
    if (near?.has(node.id) || found?.has(node.id) || node.id === selected) return true;
    // Com poucas notas, todas têm nome; com muitas, os nomes aparecem ao aproximar.
    return node.kind === 'note' ? view.k >= (fewNotes ? 1 : 1.7) : view.k >= 2.4;
  };

  /* --------------------------------------------- mover, aproximar, arrastar */

  /** De um ponto da tela para as coordenadas do mapa (antes do zoom da pessoa). */
  function toBox(clientX: number, clientY: number): { x: number; y: number } {
    const svg = svgRef.current;
    const matrix = svg?.getScreenCTM();
    if (!svg || !matrix) return { x: 0, y: 0 };
    const point = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
    return { x: point.x, y: point.y };
  }
  const toMap = (clientX: number, clientY: number): { x: number; y: number } => {
    const point = toBox(clientX, clientY);
    return { x: (point.x - view.x) / view.k, y: (point.y - view.y) / view.k };
  };

  function zoomAt(factor: number, at: { x: number; y: number }): void {
    setView((current) => {
      const k = clampZoom(current.k * factor);
      return { k, x: at.x - ((at.x - current.x) * k) / current.k, y: at.y - ((at.y - current.y) * k) / current.k };
    });
  }
  const center = (): { x: number; y: number } => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

  function onWheel(event: ReactWheelEvent<SVGSVGElement>): void {
    zoomAt(Math.exp(-event.deltaY * 0.0015), toBox(event.clientX, event.clientY));
  }

  const drag = useRef<{ kind: 'pan' | 'node'; id?: string; startX: number; startY: number; view: View; moved: boolean }>(undefined);

  function onPointerDown(event: ReactPointerEvent<SVGSVGElement>): void {
    if (event.button !== 0) return;
    const id = (event.target as Element).closest<SVGGElement>('[data-node]')?.dataset.node;
    drag.current = { kind: id ? 'node' : 'pan', id, startX: event.clientX, startY: event.clientY, view, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: ReactPointerEvent<SVGSVGElement>): void {
    const current = drag.current;
    if (!current) return;
    if (!current.moved && Math.hypot(event.clientX - current.startX, event.clientY - current.startY) < 4) return;
    current.moved = true;
    if (current.kind === 'pan') {
      const start = toBox(current.startX, current.startY);
      const here = toBox(event.clientX, event.clientY);
      setView({ ...current.view, x: current.view.x + here.x - start.x, y: current.view.y + here.y - start.y });
      return;
    }
    const node = layout.byId.get(current.id!);
    if (!node) return;
    const at = toMap(event.clientX, event.clientY);
    node.fx = at.x;
    node.fy = at.y;
    layout.simulation.alphaTarget(0.25).restart();
  }

  function onPointerUp(): void {
    const current = drag.current;
    drag.current = undefined;
    if (!current) return;
    if (current.kind === 'node') {
      const node = layout.byId.get(current.id!);
      if (node) {
        node.fx = null;
        node.fy = null;
      }
      layout.simulation.alphaTarget(0);
      if (!current.moved) onSelect(current.id === selected ? undefined : current.id);
    } else if (!current.moved) onSelect(undefined);
  }

  function onNodeKey(event: KeyboardEvent<SVGGElement>, id: string): void {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect(id === selected ? undefined : id);
    }
  }

  /* ------------------------------------------------------------- desenho */

  const lines = graph.links.map((link) => {
    const source = layout.byId.get(link.source);
    const target = layout.byId.get(link.target);
    if (!source || !target) return null;
    const on = focus !== undefined && (link.source === focus || link.target === focus);
    const off = near ? !on : found ? !(found.has(link.source) && found.has(link.target)) : false;
    return (
      <line
        key={link.id}
        x1={source.x}
        y1={source.y}
        x2={target.x}
        y2={target.y}
        className={cx('brain-link', `brain-link--${link.kind}`, on && 'is-on', off && 'is-off')}
      />
    );
  });

  return (
    <div className={cx('brain-map relative isolate overflow-hidden', className)}>
      <svg
        ref={svgRef}
        role="group"
        aria-label={t.brain.map.label}
        className="block size-full touch-none select-none"
        viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`}
        preserveAspectRatio="xMidYMid meet"
        onWheel={onWheel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => setHover(undefined)}
      >
        <defs>
          <radialGradient id="brain-lobe">
            <stop offset="0%" stopColor="var(--brain-glow)" stopOpacity={1} />
            <stop offset="70%" stopColor="var(--brain-glow-2)" stopOpacity={0.6} />
            <stop offset="100%" stopColor="var(--brain-glow-2)" stopOpacity={0} />
          </radialGradient>
          <filter id="brain-glow" x="-100%" y="-100%" width="300%" height="300%">
            <feGaussianBlur stdDeviation="5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          <g aria-hidden>
            {lobes.map((lobe) => (
              <ellipse key={lobe.group} cx={lobe.x} cy={lobe.y} rx={lobe.rx} ry={lobe.ry} fill="url(#brain-lobe)" />
            ))}
          </g>
          <g aria-hidden>{lines}</g>
          <g aria-hidden>
            {marks.flatMap((mark) =>
              mark.targets.map((target) => {
                const reading = mark.activity.action === 'reading';
                // A linha vai do que é lido para o agente, ou do agente para o que ele escreveu: o tracejado anda nesse sentido.
                const [from, to] = reading ? [target, mark] : [mark, target];
                return (
                  <line
                    key={`${mark.activity.id}-${target.id}`}
                    x1={from.x}
                    y1={from.y}
                    x2={to.x}
                    y2={to.y}
                    className={cx('brain-beam', reading ? 'brain-beam--reading' : 'brain-beam--writing')}
                  />
                );
              }),
            )}
          </g>
          <g aria-hidden>
            {[...lit].map(([id, action]) => {
              const at = layout.byId.get(id);
              return at ? <circle key={id} cx={at.x} cy={at.y} r={at.radius + 4} className={cx('brain-lit', action === 'writing' && 'brain-lit--writing')} /> : null;
            })}
          </g>
          <g>
            {graph.nodes.map((node) => {
              const at = layout.byId.get(node.id);
              if (!at) return null;
              const glow = lit.get(node.id);
              const chosen = node.id === selected;
              const label = showLabel(node);
              const big = node.kind === 'system' || node.kind === 'hub';
              return (
                <g key={node.id} transform={`translate(${at.x} ${at.y})`}>
                <g
                  data-node={node.id}
                  data-kind={node.kind}
                  data-lit={glow}
                  role="button"
                  tabIndex={0}
                  aria-label={nameOf(node)}
                  aria-pressed={chosen}
                  className={cx('brain-node', dimmed(node.id) && 'is-off', chosen && 'is-chosen')}
                  onPointerEnter={() => setHover(node.id)}
                  onPointerLeave={() => setHover((current) => (current === node.id ? undefined : current))}
                  onFocus={() => setHover(node.id)}
                  onBlur={() => setHover(undefined)}
                  onKeyDown={(event) => onNodeKey(event, node.id)}
                >
                  {chosen ? <circle r={at.radius + 5} className="brain-chosen" /> : null}
                  <circle
                    r={at.radius}
                    fill={fillOf(node)}
                    className={cx('brain-dot', node.note?.status === 'review' && 'brain-dot--review')}
                    filter={big || glow ? 'url(#brain-glow)' : undefined}
                  />
                  {node.kind === 'hub' ? <circle r={at.radius - 5} className="brain-hub-core" /> : null}
                </g>
                  {/* O nome visível fica fora do botão: o botão diz o nome inteiro, a tela mostra o nome curto. */}
                  {label ? (
                    <text
                      aria-hidden
                      pointerEvents="none"
                      className={cx('brain-label', `brain-label--${node.kind}`)}
                      x={node.kind === 'note' || node.kind === 'path' ? at.radius + 5 : 0}
                      y={node.kind === 'note' || node.kind === 'path' ? 3.5 : at.radius + (big ? 17 : 13)}
                      textAnchor={node.kind === 'note' || node.kind === 'path' ? 'start' : 'middle'}
                    >
                      {node.kind === 'note' ? clip(node.label, near?.has(node.id) || chosen ? 42 : 26) : node.kind === 'path' ? shortPath(node.label) : node.label}
                    </text>
                  ) : null}
                </g>
              );
            })}
          </g>
          <g aria-hidden>
            {marks.map((mark) => {
              const Icon = WORKER_ICON[mark.activity.worker];
              const reading = mark.activity.action === 'reading';
              return (
                <g key={mark.activity.id} transform={`translate(${mark.x} ${mark.y})`} className="brain-agent" data-worker={mark.activity.worker} data-action={mark.activity.action}>
                  <circle r={22} className="brain-agent-ping" />
                  <circle r={17} className="brain-agent-badge" filter="url(#brain-glow)" />
                  <Icon x={-9} y={-9} width={18} height={18} className="brain-agent-icon" />
                  <text y={33} textAnchor="middle" className="brain-agent-name">
                    {workerName(mark.activity.worker)}
                  </text>
                  <text y={46} textAnchor="middle" className="brain-agent-doing">
                    {reading ? t.brain.map.now.readingShort : t.brain.map.now.writingShort}
                  </text>
                </g>
              );
            })}
          </g>
        </g>
      </svg>

      <div className="absolute top-3 right-3 flex flex-col overflow-hidden rounded-md border border-border bg-card/90 shadow-sm backdrop-blur">
        <MapButton label={t.brain.map.zoomIn} onClick={() => zoomAt(1.3, center())}>
          <Plus aria-hidden className="size-4" />
        </MapButton>
        <MapButton label={t.brain.map.zoomOut} onClick={() => zoomAt(1 / 1.3, center())}>
          <Minus aria-hidden className="size-4" />
        </MapButton>
        <MapButton label={t.brain.map.fit} onClick={() => setView({ k: 1, x: 0, y: 0 })}>
          <Maximize2 aria-hidden className="size-4" />
        </MapButton>
      </div>

      <Legend />
      <p className="pointer-events-none absolute top-3 left-4 hidden text-caption text-muted-foreground md:block">{t.brain.map.hint}</p>
    </div>
  );
}

function MapButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }): ReactNode {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="grid size-8 place-items-center text-muted-foreground not-last:border-b not-last:border-border hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
    >
      {children}
    </button>
  );
}

/** As cores do mapa, sempre com o nome ao lado. */
function Legend(): ReactNode {
  const dot = (color: string, size = 'size-2.5'): ReactNode => <span aria-hidden className={cx('inline-block shrink-0 rounded-full', size)} style={{ background: color }} />;
  return (
    <div
      role="list"
      aria-label={t.brain.map.legend}
      className="absolute bottom-3 left-3 flex max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-x-3 gap-y-1.5 rounded-md border border-border bg-card/85 px-3 py-2 text-caption text-muted-foreground shadow-sm backdrop-blur md:max-w-[34rem]"
    >
      <span role="listitem" className="flex items-center gap-1.5">
        {dot('var(--brain-system)', 'size-3')}
        {t.brain.map.system}
      </span>
      <span role="listitem" className="flex items-center gap-1.5">
        {dot('var(--brain-repository)')}
        {t.brain.map.repository}
      </span>
      {NOTE_KINDS.map((kind) => (
        <span role="listitem" key={kind} className="flex items-center gap-1.5">
          {dot(`var(--brain-${kind})`)}
          {t.brain.kinds[kind]}
        </span>
      ))}
      <span role="listitem" className="flex items-center gap-1.5">
        {dot('var(--brain-path)', 'size-1.5')}
        {t.brain.map.path}
      </span>
      <span role="listitem" className="flex items-center gap-1.5">
        {dot('var(--kind-agent)')}
        {t.brain.map.agent}
      </span>
    </div>
  );
}
