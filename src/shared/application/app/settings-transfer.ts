import type { Snapshot } from '../../contracts/api';
import { cleanTestCommand } from '../../domain/quality/test-command';
import type { Settings } from '../../domain/model';
import { exportVariables, importVariables } from '../../domain/connections/variables';
import { findSecretsInLine } from '../../domain/review/secret-scan';
import { readSettings } from '../persisted';
import { LOCAL_PARTS, TRANSFER_PARTS, readTransferSystems } from '../../domain/settings/transfer';
import type { LocalSettings, TransferPartId, TransferPartSummary, TransferProblem, TransferResult, TransferSystem } from '../../domain/settings/transfer';

/**
 * Compartilhar a configuração (0.121.0; antes "Levar para outro computador"):
 * um arquivo .json com o jeito de trabalhar da pessoa (projetos, boards,
 * repositórios e branches, agentes, fluxos, a Sala do meu jeito,
 * congelamentos, horários), para passar a um colega ou abrir num computador
 * novo. Quem recebe clica em "Aplicar configuração" e o Maestro dele fica
 * igual; os sistemas que ainda não existem lá ficam guardados e nascem do
 * jeito do arquivo quando a pessoa entra no Azure.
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
  'maxTasksInProgress',
  'automatic',
  'followBranch',
  'cardNotes',
  'sound',
  'workday',
  'learnAlone',
  'learnFromMessages',
  'conversation',
  'workdays',
  'mutedAlerts',
  'askFlowOnFocus',
  'magnifierShortcut',
  'recipes',
  'recipeNever',
  // Desde a 0.121.0 (compartilhar com um colega): o resto do jeito de trabalhar.
  'noticeTimes',
  'oneThing',
  'pilot',
  'cardDraftsAhead',
  'codeSessions',
  'realTimeTeams',
  'localAi',
  'autoUpdate',
  'paceOnBattery',
  'doneLists',
] as const satisfies ReadonlyArray<keyof Settings>;
const AGENT_KEYS = ['agents', 'agentGuides', 'agentModels', 'agentLevels', 'roleModels', 'agentHelper', 'agentMemory', 'parallelAgents'] as const satisfies ReadonlyArray<keyof Settings>;
const FREEZE_KEYS = ['releaseFreeze', 'releaseScheduler'] as const satisfies ReadonlyArray<keyof Settings>;

/** O projeto que só guarda cards e os boards da pessoa: vão junto dos sistemas. */
const BOARD_KEYS = ['cardsProject', 'myBoards'] as const satisfies ReadonlyArray<keyof Settings>;

export type { TransferSystem };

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
    /** Vai com `repositories`: o projeto que só guarda cards e "Meus boards" (0.121.0). */
    boards: Partial<Settings>;
    variables: string;
    theme: string;
  }>;
}


/** O mesmo nome, sem ligar para maiúsculas e espaços. */
const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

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
function systemsOf(snapshot: Pick<Snapshot, 'systems' | 'repositories' | 'settings'>): TransferSystem[] {
  const shown = snapshot.systems.map((system): TransferSystem => ({
    name: system.name,
    codeProject: system.code.azureProject,
    cardsProject: system.cards.azureProject,
    board: system.cards.board,
    pipelinesProject: system.pipelines.azureProject,
    aiAllowed: system.aiAllowed,
    ...(snapshot.settings.devUrls?.[system.id] ? { devUrl: snapshot.settings.devUrls[system.id] } : {}),
    repositories: system.repositoryIds.flatMap((id) => {
      const repository = snapshot.repositories.find((candidate) => candidate.id === id);
      return repository ? [{ name: repository.name, baseBranch: repository.baseBranch, environmentBranches: { ...repository.environmentBranches }, ...(repository.testCommand ? { testCommand: repository.testCommand } : {}) }] : [];
    }),
  }));
  // Os que vieram de um colega e ainda esperam o Azure também vão: passar adiante não perde nada.
  const waiting = (snapshot.settings.sharedSystems ?? []).filter((each) => !shown.some((system) => same(system.name, each.name)));
  return [...shown, ...waiting];
}

/** O arquivo, como texto, e quantos pedaços que pareciam segredo ficaram de fora. */
export function exportSettings(
  snapshot: Pick<Snapshot, 'settings' | 'systems' | 'repositories' | 'variables'>,
  local: LocalSettings,
  meta: { appVersion: string; now: string },
  /** As partes que vão no arquivo; sem lista, todas. */
  only?: readonly TransferPartId[],
): { text: string; removed: number } {
  const removed = { count: 0 };
  const settings = snapshot.settings;
  const boards = pick(settings, BOARD_KEYS);
  const all: SettingsBundle['parts'] = {
    general: pick(settings, GENERAL_KEYS),
    agents: pick(settings, AGENT_KEYS),
    ...(settings.agentFlows ? { flows: settings.agentFlows } : {}),
    ...(local.room !== undefined ? { room: local.room } : {}),
    freeze: pick(settings, FREEZE_KEYS),
    repositories: systemsOf(snapshot),
    ...(Object.keys(boards).length > 0 ? { boards } : {}),
    // A mesma lista de "o que pode sair" da configuração copiada: nenhum segredo, só o que alguém deu um valor.
    variables: exportVariables(snapshot.variables),
    ...(local.theme ? { theme: local.theme } : {}),
  };
  const wanted = new Set<string>(only ?? TRANSFER_PARTS);
  // Os boards andam junto dos sistemas.
  if (wanted.has('repositories')) wanted.add('boards');
  const parts = Object.fromEntries(Object.entries(all).filter(([id]) => wanted.has(id))) as SettingsBundle['parts'];
  const bundle: SettingsBundle = { [MARK]: TRANSFER_FORMAT, appVersion: meta.appVersion, exportedAt: meta.now, parts: scrub(parts, removed) };
  return { text: `${JSON.stringify(bundle, null, 2)}\n`, removed: removed.count };
}

/** Um nome de arquivo para o que foi exportado: maestro-configuracao-2026-12-18.json. */
export const transferFileName = (now: string): string => `maestro-configuracao-${now.slice(0, 10)}.json`;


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
  // O projeto que só guarda cards e "Meus boards" entram com os sistemas.
  if (want.has('repositories') && bundle.parts.boards && typeof bundle.parts.boards === 'object') {
    for (const key of BOARD_KEYS) if (key in bundle.parts.boards) settings[key] = (bundle.parts.boards as Record<string, unknown>)[key];
  }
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
    const given = readTransferSystems(bundle.parts.repositories);
    const applied = applySystems(next, given);
    next = applied.snapshot;
    result.systems = { matched: applied.matched, missing: applied.missing };
    // Os que ainda não existem aqui esperam o Azure: ao entrar, os projetos deles já vêm marcados.
    next = keepWaiting(next, given.filter((each) => applied.missing.includes(each.name)));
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


/** Ajusta os sistemas que existem aqui: os repositórios escolhidos (pelo nome), as branches e a IA liberada. */
function applySystems(snapshot: Snapshot, systems: readonly TransferSystem[]): { snapshot: Snapshot; matched: number; missing: string[] } {
  let repositories = snapshot.repositories;
  const missing: string[] = [];
  let matched = 0;
  let devUrls = snapshot.settings.devUrls;
  const projectNamed = (name: string): Snapshot['azureProjects'][number] | undefined => snapshot.azureProjects.find((project) => same(project.name, name));
  const nextSystems = snapshot.systems.map((system) => {
    const given =
      systems.find((candidate) => same(candidate.name, system.name)) ??
      systems.find((candidate) => !!system.code.azureProject && same(candidate.codeProject, system.code.azureProject));
    if (!given) return system;
    matched += 1;
    if (given.devUrl) devUrls = { ...devUrls, [system.id]: given.devUrl };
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
    // O board e o projeto das pipelines do arquivo, quando existem nesta organização (ou ainda não se sabe o que existe).
    const cardsProject = projectNamed(given.cardsProject);
    const board = cardsProject && cardsProject.boards.some((each) => same(each, given.board)) ? { azureProject: cardsProject.name, board: cardsProject.boards.find((each) => same(each, given.board))! } : undefined;
    const pipelines = given.pipelinesProject && projectNamed(given.pipelinesProject) ? { azureProject: projectNamed(given.pipelinesProject)!.name } : undefined;
    return {
      ...system,
      ...(board ? { cards: board } : {}),
      ...(pipelines ? { pipelines } : {}),
      repositoryIds: ids.length > 0 ? ids : system.repositoryIds,
      aiAllowed: given.aiAllowed === true,
    };
  });
  for (const candidate of systems) {
    if (!snapshot.systems.some((system) => same(system.name, candidate.name) || same(system.code.azureProject, candidate.codeProject))) missing.push(candidate.name);
  }
  const settings = devUrls ? { ...snapshot.settings, devUrls } : snapshot.settings;
  return { snapshot: { ...snapshot, settings, systems: nextSystems, repositories }, matched, missing };
}

/** Guarda os sistemas que esperam o Azure, trocando os de mesmo nome. */
function keepWaiting(snapshot: Snapshot, waiting: readonly TransferSystem[]): Snapshot {
  const kept = (snapshot.settings.sharedSystems ?? []).filter((each) => !waiting.some((other) => same(other.name, each.name)));
  const all = [...kept, ...waiting];
  const { sharedSystems: _old, ...rest } = snapshot.settings;
  return { ...snapshot, settings: all.length > 0 ? { ...rest, sharedSystems: all } : rest };
}

/**
 * O que a escolha de projetos do Azure já traz marcado por causa de uma
 * configuração recebida: os projetos e, de cada um, os repositórios.
 */
export function sharedChoices(snapshot: Pick<Snapshot, 'settings'>): { projects: Set<string>; repositories: Map<string, string[]> } {
  const projects = new Set<string>();
  const repositories = new Map<string, string[]>();
  for (const system of snapshot.settings.sharedSystems ?? []) {
    const project = system.codeProject || system.name;
    projects.add(project.toLowerCase());
    if (system.repositories.length > 0) repositories.set(project.toLowerCase(), system.repositories.map((each) => each.name));
  }
  return { projects, repositories };
}

/**
 * Depois de escolher os projetos no Azure: os sistemas que esperavam ficam do
 * jeito do arquivo (repositórios, branches, board, IA liberada) e saem da espera.
 */
export function adoptSharedSystems(snapshot: Snapshot): { snapshot: Snapshot; adopted: string[] } {
  const waiting = snapshot.settings.sharedSystems ?? [];
  if (waiting.length === 0) return { snapshot, adopted: [] };
  const applied = applySystems(snapshot, waiting);
  const adopted = waiting.filter((each) => !applied.missing.includes(each.name)).map((each) => each.name);
  if (adopted.length === 0) return { snapshot, adopted };
  const left = waiting.filter((each) => applied.missing.includes(each.name));
  const { sharedSystems: _old, ...rest } = applied.snapshot.settings;
  return { snapshot: { ...applied.snapshot, settings: left.length > 0 ? { ...rest, sharedSystems: left } : rest }, adopted };
}
