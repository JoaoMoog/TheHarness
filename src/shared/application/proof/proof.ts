import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { ConnectionId } from '../../domain/connections/model';
import { variableValue } from '../../domain/connections/variables';
import { addAlerts } from '../../domain/control/alerts';
import { costConfig } from '../../domain/delivery/aws-cost';
import { datadogConfig, errorQuery } from '../../domain/delivery/datadog';
import { homologGroupOf } from '../../domain/delivery/homolog-group';
import { updateFeedOf } from '../../domain/app/update';
import { describeWrite } from '../../domain/proof/describe';
import type { CheckId, CheckItem, ProofConnection, ProofState, RealCheckRun } from '../../domain/proof/model';
import { EMPTY_PROOF, noteRehearsed, noteUse, problemText, reasonOf, setRehearsal } from '../../domain/proof/proof-state';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { t } from '../../presentation/textos';
import type { Services } from '../ports';
import type { WatchHooks } from './watched-services';

/**
 * "Pôr à prova" (`domain/proof`): o botão "Conferir de verdade", as chaves do
 * modo ensaio e o registro do que já rodou de verdade.
 *
 * Toda conferência é leitura: nada é criado, mudado ou apagado em serviço
 * nenhum. No banco, a entrada de sempre (que já roda numa transação só de
 * leitura); na AWS, a leitura do custo de ontem (US$ 0,01) só quando a tag de
 * custo existe.
 */

export interface ProofHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  /** Os serviços já vigiados: a conferência também conta como uso real. Pedidos na hora, porque são montados depois. */
  services(): Services;
}

export type ProofActions = Pick<MaestroApi, 'checkForReal' | 'setRehearsal' | 'clearRehearsed'> & {
  /** O que os serviços vigiados chamam. */
  hooks: WatchHooks;
  /** O estado de "Pôr à prova" mais novo: o motor o mantém no retrato mesmo quando outra parte grava um retrato de antes. */
  current(): ProofState | undefined;
};

/** Quanto cada leitura pode levar. */
export const CHECK_TIMEOUT_S = 20;
/** Quantas leituras ao mesmo tempo. */
const AT_ONCE = 3;

type Probe =
  | { id: CheckId; connection: ProofConnection; label?: string; permission: string; run: () => Promise<{ status: 'ok' | 'warn'; said: string; detail?: string }> }
  | { id: CheckId; connection: ProofConnection; label?: string; skip: string };

function withTimeout<T>(work: Promise<T>, seconds: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error(`timed out after ${seconds}s`);
      error.name = 'TimeoutError';
      reject(error);
    }, seconds * 1000);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

const dayBefore = (now: Date): { start: string; end: string; day: string } => {
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const start = new Date(end.getTime() - 86_400_000);
  const iso = (date: Date): string => date.toISOString().slice(0, 10);
  return { start: iso(start), end: iso(end), day: iso(start) };
};

const money = (amount: number, unit: string): string => {
  try {
    return amount.toLocaleString('pt-BR', { style: 'currency', currency: unit || 'USD' });
  } catch {
    return `${unit} ${amount.toFixed(2)}`;
  }
};

export function proofActions(host: ProofHost): ProofActions {
  const { read, context } = host;
  /** O estado mais novo; até a primeira mudança, o que está no retrato (o exemplo põe o dele depois de montar tudo). */
  let current: ProofState | undefined;
  const state = (): ProofState | undefined => current ?? read().proof;
  let checking: Promise<void> | null = null;

  /** Muda o estado e grava no retrato de agora. */
  function change(next: ProofState, extra?: (snapshot: Snapshot) => Snapshot): void {
    current = next;
    const snapshot = { ...read(), proof: next };
    host.write(extra ? extra(snapshot) : snapshot);
  }

  const chatName = (chatId: string): string | undefined => {
    const group = homologGroupOf(read().variables);
    return group?.chatId === chatId ? group.chatName : undefined;
  };

  const hooks: WatchHooks = {
    rehearsing: (target) => state()?.rehearsal?.[target] === true,
    rehearse({ service, method, args, target, feature }) {
      const description = describeWrite(service, method, args, { chatName });
      const { proof, entry, fresh } = noteRehearsed(state(), { target, feature, title: description.title, details: description.details }, context());
      change(proof, (snapshot) =>
        fresh
          ? addAlerts(
              snapshot,
              [
                {
                  key: `ensaio:${entry.id}`,
                  group: 'connections',
                  title: t.proof.rehearsal.alertTitle(description.title),
                  body: t.proof.rehearsal.alertBody,
                  tone: 'info',
                  target: { kind: 'screen', screen: 'connections' },
                },
              ],
              context(),
            )
          : snapshot,
      );
      return t.proof.rehearsal.stopped(description.title);
    },
    used(feature, outcome) {
      const before = state();
      const next = noteUse(before, feature, outcome, context().now);
      if (next !== (before ?? EMPTY_PROOF)) change(next);
    },
  };

  /* ---------------------------------------------- a conferência */

  const connected = (id: ConnectionId): boolean => read().connections.some((connection) => connection.id === id && connection.status === 'connected');

  function plan(): Probe[] {
    const snapshot = read();
    const services = host.services();
    const probes: Probe[] = [];
    const cc = t.proof.check;
    const perm = cc.permission;
    const name = t.proof.connection;
    const now = new Date(context().now);

    // Azure DevOps: um card (o de uma tarefa, ou os seus) e as pipelines de um projeto.
    const org = variableValue(snapshot.variables, 'AZURE_DEVOPS_ORG');
    // As pipelines são de um projeto de código: o que só guarda cards não serve para o teste.
    const project = snapshot.azureProjects.find((each) => each.name !== snapshot.settings.cardsProject)?.name;
    const azure = services.azure;
    const azureSkip = !azure || !connected('azure') ? cc.skip.notConnected(name.azure) : !org ? cc.skip.noOrg : !project ? cc.skip.noProject : null;
    if (azureSkip || !azure || !org || !project) {
      probes.push({ id: 'azure-card', connection: 'azure', skip: azureSkip ?? cc.skip.noProject });
      probes.push({ id: 'azure-pipeline', connection: 'azure', skip: azureSkip ?? cc.skip.noProject });
    } else {
      const cardId = snapshot.tasks.find((task) => task.cardId)?.cardId;
      probes.push({
        id: 'azure-card',
        connection: 'azure',
        permission: perm['azure-card'],
        run: async () => {
          if (cardId) {
            const card = await azure.card(org, cardId);
            return { status: 'ok', said: cc.readCard(card.id, card.title) };
          }
          const cards = await azure.myCards(org, [project]);
          return { status: 'ok', said: cc.readCards(cards.length, project) };
        },
      });
      probes.push(
        azure.pipelines
          ? {
              id: 'azure-pipeline',
              connection: 'azure',
              permission: perm['azure-pipeline'],
              run: async () => ({ status: 'ok', said: cc.readPipelines((await azure.pipelines!(org, project)).length, project) }),
            }
          : { id: 'azure-pipeline', connection: 'azure', skip: cc.skip.notOffered },
      );
    }

    // Teams: as conversas das últimas 24 horas e o grupo de homologação.
    const teams = services.teams;
    if (!teams || !connected('teams')) {
      probes.push({ id: 'teams-messages', connection: 'teams', skip: cc.skip.notConnected(name.teams) });
      probes.push({ id: 'teams-approval', connection: 'teams', skip: cc.skip.notConnected(name.teams) });
    } else {
      probes.push({
        id: 'teams-messages',
        connection: 'teams',
        permission: perm['teams-messages'],
        run: async () => ({ status: 'ok', said: cc.readMessages((await teams.messagesSince({ since: new Date(now.getTime() - 86_400_000).toISOString() })).length) }),
      });
      const group = homologGroupOf(snapshot.variables);
      if (!group) probes.push({ id: 'teams-approval', connection: 'teams', skip: cc.skip.noGroup });
      else if (!teams.groupChats) probes.push({ id: 'teams-approval', connection: 'teams', skip: cc.skip.notOffered });
      else
        probes.push({
          id: 'teams-approval',
          connection: 'teams',
          permission: perm['teams-approval'],
          run: async () => {
            const chats = await teams.groupChats!();
            const found = chats.find((chat) => chat.id === group.chatId);
            if (!found) {
              const error = new Error(`${cc.groupMissing(group.chatName)} ${cc.groupMissingFix}`);
              error.name = 'GroupMissing';
              throw error;
            }
            return { status: 'ok', said: cc.readGroup(found.name, found.members) };
          },
        });
    }

    // O calendário: as reuniões de hoje.
    const calendar = services.calendar;
    if (!calendar || !connected('calendar')) probes.push({ id: 'calendar', connection: 'calendar', skip: cc.skip.notConnected(name.calendar) });
    else {
      const from = new Date(now);
      from.setHours(0, 0, 0, 0);
      const to = new Date(from.getTime() + 86_400_000);
      probes.push({
        id: 'calendar',
        connection: 'calendar',
        permission: perm.calendar,
        run: async () => ({ status: 'ok', said: cc.readMeetings((await calendar.meetings({ from: from.toISOString(), to: to.toISOString() })).length) }),
      });
    }

    // AWS: os alarmes do CloudWatch e o custo de ontem (só com a tag de custo).
    const health = services.health;
    if (!health || !health.available()) {
      probes.push({ id: 'aws-alarms', connection: 'aws', skip: cc.skip.noAws });
      probes.push({ id: 'aws-cost', connection: 'aws', skip: cc.skip.noAws });
    } else {
      probes.push({
        id: 'aws-alarms',
        connection: 'aws',
        permission: perm['aws-alarms'],
        run: async () => {
          const alarms = await health.alarms([]);
          return { status: 'ok', said: cc.readAlarms(alarms.length, alarms.filter((alarm) => alarm.state === 'ALARM').length) };
        },
      });
      const { tagKey } = costConfig(snapshot.variables);
      if (!tagKey) probes.push({ id: 'aws-cost', connection: 'aws', skip: cc.skip.noCostTag });
      else if (!health.costs) probes.push({ id: 'aws-cost', connection: 'aws', skip: cc.skip.notOffered });
      else
        probes.push({
          id: 'aws-cost',
          connection: 'aws',
          permission: perm['aws-cost'],
          run: async () => {
            const { start, end, day } = dayBefore(now);
            const answer = await health.costs!({ tagKey, start, end });
            const total = answer.results.flatMap((result) => result.groups).reduce((sum, group) => sum + group.amount, 0);
            const shown = day.split('-').reverse().join('/');
            return { status: 'ok', said: total > 0 ? cc.readCost(money(total, answer.unit), shown) : cc.readCostEmpty(shown) };
          },
        });
    }

    // Datadog: os monitores e os erros nos logs da última hora.
    const datadog = services.datadog;
    if (!datadog || !connected('datadog')) {
      probes.push({ id: 'datadog-monitors', connection: 'datadog', skip: cc.skip.notConnected(name.datadog) });
      probes.push({ id: 'datadog-logs', connection: 'datadog', skip: cc.skip.notConnected(name.datadog) });
    } else {
      const config = datadogConfig(snapshot.variables);
      probes.push({
        id: 'datadog-monitors',
        connection: 'datadog',
        permission: perm['datadog-monitors'],
        run: async () => ({ status: 'ok', said: cc.readMonitors((await datadog.monitors({ query: config.monitorQuery })).length) }),
      });
      probes.push({
        id: 'datadog-logs',
        connection: 'datadog',
        permission: perm['datadog-logs'],
        run: async () => {
          const counts = await datadog.errorCounts({ query: errorQuery(config.env), from: new Date(now.getTime() - 3_600_000).toISOString(), to: now.toISOString() });
          if (!counts) return { status: 'warn', said: cc.noLogsPermission };
          return { status: 'ok', said: cc.readErrors(Object.values(counts).reduce((sum, count) => sum + count, 0)) };
        },
      });
    }

    // Os bancos: a entrada de sempre, só lendo (a versão, as tabelas e se o usuário pode escrever).
    const databases = services.databases;
    const list = snapshot.databases ?? [];
    if (list.length === 0) probes.push({ id: 'database:none', connection: 'databases', skip: cc.skip.noDatabases });
    for (const database of list) {
      const id: CheckId = `database:${database.id}`;
      if (!databases) probes.push({ id, connection: 'databases', label: database.name, skip: cc.skip.notOffered });
      else if (database.auth !== 'aws-iam' && !database.passwordKept) probes.push({ id, connection: 'databases', label: database.name, skip: cc.skip.noPassword });
      else
        probes.push({
          id,
          connection: 'databases',
          label: database.name,
          permission: perm.database,
          run: async () => {
            const result = await databases.test({ database });
            const said = cc.readDatabase(result.version, result.tables);
            return result.canWrite ? { status: 'warn', said: `${said}. ${cc.databaseCanWrite}` } : { status: 'ok', said };
          },
        });
    }

    // A IA (o Copilot): só a lista de modelos, que não gasta crédito.
    const ai = services.ai;
    if (!ai || !connected('copilot')) probes.push({ id: 'copilot', connection: 'copilot', skip: cc.skip.notConnected(name.copilot) });
    else if (!ai.listModels) probes.push({ id: 'copilot', connection: 'copilot', skip: cc.skip.notOffered });
    else probes.push({ id: 'copilot', connection: 'copilot', permission: perm.copilot, run: async () => ({ status: 'ok', said: cc.readModels((await ai.listModels!()).length) }) });

    // As skills que os agentes recebem: as pastas dos repositórios clonados e do Cérebro, lidas neste computador.
    const extra = services.probes;
    if (!extra?.skills) probes.push({ id: 'skills', connection: 'copilot', skip: cc.skip.notOffered });
    else
      probes.push({
        id: 'skills',
        connection: 'copilot',
        permission: perm.skills,
        run: async () => {
          const found = await extra.skills!();
          return { status: 'ok', said: found.count > 0 ? cc.readSkills(found.count, found.repositories) : cc.readNoSkills };
        },
      });

    // A entrada na AWS: só pergunta quem é a conta, o que não custa nada.
    const aws = services.aws;
    const awsOn = Boolean(aws) && connected('bedrock');
    if (!aws || !awsOn) probes.push({ id: 'aws-account', connection: 'bedrock', skip: cc.skip.notConnected(name.bedrock) });
    else probes.push({ id: 'aws-account', connection: 'bedrock', permission: perm['aws-account'], run: async () => ({ status: 'ok', said: cc.readAwsAccount((await aws.test()).account) }) });

    // A voz do Polly: a lista de vozes em português, que não cobra nada.
    if (!extra?.polly) probes.push({ id: 'polly', connection: 'bedrock', skip: cc.skip.notOffered });
    else if (!awsOn) probes.push({ id: 'polly', connection: 'bedrock', skip: cc.skip.notConnected(name.bedrock) });
    else
      probes.push({
        id: 'polly',
        connection: 'bedrock',
        permission: perm.polly,
        run: async () => {
          const found = await extra.polly!();
          if (found.voices === 0) return { status: 'warn', said: cc.pollyNoVoices(found.region) };
          return { status: 'ok', said: cc.readPolly(found.voices, found.region) };
        },
      });

    // O especialista em CloudFormation: a AWS valida um modelo mínimo, sem criar nada. O rascunho (change set) não entra aqui: ele cria algo na conta.
    if (!extra?.cloudformation) probes.push({ id: 'aws-cloudformation', connection: 'aws', skip: cc.skip.notOffered });
    else if (!awsOn) probes.push({ id: 'aws-cloudformation', connection: 'aws', skip: cc.skip.noAws });
    else
      probes.push({
        id: 'aws-cloudformation',
        connection: 'aws',
        permission: perm['aws-cloudformation'],
        run: async () => {
          const found = await extra.cloudformation!();
          return { status: 'ok', said: cc.readCloudFormation(found.account, found.region) };
        },
      });

    // O Maestro no VS Code: o servidor MCP responde como o VS Code pediria, com o token.
    if (!extra?.mcp) probes.push({ id: 'mcp-server', connection: 'vscode', skip: cc.skip.notOffered });
    else if (snapshot.settings.mcpServer !== true) probes.push({ id: 'mcp-server', connection: 'vscode', skip: cc.skip.mcpOff });
    else
      probes.push({
        id: 'mcp-server',
        connection: 'vscode',
        permission: perm['mcp-server'],
        run: async () => {
          const found = await extra.mcp!();
          if (!found.on) throw Object.assign(new Error(cc.mcpNotRunning), { name: 'GroupMissing' });
          return { status: 'ok', said: cc.readMcp(found.tools, found.address) };
        },
      });

    // A atualização do app: procura, sem baixar.
    const updater = services.updater;
    const feed = updateFeedOf(variableValue(snapshot.variables, 'ATUALIZACOES'));
    if (!updater || updater.state().status === 'unsupported' || !feed) probes.push({ id: 'updater', connection: 'updater', skip: cc.skip.updaterUnsupported });
    else
      probes.push({
        id: 'updater',
        connection: 'updater',
        permission: perm.updater,
        run: async () => {
          await updater.check({ feed, auto: false });
          const found = updater.state();
          if (found.status === 'failed') throw new Error(found.detail ?? found.problem ?? 'update check failed');
          return { status: 'ok', said: found.version && found.status !== 'current' ? cc.updaterNewer(found.version) : cc.updaterUpToDate };
        },
      });

    return probes;
  }

  function setItem(id: CheckId, patch: Partial<CheckItem>): void {
    const run = state()?.check;
    if (!run) return;
    change({ ...(state() ?? EMPTY_PROOF), check: { ...run, items: run.items.map((item) => (item.id === id ? { ...item, ...patch } : item)) } });
  }

  async function runProbe(probe: Probe): Promise<void> {
    if ('skip' in probe) return;
    const started = Date.now();
    setItem(probe.id, { status: 'running' });
    try {
      const answer = await withTimeout(probe.run(), CHECK_TIMEOUT_S);
      setItem(probe.id, { status: answer.status, said: answer.said, ms: Date.now() - started, ...(answer.detail ? { detail: answer.detail } : {}) });
    } catch (error) {
      // Um motivo que o próprio app já escreveu em português (o grupo sumiu, o servidor não subiu) vai como está.
      const own = (error as Error)?.name === 'GroupMissing';
      setItem(probe.id, {
        status: 'fail',
        reason: own ? String((error as Error).message) : reasonOf(error, probe.permission, CHECK_TIMEOUT_S),
        detail: problemText(error),
        ms: Date.now() - started,
      });
    }
  }

  async function runCheck(): Promise<void> {
    const probes = plan();
    const run: RealCheckRun = {
      startedAt: context().now,
      items: probes.map((probe) =>
        'skip' in probe
          ? { id: probe.id, connection: probe.connection, status: 'skipped', said: probe.skip, ...(probe.label ? { label: probe.label } : {}) }
          : { id: probe.id, connection: probe.connection, status: 'waiting', ...(probe.label ? { label: probe.label } : {}) },
      ),
    };
    change({ ...(state() ?? EMPTY_PROOF), check: run });
    const queue = probes.filter((probe) => !('skip' in probe));
    const workers = Array.from({ length: Math.min(AT_ONCE, queue.length) }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) await runProbe(next);
    });
    await Promise.all(workers);
    const done = state()?.check;
    if (done) change({ ...(state() ?? EMPTY_PROOF), check: { ...done, finishedAt: context().now } });
  }

  return {
    hooks,
    current: () => current,
    checkForReal() {
      checking ??= runCheck().finally(() => {
        checking = null;
      });
      return checking;
    },
    async setRehearsal(target, on) {
      change(setRehearsal(state(), target, on));
    },
    async clearRehearsed() {
      change({ ...(state() ?? EMPTY_PROOF), rehearsed: [] });
    },
  };
}
