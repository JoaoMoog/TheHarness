import { Bot, Copy, ScrollText, Database, DatabaseZap, Download, Pencil, Play, Plus, ShieldCheck, Table2, Trash2, TriangleAlert, User } from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { DatabaseColumn, DatabaseConnection, DatabaseDraft, DatabaseEnvironment, DatabaseQueryLog, DatabaseTable, DbeaverScan, QueryResult } from '@shared/domain/model';
import {
  DATABASE_ENVIRONMENTS,
  DATABASE_FLAVORS,
  MAX_ROWS_DEFAULT,
  TIMEOUT_DEFAULT,
  agentsCanRead,
  DEFAULT_SSH_PORT,
  databasePasswordName,
  databaseSshSecretName,
  defaultPort,
  engineOf,
  isAurora,
} from '@shared/domain/databases/model';
import { draftProblems } from '@shared/domain/databases/rules';
import { alreadyHere, canBring } from '@shared/domain/databases/dbeaver';
import { activeAi } from '@shared/domain/ai/ai-provider';
import { pageOf } from '@shared/kernel/page';
import { timeAgo } from '@shared/presentation/format/dates';
import { Button, Code, Field, Modal, Panel, Pill, Select, Switch, TextArea, TextInput, cx, intentOf, submitWith } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { HelpTip } from '@/components/help';
import { ModalRow } from '@/components/modal-row';
import { Pager } from '@/components/pager';
import { Checkbox } from '@/components/ui/checkbox';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * Ajustes › Conexões › Bancos de dados: os bancos que os agentes podem
 * consultar, só lendo. Cada banco tem o "Testar", "Experimentar uma consulta",
 * a chave de "Agentes podem consultar" e o formulário. "Trazer do DBeaver" lê
 * as conexões que a pessoa já tem. Embaixo, "Consultas feitas": o SQL de tudo
 * o que foi consultado, por quem e quantas linhas (nunca os dados).
 */

const d = t.databases;

export const ENVIRONMENT_TONE: Record<DatabaseEnvironment, Tone> = { dev: 'neutral', hml: 'info', prod: 'danger' };

function EnvironmentPill({ environment }: { environment: DatabaseEnvironment }): ReactNode {
  return (
    <Pill tone={ENVIRONMENT_TONE[environment]}>{d.environment[environment]}</Pill>
  );
}

/** O endereço como o DBeaver mostra: servidor:porta/banco. */
const addressOf = (database: Pick<DatabaseConnection, 'host' | 'port' | 'database'>): string => `${database.host}:${database.port}${database.database ? `/${database.database}` : ''}`;

/** O que falta para os agentes poderem ler este banco, ou null quando nada falta. */
function missingFor(database: DatabaseConnection): string | null {
  if (database.auth === 'password' && !database.passwordKept) return d.needsPassword;
  if (database.environment === 'prod' && database.agents && !database.productionOkAt) return d.needsProductionOk;
  if (database.ssh && database.ssh.auth === 'password' && !database.ssh.secretKept) return d.needsSshSecret;
  if (database.ssh && !database.ssh.hostKey) return d.needsSshCheck;
  return null;
}

/** O rascunho de um banco que já existe, para o formulário e para a chave dos agentes. */
const draftOf = (database: DatabaseConnection): DatabaseDraft => ({
  id: database.id,
  name: database.name,
  flavor: database.flavor,
  host: database.host,
  port: database.port,
  database: database.database,
  user: database.user,
  auth: database.auth,
  ssl: database.ssl,
  environment: database.environment,
  agents: database.agents,
  maxRows: database.maxRows,
  timeoutSeconds: database.timeoutSeconds,
  ...(database.from ? { from: database.from } : {}),
  ...(database.ssh ? { ssh: { host: database.ssh.host, port: database.ssh.port, user: database.ssh.user, auth: database.ssh.auth, ...(database.ssh.keyPath ? { keyPath: database.ssh.keyPath } : {}) } } : {}),
});

const EMPTY_DRAFT: DatabaseDraft = {
  name: '',
  flavor: 'aurora-mysql',
  host: '',
  port: 3306,
  database: '',
  user: '',
  auth: 'password',
  ssl: 'require',
  environment: 'hml',
  agents: false,
  maxRows: MAX_ROWS_DEFAULT,
  timeoutSeconds: TIMEOUT_DEFAULT,
};

/* --------------------------------------------------------------- formulário */

function DatabaseForm({ database, agentsOn = false, onClose }: { database?: DatabaseConnection; agentsOn?: boolean; onClose: () => void }): ReactNode {
  const { api, notify } = useApp();
  const ids = { name: useId(), flavor: useId(), host: useId(), port: useId(), db: useId(), user: useId(), auth: useId(), pass: useId(), ssl: useId(), env: useId(), agents: useId(), rows: useId(), time: useId(), prod: useId(), ssh: useId(), sshHost: useId(), sshPort: useId(), sshUser: useId(), sshAuth: useId(), sshKey: useId(), sshSecret: useId() };
  const formId = useId();
  const [draft, setDraft] = useState<DatabaseDraft>(() => (database ? { ...draftOf(database), ...(agentsOn ? { agents: true } : {}) } : EMPTY_DRAFT));
  const [password, setPassword] = useState('');
  const [sshSecret, setSshSecret] = useState('');
  const [productionOk, setProductionOk] = useState(Boolean(database?.productionOkAt));
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const f = d.form;
  const change = (patch: Partial<DatabaseDraft>): void => setDraft((current) => ({ ...current, ...patch }));
  const problems = draftProblems({ ...draft, productionOk }, database);
  const needsPassword = draft.auth === 'password' && !database?.passwordKept && !password;

  async function save(event: FormEvent<HTMLFormElement>, thenTest: boolean): Promise<void> {
    event.preventDefault();
    setTried(true);
    if (problems.length > 0) return;
    setBusy(true);
    try {
      const id = await api.saveDatabase({ ...draft, productionOk });
      // A senha vai cifrada direto para o cofre do app de computador; nunca volta para a tela.
      if (password && api.setSecret) await api.setSecret(databasePasswordName(id), password);
      if (sshSecret && draft.ssh && api.setSecret) await api.setSecret(databaseSshSecretName(id), sshSecret);
      notify(f.saved(draft.name.trim()));
      if (thenTest) void api.testDatabase(id).catch(() => undefined);
      onClose();
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  const shown = (problem: (typeof problems)[number]): string | undefined => (tried && problems.includes(problem) ? f.problems[problem] : undefined);
  const iam = draft.auth === 'aws-iam';
  const ssh = draft.ssh;
  const changeSsh = (patch: Partial<NonNullable<DatabaseDraft['ssh']>>): void => setDraft((current) => (current.ssh ? { ...current, ssh: { ...current.ssh, ...patch } } : current));
  const sshKept = Boolean(database?.ssh?.secretKept);
  const tunnel = f.ssh;

  return (
    <Modal
      title={database ? f.titleEdit(database.name) : f.titleNew}
      onClose={onClose}
      width="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {f.cancel}
          </Button>
          <Button busy={busy} onClick={() => submitWith(formId, 'save')}>
            {f.save}
          </Button>
          <Button variant="primary" type="submit" form={formId} busy={busy} icon={<DatabaseZap aria-hidden className="size-4" />}>
            {f.saveAndTest}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="flex flex-col gap-5"
        noValidate
        onSubmit={(event) => void save(event, intentOf(event) !== 'save')}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={f.name} htmlFor={ids.name} hint={shown('name')}>
            <TextInput id={ids.name} data-autofocus value={draft.name} placeholder={f.namePlaceholder} onChange={(event) => change({ name: event.target.value })} aria-invalid={Boolean(shown('name'))} />
          </Field>
          <Field label={f.flavor} htmlFor={ids.flavor}>
            <Select
              id={ids.flavor}
              value={draft.flavor}
              onChange={(event) => {
                const flavor = event.target.value as DatabaseDraft['flavor'];
                // A porta acompanha o tipo enquanto a pessoa não mudou de propósito.
                const port = draft.port === defaultPort(draft.flavor) ? defaultPort(flavor) : draft.port;
                change({ flavor, port, ...(isAurora(flavor) ? {} : { auth: 'password' as const }) });
              }}
            >
              {DATABASE_FLAVORS.map((flavor) => (
                <option key={flavor} value={flavor}>
                  {d.flavor[flavor]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_7rem]">
          <Field label={f.host} htmlFor={ids.host} hint={shown('host')}>
            <TextInput id={ids.host} value={draft.host} placeholder={f.hostPlaceholder} autoComplete="off" spellCheck={false} onChange={(event) => change({ host: event.target.value })} aria-invalid={Boolean(shown('host'))} />
          </Field>
          <Field label={f.port} htmlFor={ids.port} hint={shown('port')}>
            <TextInput id={ids.port} inputMode="numeric" value={String(draft.port || '')} onChange={(event) => change({ port: Number(event.target.value.replace(/\D/g, '')) || 0 })} />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={f.database} htmlFor={ids.db} hint={f.databaseHint} optional>
            <TextInput id={ids.db} value={draft.database} autoComplete="off" spellCheck={false} onChange={(event) => change({ database: event.target.value })} />
          </Field>
          <Field label={f.environment} htmlFor={ids.env}>
            <Select id={ids.env} value={draft.environment} onChange={(event) => change({ environment: event.target.value as DatabaseEnvironment })}>
              {DATABASE_ENVIRONMENTS.map((environment) => (
                <option key={environment} value={environment}>
                  {d.environment[environment]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={f.user} htmlFor={ids.user} hint={shown('user')}>
            <TextInput id={ids.user} value={draft.user} autoComplete="off" spellCheck={false} onChange={(event) => change({ user: event.target.value })} aria-invalid={Boolean(shown('user'))} />
          </Field>
          {isAurora(draft.flavor) ? (
            <Field label={f.auth} htmlFor={ids.auth} hint={shown('iam-not-aurora') ?? shown('iam-ssl')}>
              <Select id={ids.auth} value={draft.auth} onChange={(event) => change({ auth: event.target.value as DatabaseDraft['auth'], ...(event.target.value === 'aws-iam' && draft.ssl === 'off' ? { ssl: 'require' as const } : {}) })}>
                <option value="password">{d.auth.password}</option>
                <option value="aws-iam">{d.auth['aws-iam']}</option>
              </Select>
            </Field>
          ) : null}
        </div>
        {iam ? (
          <p className="rounded-md bg-accent px-3.5 py-2.5 text-sm text-accent-foreground">{f.iamHint}</p>
        ) : api.setSecret ? (
          <Field label={f.password} htmlFor={ids.pass} hint={database?.passwordKept ? f.passwordKept : f.passwordNew}>
            <TextInput
              id={ids.pass}
              type="password"
              value={password}
              placeholder={database?.passwordKept ? '••••••••' : ''}
              autoComplete="new-password"
              spellCheck={false}
              onChange={(event) => setPassword(event.target.value)}
            />
          </Field>
        ) : null}
        <Field label={f.ssl} htmlFor={ids.ssl} hint={d.sslHint}>
          <Select id={ids.ssl} value={draft.ssl} onChange={(event) => change({ ssl: event.target.value as DatabaseDraft['ssl'] })}>
            {(['require', 'verify', 'off'] as const).map((ssl) => (
              <option key={ssl} value={ssl} disabled={iam && ssl === 'off'}>
                {d.ssl[ssl]}
              </option>
            ))}
          </Select>
        </Field>

        <fieldset className="flex flex-col gap-3 rounded-md border border-border p-4" data-ssh-tunnel>
          <legend className="px-1 text-sm font-semibold">{tunnel.title}</legend>
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p id={ids.ssh} className="text-sm font-medium">
                {tunnel.on}
              </p>
              <p className="text-caption text-muted-foreground">{tunnel.lead}</p>
            </div>
            <Switch
              checked={Boolean(ssh)}
              labelledBy={ids.ssh}
              onChange={(on) => change({ ssh: on ? { host: database?.ssh?.host ?? '', port: database?.ssh?.port ?? DEFAULT_SSH_PORT, user: database?.ssh?.user ?? '', auth: database?.ssh?.auth ?? 'password', ...(database?.ssh?.keyPath ? { keyPath: database.ssh.keyPath } : {}) } : undefined })}
            />
          </div>
          {ssh ? (
            <>
              <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_7rem]">
                <Field label={tunnel.host} htmlFor={ids.sshHost} hint={shown('ssh-host')}>
                  <TextInput id={ids.sshHost} value={ssh.host} placeholder={tunnel.hostPlaceholder} autoComplete="off" spellCheck={false} onChange={(event) => changeSsh({ host: event.target.value })} aria-invalid={Boolean(shown('ssh-host'))} />
                </Field>
                <Field label={tunnel.port} htmlFor={ids.sshPort} hint={shown('ssh-port')}>
                  <TextInput id={ids.sshPort} inputMode="numeric" value={String(ssh.port || '')} onChange={(event) => changeSsh({ port: Number(event.target.value.replace(/\D/g, '')) || 0 })} />
                </Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label={tunnel.user} htmlFor={ids.sshUser} hint={shown('ssh-user')}>
                  <TextInput id={ids.sshUser} value={ssh.user} autoComplete="off" spellCheck={false} onChange={(event) => changeSsh({ user: event.target.value })} aria-invalid={Boolean(shown('ssh-user'))} />
                </Field>
                <Field label={tunnel.auth} htmlFor={ids.sshAuth}>
                  <Select id={ids.sshAuth} value={ssh.auth} onChange={(event) => changeSsh({ auth: event.target.value === 'key' ? 'key' : 'password' })}>
                    <option value="password">{tunnel.password}</option>
                    <option value="key">{tunnel.key}</option>
                  </Select>
                </Field>
              </div>
              {ssh.auth === 'key' ? (
                <Field label={tunnel.keyPath} htmlFor={ids.sshKey} hint={shown('ssh-key') ?? tunnel.keyPathHint}>
                  <TextInput id={ids.sshKey} value={ssh.keyPath ?? ''} placeholder={tunnel.keyPathPlaceholder} autoComplete="off" spellCheck={false} onChange={(event) => changeSsh({ keyPath: event.target.value })} aria-invalid={Boolean(shown('ssh-key'))} />
                </Field>
              ) : null}
              {api.setSecret ? (
                <Field label={ssh.auth === 'key' ? tunnel.passphrase : tunnel.secret} htmlFor={ids.sshSecret} hint={sshKept ? tunnel.secretKept : tunnel.secretNew} optional={ssh.auth === 'key'}>
                  <TextInput id={ids.sshSecret} type="password" value={sshSecret} placeholder={sshKept ? '••••••••' : ''} autoComplete="new-password" spellCheck={false} onChange={(event) => setSshSecret(event.target.value)} />
                </Field>
              ) : null}
              <p className="flex gap-2 text-caption text-muted-foreground [overflow-wrap:anywhere]">
                <ShieldCheck aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                {database?.ssh?.hostKey && database.ssh.host === ssh.host.trim() && database.ssh.port === ssh.port ? tunnel.hostKey(database.ssh.hostKey) : tunnel.hostKeyNone}
              </p>
            </>
          ) : null}
        </fieldset>

        <fieldset className="flex flex-col gap-3 rounded-md border border-border p-4">
          <legend className="px-1 text-sm font-semibold">{f.limits}</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={f.maxRows} htmlFor={ids.rows} hint={shown('rows')}>
              <TextInput id={ids.rows} inputMode="numeric" value={String(draft.maxRows || '')} onChange={(event) => change({ maxRows: Number(event.target.value.replace(/\D/g, '')) || 0 })} />
            </Field>
            <Field label={f.timeout} htmlFor={ids.time} hint={shown('timeout')}>
              <TextInput id={ids.time} inputMode="numeric" value={String(draft.timeoutSeconds || '')} onChange={(event) => change({ timeoutSeconds: Number(event.target.value.replace(/\D/g, '')) || 0 })} />
            </Field>
          </div>
        </fieldset>

        <div className={cx('flex flex-col gap-3 rounded-md border p-4', draft.environment === 'prod' ? 'border-destructive/40 bg-destructive/5' : 'border-border')}>
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p id={ids.agents} className="text-sm font-semibold">
                {f.agents}
              </p>
              <p className="text-caption text-muted-foreground">{f.agentsHint}</p>
            </div>
            <Switch checked={draft.agents} onChange={(agents) => change({ agents })} labelledBy={ids.agents} />
          </div>
          {draft.environment === 'prod' ? (
            <>
              <p className="flex gap-2 text-sm">
                <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
                {f.productionWarn}
              </p>
              {draft.agents ? (
                <label htmlFor={ids.prod} className="flex cursor-pointer items-start gap-2.5 text-sm">
                  <Checkbox id={ids.prod} checked={productionOk} onCheckedChange={(value) => setProductionOk(value === true)} className="mt-0.5" />
                  <span>{f.productionOk}</span>
                </label>
              ) : null}
              {shown('production-ok') ? <p className="text-caption text-destructive">{shown('production-ok')}</p> : null}
            </>
          ) : null}
        </div>
        {tried && needsPassword ? <p className="text-caption text-muted-foreground">{d.problem['no-password']}</p> : null}
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ DBeaver */

function DbeaverDialog({ onClose }: { onClose: () => void }): ReactNode {
  const { api, snapshot, notify } = useApp();
  const [scan, setScan] = useState<DbeaverScan | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const w = d.dbeaver;
  const keyOf = (found: DbeaverScan['found'][number]): string => `${found.project}/${found.dbeaverId}`;

  useEffect(() => {
    let alive = true;
    api
      .findDbeaverConnections()
      .then((result) => {
        if (!alive) return;
        setScan(result);
        // Já marcadas: as que dá para trazer e ainda não estão aqui.
        setPicked(new Set(result.found.filter((found) => canBring(found) && !alreadyHere(found, snapshot.databases ?? [])).map(keyOf)));
      })
      .catch((error: unknown) => alive && setFailed(error instanceof Error ? error.message : String(error)));
    return () => {
      alive = false;
    };
    // Lê uma vez, quando abre.
  }, []);

  async function bring(): Promise<void> {
    if (!scan) return;
    setBusy(true);
    try {
      const chosen = scan.found.filter((found) => picked.has(keyOf(found))).map((found) => ({ dbeaverId: found.dbeaverId, project: found.project }));
      const result = await api.importDbeaverConnections(chosen);
      notify(w.brought(result.added, result.withPassword));
      onClose();
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  const projects = useMemo(() => [...new Set(scan?.found.map((found) => found.project) ?? [])], [scan]);

  return (
    <Modal
      title={w.title}
      onClose={onClose}
      width="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {d.form.cancel}
          </Button>
          <Button variant="primary" busy={busy} disabled={!scan || picked.size === 0} onClick={() => void bring()} icon={<Download aria-hidden className="size-4" />}>
            {w.bring(picked.size)}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">{w.lead}</p>
        {failed ? <p className="rounded-md bg-warning-soft px-3.5 py-2.5 text-sm">{failed}</p> : null}
        {!scan && !failed ? (
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {w.looking}
          </p>
        ) : null}
        {scan && scan.found.length === 0 ? (
          <div className="rounded-md border border-dashed border-border-strong px-4 py-3 text-sm">
            <p>{w.none}</p>
            <p className="mt-1 text-caption text-muted-foreground [overflow-wrap:anywhere]">{w.noneWhere(scan.looked.join(' · '))}</p>
          </div>
        ) : null}
        {projects.map((project) => (
          <fieldset key={project} className="flex flex-col gap-1">
            {projects.length > 1 ? <legend className="mb-1 text-caption font-semibold text-muted-foreground uppercase">{w.project(project)}</legend> : null}
            <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
              {scan!.found
                .filter((found) => found.project === project)
                .map((found) => {
                  const key = keyOf(found);
                  const here = alreadyHere(found, snapshot.databases ?? []);
                  const blocked = !found.flavor ? w.unsupported(found.driver) : found.ssh?.unsupported ? w.tunnelUnsupported[found.ssh.unsupported] : here ? w.already : null;
                  const inputId = `dbeaver-${key.replace(/[^a-z0-9-]/gi, '-')}`;
                  return (
                    <li key={key} className={cx('flex items-start gap-3 px-3.5 py-3', blocked && 'bg-muted/40')}>
                      <Checkbox
                        id={inputId}
                        checked={picked.has(key)}
                        disabled={Boolean(blocked)}
                        className="mt-0.5"
                        onCheckedChange={(value) =>
                          setPicked((current) => {
                            const next = new Set(current);
                            if (value === true) next.add(key);
                            else next.delete(key);
                            return next;
                          })
                        }
                      />
                      <label htmlFor={inputId} className="flex min-w-0 flex-1 cursor-pointer flex-col gap-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="font-medium">{found.name}</span>
                          {found.flavor ? <span className="text-caption text-muted-foreground">{d.flavor[found.flavor]}</span> : null}
                          {found.environment ? <EnvironmentPill environment={found.environment} /> : null}
                        </span>
                        <Code className="text-muted-foreground">{addressOf(found)}</Code>
                        <span className="text-caption text-muted-foreground">
                          {found.user ? `${found.user} · ` : ''}
                          {blocked ?? (found.hasPassword ? w.withPassword : w.withoutPassword)}
                          {found.ssh && !found.ssh.unsupported ? ` · ${w.tunnel(found.ssh.host)}` : ''}
                        </span>
                      </label>
                    </li>
                  );
                })}
            </ul>
          </fieldset>
        ))}
        {scan && scan.found.length > 0 ? <p className="text-caption text-muted-foreground">{w.note}</p> : null}
      </div>
    </Modal>
  );
}

/* ---------------------------------------------------- experimentar consulta */

/** Uma tabela de resultado, com rolagem dos dois lados e página de 25 linhas. */
export function ResultTable({ result, label }: { result: QueryResult; label: string }): ReactNode {
  const [page, setPage] = useState(0);
  const shown = pageOf(result.rows, page, 25);
  if (result.rows.length === 0) return <p className="text-sm text-muted-foreground">{d.console.noRows}</p>;
  return (
    <div className="flex flex-col gap-2">
      <div className="max-h-80 overflow-auto rounded-md border border-border" role="region" aria-label={label} tabIndex={0}>
        <table className="w-max min-w-full border-collapse text-caption">
          <thead className="sticky top-0 bg-muted">
            <tr>
              {result.columns.map((column, index) => (
                <th key={`${column}-${index}`} scope="col" className="border-b border-border px-2.5 py-1.5 text-left font-semibold whitespace-nowrap">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="font-mono">
            {shown.items.map((row, rowIndex) => (
              <tr key={rowIndex} className="border-b border-border last:border-0 hover:bg-muted/40">
                {row.map((cell, index) => (
                  <td key={index} className={cx('max-w-[24rem] truncate px-2.5 py-1 whitespace-nowrap', cell === null && 'text-muted-foreground italic')} title={cell === null ? 'NULL' : String(cell)}>
                    {cell === null ? 'NULL' : String(cell)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager label={label} page={shown} onPage={setPage} />
    </div>
  );
}

function QueryConsole({ database, onClose }: { database: DatabaseConnection; onClose: () => void }): ReactNode {
  const { api } = useApp();
  const sqlId = useId();
  const filterId = useId();
  const [sql, setSql] = useState(engineOf(database.flavor) === 'postgres' ? 'SELECT now()' : 'SELECT NOW()');
  const [result, setResult] = useState<QueryResult | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [tables, setTables] = useState<DatabaseTable[] | null>(null);
  const [filter, setFilter] = useState('');
  const [columns, setColumns] = useState<{ table: string; columns: DatabaseColumn[] } | null>(null);
  const c = d.console;

  async function run(text = sql): Promise<void> {
    setRunning(true);
    setProblem(null);
    try {
      setResult(await api.runDatabaseQuery(database.id, text));
    } catch (error) {
      setResult(null);
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setRunning(false);
    }
  }

  useEffect(() => {
    let alive = true;
    const timer = window.setTimeout(() => {
      api
        .databaseTables(database.id, filter)
        .then((found) => alive && setTables(found))
        .catch(() => alive && setTables([]));
    }, 250);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [api, database.id, filter]);

  const tableName = (table: DatabaseTable): string => (database.database && table.schema === database.database ? table.name : `${table.schema}.${table.name}`);

  return (
    <Modal title={c.title(database.name)} onClose={onClose} width="xl">
      <div className="grid gap-5 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <aside className="flex min-w-0 flex-col gap-2" aria-label={c.tables}>
          <h3 className="text-sm font-semibold">{c.tables}</h3>
          <label htmlFor={filterId} className="sr-only">
            {c.tablesFilter}
          </label>
          <TextInput id={filterId} type="search" value={filter} placeholder={c.tablesFilter} onChange={(event) => setFilter(event.target.value)} className="h-8" />
          <ul className="flex max-h-72 flex-col overflow-y-auto rounded-md border border-border text-caption lg:max-h-[28rem]">
            {(tables ?? []).map((table) => {
              const name = tableName(table);
              return (
                <li key={`${table.schema}.${table.name}`} className="border-b border-border last:border-0">
                  <button
                    type="button"
                    className="flex w-full cursor-pointer items-center gap-2 px-2.5 py-1.5 text-left hover:bg-muted"
                    title={table.comment ?? name}
                    onClick={() => {
                      const next = `SELECT * FROM ${name} LIMIT 50`;
                      setSql(next);
                      void api
                        .databaseColumns(database.id, `${table.schema}.${table.name}`)
                        .then((found) => setColumns({ table: name, columns: found }))
                        .catch(() => setColumns(null));
                    }}
                  >
                    <Table2 aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate font-mono">{name}</span>
                    {table.rows !== undefined ? <span className="shrink-0 text-muted-foreground tabular-nums">{table.rows.toLocaleString('pt-BR')}</span> : null}
                  </button>
                </li>
              );
            })}
          </ul>
          {columns ? (
            <div className="rounded-md border border-border p-2.5 text-caption">
              <p className="mb-1 font-semibold">{c.columns(columns.table)}</p>
              <ul className="flex max-h-48 flex-col gap-0.5 overflow-y-auto font-mono">
                {columns.columns.map((column) => (
                  <li key={column.name} className="flex justify-between gap-2">
                    <span className={cx('truncate', column.key && 'font-semibold')}>{column.name}</span>
                    <span className="truncate text-muted-foreground">{column.type}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </aside>
        <div className="flex min-w-0 flex-col gap-3">
          <p className="text-sm text-muted-foreground">{c.lead}</p>
          <form
            className="flex flex-col gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void run();
            }}
          >
            <label htmlFor={sqlId} className="sr-only">
              SQL
            </label>
            <TextArea
              id={sqlId}
              data-autofocus
              value={sql}
              placeholder={c.placeholder}
              spellCheck={false}
              className="min-h-28 font-mono text-caption"
              onChange={(event) => setSql(event.target.value)}
              onKeyDown={(event) => {
                if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
                  event.preventDefault();
                  void run();
                }
              }}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-caption text-muted-foreground">
                <ShieldCheck aria-hidden className="mr-1 inline size-3.5 text-success" />
                {c.limits(database.maxRows, database.timeoutSeconds)}
              </span>
              <Button type="submit" variant="primary" size="sm" busy={running} icon={<Play aria-hidden className="size-4" />}>
                {running ? c.running : c.run}
              </Button>
            </div>
          </form>
          {problem ? (
            <p className="rounded-md bg-warning-soft px-3.5 py-2.5 text-sm" role="alert">
              {problem}
            </p>
          ) : null}
          {result ? (
            <div className="flex flex-col gap-2">
              <p className="text-caption text-muted-foreground" aria-live="polite">
                {c.rows(result.rows.length, result.ms, result.truncated)}
              </p>
              <ResultTable result={result} label={c.title(database.name)} />
            </div>
          ) : null}
          <p className="text-caption text-muted-foreground">{c.shownToAi}</p>
        </div>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ um banco */

function RemoveDialog({ database, onClose }: { database: DatabaseConnection; onClose: () => void }): ReactNode {
  const { api, notify } = useApp();
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title={d.remove}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {d.form.cancel}
          </Button>
          <Button
            variant="primary"
            busy={busy}
            icon={<Trash2 aria-hidden className="size-4" />}
            onClick={() => {
              setBusy(true);
              void api
                .removeDatabase(database.id)
                .then(() => {
                  notify(d.removed(database.name));
                  onClose();
                })
                .catch((error: unknown) => notify(error instanceof Error ? error.message : String(error)))
                .finally(() => setBusy(false));
            }}
          >
            {d.remove}
          </Button>
        </>
      }
    >
      <p>{d.removeConfirm(database.name)}</p>
    </Modal>
  );
}

type Opened = { kind: 'edit'; database?: DatabaseConnection; agentsOn?: boolean } | { kind: 'dbeaver' } | { kind: 'console'; database: DatabaseConnection } | { kind: 'remove'; database: DatabaseConnection };

/** Um banco num ladrilho (0.128.0): o nome, o tipo, o ambiente e se a conexão foi conferida. */
function DatabaseTile({ database, onOpen }: { database: DatabaseConnection; onOpen: () => void }): ReactNode {
  const ok = database.checked?.ok === true;
  return (
    <li data-testid={`database-tile-${database.id}`} data-database-tile>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={onOpen}
        className="flex w-full min-w-0 cursor-pointer items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 text-left hover:border-border-strong focus-visible:outline-2 focus-visible:outline-ring"
      >
        <span className="relative grid size-9 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground">
          <Database aria-hidden className="size-4" />
          <span aria-hidden className={cx('absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-card', ok ? 'bg-success' : database.checked ? 'bg-destructive' : 'bg-muted-foreground/50')} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-semibold">{database.name}</span>
          <span className="truncate text-caption text-muted-foreground">
            {d.flavor[database.flavor]}
            {agentsCanRead(database) ? ` · ${d.agentsShort}` : ''}
          </span>
          {/* Um usuário que escreve no banco é um aviso que não pode ficar só no modal. */}
          {database.checked?.canWrite ? (
            <span className="flex items-center gap-1 text-caption font-medium text-warning" data-database-can-write>
              <TriangleAlert aria-hidden className="size-3.5" />
              {d.canWriteShort}
            </span>
          ) : null}
        </span>
        <EnvironmentPill environment={database.environment} />
      </button>
    </li>
  );
}

function DatabaseCard({ database, open }: { database: DatabaseConnection; open: (what: Opened) => void }): ReactNode {
  const { api, now, notify } = useApp();
  const [testing, setTesting] = useState(false);
  const switchId = useId();
  const missing = missingFor(database);
  const checked = database.checked;
  const ready = agentsCanRead(database);

  async function toggleAgents(on: boolean): Promise<void> {
    // Produção pede o "sim" no formulário, com o aviso à vista.
    if (on && database.environment === 'prod' && !database.productionOkAt) {
      open({ kind: 'edit', database, agentsOn: true });
      return;
    }
    try {
      await api.saveDatabase({ ...draftOf(database), agents: on });
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    }
  }

  return (
    <li className="flex min-w-0 flex-col gap-3 rounded-lg border border-border bg-card p-4" data-testid={`database-${database.id}`}>
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground">
          <Database aria-hidden className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-semibold" title={database.name}>
            {database.name}
          </h3>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-muted-foreground">
            <span>{d.flavor[database.flavor]}</span>
            {database.from === 'dbeaver' ? <span>· DBeaver</span> : null}
            {database.auth === 'aws-iam' ? <span>· {d.auth['aws-iam']}</span> : null}
            {database.ssh ? <span className="[overflow-wrap:anywhere]">· {d.viaTunnel(database.ssh.host)}</span> : null}
          </p>
        </div>
        <EnvironmentPill environment={database.environment} />
      </div>
      <Code className="text-muted-foreground">
        {addressOf(database)} · {database.user}
      </Code>

      <div className="flex flex-col gap-1 text-caption">
        {checked ? (
          checked.ok ? (
            <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
              <Pill tone="ok">{d.checked.ok(checked.version ?? '', checked.tables ?? 0)}</Pill>
              <span className="whitespace-nowrap text-muted-foreground">{d.checked.when(timeAgo(checked.at, now))}</span>
            </p>
          ) : (
            <p className="rounded-md bg-warning-soft px-3 py-2 text-sm" role="status">
              {checked.problem ? d.problem[checked.problem.kind] : d.problem.unexpected}
              {checked.problem?.detail ? <span className="mt-0.5 block text-caption text-muted-foreground [overflow-wrap:anywhere]">{checked.problem.detail}</span> : null}
            </p>
          )
        ) : (
          <p className="text-muted-foreground">{d.checked.never}</p>
        )}
        {checked?.ok && checked.canWrite ? (
          <p className="flex gap-1.5 text-muted-foreground">
            <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warning" />
            {d.checked.canWrite}
          </p>
        ) : null}
      </div>

      <div className={cx('flex items-center justify-between gap-3 rounded-md px-3 py-2', ready ? 'bg-success-soft' : 'bg-muted')}>
        <span id={switchId} className="flex min-w-0 items-center gap-2 text-sm">
          <Bot aria-hidden className="size-4 shrink-0" />
          <span className="truncate">{database.agents ? d.agentsOn : d.agentsOff}</span>
          {database.agents && missing ? <span className="truncate text-caption text-warning">· {missing}</span> : null}
        </span>
        <Switch checked={database.agents} onChange={(on) => void toggleAgents(on)} labelledBy={switchId} />
      </div>

      <div className="mt-auto flex flex-wrap gap-2">
        <Button
          size="sm"
          busy={testing}
          icon={<DatabaseZap aria-hidden className="size-4" />}
          onClick={() => {
            setTesting(true);
            void api.testDatabase(database.id).finally(() => setTesting(false));
          }}
        >
          {testing ? d.testing : d.test}
        </Button>
        <Button size="sm" icon={<Play aria-hidden className="size-4" />} onClick={() => open({ kind: 'console', database })}>
          {d.tryQuery}
        </Button>
        <Button size="sm" variant="ghost" icon={<Pencil aria-hidden className="size-4" />} onClick={() => open({ kind: 'edit', database })}>
          {d.edit}
        </Button>
        <Button size="sm" variant="ghost" icon={<Trash2 aria-hidden className="size-4" />} onClick={() => open({ kind: 'remove', database })} aria-label={`${d.remove} ${database.name}`}>
          {d.remove}
        </Button>
      </div>
    </li>
  );
}

/* ------------------------------------------------------------ consultas feitas */

function QueryLog(): ReactNode {
  const { snapshot, now, notify } = useApp();
  const filterId = useId();
  const [which, setWhich] = useState('all');
  const [page, setPage] = useState(0);
  const log = (snapshot.databaseLog ?? []).filter((entry) => which === 'all' || entry.databaseId === which);
  const shown = pageOf(log, page, 8);
  const l = d.log;
  const databases = snapshot.databases ?? [];
  const taskOf = (entry: DatabaseQueryLog) => (entry.taskId ? snapshot.tasks.find((task) => task.id === entry.taskId) : undefined);

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-border bg-card p-5" aria-labelledby={`${filterId}-title`}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h3 id={`${filterId}-title`} className="font-heading text-base font-semibold">
            {l.title}
          </h3>
          <p className="text-caption text-muted-foreground">{l.lead}</p>
        </div>
        {databases.length > 1 ? (
          <div className="w-full sm:w-56">
            <label htmlFor={filterId} className="sr-only">
              {l.filterAll}
            </label>
            <Select
              id={filterId}
              value={which}
              onChange={(event) => {
                setWhich(event.target.value);
                setPage(0);
              }}
            >
              <option value="all">{l.filterAll}</option>
              {databases.map((database) => (
                <option key={database.id} value={database.id}>
                  {database.name}
                </option>
              ))}
            </Select>
          </div>
        ) : null}
      </div>
      {log.length === 0 ? (
        <p className="text-sm text-muted-foreground">{l.empty}</p>
      ) : (
        <ol className="flex flex-col divide-y divide-border rounded-md border border-border">
          {shown.items.map((entry) => {
            const task = taskOf(entry);
            return (
              <li key={entry.id} className="flex flex-col gap-1.5 px-3.5 py-3">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-muted-foreground">
                  <span className="inline-flex items-center gap-1 font-medium text-foreground">
                    {entry.by === 'agent' ? <Bot aria-hidden className="size-3.5" /> : <User aria-hidden className="size-3.5" />}
                    {l.by[entry.by]}
                  </span>
                  <span>·</span>
                  <span className="truncate">{entry.databaseName}</span>
                  <EnvironmentPill environment={entry.environment} />
                  <span>· {timeAgo(entry.at, now)}</span>
                  {task ? <span className="truncate">· {l.task(task.title)}</span> : null}
                </p>
                {entry.why ? <p className="text-sm">{entry.why}</p> : null}
                <div className="flex items-start gap-2">
                  <pre className="min-w-0 flex-1 overflow-x-auto rounded-md bg-muted px-2.5 py-1.5 font-mono text-caption whitespace-pre-wrap [overflow-wrap:anywhere]">{entry.sql}</pre>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={l.copy}
                    title={l.copy}
                    icon={<Copy aria-hidden className="size-4" />}
                    onClick={() => {
                      void navigator.clipboard?.writeText(entry.sql).catch(() => undefined);
                      notify(l.copied);
                    }}
                  />
                </div>
                <p className={cx('text-caption', entry.problem ? 'text-warning' : 'text-muted-foreground')}>
                  {entry.problem ?? `${l.rows(entry.rows ?? 0)}${entry.ms !== undefined ? ` · ${entry.ms.toLocaleString('pt-BR')} ms` : ''}`}
                </p>
              </li>
            );
          })}
        </ol>
      )}
      <Pager label={l.title} page={shown} onPage={setPage} />
    </section>
  );
}

/* ------------------------------------------------------------------- a seção */

export function DatabasesSection(): ReactNode {
  const { snapshot, api } = useApp();
  const [opened, setOpened] = useState<Opened | null>(null);
  const [tile, setTile] = useState<string | null>(null);
  const databases = snapshot.databases ?? [];
  const tileDb = databases.find((each) => each.id === tile);
  const forAgents = databases.filter(agentsCanRead).length;
  const provider = activeAi(snapshot);
  const close = (): void => setOpened(null);
  const canDbeaver = typeof api.findDbeaverConnections === 'function';

  return (
    <section className="flex flex-col gap-4 pt-2" aria-labelledby="bancos-de-dados" data-tour="databases">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h2 id="bancos-de-dados" className="text-xl font-semibold">
              {d.title}
            </h2>
            <HelpTip topic="databases" />
          </div>
          <p className="mt-1 text-muted-foreground">{d.lead}</p>
          {databases.length > 0 ? (
            <p className="mt-1 text-caption text-muted-foreground">
              {d.count(databases.length)} · {d.readyForAgents(forAgents)}
              {forAgents > 0 && provider ? ` · ${d.analysis.dataGoesToAi(t.connections.name[provider])}` : ''}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          {canDbeaver ? (
            <Button icon={<Download aria-hidden className="size-4" />} onClick={() => setOpened({ kind: 'dbeaver' })}>
              {d.fromDbeaver}
            </Button>
          ) : null}
          <Button variant="primary" icon={<Plus aria-hidden className="size-4" />} onClick={() => setOpened({ kind: 'edit' })}>
            {d.add}
          </Button>
        </div>
      </div>

      {databases.length === 0 ? (
        <div className="flex flex-col items-start gap-2 rounded-lg border border-dashed border-border-strong px-5 py-5">
          <p className="flex items-center gap-2 font-semibold">
            <Database aria-hidden className="size-4" />
            {d.empty.title}
          </p>
          <p className="text-sm text-muted-foreground">{d.empty.body}</p>
        </div>
      ) : (
        // Ladrilhos, como as conexões do alto (0.128.0): nome, ambiente e a bolinha; o cartão inteiro abre num modal.
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4" aria-label={d.title}>
          {databases.map((database) => (
            <DatabaseTile key={database.id} database={database} onOpen={() => setTile(database.id)} />
          ))}
        </ul>
      )}
      {tileDb ? (
        <Modal title={tileDb.name} width="lg" onClose={() => setTile(null)}>
          <ul className="flex flex-col">
            <DatabaseCard database={tileDb} open={(what) => {
              setTile(null);
              setOpened(what);
            }} />
          </ul>
        </Modal>
      ) : null}

      {databases.length > 0 || (snapshot.databaseLog?.length ?? 0) > 0 ? (
        <Panel className="gap-0 py-0">
          <ModalRow id="query-log" title={d.log.title} icon={<ScrollText aria-hidden className="size-4" />} summary={d.log.summary((snapshot.databaseLog ?? []).length)} width="xl">
            <QueryLog />
          </ModalRow>
        </Panel>
      ) : null}

      {opened?.kind === 'edit' ? <DatabaseForm database={opened.database} agentsOn={opened.agentsOn} onClose={close} /> : null}
      {opened?.kind === 'dbeaver' ? <DbeaverDialog onClose={close} /> : null}
      {opened?.kind === 'console' ? <QueryConsole database={opened.database} onClose={close} /> : null}
      {opened?.kind === 'remove' ? <RemoveDialog database={opened.database} onClose={close} /> : null}
    </section>
  );
}
