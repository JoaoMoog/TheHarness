import type { PipelineRun } from '../model';
import type { Snapshot } from '../snapshot';
import { findSecretsInLine, fingerprintOf, maskSecret } from '../review/secret-scan';
import type { SecretKind } from '../review/secret-scan';

/**
 * Segredo vazado no log da pipeline (ideia 8 de dez/2026): o Maestro já lê o
 * fim do log do passo que quebrou para explicar a falha. Antes de esconder o
 * que parece segredo (`logTail`), a mesma busca que barra segredo no código
 * (`review/secret-scan`) passa nas linhas: achou, a execução ganha um aviso
 * vermelho com o trecho escondido, o passo e a linha, e o que fazer.
 *
 * Tudo roda neste computador. Nada é apagado nem mudado no Azure: o aviso só
 * mostra o caminho (trocar a chave e marcar a variável como secreta). O valor
 * nunca é guardado: só o começo, o tamanho e uma impressão digital curta.
 */

export interface LogLeak {
  /** A linha no log do passo (1 é a primeira), como o Azure numera. */
  line: number;
  kind: SecretKind;
  /** O começo do valor e o tamanho: "AKIA…(20)". */
  preview: string;
  fingerprint: string;
  /** A linha do log com o valor escondido ("aws configure set ... wJal••••"), cortada. */
  excerpt: string;
}

export interface RunLogLeak {
  at: string;
  /** O passo do log em que apareceu. */
  step: string;
  leaks: LogLeak[];
  /** "Já resolvi": a pessoa trocou a chave; o aviso sai da Sala. */
  resolvedAt?: string;
}

/** Quantos achados ficam guardados por execução: o bastante para agir, sem encher a tela. */
export const MAX_LOG_LEAKS = 5;
const MAX_EXCERPT = 160;
const TIMESTAMP = /^﻿?\d{4}-\d{2}-\d{2}T[\d:.]+Z\s?/;

/** O valor escondido no meio da linha: o começo fica, o resto vira pontos. */
export function hideIn(text: string, value: string): string {
  const shown = value.length > 12 ? value.slice(0, 4) : value.slice(0, Math.min(2, value.length));
  return text.split(value).join(`${shown}${'•'.repeat(8)}`);
}

/**
 * Os segredos nas linhas cruas de um log (antes de qualquer corte), com a
 * linha de cada um. `firstLine` é o número da primeira linha lida (o Maestro
 * lê só o fim do log). O mesmo valor em várias linhas conta uma vez.
 */
export function findSecretsInLog(lines: readonly string[], firstLine = 1): LogLeak[] {
  const leaks: LogLeak[] = [];
  const seen = new Set<string>();
  lines.forEach((raw, index) => {
    const text = raw.replace(TIMESTAMP, '');
    // "file" vazio: no log, a palavra "senha" com um valor entre aspas também conta.
    for (const { kind, value } of findSecretsInLine(text)) {
      const fingerprint = fingerprintOf(kind, value);
      if (seen.has(fingerprint)) continue;
      seen.add(fingerprint);
      let excerpt = hideIn(text.trim(), value);
      if (excerpt.length > MAX_EXCERPT) excerpt = `${excerpt.slice(0, MAX_EXCERPT)}…`;
      leaks.push({ line: firstLine + index, kind, preview: maskSecret(value), fingerprint, excerpt });
    }
  });
  return leaks.slice(0, MAX_LOG_LEAKS);
}

/**
 * Guarda o que foi achado no log de uma execução. Os mesmos achados de antes
 * não mudam nada (nem o "Já resolvi"); um achado novo volta a avisar.
 */
export function withLogLeaks(snapshot: Snapshot, runId: string, step: string, leaks: readonly LogLeak[], now: string): Snapshot {
  if (leaks.length === 0) return snapshot;
  const run = snapshot.runs.find((candidate) => candidate.id === runId);
  if (!run) return snapshot;
  const known = new Set(run.logLeak?.leaks.map((leak) => leak.fingerprint) ?? []);
  if (leaks.every((leak) => known.has(leak.fingerprint))) return snapshot;
  const logLeak: RunLogLeak = { at: now, step, leaks: leaks.slice(0, MAX_LOG_LEAKS) };
  return { ...snapshot, runs: snapshot.runs.map((candidate) => (candidate.id === runId ? { ...candidate, logLeak } : candidate)) };
}

/** "Já resolvi": o aviso sai da Sala e da execução, e fica guardado como resolvido. */
export function resolveLogLeak(snapshot: Snapshot, runId: string, now: string): Snapshot {
  const run = snapshot.runs.find((candidate) => candidate.id === runId);
  if (!run?.logLeak || run.logLeak.resolvedAt) return snapshot;
  return { ...snapshot, runs: snapshot.runs.map((candidate) => (candidate.id === runId ? { ...candidate, logLeak: { ...run.logLeak!, resolvedAt: now } } : candidate)) };
}

/** As execuções com segredo no log que ninguém resolveu ainda, as mais novas primeiro. */
export function openLogLeaks(runs: readonly PipelineRun[]): PipelineRun[] {
  return runs.filter((run) => run.logLeak && !run.logLeak.resolvedAt).sort((a, b) => (b.logLeak!.at).localeCompare(a.logLeak!.at));
}
