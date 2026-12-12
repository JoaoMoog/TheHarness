import type { ReactNode } from 'react';
import { isScreenHidden } from '@shared/domain/settings/functions';
import { isScreenAvailable } from '@shared/domain/connections/features';
import type { Route } from '@shared/contracts/routes';
import { cx } from '@/components/kit';
import { useApp } from '@/lib/app';
import { useHiddenFunctions } from '@/lib/functions';
import { hrefFor } from '@/lib/router';
import { t } from '@/textos';

/**
 * As partes de uma aba, quando uma tela mora dentro de outra (o Primeiro dia
 * dentro do Cérebro): botões de link pequenos, debaixo das abas do lugar. Uma
 * parte escondida em Ajustes › Funções, ou que ainda não funciona, sai; com
 * uma parte só, nada aparece.
 */
export function SubNav({ label, current, parts }: { label: string; current: Route['screen']; parts: ReadonlyArray<{ route: Route; label: string }> }): ReactNode {
  const { features } = useApp();
  const hidden = useHiddenFunctions();
  const shown = parts.filter((part) => isScreenAvailable(part.route.screen, features) && !isScreenHidden(part.route.screen, hidden));
  if (shown.length < 2) return null;
  return (
    <nav aria-label={label} className="-mt-3">
      <ul className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-muted p-1">
        {shown.map((part) => {
          const active = part.route.screen === current;
          return (
            <li key={part.route.screen}>
              <a
                href={hrefFor(part.route)}
                aria-current={active ? 'page' : undefined}
                className={cx(
                  'flex h-8 items-center rounded-md px-3 text-sm whitespace-nowrap',
                  active ? 'bg-card font-medium text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {part.label}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** As duas partes do Cérebro: o que a IA sabe e o guia do primeiro dia. */
export function BrainParts({ current }: { current: 'brain' | 'firstDay' }): ReactNode {
  return (
    <SubNav
      label={t.nav.insideBrain}
      current={current}
      parts={[
        { route: { screen: 'brain' }, label: t.nav.brainKnows },
        { route: { screen: 'firstDay' }, label: t.nav.firstDay },
      ]}
    />
  );
}
