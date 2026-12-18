import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import type { ConnectableId, Connection } from '@shared/domain/model';
import { timeAgo } from '@shared/presentation/format/dates';
import { variableValue } from '@shared/domain/connections/variables';
import { datadogConfig } from '@shared/domain/delivery/datadog';
import { Button, Field, TextInput } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';
import { CardHeader, Problem } from './shared';
import { Step } from './connectable';

/** Datadog conectado: o que o Maestro faz com ele, o ambiente olhado e "Ler agora". */
function DatadogWork(): ReactNode {
  const { api, fullSnapshot: snapshot, notify } = useApp();
  const envId = useId();
  const w = t.connections.datadog;
  const [env, setEnv] = useState(() => variableValue(snapshot.variables, 'DATADOG_AMBIENTE') ?? '');
  const [reading, setReading] = useState(false);
  const saved = variableValue(snapshot.variables, 'DATADOG_AMBIENTE') ?? '';
  async function saveEnv(): Promise<void> {
    if (env.trim() === saved) return;
    await api.setVariable('DATADOG_AMBIENTE', env.trim() || null);
    notify(w.saved);
  }
  async function readNow(): Promise<void> {
    setReading(true);
    try {
      await api.refreshDatadog();
      notify(w.readDone);
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setReading(false);
    }
  }
  return (
    <div className="flex flex-col gap-3 rounded-md bg-accent p-3 text-sm text-accent-foreground">
      <ol className="flex list-decimal flex-col gap-1 pl-5">
        {w.how.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ol>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void saveEnv();
        }}
      >
        <div className="min-w-0 flex-1 basis-44">
          <Field label={w.envLabel} hint={w.envHint} htmlFor={envId}>
            <TextInput id={envId} value={env} placeholder="prod" autoComplete="off" spellCheck={false} onChange={(event) => setEnv(event.target.value)} onBlur={() => void saveEnv()} />
          </Field>
        </div>
      </form>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" busy={reading} onClick={() => void readNow()}>
          {w.readNow}
        </Button>
        <a
          className="inline-flex items-center text-sm font-medium underline underline-offset-2"
          href={`${datadogConfig(snapshot.variables).app}/monitors/manage`}
          target="_blank"
          rel="noopener noreferrer"
        >
          {t.datadog.openMonitors}
        </a>
      </div>
    </div>
  );
}

/**
 * O Datadog: o endereço que a pessoa usa no navegador e o login do Datadog
 * (ela autoriza lá e volta conectada); um token (ou as duas chaves antigas)
 * só em "Outras formas de entrar". Depois, o que ele alimenta. Nenhum segredo
 * volta para a tela.
 */
export function DatadogCard({ connection }: { connection: Connection & { id: ConnectableId } }): ReactNode {
  const { api, fullSnapshot: snapshot, now, notify } = useApp();
  const w = t.connections.datadog;
  const [busy, setBusy] = useState<'connect' | 'test' | 'disconnect' | null>(null);
  const urlId = useId();
  const tokenId = useId();
  const apiKeyId = useId();
  const appKeyId = useId();
  // O endereço colado antes; quem entrou pelo site (antes da 0.39) vê o endereço dele, para só confirmar.
  const [url, setUrl] = useState(() => variableValue(snapshot.variables, 'DATADOG_URL') ?? (variableValue(snapshot.variables, 'DATADOG_SITE') ? datadogConfig(snapshot.variables).app : ''));
  const [token, setToken] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [appKey, setAppKey] = useState('');
  const kept = (name: string): boolean => snapshot.variables.some((variable) => variable.name === name && variable.set);
  const hasCredentials = kept('DATADOG_TOKEN') || (kept('DATADOG_API_KEY') && kept('DATADOG_APP_KEY'));
  const name = t.connections.name.datadog;

  async function run(kind: 'connect' | 'test' | 'disconnect', work: () => Promise<void>): Promise<void> {
    setBusy(kind);
    try {
      await work();
    } finally {
      setBusy(null);
    }
  }

  /** O recomendado: o Datadog abre no navegador, a pessoa autoriza e volta conectada. */
  async function signIn(): Promise<void> {
    if (!url.trim()) {
      notify(w.urlMissing);
      return;
    }
    await api.connect('datadog', { datadogUrl: url, datadogLogin: 'browser' });
  }

  /** Para quando o navegador não dá: o token (ou as chaves), guardado cifrado antes de entrar. */
  async function connectWithToken(): Promise<void> {
    const typedToken = token.trim();
    const typedKeys = apiKey.trim() && appKey.trim();
    if (api.setSecret && !typedToken && !typedKeys && !hasCredentials) {
      notify(w.needToken);
      return;
    }
    // Os segredos vão cifrados para o app de computador antes de entrar; nunca voltam para a tela.
    if (api.setSecret) {
      if (typedToken) await api.setSecret('DATADOG_TOKEN', typedToken);
      else if (typedKeys) {
        await api.setSecret('DATADOG_TOKEN', null);
        await api.setSecret('DATADOG_API_KEY', apiKey.trim());
        await api.setSecret('DATADOG_APP_KEY', appKey.trim());
      }
      if (typedToken || typedKeys) notify(w.tokenKept);
    }
    setToken('');
    setApiKey('');
    setAppKey('');
    await api.connect('datadog', { ...(url.trim() ? { datadogUrl: url } : {}), datadogLogin: 'token' });
  }

  let body: ReactNode;
  if (connection.status === 'unavailable') {
    body = <p className="text-sm text-muted-foreground">{t.local.comingSoon.datadog}</p>;
  } else if (connection.status === 'connecting') {
    body = <Step key={connection.step?.kind} connection={connection} />;
  } else if (connection.status === 'connected') {
    const lines = [
      ...(connection.account ? [`${t.connections.connectedAs(connection.account)}${connection.method ? ` ${t.connections.method[connection.method]}` : ''}`] : []),
      ...(connection.detail ? [connection.detail] : []),
      w.readOnly,
      ...(connection.checkedAt ? [t.connections.checked(timeAgo(connection.checkedAt, now))] : []),
    ];
    body = (
      <>
        <div className="flex flex-1 flex-col gap-0.5 text-sm text-muted-foreground">
          {lines.map((line) => (
            <p key={line} className="[overflow-wrap:anywhere]">
              {line}
            </p>
          ))}
        </div>
        <DatadogWork />
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            busy={busy === 'test'}
            onClick={() =>
              void run('test', async () => {
                await api.testConnection('datadog');
                if (api.getSnapshot().connections.find((each) => each.id === 'datadog')?.status === 'connected') notify(t.connections.testOk(name));
              })
            }
          >
            {busy === 'test' ? t.connections.testing : t.connections.test}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            busy={busy === 'disconnect'}
            onClick={() =>
              void run('disconnect', async () => {
                await api.disconnect('datadog');
                notify(t.connections.disconnected(name));
              })
            }
          >
            {t.connections.disconnect}
          </Button>
        </div>
      </>
    );
  } else {
    body = (
      <div className="flex flex-col gap-3">
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void run('connect', signIn);
          }}
        >
          <Problem connection={connection} />
          <p className="text-sm text-muted-foreground">{w.intro}</p>
          <Field label={w.url} hint={w.urlHint} htmlFor={urlId}>
            <TextInput
              id={urlId}
              type="url"
              inputMode="url"
              value={url}
              placeholder="https://suaempresa.datadoghq.com"
              autoComplete="url"
              spellCheck={false}
              onChange={(event) => setUrl(event.target.value)}
            />
          </Field>
          <p className="text-caption text-muted-foreground">{w.signInHow}</p>
          <div>
            <Button size="sm" variant="primary" type="submit" busy={busy === 'connect'}>
              {connection.problem ? w.signInAgain : w.signIn}
            </Button>
          </div>
          <p className="text-caption text-muted-foreground">{w.adminNote}</p>
        </form>
        {api.setSecret ? (
          <details className="rounded-md border border-border px-3.5 py-2.5">
            <summary className="cursor-pointer text-sm font-medium">{w.otherWays}</summary>
            <form
              className="mt-3 flex flex-col gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                void run('connect', connectWithToken);
              }}
            >
              <p className="text-caption text-muted-foreground">{w.otherWaysHint}</p>
              <Field label={w.token} hint={hasCredentials ? `${w.tokenAlready} ${w.tokenHint}` : w.tokenHint} htmlFor={tokenId}>
                <TextInput
                  id={tokenId}
                  type="password"
                  value={token}
                  placeholder={hasCredentials ? '••••••••' : 'ddpat_…'}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(event) => setToken(event.target.value)}
                />
              </Field>
              <details className="rounded-md border border-border px-3.5 py-2.5">
                <summary className="cursor-pointer text-sm font-medium">{w.keys}</summary>
                <div className="mt-3 flex flex-col gap-3">
                  <p className="text-caption text-muted-foreground">{w.keysHint}</p>
                  <Field label={w.apiKey} htmlFor={apiKeyId}>
                    <TextInput id={apiKeyId} type="password" value={apiKey} autoComplete="off" spellCheck={false} onChange={(event) => setApiKey(event.target.value)} />
                  </Field>
                  <Field label={w.appKey} htmlFor={appKeyId}>
                    <TextInput id={appKeyId} type="password" value={appKey} autoComplete="off" spellCheck={false} onChange={(event) => setAppKey(event.target.value)} />
                  </Field>
                </div>
              </details>
              <div>
                <Button size="sm" type="submit" busy={busy === 'connect'}>
                  {w.useToken}
                </Button>
              </div>
            </form>
          </details>
        ) : null}
      </div>
    );
  }

  return (
    <li id={`connection-${connection.id}`} className="flex scroll-mt-4 flex-col gap-3 rounded-lg border border-border bg-card p-5">
      <CardHeader connection={connection} />
      {body}
    </li>
  );
}
