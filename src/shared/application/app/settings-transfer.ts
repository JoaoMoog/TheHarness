import type { Snapshot } from '../../contracts/api';
import { cleanTestCommand } from '../../domain/quality/test-command';
import type { Settings } from '../../domain/model';
import { exportVariables, importVariables } from '../../domain/connections/variables';
import { findSecretsInLine } from '../../domain/review/secret-scan';
import { readSettings } from '../persisted';
import { LOCAL_PARTS, TRANSFER_PARTS } from '../../domain/settings/transfer';
import type { LocalSettings, TransferPartId, TransferPartSummary, TransferProblem, TransferResult } from '../../domain/settings/transfer';

/**
 * Levar os ajustes para outro computador: um arquivo .json com o jeito de
 * trabalhar da pessoa (agentes, fluxos, a Sala do meu jeito, congelamentos,
 * repositórios escolhidos, horários), para importar num computador novo ou
 * passar a um colega.
 *
 * Nunca leva segredos: os tokens e as senhas ficam no cofre deste computador
 * e não passam por aqui; as variáveis vão pela mesma lista de "o que pode
 * sair" da configuração copiada; e todo texto passa pela procura de segredos
 * antes de sair (um token colado no "deve fazer" de um agente vira [segredo]).
 * Nada de tarefas, cards, histórico ou Cérebro: só ajustes.
 */

export const TRANSFER_FORMAT = 1;
const MARK = 'maestro-ajustes';


/** Os ajustes gerais que fazem sentido em outro computador. A pasta das tarefas e o "iniciar com o Windows" são deste. */
const GENERAL_KEYS = [
  'captureShortcut',
  'pauseShortcut',
  'maxTasksInProgress',
  'automatic',
  'followBranch',
  'cardNotes',
  'sound',
  'workday',
  'learnAlone',
  'learnFromMessages',
  'conversation',
  'dayLog',
  'mutedAlerts',
  'askFlowOnFocus',
  'magnifierShortcut',
  'morningVoice',
  'recipes',
  'recipeNever',
] as const satisfies ReadonlyArray<keyof Settings>;
const AGENT_KEYS = ['agents', 'agentGuides', 'agentModels', 'agentLevels', 'agentHelper', 'agentMemory'] as const satisfies ReadonlyArray<keyof Settings>;
const FREEZE_KEYS = ['releaseFreeze', 'releaseScheduler'] as const satisfies ReadonlyArray<keyof Settings>;

/** Um sistema, pelo nome e pelos projetos do Azure: os ids mudam de um computador para outro. */
export interface TransferSystem {
  name: string;
  codeProject: string;
  cardsProject: string;
  board: string;
  pipelinesProject: string;
  aiAllowed: boolean;
  /** Os repositórios escolhidos, pelo nome, com as branches de cada ambiente. */
  repositories: Array<{ name: string; baseBranch: string; environmentBranches: Record<string, string>; testCommand?: string }>;
}

export interface SettingsBundle {
  [MARK]: typeof TRANSFER_FORMAT;
  appVersion: string;
  exportedAt: string;
  parts: Partial<{
    general: Partial<Settings>;
    agents: Partial<Settings>;
    flows: Settings['agentFlows'];
    room: unknown;
    freeze: Partial<Settings>;
    repositories: TransferSystem[];
    variables: string;
    theme: string;
  }>;
}


const pick = <K extends keyof Settings>(settings: Settings, keys: readonly K[]): Partial<Settings> => {
  const out: Partial<Settings> = {};
  for (const key of keys) if (settings[key] !== undefined) out[key] = settings[key];
  return out;
};

/** Troca, em todo texto, o que parece segredo por [segredo]; conta quantos foram tirados. */
function scrub<T>(value: T, removed: { count: number }): T {
  if (typeof value === 'string') {
    let out: string = value;
    for (const found of findSecretsInLine(value)) {
      removed.count += 1;
      out = out.split(found.value).join('[segredo]');
    }
    return out as T;
  }
  if (Array.isArray(value)) return value.map((each) => scrub(each, removed)) as T;
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, scrub(each, removed)])) as T;
  return value;
}

/** Os sistemas e os repositórios escolhidos, pelo nome. */
function systemsOf(snapshot: Pick<Snapshot, 'systems' | 'repositories'>): TransferSystem[] {
  return snapshot.systems.map((system) => ({
    name: system.name,
    codeProject: system.code.azureProject,
    cardsProject: system.cards.azureProject,
    board: system.cards.board,
    pipelinesProject: system.pipelines.azureProject,
    aiAllowed: system.aiAllowed,
    repositories: system.repositoryIds.flatMap((id) => {
      const repository = snapshot.repositories.find((candidate) => candidate.id === id);
      return repository ? [{ name: repository.name, baseBranch: repository.baseBranch, environmentBranches: { ...repository.environmentBranches }, ...(repository.testCommand ? { testCommand: repository.testCommand } : {}) }] : [];
    }),
  }));
}

/** O arquivo, como texto, e quantos pedaços que pareciam segredo ficaram de fora. */
export function exportSettings(
  snapshot: Pick<Snapshot, 'settings' | 'systems' | 'repositories' | 'variables'>,
  local: LocalSettings,
  meta: { appVersion: string; now: string },
): { text: string; removed: number } {
  const removed = { count: 0 };
  const settings = snapshot.settings;
  const parts: SettingsBundle['parts'] = {
    general: pick(settings, GENERAL_KEYS),
    agents: pick(settings, AGENT_KEYS),
    ...(settings.agentFlows ? { flows: settings.agentFlows } : {}),
    ...(local.room !== undefined ? { room: local.room } : {}),
    freeze: pick(settings, FREEZE_KEYS),
    repositories: systemsOf(snapshot),
    // A mesma lista de "o que pode sair" da configuração copiada: nenhum segredo, só o que alguém deu um valor.
    variables: exportVariables(snapshot.variables),
    ...(local.theme ? { theme: local.theme } : {}),
  };
  const bundle: SettingsBundle = { [MARK]: TRANSFER_FORMAT, appVersion: meta.appVersion, exportedAt: meta.now, parts: scrub(parts, removed) };
  return { text: `${JSON.stringify(bundle, null, 2)}\n`, removed: removed.count };
}

/** Um nome de arquivo para o que foi exportado: maestro-ajustes-2026-12-12.json. */
export const transferFileName = (now: string): string => `${MARK}-${now.slice(0, 10)}.json`;


export type ReadBundle = { ok: true; bundle: SettingsBundle; parts: TransferPartSummary[] } | { ok: false; problem: TransferProblem };

/** Lê um arquivo de ajustes e diz o que há nele. Nada muda até a pessoa escolher. */
export function readSettingsBundle(text: string): ReadBundle {
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    return { ok: false, problem: 'not-json' };
  }
  if (!raw || typeof raw !== 'object' || !(MARK in raw)) return { ok: false, problem: 'not-maestro' };
  const record = raw as Record<string, unknown>;
  const format = Number(record[MARK]);
  if (!Number.isInteger(format) || format < 1) return { ok: false, problem: 'not-maestro' };
  if (format > TRANSFER_FORMAT) return { ok: false, problem: 'newer-format' };
  const given = record['parts'] && typeof record['parts'] === 'object' ? (record['parts'] as Record<string, unknown>) : {};
  const bundle: SettingsBundle = {
    [MARK]: TRANSFER_FORMAT,
    appVersion: typeof record['appVersion'] === 'string' ? record['appVersion'] : '',
    exportedAt: typeof record['exportedAt'] === 'string' ? record['exportedAt'] : '',
    parts: given as SettingsBundle['parts'],
  };
  const parts = TRANSFER_PARTS.flatMap((id): TransferPartSummary[] => {
    const value = given[id];
    if (value === undefined || value === null) return [];
    return [{ id, count: countOf(id, value) }];
  });
  if (parts.length === 0) return { ok: false, problem: 'empty' };
  return { ok: true, bundle, parts };
}

function countOf(id: TransferPartId, value: unknown): number {
  if (id === 'variables') return typeof value === 'string' ? Object.keys(importVariables(value).values).length : 0;
  if (id === 'repositories' || id === 'flows') return Array.isArray(value) ? value.length : 0;
  if (id === 'room' || id === 'theme') return 1;
  return value && typeof value === 'object' ? Object.keys(value).length : 0;
}


/**
 * O retrato com as partes escolhidas aplicadas. Tudo passa pelas mesmas
 * conferências da leitura do arquivo de dados: um valor estranho vira o padrão.
 * Os sistemas só são ajustados se já existem aqui (conecte o Azure antes):
 * nada é criado do nada, e os ids deste computador continuam os mesmos.
 */
export function applySettingsBundle(
  snapshot: Snapshot,
  bundle: SettingsBundle,
  chosen: readonly TransferPartId[],
): { snapshot: Snapshot; variables: Record<string, string>; result: TransferResult } {
  const want = new Set(chosen.filter((id) => !LOCAL_PARTS.includes(id) && bundle.parts[id] !== undefined));
  const result: TransferResult = { applied: [], systems: { matched: 0, missing: [] }, variables: { applied: 0, skipped: [] } };
  let settings: Record<string, unknown> = { ...snapshot.settings };
  const take = (id: TransferPartId, keys: readonly string[]): void => {
    const part = bundle.parts[id as 'general' | 'agents' | 'freeze'];
    if (!want.has(id) || !part || typeof part !== 'object') return;
    for (const key of keys) if (key in part) settings[key] = (part as Record<string, unknown>)[key];
    result.applied.push(id);
  };
  take('general', GENERAL_KEYS);
  take('agents', AGENT_KEYS);
  take('freeze', FREEZE_KEYS);
  if (want.has('flows') && Array.isArray(bundle.parts.flows)) {
    settings = { ...settings, agentFlows: bundle.parts.flows };
    result.applied.push('flows');
  }
  // As conferências da leitura do arquivo de dados, campo por campo; a pasta das tarefas e os catálogos de modelos ficam os daqui.
  const checked: Settings = { ...readSettings(settings), tasksFolder: snapshot.settings.tasksFolder, startWithSystem: snapshot.settings.startWithSystem };
  if (snapshot.settings.modelCatalogs) checked.modelCatalogs = snapshot.settings.modelCatalogs;
  let next: Snapshot = { ...snapshot, settings: checked };

  if (want.has('repositories') && Array.isArray(bundle.parts.repositories)) {
    const applied = applySystems(next, bundle.parts.repositories);
    next = applied.snapshot;
    result.systems = { matched: applied.matched, missing: applied.missing };
    result.applied.push('repositories');
  }

  let variables: Record<string, string> = {};
  if (want.has('variables') && typeof bundle.parts.variables === 'string') {
    const read = importVariables(bundle.parts.variables);
    variables = read.values;
    result.variables = { applied: Object.keys(read.values).length, skipped: read.skipped };
    result.applied.push('variables');
  }
  return { snapshot: next, variables, result };
}

const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Ajusta os sistemas que existem aqui: os repositórios escolhidos (pelo nome), as branches e a IA liberada. */
function applySystems(snapshot: Snapshot, systems: readonly unknown[]): { snapshot: Snapshot; matched: number; missing: string[] } {
  let repositories = snapshot.repositories;
  const missing: string[] = [];
  let matched = 0;
  const nextSystems = snapshot.systems.map((system) => {
    const given = systems.find(
      (candidate): candidate is TransferSystem =>
        !!candidate && typeof candidate === 'object' && typeof (candidate as TransferSystem).name === 'string' && same((candidate as TransferSystem).name, system.name),
    ) ?? systems.find(
      (candidate): candidate is TransferSystem =>
        !!candidate && typeof candidate === 'object' && typeof (candidate as TransferSystem).codeProject === 'string' && !!system.code.azureProject && same((candidate as TransferSystem).codeProject, system.code.azureProject),
    );
    if (!given) return system;
    matched += 1;
    const names = Array.isArray(given.repositories) ? given.repositories.filter((each) => each && typeof each.name === 'string') : [];
    const known = repositories.filter((repository) => same(repository.azureProject, system.code.azureProject) || system.repositoryIds.includes(repository.id));
    const ids = names.flatMap((each) => known.filter((repository) => same(repository.name, each.name)).map((repository) => repository.id));
    // As branches de cada ambiente vêm junto, quando o arquivo diz.
    repositories = repositories.map((repository) => {
      const from = names.find((each) => same(each.name, repository.name));
      if (!from || !ids.includes(repository.id)) return repository;
      const branches = from.environmentBranches && typeof from.environmentBranches === 'object' ? from.environmentBranches : {};
      const text = (value: unknown, fallback: string): string => (typeof value === 'string' && value.trim() ? value.trim() : fallback);
      // O comando de testes de cada repositório vem junto, quando o arquivo diz (0.36.0).
      const testCommand = typeof from.testCommand === 'string' ? cleanTestCommand(from.testCommand) : undefined;
      return {
        ...repository,
        ...(testCommand ? { testCommand } : {}),
        baseBranch: text(from.baseBranch, repository.baseBranch),
        environmentBranches: {
          dev: text(branches['dev'], repository.environmentBranches.dev),
          hml: text(branches['hml'], repository.environmentBranches.hml),
          prod: text(branches['prod'], repository.environmentBranches.prod),
        },
      };
    });
    return { ...system, repositoryIds: ids.length > 0 ? ids : system.repositoryIds, aiAllowed: given.aiAllowed === true };
  });
  for (const candidate of systems) {
    const name = candidate && typeof candidate === 'object' ? (candidate as TransferSystem).name : undefined;
    if (typeof name === 'string' && !snapshot.systems.some((system) => same(system.name, name) || same(system.code.azureProject, (candidate as TransferSystem).codeProject ?? ''))) missing.push(name);
  }
  return { snapshot: { ...snapshot, systems: nextSystems, repositories }, matched, missing };
}
