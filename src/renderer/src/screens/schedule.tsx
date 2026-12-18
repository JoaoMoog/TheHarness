import { CalendarDays, FlaskConical, GitBranch, History as HistoryIcon, Library, Plus, Presentation, Rocket } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { BoardItem } from '@shared/domain/delivery/release-board';
import { Button, Panel, ScreenHeader, cx } from '@/components/kit';
import { Calendar, GateLegend, useReleaseBoard } from '@/components/release-board';
import { DeskBoard, DeskGuard, DeskTrail } from '@/components/release-desk';
import { ReleasePlanPanel } from '@/components/release-plan';
import { DeadBranchesPanel } from '@/components/dead-branches';
import { DependenciesPanel } from '@/components/dependencies';
import { PrEnvironmentsPanel } from '@/components/pr-environments';
import { HelpTip } from '@/components/help';
import { useApp } from '@/lib/app';
import { useRemembered } from '@/lib/remembered';
import { t } from '@/textos';
import { Agenda, Releases } from './promotions';
import { History } from './environments';

/**
 * Gestão de release (18/12, plano aprovado pelo João: "tudo numa tela,
 * bater o olho e já entender"). Junta o que era Agendar subidas, Entregas ›
 * Subidas e Ambientes:
 *
 * - no alto, a linha vermelha (o que fica fora de produção) e o quadro de
 *   quatro colunas: entrando, homologando, pronto, vai subir;
 * - ao lado, o caminho do card clicado (card, branch, PR, pipeline,
 *   ambiente) com o próximo passo;
 * - "+ Subir" abre o modal único (para onde, branch, pipeline e etapas,
 *   agentes, horário);
 * - embaixo, uma fileira de botões abre um pedaço por vez: as Subidas, o
 *   calendário, os ambientes de teste por PR, as bibliotecas, o histórico e
 *   as branches mortas.
 */

const d = t.agendar.desk;

export type DeskPart = 'releases' | 'calendar' | 'prEnvironments' | 'libraries' | 'history' | 'dead';

const PARTS: ReadonlyArray<{ id: DeskPart; icon: typeof Rocket }> = [
  { id: 'releases', icon: Rocket },
  { id: 'calendar', icon: CalendarDays },
  { id: 'prEnvironments', icon: FlaskConical },
  { id: 'libraries', icon: Library },
  { id: 'history', icon: HistoryIcon },
  { id: 'dead', icon: GitBranch },
];

const PART_VALUES = ['none', ...PARTS.map((part) => part.id)] as const;

function CalendarPart(): ReactNode {
  const { features } = useApp();
  const board = useReleaseBoard();
  return (
    <>
      <Panel>
        <div className="flex flex-col gap-3 p-4 sm:p-5">
          <Calendar board={board} />
          <GateLegend />
        </div>
      </Panel>
      <Agenda />
      {features.release ? <ReleasePlanPanel /> : null}
    </>
  );
}

function Part({ id }: { id: DeskPart }): ReactNode {
  switch (id) {
    case 'releases':
      return <Releases />;
    case 'calendar':
      return <CalendarPart />;
    case 'prEnvironments':
      return <PrEnvironmentsPanel />;
    case 'libraries':
      return <DependenciesPanel />;
    case 'history':
      return <History />;
    case 'dead':
      return <DeadBranchesPanel />;
  }
}

export function ScheduleScreen({ part: initial }: { part?: DeskPart }): ReactNode {
  const { open } = useApp();
  const [selected, setSelected] = useState<BoardItem | null>(null);
  const [remembered, setRemembered] = useRemembered('gestao-release:parte', PART_VALUES, 'releases');
  // Vindo de um endereço antigo (Ambientes), abre o pedaço dele; depois vale o que a pessoa clicar.
  const [first, setFirst] = useState<DeskPart | undefined>(initial);
  const shown: DeskPart | null = first ?? (remembered === 'none' ? null : remembered);
  const choose = (next: DeskPart): void => {
    setFirst(undefined);
    setRemembered(shown === next ? 'none' : next);
  };
  return (
    <>
      <ScreenHeader
        title={t.agendar.title}
        help={<HelpTip topic="promotions" />}
        intro={t.agendar.intro}
        actions={
          <>
            <Button variant="ghost" icon={<Presentation aria-hidden className="size-4" />} onClick={() => open({ kind: 'demo-script' })}>
              {t.people.demo.button}
            </Button>
            <Button variant="primary" icon={<Plus aria-hidden className="size-4" />} onClick={() => open({ kind: 'release-desk' })} data-testid="desk-subir">
              {d.subir}
            </Button>
          </>
        }
      />
      <DeskGuard />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)]" data-release-board>
        <Panel>
          <div className="p-3 sm:p-4">
            <DeskBoard selected={selected?.key ?? null} onSelect={(item) => setSelected(selected?.key === item.key ? null : item)} />
          </div>
        </Panel>
        <Panel>
          <div className="p-4 sm:p-5" aria-live="polite">
            <DeskTrail item={selected} />
          </div>
        </Panel>
      </div>
      <nav aria-label={t.agendar.title} className="flex flex-wrap gap-1.5" data-desk-parts>
        {PARTS.map(({ id, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-pressed={shown === id}
            data-desk-part={id}
            onClick={() => choose(id)}
            className={cx(
              'inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              shown === id ? 'border-primary bg-primary/10 font-medium text-foreground' : 'border-border text-muted-foreground hover:border-border-strong hover:text-foreground',
            )}
          >
            <Icon aria-hidden className="size-4" />
            {d.folds[id]}
          </button>
        ))}
      </nav>
      {shown ? <Part id={shown} /> : null}
    </>
  );
}
