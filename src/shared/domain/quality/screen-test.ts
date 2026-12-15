import type { PipelineRun } from '../model';

/**
 * Teste de tela que se conserta (ideia 10 de dez/2026, como o "healer" dos
 * agentes de teste do Playwright): quando a pipeline de uma tarefa quebra num
 * teste de tela do Playwright, o Maestro reconhece no log qual teste foi e o
 * erro, e oferece o conserto. Aprovado, o agente que corrige trabalha numa
 * branch nova neste computador, pelo Copilot da pessoa: lê o teste e a tela,
 * muda o teste e roda só aquele teste aqui, até passar.
 *
 * Se o agente achar que a tela quebrou de verdade (o botão sumiu, o fluxo
 * mudou sem querer), ele não mexe no teste: a tarefa ganha o aviso de que é
 * um bug. E só vira PR o conserto que passou neste computador.
 */

export interface ScreenTestFailure {
  /** O arquivo do teste, relativo ao repositório ("tests/checkout.spec.ts"). */
  file: string;
  /** O nome do teste, quando o log diz. */
  title?: string;
  /** As linhas do erro (o que o Playwright esperava e não achou). */
  error: string[];
}

/** O agente diz o que achou: o teste ficou velho (a tela mudou de propósito), a tela quebrou, ou não dá para saber. */
export type ScreenVerdict = 'test-outdated' | 'app-broken' | 'unsure';

/** Um caminho de arquivo de teste que pode ir para a linha de comando sem risco: só letras, números e . / _ - @. */
const SAFE_FILE = /^(?!.*\.\.)[\w@][\w@./-]{0,200}\.(?:spec|test)\.[cm]?[jt]sx?$/;
/** O nome do teste: só o que não muda o comando (sem aspas, $, `, \, ;, |, &). */
const SAFE_TITLE = /^[\p{L}\p{N} _.,:()'/-]{1,120}$/u;

/** Linha do relatório do Playwright: "1) [chromium] › tests/checkout.spec.ts:12:5 › finalizar pedido ─────". */
const REPORT_LINE = /\[(?:chromium|firefox|webkit|[\w -]+)\]\s+›\s+([\w@./-]+\.(?:spec|test)\.[cm]?[jt]sx?):\d+:\d+\s+›\s+(.+?)\s*(?:─|$)/;
/** O jeito do Playwright reclamar de um elemento: locator, getBy…, expect(locator), "waiting for". */
const LOCATOR_ERROR = /\b(?:locator\.|getBy(?:Role|Text|Label|TestId|Placeholder|AltText|Title)\(|expect\(locator\)|waiting for (?:locator|getBy|selector)|strict mode violation|Timed out \d+ms waiting for)/;

export const isSafeTestFile = (file: string): boolean => SAFE_FILE.test(file);
export const isSafeTestTitle = (title: string): boolean => SAFE_TITLE.test(title);

/** O teste de tela que quebrou, pelo fim do log; nada quando a falha não é de um teste de tela do Playwright. */
export function screenTestFailure(log: readonly string[]): ScreenTestFailure | null {
  let file: string | undefined;
  let title: string | undefined;
  for (const line of log) {
    const match = REPORT_LINE.exec(line);
    if (match) {
      file = match[1]!.replace(/^\.\//, '');
      title = match[2]!.split(' › ').pop()?.trim();
      break;
    }
  }
  const errorAt = log.findIndex((line) => LOCATOR_ERROR.test(line));
  if (!file || errorAt < 0 || !isSafeTestFile(file)) return null;
  const error = log
    .slice(errorAt, errorAt + 8)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 6);
  return { file, ...(title && isSafeTestTitle(title) ? { title } : {}), error };
}

/** O teste de tela de uma execução que falhou e já foi lida, se for um. */
export function screenTestOfRun(run: Pick<PipelineRun, 'status' | 'failure'>): ScreenTestFailure | null {
  if (run.status !== 'failed' || run.failure?.status !== 'done' || !run.failure.log) return null;
  return screenTestFailure(run.failure.log);
}

/**
 * O comando que roda só aquele teste, sem novas tentativas e com um
 * relatório curto. O arquivo e o nome passam pelas listas do que é seguro
 * antes de chegarem aqui: o log é de fora e nunca escreve o comando.
 */
export function screenTestCommand(failure: ScreenTestFailure): string {
  if (!isSafeTestFile(failure.file)) throw new Error('unsafe test file');
  const grep = failure.title && isSafeTestTitle(failure.title) ? ` -g "${failure.title}"` : '';
  return `npx playwright test "${failure.file}"${grep} --reporter=line --retries=0`;
}

export function readScreenVerdict(raw: unknown): ScreenVerdict {
  return raw === 'test-outdated' || raw === 'app-broken' ? raw : 'unsure';
}
