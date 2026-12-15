import type { ReactNode } from 'react';
import type { ConnectableId, Connection, ConnectionId } from '@shared/domain/model';
import { ScreenHeader } from '@/components/kit';
import { ConnectionWatchPanel } from '@/components/connection-watch';
import { connectionsAsShown } from '@shared/domain/connections/microsoft365';
import { useApp } from '@/lib/app';
import { HelpTip } from '@/components/help';
import { t } from '@/textos';
import { DatabasesSection } from '@/components/databases';
import { ProofPanel } from '@/components/proof';
import { ConnectableCard } from './connectable';
import { RepositoriesCard } from './repositories';
import { TeamsCard } from './teams';
import { DatadogCard } from './datadog';
import { CardsProjectPanel, SystemCard } from './systems';
import { UsagePanel } from './usage';

const isConnectable = (connection: Connection): connection is Connection & { id: ConnectableId } =>
  connection.id === 'azure' ||
  connection.id === 'copilot' ||
  connection.id === 'bedrock' ||
  // O Microsoft 365: o calendário e o Teams num cartão só, com um login (o Teams some dentro dele).
  connection.id === 'calendar';

/** A ordem em que os cartões aparecem: o que conectar primeiro vem primeiro. */
const ORDER: readonly ConnectionId[] = ['azure', 'copilot', 'bedrock', 'calendar', 'folders', 'teams', 'datadog'];

export function ConnectionsScreen(): ReactNode {
  const { snapshot, features } = useApp();
  const nothingYet = snapshot.connections.every((connection) => connection.status === 'unavailable' || connection.status === 'manual');
  const shown = connectionsAsShown(snapshot.connections);
  const connections = ORDER.flatMap((id) => shown.find((connection) => connection.id === id) ?? []);
  return (
    <>
      <ScreenHeader title={t.connections.title} help={<HelpTip topic="connections" />} intro={nothingYet ? t.local.connectionsIntro : t.connections.intro} />
      {nothingYet ? null : <ConnectionWatchPanel />}
      {/* Num monitor grande, três por linha: os seis cartões cabem em duas linhas. */}
      <ul className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {connections.map((connection) =>
          connection.id === 'datadog' ? (
            <DatadogCard key={connection.id} connection={connection as Connection & { id: ConnectableId }} />
          ) : isConnectable(connection) ? (
            <ConnectableCard key={connection.id} connection={connection} />
          ) : connection.id === 'folders' ? (
            <RepositoriesCard key={connection.id} connection={connection} />
          ) : (
            <TeamsCard key={connection.id} connection={connection} />
          ),
        )}
      </ul>

      {/* Os bancos de dados que os agentes consultam, só lendo. */}
      <DatabasesSection />

      {/* Quantos pedidos o app faz a cada serviço, e quão perto do limite. */}
      {nothingYet ? null : <UsagePanel />}
      {/* Pôr à prova: conferir de verdade, o modo ensaio e o que já rodou. Só com alguma conexão. */}
      {nothingYet ? null : <ProofPanel />}

      {/* Dizer onde cada sistema fica só faz sentido quando já existe um Azure para olhar. */}
      {features.azure && (snapshot.systems.length > 0 || snapshot.azureProjects.length > 0) ? (
        <section className="flex flex-col gap-4 pt-2">
          <div>
            <h2 className="text-xl font-semibold">{t.connections.systems}</h2>
            <p className="mt-1 text-muted-foreground">{t.connections.systemsIntro}</p>
          </div>
          {/* Antes dos sistemas: dizer qual projeto só guarda cards muda onde os cards de cada um moram. */}
          {snapshot.azureProjects.some((project) => project.boards.length > 0) ? <CardsProjectPanel key={snapshot.settings.cardsProject ?? ''} /> : null}
          {snapshot.systems.map((system) => (
            // Quando o projeto dos cards muda, o rascunho de cada sistema recomeça do que ficou valendo.
            <SystemCard key={`${system.id}:${system.cards.azureProject}:${system.cards.board}`} system={system} />
          ))}
        </section>
      ) : null}
    </>
  );
}
