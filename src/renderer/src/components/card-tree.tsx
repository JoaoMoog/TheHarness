import type { ReactNode } from 'react';
import type { Task } from '@shared/domain/model';
import { levelOf, pathOf } from '@shared/domain/tasks/card-tree';
import type { CardLevel } from '@shared/domain/tasks/card-tree';
import { cx } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * A árvore do Azure acima dos cards: o selo do tipo de cada card (na lista
 * da Sala) e, na tarefa, a árvore inteira, nível por nível.
 */

/** Uma cor por nível: o bastante para distinguir uma Feature de um Épico numa olhada, sem competir com os alertas. */
const LEVEL_DOT: Record<CardLevel, string> = {
  initiative: 'bg-[oklch(0.62_0.17_300)]',
  epic: 'bg-[oklch(0.7_0.15_60)]',
  feature: 'bg-[oklch(0.6_0.14_250)]',
  story: 'bg-[oklch(0.65_0.13_160)]',
  task: 'bg-muted-foreground',
  bug: 'bg-destructive',
  other: 'bg-muted-foreground',
};

/**
 * O tom da linha de cada nível (18/12, pedido do João): a linha inteira da
 * Iniciativa num roxo bem claro, a do Épico no tom do Épico, e assim por
 * diante, com uma faixa da mesma cor na beirada. Tarefas e tipos sem nível
 * ficam sem tom, para os alertas continuarem sendo o que chama atenção.
 */
const LEVEL_ROW: Record<CardLevel, string> = {
  initiative: 'bg-[oklch(0.62_0.17_300)]/[0.08] shadow-[inset_3px_0_0_oklch(0.62_0.17_300)] dark:bg-[oklch(0.62_0.17_300)]/[0.14]',
  epic: 'bg-[oklch(0.7_0.15_60)]/[0.09] shadow-[inset_3px_0_0_oklch(0.7_0.15_60)] dark:bg-[oklch(0.7_0.15_60)]/[0.13]',
  feature: 'bg-[oklch(0.6_0.14_250)]/[0.07] shadow-[inset_3px_0_0_oklch(0.6_0.14_250)] dark:bg-[oklch(0.6_0.14_250)]/[0.13]',
  story: 'bg-[oklch(0.65_0.13_160)]/[0.05] shadow-[inset_3px_0_0_oklch(0.65_0.13_160)] dark:bg-[oklch(0.65_0.13_160)]/[0.09]',
  task: '',
  bug: 'bg-destructive/[0.03] shadow-[inset_3px_0_0_var(--destructive)] dark:bg-destructive/[0.06]',
  other: '',
};

/** As classes do tom da linha de um card pelo tipo dele; vazio sem tipo. */
export const levelRow = (type: string | undefined): string => (type ? LEVEL_ROW[levelOf(type)] : '');

export const levelName = (type: string): string => {
  const level = levelOf(type);
  return level === 'other' ? type || t.cardTree.level.other : t.cardTree.level[level];
};

export function LevelDot({ type, className }: { type: string; className?: string }): ReactNode {
  return <span aria-hidden className={cx('inline-block size-2 shrink-0 rounded-[2px]', LEVEL_DOT[levelOf(type)], className)} />;
}

/** A cor do texto e da borda do selo de cada nível, a mesma família das bolinhas. */
const LEVEL_BADGE: Record<CardLevel, string> = {
  initiative: 'border-[oklch(0.62_0.17_300)]/60 text-[var(--level-initiative)]',
  epic: 'border-[oklch(0.7_0.15_60)]/60 text-[var(--level-epic)]',
  feature: 'border-[oklch(0.6_0.14_250)]/60 text-[var(--level-feature)]',
  story: 'border-[oklch(0.65_0.13_160)]/60 text-[var(--level-story)]',
  task: 'border-border-strong text-muted-foreground',
  bug: 'border-destructive/60 text-destructive',
  other: 'border-border-strong text-muted-foreground',
};

/**
 * O tipo do card, com o nome que o Azure dá a ele ("Initiative", "Epic",
 * "User Story", ou o nome do processo da própria empresa). A cor vem do nível.
 */
export function CardTypeBadge({ type, className }: { type: string; className?: string }): ReactNode {
  if (!type) return null;
  return (
    <span className={cx('inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-px text-[0.6875rem] leading-4 font-semibold', LEVEL_BADGE[levelOf(type)], className)}>
      <LevelDot type={type} className="size-1.5" />
      {type}
    </span>
  );
}

/**
 * Na tela da tarefa, logo acima do título: a árvore inteira, da Iniciativa até
 * este card, cada nível com link para o Azure.
 */
export function CardTreePath({ task }: { task: Task }): ReactNode {
  const { open } = useApp();
  const path = pathOf(task);
  if (path.length === 0 || !task.card) return null;
  return (
    <nav aria-label={t.cardTree.where} className="mb-2">
      <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm">
        {path.map((each) => (
          <li key={each.id} className="flex min-w-0 items-center gap-1.5">
            <LevelDot type={each.type} />
            <span className="text-caption text-muted-foreground">{levelName(each.type)}</span>
            {/* O estado do card de cima e de cada filho dele, numa janela: dali dá para concluir. */}
            <button
              type="button"
              title={t.cardStatus.seeFor(each.title)}
              onClick={() => open({ kind: 'card-status', cardId: each.id, title: each.title })}
              className="max-w-[18rem] truncate hover:underline"
            >
              {each.title}
            </button>
            <span aria-hidden className="text-muted-foreground">
              ›
            </span>
          </li>
        ))}
        <li aria-current="true" className="flex items-center gap-1.5">
          <LevelDot type={task.card.type} />
          <span className="text-caption text-muted-foreground">{levelName(task.card.type)}</span>
          <span className="font-medium">{t.cardTree.thisCard}</span>
        </li>
      </ol>
    </nav>
  );
}
