import { Download, Upload } from "lucide-react";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import type { SettingsImportPreview } from "@shared/contracts/api";
import { LOCAL_PARTS } from "@shared/domain/settings/transfer";
import type { TransferPartId } from "@shared/domain/settings/transfer";
import { timeAgo } from "@shared/presentation/format/dates";
import { Button, Modal, Panel } from "@/components/kit";
import { Checkbox } from "@/components/ui/checkbox";
import { useApp } from "@/lib/app";
import { downloadFile } from "@/lib/download";
import { currentRoomLayout, replaceRoomLayout } from "@/lib/room-layout";
import { currentHiddenFunctions, replaceHiddenFunctions } from "@/lib/functions";
import { readThemeChoice, storeThemeChoice } from "@/lib/theme";
import type { ThemeChoice } from "@/lib/theme";
import { t } from "@/textos";

type Preview = Extract<SettingsImportPreview, { ok: true }>;

const isTheme = (value: unknown): value is ThemeChoice =>
  value === "light" || value === "dark" || value === "system";

/**
 * "Levar para outro computador", em Ajustes: exportar o jeito de trabalhar num
 * arquivo .json (sem nenhum segredo) e importar de um arquivo, escolhendo as
 * partes. A Sala do meu jeito e o tema ficam nesta janela, então é ela que os
 * põe e tira.
 */
export function SettingsTransferPanel(): ReactNode {
  const { api, notify } = useApp();
  const x = t.app.transfer;
  const input = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState<"export" | "import" | null>(null);
  const [preview, setPreview] = useState<{
    text: string;
    data: Preview;
  } | null>(null);

  async function exportNow(): Promise<void> {
    setBusy("export");
    try {
      const { text, fileName, removed } = await api.exportSettings({
        // As funções escondidas vão junto com a Sala: as duas dizem o que aparece na tela.
        room: { ...currentRoomLayout(), functions: currentHiddenFunctions() },
        theme: readThemeChoice(),
      });
      downloadFile(fileName, [text], "application/json");
      notify(x.exported(removed));
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  }

  async function read(file: File): Promise<void> {
    setBusy("import");
    try {
      const text = await file.text();
      const data = await api.previewSettingsImport(text);
      if (!data.ok) notify(x.problem[data.problem]);
      else setPreview({ text, data });
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
      if (input.current) input.current.value = "";
    }
  }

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
            disabled={busy !== null}
            onClick={() => void exportNow()}
          >
            {x.export}
          </Button>
          <Button
            icon={<Upload aria-hidden className="size-4" />}
            disabled={busy !== null}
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
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              if (file) void read(file);
            }}
          />
        </div>
      </div>
      {preview ? (
        <ChooseParts
          text={preview.text}
          preview={preview.data}
          onClose={() => setPreview(null)}
        />
      ) : null}
    </Panel>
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

  function toggle(id: TransferPartId, on: boolean): void {
    setProblem("");
    setChosen((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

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
      if (result.systems.missing.length > 0)
        lines.push(x.systemsMissing(result.systems.missing.join(", ")));
      if (result.variables.skipped.length > 0)
        lines.push(x.variablesSkipped(result.variables.skipped.length));
      notify(lines.join(" "));
      onClose();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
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
      <ul className="mt-3 flex flex-col divide-y divide-border rounded-md border border-border">
        {preview.parts.map((part) => (
          <li key={part.id}>
            <label className="flex cursor-pointer items-start gap-3 px-3.5 py-2.5 hover:bg-muted/50">
              <Checkbox
                checked={chosen.has(part.id)}
                onCheckedChange={(checked) => toggle(part.id, checked === true)}
                className="mt-0.5"
                {...(part.id === preview.parts[0]?.id
                  ? { "data-autofocus": true }
                  : {})}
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
      {problem ? (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {problem}
        </p>
      ) : null}
    </Modal>
  );
}
