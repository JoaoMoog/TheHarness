import { Activity, CalendarDays, Cloud, Copy, Folder, MessagesSquare, Plug, Sparkles, TriangleAlert } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Connection, ConnectionId, ConnectionStatus } from '@shared/domain/model';
import { variableValue } from '@shared/domain/connections/variables';
import { Button, Pill } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/** Em Administração: qual das IAs o app usa quando as duas estão conectadas. */
export const AI_CHOICE = 'IA_PROVEDOR';

/** Como entrar no GitHub para o Copilot: github.com, o GitHub da empresa (ghe.com) ou a conta EMU pelo login da Microsoft. */
export type GithubLogin = 'github' | 'ghe' | 'entra';
export const GITHUB_LOGINS: readonly GithubLogin[] = ['github', 'ghe', 'entra'];

const ICON: Record<ConnectionId, LucideIcon> = {
  copilot: Sparkles,
  bedrock: Cloud,
  azure: Plug,
  calendar: CalendarDays,
  folders: Folder,
  teams: MessagesSquare,
  datadog: Activity,
};

const STATUS_TONE: Record<ConnectionStatus, Tone> = {
  connected: 'ok',
  connecting: 'info',
  attention: 'warn',
  disconnected: 'neutral',
  manual: 'neutral',
  unavailable: 'neutral',
};

/** Um repositório dos sistemas da pessoa que não está neste computador. */
export function NotCloned(): ReactNode {
  return (
    <span className="inline-flex items-center gap-1 text-muted-foreground">
      <TriangleAlert aria-hidden className="size-3.5 text-warning" />
      {t.connections.repositories.notCloned}
    </span>
  );
}

/** O topo de todo cartão de conexão: o que ela é, para que serve e como está. */
export function CardHeader({ connection }: { connection: Connection }): ReactNode {
  const Icon = ICON[connection.id];
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="flex min-w-0 items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent text-primary">
          <Icon aria-hidden className="size-5" />
        </span>
        <span className="flex min-w-0 flex-col">
          <h2 className="truncate text-base font-semibold">{t.connections.name[connection.id]}</h2>
          <span className="text-sm text-muted-foreground">{t.connections.role[connection.id]}</span>
        </span>
      </span>
      <Pill tone={STATUS_TONE[connection.status]}>{t.connections.status[connection.status]}</Pill>
    </div>
  );
}

/** O que deu errado, dito com clareza, e o que fazer a respeito. */
export function Problem({ connection }: { connection: Connection }): ReactNode {
  const { api, notify, snapshot } = useApp();
  if (!connection.problem) return null;
  const kind = connection.problem.kind;
  const [title, todo] = t.connections.problem[kind];
  // O que só a TI da empresa pode consertar vem com as palavras para mandar a ela.
  const forIt = (t.connections.forIt as Partial<Record<typeof kind, (app: string) => string>>)[kind]?.(
    variableValue(snapshot.variables, 'M365_CLIENT_ID') ?? '',
  );
  return (
    <div role="alert" className="flex flex-col gap-1.5 rounded-md bg-warning-soft px-4 py-3 text-sm">
      <p className="font-medium">{title}</p>
      <p className="text-muted-foreground">{todo}</p>
      {forIt ? (
        <div className="mt-1 flex flex-col gap-2 rounded-md border border-border bg-card px-3 py-2.5">
          <p className="text-caption font-medium text-muted-foreground">{t.connections.forItTitle}</p>
          <p className="[overflow-wrap:anywhere]">{forIt}</p>
          <p>
            <Button
              size="sm"
              icon={<Copy aria-hidden className="size-4" />}
              onClick={() =>
                void (navigator.clipboard?.writeText(forIt) ?? Promise.resolve())
                  .catch(() => undefined)
                  .then(() => notify(t.connections.forItCopied))
              }
            >
              {t.connections.copyForIt}
            </Button>
          </p>
        </div>
      ) : null}
      <p className="pt-1">
        <Button
          size="sm"
          variant="ghost"
          onClick={() =>
            api.saveDiagnostics
              ? void api.saveDiagnostics().then(() => notify(t.connections.diagnosticsSaved))
              : notify(t.connections.diagnosticsDemo)
          }
        >
          {t.connections.diagnostics}
        </Button>
      </p>
    </div>
  );
}
