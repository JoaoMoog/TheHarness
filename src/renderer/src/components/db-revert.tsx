import { ClipboardCopy, DatabaseBackup, Sparkles } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { Release } from '@shared/domain/model';
import type { ReleaseContents } from '@shared/domain/delivery/release-contents';
import { REVERT_MAX, bancoVolta, dbRollbackText, dbScripts, missingReverts, revertKey } from '@shared/domain/delivery/db-revert';
import type { DbScript, RevertCoverage } from '@shared/domain/delivery/db-revert';
import { pageOf } from '@shared/kernel/page';
import { Button, Code, Field, Pill, TextArea } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { Pager } from '@/components/pager';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

const b = t.dbRevert;
const PAGE = 5;

const COVERAGE_TONE: Record<RevertCoverage['kind'], Tone> = { pair: 'ok', framework: 'ok', given: 'ok', missing: 'danger' };

function coverageText(coverage: RevertCoverage): string {
  if (coverage.kind === 'pair') return b.coverage.pair(coverage.undo);
  if (coverage.kind === 'given') return b.coverage.given(coverage.revert.by);
  if (coverage.kind === 'framework') return b.coverage.framework;
  return b.coverage.missing;
}

function ScriptItem({ release, script }: { release: Release; script: DbScript }): ReactNode {
  const { api, notify } = useApp();
  const field = useId();
  const given = script.coverage.kind === 'given' ? script.coverage.revert : undefined;
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(given?.script ?? '');
  const [by, setBy] = useState<'ai' | 'person'>(given?.by ?? 'person');
  const [note, setNote] = useState<string | undefined>(given?.note);
  const [busy, setBusy] = useState<'ai' | 'save' | 'remove' | null>(null);
  const editable = script.coverage.kind === 'missing' || script.coverage.kind === 'given';
  const tooLong = text.length > REVERT_MAX;

  async function suggest(): Promise<void> {
    setBusy('ai');
    try {
      const answer = await api.suggestDbRevert({ releaseId: release.id, repository: script.repository, path: script.path });
      if (!answer) {
        notify(b.noAi);
        return;
      }
      setText(answer.script);
      setNote(answer.note);
      setBy('ai');
      notify(b.suggested);
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  }

  async function save(remove = false): Promise<void> {
    setBusy(remove ? 'remove' : 'save');
    try {
      await api.saveDbRevert({ releaseId: release.id, repository: script.repository, path: script.path, script: remove ? '' : text, by, ...(note ? { note } : {}) });
      notify(remove ? b.removed : b.saved);
      setEditing(false);
      if (remove) setText('');
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  }

  return (
    <li className="flex flex-col gap-2 px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Code className="min-w-0 font-medium">{script.path}</Code>
        <span className="text-caption text-muted-foreground">{script.repository}</span>
        <span className="flex-1" />
        <Pill tone={COVERAGE_TONE[script.coverage.kind]}>{coverageText(script.coverage)}</Pill>
        {editable && !editing ? (
          <Button size="sm" variant={script.coverage.kind === 'missing' ? 'primary' : 'ghost'} onClick={() => setEditing(true)}>
            {script.coverage.kind === 'missing' ? b.write : b.edit}
          </Button>
        ) : null}
      </div>
      {given && !editing ? (
        <pre className="max-h-32 overflow-auto rounded-md bg-muted/60 px-2 py-1 font-mono text-caption whitespace-pre-wrap">{given.script}</pre>
      ) : null}
      {given?.note && !editing ? <p className="text-caption text-warning">{b.aiNote(given.note)}</p> : null}
      {editing ? (
        <div className="flex flex-col gap-2">
          <Field label={b.label(script.path)} htmlFor={field} hint={tooLong ? b.tooLong(REVERT_MAX) : undefined}>
            <TextArea
              id={field}
              grow
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                setBy('person');
              }}
              placeholder={b.placeholder}
              className="min-h-20 font-mono text-caption"
              aria-invalid={tooLong || undefined}
            />
          </Field>
          {note ? <p className="text-caption text-warning">{b.aiNote(note)}</p> : null}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" icon={<Sparkles aria-hidden className="size-4" />} busy={busy === 'ai'} disabled={busy !== null} onClick={() => void suggest()}>
              {busy === 'ai' ? b.suggesting : b.suggest}
            </Button>
            <Button size="sm" variant="primary" busy={busy === 'save'} disabled={busy !== null || !text.trim() || tooLong} onClick={() => void save()}>
              {b.save}
            </Button>
            {given ? (
              <Button size="sm" variant="ghost" busy={busy === 'remove'} disabled={busy !== null} onClick={() => void save(true)}>
                {b.remove}
              </Button>
            ) : null}
            <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => setEditing(false)}>
              {b.cancel}
            </Button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

/**
 * "Volta do banco" no "O que sobe": cada script de banco da Subida com o
 * script que o desfaz (do repositório, da ferramenta, ou escrito aqui).
 */
export function DbRevertSection({ release, contents }: { release: Release; contents: ReleaseContents | null }): ReactNode {
  const { snapshot } = useApp();
  const id = useId();
  const [page, setPage] = useState(0);
  const scripts = useMemo(() => (contents?.repositories ?? []).flatMap((repository) => dbScripts(repository.repository, repository.files, release.dbReverts)), [contents, release.dbReverts]);
  if (scripts.length === 0) return null;
  const missing = missingReverts(scripts);
  const required = bancoVolta(snapshot.variables) === 'exigir';
  // Os que faltam primeiro: é o que pede a pessoa.
  const sorted = [...missing, ...scripts.filter((script) => script.coverage.kind !== 'missing')];
  const shown = pageOf(sorted, page, PAGE);
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h3 id={id} className="flex items-center gap-1.5 text-sm font-semibold">
        <DatabaseBackup aria-hidden className="size-4 text-muted-foreground" />
        {b.title}
      </h3>
      <p className="text-caption text-muted-foreground">
        {b.hint} {required ? b.required : b.warnOnly}
      </p>
      {release.dbHold?.missing.length ? (
        <p role="status" className="text-sm font-medium text-destructive">
          {b.holding(release.dbHold.missing.length)}
        </p>
      ) : missing.length > 0 ? (
        <p className="text-sm font-medium text-warning">{b.missingCount(missing.length)}</p>
      ) : (
        <p className="text-sm text-success">{b.allCovered}</p>
      )}
      <ul className="flex flex-col divide-y divide-border rounded-md border border-border text-sm">
        {shown.items.map((script) => (
          <ScriptItem key={revertKey(script.repository, script.path)} release={release} script={script} />
        ))}
      </ul>
      <Pager label={b.title} page={shown} onPage={setPage} />
    </section>
  );
}

/** Na reversão da Subida: os scripts que desfazem o banco, para rodar e marcar como rodados. */
export function RollbackDatabase({ release }: { release: Release }): ReactNode {
  const { api, notify } = useApp();
  const database = release.rollback?.database;
  const [busy, setBusy] = useState(false);
  if (!database || database.scripts.length === 0) return null;
  const r = b.rollback;
  return (
    <div className="flex flex-col gap-2 rounded-md border border-warning/40 bg-warning/5 p-3 text-sm">
      <p className="flex items-center gap-1.5 font-medium">
        <DatabaseBackup aria-hidden className="size-4" />
        {r.title}
      </p>
      <p className="text-caption text-muted-foreground">{r.hint}</p>
      <ol className="flex list-decimal flex-col gap-1 pl-5">
        {database.scripts.map((each) => (
          <li key={`${each.repository}-${each.path}`} className="break-words">
            {each.undo ? r.undo(each.path, each.undo) : each.script ? r.script(each.path) : r.framework(each.path)}
            {each.script ? <pre className="mt-1 max-h-28 overflow-auto rounded bg-muted/60 px-2 py-1 font-mono text-caption whitespace-pre-wrap">{each.script}</pre> : null}
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="secondary"
          icon={<ClipboardCopy aria-hidden className="size-4" />}
          onClick={() => void navigator.clipboard?.writeText(dbRollbackText(database.scripts)).then(() => notify(r.copied), () => undefined)}
        >
          {r.copy}
        </Button>
        {database.doneAt ? (
          <span className="text-caption text-success">{r.doneAt(database.doneAt)}</span>
        ) : (
          <Button
            size="sm"
            variant="primary"
            busy={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await api.rollbackDatabaseDone(release.id);
              } finally {
                setBusy(false);
              }
            }}
          >
            {r.done}
          </Button>
        )}
      </div>
    </div>
  );
}
