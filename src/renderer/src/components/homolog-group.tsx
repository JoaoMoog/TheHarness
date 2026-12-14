import { ExternalLink, FileSpreadsheet, MessagesSquare, Send, ThumbsUp } from 'lucide-react';
import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import type { Task } from '@shared/domain/model';
import type { HomologNote, HomologPostStatus } from '@shared/domain/delivery/homolog-group';
import { homologGroupOf } from '@shared/domain/delivery/homolog-group';
import { timeAgo } from '@shared/presentation/format/dates';
import { Avatar, Button, Field, Panel, Pill, Select } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { HelpTip } from '@/components/help';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

const STATUS_TONE: Record<HomologPostStatus, Tone> = {
  posting: 'neutral',
  waiting: 'info',
  approved: 'ok',
  rejected: 'danger',
  failed: 'danger',
};

const VERDICT_TONE: Record<HomologNote['verdict'], Tone> = {
  approved: 'ok',
  rejected: 'danger',
  note: 'neutral',
};

/** Quantas respostas aparecem antes do "Ver mais". */
const FIRST_NOTES = 4;

/** Se a tarefa está no ponto de ir (ou já foi) para o grupo de homologação. */
export function showsHomologGroup(task: Task, groupChosen: boolean): boolean {
  if (task.homologPost) return true;
  return groupChosen && task.promotions.hml.status === 'live' && task.promotions.prod.status !== 'live';
}

/**
 * O teste no grupo de homologação do Teams, na tarefa: onde e quando foi
 * postado, o que a planilha diz, quem aprovou ou reprovou e tudo o que o grupo
 * respondeu, os mais novos primeiro.
 */
export function HomologGroupPanel({ task }: { task: Task }): ReactNode {
  const { api, snapshot, now, notify } = useApp();
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const g = t.homologGroup.task;
  const group = homologGroupOf(snapshot.variables);
  if (!showsHomologGroup(task, group !== null)) return null;
  const post = task.homologPost;
  const teamsOn = snapshot.connections.some((connection) => connection.id === 'teams' && connection.status === 'connected');
  const canPost = group !== null && teamsOn;

  async function postNow(): Promise<void> {
    setBusy(true);
    try {
      await api.postToHomologGroup(task.id);
      notify(g.posted);
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  const notes = [...(post?.notes ?? [])].reverse();
  const shown = showAll ? notes : notes.slice(0, FIRST_NOTES);
  const sheet = post?.sheet;

  return (
    <Panel aria-labelledby={id} className="gap-3 px-5 py-4" data-testid="homolog-group-panel">
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <span className="flex min-w-0 items-start gap-2">
          <MessagesSquare aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0">
            <span className="flex items-center gap-1">
              <h2 id={id} className="text-sm font-semibold">
                {g.title}
              </h2>
              <HelpTip topic="homologGroup" />
            </span>
            <p className="text-caption text-muted-foreground">{g.help}</p>
          </span>
        </span>
        {post ? <Pill tone={STATUS_TONE[post.status]}>{g.status[post.status]}</Pill> : null}
      </header>

      {post?.status === 'failed' && post.problem ? (
        <p role="alert" className="rounded-md bg-destructive-soft px-3 py-2 text-sm text-destructive">
          {post.problem}
        </p>
      ) : null}

      {post && post.status !== 'failed' ? (
        <div className="flex flex-col gap-1 text-sm">
          {post.postedAt ? <p className="min-w-0 truncate text-muted-foreground">{g.postedIn(post.chatName, timeAgo(post.postedAt, now))}</p> : null}
          {post.decidedBy && post.decidedAt && (post.status === 'approved' || post.status === 'rejected') ? (
            <p className="min-w-0 truncate font-medium">{g.decided(post.decidedBy, timeAgo(post.decidedAt, now), post.status === 'approved')}</p>
          ) : null}
          {post.file ? (
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <FileSpreadsheet aria-hidden className="size-4 shrink-0" />
                {sheet && sheet.total > 0 ? g.sheet(sheet.passed, sheet.failed, sheet.blocked, sheet.total) : g.sheetEmpty}
              </span>
              <a href={post.file.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
                {g.openSheet}
                <ExternalLink aria-hidden className="size-3.5" />
              </a>
            </div>
          ) : null}
        </div>
      ) : null}

      {post?.status === 'approved' ? <p className="rounded-md bg-success-soft px-3 py-2 text-sm">{g.approvedNote}</p> : null}

      {sheet && sheet.total > 0 ? <SheetBar passed={sheet.passed} failed={sheet.failed} blocked={sheet.blocked} total={sheet.total} /> : null}

      {post && post.status !== 'failed' && post.status !== 'posting' ? (
        <section aria-label={g.notesTitle(notes.length)} className="flex flex-col gap-2">
          <h3 className="text-caption font-medium text-muted-foreground">{g.notesTitle(notes.length)}</h3>
          {notes.length === 0 ? (
            <p className="text-sm text-muted-foreground">{g.noNotes}</p>
          ) : (
            <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
              {shown.map((note) => (
                <li key={note.id} className="flex gap-3 px-3 py-2.5">
                  <Avatar name={note.from} size="sm" />
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-medium">{note.from}</span>
                      <Pill tone={VERDICT_TONE[note.verdict]} icon={note.source === 'reaction' ? <ThumbsUp aria-hidden className="size-3.5" /> : undefined}>
                        {t.homologGroup.verdict[note.verdict]}
                      </Pill>
                      <span className="text-caption text-muted-foreground">
                        {g.source[note.source]} · {timeAgo(note.at, now)}
                      </span>
                    </span>
                    <span className="text-sm break-words whitespace-pre-line">{note.text}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {notes.length > FIRST_NOTES && !showAll ? (
            <Button size="sm" variant="ghost" className="self-start" onClick={() => setShowAll(true)}>
              {g.more(notes.length - FIRST_NOTES)}
            </Button>
          ) : null}
        </section>
      ) : null}

      {post?.status !== 'approved' && post?.status !== 'posting' ? (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-border pt-3">
          <p className="min-w-0 flex-1 basis-60 text-caption text-muted-foreground">{!group ? g.noGroup : !teamsOn ? g.noTeams : g.gate}</p>
          {canPost && (!post || post.status === 'failed' || post.status === 'rejected') ? (
            <Button size="sm" variant={post ? 'secondary' : 'primary'} busy={busy} icon={<Send aria-hidden className="size-4" />} onClick={() => void postNow()}>
              {post ? g.postAgain : g.post}
            </Button>
          ) : null}
        </div>
      ) : null}
    </Panel>
  );
}

/** A planilha em uma barra: passou, falhou e sem testar, com o texto ao lado (a cor nunca fala sozinha). */
function SheetBar({ passed, failed, blocked, total }: { passed: number; failed: number; blocked: number; total: number }): ReactNode {
  const width = (count: number): string => `${(count / total) * 100}%`;
  return (
    <div aria-hidden className="flex h-1.5 w-full overflow-hidden rounded-full bg-muted">
      <span className="bg-success" style={{ width: width(passed) }} />
      <span className="bg-destructive" style={{ width: width(failed) }} />
      <span className="bg-warning" style={{ width: width(blocked) }} />
    </div>
  );
}

type GroupChoice = {
  id: string;
  name: string;
  members: number;
  lastMessageAt?: string;
};

/**
 * Em Ajustes › Conexões › Teams: qual grupo recebe as funcionalidades em
 * homologação, e se o post sai sozinho. A lista dos grupos vem do Teams quando
 * a pessoa pede ("Ver os meus grupos"), para não ler à toa.
 */
export function HomologGroupSettings(): ReactNode {
  const { api, snapshot, notify } = useApp();
  const groupId = useId();
  const modeId = useId();
  const s = t.homologGroup.settings;
  const chosen = homologGroupOf(snapshot.variables);
  const [groups, setGroups] = useState<GroupChoice[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function load(): Promise<void> {
    setLoading(true);
    setProblem(null);
    try {
      setGroups(await api.homologGroups());
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setLoading(false);
    }
  }

  async function choose(id: string): Promise<void> {
    if (!id) {
      await api.setVariable('TEAMS_HOMOLOGACAO_GRUPO', null);
      await api.setVariable('TEAMS_HOMOLOGACAO_NOME', null);
      notify(s.cleared);
      return;
    }
    const group = groups?.find((each) => each.id === id);
    await api.setVariable('TEAMS_HOMOLOGACAO_GRUPO', id);
    await api.setVariable('TEAMS_HOMOLOGACAO_NOME', group?.name ?? null);
    notify(s.saved);
  }

  // O grupo escolhido aparece na lista mesmo antes de ela ser lida.
  const options: GroupChoice[] = [...(groups ?? [])];
  if (chosen && !options.some((each) => each.id === chosen.chatId)) options.unshift({ id: chosen.chatId, name: chosen.chatName, members: 0 });

  return (
    <section aria-labelledby={`${groupId}-title`} className="flex flex-col gap-3 border-t border-border/70 pt-3" data-testid="homolog-group-settings">
      <span className="flex items-center gap-1">
        <h3 id={`${groupId}-title`} className="font-semibold">
          {s.title}
        </h3>
        <HelpTip topic="homologGroup" />
      </span>
      <p>{s.intro}</p>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1 basis-60">
          <Field label={s.groupLabel} htmlFor={groupId}>
            <Select id={groupId} value={chosen?.chatId ?? ''} onChange={(event) => void choose(event.target.value)}>
              <option value="">{s.none}</option>
              {options.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.members > 0 ? `${group.name} (${s.members(group.members)})` : group.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Button size="sm" busy={loading} onClick={() => void load()}>
          {loading ? s.loading : s.load}
        </Button>
      </div>
      {groups && groups.length === 0 ? <p className="text-caption">{s.noGroups}</p> : null}
      {problem ? (
        <p role="alert" className="rounded-md bg-destructive-soft px-3 py-2 text-destructive">
          {problem}
        </p>
      ) : null}
      {chosen ? (
        <Field label={s.modeLabel} htmlFor={modeId}>
          <Select id={modeId} value={chosen.mode} onChange={(event) => void api.setVariable('TEAMS_HOMOLOGACAO', event.target.value).then(() => notify(s.saved))}>
            <option value="propor">{s.mode.propor}</option>
            <option value="fazer">{s.mode.fazer}</option>
          </Select>
        </Field>
      ) : null}
      <p className="text-caption">{s.permissions}</p>
    </section>
  );
}
