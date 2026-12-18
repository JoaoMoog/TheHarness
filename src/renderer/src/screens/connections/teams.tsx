import { Copy } from 'lucide-react';
import { useId } from 'react';
import type { ReactNode } from 'react';
import type { Connection } from '@shared/domain/model';
import { variableValue } from '@shared/domain/connections/variables';
import { Button, Code, Field, Select } from '@/components/kit';
import { useApp } from '@/lib/app';
import { HomologGroupSettings } from '@/components/homolog-group';
import { TeamGroupSettings } from '@/components/rituals';
import { t } from '@/textos';
import { CardHeader } from './shared';

/** O passo a passo do aplicativo no Entra ID: o que cadastrar, uma vez, para o calendário e o Teams. */
export function EntraGuide(): ReactNode {
  const { notify } = useApp();
  const g = t.connections.entraGuide;
  return (
    <details className="rounded-md border border-border px-3.5 py-2.5 text-sm">
      <summary className="cursor-pointer font-medium">{g.title}</summary>
      <ol className="mt-3 flex list-decimal flex-col gap-2 pl-5 text-muted-foreground">
        {g.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <div className="mt-3 flex flex-col gap-1.5">
        <p className="text-caption font-medium text-muted-foreground">{g.permissionsTitle}</p>
        <ul className="flex flex-wrap gap-1.5">
          {g.permissions.map(([name, why]) => (
            <li key={name} className="rounded-md border border-border px-2 py-1">
              <Code>{name}</Code> <span className="text-caption text-muted-foreground">{why}</span>
            </li>
          ))}
        </ul>
      </div>
      <p className="mt-3 text-caption text-muted-foreground">{g.personal}</p>
      <p className="mt-2">
        <Button
          size="sm"
          type="button"
          icon={<Copy aria-hidden className="size-4" />}
          onClick={() =>
            void (navigator.clipboard?.writeText(g.forIt) ?? Promise.resolve())
              .catch(() => undefined)
              .then(() => notify(t.connections.forItCopied))
          }
        >
          {g.copy}
        </Button>
      </p>
    </details>
  );
}

/** Teams conectado: o que o agente faz com as mensagens, e se o card no board é criado sozinho. */
export function TeamsWork(): ReactNode {
  const { api, fullSnapshot: snapshot, notify } = useApp();
  const id = useId();
  const w = t.connections.teams;
  const card = variableValue(snapshot.variables, 'TEAMS_CARD') === 'fazer' ? 'fazer' : 'propor';
  return (
    <div className="flex flex-col gap-3 rounded-md bg-accent p-3 text-sm text-accent-foreground">
      <ol className="flex list-decimal flex-col gap-1 pl-5">
        {w.how.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ol>
      {snapshot.settings.automatic ? null : <p className="text-caption">{w.automaticOff}</p>}
      <Field label={w.cardLabel} htmlFor={id}>
        <Select
          id={id}
          value={card}
          onChange={(event) => void api.setVariable('TEAMS_CARD', event.target.value).then(() => notify(w.cardSaved))}
        >
          <option value="propor">{w.cardOption.propor}</option>
          <option value="fazer">{w.cardOption.fazer}</option>
        </Select>
      </Field>
      <HomologGroupSettings />
      <TeamGroupSettings />
    </div>
  );
}


export function TeamsCard({ connection }: { connection: Connection }): ReactNode {
  const { fullSnapshot: snapshot } = useApp();
  return (
    <li id={`connection-${connection.id}`} className="flex scroll-mt-4 flex-col gap-3 rounded-lg border border-border bg-card p-5">
      <CardHeader connection={connection} />
      <p className="text-sm text-muted-foreground">{snapshot.isSampleData ? t.connections.teamsDetail : t.local.teamsDetail}</p>
    </li>
  );
}
