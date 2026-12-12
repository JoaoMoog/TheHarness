/**
 * As palavras dos serviços no Datadog (`t.datadog`), na Sala. Mesmas regras
 * da casa: frases curtas, botões dizem o que acontece.
 */

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);
const number = (count: number): string => count.toLocaleString('pt-BR');

export const datadogTexts = {
  title: 'Serviços no Datadog',
  state: { alert: 'Em alerta', warn: 'Em aviso', nodata: 'Sem dados', ok: 'OK' },
  summary: (alert: number, warn: number, ok: number, nodata = 0) =>
    [
      alert > 0 ? `${alert} em alerta` : '',
      warn > 0 ? `${warn} em aviso` : '',
      nodata > 0 ? `${nodata} sem dados` : '',
      `${ok} ok`,
    ].filter(Boolean).join(' · '),
  env: (env: string) => `ambiente ${env}`,
  read: (time: string) => `Lido ${time}`,
  readNow: 'Ler agora',
  readDone: 'Datadog lido de novo.',
  errors: (count: number) => plural(count, '1 erro na última hora', `${number(count)} erros na última hora`),
  noErrors: 'sem erros na última hora',
  rising: (before: number) => `subindo (eram ${number(before)} na hora anterior)`,
  monitors: (count: number) => plural(count, '1 monitor', `${count} monitores`),
  noMonitors: 'sem monitor',
  firing: 'Disparando:',
  noLogs: 'Sem acesso aos logs: dê a permissão logs_read_data ao token para ver os erros de cada serviço.',
  problem: (said: string) => `A última leitura não deu (${said}). Mostrando a anterior.`,
  empty: 'Nenhum serviço apareceu nos monitores nem nos logs. Confira o filtro em Ajustes › Avançado (DATADOG_MONITORES, DATADOG_SERVICOS).',
  allCalm: 'Todos os serviços estão bem.',
  filter: { attention: 'Pedem atenção', all: 'Todos' },
  filterLabel: 'Quais serviços mostrar',
  openLogs: 'Ver erros no Datadog',
  openLogsNamed: (service: string) => `Ver os erros de ${service} no Datadog`,
  openMonitors: 'Abrir os monitores no Datadog',
  columns: { service: 'Serviço', state: 'Estado', errors: 'Erros (1 h)' },
};
