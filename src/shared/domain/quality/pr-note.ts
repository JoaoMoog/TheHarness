import type { SystemDef, Task, Variable } from '../model';
import { t } from '../../presentation/textos';
import { impactLines } from './impact';
import { isBig, reviewPlan } from './size';
import type { ReviewPlan } from './size';
import { prLimitOf, reviewRulesOf } from './rules';

/**
 * O que a qualidade acrescenta ao pull request para desenvolvimento: quem
 * pode ser afetado, o aviso de PR grande, quanta revisão o risco pede e os
 * testes dos critérios. Tudo do que a tarefa já guardou (a conferida da
 * mudança roda depois da revisão antes do PR); sem a conferida, nada muda.
 */

export interface PrQuality {
  /** Quanta revisão o risco pede; `null` sem a medida da mudança. */
  plan: ReviewPlan | null;
  /** O texto que vai no fim da descrição do PR (Markdown), ou vazio. */
  note: string;
}

export function prQuality(task: Task, state: { variables: readonly Variable[]; systems: readonly SystemDef[] }): PrQuality {
  const quality = task.quality;
  const size = quality?.size;
  const limit = prLimitOf(state.variables);
  const rules = reviewRulesOf(state.variables);
  const plan = size ? reviewPlan(size, task, rules) : null;
  const p = t.quality.pr;
  const sections: string[] = [];

  const impact = quality?.impact?.items ?? [];
  if (impact.length > 0) sections.push([`**${p.impactTitle}**`, ...impactLines(impact, state.systems, 8).map((line) => `- ${line}`)].join('\n'));
  if (size && isBig(size, limit)) sections.push(`**${p.bigTitle}**: ${p.big(size.lines, limit)}`);
  if (plan && rules.on) {
    const reasons = t.quality.tier.because(plan.reasons.map((reason) => t.quality.tier.reason[reason]));
    sections.push(`**${p.tierTitle}**: ${p.tier(t.quality.tier.name[plan.tier], t.quality.tier.what[plan.tier], reasons)}`);
  }
  const placed = quality?.acceptance?.placed?.written ?? [];
  if (placed.length > 0) sections.push(`**${p.acceptanceTitle}**: ${p.acceptance(placed.map((file) => `${file.repository}/${file.path}`))}`);
  return { plan, note: sections.join('\n\n') };
}
