import {
  BookOpen,
  Download,
  RefreshCw,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import type { AppUpdateState } from "@shared/domain/app/update";
import { timeAgo } from "@shared/presentation/format/dates";
import { Button, Panel, ToneIcon, Switch } from "@/components/kit";
import type { Tone } from "@/components/kit";
import { Progress } from "@/components/ui/progress";
import { Tooltip } from "@/components/ui/tooltip";
import { useApp } from "@/lib/app";
import { navigate } from "@/lib/router";
import { t } from "@/textos";

/** O tom e a frase de cada estado da atualização. */
function said(
  state: AppUpdateState | undefined,
  now: Date,
): { tone: Tone; text: string } {
  const u = t.app.update;
  const checked = state?.checkedAt
    ? u.checked(timeAgo(state.checkedAt, now))
    : "";
  switch (state?.status ?? "unsupported") {
    case "checking":
      return { tone: "info", text: u.checking };
    case "current":
      return {
        tone: "ok",
        text: `${u.current}${checked ? ` ${checked}.` : ""}`,
      };
    case "downloading":
      return {
        tone: "info",
        text: u.downloading(state?.version ?? "", state?.percent ?? 0),
      };
    case "ready":
      return { tone: "ok", text: u.ready(state?.version ?? "") };
    case "failed":
      return { tone: "warn", text: u.problem[state?.problem ?? "unexpected"] };
    case "idle":
      return { tone: "neutral", text: u.idle };
    case "unsupported":
      return { tone: "neutral", text: u.unsupported };
  }
}

/**
 * "Versão e atualizações", em Ajustes: a versão de agora, se há uma nova (e
 * quanto já baixou), "Procurar agora", "Reiniciar e atualizar" e a chave da
 * procura sozinha. As Novidades e o glossário ficam aqui também.
 */
export function AppUpdatePanel(): ReactNode {
  const { api, snapshot, open, now, notify } = useApp();
  const u = t.app.update;
  const state = snapshot.appUpdate;
  const autoId = useId();
  const [busy, setBusy] = useState<"check" | "install" | null>(null);
  const { tone, text } = said(state, now);
  const supported = state !== undefined && state.status !== "unsupported";

  async function run(
    kind: "check" | "install",
    work: () => Promise<void>,
  ): Promise<void> {
    setBusy(kind);
    try {
      await work();
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Panel
      aria-labelledby="app-update-title"
      className="max-w-3xl divide-y divide-border"
    >
      <div className="flex flex-col gap-3 p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2
            id="app-update-title"
            className="font-heading text-base font-semibold"
          >
            {u.title}
          </h2>
          <span className="text-sm text-muted-foreground">
            {t.appName} · {t.settings.version(__APP_VERSION__)}
          </span>
        </div>
        <p className="flex items-start gap-2" aria-live="polite">
          <ToneIcon tone={tone} className="mt-0.5" />
          <span>{text}</span>
        </p>
        {state?.status === "downloading" ? (
          <Progress
            value={state.percent ?? 0}
            aria-label={u.progressLabel}
            className="h-2"
          />
        ) : null}
        {state?.status === "failed" ? (
          <p className="text-caption text-muted-foreground">
            {u.problemHint[state.problem ?? "unexpected"]}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {state?.status === "ready" ? (
            <Button
              variant="primary"
              busy={busy === "install"}
              icon={<RotateCcw aria-hidden className="size-4" />}
              onClick={() => void run("install", () => api.installUpdate())}
            >
              {u.install}
            </Button>
          ) : null}
          {supported ? (
            <Button
              busy={busy === "check" || state?.status === "checking"}
              disabled={
                state?.status === "downloading" || state?.status === "ready"
              }
              icon={<RefreshCw aria-hidden className="size-4" />}
              onClick={() => void run("check", () => api.checkForUpdates())}
            >
              {u.checkNow}
            </Button>
          ) : null}
          <Button
            icon={<Sparkles aria-hidden className="size-4" />}
            onClick={() => open({ kind: "whats-new", all: true })}
          >
            {t.whatsNew.replay}
          </Button>
          <Button
            icon={<BookOpen aria-hidden className="size-4" />}
            onClick={() => open({ kind: "glossary" })}
          >
            {t.help.openGlossary}
          </Button>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3 px-5 py-4">
        <div className="min-w-0 flex-1 basis-64">
          <h3 id={autoId} className="font-sans text-[0.9375rem] font-semibold">
            {u.auto}
          </h3>
          <p className="text-sm text-muted-foreground">{u.autoHint}</p>
        </div>
        <Switch
          checked={snapshot.settings.autoUpdate !== false}
          onChange={(autoUpdate) => void api.saveSettings({ autoUpdate })}
          labelledBy={autoId}
        />
      </div>
      <p className="px-5 py-3 text-caption text-muted-foreground">
        {snapshot.isSampleData ? t.settings.prototype : t.local.about}
      </p>
    </Panel>
  );
}

/** No alto, quando a versão nova já está baixada: um clique leva a "Reiniciar e atualizar". */
export function UpdateReadyButton(): ReactNode {
  const { snapshot } = useApp();
  const state = snapshot.appUpdate;
  if (state?.status !== "ready") return null;
  const label = t.app.update.readyShort(state.version ?? "");
  return (
    <Tooltip label={label}>
      <Button
        size="sm"
        aria-label={label}
        icon={<Download aria-hidden className="size-4" />}
        onClick={() => {
          navigate({ screen: "settings" });
          // A parte das atualizações fica no fim de Ajustes: a tela rola até ela.
          window.setTimeout(
            () =>
              document
                .getElementById("app-update-title")
                ?.scrollIntoView({ block: "start" }),
            50,
          );
        }}
      >
        <span className="hidden lg:inline">{t.app.update.readyButton}</span>
      </Button>
    </Tooltip>
  );
}
