import { magnifierKeys } from '@shared/domain/settings/outside';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { AppProblem } from '@shared/domain/model';
import { Button, ToneIcon } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * Algo errado com o próprio app, mostrado no topo de todas as telas até a
 * pessoa ver: dito com clareza, junto com o que o app fez a respeito.
 */

const keyOf = (problem: AppProblem): string =>
  problem.kind === 'shortcut-taken'
    ? `${problem.kind}-${problem.shortcut}`
    : problem.kind === 'brain-unreadable'
      ? `${problem.kind}-${problem.files.join('|')}`
      : problem.kind;

/** Perda de dados é dita em vermelho; o resto é um alerta. */
const toneOf = (problem: AppProblem): Tone =>
  problem.kind === 'data-unreadable' || problem.kind === 'data-not-kept' || problem.kind === 'data-newer' ? 'danger' : 'warn';

export function Problems(): ReactNode {
  const { snapshot } = useApp();
  // O que foi visto está visto, até o app ser aberto de novo ou o problema voltar.
  const [seen, setSeen] = useState<string[]>([]);
  const shown = snapshot.problems.filter((problem) => !seen.includes(keyOf(problem)));
  if (shown.length === 0) return null;

  const textOf = (problem: AppProblem): string =>
    problem.kind === 'shortcut-taken'
      ? t.problems.shortcutTaken(
          t.problems.shortcutName[problem.shortcut],
          { capture: snapshot.settings.captureShortcut, pause: snapshot.settings.pauseShortcut, magnifier: magnifierKeys(snapshot.settings) }[problem.shortcut],
        )
      : problem.kind === 'brain-unreadable'
        ? t.problems.brainUnreadable(problem.files)
        : t.problems.text[problem.kind];

  return (
    <section aria-label={t.problems.label} className="flex flex-col gap-2">
      {shown.map((problem) => (
        <p
          key={keyOf(problem)}
          role="alert"
          className={
            toneOf(problem) === 'danger'
              ? 'flex flex-wrap items-start gap-x-3 gap-y-2 rounded-md bg-destructive-soft px-4 py-3'
              : 'flex flex-wrap items-start gap-x-3 gap-y-2 rounded-md bg-warning-soft px-4 py-3'
          }
        >
          <ToneIcon tone={toneOf(problem)} className="mt-0.5" />
          <span className="min-w-0 flex-1 basis-72">{textOf(problem)}</span>
          <Button size="sm" onClick={() => setSeen((current) => [...current, keyOf(problem)])}>
            {t.problems.dismiss}
          </Button>
        </p>
      ))}
    </section>
  );
}
