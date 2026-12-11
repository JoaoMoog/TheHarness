import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { Button, TextInput, cx } from '@/components/kit';
import { Checkbox } from '@/components/ui/checkbox';
import { t } from '@/textos';

/** A partir de quantos repositórios aparece a caixa para filtrar pelo nome. */
const FILTER_FROM = 8;

export interface RepositoryOption {
  /** O que vai em `chosen`: o id do repositório, ou o nome dele quando ainda não há id. */
  value: string;
  name: string;
}

/**
 * Marcar quais repositórios de um projeto o app usa. Projetos grandes têm muitos
 * repositórios esquecidos: os desmarcados somem de tudo que o app faz com código.
 */
export function RepositoryPicker({
  legend,
  options,
  chosen,
  onChange,
}: {
  legend: string;
  options: readonly RepositoryOption[];
  chosen: readonly string[];
  onChange: (chosen: string[]) => void;
}): ReactNode {
  const [query, setQuery] = useState('');
  const filterId = useId();
  const words = t.connections.repositoryPicker;
  const needle = query.trim().toLocaleLowerCase('pt-BR');
  const shown = needle ? options.filter((option) => option.name.toLocaleLowerCase('pt-BR').includes(needle)) : options;
  const marked = options.filter((option) => chosen.includes(option.value)).length;
  // "Marcar todos" e "Desmarcar todos" valem para o que está à vista, quando há um filtro.
  const shownValues = shown.map((option) => option.value);

  return (
    <fieldset className="flex flex-col gap-2 rounded-md border border-border bg-muted/40 px-3.5 py-3">
      <legend className="sr-only">{legend}</legend>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span aria-hidden className="text-sm font-medium">
          {legend}
        </span>
        <span className="text-caption text-muted-foreground" aria-live="polite">
          {words.count(marked, options.length)}
        </span>
      </div>
      <p className="text-caption text-muted-foreground">{words.hint}</p>
      <div className="flex flex-wrap items-center gap-2">
        {options.length >= FILTER_FROM ? (
          <TextInput
            id={filterId}
            aria-label={words.filter}
            placeholder={words.filter}
            className="h-8 max-w-56 flex-1 text-sm"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        ) : null}
        <Button size="sm" variant="ghost" type="button" onClick={() => onChange([...new Set([...chosen, ...shownValues])])}>
          {words.all}
        </Button>
        <Button size="sm" variant="ghost" type="button" onClick={() => onChange(chosen.filter((value) => !shownValues.includes(value)))}>
          {words.none}
        </Button>
      </div>
      {shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">{words.noMatch}</p>
      ) : (
        <ul className="grid max-h-72 gap-1 overflow-y-auto sm:grid-cols-2">
          {shown.map((option) => (
            <li key={option.value}>
              <label
                className={cx(
                  'flex cursor-pointer items-center gap-2.5 rounded-sm px-2 py-1.5 hover:bg-accent',
                  'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-primary',
                )}
              >
                <Checkbox
                  checked={chosen.includes(option.value)}
                  onCheckedChange={(checked) =>
                    onChange(checked === true ? [...chosen, option.value] : chosen.filter((value) => value !== option.value))
                  }
                  className="focus-visible:outline-none"
                />
                <span className="min-w-0 flex-1 truncate font-mono text-caption">{option.name}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </fieldset>
  );
}
