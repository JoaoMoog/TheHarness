import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createCopilotService } from '../../src/main/adapters/ai/copilot';
import type { CopilotService } from '../../src/main/adapters/ai/copilot';
import { downloadMotor, motorHere } from '../../src/main/adapters/ai/motor';
import { collectSkills, stageSkills } from '../../src/main/adapters/ai/skills';
import type { AgentHelper } from '../../src/main/adapters/ai/agent-support';
import { plainModel } from '../../src/shared/domain/ai/ai-provider';
import { runAgentProof } from '../../src/shared/application/ai/agent-proof';
import type { ProofJudge } from '../../src/shared/application/ai/agent-proof';
import { AGENT_WEIGHT, modelSpec, readModelSpec, suggestedModel } from '../../src/shared/domain/ai/agent-models';
import { guideText, readAgentGuides } from '../../src/shared/domain/ai/agent-guides';
import { PROOF_AGENTS, PROOF_AGENT_NAMES, compareRuns, previousRun, proofReport, readHistory } from '../../src/shared/domain/ai/agent-proof';
import type { ProofAgent, ProofRun } from '../../src/shared/domain/ai/agent-proof';
import type { AiModelInfo, ConnectionStep } from '../../src/shared/domain/model';
import { HERE, casesOf, makeDriver } from './agentes/drivers';

/**
 * "Prova dos agentes": os agentes de verdade, pelo GitHub Copilot da pessoa,
 * contra os casos guardados em tests/eval/agentes. Cada rodada gasta créditos
 * de verdade, então só roda quando alguém pede:
 *
 *   npm run prova:agentes
 *
 * O que dá para mudar (variáveis de ambiente):
 *
 * - PROVA_AGENTES: quais agentes ("organizador,revisao"); todos se não disser.
 *   Nomes: organizador, pre-validacao, revisao, falha-pipeline.
 * - PROVA_MODELO: o modelo de todos, como a tela Agentes guarda
 *   ("claude-sonnet-5.5#effort=medium", "fusion#tier=high"). PROVA_MODELO_REVISAO
 *   (e assim por diante) muda só um. Sem dizer: o mesmo que o app sugere.
 * - PROVA_JUIZ: o modelo do juiz (o mais barato da conta, se não disser);
 *   "nao" roda só as conferências exatas, sem gastar com juiz.
 * - PROVA_ROTULO: um nome para a rodada ("cache nas perguntas curtas").
 * - PROVA_AJUDANTE: o modelo do ajudante de leitura dos agentes que leem
 *   código (o mais barato da conta, como no app); "nao" roda sem ajudante.
 * - PROVA_SKILLS: uma pasta de skills como a cerebro/skills do app; as skills
 *   dos repositórios dos casos (.github/skills e outras) entram sempre, como no app.
 * - PROVA_REGRAS: um arquivo JSON com as regras dos agentes, no formato de
 *   `agentGuides` dos Ajustes; sem ele, valem as regras de fábrica.
 * - PROVA_CASOS: uma pasta com casos reais da pessoa (os mesmos nomes de
 *   arquivo), que ficam fora do Git e entram junto com os daqui.
 * - PROVA_SO: só estes casos, pelo id ("rev-sql-montado,org-agradecimento").
 * - PROVA_TETO: o teto de créditos de cada trabalho que lê código (50).
 * - PROVA_HISTORICO: onde guardar as rodadas (tests/eval/agentes/historico.jsonl).
 * - PROVA_SAIDA: um arquivo para o relatório em Markdown.
 * - PROVA_GITHUB_TOKEN: um token do GitHub com Copilot; sem ele, vale o login
 *   que a pessoa já tem (GitHub CLI) ou um código para digitar no GitHub.
 * - PROVA_COPILOT_HOME: a pasta do motor (~/.maestro-prova/copilot).
 */

const ON = Boolean(process.env['PROVA_AGENTES'] ?? process.env['npm_lifecycle_event']?.startsWith('prova:agentes'));
const NAMES: Record<string, ProofAgent> = { organizador: 'organizer', 'pre-validacao': 'prevalidator', revisao: 'code-reviewer', 'falha-pipeline': 'pipeline-explainer' };
const ENV_NAME: Record<ProofAgent, string> = { organizer: 'ORGANIZADOR', prevalidator: 'PRE_VALIDACAO', 'code-reviewer': 'REVISAO', 'pipeline-explainer': 'FALHA_PIPELINE' };

const env = (name: string): string | undefined => process.env[name]?.trim() || undefined;
const chosen = (env('PROVA_AGENTES') ?? '')
  .split(',')
  .map((name) => name.trim())
  .filter((name) => name && name !== '1' && name !== 'todos');
const agents: ProofAgent[] = chosen.length === 0 ? [...PROOF_AGENTS] : chosen.map((name) => NAMES[name] ?? (PROOF_AGENTS.includes(name as ProofAgent) ? (name as ProofAgent) : fail(name)));
const only = env('PROVA_SO')?.split(',').map((id) => id.trim());
const history = resolve(env('PROVA_HISTORICO') ?? join(HERE, 'historico.jsonl'));
const report: string[] = ['# Prova dos agentes', ''];

function fail(name: string): never {
  throw new Error(`PROVA_AGENTES: "${name}" não é um agente da prova (${Object.keys(NAMES).join(', ')})`);
}

afterAll(async () => {
  if (report.length <= 2) return;
  const text = report.join('\n');
  const out = env('PROVA_SAIDA');
  if (out) await writeFile(out, `${text}\n`);
  console.log(`\n${text}\n`);
});

/** O ajudante de leitura, decidido depois do login (o padrão sai da lista de modelos da conta). */
let helper: AgentHelper | undefined;

async function copilotHere(): Promise<CopilotService> {
  const home = env('PROVA_COPILOT_HOME') ?? join(homedir(), '.maestro-prova', 'copilot');
  const token = env('PROVA_GITHUB_TOKEN');
  const service = createCopilotService({
    async motor(_step, signal) {
      const cacheDir = join(home, '..', 'motores');
      const here = await motorHere({ cacheDir, variable: env('COPILOT_MOTOR') });
      if (here) return here;
      console.log('Baixando o motor do Copilot (uns 370 MB, só na primeira vez)...');
      return downloadMotor({ cacheDir, fetch: (url, init) => fetch(url, init), signal });
    },
    home,
    token: () => token,
    githubHost: () => env('GITHUB_HOST'),
    model: () => undefined,
    openUrl: (url) => console.log(`Abra no navegador para entrar no GitHub: ${url}`),
    // Como no app: as skills do código e o ajudante de leitura; nenhuma memória é guardada pela prova.
    async agentSupport(context) {
      const found = await collectSkills({ repositories: context.repositories, ...(env('PROVA_SKILLS') ? { brainDir: env('PROVA_SKILLS') } : {}) });
      const skills = found.length > 0 ? await stageSkills(found, join(home, 'skills')) : undefined;
      const mine = helper && helper.model !== plainModel(context.model) ? helper : undefined;
      return { ...(skills ? { skills } : {}), ...(mine ? { helper: mine } : {}), tools: [] };
    },
  });
  const step = (step: ConnectionStep): void => {
    if (step.kind === 'device-code') console.log(`\nEntre no GitHub: abra ${step.url} e digite o código ${step.code}\n`);
    if (step.kind === 'downloading' && step.percent % 25 === 0) console.log(`Motor: ${step.percent}%`);
  };
  try {
    // Sem login guardado: um código para digitar no GitHub, que funciona de qualquer terminal.
    await service.signIn({ deviceCode: true, signal: AbortSignal.timeout(10 * 60_000), step });
  } catch {
    // Algumas empresas não deixam pedir o código: o login pelo navegador, pelo endereço mostrado.
    await service.signIn({ signal: AbortSignal.timeout(10 * 60_000), step });
  }
  return service;
}

/** O modelo de cada agente: o pedido na variável, senão o que o app sugere para o peso do trabalho dele. */
function modelOf(agent: ProofAgent, catalog: AiModelInfo[]): string {
  const said = env(`PROVA_MODELO_${ENV_NAME[agent]}`) ?? env('PROVA_MODELO');
  if (said) return said;
  const suggested = suggestedModel({ fetchedAt: new Date().toISOString(), models: catalog }, AGENT_WEIGHT[agent]);
  return suggested ? modelSpec(suggested) : 'auto';
}

describe.skipIf(!ON)('Prova dos agentes', () => {
  it('roda os casos de cada agente e compara com a rodada anterior', async () => {
    const copilot = await copilotHere();
    try {
      const catalog = (await copilot.listModels?.()) ?? [];
      const helperSaid = env('PROVA_AJUDANTE');
      const helperChoice = helperSaid === 'nao' ? undefined : helperSaid ? readModelSpec(helperSaid) : suggestedModel({ fetchedAt: '', models: catalog }, 'light');
      helper =
        helperChoice && helperChoice.model && helperChoice.model !== 'auto' && helperChoice.model !== 'fusion'
          ? { model: helperChoice.model, ...(helperChoice.effort ? { effort: helperChoice.effort } : {}) }
          : undefined;
      if (helper) console.log(`Ajudante de leitura: ${helper.model}`);
      const guides = env('PROVA_REGRAS') ? readAgentGuides(JSON.parse(await readFile(env('PROVA_REGRAS')!, 'utf8'))) : undefined;
      const settings = guides ? { agentGuides: guides } : undefined;
      const judgeSaid = env('PROVA_JUIZ');
      const judgeModel = judgeSaid === 'nao' ? undefined : (judgeSaid ?? modelSpec(suggestedModel({ fetchedAt: '', models: catalog }, 'light') ?? { model: 'auto' }));
      const judge: ProofJudge | undefined = judgeModel
        ? {
            model: readModelSpec(judgeModel).model || 'auto',
            judge: (input, signal) => copilot.judgeProof(input, judgeModel, signal),
          }
        : undefined;
      const past = readHistory(await readFile(history, 'utf8').catch(() => ''));

      for (const agent of agents) {
        const all = await casesOf(agent, env('PROVA_CASOS'));
        const cases = only ? all.filter((each) => only.includes(each.id)) : all;
        if (cases.length === 0) continue;
        const model = modelOf(agent, catalog);
        console.log(`\n${PROOF_AGENT_NAMES[agent]}: ${cases.length} casos com ${model}`);
        const driver = await makeDriver(agent, {
          ai: copilot,
          model,
          maxCredits: Number(env('PROVA_TETO')) || 50,
          instructions: (which) => guideText(settings, which),
        });
        const run: ProofRun = await runAgentProof({
          cases,
          driver,
          ...(judge ? { judge } : {}),
          // O ajudante de leitura faz parte da versão dos agentes que leem código.
          model: helper && (agent === 'prevalidator' || agent === 'code-reviewer') && helper.model !== plainModel(model) ? `${model} + ajudante ${helper.model}` : model,
          ...(env('PROVA_ROTULO') ? { label: env('PROVA_ROTULO')! } : {}),
          signal: new AbortController().signal,
          onCase: (result, index, total) =>
            console.log(`  [${index + 1}/${total}] ${result.title}: ${result.score.toFixed(1)}${result.error ? ` (${result.error})` : ''}`),
        });
        // Uma rodada só com parte dos casos não serve de comparação: ela vai para o relatório, mas não para o histórico.
        const before = only ? undefined : previousRun(past, run);
        report.push(proofReport(run, before ? compareRuns(before, run) : undefined), '');
        if (!only) {
          await mkdir(dirname(history), { recursive: true });
          await appendFile(history, `${JSON.stringify(run)}\n`);
          past.push(run);
        }
        expect(run.cases.length).toBe(cases.length);
      }
    } finally {
      await copilot.dispose();
    }
  }, 4 * 60 * 60_000);
});
