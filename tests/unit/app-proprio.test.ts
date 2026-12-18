import { describe, expect, it } from "vitest";
import { buildSampleSnapshot } from "../../src/shared/adapters/sample/snapshot";
import {
  applySettingsBundle,
  exportSettings,
  readSettingsBundle,
} from "../../src/shared/application/app/settings-transfer";
import {
  compareVersions,
  updateFeedOf,
  updateProblemOf,
} from "../../src/shared/domain/app/update";
import {
  connectionWatch,
  poolProjects,
  watchWarnings,
} from "../../src/shared/domain/connections/watch";
import { watchText } from "../../src/shared/presentation/format/watch";
import type { Connection } from "../../src/shared/domain/connections/model";

const NOW = new Date("2026-12-12T12:00:00Z");

describe("levar os ajustes para outro computador", () => {
  it("exporta sem nenhum segredo e lê de volta", () => {
    const snapshot = buildSampleSnapshot(NOW);
    const secretish = {
      ...snapshot,
      settings: {
        ...snapshot.settings,
        checkinTime: "AKIAABCDEFGHIJKLMNOP" as unknown as string,
      },
    };
    const { text } = exportSettings(
      secretish,
      { room: { mode: "full" }, theme: "light" },
      { appVersion: "0.21.0", now: NOW.toISOString() },
    );
    expect(text).not.toMatch(/AKIA[A-Z0-9]{16}/);
    for (const secret of snapshot.variables.filter(
      (variable) => variable.set && variable.value === undefined,
    ))
      expect(text).not.toContain(`${secret.name}=`);
    const read = readSettingsBundle(text);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.bundle.appVersion).toBe("0.21.0");
    expect(read.parts.map((part) => part.id)).toEqual(
      expect.arrayContaining([
        "general",
        "agents",
        "repositories",
        "room",
        "theme",
      ]),
    );
  });

  it("diz o que há de errado num arquivo que não serve", () => {
    expect(readSettingsBundle("nada disso")).toEqual({
      ok: false,
      problem: "not-json",
    });
    expect(readSettingsBundle('{"outro": 1}')).toEqual({
      ok: false,
      problem: "not-maestro",
    });
    expect(readSettingsBundle('{"maestro-ajustes": 99, "parts": {}}')).toEqual({
      ok: false,
      problem: "newer-format",
    });
  });

  it("aplica só as partes escolhidas e mantém a pasta das tarefas daqui", () => {
    const here = buildSampleSnapshot(NOW);
    const other = {
      ...here,
      settings: {
        ...here.settings,
        maxTasksInProgress: 7,
        tasksFolder: "C:/outro",
      },
    };
    const { text } = exportSettings(
      other,
      {},
      { appVersion: "0.21.0", now: NOW.toISOString() },
    );
    const read = readSettingsBundle(text);
    if (!read.ok) throw new Error("não leu");
    const nothing = applySettingsBundle(here, read.bundle, ["agents"]);
    expect(nothing.snapshot.settings.maxTasksInProgress).toBe(
      here.settings.maxTasksInProgress,
    );
    const general = applySettingsBundle(here, read.bundle, ["general"]);
    expect(general.snapshot.settings.maxTasksInProgress).toBe(7);
    expect(general.snapshot.settings.tasksFolder).toBe(
      here.settings.tasksFolder,
    );
    expect(general.result.applied).toEqual(["general"]);
  });
});

describe("avisos antes de a conexão cair", () => {
  const connection = (patch: Partial<Connection>): Connection =>
    ({ id: "bedrock", status: "connected", ...patch }) as Connection;

  it("avisa o login da AWS perto das 12 horas", () => {
    const signedInAt = new Date(NOW.getTime() - 11 * 3_600_000).toISOString();
    const items = connectionWatch(
      {
        connections: [
          connection({
            method: "aws-console",
            signedInAt,
          } as Partial<Connection>),
        ],
        variables: [],
        settings: {},
      },
      NOW,
    );
    expect(items[0]).toMatchObject({ kind: "aws-session", level: "soon" });
  });

  it("avisa token perto de vencer só se estiver guardado", () => {
    const settings = { tokenExpiry: { AZURE_DEVOPS_PAT: "2026-12-15" } };
    expect(
      connectionWatch({ connections: [], variables: [], settings }, NOW),
    ).toEqual([]);
    const items = connectionWatch(
      {
        connections: [],
        variables: [{ name: "AZURE_DEVOPS_PAT", set: true }],
        settings,
      },
      NOW,
    );
    expect(items[0]).toMatchObject({ kind: "token-expiry", level: "soon" });
  });

  it("avisa cota do Copilot baixa e pool sem agente", () => {
    const items = connectionWatch(
      {
        connections: [
          connection({ id: "copilot" }),
          connection({ id: "azure" }),
        ],
        variables: [],
        settings: {},
        connectionWatch: {
          checkedAt: NOW.toISOString(),
          copilotQuota: {
            remainingPercent: 12,
            unlimited: false,
            overageAllowed: false,
          },
          pools: [
            { name: "win", online: 0, offline: 2 },
            { name: "linux", online: 2, offline: 0 },
          ],
        },
      } as Parameters<typeof connectionWatch>[0],
      NOW,
    );
    expect(watchWarnings(items).map((item) => item.kind)).toEqual([
      "pool-offline",
      "copilot-quota",
    ]);
    expect(items.some((item) => item.kind === "pool-ok")).toBe(true);
  });

  it("vários pools sem agente viram um aviso só (0.65.0)", () => {
    const items = connectionWatch(
      {
        connections: [connection({ id: "azure" })],
        variables: [],
        settings: {},
        connectionWatch: {
          checkedAt: NOW.toISOString(),
          pools: [
            { name: "Default", online: 0, offline: 1 },
            { name: "Liquidacao", online: 0, offline: 3 },
            { name: "linux", online: 1, offline: 1 },
          ],
        },
      } as Parameters<typeof connectionWatch>[0],
      NOW,
    );
    const offline = watchWarnings(items).filter((item) => item.kind === "pool-offline");
    expect(offline).toHaveLength(1);
    expect(offline[0]).toMatchObject({ subject: "Default, Liquidacao", total: 4, pools: 2, level: "down" });
    expect(watchWarnings(items).some((item) => item.kind === "pool-partial")).toBe(true);
  });

  it("pool desligado sem pipeline esperando não vira aviso (0.72.0)", () => {
    const items = connectionWatch(
      {
        connections: [connection({ id: "azure" })],
        variables: [],
        settings: {},
        connectionWatch: {
          checkedAt: NOW.toISOString(),
          pools: [
            { name: "Liquidacao", online: 0, offline: 3, waiting: 0 },
            { name: "Default", online: 0, offline: 1, waiting: 0 },
            { name: "Pagamentos", online: 0, offline: 2, waiting: 2 },
            { name: "linux", online: 1, offline: 1, waiting: 0 },
          ],
        },
      } as Parameters<typeof connectionWatch>[0],
      NOW,
    );
    const warnings = watchWarnings(items);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({ kind: "pool-offline", subject: "Pagamentos", waiting: 2, level: "down" });
    expect(items.find((item) => item.kind === "pool-idle")).toMatchObject({ subject: "Default, Liquidacao", total: 4, pools: 2, level: "ok" });
    expect(items.find((item) => item.kind === "pool-partial")).toMatchObject({ level: "ok" });
    expect(watchText(warnings[0]!, NOW).body).toContain("2 jobs esperam na fila");
  });

  it("vigia só os pools dos projetos escolhidos, sem o projeto dos cards (0.72.0)", () => {
    const system = (code: string, pipelines: string) => ({ code: { azureProject: code }, pipelines: { azureProject: pipelines } });
    expect(
      poolProjects({
        systems: [system("Pagamentos", "Pagamentos"), system("Liquidacao", "Infra"), system("Gestão de Demandas", "Gestão de Demandas")],
        settings: { cardsProject: "Gestão de Demandas" },
      }),
    ).toEqual(["Infra", "Liquidacao", "Pagamentos"]);
  });
});

describe("atualização do app", () => {
  it("lê de onde vêm as versões", () => {
    // Não há origem embutida: sem ATUALIZACOES, o app não procura.
    expect(updateFeedOf(undefined)).toBeNull();
    expect(updateFeedOf("  ")).toBeNull();
    expect(updateFeedOf("github:empresa/maestro")).toEqual({
      kind: "github",
      owner: "empresa",
      repo: "maestro",
    });
    expect(updateFeedOf("https://versoes.empresa.com/maestro/")).toEqual({
      kind: "url",
      url: "https://versoes.empresa.com/maestro",
    });
    expect(updateFeedOf("http://exemplo.com")).toBeNull();
    expect(updateFeedOf("https://user:senha@x.com")).toBeNull();
  });

  it("compara versões e entende os erros", () => {
    expect(compareVersions("0.21.0", "0.20.9")).toBeGreaterThan(0);
    expect(compareVersions("v1.0.0", "1.0.0")).toBe(0);
    expect(updateProblemOf("getaddrinfo ENOTFOUND github.com")).toBe("offline");
    expect(updateProblemOf("HttpError: 404 Not Found")).toBe("not-found");
    expect(updateProblemOf("401 Bad credentials")).toBe("auth");
  });
});
