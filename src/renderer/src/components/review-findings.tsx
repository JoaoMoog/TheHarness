import { useState } from 'react';
import type { ReactNode } from 'react';
import { REVIEW_SHOWS, reviewShowsOf, splitFindings, widest, withReviewShows } from '@shared/domain/review/review-filter';
import type { ReviewShows } from '@shared/domain/review/review-filter';
import { Button, Segmented } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

const f = t.dezembro.reviewFilter;
const LABEL: Record<ReviewShows, string> = { all: f.all, 'blockers-and-warnings': f.blockersAndWarnings, blockers: f.blockers };

/**
 * Os achados de uma revisão com o filtro do repositório (ideia 3): "Tudo",
 * "Trava e atenção" ou "Só o que trava". A escolha fica guardada no
 * repositório; o que não aparece fica numa linha "+ 3 de atenção e 7 sugestões
 * recolhidas", que abre.
 */
export function FilteredFindings<T extends { severity: 'blocker' | 'warning' | 'suggestion'; repository?: string }>({
  findings,
  repositories,
  children,
}: {
  findings: readonly T[];
  /** De que repositórios (nome ou id) a revisão fala; sem nenhum, o filtro vale para os dos achados. */
  repositories: readonly string[];
  children: (shown: T[]) => ReactNode;
}): ReactNode {
  const { api, snapshot } = useApp();
  const [opened, setOpened] = useState(false);
  const names = repositories.length > 0 ? repositories : [...new Set(findings.flatMap((each) => (each.repository ? [each.repository] : [])))];
  const defs = names.flatMap((name) => snapshot.repositories.filter((each) => each.id === name || each.name === name));
  const shows = widest(names.map((name) => reviewShowsOf(snapshot.repositories, name)));
  const { shown, hidden, hiddenWarnings, hiddenSuggestions } = splitFindings(findings, shows);

  async function choose(next: ReviewShows): Promise<void> {
    for (const repository of defs) await api.saveRepository(withReviewShows(repository, next));
  }

  return (
    <div className="flex flex-col gap-2">
      {defs.length > 0 && findings.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2" title={f.hint}>
          <span className="text-caption text-muted-foreground">{f.label}</span>
          <Segmented size="sm" label={f.settingsTitle} value={shows} options={REVIEW_SHOWS.map((value) => ({ value, label: LABEL[value] }))} onChange={(next) => void choose(next)} />
        </div>
      ) : null}
      {shown.length > 0 ? children(shown) : null}
      {hidden.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <p className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
            <span>+ {f.hidden(hiddenWarnings, hiddenSuggestions)}</span>
            <Button size="sm" variant="ghost" aria-expanded={opened} onClick={() => setOpened(!opened)}>
              {opened ? f.hideAgain : f.showHidden}
            </Button>
          </p>
          {opened ? children(hidden) : null}
        </div>
      ) : null}
    </div>
  );
}
