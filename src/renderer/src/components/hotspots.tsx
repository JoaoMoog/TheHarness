import { Flame, RotateCcw, UserCheck, UserPlus } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Task } from '@shared/domain/model';
import { HEAT_DAYS, heatLevel, hotTouches, othersWhoKnow, shares } from '@shared/domain/delivery/hotspots';
import type { FileHeat, RepoHeat } from '@shared/domain/delivery/hotspots';
import { pageOf } from '@shared/kernel/page';
import { timeAgo } from '@shared/presentation/format/dates';
import { Button, Code, Modal, Pill, Segmented, cx } from '@/components/kit';
import { Pager } from '@/components/pager';
import { Spinner } from '@/components/ui/spinner';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * Arquivos quentes e quem conhece (ideia 6, 15/12): o Git dos últimos 60 dias
 * de cada repositório clonado diz quais arquivos mudam e quebram mais e quem
 * mais mexeu neles. O modal mostra um mapa de calor por sistema e a lista com
 * quem conhece; a tarefa mostra um aviso discreto quando toca um deles. Conta
 * feita neste computador: nada vai para a IA.
 */

const h = t.hotspots;
const PAGE = 10;

/** A cor do quadradinho: do calmo ao quente, sempre com o número ao lado na lista. */
function heatClass(level: number): string {
  if (level >= 0.75) return 'bg-destructive';
  if (level >= 0.5) return 'bg-destructive/70';
  if (level >= 0.3) return 'bg-warning/80';
  if (level >= 0.15) return 'bg-warning/45';
  return 'bg-muted-foreground/25';
}

const fileName = (path: string): string => path.split('/').pop() ?? path;
const myName = (snapshot: ReturnType<typeof useApp>['snapshot']): string | undefined => snapshot.connections.find((connection) => connection.id === 'azure')?.account;

function HeatGrid({ heat }: { heat: RepoHeat }): ReactNode {
  return (
    <div className="flex flex-col gap-1.5">
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(1.25rem,1fr))] gap-1" aria-label={heat.repository} data-heat-grid>
        {heat.files.map((file) => (
          <li key={file.path} title={`${file.path} · ${h.changes(file.changes)} · ${h.fixes(file.fixes, heat.days)}`} className={cx('aspect-square rounded-[3px]', heatClass(heatLevel(file, heat.files)))}>
            <span className="sr-only">{`${file.path}: ${h.changes(file.changes)}, ${h.fixes(file.fixes, heat.days)}`}</span>
          </li>
        ))}
      </ul>
      <p className="flex items-center gap-2 text-caption text-muted-foreground" aria-hidden>
        <span>{h.legend.cold}</span>
        <span className="flex gap-0.5">
          {[0, 0.2, 0.4, 0.6, 0.9].map((level) => (
            <span key={level} className={cx('size-3 rounded-[2px]', heatClass(level))} />
          ))}
        </span>
        <span>{h.legend.hot}</span>
      </p>
    </div>
  );
}

function FileRow({ file, days, repository }: { file: FileHeat; days: number; repository: string }): ReactNode {
  const folder = file.path.includes('/') ? file.path.slice(0, file.path.lastIndexOf('/')) : '';
  return (
    <li className="flex flex-col gap-1 border-b border-border py-2 last:border-b-0 sm:flex-row sm:items-center sm:gap-4" data-heat-file={file.path}>
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-mono text-sm" title={file.path}>
          {fileName(file.path)}
        </span>
        <span className="truncate text-caption text-muted-foreground">{[repository, folder].filter(Boolean).join(' · ')}</span>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2 text-caption">
        <span className="tabular-nums text-muted-foreground">{h.changes(file.changes)}</span>
        {file.fixes > 0 ? <Pill tone={file.fixes >= 2 ? 'danger' : 'warn'}>{h.fixes(file.fixes, days)}</Pill> : null}
      </div>
      <p className="shrink-0 text-caption text-muted-foreground sm:w-56 sm:text-right">
        {shares(file)
          .slice(0, 3)
          .map((person) => h.share(person.name, person.share))
          .join(' · ')}
      </p>
    </li>
  );
}

export function HotspotsDialog({ systemId }: { systemId?: string }): ReactNode {
  const { api, snapshot, now, close, notify } = useApp();
  const systems = snapshot.systems.filter((system) => system.repositoryIds.length > 0);
  const [chosen, setChosen] = useState(systemId ?? systems[0]?.id ?? '');
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const system = systems.find((each) => each.id === chosen);
  const repositories = snapshot.repositories.filter((repository) => system?.repositoryIds.includes(repository.id));
  const cloned = repositories.filter((repository) => repository.localPath);
  const ids = useMemo(() => cloned.map((repository) => repository.id), [cloned.map((repository) => repository.id).join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  const heats = (snapshot.hotspots ?? []).filter((heat) => ids.includes(heat.repositoryId));
  const files = heats.flatMap((heat) => heat.files.map((file) => ({ heat, file }))).sort((a, b) => b.file.fixes * 2 + b.file.changes - (a.file.fixes * 2 + a.file.changes));
  const shown = pageOf(files, page, PAGE);

  async function read(force: boolean): Promise<void> {
    if (ids.length === 0) return;
    setBusy(true);
    try {
      await api.readHotspots({ repositoryIds: ids, force });
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  // Ao abrir (e ao trocar de sistema) lê o que estiver velho; o que foi lido há pouco aparece na hora.
  const readFor = useRef('');
  useEffect(() => {
    const key = ids.join(',');
    if (readFor.current === key) return;
    readFor.current = key;
    setPage(0);
    void read(false);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const readAt = heats.map((heat) => heat.readAt).sort().at(0);
  const footer = (
    <>
      {readAt ? <span className="mr-auto text-caption text-muted-foreground">{h.readAt(timeAgo(readAt, now))}</span> : null}
      <Button variant="secondary" busy={busy} disabled={ids.length === 0} icon={<RotateCcw aria-hidden className="size-4" />} onClick={() => void read(true)}>
        {h.readAgain}
      </Button>
      <Button variant="primary" onClick={close} data-autofocus>
        {t.common.close}
      </Button>
    </>
  );

  return (
    <Modal title={h.title} kind="danger" width="xl" onClose={close} footer={footer}>
      <div className="flex flex-col gap-4" data-hotspots>
        <p className="text-sm text-muted-foreground">{h.intro(HEAT_DAYS)}</p>
        {systems.length > 1 ? (
          <Segmented
            label={t.hotspots.system}
            size="sm"
            value={chosen}
            options={systems.map((each) => ({ value: each.id, label: each.name }))}
            onChange={(value) => setChosen(value)}
          />
        ) : null}
        {cloned.length === 0 ? (
          <p className="text-sm text-muted-foreground">{h.noRepos}</p>
        ) : heats.length === 0 && busy ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground" aria-live="polite">
            <Spinner className="size-4" />
            {h.reading}
          </p>
        ) : (
          <>
            {heats.map((heat) => (
              <section key={heat.repositoryId} className="flex flex-col gap-2" aria-label={heat.repository}>
                <h3 className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                  {heat.repository}
                  <Code className="text-xs">{heat.branch}</Code>
                </h3>
                {heat.problem ? <p className="text-caption text-warning">{h.problem(heat.problem)}</p> : null}
                {heat.files.length > 0 ? <HeatGrid heat={heat} /> : <p className="text-caption text-muted-foreground">{h.none}</p>}
              </section>
            ))}
            {files.length > 0 ? (
              <section className="flex flex-col gap-1" aria-label={h.who}>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">{h.who}</h3>
                  <Pager label={h.title} page={shown} onPage={setPage} />
                </div>
                <ul className="flex flex-col">
                  {shown.items.map(({ heat, file }) => (
                    <FileRow key={`${heat.repositoryId}:${file.path}`} file={file} days={heat.days} repository={heat.repository} />
                  ))}
                </ul>
              </section>
            ) : null}
          </>
        )}
      </div>
    </Modal>
  );
}

/**
 * O aviso discreto na tarefa: "Juros.cs teve 3 bugs em 60 dias. Quem mais mexeu:
 * Marina 62%". "Pedir revisão" só guarda a escolha: a pessoa entra como
 * revisora quando o pull request da própria pessoa abrir.
 */
/**
 * Ao abrir a tarefa, lê o Git dos repositórios do sistema dela (só os que estão
 * velhos: no máximo a cada 12 horas). Fica fora do aviso: desde a 0.128.0 o
 * aviso mora num modal, e a linha que o abre precisa dos arquivos lidos.
 */
export function useReadHotspots(task: Task): void {
  const { api, snapshot, features } = useApp();
  const repositoryIds = snapshot.systems.find((system) => system.id === task.systemId)?.repositoryIds.join(',') ?? '';
  useEffect(() => {
    if (!features.repos || !repositoryIds || task.stage === 'done') return;
    void api.readHotspots({ repositoryIds: repositoryIds.split(',') }).catch(() => undefined);
  }, [api, features.repos, repositoryIds, task.stage]);
}

export function HotFilesNotice({ task }: { task: Task }): ReactNode {
  const { api, snapshot, open, notify } = useApp();
  const touches = hotTouches(task, snapshot.hotspots ?? []);
  const [busy, setBusy] = useState<string | null>(null);
  useReadHotspots(task);
  if (touches.length === 0) return null;
  const top = touches[0]!;
  const people = othersWhoKnow(top.file, myName(snapshot)).slice(0, 2);
  const wanted = task.wantedReviewers ?? [];
  const asked = (name: string): boolean => wanted.some((each) => each.toLowerCase() === name.toLowerCase());
  const days = (snapshot.hotspots ?? []).find((heat) => heat.repository === top.repository)?.days ?? HEAT_DAYS;

  async function toggle(name: string): Promise<void> {
    setBusy(name);
    try {
      await api.wantReviewer(task.id, name, !asked(name));
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="flex flex-col gap-2 rounded-md border border-warning/40 bg-warning/5 p-3" aria-label={h.title} data-hot-notice>
      <p className="flex items-start gap-2 text-sm">
        <Flame aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
        <span>
          <Code className="text-xs">{fileName(top.file.path)}</Code> {h.taskNotice(top.file.fixes, days)}
          {touches.length > 1 ? <span className="text-muted-foreground"> (+{touches.length - 1})</span> : null}
        </span>
      </p>
      {people.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 pl-6 text-caption">
          <span className="text-muted-foreground">{h.taskWho}</span>
          {people.map((person) => (
            <span key={person.name} className="flex items-center gap-1">
              <span>{h.share(person.name, person.share)}</span>
              <Button
                size="sm"
                variant={asked(person.name) ? 'secondary' : 'ghost'}
                busy={busy === person.name}
                aria-pressed={asked(person.name)}
                icon={asked(person.name) ? <UserCheck aria-hidden className="size-3.5" /> : <UserPlus aria-hidden className="size-3.5" />}
                onClick={() => void toggle(person.name)}
              >
                {asked(person.name) ? h.asked(person.name) : h.ask(person.name)}
              </Button>
            </span>
          ))}
        </div>
      ) : null}
      {wanted.length > 0 ? <p className="pl-6 text-caption text-muted-foreground">{h.askedHint}</p> : null}
      <div className="pl-6">
        <Button size="sm" variant="ghost" onClick={() => open({ kind: 'hotspots', systemId: task.systemId })}>
          {h.open}
        </Button>
      </div>
    </section>
  );
}
