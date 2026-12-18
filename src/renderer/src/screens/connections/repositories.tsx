import { Download, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { Connection } from '@shared/domain/model';
import { timeAgo } from '@shared/presentation/format/dates';
import { Button, Disclosure } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';
import { CardHeader, NotCloned } from './shared';

/** Onde os repositórios estão neste computador. */
export function RepositoriesCard({ connection }: { connection: Connection }): ReactNode {
  const { api, fullSnapshot: snapshot, now, notify } = useApp();
  const [busy, setBusy] = useState(false);
  const azure = snapshot.connections.find((candidate) => candidate.id === 'azure');
  const inSystems = new Set(snapshot.systems.flatMap((system) => system.repositoryIds));
  const repositories = snapshot.repositories.filter((repository) => inSystems.has(repository.id));
  const cloned = repositories.filter((repository) => repository.localPath);
  const missing = repositories.length - cloned.length;
  const clonable = repositories.filter((repository) => !repository.localPath && repository.remoteUrl);
  const [cloning, setCloning] = useState<string | null>(null);

  async function clone(repositoryIds?: string[]): Promise<void> {
    setCloning(repositoryIds?.[0] ?? 'all');
    try {
      const result = await api.cloneRepositories(repositoryIds);
      const texts = t.connections.repositories;
      const first = result.failed[0];
      if (first) {
        notify(`${result.cloned.length > 0 ? `${texts.cloned(result.cloned.length)} ` : ''}${texts.cloneFailed(first.name, texts.cloneProblem[first.problem])}`);
      } else {
        notify(result.cloned.length > 0 ? texts.cloned(result.cloned.length) : texts.nothingToClone);
      }
    } finally {
      setCloning(null);
    }
  }

  async function findAgain(): Promise<void> {
    setBusy(true);
    try {
      await api.findRepositories();
      const found = api.getSnapshot().repositories.filter((repository) => inSystems.has(repository.id) && repository.localPath);
      notify(found.length > 0 ? t.connections.repositories.found(found.length) : t.connections.repositories.none);
    } finally {
      setBusy(false);
    }
  }

  let body: ReactNode;
  if (connection.status === 'unavailable') {
    body = <p className="text-sm text-muted-foreground">{t.local.comingSoon.folders}</p>;
  } else if (azure?.status !== 'connected' && repositories.length === 0) {
    body = <p className="text-sm text-muted-foreground">{t.connections.repositories.needAzure}</p>;
  } else {
    body = (
      <>
        <div className="flex flex-1 flex-col gap-0.5 text-sm text-muted-foreground">
          <p>
            {cloned.length > 0 ? t.connections.repositories.linked(cloned.length) : t.connections.repositories.none}
            {missing > 0 && cloned.length > 0 ? ` · ${t.connections.repositories.missing(missing)}` : ''}
          </p>
          {connection.detail ? <p className="[overflow-wrap:anywhere]">{t.connections.repositories.searchedIn(connection.detail)}</p> : null}
        </div>
        {repositories.length > 0 ? (
          <Disclosure summary={t.connections.repositories.list}>
            <ul className="flex flex-col gap-1.5">
              {repositories.map((repository) => (
                <li key={repository.id} className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-medium">{repository.name}</span>
                  {repository.localPath ? (
                    <span className="text-muted-foreground">
                      {repository.localBranch ?? repository.baseBranch}
                      {repository.fetchedAt ? ` · ${t.connections.repositories.fetched(timeAgo(repository.fetchedAt, now))}` : ''}
                    </span>
                  ) : (
                    <>
                      <NotCloned />
                      {repository.remoteUrl ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          busy={cloning === repository.id}
                          disabled={cloning !== null}
                          aria-label={t.connections.repositories.cloneOne(repository.name)}
                          onClick={() => void clone([repository.id])}
                        >
                          {t.connections.repositories.clone}
                        </Button>
                      ) : null}
                    </>
                  )}
                </li>
              ))}
            </ul>
          </Disclosure>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {clonable.length > 0 ? (
            <Button
              size="sm"
              variant="primary"
              busy={cloning === 'all'}
              disabled={cloning !== null}
              icon={<Download aria-hidden className="size-4" />}
              onClick={() => void clone()}
            >
              {t.connections.repositories.cloneMissing(clonable.length)}
            </Button>
          ) : null}
          <Button size="sm" busy={busy} icon={<RefreshCw aria-hidden className="size-4" />} onClick={() => void findAgain()}>
            {t.connections.repositories.findAgain}
          </Button>
        </div>
      </>
    );
  }

  return (
    <li id={`connection-${connection.id}`} className="flex scroll-mt-4 flex-col gap-3 rounded-lg border border-border bg-card p-5">
      <CardHeader connection={connection} />
      {body}
    </li>
  );
}
