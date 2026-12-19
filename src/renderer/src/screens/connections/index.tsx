import { useState } from 'react';
import type { ReactNode } from 'react';
import type { ConnectableId, Connection, ConnectionId, ConnectionStatus } from '@shared/domain/model';
import { Boxes, Gauge, ShieldCheck } from 'lucide-react';
import { Modal, Panel, ScreenHeader, cx } from '@/components/kit';
import { ModalRow } from '@/components/modal-row';
import { ConnectionWatchPanel } from '@/components/connection-watch';
import { connectionsAsShown } from '@shared/domain/connections/microsoft365';
import { useApp } from '@/lib/app';
import { HelpTip } from '@/components/help';
import { t } from '@/textos';
import { DatabasesSection } from '@/components/databases';
import { ProofPanel, ProofSummary } from '@/components/proof';
import { ConnectableCard } from './connectable';
import { RepositoriesCard } from './repositories';
import { TeamsCard } from './teams';
import { DatadogCard } from './datadog';
import { CardsProjectPanel, SystemCard } from './systems';
import { UsagePanel, UsageSummary } from './usage';
import { CONNECTION_ICON } from './shared';

const isConnectable = (connection: Connection): connection is Connection & { id: ConnectableId } =>
  connection.id === 'azure' ||
  connection.id === 'copilot' ||
  connection.id === 'bedrock' ||
  // O Microsoft 365: o calendário e o Teams num cartão só, com um login (o Teams some dentro dele).
  connection.id === 'calendar';

/** A ordem em que os cartões aparecem: o que conectar primeiro vem primeiro. */
const ORDER: readonly ConnectionId[] = ['azure', 'copilot', 'bedrock', 'calendar', 'folders', 'teams', 'datadog'];

/** O cartão inteiro de uma conexão: entrar, testar, sair e o que ela alimenta. */
function FullCard({ connection }: { connection: Connection }): ReactNode {
  if (connection.id === 'datadog') return <DatadogCard connection={connection as Connection & { id: ConnectableId }} />;
  if (isConnectable(connection)) return <ConnectableCard connection={connection} />;
  if (connection.id === 'folders') return <RepositoriesCard connection={connection} />;
  return <TeamsCard connection={connection} />;
}

const DOT: Record<ConnectionStatus, string> = {
  connected: 'bg-success',
  connecting: 'bg-primary animate-pulse',
  attention: 'bg-warning',
  disconnected: 'bg-muted-foreground/50',
  manual: 'bg-muted-foreground/50',
  unavailable: 'bg-muted-foreground/30',
};

/**
 * Uma conexão num cartão pequeno (18/12, pedido do João: "compactar"): o
 * ícone, o nome, a bolinha de como está e uma linha (com quem está conectado,
 * ou o que falta). Um clique abre o cartão inteiro num modal.
 */
function ConnectionTile({ connection, onOpen }: { connection: Connection; onOpen: () => void }): ReactNode {
  const Icon = CONNECTION_ICON[connection.id];
  const c = t.connections;
  const line =
    connection.status === 'connected'
      ? connection.account
        ? c.connectedAs(connection.account)
        : c.role[connection.id]
      : connection.problem
        ? c.problem[connection.problem.kind][0]
        : c.role[connection.id];
  const needsMe = connection.status === 'attention' || connection.problem !== undefined;
  const action = c.tileAction[connection.status];
  return (
    <li className="flex">
      {/* O cartão inteiro é clicável (o botão se estica por cima dele), e o nome continua sendo um título. */}
      <article
        className={cx(
          'relative flex w-full min-w-0 items-center gap-3 rounded-lg border bg-card p-3.5 transition-colors hover:border-border-strong has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring',
          needsMe ? 'border-warning/60' : 'border-border',
        )}
        data-connection-tile={connection.id}
        data-status={connection.status}
      >
        <span className="relative grid size-9 shrink-0 place-items-center rounded-lg bg-accent text-primary">
          <Icon aria-hidden className="size-4.5" />
          <span aria-hidden className={cx('absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full ring-2 ring-card', DOT[connection.status])} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <h2 className="truncate text-sm font-semibold">{c.name[connection.id]}</h2>
          <span className={cx('truncate text-caption', needsMe ? 'text-warning' : 'text-muted-foreground')}>{line}</span>
        </span>
        <button
          type="button"
          onClick={onOpen}
          aria-label={c.tileOpen(c.name[connection.id], c.status[connection.status], action)}
          className={cx(
            'shrink-0 cursor-pointer text-caption font-medium outline-none after:absolute after:inset-0 after:rounded-lg after:content-[""]',
            connection.status === 'connected' || connection.status === 'unavailable' ? 'text-muted-foreground' : 'text-primary',
          )}
        >
          {action}
        </button>
      </article>
    </li>
  );
}

export function ConnectionsScreen(): ReactNode {
  const { fullSnapshot: snapshot, features } = useApp();
  const nothingYet = snapshot.connections.every((connection) => connection.status === 'unavailable' || connection.status === 'manual');
  const shown = connectionsAsShown(snapshot.connections);
  const connections = ORDER.flatMap((id) => shown.find((connection) => connection.id === id) ?? []);
  const [openId, setOpenId] = useState<ConnectionId | null>(null);
  const opened = connections.find((connection) => connection.id === openId);
  return (
    <>
      <ScreenHeader title={t.connections.title} help={<HelpTip topic="connections" />} intro={nothingYet ? t.local.connectionsIntro : t.connections.intro} />
      {/* Cartões pequenos, com a bolinha de como está (18/12): o cartão inteiro de cada um abre num modal. */}
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4" aria-label={t.connections.tilesLabel}>
        {connections.map((connection) => (
          <ConnectionTile key={connection.id} connection={connection} onOpen={() => setOpenId(connection.id)} />
        ))}
      </ul>
      {opened ? (
        <Modal title={t.connections.name[opened.id]} onClose={() => setOpenId(null)} width="lg">
          <ul className="flex flex-col [&>li]:border-0 [&>li]:p-0">
            <FullCard connection={opened} />
          </ul>
        </Modal>
      ) : null}
      {/* Os avisos de vencimento vêm depois dos cartões: primeiro o que está ligado, depois o que pode parar. */}
      {nothingYet ? null : <ConnectionWatchPanel />}

      {/* Os bancos de dados que os agentes consultam, só lendo. */}
      <DatabasesSection />

      {/* Quanto o Maestro consulta e Pôr à prova (0.128.0): uma linha cada; o painel inteiro abre no modal. */}
      {nothingYet ? null : (
        <Panel className="gap-0 divide-y divide-border py-0">
          <ModalRow id="usage" title={t.usage.title} icon={<Gauge aria-hidden className="size-4" />} summary={<UsageSummary />} width="xl">
            <UsagePanel />
          </ModalRow>
          <ModalRow id="proof" title={t.proof.title} icon={<ShieldCheck aria-hidden className="size-4" />} summary={<ProofSummary />} width="xl">
            <ProofPanel />
          </ModalRow>
        </Panel>
      )}

      {/* Dizer onde cada sistema fica só faz sentido quando já existe um Azure para olhar. */}
      {features.azure && (snapshot.systems.length > 0 || snapshot.azureProjects.length > 0) ? (
        <section className="flex flex-col gap-4 pt-2">
          <div>
            <h2 className="text-xl font-semibold">{t.connections.systems}</h2>
            <p className="mt-1 text-muted-foreground">{t.connections.systemsIntro}</p>
          </div>
          {/* Antes dos sistemas: dizer qual projeto só guarda cards muda onde os cards de cada um moram. */}
          {snapshot.azureProjects.length > 0 ? <CardsProjectPanel key={snapshot.settings.cardsProject ?? ''} /> : null}
          {/* Uma linha por sistema (0.128.0): onde ficam os cards e o código; o cartão inteiro abre no modal. */}
          {snapshot.systems.length > 0 ? (
            <Panel className="gap-0 divide-y divide-border py-0" aria-label={t.connections.systems}>
              {snapshot.systems.map((system) => (
                <ModalRow
                  key={system.id}
                  id={`system-${system.id}`}
                  title={system.name}
                  icon={<Boxes aria-hidden className="size-4" />}
                  summary={t.connections.systemLine(system.cards.azureProject, system.repositoryIds.length, system.pipelineIds.length)}
                  width="xl"
                >
                  {/* Quando o projeto dos cards muda, o rascunho de cada sistema recomeça do que ficou valendo. */}
                  <SystemCard key={`${system.id}:${system.cards.azureProject}:${system.cards.board}`} system={system} />
                </ModalRow>
              ))}
            </Panel>
          ) : null}
        </section>
      ) : null}
    </>
  );
}
