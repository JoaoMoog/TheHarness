import type { Connection, ConnectionStatus } from './model';

/**
 * O Microsoft 365: o calendário e o Teams entram com um login só (o mesmo
 * aplicativo do Entra ID). No estado eles seguem como duas conexões, porque
 * cada uma tem os seus usos (reuniões, pedidos, grupo de homologação) e o seu
 * ensaio; na tela, são um cartão e uma luz só. Aqui está como os dois viram um.
 */

/** O que pesa mais quando os dois discordam: o que está acontecendo, depois o que pede a pessoa, depois o que funciona. */
const WEIGHT: Record<ConnectionStatus, number> = { connecting: 5, attention: 4, connected: 3, disconnected: 2, manual: 1, unavailable: 0 };

/** O cartão que a tela mostra pelo calendário e pelo Teams juntos: o id é o do calendário, o estado é o que pesa mais. */
export function microsoft365View(connections: readonly Connection[]): Connection | undefined {
  const calendar = connections.find((connection) => connection.id === 'calendar');
  if (!calendar) return undefined;
  const teams = connections.find((connection) => connection.id === 'teams');
  // O Teams de copiar e colar (o protótipo na web) não entra no login: tem o cartão dele.
  if (!teams || teams.status === 'manual' || teams.status === 'unavailable') return calendar;
  const first = WEIGHT[teams.status] > WEIGHT[calendar.status] ? teams : calendar;
  // A conta e o método são os do login; o problema que o cartão mostra é o do estado escolhido.
  const login = calendar.account ? calendar : teams;
  const checkedAt = [calendar.checkedAt, teams.checkedAt].filter((at): at is string => Boolean(at)).sort().at(-1);
  const { problem: _calendarProblem, step: _calendarStep, ...rest } = calendar;
  return {
    ...rest,
    status: first.status,
    detail: '',
    ...(login.account ? { account: login.account } : {}),
    ...(login.method ? { method: login.method } : {}),
    ...(first.step ? { step: first.step } : {}),
    ...(first.problem && first.status !== 'connected' ? { problem: first.problem } : {}),
    ...(checkedAt ? { checkedAt } : {}),
  };
}

/** Se o Teams anda junto com o calendário (o login do Microsoft 365), e não como copiar e colar. */
export const teamsInMicrosoft365 = (connection: Connection): boolean =>
  connection.id === 'teams' && connection.status !== 'manual' && connection.status !== 'unavailable';

/** As conexões como a tela as mostra: o Teams some dentro do Microsoft 365 quando entra pelo mesmo login. */
export function connectionsAsShown(connections: readonly Connection[]): Connection[] {
  const merged = microsoft365View(connections);
  return connections.flatMap((connection) => {
    if (teamsInMicrosoft365(connection) && merged) return [];
    if (connection.id === 'calendar' && merged) return [merged];
    return [connection];
  });
}
