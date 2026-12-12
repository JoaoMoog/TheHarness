import type { Connection } from '../connections/model';

/**
 * Por que um bloco está vazio, para a tela dizer o porquê e oferecer o botão
 * certo em vez de ficar em branco. Um bloco vazio porque falta uma conexão
 * ensina a conectar; um vazio porque não aconteceu nada diz o que vai aparecer
 * ali e, quando há, como fazer aparecer.
 */

/** O que um bloco precisa ter conectado para ter o que mostrar. `ai` é qualquer uma das IAs. */
export type EmptyNeed = 'azure' | 'ai' | 'folders' | 'calendar';

export type EmptyCause =
  /** Falta conectar isto: o botão leva a Conexões. */
  | { kind: 'connect'; need: EmptyNeed }
  /** Está tudo conectado; só não há nada ainda. */
  | { kind: 'quiet' };

function connected(connections: readonly Pick<Connection, 'id' | 'status'>[], need: EmptyNeed): boolean {
  if (need === 'ai') return connections.some((each) => (each.id === 'copilot' || each.id === 'bedrock') && each.status === 'connected');
  return connections.some((each) => each.id === need && each.status === 'connected');
}

/**
 * Por que o bloco está vazio: a primeira conexão que falta, na ordem dada (a
 * mais importante primeiro), ou nada faltando.
 */
export function emptyCause(needs: readonly EmptyNeed[], connections: readonly Pick<Connection, 'id' | 'status'>[]): EmptyCause {
  const missing = needs.find((need) => !connected(connections, need));
  return missing ? { kind: 'connect', need: missing } : { kind: 'quiet' };
}
