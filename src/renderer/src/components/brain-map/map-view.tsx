import { Brain } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { brainActivity, brainGraph } from '@shared/domain/brain/graph';
import { matches } from '@shared/kernel/page';
import { EmptyNote, Panel } from '@/components/kit';
import { ListSearch } from '@/components/pager';
import { useApp } from '@/lib/app';
import { t } from '@/textos';
import { BrainMap } from './brain-map';
import { BrainNowPanel, NodeDetail } from './details';

/**
 * O Cérebro como mapa, a visão principal da tela: o mapa grande à esquerda e,
 * à direita, o detalhe do ponto escolhido. Sem ponto escolhido, a coluna mostra
 * quem está mexendo no Cérebro agora e o que espera pela pessoa (`aside`).
 */
export function BrainMapView({ aside }: { aside?: ReactNode }): ReactNode {
  const { snapshot, now } = useApp();
  const { brain, systems, repositories } = snapshot;
  const graph = useMemo(() => brainGraph({ brain, systems, repositories }, { hub: t.brain.map.hub }), [brain, systems, repositories]);
  const activity = useMemo(() => brainActivity(snapshot, now), [snapshot, now]);
  const [selected, setSelected] = useState<string>();
  const [query, setQuery] = useState('');

  const found = useMemo(
    () => (query.trim() ? new Set(graph.nodes.filter((node) => matches(query, node.label)).map((node) => node.id)) : undefined),
    [graph, query],
  );
  const chosen = selected ? graph.nodes.find((node) => node.id === selected) : undefined;
  const notes = graph.nodes.filter((node) => node.kind === 'note').length;
  const repositoryCount = graph.nodes.filter((node) => node.kind === 'repository').length;

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
      <Panel className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border px-4 py-3">
          <ListSearch className="block w-full max-w-xs" label={t.brain.map.search} value={query} onChange={setQuery} />
          <p className="flex items-center gap-1.5 text-sm text-muted-foreground" aria-live="polite">
            <Brain aria-hidden className="size-4" />
            {found ? t.brain.map.found(found.size) : t.brain.map.summary(notes, repositoryCount)}
          </p>
        </div>
        {notes === 0 && repositoryCount === 0 ? (
          <EmptyNote>{t.brain.map.empty}</EmptyNote>
        ) : (
          <BrainMap graph={graph} activity={activity} selected={chosen?.id} onSelect={setSelected} found={found} className="h-[min(66vh,46rem)] min-h-[28rem]" />
        )}
      </Panel>
      <aside className="flex min-w-0 flex-col gap-4">
        {chosen ? (
          <NodeDetail node={chosen} graph={graph} onSelect={setSelected} />
        ) : (
          <>
            <BrainNowPanel activity={activity} onSelect={setSelected} />
            {aside}
          </>
        )}
      </aside>
    </div>
  );
}
