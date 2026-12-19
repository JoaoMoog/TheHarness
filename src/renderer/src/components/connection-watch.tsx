import { RefreshCw } from "lucide-react";
import { useId, useMemo, useState } from "react";
import type { ReactNode } from "react";
import {
  EXPIRING_TOKENS,
  connectionWatch,
  watchWarnings,
} from "@shared/domain/connections/watch";
import type { WatchItem, WatchLevel } from "@shared/domain/connections/watch";
import { timeAgo } from "@shared/presentation/format/dates";
import { watchText } from "@shared/presentation/format/watch";
import { Button, Disclosure, Panel, Pill, TextInput } from "@/components/kit";
import type { Tone } from "@/components/kit";
import { useApp } from "@/lib/app";
import { navigate } from "@/lib/router";
import { t } from "@/textos";

const TONE: Record<WatchLevel, Tone> = {
  down: "danger",
  soon: "warn",
  ok: "ok",
};

/** Quantos avisos aparecem antes do "Mostrar mais". */
const SHOWN = 5;

function goTo(item: WatchItem): void {
  if (item.kind === "token-expiry") {
    navigate({ screen: "settings", part: "advanced" });
    return;
  }
  if (!item.connectionId) return;
  // O Teams entra pelo cartão do Microsoft 365 (o login é um só).
  const card =
    document.getElementById(`connection-${item.connectionId}`) ??
    (item.connectionId === "teams" ? document.getElementById("connection-calendar") : null);
  card?.scrollIntoView({
    block: "start",
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : "smooth",
  });
  card
    ?.querySelector<HTMLElement>("button, input, a")
    ?.focus({ preventScroll: true });
}

/**
 * "Vencimentos e avisos", no alto de Conexões: o que pode parar antes de
 * parar. O login da AWS (12 horas), os tokens com a data que a pessoa disse,
 * a cota do Copilot e os agentes da pipeline. O que pede atenção vem primeiro
 * e também vai para o sino.
 */
export function ConnectionWatchPanel(): ReactNode {
  const { api, snapshot, now, notify } = useApp();
  const w = t.app.watch;
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const items = useMemo(
    () =>
      connectionWatch(
        {
          connections: snapshot.connections,
          variables: snapshot.variables,
          settings: snapshot.settings,
          ...(snapshot.connectionWatch
            ? { connectionWatch: snapshot.connectionWatch }
            : {}),
        },
        now,
      ),
    [
      snapshot.connections,
      snapshot.variables,
      snapshot.settings,
      snapshot.connectionWatch,
      now,
    ],
  );
  const warnings = watchWarnings(items);
  const down = warnings.filter((item) => item.level === "down").length;
  // 0.128.0: à vista só o que pede atenção; os em dia ficam atrás de "e N em dia".
  const calm = items.length - warnings.length;
  const shown = all ? items : warnings.length > 0 ? warnings : items.slice(0, SHOWN);
  const checkedAt = snapshot.connectionWatch?.checkedAt;

  async function checkNow(): Promise<void> {
    setBusy(true);
    try {
      await api.refreshConnectionWatch();
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel aria-labelledby="connection-watch-title">
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 px-5 pt-4">
        <div className="min-w-0 flex-1 basis-72">
          <h2
            id="connection-watch-title"
            className="flex flex-wrap items-center gap-2 font-sans text-[0.9375rem] font-semibold"
          >
            {w.title}
            {warnings.length > 0 ? (
              <Pill tone={down > 0 ? "danger" : "warn"}>
                {w.count(down, warnings.length - down)}
              </Pill>
            ) : null}
          </h2>
          <p className="mt-1 max-w-prose text-sm text-muted-foreground">
            {w.intro}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {checkedAt ? (
            <span className="text-caption text-muted-foreground">
              {w.checked(timeAgo(checkedAt, now))}
            </span>
          ) : null}
          <Button
            size="sm"
            icon={<RefreshCw aria-hidden className="size-4" />}
            busy={busy}
            onClick={() => void checkNow()}
          >
            {w.checkNow}
          </Button>
        </div>
      </header>

      {items.length === 0 ? (
        <p className="px-5 pt-3 text-sm text-muted-foreground">{w.allGood}</p>
      ) : (
        <ul className="mt-3 divide-y divide-border border-t border-border">
          {shown.map((item) => {
            const said = watchText(item, now);
            return (
              <li
                key={item.key}
                className="flex flex-wrap items-start gap-x-4 gap-y-2 px-5 py-3"
              >
                <div className="min-w-0 flex-1 basis-72">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    <Pill tone={TONE[item.level]}>{w.level[item.level]}</Pill>
                    <span className="min-w-0">{said.title}</span>
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {said.body}
                  </p>
                </div>
                {said.action &&
                (item.connectionId || item.kind === "token-expiry") ? (
                  <Button size="sm" onClick={() => goTo(item)}>
                    {said.action}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {items.length > shown.length || all ? (
        <div className="border-t border-border px-5 py-2">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setAll((value) => !value)}
            aria-expanded={all}
            data-watch-more
          >
            {all ? w.less : warnings.length > 0 ? w.calm(calm) : w.more(items.length - shown.length)}
          </Button>
        </div>
      ) : null}

      <TokenDates />
    </Panel>
  );
}

/** "Quando vence?" de cada token guardado: o app não lê essa data sozinho, então a pessoa diz. */
function TokenDates(): ReactNode {
  const { snapshot } = useApp();
  const w = t.app.watch;
  const tokens = EXPIRING_TOKENS.filter(({ variable }) =>
    snapshot.variables.some((each) => each.name === variable && each.set),
  );
  if (tokens.length === 0) return <div className="pb-4" />;
  return (
    <div className="border-t border-border px-5 py-3">
      <Disclosure summary={w.tokensTitle(tokens.length)}>
        <p className="mb-2 text-caption text-muted-foreground">
          {w.token.whenHint}
        </p>
        <ul className="flex flex-col gap-2">
          {tokens.map(({ variable }) => (
            <TokenDate key={variable} variable={variable} />
          ))}
        </ul>
      </Disclosure>
    </div>
  );
}

function TokenDate({ variable }: { variable: string }): ReactNode {
  const { api, snapshot, notify } = useApp();
  const w = t.app.watch;
  const id = useId();
  const day = snapshot.settings.tokenExpiry?.[variable] ?? "";
  const label = t.variables.label[variable] ?? variable;

  async function save(next: string | null): Promise<void> {
    try {
      await api.setTokenExpiry(variable, next);
      if (next) notify(w.token.saved(label));
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    }
  }

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <label htmlFor={id} className="min-w-0 flex-1 basis-56 text-sm">
        {label}
      </label>
      <TextInput
        id={id}
        type="date"
        value={day}
        aria-label={`${w.token.when} ${label}`}
        className="w-44"
        onChange={(event) => {
          const value = event.currentTarget.value;
          if (/^\d{4}-\d{2}-\d{2}$/.test(value)) void save(value);
        }}
      />
      {day ? (
        <Button size="sm" variant="ghost" onClick={() => void save(null)}>
          {w.token.clear}
        </Button>
      ) : null}
    </li>
  );
}
