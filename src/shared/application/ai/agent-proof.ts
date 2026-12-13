import type { ProofAgent, ProofCase, ProofCaseResult, ProofRun, ProofVersion } from '../../domain/ai/agent-proof';
import { caseScore, checkAnswer, fingerprint, summarizeRun } from '../../domain/ai/agent-proof';
import { isAbort } from '../ports';

/**
 * Roda a prova de um agente: cada caso vai ao agente de verdade (pelo
 * GitHub Copilot da pessoa), a resposta passa pelas conferências exatas do
 * caso e, quando há um juiz, um modelo barato dá a nota pelo que uma boa
 * resposta tem. Um caso que falha não para os outros.
 *
 * Quem chama decide como cada agente é chamado (`ProofDriver`); o comando
 * `npm run prova:agentes` (tests/eval/agentes.test.ts) liga isto ao Copilot.
 */

export interface ProofAsked {
  /** A resposta já lida pelo app; `null` quando não pôde ser lida (vale 0). */
  answer: unknown;
  credits: number;
  model: string;
}

export interface ProofPrepared {
  input: unknown;
  /**
   * O texto exato que vai para o agente, com as pastas trocadas por nomes
   * fixos: a impressão do prompt sai dele, então ela só muda quando o prompt
   * (ou as regras da tela Agentes) muda.
   */
  prompt: string;
  /** Apaga o que foi preparado para o caso (as pastas de código de mentira). */
  cleanup?(): Promise<void>;
}

export interface ProofDriver {
  agent: ProofAgent;
  prepare(proofCase: ProofCase): Promise<ProofPrepared>;
  ask(input: unknown, signal: AbortSignal): Promise<ProofAsked>;
}

export interface ProofJudgeInput {
  agent: ProofAgent;
  title: string;
  /** O que o agente recebeu, resumido. */
  given: string;
  /** O que uma boa resposta tem. */
  expected: string[];
  /** A resposta do agente, como ele a deu. */
  answer: string;
}

export interface ProofJudge {
  model: string;
  judge(input: ProofJudgeInput, signal: AbortSignal): Promise<{ score: number; why: string; credits: number }>;
}

export interface ProofOptions {
  cases: readonly ProofCase[];
  driver: ProofDriver;
  judge?: ProofJudge;
  /** O modelo pedido ao agente, como a tela Agentes o guarda ("claude-sonnet-5.5#effort=medium"). */
  model: string;
  label?: string;
  signal: AbortSignal;
  now?: () => Date;
  /** Diz cada caso terminado, para quem roda acompanhar. */
  onCase?: (result: ProofCaseResult, index: number, total: number) => void;
}

/** O que vai ao juiz sobre a entrada: o bastante para entender o caso, sem mandar código inteiro. */
const MAX_GIVEN = 4000;
const MAX_ANSWER = 6000;

export async function runAgentProof(options: ProofOptions): Promise<ProofRun> {
  const now = options.now ?? (() => new Date());
  const started = now().toISOString();
  const prompts: string[] = [];
  const results: ProofCaseResult[] = [];

  for (const [index, proofCase] of options.cases.entries()) {
    if (options.signal.aborted) break;
    const begin = now().getTime();
    let result: ProofCaseResult;
    let prepared: ProofPrepared | undefined;
    try {
      prepared = await options.driver.prepare(proofCase);
      prompts.push(prepared.prompt);
      const asked = await options.driver.ask(prepared.input, options.signal);
      const valid = asked.answer !== null && asked.answer !== undefined;
      const checks = valid && (proofCase.confere?.length ?? 0) > 0 ? checkAnswer(asked.answer, proofCase.confere ?? []) : undefined;
      let judge: { score: number; why: string } | undefined;
      let judgeCredits = 0;
      let judgeError: string | undefined;
      if (valid && options.judge && (proofCase.boaResposta?.length ?? 0) > 0) {
        try {
          const judged = await options.judge.judge(
            {
              agent: options.driver.agent,
              title: proofCase.titulo,
              given: JSON.stringify(proofCase.entrada).slice(0, MAX_GIVEN),
              expected: proofCase.boaResposta ?? [],
              answer: JSON.stringify(asked.answer).slice(0, MAX_ANSWER),
            },
            options.signal,
          );
          judge = { score: judged.score, why: judged.why };
          judgeCredits = judged.credits;
        } catch (error) {
          if (isAbort(error) || options.signal.aborted) throw error;
          judgeError = `o juiz não respondeu (${messageOf(error)})`;
        }
      }
      result = {
        id: proofCase.id,
        title: proofCase.titulo,
        score: caseScore({ valid, ...(checks ? { checks } : {}), ...(judge ? { judge: judge.score } : {}) }),
        valid,
        ...(checks ? { checks } : {}),
        ...(judge ? { judge } : {}),
        credits: asked.credits,
        judgeCredits,
        seconds: (now().getTime() - begin) / 1000,
        model: asked.model,
        ...(valid ? (judgeError ? { error: judgeError } : {}) : { error: 'a resposta não pôde ser lida' }),
      };
    } catch (error) {
      if (isAbort(error) || options.signal.aborted) break;
      result = {
        id: proofCase.id,
        title: proofCase.titulo,
        score: 0,
        valid: false,
        credits: 0,
        judgeCredits: 0,
        seconds: (now().getTime() - begin) / 1000,
        model: '',
        error: messageOf(error),
      };
    } finally {
      await prepared?.cleanup?.().catch(() => undefined);
    }
    results.push(result);
    options.onCase?.(result, index, options.cases.length);
  }

  const version: ProofVersion = { model: options.model, prompt: fingerprint(prompts.join('\n\u0000\n')), ...(options.label ? { label: options.label } : {}) };
  return summarizeRun({
    at: started,
    agent: options.driver.agent,
    version,
    ...(options.judge ? { judgeModel: options.judge.model } : {}),
    cases: results,
  });
}

const messageOf = (error: unknown): string => {
  const detail = (error as { detail?: string })?.detail;
  const kind = (error as { kind?: string })?.kind;
  const message = String((error as Error)?.message ?? error);
  return [kind, detail || message].filter(Boolean).join(': ').slice(0, 300);
};
