import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import type { AiService, FailureInput, ReviewInput } from '../../../src/shared/application/ports';
import type { ProofDriver } from '../../../src/shared/application/ai/agent-proof';
import type { OrganizeInput } from '../../../src/shared/domain/tasks/organize';
import type { PrevalidationInput } from '../../../src/shared/domain/ai/prevalidation';
import type { ProofAgent, ProofCase } from '../../../src/shared/domain/ai/agent-proof';
import { PROOF_AGENTS, PROOF_FILES, readProofCases } from '../../../src/shared/domain/ai/agent-proof';
import { isRecord, jsonIn } from '../../../src/shared/domain/checkin/answers';
import { readFailureAnswer } from '../../../src/shared/domain/delivery/build-failure';
import { failurePrompt, organizePrompt, prevalidationPrompt } from '../../../src/main/adapters/ai/prompts';
import { reviewPrompt } from '../../../src/main/adapters/ai/agent-prompts';

/**
 * Como cada agente da prova é chamado: a entrada de cada caso vira o mesmo
 * pedido que o app faria (o mesmo prompt, as mesmas regras da tela Agentes),
 * e a resposta é lida como o app a lê.
 */

export const HERE = import.meta.dirname;
const REPOSITORIES = join(HERE, 'repositorio');
const run = promisify(execFile);

interface Context {
  hoje: { date: string; weekday: string };
  sistemas: OrganizeInput['systems'];
  tarefasAbertas: OrganizeInput['openTasks'];
  tiposDeCard: string[];
}

/** Os casos de um agente: os guardados aqui e, com PROVA_CASOS, os de uma pasta da pessoa (casos reais, fora do Git). */
export async function casesOf(agent: ProofAgent, extraDir?: string): Promise<ProofCase[]> {
  const file = PROOF_FILES[agent];
  const mine = readProofCases(JSON.parse(await readFile(join(HERE, file), 'utf8')), file);
  if (!extraDir) return mine;
  const extra = await readFile(join(extraDir, file), 'utf8').catch(() => null);
  return extra === null ? mine : [...mine, ...readProofCases(JSON.parse(extra), join(extraDir, file))];
}

export async function allCases(extraDir?: string): Promise<Record<ProofAgent, ProofCase[]>> {
  const entries = await Promise.all(PROOF_AGENTS.map(async (agent) => [agent, await casesOf(agent, extraDir)] as const));
  return Object.fromEntries(entries) as Record<ProofAgent, ProofCase[]>;
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const lines = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : []);

interface TaskGiven {
  titulo: string;
  resumo: string;
  aceite?: string[];
  pedidosDepois?: string[];
  quemPediu?: string;
}

const taskOf = (given: unknown): PrevalidationInput['task'] => {
  const task = (isRecord(given) ? given : {}) as Partial<TaskGiven>;
  return {
    title: text(task.titulo),
    summary: text(task.resumo),
    acceptance: lines(task.aceite),
    followUps: lines(task.pedidosDepois),
    ...(task.quemPediu ? { requestedBy: task.quemPediu } : {}),
  };
};

/** No prompt, as pastas de verdade (que mudam a cada rodada) viram um nome fixo, para a impressão só mudar com o prompt. */
const stable = (prompt: string, folders: Record<string, string>): string =>
  Object.entries(folders).reduce((said, [folder, name]) => said.replaceAll(folder, `/repositorios/${name}`), prompt);

/** Uma cópia do código de mentira numa pasta só desta rodada. */
async function copyRepository(name: string): Promise<{ root: string; path: string }> {
  const root = await mkdtemp(join(tmpdir(), 'prova-agentes-'));
  const path = join(root, name);
  await cp(join(REPOSITORIES, name), path, { recursive: true });
  return { root, path };
}

export interface Change {
  arquivo: string;
  de?: string;
  para?: string;
  conteudo?: string;
}

/** Aplica as trocas de um caso de revisão; uma troca cujo "de" não está (ou está mais de uma vez) no arquivo é erro do caso. */
export async function applyChanges(path: string, changes: readonly Change[]): Promise<string[]> {
  const touched: string[] = [];
  for (const change of changes) {
    const file = join(path, change.arquivo);
    if (change.conteudo !== undefined) {
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, change.conteudo);
    } else {
      const before = await readFile(file, 'utf8');
      // No Windows o Git pode ter trazido o arquivo com CRLF: a troca segue o arquivo.
      const crlf = (said: string): string => (before.includes('\r\n') ? said.replace(/\r?\n/g, '\r\n') : said);
      const from = crlf(change.de ?? '');
      const count = from ? before.split(from).length - 1 : 0;
      if (count !== 1) throw new Error(`a troca em ${change.arquivo} acha o trecho ${count} vez(es), e precisa achar 1`);
      await writeFile(file, before.replace(from, () => crlf(change.para ?? '')));
    }
    if (!touched.includes(change.arquivo)) touched.push(change.arquivo);
  }
  return touched;
}

/**
 * O diff unificado entre `antes` e a pasta do repositório (as duas dentro de
 * `root`), com os caminhos como o Azure DevOps mostraria (a/arquivo, b/arquivo).
 */
export async function diffOf(root: string, name: string): Promise<string> {
  const result = await run('git', ['diff', '--no-index', '--no-color', '--src-prefix=a/', '--dst-prefix=b/', 'antes', name], { cwd: root, maxBuffer: 4 * 1024 * 1024 }).catch(
    (error: { code?: number; stdout?: string }) => {
      // O git diff termina com 1 quando há diferença: é o normal aqui.
      if (error.code === 1 && typeof error.stdout === 'string') return { stdout: error.stdout };
      throw error;
    },
  );
  return result.stdout.replaceAll('a/antes/', 'a/').replaceAll(`b/${name}/`, 'b/');
}

export interface DriverOptions {
  ai: AiService;
  model: string;
  /** As regras da tela Agentes que vão no pedido (o organizador e a explicação de falha não levam). */
  instructions(agent: ProofAgent): string | undefined;
  maxCredits: number;
}

/** Tira os créditos e o modelo da resposta: o que se confere é só o que o agente disse. */
const said = <T extends object>(answer: T): Omit<T, 'credits' | 'model'> => {
  const { credits: _credits, model: _model, ...rest } = answer as T & { credits?: number; model?: string };
  return rest;
};

export async function makeDriver(agent: ProofAgent, options: DriverOptions): Promise<ProofDriver> {
  const context = JSON.parse(await readFile(join(HERE, 'contexto.json'), 'utf8')) as Context;
  const { ai, model } = options;

  if (agent === 'organizer') {
    return {
      agent,
      async prepare(proofCase) {
        const given = proofCase.entrada as { texto?: string; de?: string; sistema?: string };
        const input: OrganizeInput = {
          request: { text: text(given.texto), ...(given.de ? { from: given.de } : {}), receivedAt: `${context.hoje.date}T09:00:00-03:00`, ...(given.sistema ? { systemId: given.sistema } : {}) },
          today: context.hoje,
          systems: context.sistemas,
          openTasks: context.tarefasAbertas,
          notes: [],
          remember: false,
          cardTypes: context.tiposDeCard,
          model,
        };
        return { input, prompt: organizePrompt(input) };
      },
      async ask(input, signal) {
        const asked = await ai.organize(input as OrganizeInput, signal);
        const answer = typeof asked.answer === 'string' ? jsonIn(asked.answer) : asked.answer;
        const valid = isRecord(answer) && ['new', 'follow-up', 'not-a-request'].includes(String(answer['kind']));
        return { answer: valid ? answer : null, credits: asked.credits, model: asked.model };
      },
    };
  }

  if (agent === 'pipeline-explainer') {
    return {
      agent,
      async prepare(proofCase) {
        const given = proofCase.entrada as { pipeline?: string; branch?: string; etapa?: string; passo?: string; log?: string[] };
        const input: FailureInput = {
          pipeline: text(given.pipeline),
          branch: text(given.branch),
          ...(given.etapa ? { stage: given.etapa } : {}),
          ...(given.passo ? { step: given.passo } : {}),
          log: lines(given.log),
          model,
        };
        return { input, prompt: failurePrompt(input) };
      },
      async ask(input, signal) {
        if (!ai.explainFailure) throw new Error('este provedor não explica falhas');
        const asked = await ai.explainFailure(input as FailureInput, signal);
        return { answer: readFailureAnswer(asked.answer), credits: asked.credits, model: asked.model };
      },
    };
  }

  if (agent === 'prevalidator') {
    return {
      agent,
      async prepare(proofCase) {
        const given = proofCase.entrada as { repositorio?: string; tarefa?: unknown; sistema?: string };
        const name = text(given.repositorio) || 'portal-pedidos';
        const copy = await copyRepository(name);
        const instructions = options.instructions(agent);
        const input: PrevalidationInput = {
          task: taskOf(given.tarefa),
          systemName: given.sistema ?? 'Portal de Pedidos',
          repositories: [{ name, path: copy.path }],
          notes: [],
          remember: false,
          model,
          maxCredits: options.maxCredits,
          ...(instructions ? { instructions } : {}),
        };
        return { input, prompt: stable(prevalidationPrompt(input), { [copy.path]: name }), cleanup: () => rm(copy.root, { recursive: true, force: true }) };
      },
      async ask(input, signal) {
        const answer = await ai.prevalidate(input as PrevalidationInput, () => undefined, signal);
        return { answer: said(answer), credits: answer.credits, model: answer.model };
      },
    };
  }

  return {
    agent,
    async prepare(proofCase) {
      const given = proofCase.entrada as { repositorio?: string; tarefa?: unknown; sistema?: string; troca?: Change[] };
      const name = text(given.repositorio) || 'portal-pedidos';
      const copy = await copyRepository(name);
      const cleanup = () => rm(copy.root, { recursive: true, force: true });
      try {
        await cp(copy.path, join(copy.root, 'antes'), { recursive: true });
        const files = await applyChanges(copy.path, given.troca ?? []);
        const diff = await diffOf(copy.root, name);
        await rm(join(copy.root, 'antes'), { recursive: true, force: true });
        const instructions = options.instructions(agent);
        const input: ReviewInput = {
          task: taskOf(given.tarefa),
          systemName: given.sistema ?? 'Portal de Pedidos',
          environment: 'Homologação',
          repositories: [{ name, path: copy.path, branch: 'feature/caso-da-prova', target: 'homologacao', files, diff, truncated: false }],
          notes: [],
          model,
          maxCredits: options.maxCredits,
          ...(instructions ? { instructions } : {}),
        };
        return { input, prompt: stable(reviewPrompt(input), { [copy.path]: name }), cleanup };
      } catch (error) {
        await cleanup();
        throw error;
      }
    },
    async ask(input, signal) {
      if (!ai.reviewChanges) throw new Error('este provedor não revisa pull requests');
      const answer = await ai.reviewChanges(input as ReviewInput, () => undefined, signal);
      return { answer: said(answer), credits: answer.credits, model: answer.model };
    },
  };
}

/** Os arquivos do repositório de mentira, para os testes conferirem que os casos batem com ele. */
export async function repositoryFiles(name: string): Promise<string[]> {
  const walk = async (folder: string, prefix: string): Promise<string[]> =>
    (await readdir(folder, { withFileTypes: true })).flatMap((entry) => (entry.isDirectory() ? [] : [`${prefix}${entry.name}`])).concat(
      ...(await Promise.all(
        (await readdir(folder, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => walk(join(folder, entry.name), `${prefix}${entry.name}/`)),
      )),
    );
  return walk(join(REPOSITORIES, name), '');
}
