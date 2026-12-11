import { Layers } from 'lucide-react';
import type { ReactNode } from 'react';
import type { CardAncestor, Task } from '@shared/domain/model';
import { frontsOf, levelOf, pathOf } from '@shared/domain/tasks/card-tree';
import type { CardLevel, Front } from '@shared/domain/tasks/card-tree';
import { cx } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * A árvore do Azure acima dos cards. No cartão, uma trilha curta (o pai em
 * destaque, o resto apagado); acima do quadro, as frentes para filtrar; na
 * tarefa, a árvore inteira, nível por nível.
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

export const levelName = (type: string): string => {
  const level = levelOf(type);
  return level === 'other' ? type || t.cardTree.level.other : t.cardTree.level[level];
};

function LevelDot({ type, className }: { type: string; className?: string }): ReactNode {
  return <span aria-hidden className={cx('inline-block size-2 shrink-0 rounded-[2px]', LEVEL_DOT[levelOf(type)], className)} />;
}

/** A cor do texto e da borda do selo de cada nível, a mesma família das bolinhas. */
const LEVEL_BADGE: Record<CardLevel, string> = {
  initiative: 'border-[oklch(0.62_0.17_300)]/60 text-[oklch(0.68_0.17_300)]',
  epic: 'border-[oklch(0.7_0.15_60)]/60 text-[oklch(0.72_0.15_60)]',
  feature: 'border-[oklch(0.6_0.14_250)]/60 text-[oklch(0.68_0.14_250)]',
  story: 'border-[oklch(0.65_0.13_160)]/60 text-[oklch(0.66_0.13_160)]',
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

const pathText = (path: readonly CardAncestor[]): string => path.map((each) => `${levelName(each.type)} ${each.title}`).join(' › ');

/**
 * A trilha no cartão do quadro: onde o card fica. A coluna é estreita, então o
 * cartão mostra o pai direto (quase sempre a Feature); o caminho inteiro, até a
 * Iniciativa, fica nas frentes acima do quadro, na dica e no leitor de tela.
 */
export function CardTrail({ task }: { task: Pick<Task, 'card'> }): ReactNode {
  const path = pathOf(task);
  const parent = path.at(-1);
  if (!parent) return null;
  return (
    <p className="flex min-w-0 items-center gap-1.5 text-caption leading-snug text-muted-foreground" title={pathText(path)}>
      <span className="sr-only">{t.cardTree.inside(pathText(path))}</span>
      <LevelDot type={parent.type} />
      <span aria-hidden className="min-w-0 truncate">
        {parent.title}
      </span>
    </p>
  );
}

/**
 * As frentes acima do quadro: cada Feature (ou o pai direto das tarefas) com o
 * caminho até a Iniciativa e quantas tarefas tem. Um clique mostra só ela.
 */
export function FrontsBar({ tasks, value, onChange }: { tasks: readonly Task[]; value: number | null; onChange: (front: number | null) => void }): ReactNode {
  const fronts = frontsOf(tasks);
  if (fronts.length === 0) return null;
  const total = tasks.filter((task) => task.stage !== 'done').length;
  return (
    <section aria-labelledby="fronts-title" className="flex flex-col gap-2">
      <header className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <h2 id="fronts-title" className="inline-flex items-center gap-1.5 font-heading text-sm font-semibold">
          <Layers aria-hidden className="size-4 text-muted-foreground" />
          {t.cardTree.fronts}
        </h2>
        <span className="text-caption text-muted-foreground">{t.cardTree.frontsHint}</span>
      </header>
      <ul className="flex flex-wrap gap-2">
        <li>
          <FrontButton pressed={value === null} onClick={() => onChange(null)} label={t.cardTree.all} count={total} />
        </li>
        {fronts.map((front) => (
          <li key={front.card.id} className="min-w-0">
            <FrontButton
              pressed={value === front.card.id}
              onClick={() => onChange(value === front.card.id ? null : front.card.id)}
              front={front}
              label={front.card.title}
              count={front.count}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

function FrontButton({ pressed, onClick, label, count, front }: { pressed: boolean; onClick: () => void; label: string; count: number; front?: Front }): ReactNode {
  const above = front ? front.path.slice(0, -1) : [];
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={front ? t.cardTree.showFront(pathText(front.path), count) : undefined}
      title={front ? pathText(front.path) : undefined}
      onClick={onClick}
      className={cx(
        'flex max-w-[22rem] min-w-0 cursor-pointer flex-col items-start gap-0.5 rounded-md border px-3 py-1.5 text-left',
        pressed ? 'border-foreground bg-foreground text-background' : 'border-border bg-card hover:border-border-strong',
      )}
    >
      {above.length > 0 ? (
        <span className={cx('max-w-full truncate text-[0.6875rem] leading-tight', pressed ? 'text-background/70' : 'text-muted-foreground')}>
          {above.map((each) => each.title).join(' › ')}
        </span>
      ) : null}
      <span className="flex max-w-full min-w-0 items-center gap-1.5 text-sm font-medium">
        {front ? <LevelDot type={front.card.type} /> : null}
        <span className="min-w-0 truncate">{label}</span>
        <span className={cx('shrink-0 text-xs tabular-nums', pressed ? 'text-background/70' : 'text-muted-foreground')}>{count}</span>
      </span>
    </button>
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
