import { ClipboardPaste, Copy, Lock } from 'lucide-react';
import { useId, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { Variable } from '@shared/domain/model';
import { ADVANCED_GROUPS, ADVANCED_VARIABLES, VARIABLES, checkVariable, variableDef } from '@shared/domain/connections/variables';
import { Button, CancelButton, Field, Panel, Pill, Modal, TextArea, TextInput, closeDialogThen } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * Ajustes › Avançado: o pouco que nenhum login nem cartão de Conexões preenche
 * (o proxy, as atualizações, os filtros de produção, a IA local), editado como as
 * variáveis de um arquivo `.env`. Os segredos só vão, e nunca mais aparecem.
 */


/** O nome como escrito num arquivo `.env`, embaixo do nome simples. */
function Name({ id, variable }: { id: string; variable: Variable }): ReactNode {
  return (
    <div className="min-w-0 flex-1 basis-72">
      <h3 id={id} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.9375rem] font-semibold">
        {t.variables.label[variable.name] ?? variable.name}
        {/* Um segredo diz, mais adiante, se está guardado; de onde ele veio não importa. */}
        {variableDef(variable.name)?.secret || (variable.source === 'default' && variableDef(variable.name)?.fallback === undefined) ? null : (
          // Vazio, sem valor padrão, não diz "Padrão": o que aparece no campo é só um exemplo.
          <Pill tone="neutral">{t.variables.source[variable.source]}</Pill>
        )}
      </h3>
      <p className="font-mono text-[0.75rem] text-muted-foreground">{variable.name}</p>
      <p className="mt-1 text-sm text-muted-foreground">{t.variables.hint[variable.name]}</p>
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

  async function copy(): Promise<void> {
    const text = await api.exportVariables();
    await navigator.clipboard?.writeText(text).catch(() => undefined);
    notify(t.variables.copied);
  }

  return (
    <div className="flex max-w-5xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 basis-80 text-sm text-muted-foreground">{t.variables.intro}</p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" icon={<Copy aria-hidden className="size-4" />} onClick={() => void copy()}>
            {t.variables.copy}
          </Button>
          <Button size="sm" icon={<ClipboardPaste aria-hidden className="size-4" />} onClick={() => open({ kind: 'paste-variables' })}>
            {t.variables.paste}
          </Button>
        </div>
      </div>

      {/*
        Só o que nenhum login, cartão de Conexões ou pergunta de Geral preenche
        (veja ADVANCED_VARIABLES): poucos valores, num cartão só, separados pelo assunto.
      */}
      <Panel aria-label={t.variables.title} className="divide-y divide-border">
        {ADVANCED_GROUPS.map((group) => {
          const inGroup = VARIABLES.filter((def) => def.group === group && ADVANCED_VARIABLES.includes(def.name));
          if (inGroup.length === 0) return null;
          return (
            <section key={group} aria-labelledby={`variables-${group}`} className="divide-y divide-border">
              <h2 id={`variables-${group}`} className="bg-muted/50 px-5 py-2 text-sm font-semibold text-muted-foreground">
                {t.variables.advancedGroup[group] ?? t.variables.group[group]}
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
            </section>
          );
        })}
      </Panel>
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
