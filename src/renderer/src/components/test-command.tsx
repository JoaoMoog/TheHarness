import { Check, Pencil } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { RepositoryDef } from '@shared/domain/model';
import { TEST_COMMAND_MAX, cleanTestCommand, testCommandOf, withTestCommand } from '@shared/domain/quality/test-command';
import { Button, Code, TextInput } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * O comando de testes de um repositório, ajustado ali mesmo onde o app avisa
 * que não soube testar (0.36.0). Vem com sugestões tiradas do próprio
 * repositório (package.json, .csproj, pom.xml); guardar vale só para ele, e
 * TESTES_COMANDO continua sendo o padrão dos outros.
 *
 * `open` começa com o campo aberto (o aviso "não achei como testar"); fechado,
 * é só um "Mudar" ao lado do comando que rodou.
 */
export function TestCommandFix({ repositoryName, open: startOpen, onSaved }: { repositoryName: string; open: boolean; onSaved?: () => void }): ReactNode {
  const { api, snapshot, notify } = useApp();
  const repository = snapshot.repositories.find((each) => each.name === repositoryName);
  const [open, setOpen] = useState(startOpen);
  if (!repository) return null;
  if (!open) {
    return (
      <Button size="sm" variant="ghost" icon={<Pencil aria-hidden className="size-3.5" />} aria-label={t.testCommand.changeNamed(repository.name)} onClick={() => setOpen(true)}>
        {t.testCommand.change}
      </Button>
    );
  }
  return <TestCommandForm repository={repository} onDone={() => { setOpen(startOpen); onSaved?.(); }} api={api} notify={notify} current={testCommandOf(snapshot, repository)} />;
}

function TestCommandForm({
  repository,
  current,
  api,
  notify,
  onDone,
}: {
  repository: RepositoryDef;
  current: string | undefined;
  api: ReturnType<typeof useApp>['api'];
  notify: (text: string) => void;
  onDone: () => void;
}): ReactNode {
  const id = useId();
  const [value, setValue] = useState(repository.testCommand ?? current ?? '');
  const [suggestions, setSuggestions] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    void api
      .suggestTestCommands(repository.id)
      .then((found) => {
        if (!alive) return;
        setSuggestions(found);
        // Sem nada escrito ainda: a primeira sugestão já vem no campo.
        setValue((before) => (before.trim() ? before : (found[0] ?? '')));
      })
      .catch(() => alive && setSuggestions([]));
    return () => {
      alive = false;
    };
  }, [api, repository.id]);

  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setBusy(true);
    try {
      await api.saveRepository(withTestCommand(repository, value));
      notify(cleanTestCommand(value) ? t.testCommand.saved(repository.name) : t.testCommand.cleared(repository.name));
      onDone();
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void save(event)} className="flex min-w-0 flex-col gap-2 rounded-md border border-border bg-muted/40 p-3" aria-label={t.testCommand.title(repository.name)} data-testid={`test-command-${repository.id}`}>
      <label htmlFor={id} className="text-sm font-medium">
        {t.testCommand.title(repository.name)}
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <TextInput
          id={id}
          value={value}
          maxLength={TEST_COMMAND_MAX}
          placeholder={t.testCommand.placeholder}
          spellCheck={false}
          className="h-9 min-w-0 flex-1 basis-64 font-mono text-caption"
          onChange={(event) => setValue(event.target.value)}
          aria-describedby={`${id}-hint`}
        />
        <Button type="submit" size="sm" variant="primary" busy={busy} icon={<Check aria-hidden className="size-4" />}>
          {t.testCommand.save}
        </Button>
      </div>
      {suggestions && suggestions.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5 text-caption">
          <span className="text-muted-foreground">{t.testCommand.suggested}</span>
          {suggestions.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              aria-pressed={value === suggestion}
              onClick={() => setValue(suggestion)}
              className="cursor-pointer rounded-md border border-border bg-card px-2 py-0.5 hover:border-border-strong aria-pressed:border-primary aria-pressed:bg-accent"
            >
              <Code>{suggestion}</Code>
            </button>
          ))}
        </div>
      ) : null}
      <p id={`${id}-hint`} className="text-caption text-muted-foreground">
        {suggestions && suggestions.length === 0 ? t.testCommand.noSuggestion : t.testCommand.hint}
      </p>
    </form>
  );
}
