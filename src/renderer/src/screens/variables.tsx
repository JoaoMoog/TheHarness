import { ClipboardPaste, Copy, Lock, Search } from 'lucide-react';
import { matches } from '@shared/kernel/page';
import { QUESTION_VARIABLES } from '@shared/domain/settings/questions';
import { useId, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { Variable } from '@shared/domain/model';
import { VARIABLES, VARIABLE_GROUPS, checkVariable, variableDef } from '@shared/domain/connections/variables';
import { Button, CancelButton, Field, Panel, Pill, Modal, TextArea, TextInput, closeDialogThen } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * Ajustes › Administração: o que o app usa para se conectar, editado como as
 * variáveis de um arquivo `.env`. "Conectar" preenche essas variáveis; a pessoa
 * pode mudar qualquer uma. Os segredos só vão, e nunca mais aparecem.
 */


/** O nome como escrito num arquivo `.env`, embaixo do nome simples. */
function Name({ id, variable }: { id: string; variable: Variable }): ReactNode {
  return (
    <div className="min-w-0 flex-1 basis-72">
      <h3 id={id} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.9375rem] font-semibold">
        {t.variables.label[variable.name] ?? variable.name}
        {/* Um segredo diz, mais adiante, se está guardado; de onde ele veio não importa. */}
        {variableDef(variable.name)?.secret ? null : <Pill tone="neutral">{t.variables.source[variable.source]}</Pill>}
      </h3>
      <p className="font-mono text-[0.75rem] text-muted-foreground">{variable.name}</p>
      <p className="mt-1 text-sm text-muted-foreground">{t.variables.hint[variable.name]}</p>
      {QUESTION_VARIABLES.includes(variable.name) ? (
        <p className="mt-1 text-caption text-muted-foreground">
          {t.variables.alsoAsked}{' '}
          <a href="#ajustes" className="font-medium text-primary hover:underline">
            {t.questions.ask[variable.name]}
          </a>
        </p>
      ) : null}
    </div>
  );
}

function PlainRow({ variable }: { variable: Variable }): ReactNode {
  const { api, notify } = useApp();
  const def = variableDef(variable.name);
  const shown = variable.source === 'default' ? '' : (variable.value ?? '');
  const [draft, setDraft] = useState(shown);
  const [problem, setProblem] = useState<string | null>(null);
  const labelId = useId();
  const problemId = useId();
  const dirty = draft.trim() !== shown;
  const label = t.variables.label[variable.name] ?? variable.name;

  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!dirty) return;
    if (!draft.trim()) {
      await api.setVariable(variable.name, null);
      setProblem(null);
      notify(t.variables.cleared(label));
      return;
    }
    const checked = checkVariable(variable.name, draft);
    if ('problem' in checked) {
      const options = variableDef(variable.name)?.options;
      setProblem(checked.problem === 'not-an-option' && options ? t.variables.notAnOption(options) : t.variables.problem[checked.problem]);
      return;
    }
    setProblem(null);
    await api.setVariable(variable.name, checked.value);
    setDraft(checked.value);
    notify(t.variables.saved(label));
  }

  async function clear(): Promise<void> {
    await api.setVariable(variable.name, null);
    setDraft('');
    setProblem(null);
    notify(t.variables.cleared(label));
  }

  return (
    <form onSubmit={save} role="group" aria-labelledby={labelId} className="flex flex-wrap items-start justify-between gap-x-8 gap-y-3 px-5 py-4">
      <Name id={labelId} variable={variable} />
      <div className="flex w-full max-w-md flex-col gap-1.5 sm:w-auto sm:min-w-[26rem]">
        <div className="flex items-center gap-2">
          <TextInput
            aria-labelledby={labelId}
            aria-describedby={problem ? problemId : undefined}
            aria-invalid={problem ? true : undefined}
            className="min-w-0 flex-1 font-mono text-caption"
            value={draft}
            placeholder={def?.fallback ? `${def.fallback} (${t.variables.auto})` : def?.example}
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => setDraft(event.target.value)}
          />
          <Button size="sm" type="submit" variant={dirty ? 'primary' : 'secondary'} disabled={!dirty}>
            {t.common.save}
          </Button>
        </div>
        {variable.source !== 'default' ? (
          <p>
            <Button size="sm" variant="ghost" aria-label={t.variables.clearNamed(label)} onClick={() => void clear()}>
              {t.variables.clear}
            </Button>
          </p>
        ) : null}
        <p id={problemId} aria-live="polite" className="text-caption text-destructive empty:hidden">
          {problem}
        </p>
      </div>
    </form>
  );
}

function SecretRow({ variable }: { variable: Variable }): ReactNode {
  const { api, notify } = useApp();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const labelId = useId();
  const label = t.variables.label[variable.name] ?? variable.name;
  const canKeep = Boolean(api.setSecret);

  async function keep(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!api.setSecret || !draft.trim()) return;
    const value = draft.trim();
    // Some da tela na hora, guardado ou não: nunca mais é mostrado.
    setDraft('');
    setEditing(false);
    try {
      await api.setSecret(variable.name, value);
      notify(t.variables.secretSaved(label));
    } catch {
      notify(t.variables.secretNotKept);
    }
  }

  async function clear(): Promise<void> {
    if (!api.setSecret) return;
    await api.setSecret(variable.name, null);
    notify(t.variables.cleared(label));
  }

  return (
    <div role="group" aria-labelledby={labelId} className="flex flex-wrap items-start justify-between gap-x-8 gap-y-3 px-5 py-4">
      <Name id={labelId} variable={variable} />
      <div className="flex w-full max-w-md flex-col gap-2 sm:w-auto sm:min-w-[26rem]">
        {editing ? (
          <form onSubmit={keep} className="flex items-center gap-2">
            <TextInput
              type="password"
              aria-labelledby={labelId}
              className="min-w-0 flex-1 font-mono text-caption"
              placeholder={t.variables.secretPlaceholder}
              autoComplete="off"
              autoFocus
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
            <Button size="sm" type="submit" variant="primary" disabled={!draft.trim()}>
              {t.variables.keep}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => (setEditing(false), setDraft(''))}>
              {t.common.cancel}
            </Button>
          </form>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex flex-1 items-center gap-1.5 text-sm text-muted-foreground">
              <Lock aria-hidden className="size-4 shrink-0" />
              {variable.set ? t.variables.secretSet : t.variables.secretEmpty}
            </span>
            {canKeep ? (
              <>
                <Button size="sm" aria-label={`${variable.set ? t.variables.change : t.variables.keep}: ${label}`} onClick={() => setEditing(true)}>
                  {variable.set ? t.variables.change : t.variables.keep}
                </Button>
                {variable.set ? (
                  <Button size="sm" variant="ghost" aria-label={t.variables.clearNamed(label)} onClick={() => void clear()}>
                    {t.variables.clear}
                  </Button>
                ) : null}
              </>
            ) : null}
          </div>
        )}
        {canKeep ? null : <p className="text-caption text-muted-foreground">{t.variables.secretOnlyDesktop}</p>}
      </div>
    </div>
  );
}

export function VariablesPanel(): ReactNode {
  const { api, snapshot, open, notify } = useApp();
  const [query, setQuery] = useState('');
  const searchId = useId();
  // Procura pelo nome técnico, pelo nome simples, pela explicação e pela pergunta de Geral.
  const found = (name: string): boolean =>
    matches(query, name, t.variables.label[name], t.variables.hint[name], t.questions.ask[name]);
  const shown = VARIABLES.filter((def) => found(def.name)).length;

  async function copy(): Promise<void> {
    const text = await api.exportVariables();
    await navigator.clipboard?.writeText(text).catch(() => undefined);
    notify(t.variables.copied);
  }

  return (
    <div className="flex max-w-5xl flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 flex-1 basis-80">
          <h2 className="text-xl font-semibold">{t.variables.title}</h2>
          <p className="mt-1 text-muted-foreground">{t.variables.intro}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" icon={<Copy aria-hidden className="size-4" />} onClick={() => void copy()}>
            {t.variables.copy}
          </Button>
          <Button size="sm" icon={<ClipboardPaste aria-hidden className="size-4" />} onClick={() => open({ kind: 'paste-variables' })}>
            {t.variables.paste}
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <label htmlFor={searchId} className="sr-only">
          {t.variables.search}
        </label>
        <div className="relative w-full max-w-md">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <TextInput
            id={searchId}
            type="search"
            value={query}
            placeholder={t.variables.search}
            onChange={(event) => setQuery(event.target.value)}
            className="w-full pl-9"
          />
        </div>
        <p aria-live="polite" className="text-caption text-muted-foreground">
          {query.trim() ? t.variables.found(shown, VARIABLES.length) : t.variables.total(VARIABLES.length)}
        </p>
      </div>

      {VARIABLE_GROUPS.map((group) => {
        const inGroup = VARIABLES.filter((def) => def.group === group && found(def.name));
        if (inGroup.length === 0) return null;
        return (
          <Panel key={group} aria-labelledby={`variables-${group}`} className="divide-y divide-border">
            <h2 id={`variables-${group}`} className="px-5 py-3.5 text-base font-semibold">
              {t.variables.group[group]}
            </h2>
            {inGroup.map((def) => {
              const variable = snapshot.variables.find((candidate) => candidate.name === def.name);
              if (!variable) return null;
              return def.secret ? (
                <SecretRow key={def.name} variable={variable} />
              ) : (
                <PlainRow key={`${def.name}-${variable.source}-${variable.value ?? ''}`} variable={variable} />
              );
            })}
          </Panel>
        );
      })}
    </div>
  );
}

/** Recebe uma configuração que um colega copiou, ou um arquivo `.env`. Os segredos que vierem nela ficam de fora. */
export function PasteVariablesDialog(): ReactNode {
  const { api, close, notify } = useApp();
  const formId = useId();
  const [text, setText] = useState('');

  async function apply(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const form = event.currentTarget;
    const { applied, skipped } = await api.importVariables(text);
    notify(t.variables.pasted(applied, skipped));
    closeDialogThen(form, () => undefined);
  }

  return (
    <Modal
      title={t.variables.pasteTitle}
      onClose={close}
      footer={
        <>
          <CancelButton />
          <Button variant="primary" type="submit" form={formId} disabled={!text.trim()}>
            {t.variables.apply}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={apply} className="flex flex-col gap-4">
        <Field label={t.variables.pasteLabel} hint={t.variables.pasteHint} htmlFor={`${formId}-text`}>
          <TextArea
            id={`${formId}-text`}
            data-autofocus
            className="min-h-48 font-mono text-caption"
            spellCheck={false}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </Field>
      </form>
    </Modal>
  );
}
