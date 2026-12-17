import type { Meeting, MeetingShowAs } from '@shared/domain/model';
import { ConnectError } from '@shared/application/ports';
import type { CalendarService } from '@shared/application/ports';
import { accountOf, createGraphLogin, grantedScopes } from './graph-login';
import type { GraphLogin, GraphLoginOptions, TokenAnswer } from './graph-login';
import { mayReadChats } from './teams';

export { m365Problem } from './graph-login';

/**
 * O calendário do Microsoft 365 da pessoa, pelo Microsoft Graph: as reuniões
 * são só lidas; a única escrita é o bloco do modo foco, que o app marca e
 * encurta (com a permissão Calendars.ReadWrite).
 *
 * O login usa o aplicativo que a TI da empresa cadastrou (o ID dele é a
 * variável M365_CLIENT_ID) como aplicativo de computador; como ele funciona
 * está em `graph-login`. No app, ele é o mesmo login do Teams: entrar aqui
 * conecta os dois (o que o aplicativo puder ler). Nada sobre as reuniões é anotado aqui, nem no
 * diagnóstico: só endereços, status e tempos.
 */

/** Qualquer um destes deixa o app ler as reuniões. */
const CALENDAR_SCOPE = /^Calendars\.(ReadBasic|Read|ReadWrite)(\.All|\.Shared)?$/i;
/** O Graph entrega uma lista longa em páginas; um dia tem bem menos reuniões que isso. */
const MAX_PAGES = 20;

/** As opções de um login próprio, ou o login do Microsoft 365 que o calendário divide com o Teams. */
export type M365Options = GraphLoginOptions | { login: GraphLogin };

/** O que a aba do navegador diz quando o login do Microsoft 365 termina. */
export const M365_DONE = 'O Maestro já está ligado ao seu Microsoft 365 (calendário e Teams). Pode fechar esta aba e voltar para o app.';

/** Uma reunião, do jeito que o Graph a entrega. */
interface GraphEvent {
  id?: string;
  subject?: string | null;
  start?: { dateTime?: string; timeZone?: string };
  end?: { dateTime?: string; timeZone?: string };
  showAs?: string;
  isAllDay?: boolean;
  isCancelled?: boolean;
  responseStatus?: { response?: string };
  onlineMeeting?: { joinUrl?: string } | null;
}

/** Os horários do Graph vêm sem fuso quando pedidos em UTC ("2026-11-25T13:00:00.0000000"). */
function momentOf(value: { dateTime?: string; timeZone?: string } | undefined): string | null {
  const text = value?.dateTime;
  if (!text) return null;
  const trimmed = text.replace(/(\.\d{3})\d+$/, '$1');
  const at = new Date(/[zZ]|[+-]\d\d:\d\d$/.test(trimmed) ? trimmed : `${trimmed}Z`);
  return Number.isNaN(at.getTime()) ? null : at.toISOString();
}

const SHOW_AS: Record<string, MeetingShowAs> = {
  free: 'free',
  tentative: 'tentative',
  busy: 'busy',
  oof: 'oof',
  workingelsewhere: 'elsewhere',
};

/** Só um endereço de reunião do próprio Teams serve para achar a transcrição. */
function teamsJoinUrl(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && /(^|\.)teams\.(microsoft|live)\.com$/i.test(url.hostname) ? value : undefined;
  } catch {
    return undefined;
  }
}

/**
 * A transcrição (WebVTT) como texto simples: "Fulano: o que disse", uma fala
 * por linha, sem os tempos. Falas seguidas da mesma pessoa viram uma linha só.
 */
export function plainTranscript(vtt: string): string {
  const lines: string[] = [];
  let last = '';
  const rows = vtt.split(/\r?\n/);
  for (const [index, raw] of rows.entries()) {
    const line = raw.trim();
    // O número (ou id) de cada fala vem logo antes da linha dos tempos: fica de fora.
    if (!line || line === 'WEBVTT' || /-->/.test(line) || /-->/.test(rows[index + 1] ?? '') || /^(NOTE|STYLE)\b/.test(line)) continue;
    const voice = /^<v\s+([^>]+)>(.*?)(<\/v>)?$/.exec(line);
    const who = voice ? voice[1]!.trim() : '';
    const said = (voice ? voice[2]! : line).replace(/<[^>]+>/g, '').trim();
    if (!said) continue;
    if (who && who === last && lines.length > 0) lines[lines.length - 1] += ` ${said}`;
    else lines.push(who ? `${who}: ${said}` : said);
    if (who) last = who;
  }
  return lines.join('\n');
}

/** Uma reunião do jeito que o app guarda, ou nada quando a do Graph não é uma que o app entende. */
export function meetingOf(event: GraphEvent): Meeting | null {
  const start = momentOf(event.start);
  const end = momentOf(event.end);
  if (!event.id || !start || !end || end <= start) return null;
  return {
    id: event.id,
    subject: (event.subject ?? '').trim(),
    start,
    end,
    showAs: SHOW_AS[(event.showAs ?? '').toLowerCase()] ?? 'unknown',
    allDay: event.isAllDay === true,
    cancelled: event.isCancelled === true,
    declined: event.responseStatus?.response === 'declined',
    ...(teamsJoinUrl(event.onlineMeeting?.joinUrl) ? { joinUrl: teamsJoinUrl(event.onlineMeeting?.joinUrl)! } : {}),
  };
}

/** Se o login deixa o app ler o calendário. Desconhecido (nada dito) conta como sim: se não deixar, o Graph vai dizer não. */
export function mayReadCalendar(answer: Pick<TokenAnswer, 'access_token' | 'scope'>): boolean {
  const meaningful = grantedScopes(answer);
  return meaningful.length === 0 || meaningful.some((scope) => CALENDAR_SCOPE.test(scope));
}

export function createM365Service(options: M365Options): CalendarService {
  const shared = 'login' in options;
  const login = shared ? options.login.withForbidden('m365-no-calendar') : createGraphLogin(options, { done: M365_DONE, forbidden: 'm365-no-calendar' });

  return {
    async signIn({ step, signal, deviceCode }) {
      const answer = await login.signIn({ step, signal, deviceCode });
      const calendar = mayReadCalendar(answer);
      // Com o login dividido com o Teams, basta uma das duas: o que faltar aparece no cartão.
      const chats = shared && mayReadChats(answer);
      if (!calendar && !chats) {
        await login.forget();
        throw new ConnectError(shared ? 'm365-no-permission' : 'm365-no-calendar', 'no calendar or chat scope');
      }
      return { account: accountOf(answer), method: deviceCode ? 'm365-code' : 'm365', ...(shared ? { reaches: { calendar, chats } } : {}) };
    },

    async meetings({ from, to, signal }) {
      const query = new URLSearchParams({
        startDateTime: from,
        endDateTime: to,
        $select: 'subject,start,end,showAs,isAllDay,isCancelled,responseStatus,onlineMeeting',
        $orderby: 'start/dateTime',
        $top: '100',
      });
      const items: Meeting[] = [];
      let url: string | undefined = `${login.graph}/me/calendarView?${query.toString()}`;
      for (let count = 0; url && count < MAX_PAGES; count++) {
        const got: { value?: GraphEvent[]; '@odata.nextLink'?: string } = await login.get(url, signal, { Prefer: 'outlook.timezone="UTC"' });
        for (const event of got.value ?? []) {
          const meeting = meetingOf(event);
          if (meeting) items.push(meeting);
        }
        // A próxima página é um endereço do próprio Graph; qualquer outro não é seguido.
        const next = got['@odata.nextLink'];
        url = next && next.startsWith(`${login.graph}/`) ? next : undefined;
      }
      return items;
    },

    async transcriptOf({ joinUrl, signal }) {
      // A transcrição pede permissões a mais: sem elas o Graph diz 403, que aqui vira "falta a permissão".
      const ask = login.withForbidden('m365-no-permission');
      try {
        const filter = encodeURIComponent(`JoinWebUrl eq '${joinUrl.replace(/'/g, "''")}'`);
        const found = await ask.get<{ value?: Array<{ id?: string }> }>(`${login.graph}/me/onlineMeetings?$filter=${filter}`, signal);
        const meetingId = found.value?.[0]?.id;
        if (!meetingId) return { none: 'transcript' };
        const list = await ask.get<{ value?: Array<{ id?: string; createdDateTime?: string }> }>(`${login.graph}/me/onlineMeetings/${encodeURIComponent(meetingId)}/transcripts`, signal);
        const last = (list.value ?? []).filter((each) => each.id).sort((a, b) => (b.createdDateTime ?? '').localeCompare(a.createdDateTime ?? ''))[0];
        if (!last?.id) return { none: 'transcript' };
        const bytes = await ask.bytes(`${login.graph}/me/onlineMeetings/${encodeURIComponent(meetingId)}/transcripts/${encodeURIComponent(last.id)}/content?$format=text/vtt`, signal);
        if (!bytes) return { none: 'transcript' };
        const text = plainTranscript(new TextDecoder().decode(bytes));
        return text ? { text } : { none: 'transcript' };
      } catch (error) {
        if (error instanceof ConnectError && (error.kind === 'm365-no-permission' || error.kind === 'm365-no-calendar')) return { none: 'permission' };
        throw error;
      }
    },

    async blockTime({ start, end, subject, body, signal }) {
      const created = await login.send<{ id?: string }>(
        'POST',
        `${login.graph}/me/events`,
        {
          subject,
          body: { contentType: 'text', content: body },
          start: { dateTime: start.replace(/Z$/, ''), timeZone: 'UTC' },
          end: { dateTime: end.replace(/Z$/, ''), timeZone: 'UTC' },
          showAs: 'busy',
          isReminderOn: false,
          // Só no calendário da pessoa: sem convidados, sem convite enviado.
          attendees: [],
        },
        signal,
      );
      if (!created?.id) throw new ConnectError('unexpected', 'event without id');
      return { id: created.id };
    },

    async endBlock({ id, end, signal }) {
      await login.send('PATCH', `${login.graph}/me/events/${encodeURIComponent(id)}`, { end: { dateTime: end.replace(/Z$/, ''), timeZone: 'UTC' } }, signal);
    },

    async signOut() {
      await login.forget();
    },
  };
}
