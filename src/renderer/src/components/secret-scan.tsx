import { KeyRound, RotateCw, ShieldCheck, X } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import type { Task } from "@shared/domain/model";
import { IGNORE_MARK } from "@shared/domain/review/secret-scan";
import { timeAgo } from "@shared/presentation/format/dates";
import { Button, Code, Panel, Pill, ToneIcon, cx } from "@/components/kit";
import { useApp } from "@/lib/app";
import { t } from "@/textos";

/** Quantos achados aparecem antes do "Mais N": a lista não toma a tela. */
const SHOWN = 4;

/**
 * Segredo barrado antes do PR, na tarefa: o que parece senha ou chave no que
 * ia sair, arquivo e linha, sem o valor. "Tentar de novo" repete o envio que
 * parou (o pull request ou "Enviar"); "É falso alarme" libera esses valores
 * nesta tarefa.
 */
export function SecretScanPanel({ task }: { task: Task }): ReactNode {
  const { api, notify, now } = useApp();
  const s = t.app.secrets;
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState<"retry" | "allow" | null>(null);
  const scan = task.secretScan;
  if (!scan || scan.findings.length === 0) return null;
  const shown = all ? scan.findings : scan.findings.slice(0, SHOWN);
  const where = s.where[scan.where];
  const tone = scan.blocked ? "danger" : "warn";

  async function run(
    kind: "retry" | "allow",
    work: () => Promise<unknown>,
  ): Promise<void> {
    setBusy(kind);
    try {
      await work();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      notify(
        message.includes("secrets-found")
          ? s.sendBlocked(scan!.findings.length)
          : message,
      );
    } finally {
      setBusy(null);
    }
  }

  const retry =
    scan.where === "pr" && scan.environment
      ? () => api.promote({ taskId: task.id, environment: scan.environment! })
      : scan.where === "send"
        ? () => api.sendTaskChanges(task.id)
        : undefined;

  return (
    <Panel
      aria-labelledby="secret-scan-title"
      className={cx(
        "border-l-4",
        scan.blocked ? "border-l-destructive" : "border-l-warning",
      )}
    >
      <header className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4">
        <h2
          id="secret-scan-title"
          className="flex items-center gap-2 font-heading text-base font-semibold"
        >
          <KeyRound
            aria-hidden
            className={cx(
              "size-4",
              scan.blocked ? "text-destructive" : "text-warning",
            )}
          />
          {s.title}
        </h2>
        <span className="flex items-center gap-2 text-caption text-muted-foreground">
          <Pill tone={tone}>{where}</Pill>
          {timeAgo(scan.at, now)}
        </span>
      </header>
      <div className="flex flex-col gap-3 px-5 pt-2 pb-4">
        <p className="flex items-start gap-2">
          <ToneIcon tone={tone} className="mt-0.5" />
          <span>
            {scan.blocked
              ? s.blockedLead(scan.findings.length)
              : s.warnedLead(scan.findings.length)}
          </span>
        </p>
        <ul
          aria-label={s.title}
          className="flex flex-col divide-y divide-border rounded-md border border-border"
        >
          {shown.map((finding) => (
            <li
              key={`${finding.repository}:${finding.file}:${finding.line}:${finding.fingerprint}`}
              className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-3 py-2"
            >
              <span className="min-w-0">
                <span className="font-medium">{s.kind[finding.kind]}</span>
                <span className="block text-caption text-muted-foreground">
                  {finding.repository} ·{" "}
                  <Code>{s.at(finding.file, finding.line)}</Code>
                </span>
              </span>
              <Code className="text-muted-foreground">{finding.preview}</Code>
            </li>
          ))}
        </ul>
        {scan.findings.length > SHOWN ? (
          <button
            type="button"
            className="self-start text-sm font-medium text-primary hover:underline"
            aria-expanded={all}
            onClick={() => setAll(!all)}
          >
            {all ? s.less : s.more(scan.findings.length - SHOWN)}
          </button>
        ) : null}
        <p className="text-sm text-muted-foreground">{s.howToFix}</p>
        <p className="text-caption text-muted-foreground">
          {s.ignoreHint(IGNORE_MARK)}
        </p>
        <div className="flex flex-wrap gap-2">
          {retry ? (
            // O botão principal da tarefa é o do próximo passo; aqui, o contorno vermelho já chama a atenção.
            <Button
              variant="secondary"
              busy={busy === "retry"}
              disabled={busy !== null}
              icon={<RotateCw aria-hidden className="size-4" />}
              onClick={() => void run("retry", retry)}
            >
              {s.retry}
            </Button>
          ) : null}
          <Button
            busy={busy === "allow"}
            disabled={busy !== null}
            icon={<ShieldCheck aria-hidden className="size-4" />}
            title={s.allowHint}
            onClick={() =>
              void run("allow", async () => {
                const count = scan.findings.length;
                await api.allowSecretFindings(task.id);
                notify(s.allowed(count));
              })
            }
          >
            {s.allow}
          </Button>
          {!scan.blocked ? (
            <Button
              variant="ghost"
              disabled={busy !== null}
              icon={<X aria-hidden className="size-4" />}
              onClick={() =>
                void run("allow", () => api.dismissSecretScan(task.id))
              }
            >
              {s.dismiss}
            </Button>
          ) : null}
        </div>
      </div>
    </Panel>
  );
}
