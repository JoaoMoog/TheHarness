import { Download, Upload } from "lucide-react";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import type { SettingsImportPreview } from "@shared/contracts/api";
import { LOCAL_PARTS, TRANSFER_PARTS } from "@shared/domain/settings/transfer";
import type { TransferPartId } from "@shared/domain/settings/transfer";
import { timeAgo } from "@shared/presentation/format/dates";
import { Button, Modal, Panel } from "@/components/kit";
import { Checkbox } from "@/components/ui/checkbox";
import { useApp } from "@/lib/app";
import { downloadFile } from "@/lib/download";
import { hrefFor } from "@/lib/router";
import { currentRoomLayout, replaceRoomLayout } from "@/lib/room-layout";
import { currentHiddenFunctions, replaceHiddenFunctions } from "@/lib/functions";
import { readThemeChoice, storeThemeChoice } from "@/lib/theme";
import type { ThemeChoice } from "@/lib/theme";
import { t } from "@/textos";

type Preview = Extract<SettingsImportPreview, { ok: true }>;

const isTheme = (value: unknown): value is ThemeChoice =>
  value === "light" || value === "dark" || value === "system";

/**
 * "Compartilhar configuração", em Ajustes (0.121.0; antes "Levar para outro
 * computador"): exportar o jeito de trabalhar num arquivo .json, sem nenhum
 * segredo, escolhendo o que vai; e aplicar o arquivo que um colega mandou,
 * escolhendo o que entra. A Sala do meu jeito e o tema ficam nesta janela,
 * então é ela que os põe e tira.
 */
export function SettingsTransferPanel(): ReactNode {
  const x = t.app.transfer;
  const [exporting, setExporting] = useState(false);

  return (
    <Panel aria-labelledby="settings-transfer-title" className="max-w-3xl">
      <div className="flex flex-col gap-3 p-5">
        <h2
          id="settings-transfer-title"
          className="font-sans text-[0.9375rem] font-semibold"
        >
          {x.title}
        </h2>
        <p className="max-w-prose text-sm text-muted-foreground">{x.intro}</p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="primary"
            icon={<Download aria-hidden className="size-4" />}
            onClick={() => setExporting(true)}
          >
            {x.export}
          </Button>
          <ApplySettingsButton />
        </div>
      </div>
      {exporting ? <ChooseExport onClose={() => setExporting(false)} /> : null}
    </Panel>
  );
}

/** Escolher o que vai no arquivo e salvar em Downloads. */
function ChooseExport({ onClose }: { onClose: () => void }): ReactNode {
  const { api, notify } = useApp();
  const x = t.app.transfer;
  const [chosen, setChosen] = useState<Set<TransferPartId>>(
    () => new Set(TRANSFER_PARTS),
  );
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  async function exportNow(): Promise<void> {
    if (chosen.size === 0) {
      setProblem(x.nothingChosen);
      return;
    }
    setBusy(true);
    try {
      const { text, fileName, removed } = await api.exportSettings(
        {
          // As funções escondidas vão junto com a Sala: as duas dizem o que aparece na tela.
          room: { ...currentRoomLayout(), functions: currentHiddenFunctions() },
          theme: readThemeChoice(),
        },
        [...chosen],
      );
      downloadFile(fileName, [text], "application/json");
      notify(x.exported(removed));
      onClose();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={x.exportTitle}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button
            variant="primary"
            disabled={busy}
            icon={<Download aria-hidden className="size-4" />}
            onClick={() => void exportNow()}
          >
            {x.exportNow}
          </Button>
        </>
      }
    >
      <p className="text-sm text-muted-foreground">{x.exportHint}</p>
      <PartList
        parts={TRANSFER_PARTS.map((id) => ({ id, count: 0 }))}
        chosen={chosen}
        onChange={(next) => {
          setProblem("");
          setChosen(next);
        }}
      />
      <p className="mt-3 text-caption text-muted-foreground">
        {x.exportNoSecrets}
      </p>
      {problem ? (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {problem}
        </p>
      ) : null}
    </Modal>
  );
}

/**
 * "Aplicar configuração": escolhe o arquivo, mostra o que há nele e aplica o
 * que a pessoa marcar. Também nos Primeiros passos, para quem acabou de
 * instalar e recebeu o arquivo de um colega.
 */
export function ApplySettingsButton({
  variant = "secondary",
  size,
}: {
  variant?: "secondary" | "ghost";
  size?: "sm";
}): ReactNode {
  const { api, notify } = useApp();
  const x = t.app.transfer;
  const input = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{ text: string; data: Preview } | null>(
    null,
  );

  async function read(file: File): Promise<void> {
    setBusy(true);
    try {
      const text = await file.text();
      const data = await api.previewSettingsImport(text);
      if (!data.ok) notify(x.problem[data.problem]);
      else setPreview({ text, data });
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <>
      <Button
        variant={variant}
        {...(size ? { size } : {})}
        icon={<Upload aria-hidden className="size-4" />}
        disabled={busy}
        onClick={() => input.current?.click()}
      >
        {x.import}
      </Button>
      <input
        ref={input}
        type="file"
        accept="application/json,.json"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        data-testid="apply-settings-file"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          if (file) void read(file);
        }}
      />
      {preview ? (
        <ChooseParts
          text={preview.text}
          preview={preview.data}
          onClose={() => setPreview(null)}
        />
      ) : null}
    </>
  );
}

function PartList({
  parts,
  chosen,
  onChange,
}: {
  parts: ReadonlyArray<{ id: TransferPartId; count: number }>;
  chosen: ReadonlySet<TransferPartId>;
  onChange: (next: Set<TransferPartId>) => void;
}): ReactNode {
  const x = t.app.transfer;
  return (
    <ul className="mt-3 flex flex-col divide-y divide-border rounded-md border border-border">
      {parts.map((part, index) => (
        <li key={part.id}>
          <label className="flex cursor-pointer items-start gap-3 px-3.5 py-2.5 hover:bg-muted/50">
            <Checkbox
              checked={chosen.has(part.id)}
              onCheckedChange={(checked) => {
                const next = new Set(chosen);
                if (checked === true) next.add(part.id);
                else next.delete(part.id);
                onChange(next);
              }}
              className="mt-0.5"
              {...(index === 0 ? { "data-autofocus": true } : {})}
            />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="font-medium">{x.part[part.id].label}</span>
                {part.count > 0 ? (
                  <span className="text-caption tabular-nums text-muted-foreground">
                    {x.count(part.count)}
                  </span>
                ) : null}
              </span>
              <span className="text-caption text-muted-foreground">
                {x.part[part.id].hint}
              </span>
            </span>
          </label>
        </li>
      ))}
    </ul>
  );
}

function ChooseParts({
  text,
  preview,
  onClose,
}: {
  text: string;
  preview: Preview;
  onClose: () => void;
}): ReactNode {
  const { api, notify, now } = useApp();
  const x = t.app.transfer;
  const [chosen, setChosen] = useState<Set<TransferPartId>>(
    () => new Set(preview.parts.map((part) => part.id)),
  );
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  // Sistemas que ficaram esperando o Azure: a pessoa precisa saber o próximo passo.
  const [waiting, setWaiting] = useState<string[] | null>(null);

  async function apply(): Promise<void> {
    if (chosen.size === 0) {
      setProblem(x.nothingChosen);
      return;
    }
    setBusy(true);
    try {
      const parts = [...chosen];
      const result = await api.importSettings(
        text,
        parts.filter((id) => !LOCAL_PARTS.includes(id)),
      );
      // O que fica nesta janela, ela mesma põe.
      let local = 0;
      if (chosen.has("room") && preview.room !== undefined) {
        replaceRoomLayout(preview.room);
        if (typeof preview.room === "object" && preview.room !== null && "functions" in preview.room)
          replaceHiddenFunctions((preview.room as { functions?: unknown }).functions);
        local += 1;
      }
      if (chosen.has("theme") && isTheme(preview.theme)) {
        storeThemeChoice(preview.theme);
        local += 1;
      }
      const lines = [x.done(result.applied.length + local)];
      if (result.variables.skipped.length > 0)
        lines.push(x.variablesSkipped(result.variables.skipped.length));
      notify(lines.join(" "));
      if (result.systems.missing.length > 0) setWaiting(result.systems.missing);
      else onClose();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  if (waiting) {
    return (
      <Modal
        title={x.waitingTitle}
        onClose={onClose}
        footer={
          <>
            <Button onClick={onClose}>{x.close}</Button>
            <Button
              variant="primary"
              onClick={() => {
                window.location.hash = hrefFor({ screen: "connections" });
                onClose();
              }}
            >
              {x.goConnections}
            </Button>
          </>
        }
      >
        <p className="text-sm" data-testid="settings-waiting">
          {x.waiting(waiting.join(", "))}
        </p>
      </Modal>
    );
  }

  return (
    <Modal
      title={x.chooseTitle}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button
            variant="primary"
            disabled={busy}
            onClick={() => void apply()}
          >
            {x.apply}
          </Button>
        </>
      }
    >
      <p className="text-sm text-muted-foreground">
        {x.from(
          preview.appVersion,
          preview.exportedAt ? timeAgo(preview.exportedAt, now) : "",
        )}{" "}
        {x.chooseHint}
      </p>
      <PartList
        parts={preview.parts}
        chosen={chosen}
        onChange={(next) => {
          setProblem("");
          setChosen(next);
        }}
      />
      {problem ? (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {problem}
        </p>
      ) : null}
    </Modal>
  );
}
