import { useEffect, useId, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { FormEvent, ReactNode } from 'react';
import { QUESTION_GROUPS, answersOf, checkAnswer, currentAnswer } from '@shared/domain/settings/questions';
import type { Question, QuestionGroupId } from '@shared/domain/settings/questions';
import { Button, MoreOptions, Panel, TextInput, cx } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

const q = t.questions;

/** "Voltar ao padrão", só quando a resposta não é a de fábrica. */
function BackToDefault({ question, changed }: { question: Question; changed: boolean }): ReactNode {
  const { api, notify } = useApp();
  if (!changed) return null;
  return (
    <Button
      size="sm"
      variant="ghost"
      icon={<RotateCcw aria-hidden className="size-3.5" />}
      aria-label={q.backToDefaultNamed(q.ask[question.variable] ?? question.variable)}
      onClick={() => {
        void api.setVariable(question.variable, null);
        notify(q.restored);
      }}
    >
      {q.backToDefault}
    </Button>
  );
}

/** Uma pergunta de escolha: as respostas prontas uma embaixo da outra, a do padrão marcada. */
function ChoiceQuestion({ question }: { question: Extract<Question, { kind: 'choice' }> }): ReactNode {
  const { api, snapshot, notify } = useApp();
  const name = useId();
  const titleId = useId();
  const { value, changed } = currentAnswer(snapshot.variables, question.variable);
  const labels = q.answer[question.variable] ?? {};
  return (
    <fieldset className="flex min-w-0 flex-col gap-2.5 px-5 py-4" aria-describedby={`${titleId}-why`}>
      <legend id={titleId} className="sr-only">
        {q.ask[question.variable]}
      </legend>
      <QuestionTitle question={question} />
      <div className="flex flex-col gap-1.5" role="presentation">
        {answersOf(question).map((answer) => {
          const checked = answer.value.toLowerCase() === value.toLowerCase();
          return (
            <label
              key={answer.value}
              className={cx(
                'flex min-h-9 cursor-pointer items-center gap-3 rounded-md border px-3 py-1.5 text-sm',
                'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring',
                checked ? 'border-primary bg-accent text-foreground' : 'border-border hover:border-border-strong',
              )}
            >
              <input
                type="radio"
                name={name}
                value={answer.value}
                checked={checked}
                onChange={() => {
                  const checkedAnswer = checkAnswer(question, answer.value);
                  if (!('value' in checkedAnswer)) return;
                  void api.setVariable(question.variable, checkedAnswer.value);
                  notify(q.saved);
                }}
                className="size-4 shrink-0 accent-primary"
              />
              <span className="min-w-0 flex-1">{labels[answer.value] ?? answer.value}</span>
              {answer.isDefault ? <span className="shrink-0 text-caption text-muted-foreground">{q.isDefault}</span> : null}
            </label>
          );
        })}
      </div>
      <div className="-my-1 flex flex-wrap items-center gap-2 empty:hidden">
        <BackToDefault question={question} changed={changed} />
      </div>
    </fieldset>
  );
}

/** Uma pergunta de número: o campo, a unidade e, embaixo, o que o número quer dizer ("100 créditos (US$ 1,00)"). */
function NumberQuestion({ question }: { question: Extract<Question, { kind: 'number' }> }): ReactNode {
  const { api, snapshot, notify } = useApp();
  const { value, changed } = currentAnswer(snapshot.variables, question.variable);
  const [draft, setDraft] = useState(value);
  const [problem, setProblem] = useState<string | null>(null);
  const inputId = useId();
  const problemId = useId();
  // Mudou em outro lugar (no Avançado, ou "Voltar ao padrão"): o campo acompanha.
  useEffect(() => setDraft(value), [value]);
  const dirty = draft.trim() !== value;
  const shown = Number(dirty ? draft : value);

  function save(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (!dirty) return;
    const checked = checkAnswer(question, draft);
    if (!('value' in checked)) {
      setProblem(checked.problem === 'not-a-number' ? q.problem['not-a-number'](question.min, question.max) : q.problem[checked.problem]);
      return;
    }
    setProblem(null);
    void api.setVariable(question.variable, checked.value);
    notify(q.saved);
  }

  return (
    <form onSubmit={save} noValidate className="flex flex-col gap-3 px-5 py-4">
      <QuestionTitle question={question} htmlFor={inputId} />
      <div className="flex flex-wrap items-center gap-2">
        <TextInput
          id={inputId}
          type="number"
          inputMode="numeric"
          min={question.min}
          max={question.max}
          value={draft}
          aria-describedby={problem ? problemId : `${inputId}-meaning`}
          aria-invalid={problem ? true : undefined}
          onChange={(event) => setDraft(event.target.value)}
          className="w-28 tabular-nums"
        />
        <span className="text-sm text-muted-foreground">{q.unitWord[question.unit]}</span>
        <Button size="sm" type="submit" variant={dirty ? 'primary' : 'secondary'} disabled={!dirty}>
          {t.common.save}
        </Button>
        <BackToDefault question={question} changed={changed} />
      </div>
      <p id={`${inputId}-meaning`} className="text-caption text-muted-foreground empty:hidden">
        {Number.isInteger(shown) ? meaningOf(question.unit, shown) : null}
      </p>
      <p id={problemId} aria-live="polite" className="-mt-2 text-caption text-destructive empty:hidden">
        {problem}
      </p>
    </form>
  );
}

/**
 * O que o número quer dizer, só quando diz mais que o campo e a unidade ao
 * lado dele: "100 créditos (US$ 1,00)", "2 horas", "Sem orçamento". "400
 * linhas" ao lado de "400 linhas" é texto a mais.
 */
function meaningOf(unit: Extract<Question, { kind: 'number' }>['unit'], value: number): string | null {
  const meaning = q.unit[unit](value);
  if (unit === 'points') return null;
  return meaning === `${value.toLocaleString('pt-BR')} ${q.unitWord[unit]}` ? null : meaning;
}

function OneQuestion({ question }: { question: Question }): ReactNode {
  return question.kind === 'choice' ? <ChoiceQuestion question={question} /> : <NumberQuestion question={question} />;
}

/** As perguntas de um grupo: as do dia a dia à vista, as raras em "Mais opções" (abre sozinho se alguma já mudou). */
function GroupQuestions({ questions, rare }: { questions: readonly Question[]; rare: readonly string[] }): ReactNode {
  const { snapshot } = useApp();
  const common = questions.filter((question) => !rare.includes(question.variable));
  const more = questions.filter((question) => rare.includes(question.variable));
  const changed = more.some((question) => currentAnswer(snapshot.variables, question.variable).changed);
  return (
    <>
      {common.map((question) => (
        <OneQuestion key={question.variable} question={question} />
      ))}
      <MoreOptions count={more.length} defaultOpen={changed}>
        {more.map((question) => (
          <OneQuestion key={question.variable} question={question} />
        ))}
      </MoreOptions>
    </>
  );
}

function QuestionTitle({ question, htmlFor }: { question: Question; htmlFor?: string }): ReactNode {
  const ask = q.ask[question.variable] ?? question.variable;
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      {htmlFor ? (
        <label htmlFor={htmlFor} className="text-[0.9375rem] font-semibold">
          {ask}
        </label>
      ) : (
        <p aria-hidden className="text-[0.9375rem] font-semibold">
          {ask}
        </p>
      )}
      <p className="text-sm text-muted-foreground">{q.why[question.variable]}</p>
    </div>
  );
}

/** Os grupos de cada coluna: a IA e o gasto de um lado; qualidade, produção e pedidos do outro (0.68.0). */
const LEFT: readonly QuestionGroupId[] = ['ai', 'spend'];
/** Um grupo novo, que ninguém pôs à esquerda, vai para a direita: nenhum fica de fora. */
const QUESTION_COLUMNS: ReadonlyArray<readonly QuestionGroupId[]> = [LEFT, QUESTION_GROUPS.map((group) => group.id).filter((id) => !LEFT.includes(id))];

/**
 * As perguntas dos Ajustes, em grupos. Em telas largas, duas colunas; numa
 * estreita, um grupo embaixo do outro.
 */
export function QuestionsPanel(): ReactNode {
  return (
    <section aria-labelledby="questions-title" className="flex flex-col gap-3">
      <header>
        <h2 id="questions-title" className="font-heading text-lg font-semibold">
          {q.title}
        </h2>
        <p className="text-sm text-muted-foreground">{q.intro}</p>
      </header>
      {/*
        Duas colunas quando cabe, com os grupos já divididos para as duas terminarem
        juntas (o grupo de qualidade é o mais comprido). Uma grade comum deixava um
        buraco ao lado do grupo mais curto.
      */}
      <div className="grid items-start gap-4 @[46rem]:grid-cols-2">
        {QUESTION_COLUMNS.map((column) => (
          <div key={column.join('-')} className="flex min-w-0 flex-col gap-4">
            {column.map((id) => {
              const group = QUESTION_GROUPS.find((one) => one.id === id);
              if (!group) return null;
              return (
                <Panel key={group.id} aria-labelledby={`questions-${group.id}`} className="min-w-0 divide-y divide-border">
                  <h3 id={`questions-${group.id}`} className="px-5 pt-4 pb-3 font-heading text-base font-semibold">
                    {q.group[group.id]}
                  </h3>
                  <GroupQuestions questions={group.questions} rare={group.rare ?? []} />
                </Panel>
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );
}
