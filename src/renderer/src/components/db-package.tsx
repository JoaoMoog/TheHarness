import { Copy, Database, Download } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { DbPackage, DbPackageEnvironment } from '@shared/domain/delivery/db-package';
import { Button, cx } from '@/components/kit';
import { downloadFile } from '@/lib/download';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * O pacote de banco H (homologação) ou N (produção): o Maestro lê os scripts
 * no Git e monta um arquivo .sql na ordem de rodar, com a volta comentada.
 * "Baixar" e "Copiar" para anexar na H/N. Os agentes nunca rodam nada no banco.
 * `quiet`: sem nenhum script, não mostra nada (no modal de subir para homologação).
 */
export function DbPackageButtons({ environment, taskIds, releaseId, quiet = false, className }: { environment: DbPackageEnvironment; taskIds: readonly string[]; releaseId?: string; quiet?: boolean; className?: string }): ReactNode {
  const { api, notify } = useApp();
  const [pkg, setPkg] = useState<DbPackage | null>(null);
  const [state, setState] = useState<'making' | 'ready' | 'failed'>('making');
  const p = t.dbPackage;
  const letter = p.letter[environment];
  const key = [...taskIds].sort().join(',');
  useEffect(() => {
    let alive = true;
    setState('making');
    api
      .dbPackageFor({ environment, taskIds: key.split(','), ...(releaseId ? { releaseId } : {}) })
      .then((made) => {
        if (!alive) return;
        setPkg(made);
        setState('ready');
      })
      .catch(() => alive && setState('failed'));
    return () => {
      alive = false;
    };
  }, [api, environment, key, releaseId]);
  if (quiet && (state !== 'ready' || !pkg || pkg.scripts.length === 0)) return null;
  const cut = pkg?.scripts.filter((script) => script.cut).length ?? 0;
  const noRevert = pkg?.scripts.filter((script) => !script.revert).length ?? 0;
  return (
    <div className={cx('flex flex-col gap-1.5', className)} data-db-package={environment}>
      {quiet ? (
        <p className="flex items-center gap-1.5 text-sm font-semibold">
          <Database aria-hidden className="size-4 text-muted-foreground" />
          {p.title(letter)} · {p.scripts(pkg!.scripts.length)}
        </p>
      ) : null}
      {quiet ? <p className="text-caption text-muted-foreground">{p.hint[environment]}</p> : null}
      {state === 'making' ? (
        <p className="text-caption text-muted-foreground">{p.making}</p>
      ) : state === 'failed' || !pkg ? (
        <p className="text-caption text-muted-foreground">{p.failed}</p>
      ) : pkg.scripts.length === 0 ? (
        <p className="text-caption text-muted-foreground">{p.none}</p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            icon={<Download aria-hidden className="size-3.5" />}
            onClick={() => {
              downloadFile(pkg.fileName, [pkg.text], 'application/sql;charset=utf-8');
              notify(p.downloaded(pkg.fileName));
            }}
          >
            {p.download(letter)}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            icon={<Copy aria-hidden className="size-3.5" />}
            onClick={async () => {
              await navigator.clipboard?.writeText(pkg.text).catch(() => undefined);
              notify(p.copied(letter));
            }}
          >
            {p.copy(letter)}
          </Button>
          {cut > 0 ? <span className="text-caption text-warning">{`${p.scripts(cut)}: ${p.cut}`}</span> : null}
          {noRevert > 0 ? <span className="text-caption text-warning">{`${p.scripts(noRevert)} ${p.noRevert}`}</span> : null}
        </div>
      )}
    </div>
  );
}
