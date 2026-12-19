import { GitBranch, Search, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { DeadBranchRepo } from '@shared/domain/delivery/branch-health';
import { Button, Code, Panel, PanelHeader, Pill } from '@/components/kit';
import { Checkbox } from '@/components/ui/checkbox';
import { useApp } from '@/lib/app';
import { useRememberedText, writeRemembered } from '@/lib/remembered';
import { t } from '@/textos';

const d = t.branches.dead;

/** Quantas branches cada repositório mostra antes do "Ver mais". */
const PAGE = 8;

/**
 * Branches mortas (18/12): o agente procura, nos repositórios clonados, as
 * branches que já foram para produção ou estão paradas; apagar vira um
 * pedido em "Para aprovar", nunca sozinho.
 */
export function DeadBranchesPanel(): ReactNode {
  const { api, notify } = useApp();
  const [repos, setRepos] = useState<DeadBranchRepo[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<Record<string, Set<string>>>({});
  const [shown, setShown] = useState<Record<string, number>>({});

  const find = async (): Promise<void> => {
    setBusy(true);
    try {
      const found = await api.findDeadBranches();
      setRepos(found);
      // O número do Dashboard acompanha a procura feita aqui.
      const branches = found.flatMap((repo) => repo.branches);
      writeRemembered(COUNT_KEY, JSON.stringify({ at: new Date().toISOString(), count: branches.length, merged: branches.filter((branch) => branch.why === 'merged').length }));
      setPicked({});
    } catch {
      notify(d.failed);
    } finally {
      setBusy(false);
    }
  };

  const toggle = (repositoryId: string, name: string, on: boolean): void =>
    setPicked((current) => {
      const next = new Set(current[repositoryId] ?? []);
      if (on) next.add(name);
      else next.delete(name);
      return { ...current, [repositoryId]: next };
    });

  const ask = async (repo: DeadBranchRepo): Promise<void> => {
    const names = picked[repo.repositoryId] ?? new Set<string>();
    const branches = repo.branches.filter((branch) => names.has(branch.name)).map(({ name, sha, why }) => ({ name, sha, why }));
    if (branches.length === 0) return;
    await api.askDeleteBranches({ repositoryId: repo.repositoryId, branches });
    notify(d.asked);
    setPicked((current) => ({ ...current, [repo.repositoryId]: new Set() }));
  };

  const found = (repos ?? []).filter((repo) => repo.branches.length > 0 || repo.problem);

  return (
    <Panel>
      <PanelHeader
        title={d.title}
        action={
          <Button size="sm" variant="ghost" icon={<Search aria-hidden className="size-4" />} busy={busy} onClick={find} title={d.hint} data-testid="find-dead-branches">
            {busy ? d.finding : d.find}
          </Button>
        }
      />
      <div className="flex flex-col gap-4 px-4 pb-4 sm:px-5" data-dead-branches>
        {repos === null ? <p className="text-caption text-muted-foreground">{d.hint}</p> : null}
        {repos !== null && found.length === 0 ? <p className="text-sm text-muted-foreground">{d.none}</p> : null}
        {found.map((repo) => {
          const chosen = picked[repo.repositoryId] ?? new Set<string>();
          const limit = shown[repo.repositoryId] ?? PAGE;
          const allOn = repo.branches.length > 0 && repo.branches.every((branch) => chosen.has(branch.name));
          return (
            <section key={repo.repositoryId} className="flex flex-col gap-2" data-dead-repo={repo.repository}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                  <GitBranch aria-hidden className="size-4 text-muted-foreground" />
                  {repo.repository}
                  <Pill tone="neutral">{repo.branches.length}</Pill>
                </h3>
                {repo.branches.length > 1 ? (
                  <label className="flex items-center gap-2 text-caption text-muted-foreground">
                    <Checkbox
                      checked={allOn}
                      onCheckedChange={(value) =>
                        setPicked((current) => ({ ...current, [repo.repositoryId]: value === true ? new Set(repo.branches.map((branch) => branch.name)) : new Set() }))
                      }
                    />
                    {d.selectAll}
                  </label>
                ) : null}
              </div>
              {repo.problem ? <p className="text-caption text-muted-foreground">{repo.problem}</p> : null}
              <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
                {repo.branches.slice(0, limit).map((branch) => (
                  <li key={branch.name} className="flex items-center gap-3 px-3 py-2 text-sm" data-dead-branch={branch.name}>
                    <Checkbox checked={chosen.has(branch.name)} onCheckedChange={(value) => toggle(repo.repositoryId, branch.name, value === true)} aria-label={branch.name} />
                    <Code className="min-w-0 truncate">{branch.name}</Code>
                    <span className="ms-auto flex shrink-0 items-center gap-2 text-caption text-muted-foreground">
                      <Pill tone={branch.why === 'merged' ? 'ok' : 'neutral'}>{d.why[branch.why]}</Pill>
                      <span className="hidden sm:inline">
                        {branch.author} · {d.days(branch.days)}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap items-center gap-2">
                {repo.branches.length > limit ? (
                  <Button size="sm" variant="ghost" onClick={() => setShown((current) => ({ ...current, [repo.repositoryId]: limit + PAGE }))}>
                    {d.more(repo.branches.length - limit)}
                  </Button>
                ) : null}
                {chosen.size > 0 ? (
                  <Button size="sm" variant="secondary" icon={<Trash2 aria-hidden className="size-4" />} onClick={() => void ask(repo)} data-testid="ask-delete-branches">
                    {d.ask(chosen.size)}
                  </Button>
                ) : null}
              </div>
            </section>
          );
        })}
      </div>
    </Panel>
  );
}

/* ------------------------------------------------- o número do Dashboard */

const COUNT_KEY = 'dashboard:branches-sem-uso';
/** De quanto em quanto tempo o Dashboard procura de novo (lê o git deste computador, sem escrever nada). */
const COUNT_EVERY_MS = 6 * 3_600_000;
let looking: Promise<void> | null = null;

interface BranchCount {
  at: string;
  count: number;
  merged: number;
}

function readCount(text: string): BranchCount | undefined {
  try {
    const value = JSON.parse(text) as Partial<BranchCount>;
    return typeof value.count === 'number' && typeof value.at === 'string' ? { at: value.at, count: value.count, merged: value.merged ?? 0 } : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Quantas branches sem uso (0.124.0, pedido do João: "branches que estão inutilizadas"): o número fica guardado e o
 * Dashboard procura de novo a cada 6 horas, sozinho, porque só lê. Apagar continua sendo pedido em "Para aprovar".
 */
export function useDeadBranchCount(): { count?: number; merged: number; looking: boolean } {
  const { api } = useApp();
  const [text, setText] = useRememberedText(COUNT_KEY);
  const kept = text ? readCount(text) : undefined;
  const [busy, setBusy] = useState(false);
  const stale = !kept || Date.now() - new Date(kept.at).getTime() > COUNT_EVERY_MS;
  useEffect(() => {
    if (!stale || looking) return;
    setBusy(true);
    looking = api
      .findDeadBranches()
      .then((repos) => {
        const branches = repos.flatMap((repo) => repo.branches);
        setText(JSON.stringify({ at: new Date().toISOString(), count: branches.length, merged: branches.filter((branch) => branch.why === 'merged').length }));
      })
      .catch(() => undefined)
      .finally(() => {
        looking = null;
        setBusy(false);
      });
  }, [api, stale, setText]);
  return { ...(kept ? { count: kept.count } : {}), merged: kept?.merged ?? 0, looking: busy };
}
