/**
 * As palavras de "Quanto o Maestro consulta" (`t.usage`): quantos pedidos o
 * app faz a cada serviço e quão perto está do limite. Frases curtas, o número
 * primeiro, e o que a pessoa pode fazer quando algo está apertado.
 */

import type { UsageLevel, UsageService } from '../domain/connections/usage';
import { clock } from './format/dates';

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);
const number = (value: number): string => value.toLocaleString('pt-BR');

const service: Record<UsageService, string> = {
  azure: 'Azure DevOps',
  microsoft365: 'Microsoft 365 (Teams e calendário)',
  datadog: 'Datadog',
  aws: 'AWS',
  github: 'GitHub e Copilot',
  login: 'Logins',
  other: 'Outros endereços',
};

const serviceShort: Record<UsageService, string> = {
  azure: 'Azure DevOps',
  microsoft365: 'Microsoft 365',
  datadog: 'Datadog',
  aws: 'AWS',
  github: 'GitHub',
  login: 'Logins',
  other: 'Outros',
};

const level: Record<UsageLevel, string> = {
  ok: 'Tranquilo',
  near: 'Perto do limite',
  blocked: 'Mandou esperar',
};

export const usageTexts = {
  title: 'Quanto o Maestro consulta',
  intro: 'Quantos pedidos o app faz a cada serviço, hora a hora. Se um serviço disser que está perto do limite, o Maestro avisa no sino e confere menos vezes até passar.',
  service,
  serviceShort,
  level,
  columns: { service: 'Serviço', lastHour: 'Última hora', today: 'Hoje', day: 'Últimas 24 horas', status: 'Situação' },
  calls: (count: number) => `${number(count)} ${plural(count, 'pedido', 'pedidos')}`,
  totals: (lastHour: number, today: number) => `${number(lastHour)} ${plural(lastHour, 'pedido', 'pedidos')} na última hora · ${number(today)} hoje`,
  since: (at: string) => `Contando desde ${clock(new Date(at))}, quando o app abriu. Só fica neste computador e recomeça quando o app abre de novo.`,
  share: (share: number) => `${Math.round(share * 100)}% do limite usado`,
  waitUntil: (date: Date) => `até ${clock(date)}`,
  throttled: (count: number) => `${number(count)} ${plural(count, 'vez', 'vezes')} mandou esperar nas últimas 24 horas`,
  failed: (count: number) => `${number(count)} sem resposta`,
  hourBar: (hoursAgo: number, count: number) => (hoursAgo === 0 ? `Esta hora: ${count}` : `Há ${hoursAgo} ${plural(hoursAgo, 'hora', 'horas')}: ${count}`),
  nothing: 'Ainda nenhum pedido contado. Os números aparecem no primeiro minuto depois que uma conexão começar a conferir.',
  desktopOnly: 'A contagem é feita pelo app instalado no computador. Aqui, os números são de exemplo.',
  battery: {
    on: 'O computador está na bateria: o Maestro confere com metade da frequência.',
    off: 'O computador está na tomada: as conferidas seguem o tempo normal.',
    label: 'Conferir menos vezes na bateria',
    hint: 'Na bateria, as conferidas do Azure, do Teams e do calendário esperam o dobro do tempo. Economiza bateria e pedidos.',
  },
  pace: {
    near: 'Enquanto um serviço estiver perto do limite, as conferidas dele esperam o dobro; se mandou esperar, quatro vezes mais.',
  },
  page: (from: number, to: number, total: number) => `${from}–${to} de ${total}`,
  alert: (which: UsageService, at: UsageLevel, until?: Date) =>
    at === 'blocked'
      ? {
          title: `${serviceShort[which]} mandou o Maestro esperar`,
          body: `O serviço segurou os pedidos${until ? ` até ${clock(until)}` : ''}. O Maestro já está conferindo menos vezes; nada precisa ser feito agora.`,
        }
      : {
          title: `${serviceShort[which]} perto do limite de pedidos`,
          body: 'O Maestro passou a conferir menos vezes até o serviço folgar. Veja quanto ele consulta em Conexões.',
        },
};
