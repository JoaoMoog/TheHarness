import { ArrowRight, ListChecks, Send, ShieldCheck, SquarePen } from 'lucide-react';
import { Fragment, useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { dismissKeyOf, forApproval } from '@shared/domain/control/room';
import type { Approval } from '@shared/domain/control/room';
import { ALONE_KINDS, leverOf, mayActAlone } from '@shared/domain/control/consent';
import type { AloneKind } from '@shared/domain/control/consent';
import { autoModeOf } from '@shared/domain/ai/autopilot';
import { variableValue } from '@shared/domain/connections/variables';
import { pageOf } from '@shared/kernel/page';
import { timeAgo } from '@shared/presentation/format/dates';
import { Button, Disclosure, Select, Switch, cx } from '@/components/kit';
import { SELF_CHAT_ID } from '@shared/domain/tasks/pilot';
import { Checkbox } from '@/components/ui/checkbox';
import { Pager } from '@/components/pager';
import { approvalRowKey, useApprovalLine } from '@/screens/control/approvals';
import type { ApprovalLine } from '@/screens/control/approvals';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * "Para aprovar", no sino (0.44.0): tudo o que o Maestro faria lá fora (PR,
 * card, comentário, post no Teams, pipeline) espera aqui o ok da pessoa
 * (`domain/control/consent`). Cada linha diz o que vai acontecer; dá para
 * aprovar ou recusar uma a uma, ou marcar várias e decidir de uma vez. Embaixo,
 * "Deixar rodar sozinho": a lista do que a pessoa liberou, tudo desligado de
 * fábrica.
 */

const k = t.consent;
const PAGE = 8;

/** O que espera aprovação agora, no sistema escolhido. */
export function useApprovals(): Approval[] {
  const { snapshot, now, systemId } = useApp();
  return useMemo(() => withBatchesTogether(forApproval(snapshot, now, systemId)), [snapshot, now, systemId]);
}

/** O lote de uma receita (0.50.0), quando o pedido faz parte de um. */
const batchOf = (item: Approval): { id: string; name: string } | undefined => (item.kind === 'chat-request' ? item.request.batch : undefined);

/** Os pedidos de um mesmo lote ficam juntos, onde o primeiro deles estava. */
function withBatchesTogether(items: readonly Approval[]): Approval[] {
  const out: Approval[] = [];
  const placed = new Set<string>();
  for (const item of items) {
    const batch = batchOf(item);
    if (!batch) out.push(item);
    else if (!placed.has(batch.id)) {
      placed.add(batch.id);
      out.push(...items.filter((each) => batchOf(each)?.id === batch.id));
    }
  }
  return out;
}

/** Só o que aprova sem abrir nada entra na seleção: o que abre uma janela pede para conferir antes. */
const batchable = (line: ApprovalLine): boolean => !line.opensDialog;

export function ApprovalInbox(): ReactNode {
  const { api, now, notify, open } = useApp();
  const items = useApprovals();
  const lineOf = useApprovalLine();
  const [page, setPage] = useState(0);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const shown = pageOf(items, page, PAGE);
  const rows = shown.items.map((item) => ({ item, key: approvalRowKey(item), line: lineOf(item) }));
  const pickable = rows.filter((row) => batchable(row.line));
  // A seleção vale só para o que ainda está na lista.
  const chosen = items.filter((item) => picked.has(approvalRowKey(item)));
  const allOnPage = pickable.length > 0 && pickable.every((row) => picked.has(row.key));

  function toggle(key: string, on: boolean): void {
    setPicked((current) => {
      const next = new Set(current);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  }

  async function approve(list: readonly Approval[]): Promise<void> {
    let failed = 0;
    for (const item of list) {
      try {
        await lineOf(item).run();
      } catch {
        failed += 1;
      }
    }
    setPicked(new Set());
    notify(failed > 0 ? k.someFailed(failed) : list.length === 1 ? t.control.approvals.done : k.approvedMany(list.length));
  }

  async function reject(list: readonly Approval[]): Promise<void> {
    await api.dismissApprovals(list.map(dismissKeyOf));
    setPicked(new Set());
    notify(k.rejectedMany(list.length));
  }

  function act(id: string, work: () => Promise<void>): void {
    setBusy(id);
    void work()
      .catch(() => notify(t.control.approvals.failed))
      .finally(() => setBusy(null));
  }

  return (
    <div className="flex flex-col gap-3" data-approval-inbox>
      <p className="text-sm text-muted-foreground">{k.intro}</p>
      {items.length === 0 ? (
        <p className="flex items-center gap-2 rounded-lg border border-dashed border-border px-4 py-5 text-sm text-muted-foreground">
          <ShieldCheck aria-hidden className="size-4 shrink-0" />
          {k.empty}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-muted/60 px-3 py-2">
            <label className={cx('flex items-center gap-2 text-sm', pickable.length === 0 && 'opacity-50')}>
              <Checkbox
                checked={allOnPage}
                disabled={pickable.length === 0}
                onCheckedChange={(checked) => {
                  for (const row of pickable) toggle(row.key, checked === true);
                }}
              />
              {k.selectAll}
            </label>
            <span className="text-caption text-muted-foreground tabular-nums" aria-live="polite">
              {chosen.length > 0 ? k.selected(chosen.length) : null}
            </span>
            <span className="ml-auto flex items-center gap-2">
              <Button size="sm" variant="ghost" disabled={chosen.length === 0} busy={busy === 'reject'} onClick={() => act('reject', () => reject(chosen))}>
                {k.rejectSelected(chosen.length)}
              </Button>
              <Button size="sm" variant="primary" data-festive-burst disabled={chosen.length === 0} busy={busy === 'approve'} onClick={() => act('approve', () => approve(chosen))}>
                {k.approveSelected(chosen.length)}
              </Button>
            </span>
          </div>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {rows.map(({ item, key, line }, index) => {
              const batch = batchOf(item);
              const starts = batch && (index === 0 || batchOf(rows[index - 1]!.item)?.id !== batch.id);
              const lot = batch ? items.filter((each) => batchOf(each)?.id === batch.id && batchable(lineOf(each))) : [];
              const lotKeys = lot.map(approvalRowKey);
              const lotPicked = lotKeys.length > 0 && lotKeys.every((each) => picked.has(each));
              return (
                <Fragment key={key}>
                  {starts ? (
                    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-kind-request/8 px-3 py-2" data-approval-batch={batch.id}>
                      <ListChecks aria-hidden className="size-4 shrink-0 text-kind-request" />
                      <span className="min-w-0 flex-1 text-sm font-medium">{item.kind === 'chat-request' && item.request.origin === 'esteira' ? t.esteira.request.lotTitle(lot.length) : item.kind === 'chat-request' && item.request.origin === 'reorganize' ? t.reorganize.lotTitle(lot.length) : item.kind === 'chat-request' && item.request.origin === 'real-time' ? t.realTime.lotTitle(batch.name, lot.length) : item.kind === 'chat-request' && (item.request.origin === 'card-drafts' || item.request.origin === 'card-story') ? t.cardsAhead.lotTitle(batch.name, lot.length) : t.habits.recipes.lotTitle(batch.name, lot.length)}</span>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-pressed={lotPicked}
                        disabled={lotKeys.length === 0}
                        onClick={() => {
                          for (const each of lotKeys) toggle(each, !lotPicked);
                        }}
                      >
                        {t.habits.recipes.selectLot}
                      </Button>
                    </li>
                  ) : null}
              <li className={cx('flex items-start gap-3 px-3 py-3', batch && 'border-l-2 border-l-kind-request/50')} data-approval={item.kind}>
                {batchable(line) ? (
                  <Checkbox className="mt-1" checked={picked.has(key)} onCheckedChange={(checked) => toggle(key, checked === true)} aria-label={k.selectOne(line.title)} />
                ) : (
                  <span aria-hidden className="w-4 shrink-0" />
                )}
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex flex-wrap items-baseline gap-x-2">
                    <span title={line.title} className="line-clamp-2 text-sm font-medium break-words">{line.title}</span>
                    <time dateTime={item.at} className="text-caption text-muted-foreground">
                      {timeAgo(item.at, now)}
                    </time>
                  </span>
                  {line.detail ? <span className="truncate text-caption text-muted-foreground">{line.detail}</span> : null}
                  <span className="sr-only">{k.whatHappens}:</span>
                  {line.effect.map((each) => (
                    <span key={each} className="flex items-start gap-1.5 text-caption text-foreground/80">
                      <ArrowRight aria-hidden className="mt-0.5 size-3 shrink-0 text-muted-foreground" />
                      {each}
                    </span>
                  ))}
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1.5 sm:flex-row sm:items-center">
                  {item.kind === 'chat-request' && item.request.kind === 'card-draft' ? (
                    <Button size="sm" variant="ghost" icon={<SquarePen aria-hidden className="size-3.5" />} aria-label={`${t.cardsAhead.draftOpen}: ${line.title}`} onClick={() => open({ kind: 'spoken-card', requestId: item.request.id })}>
                      {t.cardsAhead.draftOpen}
                    </Button>
                  ) : null}
                  <Button size="sm" variant="ghost" busy={busy === `reject:${key}`} aria-label={`${k.reject}: ${line.title}`} onClick={() => act(`reject:${key}`, () => reject([item]))}>
                    {k.reject}
                  </Button>
                  <Button
                    size="sm"
                    variant={line.opensDialog ? 'secondary' : 'primary'}
                    data-festive-burst={line.opensDialog ? undefined : true}
                    busy={busy === key}
                    aria-label={`${line.opensDialog ? line.action : k.approve}: ${line.title}`}
                    onClick={() => act(key, async () => (line.opensDialog ? void (await line.run()) : approve([item])))}
                  >
                    {line.opensDialog ? line.action : k.approve}
                  </Button>
                </span>
              </li>
                </Fragment>
              );
            })}
          </ul>
          <Pager label={k.tab} page={shown} onPage={setPage} />
        </>
      )}
      <TeamsApprovalsBox />
      <AloneList />
    </div>
  );
}

/** Se um tipo roda sozinho agora: o "fazer" do agente ou da variável, ou a liberação guardada. */
function useAloneNow(): (kind: AloneKind) => boolean {
  const { snapshot } = useApp();
  return (kind) => {
    const lever = leverOf(kind);
    if (lever.kind === 'agent') return autoModeOf(snapshot.settings, lever.agent) === 'fazer';
    if (lever.kind === 'variable') return variableValue(snapshot.variables, lever.name)?.trim().toLowerCase() === 'fazer';
    return mayActAlone(snapshot.settings, kind);
  };
}

/** "Deixar rodar sozinho": uma chave por tipo, todas desligadas de fábrica. */
function AloneList(): ReactNode {
  const { api, snapshot, notify } = useApp();
  const aloneNow = useAloneNow();
  const id = useId();
  const on = ALONE_KINDS.filter(aloneNow);

  async function set(kind: AloneKind, value: boolean): Promise<void> {
    const lever = leverOf(kind);
    if (lever.kind === 'agent') await api.saveSettings({ agents: { ...snapshot.settings.agents, [lever.agent]: value ? 'fazer' : 'propor' } });
    else if (lever.kind === 'variable') await api.setVariable(lever.name, value ? 'fazer' : 'propor');
    else {
      const kept = (snapshot.settings.alone ?? []).filter((each) => each !== kind);
      await api.saveSettings({ alone: value ? [...kept, kind] : kept });
    }
    notify(k.alone.saved(value));
  }

  return (
    <Disclosure
      className="border-t border-border pt-3"
      summary={
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-medium text-foreground">{k.alone.title}</span>
          <span className="text-caption">{k.alone.summary(on.length)}</span>
        </span>
      }
    >
      <p className="mb-2 text-caption text-muted-foreground">{k.alone.intro}</p>
      <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
        {ALONE_KINDS.map((kind) => (
          <li key={kind} className="flex items-center justify-between gap-3 py-1.5">
            <span id={`${id}-${kind}`} className="text-sm">
              {k.alone.kinds[kind]}
            </span>
            <Switch checked={aloneNow(kind)} onChange={(value) => void set(kind, value).catch(() => notify(t.control.approvals.failed))} labelledBy={`${id}-${kind}`} />
          </li>
        ))}
      </ul>
    </Disclosure>
  );
}

/**
 * Ideia 10: aprovar pelo Teams. O Maestro manda um resumo numerado numa conversa
 * escolhida (a conversa consigo mesmo por padrão) e lê "aprovar 1 3" de volta;
 * só com o Maestro aberto no computador.
 */
function TeamsApprovalsBox(): ReactNode {
  const { api, snapshot, notify } = useApp();
  const p = t.pilot.teams;
  const id = useId();
  const current = snapshot.settings.teamsApprovals;
  const teamsOn = snapshot.connections.some((connection) => connection.id === 'teams' && connection.status === 'connected');
  const [chats, setChats] = useState<Array<{ id: string; name: string }> | null>(null);
  const [busy, setBusy] = useState(false);

  async function load(): Promise<void> {
    if (chats || !teamsOn) return;
    try {
      setChats((await api.homologGroups()).map((group) => ({ id: group.id, name: group.name })));
    } catch {
      setChats([]);
    }
  }

  async function choose(chatId: string): Promise<void> {
    if (!chatId) {
      await api.setTeamsApprovals(null);
      return;
    }
    const name = chatId === SELF_CHAT_ID ? p.self : (chats?.find((chat) => chat.id === chatId)?.name ?? chatId);
    await api.setTeamsApprovals({ chatId, chatName: name });
  }

  async function sendNow(): Promise<void> {
    setBusy(true);
    try {
      const { sent } = await api.sendApprovalsNow();
      notify(sent ? p.sent : p.nothing);
    } catch {
      notify(t.control.approvals.failed);
    } finally {
      setBusy(false);
    }
  }

  const options = [{ id: SELF_CHAT_ID, name: p.self }, ...(chats ?? []).filter((chat) => chat.id !== SELF_CHAT_ID)];
  if (current && !options.some((each) => each.id === current.chatId)) options.push({ id: current.chatId, name: current.chatName });

  return (
    <Disclosure
      className="border-t border-border pt-3"
      summary={
        <span className="flex flex-wrap items-baseline gap-x-2" data-testid="teams-approvals">
          <span className="font-medium text-foreground">{p.title}</span>
          <span className="text-caption">{current ? p.on(current.chatName) : p.off}</span>
        </span>
      }
    >
      <p className="mb-2 text-caption text-muted-foreground">{teamsOn ? p.hint : p.needsTeams}</p>
      {teamsOn ? (
        <div className="flex flex-wrap items-end gap-2">
          <label htmlFor={`${id}-chat`} className="sr-only">
            {p.pick}
          </label>
          <Select id={`${id}-chat`} value={current?.chatId ?? ''} onFocus={() => void load()} onChange={(event) => void choose(event.target.value).catch(() => notify(t.control.approvals.failed))} wrapperClassName="min-w-56 flex-1">
            <option value="">{p.off}</option>
            {options.map((chat) => (
              <option key={chat.id} value={chat.id}>
                {chat.name}
              </option>
            ))}
          </Select>
          <Button size="sm" variant="secondary" disabled={!current} busy={busy} icon={<Send aria-hidden className="size-3.5" />} onClick={() => void sendNow()}>
            {p.sendNow}
          </Button>
        </div>
      ) : null}
    </Disclosure>
  );
}
