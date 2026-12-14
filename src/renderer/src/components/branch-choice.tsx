import { useEffect, useId, useState } from "react";
import type { ReactNode } from "react";
import type { EnvironmentId, RepositoryDef } from "@shared/domain/model";
import { startBaseOf } from "@shared/domain/tasks/naming";
import type { BranchFrom } from "@shared/domain/tasks/naming";
import { Code, Segmented, TextInput } from "@/components/kit";
import { useApp } from "@/lib/app";
import { t } from "@/textos";

type Choice = EnvironmentId | "other";

/**
 * Escolher uma branch na hora de usar: a de um ambiente, resolvida em cada
 * repositório pelo nome que ele usa, ou outra qualquer, com sugestões vindas
 * do Azure. Um ambiente que nenhum repositório tem não aparece.
 */
export function BranchChoice({
  label,
  environments,
  repositories,
  value,
  onChange,
  prefix,
}: {
  label: string;
  /** Os ambientes que fazem sentido aqui, na ordem em que aparecem. */
  environments: readonly EnvironmentId[];
  repositories: readonly RepositoryDef[];
  value: BranchFrom;
  onChange: (value: BranchFrom) => void;
  /** O começo da frase embaixo, antes das branches já resolvidas: "Cria a branch a partir de ". */
  prefix?: string;
}): ReactNode {
  const { api } = useApp();
  const id = useId();
  const listId = `${id}-branches`;
  const [known, setKnown] = useState<string[]>([]);
  const choice: Choice = "branch" in value ? "other" : value.environment;
  const offered = environments.filter(
    (environment) =>
      environment === "prod" ||
      repositories.some(
        (repository) => repository.environmentBranches[environment],
      ),
  );
  const ids = repositories.map((repository) => repository.id).join(",");

  // As sugestões só são buscadas quando a pessoa quer outra branch.
  useEffect(() => {
    if (choice !== "other" || !ids) return;
    let live = true;
    void api
      .repositoryBranches(ids.split(","))
      .then((found) => {
        if (!live) return;
        const all = Object.values(found).flat();
        // Primeiro as que existem em todos os repositórios.
        const counts = new Map<string, number>();
        for (const name of all) counts.set(name, (counts.get(name) ?? 0) + 1);
        setKnown(
          [...counts.keys()].sort(
            (a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0),
          ),
        );
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [api, choice, ids]);

  const resolved = [
    ...new Set(
      repositories
        .map((repository) => startBaseOf(repository, value))
        .filter(Boolean),
    ),
  ];
  const names = new Intl.ListFormat("pt-BR", { type: "disjunction" }).format(
    resolved,
  );

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <p id={`${id}-label`} className="text-sm font-semibold">
        {label}
      </p>
      <div className="flex">
        <Segmented<Choice>
          label={label}
          value={choice}
          options={[
            ...offered.map((environment) => ({
              value: environment as Choice,
              label: t.environment[environment],
            })),
            { value: "other" as Choice, label: t.branchChoice.other },
          ]}
          onChange={(next) =>
            onChange(
              next === "other"
                ? { branch: "branch" in value ? value.branch : "" }
                : { environment: next },
            )
          }
        />
      </div>
      {choice === "other" ? (
        <>
          <TextInput
            id={`${id}-other`}
            aria-labelledby={`${id}-label`}
            required
            spellCheck={false}
            autoComplete="off"
            list={listId}
            placeholder={t.branchChoice.placeholder}
            className="max-w-80 font-mono text-caption"
            value={"branch" in value ? value.branch : ""}
            onChange={(event) => onChange({ branch: event.target.value })}
          />
          <datalist id={listId}>
            {known.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </>
      ) : prefix && resolved.length > 0 ? (
        <p className="text-caption text-muted-foreground">
          {prefix}
          <Code>{names}</Code>
        </p>
      ) : null}
    </div>
  );
}
