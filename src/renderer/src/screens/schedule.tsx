import { CalendarDays, Ellipsis, FlaskConical, GitBranch, History as HistoryIcon, Library, Plus, Presentation, Rocket } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { BoardItem } from '@shared/domain/delivery/release-board';
import { Button, Modal, Panel, ScreenHeader, cx } from '@/components/kit';
import { MoreItem, MoreMenu } from '@/components/modal-row';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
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
 *
 * 0.128.0 (resumo na tela, detalhe no modal): o quadro ocupa a largura toda e
 * o caminho do card abre num modal; da fileira ficam Subidas e Calendário, o
 * resto entra em "Mais"; o roteiro da demo vai para o "Mais" do alto.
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

/** Os pedaços que ficam à vista na fileira; os outros entram em "Mais". */
const MAIN_PARTS: readonly DeskPart[] = ['releases', 'calendar'];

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

const pill = (on: boolean): string =>
  cx(
    'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
    on ? 'border-primary bg-primary/10 font-medium text-foreground' : 'border-border text-muted-foreground hover:border-border-strong hover:text-foreground',
  );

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
            <MoreMenu id="release-desk">
              <MoreItem icon={<Presentation aria-hidden className="size-4" />} onClick={() => open({ kind: 'demo-script' })}>
                {t.people.demo.button}
              </MoreItem>
            </MoreMenu>
            <Button variant="primary" icon={<Plus aria-hidden className="size-4" />} onClick={() => open({ kind: 'release-desk' })} data-testid="desk-subir">
              {d.subir}
            </Button>
          </>
        }
      />
      <DeskGuard />
      <Panel>
        <div className="p-3 sm:p-4" data-release-board>
          <DeskBoard selected={selected?.key ?? null} onSelect={(item) => setSelected(selected?.key === item.key ? null : item)} />
        </div>
      </Panel>
      {selected ? (
        <Modal title={selected.cardId !== undefined ? `#${selected.cardId} · ${selected.title}` : selected.title} width="lg" onClose={() => setSelected(null)}>
          <div aria-live="polite">
            <DeskTrail item={selected} bare />
          </div>
        </Modal>
      ) : null}
      <nav aria-label={t.agendar.title} className="flex flex-wrap gap-1.5" data-desk-parts>
        {PARTS.filter(({ id }) => MAIN_PARTS.includes(id) || shown === id).map(({ id, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-pressed={shown === id}
            data-desk-part={id}
            onClick={() => choose(id)}
            className={pill(shown === id)}
          >
            <Icon aria-hidden className="size-4" />
            {d.folds[id]}
          </button>
        ))}
        <Popover>
          <PopoverTrigger asChild>
            <button type="button" data-desk-parts-more className={pill(false)}>
              <Ellipsis aria-hidden className="size-4" />
              {t.common.more}
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" aria-label={t.common.more} className="flex w-[min(18rem,calc(100vw-1.5rem))] flex-col gap-0.5 p-1.5">
            {PARTS.filter(({ id }) => !MAIN_PARTS.includes(id)).map(({ id, icon: Icon }) => (
              <MoreItem key={id} pressed={shown === id} data-desk-part={id} icon={<Icon aria-hidden className="size-4" />} onClick={() => choose(id)}>
                {d.folds[id]}
              </MoreItem>
            ))}
          </PopoverContent>
        </Popover>
      </nav>
      {shown ? <Part id={shown} /> : null}
    </>
  );
}
