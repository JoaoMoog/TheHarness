import type { ReactNode } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cx } from '@/components/kit';

/**
 * Abas dentro de uma tela comprida (a tarefa, os Agentes): cada assunto numa
 * aba curta. A barra das abas fica presa no alto enquanto a tela rola, e numa
 * tela estreita ela rola para o lado em vez de quebrar.
 */

export interface ScreenTab<T extends string> {
  value: T;
  label: string;
  /** Um nome mais curto para o celular, quando o nome inteiro não cabe ao lado das outras abas. */
  short?: string;
  icon?: ReactNode;
  /** Um número ou um ponto ao lado do nome: algo pede atenção lá dentro. */
  badge?: number | ReactNode;
  /** O que o leitor de tela fala junto com o nome, quando há um sinal. */
  badgeLabel?: string;
}

export function ScreenTabs<T extends string>({
  label,
  value,
  onChange,
  tabs,
  children,
  className,
  aside,
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  tabs: ReadonlyArray<ScreenTab<T>>;
  children: ReactNode;
  className?: string;
  /** Algo pequeno no fim da barra das abas, à direita (na tarefa, a equipe de agentes). */
  aside?: ReactNode;
}): ReactNode {
  return (
    <Tabs value={value} onValueChange={(next) => onChange(next as T)} className={cx('flex flex-col gap-6', className)}>
      <div className="sticky -top-px z-10 -mx-1 flex items-center gap-x-2 border-b max-sm:flex-wrap border-border bg-background/95 px-1 backdrop-blur supports-[backdrop-filter]:bg-background/80">
        <TabsList aria-label={label} className="scroll-fade min-w-0 flex-1 overflow-x-auto border-b-0 max-sm:basis-full [scrollbar-width:none]">
          {tabs.map((tab) => (
            <TabsTrigger key={tab.value} value={tab.value} className="shrink-0 whitespace-nowrap" data-tab={tab.value}>
              {tab.icon}
              {tab.short ? (
                <>
                  <span className="max-sm:hidden">{tab.label}</span>
                  <span className="sm:hidden">{tab.short}</span>
                </>
              ) : (
                tab.label
              )}
              {tab.badge !== undefined && tab.badge !== null && tab.badge !== false ? (
                <>
                  {typeof tab.badge === 'number' ? (
                    <span aria-hidden className="ml-0.5 inline-flex min-w-5 items-center justify-center rounded-full bg-muted px-1.5 text-caption font-semibold text-foreground tabular-nums">
                      {tab.badge}
                    </span>
                  ) : (
                    <span aria-hidden className="ml-0.5 inline-flex">
                      {tab.badge}
                    </span>
                  )}
                  {tab.badgeLabel ? <span className="sr-only">({tab.badgeLabel})</span> : null}
                </>
              ) : null}
            </TabsTrigger>
          ))}
        </TabsList>
        {aside}
      </div>
      {children}
    </Tabs>
  );
}

/** O conteúdo de uma aba: os blocos um embaixo do outro, com o mesmo espaço da tela. */
export function ScreenTabPanel({ value, children, className }: { value: string; children: ReactNode; className?: string }): ReactNode {
  return (
    <TabsContent value={value} className={cx('flex min-w-0 flex-col gap-6', className)}>
      {children}
    </TabsContent>
  );
}

/** Um ponto colorido para a aba: "tem algo acontecendo aqui". */
export function TabDot({ tone = 'info' }: { tone?: 'info' | 'warn' }): ReactNode {
  return <span className={cx('size-2 rounded-full', tone === 'warn' ? 'bg-warning' : 'bg-kind-agent')} />;
}
