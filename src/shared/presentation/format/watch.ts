import type { WatchItem } from '../../domain/connections/watch';
import { t } from '../textos';
import { dayAndTime, dayLabel, shortDate } from './dates';

/** Um aviso de conexão em palavras: o título, o que acontece e o que fazer. */
export function watchText(item: WatchItem, now: Date): { title: string; body: string; action?: string } {
  const w = t.app.watch;
  const connection = item.connectionId ? t.connections.name[item.connectionId] : '';
  switch (item.kind) {
    case 'attention':
      return { title: w.down.title(connection), body: w.down.body, action: w.action.reconnect };
    case 'aws-session': {
      const at = item.due ? dayAndTime(item.due, now).toLowerCase() : '';
      if (item.level === 'down') return { title: w.aws.downTitle, body: w.aws.downBody, action: w.action.signIn };
      return { title: item.level === 'soon' ? w.aws.soonTitle(at) : w.aws.okTitle(at), body: w.aws.body, ...(item.level === 'soon' ? { action: w.action.signIn } : {}) };
    }
    case 'token-expiry': {
      const label = t.variables.label[item.subject] ?? item.subject;
      const day = item.due ? dayLabel(new Date(item.due), now) : '';
      if (item.level === 'down') return { title: w.token.downTitle(label), body: w.token.downBody, action: w.action.newToken };
      return { title: item.level === 'soon' ? w.token.soonTitle(label, day, item.amount ?? 0) : w.token.okTitle(label, item.due ? shortDate(new Date(item.due)) : ''), body: w.token.body, ...(item.level === 'soon' ? { action: w.action.newToken } : {}) };
    }
    case 'copilot-quota': {
      const reset = item.due ? shortDate(new Date(item.due)) : '';
      if (item.level === 'down') return { title: w.quota.downTitle, body: w.quota.downBody(reset) };
      return { title: w.quota.title(item.amount ?? 0), body: w.quota.body(reset) };
    }
    case 'pool-offline': {
      const waiting = item.waiting ? w.pool.waiting(item.waiting) : '';
      if ((item.pools ?? 1) > 1) return { title: w.pool.offlineManyTitle(item.pools!), body: waiting + w.pool.offlineManyBody(item.subject, item.total ?? 0) };
      return { title: w.pool.offlineTitle(item.subject), body: waiting + w.pool.offlineBody(item.total ?? 0) };
    }
    case 'pool-partial':
      return {
        title: w.pool.partialTitle(item.subject, item.amount ?? 0, item.total ?? 0),
        body: item.level === 'ok' ? w.pool.partialIdleBody : (item.waiting ? w.pool.waiting(item.waiting) : '') + w.pool.partialBody,
      };
    case 'pool-idle':
      return { title: w.pool.idleTitle(item.subject, item.pools ?? 1), body: w.pool.idleBody(item.subject, item.total ?? 0, item.pools ?? 1) };
    case 'pool-ok':
      return { title: w.pool.okTitle(item.subject, item.amount ?? 0), body: w.pool.okBody };
  }
}
