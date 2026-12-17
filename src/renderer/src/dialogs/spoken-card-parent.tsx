import { Check, ChevronRight, Plus, Search, Sparkles, Unlink, X } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import type { ReactNode } from 'react';
import { cardLevel, parentMatches, parentsThatFit, sharedWords } from '@shared/domain/tasks/board-pattern';
import type { ParentOption, SpokenCard, SpokenDraft, SpokenParent } from '@shared/domain/tasks/spoken-cards';
import { Button, TextInput, cx } from '@/components/kit';
import { LevelDot } from '@/components/card-tree';
import { Spinner } from '@/components/ui/spinner';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * "Onde fica este card?" (17/12, desenho escolhido pelo João: sugestão +
 * colunas). No alto, o tamanho do trabalho em quatro botões (Iniciativa,
 * Épico, Feature, História); abaixo, o melhor lugar com a trilha inteira e um
 * clique para confirmar, mais dois parecidos e o card de cima novo que a IA
 * propôs. Quando nada disso serve, "Procurar outro lugar" abre colunas
 * (Iniciativas › Épicos › Features) para descer clicando, e a busca acha
 * pelo número ou nome, também no Azure.
 */

const s = t.spoken;
/** Quantos parecidos aparecem abaixo do melhor lugar. */
const OTHERS_SHOWN = 2;
/** Quantos achados da busca e quantos itens por coluna antes de "Mais". */
const PAGE = 8;

/** Os níveis que a pessoa escolhe com um clique, do maior para o menor. */
const LEVELS = [4, 3, 2, 1] as const;
type Level = (typeof LEVELS)[number];

/** O tipo do projeto para cada nível: no das histórias, a história (não o Bug). */
export function typeForLevel(types: readonly string[], level: Level): string | undefined {
  const same = types.filter((type) => cardLevel(type) === level);
  if (level !== 1) return same[0];
  return same.find((type) => /user story|hist[oó]ria|product backlog item|requirement|requisito/i.test(type)) ?? same.find((type) => !/bug|defeito/i.test(type)) ?? same[0];
}

/** Os cards lidos com o rascunho e os achados no Azure, sem repetir. */
function mergeParents(first: readonly ParentOption[], more: readonly ParentOption[]): ParentOption[] {
  if (more.length === 0) return [...first];
  const known = new Set(first.map((each) => each.id));
  return [...first, ...more.filter((each) => !known.has(each.id))];
}

/** A trilha de um card de cima, da raiz até ele. */
function trailOf(id: number, byId: ReadonlyMap<number, ParentOption>): ParentOption[] {
  const out: ParentOption[] = [];
  const seen = new Set<number>();
  for (let at = byId.get(id); at && !seen.has(at.id); at = at.parentId !== undefined ? byId.get(at.parentId) : undefined) {
    seen.add(at.id);
    out.unshift(at);
  }
  return out;
}

/** Se `id` está debaixo de `ancestor` (filho, neto...). */
function isUnder(id: number, ancestor: number, byId: ReadonlyMap<number, ParentOption>): boolean {
  return trailOf(id, byId).some((each) => each.id === ancestor && each.id !== id);
}

/** O tamanho do trabalho: quatro botões com a cor de cada nível. */
export function LevelPicker({ card, types, onChange }: { card: SpokenCard; types: readonly string[]; onChange: (next: SpokenCard) => void }): ReactNode {
  const offered = LEVELS.flatMap((level) => {
    const type = typeForLevel(types, level);
    return type ? [{ level, type }] : [];
  });
  if (offered.length < 2) return null;
  const now = cardLevel(card.type || typeForLevel(types, 1) || 'User Story');
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-caption text-muted-foreground" id={`level-${card.id}`}>
        {s.levelLabel}
      </span>
      <div role="radiogroup" aria-labelledby={`level-${card.id}`} className="grid grid-cols-2 gap-1.5 sm:grid-cols-4" data-testid="spoken-level">
        {offered.map(({ level, type }) => {
          const on = now === level;
          return (
            <button
              key={level}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange({ ...card, type })}
              className={cx(
                'inline-flex min-h-11 items-center justify-center gap-2 rounded-md border px-2 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                on ? 'border-primary bg-accent font-semibold text-foreground' : 'border-border bg-card text-muted-foreground hover:text-foreground',
              )}
            >
              <LevelDot type={type} className="size-2.5" />
              {s.levelName[level]}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Uma trilha em pílulas: Iniciativa › Épico › Feature (› este card). */
function Trail({ trail, tail }: { trail: readonly ParentOption[]; tail?: string }): ReactNode {
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-1 text-sm">
      {trail.map((each, index) => (
        <span key={each.id} className="inline-flex min-w-0 items-center gap-1">
          {index > 0 ? <ChevronRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" /> : null}
          <span className={cx('inline-flex min-w-0 items-center gap-1.5 rounded-md border border-border bg-background px-2 py-1', index === trail.length - 1 && 'font-semibold')}>
            <LevelDot type={each.type} />
            <span className="truncate">{index === trail.length - 1 ? `#${each.id} ${each.title}` : each.title}</span>
          </span>
        </span>
      ))}
      {tail ? (
        <span className="inline-flex items-center gap-1">
          <ChevronRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="rounded-md border border-dashed border-border-strong px-2 py-1 text-muted-foreground">{tail}</span>
        </span>
      ) : null}
    </span>
  );
}

/** Uma linha que escolhe um lugar: a bolinha do nível, o título e, à direita, onde ele mora. */
function PlaceRow({ option, inside, chosen, onPick }: { option: ParentOption; inside?: string | undefined; chosen: boolean; onPick: () => void }): ReactNode {
  return (
    <button
      type="button"
      aria-pressed={chosen}
      onClick={onPick}
      data-parent-option={option.id}
      className={cx(
        'flex min-h-11 w-full min-w-0 items-center gap-2 rounded-md border px-3 py-1.5 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        chosen ? 'border-primary bg-accent font-semibold' : 'border-border bg-card hover:bg-accent/60',
      )}
    >
      <LevelDot type={option.type} />
      <span className="min-w-0 flex-1 truncate">
        #{option.id} {option.title}
      </span>
      {inside ? <span className="hidden max-w-[45%] truncate text-caption text-muted-foreground sm:inline">{inside}</span> : null}
      {chosen ? <Check aria-hidden className="size-4 shrink-0 text-success" /> : null}
    </button>
  );
}

export function ParentPicker({
  card,
  before,
  draft,
  onChange,
  onPropose,
}: {
  card: SpokenCard;
  /** Os cards do rascunho que vêm antes deste: podem ser o pai dele. */
  before: readonly SpokenCard[];
  draft: SpokenDraft;
  onChange: (next: SpokenCard) => void;
  /** Põe antes deste um card de cima novo (proposto), dentro de `parentId`, e este dentro dele. */
  onPropose?: ((type: string, parentId: number | undefined) => void) | undefined;
}): ReactNode {
  const { api } = useApp();
  const id = useId();
  const [query, setQuery] = useState('');
  const [remote, setRemote] = useState<ParentOption[]>([]);
  const [searching, setSearching] = useState(false);
  const [found, setFound] = useState(PAGE);
  const [browsing, setBrowsing] = useState(false);

  // A busca vai também ao Azure: o card de cima que não veio na lista lida (de outra área, antigo) aparece pelo número ou nome.
  useEffect(() => {
    const text = query.trim();
    if (draft.goes !== 'azure' || text.replace(/#/g, '').length < 2) return;
    let live = true;
    const timer = setTimeout(() => {
      setSearching(true);
      api
        .searchSpokenParents({ ...(draft.systemId ? { systemId: draft.systemId } : {}), text })
        .then((more) => {
          if (live) setRemote((current) => mergeParents(current, more));
        })
        .catch(() => undefined)
        .finally(() => live && setSearching(false));
    }, 400);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [api, draft.goes, draft.systemId, query]);

  const every = mergeParents(draft.parents, remote);
  const byId = new Map(every.map((each) => [each.id, each]));
  const choosable = every.filter((each) => !each.closed);
  const level = cardLevel(card.type || 'User Story');
  const ranked = parentsThatFit(card.type || 'User Story', card.title, choosable);
  const set = (parent: SpokenParent | undefined): void => {
    const { parent: _old, ...rest } = card;
    onChange(parent ? { ...rest, parent } : rest);
  };
  const pick = (option: ParentOption): void => set({ kind: 'card', id: option.id });
  const chosenId = card.parent?.kind === 'card' ? card.parent.id : undefined;
  const chosenDraft = card.parent?.kind === 'draft' ? before.find((each) => each.id === (card.parent as { id: string }).id) : undefined;
  const chosen = chosenId !== undefined ? byId.get(chosenId) : undefined;
  // O melhor lugar: o que está escolhido (pela IA ou pela pessoa); sem escolha, o mais parecido do nível certo.
  const best = chosen ?? (chosenDraft ? undefined : ranked[0]);
  const insideOf = (option: ParentOption): string | undefined => (option.parentId !== undefined ? byId.get(option.parentId)?.title : undefined);
  const others = ranked.filter((each) => each.id !== best?.id).slice(0, OTHERS_SHOWN);
  // Os cards de antes do rascunho também podem ser o pai (o card de cima que a IA propôs, ou um que a pessoa juntou).
  const proposals = before.filter((each) => each.id !== chosenDraft?.id);
  const proposedAbove = before.some((each) => cardLevel(each.type || 'User Story') > level);
  const words = best ? sharedWords(card.title, best.title) : [];
  // O nível logo acima, para "Feature nova aqui".
  const aboveType = typeForLevel(draft.types, Math.min(4, level + 1) as Level);
  // Onde a Feature nova mora: no Épico do melhor lugar (ou nele, se ele já é o Épico).
  const homeId = best && cardLevel(best.type) > level + 1 ? best.id : best?.parentId;

  const text = query.trim();
  const results = text ? [...ranked, ...choosable.filter((each) => !ranked.includes(each))].filter((each) => parentMatches(each, text)) : [];

  return (
    <div className="flex flex-col gap-2.5" data-testid="spoken-parent" data-parent={card.parent ? (card.parent.kind === 'draft' ? `d:${card.parent.id}` : `c:${card.parent.id}`) : ''}>
      <span className="text-sm font-medium" id={`${id}-title`}>
        {s.parent}
      </span>

      {chosenDraft ? (
        <div className="flex flex-col gap-2 rounded-lg border-2 border-primary/60 bg-card p-3" data-testid="spoken-parent-best">
          <span className="inline-flex items-center gap-1.5 text-caption font-semibold">
            <Sparkles aria-hidden className="size-3.5" />
            {s.parentBest}
          </span>
          <span className="flex min-w-0 flex-wrap items-center gap-1 text-sm">
            {chosenDraft.parent?.kind === 'card' && byId.get(chosenDraft.parent.id) ? <Trail trail={trailOf(chosenDraft.parent.id, byId)} /> : null}
            <span className="inline-flex min-w-0 items-center gap-1">
              {chosenDraft.parent?.kind === 'card' ? <ChevronRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" /> : null}
              <span className="inline-flex min-w-0 items-center gap-1.5 rounded-md border border-dashed border-primary/60 px-2 py-1 font-semibold">
                <LevelDot type={chosenDraft.type || 'Feature'} />
                <span className="truncate">{chosenDraft.title}</span>
                {chosenDraft.proposed ? <span className="rounded-full bg-primary/15 px-2 py-0.5 text-caption font-medium">{s.proposed}</span> : null}
              </span>
            </span>
            <span className="inline-flex items-center gap-1">
              <ChevronRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="rounded-md border border-dashed border-border-strong px-2 py-1 text-muted-foreground">{s.parentThis}</span>
            </span>
          </span>
        </div>
      ) : best ? (
        <div className={cx('flex flex-col gap-3 rounded-lg border-2 bg-card p-3', chosen ? 'border-primary/60' : 'border-dashed border-border-strong')} data-testid="spoken-parent-best">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-caption font-semibold">
              <Sparkles aria-hidden className="size-3.5" />
              {chosen ? s.parentBest : s.parentLikely}
            </span>
            {words.length > 0 ? <span className="text-caption text-muted-foreground">{s.parentWhy(words)}</span> : null}
          </div>
          <Trail trail={trailOf(best.id, byId)} tail={s.parentThis} />
          {chosen ? null : (
            <Button variant="primary" size="sm" className="self-start" icon={<Check aria-hidden className="size-4" />} onClick={() => pick(best)}>
              {s.parentUse}
            </Button>
          )}
        </div>
      ) : (
        <p className="rounded-lg border border-dashed border-border-strong px-3 py-2.5 text-sm text-muted-foreground">{s.parentNothing}</p>
      )}

      {others.length > 0 || proposals.length > 0 || (aboveType && onPropose && level < 4) ? (
        <div className="flex flex-col gap-1.5">
          <span className="text-caption text-muted-foreground">{s.parentOthers}</span>
          {others.map((option) => (
            <PlaceRow key={option.id} option={option} inside={insideOf(option)} chosen={chosenId === option.id} onPick={() => pick(option)} />
          ))}
          {proposals.map((other) => {
            const on = chosenDraft?.id === other.id;
            return (
              <button
                key={other.id}
                type="button"
                aria-pressed={on}
                onClick={() => set({ kind: 'draft', id: other.id })}
                className={cx(
                  'flex min-h-11 w-full items-center gap-2 rounded-md border border-dashed px-3 py-1.5 text-left text-sm',
                  on ? 'border-primary bg-accent font-semibold' : 'border-border-strong hover:bg-accent/60',
                )}
              >
                <LevelDot type={other.type || 'Feature'} />
                <span className="min-w-0 flex-1 truncate">{s.parentDraft(before.indexOf(other) + 1, other.title)}</span>
                {other.proposed ? <span className="rounded-full bg-primary/15 px-2 py-0.5 text-caption font-medium">{s.proposed}</span> : null}
              </button>
            );
          })}
          {aboveType && onPropose && level < 4 && !proposedAbove ? (
            <button
              type="button"
              onClick={() => onPropose(aboveType, homeId)}
              className="flex min-h-11 w-full items-center gap-2 rounded-md border border-dashed border-border-strong px-3 py-1.5 text-left text-sm text-muted-foreground hover:bg-accent/60 hover:text-foreground"
              data-testid="spoken-parent-propose"
            >
              <Plus aria-hidden className="size-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{s.parentNewHere(Math.min(4, level + 1) as 2 | 3 | 4, homeId !== undefined ? byId.get(homeId)?.title : undefined)}</span>
              <span className="rounded-full bg-primary/15 px-2 py-0.5 text-caption font-medium">{s.proposed}</span>
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-48 flex-1">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <TextInput
            type="search"
            aria-label={s.parentSearch}
            placeholder={draft.goes === 'azure' ? s.parentSearchAzure : s.parentSearch}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setFound(PAGE);
            }}
            className="h-11 pl-9"
          />
        </div>
        <Button aria-expanded={browsing} onClick={() => setBrowsing((open) => !open)} icon={browsing ? <X aria-hidden className="size-4" /> : <ChevronRight aria-hidden className="size-4" />}>
          {browsing ? s.parentBrowseClose : s.parentBrowse}
        </Button>
        {card.parent ? (
          <Button variant="ghost" aria-label={s.parentNone} title={s.parentNone} onClick={() => set(undefined)} icon={<Unlink aria-hidden className="size-4" />} />
        ) : null}
      </div>

      {text ? (
        <div className="flex flex-col gap-1.5" data-testid="spoken-parent-results">
          <span className="inline-flex items-center gap-1.5 text-caption text-muted-foreground" aria-live="polite">
            {searching ? <Spinner /> : null}
            {searching ? s.parentSearching : s.parentFound(results.length)}
          </span>
          {results.slice(0, found).map((option) => (
            <PlaceRow key={option.id} option={option} inside={insideOf(option)} chosen={chosenId === option.id} onPick={() => pick(option)} />
          ))}
          {results.length > found ? (
            <Button variant="ghost" size="sm" className="self-start" onClick={() => setFound((n) => n + PAGE)}>
              {s.parentMore(results.length - found)}
            </Button>
          ) : null}
        </div>
      ) : null}

      {browsing ? <Columns every={every} byId={byId} level={level} chosenId={chosenId} start={chosen ?? best} onPick={(option) => { pick(option); setBrowsing(false); }} /> : null}
    </div>
  );
}

/**
 * "Procurar outro lugar": colunas dos níveis acima do card (Iniciativas ›
 * Épicos › Features), cada uma com o número de cards dentro; clicar desce.
 * A coluna logo acima do card escolhe com um clique; nas outras, "Fica aqui"
 * no rodapé escolhe o que está marcado.
 */
function Columns({
  every,
  byId,
  level,
  chosenId,
  start,
  onPick,
}: {
  every: readonly ParentOption[];
  byId: ReadonlyMap<number, ParentOption>;
  level: number;
  chosenId: number | undefined;
  start: ParentOption | undefined;
  onPick: (option: ParentOption) => void;
}): ReactNode {
  const levels = ([4, 3, 2] as const).filter((each) => each > level && every.some((option) => !option.closed && cardLevel(option.type) === each));
  // Abre já na trilha do melhor lugar, para a pessoa ver os vizinhos dele.
  const [picked, setPicked] = useState<Record<number, number | undefined>>(() => {
    const out: Record<number, number | undefined> = {};
    if (start) for (const each of trailOf(start.id, byId)) out[cardLevel(each.type)] = each.id;
    return out;
  });
  const [limits, setLimits] = useState<Record<number, number>>({});
  if (levels.length === 0) return <p className="text-sm text-muted-foreground">{s.parentNothing}</p>;
  const itemsOf = (column: number): ParentOption[] => {
    const at = levels[column]!;
    const above = levels.slice(0, column).map((each) => picked[each]).filter((each): each is number => each !== undefined).pop();
    return every
      .filter((option) => !option.closed && cardLevel(option.type) === at && (above === undefined || isUnder(option.id, above, byId)))
      .sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
  };
  const deepest = [...levels].reverse().map((each) => picked[each]).find((each) => each !== undefined);
  const target = deepest !== undefined ? byId.get(deepest) : undefined;
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border bg-card p-2" data-testid="spoken-parent-columns">
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${levels.length}, minmax(0, 1fr))` }}>
        {levels.map((at, column) => {
          const items = itemsOf(column);
          const limit = limits[at] ?? PAGE;
          const last = column === levels.length - 1;
          return (
            <div key={at} className="flex min-w-0 flex-col gap-1" role="group" aria-label={s.levelPlural[at as 2 | 3 | 4]}>
              <span className="inline-flex items-center gap-1.5 px-1 py-1 text-caption font-semibold text-muted-foreground">
                <LevelDot type={levelSample[at as 2 | 3 | 4]} />
                {s.levelPlural[at as 2 | 3 | 4]} · {items.length}
              </span>
              {items.slice(0, limit).map((option) => {
                const on = picked[at] === option.id || (last && chosenId === option.id);
                const inside = column < levels.length - 1 ? every.filter((each) => !each.closed && each.parentId === option.id).length : undefined;
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={on}
                    data-column-option={option.id}
                    onClick={() => {
                      if (last) {
                        onPick(option);
                        return;
                      }
                      setPicked((current) => {
                        const next: Record<number, number | undefined> = { ...current, [at]: current[at] === option.id ? undefined : option.id };
                        for (const below of levels.slice(column + 1)) delete next[below];
                        return next;
                      });
                    }}
                    className={cx(
                      'flex min-h-11 min-w-0 items-center gap-1.5 rounded-md border px-2 text-left text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                      on ? 'border-primary bg-accent font-semibold' : 'border-transparent hover:bg-accent/60',
                    )}
                  >
                    <span className="min-w-0 flex-1 truncate" title={option.title}>
                      {last ? `#${option.id} ` : ''}
                      {option.title}
                    </span>
                    {inside !== undefined ? <span className="shrink-0 text-caption text-muted-foreground">{inside}</span> : null}
                    {!last ? <ChevronRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" /> : null}
                  </button>
                );
              })}
              {items.length > limit ? (
                <button type="button" className="min-h-9 rounded-md px-2 text-left text-caption text-primary hover:underline" onClick={() => setLimits((current) => ({ ...current, [at]: limit + PAGE }))}>
                  {s.parentMore(items.length - limit)}
                </button>
              ) : null}
              {items.length === 0 ? <span className="px-2 text-caption text-muted-foreground">{s.parentEmptyColumn}</span> : null}
            </div>
          );
        })}
      </div>
      {target && cardLevel(target.type) !== levels[levels.length - 1] ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-2">
          <span className="min-w-0 flex-1">
            <Trail trail={trailOf(target.id, byId)} />
          </span>
          <Button size="sm" variant="primary" icon={<Check aria-hidden className="size-4" />} onClick={() => onPick(target)}>
            {s.parentUse}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** Um tipo de exemplo por nível, só para a cor da bolinha no título da coluna. */
const levelSample = { 4: 'Initiative', 3: 'Epic', 2: 'Feature' } as const;
