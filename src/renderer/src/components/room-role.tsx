import { Download } from 'lucide-react';
import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { ROOM_ROLES, layoutForRole, matchesRole } from '@shared/domain/control/roles';
import type { RoomRole } from '@shared/domain/control/roles';
import { toLocalDateString } from '@shared/kernel/time';
import { Button, Panel, Segmented, cx } from '@/components/kit';
import { useApp } from '@/lib/app';
import { downloadFile } from '@/lib/download';
import { useRoomLayout } from '@/lib/room-layout';
import { readThemeChoice } from '@/lib/theme';
import { t } from '@/textos';

const r = t.roles;

/**
 * Os quatro papéis em cartões para escolher: Dev, QA, PO e Líder. Escolher
 * monta a Sala do papel na hora; o cartão em uso fica marcado.
 */
export function RolePicker({ name = 'room-role', quietTitle = false }: { name?: string; quietTitle?: boolean }): ReactNode {
  const { notify } = useApp();
  const [layout, change] = useRoomLayout();
  const legendId = useId();
  const active = layout.role;
  const adjusted = active ? !matchesRole(layout) : false;

  return (
    <fieldset className="flex min-w-0 flex-col gap-2" aria-describedby={`${legendId}-hint`}>
      <legend className={quietTitle ? 'sr-only' : 'mb-1 text-sm font-semibold'}>{r.title}</legend>
      <p id={`${legendId}-hint`} className="text-caption text-muted-foreground">
        {active ? r.current(active, adjusted) : r.intro}
      </p>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {ROOM_ROLES.map((role) => (
          <label
            key={role}
            className={cx(
              'flex cursor-pointer flex-col gap-1 rounded-md border p-3 text-sm',
              'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring',
              active === role ? 'border-primary bg-accent' : 'border-border hover:border-border-strong',
            )}
          >
            <span className="flex items-center gap-2 font-medium">
              <input
                type="radio"
                name={name}
                value={role}
                checked={active === role}
                onChange={() => {
                  // O papel muda os blocos; a Sala calma e a que acompanha o dia continuam como a pessoa deixou.
                  change((current) => ({ ...layoutForRole(role), ...(current.quiet === false ? { quiet: false as const } : {}), ...(current.followDay === false ? { followDay: false as const } : {}) }));
                  notify(r.applied(role));
                }}
                className="size-4 accent-primary"
              />
              {r.name[role]}
            </span>
            <span className="text-caption text-muted-foreground">{r.hint[role]}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * "Kit para o time", em Ajustes: o arquivo de levar os ajustes, mas com a
 * Sala do papel de quem vai usar no lugar da Sala de quem exporta. Nenhum
 * segredo vai junto (é a mesma exportação de "Levar para outro computador").
 */
export function TeamKitPanel(): ReactNode {
  const { api, now, notify } = useApp();
  const [role, setRole] = useState<RoomRole>('qa');
  const [busy, setBusy] = useState(false);
  const titleId = 'team-kit-title';

  async function download(): Promise<void> {
    setBusy(true);
    try {
      const { text, removed } = await api.exportSettings({ room: layoutForRole(role), theme: readThemeChoice() });
      downloadFile(r.kit.fileName(role, toLocalDateString(now)), [text], 'application/json');
      notify(r.kit.done(role, removed));
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel aria-labelledby={titleId} className="max-w-3xl">
      <div className="flex flex-col gap-3 p-5">
        <h2 id={titleId} className="font-sans text-[0.9375rem] font-semibold">
          {r.kit.title}
        </h2>
        <p className="max-w-prose text-sm text-muted-foreground">{r.kit.intro}</p>
        <div className="flex flex-col gap-2">
          <span aria-hidden className="text-sm font-medium">{r.kit.role}</span>
          <div className="self-start">
            <Segmented label={r.kit.role} value={role} options={ROOM_ROLES.map((each) => ({ value: each, label: r.name[each] }))} onChange={setRole} />
          </div>
          <p className="text-caption text-muted-foreground">{r.hint[role]}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" icon={<Download aria-hidden className="size-4" />} busy={busy} onClick={() => void download()}>
            {r.kit.download}
          </Button>
        </div>
        <p className="max-w-prose text-caption text-muted-foreground">{r.kit.how}</p>
      </div>
    </Panel>
  );
}

/** "Sala por papel", em Ajustes: os mesmos cartões da janela "Sala do meu jeito". */
export function RoomRolePanel(): ReactNode {
  return (
    <Panel aria-labelledby="room-role-title" className="max-w-3xl">
      <div className="flex flex-col gap-3 p-5">
        <h2 id="room-role-title" className="font-sans text-[0.9375rem] font-semibold">
          {r.panelTitle}
        </h2>
        <RolePicker name="room-role-settings" quietTitle />
      </div>
    </Panel>
  );
}
