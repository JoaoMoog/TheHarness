import type { FirstStep, Reason } from '../../domain/tasks/next';
import { parseLocalDate } from '../../kernel/time';
import { t } from '../textos';
import { dayAndTime, whenWas } from './dates';

/** Um motivo, em poucas palavras minúsculas. */
export function reasonText(reason: Reason, now: Date): string {
  const r = t.next.reason;
  switch (reason.kind) {
    case 'promotion':
      return r.promotion(dayAndTime(reason.at, now).split(' ').at(-1) ?? '');
    case 'overdue':
      return r.overdue(whenWas(parseLocalDate(reason.dueOn), now));
    case 'due':
      return r.due(reason.days);
    case 'urgent':
      return r.urgent;
    case 'started':
      return r.started;
    case 'branch':
      return r.branch;
    case 'pending':
      return r.pending(reason.count);
    case 'questions':
      return r.questions(reason.count, reason.to);
    case 'fits':
      return r.fits(reason.minutes);
    case 'finish-first':
      return r.finishFirst;
    case 'next-in-line':
      return r.nextInLine;
  }
}

/** Os motivos numa frase só: "Vence amanhã e você já começou." */
export function whyText(reasons: readonly Reason[], now: Date): string {
  const parts = reasons.map((reason) => reasonText(reason, now));
  const sentence = new Intl.ListFormat('pt-BR', { type: 'conjunction' }).format(parts);
  return sentence ? `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}.` : '';
}

/** O que fazer primeiro, numa frase. */
export function firstStepText(step: FirstStep): string {
  const f = t.next.firstStep;
  switch (step.kind) {
    case 'stopped':
      return f.stopped(step.text);
    case 'questions':
      return f.questions(step.count, step.to);
    case 'where':
      return f.where(step.text, step.place);
    case 'criterion':
      return f.criterion(step.text);
  }
}
