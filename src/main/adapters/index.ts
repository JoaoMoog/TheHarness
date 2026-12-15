import { readFileSync } from 'node:fs';
import { appendFile, mkdir } from 'node:fs/promises';
import { cpus } from 'node:os';
import { join } from 'node:path';
import { BrowserWindow, app, dialog, session, shell } from 'electron';
import type { OpenDialogOptions } from 'electron';
import type { LocalAiPurpose } from '@shared/domain/model';
import type { Services } from '@shared/application/ports';
import { variableValue } from '@shared/domain/connections/variables';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { t } from '@shared/presentation/textos';
import { data, mcpProbe } from '../app/data';
import { createLocalAiService } from '../workers/local-ai/service';
import { modelHere } from '../workers/local-ai/models';
import type { ModelCatalog } from '../workers/local-ai/models';
import { forkLocalAi } from '../workers/local-ai/utility';
import { dataDir, localAiDir, motorDir } from '../platform/paths';
import { createAzCli, findAz, runAz } from './azure-devops/az';
import type { Runner } from './azure-devops/az';
import { createAzureService } from './azure-devops/azure';
import type { AzureLogin } from './azure-devops/azure';
import { createEntraLogin } from './azure-devops/entra';
import { createAwsAccount } from './aws/aws-account';
import { createCloudWatchService } from './aws/cloudwatch';
import { createDependencyService } from './deps/dependencies';
import { createAwsConsoleLogin } from './aws/console-login';
import { createCopilotService } from './ai/copilot';
import { createAgentSupport } from './ai/agent-support';
import { createDatadogService } from './datadog/datadog';
import { createVsCodeAgents } from './vscode/agent-host';
import type { VsCodeAgentsService } from '@shared/application/ports';
import { createDatadogOAuth } from './datadog/oauth';
import { parseDatadogUrl } from '@shared/domain/delivery/datadog';
import { createDatabaseService } from './databases/databases';
import { databaseTools } from './databases/agent-tools';
import { canSign, credentialsOf } from './aws/cloudwatch';
import { createCloudFormation } from './aws/cloudformation';
import { cloudformationTools } from './aws/cloudformation-tools';
import type { ExternalContext } from './ai/external-tools';
import { collectSkills } from './ai/skills';
import { maskAccount } from '@shared/domain/cloudformation/model';
import { watchService } from '@shared/application/proof/watched-services';
import type { WatchHooks } from '@shared/application/proof/watched-services';
import type { CopilotService, GithubLogin } from './ai/copilot';
import { createHttp } from './http';
import { openInEditor } from './git/editor';
import { M365_DONE, createM365Service } from './microsoft365/m365';
import { createGraphLogin } from './microsoft365/graph-login';
import { createTeamsService } from './microsoft365/teams';
import { maskUrl, note } from './journal';
import { downloadMotor, motorHere } from './ai/motor';
import { findGit } from './git/git';
import { createReposService } from './git/repos';
import { DEFAULT_POLLY_VOICE, createPollyVoice } from '../workers/reading/polly';
import type { PollyVoice } from '../workers/reading/polly';
import { voiceAddonPath, voiceResource } from '../workers/voice/addon';
import { createVoiceService, voiceThreads } from '../workers/voice/service';
import { forkVoice } from '../workers/voice/utility';
import type { Secrets } from './secrets';
import { createUpdater } from './updater';
import { createUsageMeter } from './usage';

/**
 * O Azure DevOps, os repositórios e a IA de verdade, do jeito que o motor os pede.
 *
 * Os pedidos passam por uma sessão só deles, que segue o proxy e os
 * certificados que o Windows conhece. Quando a pessoa guarda um proxy em
 * Ajustes › Administração (HTTPS_PROXY), é ele que é usado, com o usuário e a
 * senha dele respondidos aqui, nunca anotados.
 */

/** O proxy guardado em Ajustes › Administração, separado no que o Chromium aceita e no login de que ele pode precisar. */
function proxyOf(value: string | undefined): { rules: string; username?: string; password?: string } | null {
  if (!value) return null;
  try {
    const url = new URL(value.includes('://') ? value : `http://${value}`);
    return {
      rules: `${url.protocol}//${url.host}`,
      ...(url.username ? { username: decodeURIComponent(url.username), password: decodeURIComponent(url.password) } : {}),
    };
  } catch {
    return null;
  }
}

/** Serviços iniciados que precisam parar quando o app fecha. */
let copilot: CopilotService | null = null;
let polly: PollyVoice | null = null;

/** A voz do Amazon Polly, pela entrada na AWS do app; null antes de os serviços existirem. */
export const pollyVoice = (): PollyVoice | null => polly;

/**
 * Nos testes, com HARNESS_FAKE_AI=1, uma IA de mentira responde no lugar da
 * do GitHub, para dar para seguir sem conta os fluxos que precisam de uma.
 */
const isTest = process.env['HARNESS_TEST'] === '1';
const pretendAi = isTest && process.env['HARNESS_FAKE_AI'] === '1';
/** E com HARNESS_FAKE_LOCAL_AI=1, uma IA local de mentira com os dois modelos, no lugar da de verdade. */
const pretendLocalAi = isTest && process.env['HARNESS_FAKE_LOCAL_AI'] === '1';
/**
 * E com HARNESS_FAKE_VOICE_ENGINE=1, o processo de verdade da voz com um motor
 * de mentira, que responde HARNESS_FAKE_VOICE_TEXT e quanto som recebeu.
 */
const pretendVoiceEngine = isTest && process.env['HARNESS_FAKE_VOICE_ENGINE'] === '1';

/** Cada parte do arquivo da IA local, com o nome que a Administração dá a ela. */
const LOCAL_AI_VARIABLE: Readonly<Record<LocalAiPurpose, string>> = { search: 'IA_LOCAL_BUSCA', gardener: 'IA_LOCAL_MODELO', voice: 'IA_LOCAL_VOZ' };

/** Onde ficam os arquivos do próprio app: instalado, ou no repositório durante o desenvolvimento. */
const appFiles = () => ({ packaged: app.isPackaged, resourcesPath: process.resourcesPath, appPath: app.getAppPath() });
/** Os testes apontam o login da Microsoft e o Graph para versões de mentira neste computador. */
const m365Authority = (isTest && process.env['HARNESS_M365_AUTHORITY']) || undefined;
const graphUrl = (isTest && process.env['HARNESS_GRAPH_URL']) || undefined;
/** Nos testes, uma AWS de mentira neste computador (HARNESS_AWS_URL) e as chaves que ela aceita (HARNESS_AWS_KEYS, em JSON). */
const fakeAws = isTest && process.env['HARNESS_AWS_URL'] ? { url: process.env['HARNESS_AWS_URL'], keys: JSON.parse(process.env['HARNESS_AWS_KEYS'] ?? '{}') as { accessKeyId?: string; secretAccessKey?: string } } : undefined;
/** E o login da Microsoft do Azure DevOps. */
const entraAuthority = (isTest && process.env['HARNESS_ENTRA_AUTHORITY']) || undefined;

/** A ligação com o host de agentes do VS Code, para fechar junto com o app. */
let vscodeAgents: VsCodeAgentsService | null = null;

/** Para o motor da IA e a ligação com o VS Code; chame quando o app estiver fechando. */
export const stopServices = async (): Promise<void> => {
  await vscodeAgents?.stop().catch(() => undefined);
  await (copilot?.dispose() ?? Promise.resolve());
};

/** Um valor de Ajustes › Administração, como está agora. */
const variable = (name: string): string | undefined => {
  try {
    return variableValue(data().getSnapshot().variables, name);
  } catch {
    return undefined;
  }
};

/**
 * Os arquivos da IA local, escolhidos pela pessoa na janela do sistema
 * operacional. Nos testes, HARNESS_PICK_FILES (uma lista JSON de caminhos) faz
 * o papel da janela, e HARNESS_LOCAL_AI_CATALOG o do catálogo (o modelo
 * minúsculo dos testes).
 */
async function pickModelFiles(): Promise<string[]> {
  const given = isTest ? process.env['HARNESS_PICK_FILES'] : undefined;
  if (given !== undefined) return JSON.parse(given) as string[];
  const options: OpenDialogOptions = {
    title: t.settings.localAiPickTitle,
    buttonLabel: t.settings.localAiPickButton,
    properties: ['openFile', 'multiSelections'],
  };
  const window = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
  const result = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options);
  return result.canceled ? [] : result.filePaths;
}

function testCatalog(): ModelCatalog | undefined {
  const path = isTest ? process.env['HARNESS_LOCAL_AI_CATALOG'] : undefined;
  return path ? (JSON.parse(readFileSync(path, 'utf8')) as ModelCatalog) : undefined;
}

/** Nos testes, nenhum navegador abre: o endereço é anotado para o teste ler. */
async function openInBrowser(url: string): Promise<void> {
  if (process.env['HARNESS_TEST'] === '1') {
    await mkdir(dataDir(), { recursive: true });
    await appendFile(join(dataDir(), 'enderecos-abertos.log'), `${url}\n`);
    return;
  }
  await shell.openExternal(url);
}

export function createServices(secrets: Secrets | null): Services {
  const connect = session.fromPartition('conexoes');
  let proxyApplied: string | undefined;

  /** Põe o proxy guardado em uso antes de um pedido, quando ele mudou. */
  async function followProxy(): Promise<void> {
    const kept = secrets?.get('HTTPS_PROXY');
    if (kept === proxyApplied) return;
    proxyApplied = kept;
    const proxy = proxyOf(kept);
    await connect.setProxy(proxy ? { proxyRules: proxy.rules } : { mode: 'system' });
  }

  // Um proxy que pergunta quem está aí recebe o usuário e a senha guardados com ele.
  app.on('login', (event, _webContents, details, authInfo, callback) => {
    const proxy = proxyOf(secrets?.get('HTTPS_PROXY'));
    if (!authInfo.isProxy || !proxy?.username) return;
    event.preventDefault();
    callback(proxy.username, proxy.password ?? '');
    void details;
  });

  // Quanto o Maestro consulta: cada pedido que sai por aqui é contado (só o serviço, a hora e o status).
  const meter = createUsageMeter();
  const fetchHere = meter.counted(async (url: string, init?: RequestInit): Promise<Response> => {
    await followProxy();
    return connect.fetch(url, init);
  });
  /**
   * A entrada na AWS que o Polly, o CloudWatch, o Cost Explorer e o
   * CloudFormation usam (a AWS não é IA no app: a IA é o Copilot). Com o login
   * pelo navegador (AWS_ENTRADA=navegador), só o perfil que o login criou:
   * chaves guardadas de antes não passam na frente dele.
   */
  const awsEntry = (): { profile?: string; accessKeyId?: string; secretAccessKey?: string; sessionToken?: string; browserLogin: boolean } => {
    const profile = variable('AWS_PROFILE');
    if (variable('AWS_ENTRADA') === 'navegador') return { ...(profile ? { profile } : {}), browserLogin: true };
    return {
      ...(profile ? { profile } : {}),
      accessKeyId: secrets?.get('AWS_ACCESS_KEY_ID'),
      secretAccessKey: secrets?.get('AWS_SECRET_ACCESS_KEY'),
      sessionToken: secrets?.get('AWS_SESSION_TOKEN'),
      browserLogin: false,
    };
  };
  const awsSigning = (): { profile?: string; accessKeyId?: string; secretAccessKey?: string; sessionToken?: string } => {
    const { browserLogin: _browserLogin, ...signing } = awsEntry();
    return signing;
  };

  /** Os ganchos de "Pôr à prova", quando o motor já abriu: o uso real e o modo ensaio do que roda fora dos serviços dele. */
  const proofHooks = (): WatchHooks | undefined => {
    try {
      return data().proofHooks();
    } catch {
      return undefined;
    }
  };

  // A voz do check-in pela AWS: a entrada na AWS do app, na região dela (ou na POLLY_REGIAO).
  polly = createPollyVoice({
    settings: () => ({
      region: variable('POLLY_REGIAO') ?? variable('AWS_REGION') ?? 'us-east-1',
      voice: variable('POLLY_VOZ') ?? DEFAULT_POLLY_VOICE,
      ...awsSigning(),
    }),
    connected: () => {
      try {
        return data().getSnapshot().connections.some((each) => each.id === 'bedrock' && each.status === 'connected');
      } catch {
        return false;
      }
    },
    fetch: fetchHere as typeof fetch,
    note: (what, detail) => note(what, detail),
    used: (outcome) => proofHooks()?.used('polly', outcome),
    ...(fakeAws ? { endpoint: () => fakeAws.url } : {}),
  });
  const http = createHttp({
    fetch: fetchHere,
    onResponse: ({ url, status, error, ms }) => note('azure devops', { url: maskUrl(url), ...(status ? { status } : {}), ...(error ? { error } : {}), ms }),
  });

  /** O Azure CLI, com o que ele fez anotado: o comando, como terminou e as últimas palavras dele. Nunca o que ele imprimiu. */
  const runNoted: Runner = async (command, args, runOptions) => {
    const started = Date.now();
    try {
      const ran = await runAz(command, args, runOptions);
      meter.count('azure', ran.code === 0 ? {} : { failed: true });
      const said = ran.stderr.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(-3).join(' ').slice(0, 400);
      note('azure cli', { command: args.slice(0, 2).join(' '), how: command.kind, code: ran.code, said, ms: Date.now() - started });
      return ran;
    } catch (error) {
      note('azure cli', { command: args.slice(0, 2).join(' '), how: command.kind, error: String((error as Error)?.message ?? error), ms: Date.now() - started });
      throw error;
    }
  };

  // O Datadog: a API para a Sala e o MCP para os agentes, com o token (ou as chaves) dos segredos cifrados.
  /**
   * O login do Microsoft 365, dividido pelo calendário e pelo Teams. Antes da
   * 0.39 cada um guardava o seu: quem já tinha entrado no Teams (e não no
   * calendário) segue com aquele login, que é do mesmo aplicativo; a próxima
   * renovação o guarda no lugar novo e apaga o antigo.
   */
  const microsoft365 = createGraphLogin(
    {
      fetch: fetchHere,
      authority: m365Authority,
      graph: graphUrl,
      clientId: () => variable('M365_CLIENT_ID'),
      tenant: () => variable('AZURE_TENANT_ID'),
      openUrl: (url) => void openInBrowser(url).catch(() => undefined),
      kept: {
        get: () => secrets?.get('M365_REFRESH_TOKEN') ?? secrets?.get('TEAMS_REFRESH_TOKEN'),
        async set(value) {
          if (!secrets) throw new Error('Secrets cannot be kept on this computer.');
          await secrets.keep('M365_REFRESH_TOKEN', value);
          if (secrets.get('TEAMS_REFRESH_TOKEN') !== undefined) await secrets.keep('TEAMS_REFRESH_TOKEN', null);
        },
      },
      note: ({ url, ...rest }) => note('microsoft 365', { url: maskUrl(String(url)), ...rest }),
    },
    { done: M365_DONE, forbidden: 'm365-no-calendar' },
  );
  // Nos testes, um Datadog de mentira neste computador: a API, o MCP e a página de login.
  const fakeDatadog = isTest && process.env['HARNESS_DATADOG_URL'] ? process.env['HARNESS_DATADOG_URL'] : undefined;
  const datadogUrls = fakeDatadog ? { api: fakeDatadog, mcp: `${fakeDatadog}/v1/mcp`, app: fakeDatadog } : undefined;
  /** O endereço do Datadog colado pela pessoa (DATADOG_URL), ou o site escolhido antes da 0.39. */
  const datadogAddress = (): { site: string; subdomain?: string; app?: string } => {
    const address = parseDatadogUrl(variable('DATADOG_URL'));
    if ('site' in address) return { site: address.site, ...(address.subdomain ? { subdomain: address.subdomain } : {}), app: address.app };
    return { site: variable('DATADOG_SITE') ?? 'datadoghq.com' };
  };
  const datadog = createDatadogService({
    settings: () => ({
      ...datadogAddress(),
      token: secrets?.get('DATADOG_TOKEN'),
      apiKey: secrets?.get('DATADOG_API_KEY'),
      appKey: secrets?.get('DATADOG_APP_KEY'),
    }),
    fetch: fetchHere as typeof fetch,
    note: (what, detail) => note(what, detail),
    // O login do Datadog no navegador: guardado cifrado, renovado sozinho.
    oauth: createDatadogOAuth({
      fetch: fetchHere as typeof fetch,
      openUrl: (url) => void openInBrowser(url).catch(() => undefined),
      kept: {
        get: () => secrets?.get('DATADOG_LOGIN'),
        async set(value) {
          if (!secrets) throw new Error('Secrets cannot be kept on this computer.');
          await secrets.keep('DATADOG_LOGIN', value);
        },
      },
      note: (what, detail) => note(what, detail),
      ...(datadogUrls ? { urls: datadogUrls } : {}),
    }),
    ...(datadogUrls ? { urls: { api: datadogUrls.api, mcp: datadogUrls.mcp } } : {}),
  });
  // Os bancos de dados, só lidos: a senha de cada um vem do cofre aqui mesmo; o login pelo IAM, da entrada na AWS do app.
  const databases = createDatabaseService({
    secret: (name) => secrets?.get(name),
    keepSecret: async (name, value) => {
      if (!secrets) throw new Error('Secrets cannot be kept on this computer.');
      await secrets.set(name, value);
      data().setSecretPresence(name, secrets.names().includes(name));
    },
    awsCredentials: () => credentialsOf({ region: variable('AWS_REGION') ?? 'us-east-1', ...awsSigning() }),
    awsRegion: () => variable('AWS_REGION'),
    note: (what, detail) => note(what, detail),
    // Nos testes, um DBeaver de mentira numa pasta do teste.
    ...(isTest && process.env['HARNESS_DBEAVER_DIR'] ? { dbeaverWorkspaces: [process.env['HARNESS_DBEAVER_DIR']] } : {}),
  });

  /**
   * As ferramentas de fora do código, para os agentes que investigam: as de
   * leitura do Datadog (só com ele conectado) e as dos bancos liberados para os
   * agentes. Cada consulta ao banco fica no registro, com a tarefa.
   */
  // O CloudFormation do especialista: a mesma entrada na AWS do CloudWatch, na região da conexão.
  const awsRegion = (): string => variable('AWS_REGION') ?? 'us-east-1';
  const awsSigningHere = () => ({ region: awsRegion(), ...awsSigning(), ...(fakeAws ? fakeAws.keys : {}) });
  // Vigiado como os serviços do motor: conta o que já rodou de verdade e, com o ensaio da AWS ligado, segura o rascunho (change set).
  const cloudformation = watchService(
    'cloudformation',
    createCloudFormation({
      settings: awsSigningHere,
      fetch: fetchHere as typeof fetch,
      credentials: credentialsOf,
      note: (what, detail) => note(what, detail),
      ...(fakeAws ? { endpoint: () => fakeAws.url, pollMs: 50 } : {}),
    }),
    proofHooks,
  );

  const externalTools = async (context: ExternalContext = {}) => {
    // O especialista em CloudFormation só usa as ferramentas da AWS, presas aos repositórios da tarefa.
    if (context.aws) {
      const taskId = context.taskId;
      return cloudformationTools({
        client: cloudformation,
        canSign: () => canSign(awsSigningHere(), awsConnected()),
        region: awsRegion,
        repositories: context.aws.repositories,
        record: (entry) => {
          if (taskId) data().recordCloudEvidence(taskId, entry);
        },
        now: () => new Date().toISOString(),
      });
    }
    const tools = [];
    try {
      const snapshot = data().getSnapshot();
      const on = snapshot.connections.some((each) => each.id === 'datadog' && each.status === 'connected');
      // Uma análise escolhe só bancos: o Datadog fica de fora dela.
      if (on && !context.databases) tools.push(...(await datadog.agentTools()));
    } catch {
      // Sem o Datadog, segue com o resto.
    }
    try {
      tools.push(
        ...databaseTools({
          service: databases,
          databases: () => data().getSnapshot().databases ?? [],
          record: (entry) => data().recordDatabaseQuery(entry),
          ...(context.taskId ? { taskId: context.taskId } : {}),
          ...(context.databases ? { only: context.databases } : {}),
        }),
      );
    } catch {
      // Sem os bancos, segue com o resto.
    }
    return tools;
  };

  /** Como entrar no GitHub (Conexões › GitHub Copilot): github.com, o GitHub da empresa (ghe.com) ou a conta EMU pelo login da Microsoft. */
  const githubLogin = (): GithubLogin => {
    const said = variable('GITHUB_ENTRADA');
    if (said === 'github' || said === 'ghe' || said === 'entra') return said;
    return variable('GITHUB_HOST') ? 'ghe' : 'github';
  };
  copilot = createCopilotService({
    async motor(step, signal) {
      const here = await motorHere({ cacheDir: motorDir(), variable: variable('COPILOT_MOTOR') });
      if (here) return here;
      step({ kind: 'downloading', percent: 0 });
      return downloadMotor({ cacheDir: motorDir(), fetch: fetchHere, signal, onProgress: (percent) => step({ kind: 'downloading', percent }) });
    },
    home: join(dataDir(), 'copilot'),
    token: () => secrets?.get('COPILOT_GITHUB_TOKEN'),
    // Um domínio próprio só vale para o GitHub da empresa (ghe.com); antes de GITHUB_ENTRADA existir, tê-lo já dizia isso.
    githubHost: () => (githubLogin() === 'ghe' ? variable('GITHUB_HOST') : undefined),
    githubLogin,
    model: () => variable('COPILOT_MODELO'),
    openUrl: (url) => void openInBrowser(url).catch(() => undefined),
    // O motor pergunta ao app qual proxy usar: o guardado em Administração, ou o que o Windows usa.
    async resolveProxy(url) {
      const kept = proxyOf(secrets?.get('HTTPS_PROXY'));
      if (kept) return `PROXY ${kept.rules.replace(/^[a-z]+:\/\//, '')}`;
      await followProxy();
      return (await connect.resolveProxy(url)) || undefined;
    },
    proxyLogin() {
      const kept = proxyOf(secrets?.get('HTTPS_PROXY'));
      return kept?.username ? { username: kept.username, password: kept.password ?? '' } : undefined;
    },
    note,
    onTokens: (tokens) => data().recordTokens(tokens),
    externalTools,
    // As skills do projeto, o ajudante de leitura e a memória dos agentes: tudo feito pelo app.
    agentSupport: createAgentSupport({
      snapshot: () => data().getSnapshot(),
      used: (outcome) => proofHooks()?.used('skills', outcome),
      suggest: (lesson) => data().suggestBrainNote(lesson),
      brainSkillsDir: join(dataDir(), 'cerebro', 'skills'),
      stagingDir: join(dataDir(), 'copilot', 'skills'),
    }),
  });

  /** Se a AWS está conectada no app (a conexão "AWS", de id bedrock). */
  const awsConnected = (): boolean => {
    try {
      return data().getSnapshot().connections.some((each) => each.id === 'bedrock' && each.status === 'connected');
    } catch {
      return false;
    }
  };

  /** Como entrar no Azure DevOps. Nos testes com um Azure CLI de mentira (HARNESS_AZ), ele, a não ser que o teste escolha outra forma. */
  const azureLogin = (): AzureLogin => {
    const chosen = (() => {
      try {
        const given = data().getSnapshot().variables.find((each) => each.name === 'AZURE_DEVOPS_ENTRADA');
        return given && given.source !== 'default' ? given.value : undefined;
      } catch {
        return undefined;
      }
    })();
    if (!chosen && isTest && process.env['HARNESS_AZ']) return 'az';
    const value = chosen ?? variable('AZURE_DEVOPS_ENTRADA');
    return value === 'az' || value === 'pat' ? value : 'microsoft';
  };

  const azure = createAzureService({
    http,
    az: () => {
      const command = findAz();
      return command ? createAzCli({ command, run: runNoted }) : null;
    },
    pat: () => secrets?.get('AZURE_DEVOPS_PAT'),
    login: azureLogin,
    // O login da Microsoft da própria pessoa, como a extensão do Azure: o login renovável fica cifrado.
    entra: createEntraLogin({
      fetch: fetchHere,
      authority: entraAuthority,
      clientId: () => variable('AZURE_DEVOPS_CLIENT_ID'),
      openUrl: (url) => void openInBrowser(url).catch(() => undefined),
      kept: {
        get: () => secrets?.get('AZURE_DEVOPS_LOGIN'),
        async set(value) {
          if (!secrets) throw new Error('Secrets cannot be kept on this computer.');
          await secrets.keep('AZURE_DEVOPS_LOGIN', value);
        },
      },
      note: ({ url, ...rest }) => note('azure devops login', { url: maskUrl(String(url)), ...rest }),
    }),
  });

  /** As skills que os agentes recebem, de todos os repositórios clonados e do Cérebro (a conferência de "Pôr à prova"). */
  const allSkills = async (): Promise<{ count: number; repositories: number }> => {
    const repositories = data()
      .getSnapshot()
      .repositories.filter((repository) => repository.localPath)
      .map((repository) => ({ name: repository.name, path: repository.localPath }));
    const found = await collectSkills({ repositories, brainDir: join(dataDir(), 'cerebro', 'skills') });
    return { count: found.length, repositories: new Set(found.map((skill) => skill.from).filter((from) => from !== 'cerebro')).size };
  };

  /** Um modelo mínimo, que a AWS só valida: um recurso que não custa nem cria nada enquanto não sobe. */
  const PROBE_TEMPLATE = JSON.stringify({ AWSTemplateFormatVersion: '2010-09-09', Description: 'Maestro: conferencia', Resources: { Conferencia: { Type: 'AWS::CloudFormation::WaitConditionHandle' } } });

  return {
    // "Pôr à prova": o que não é um serviço do motor, lido de verdade.
    probes: {
      async cloudformation() {
        if (!canSign(awsSigningHere(), awsConnected())) throw new Error('The AWS is not connected.');
        const region = awsRegion();
        const who = await cloudformation.whoAmI(region);
        const refused = await cloudformation.validate(PROBE_TEMPLATE, region);
        if (refused) throw new Error(`ValidationError: ${refused}`);
        return { account: maskAccount(who.account) || '?', region };
      },
      async polly() {
        if (!polly) throw new Error('The Polly voice is not ready.');
        return polly.voices();
      },
      skills: allSkills,
      mcp: () => mcpProbe(),
    },
    // A saúde de produção depois da Subida: os alarmes e os logs, com a mesma entrada na AWS (na SAUDE_REGIAO, se for outra).
    health: createCloudWatchService({
      settings: () => ({
        region: variable('SAUDE_REGIAO') ?? variable('AWS_REGION') ?? 'us-east-1',
        ...awsSigning(),
        // Nos testes, as chaves da AWS de mentira.
        ...(fakeAws ? fakeAws.keys : {}),
      }),
      connected: awsConnected,
      fetch: fetchHere as typeof fetch,
      note: (what, detail) => note(what, detail),
      ...(fakeAws ? { endpoint: () => fakeAws.url } : {}),
    }),
    azure,
    datadog,
    // Os agentes do VS Code: só o host deste computador, pelo endereço guardado em VSCODE_AGENT_HOST.
    vscodeAgents: (vscodeAgents = createVsCodeAgents({ address: () => secrets?.get('VSCODE_AGENT_HOST'), note: (what, detail) => note(what, detail) })),
    databases,
    // As bibliotecas de cada clone: a versão mais nova (npm, NuGet, PyPI, Go) e as falhas conhecidas (OSV). Só nomes e versões saem do computador.
    dependencies: createDependencyService({ fetch: fetchHere as typeof fetch, note: (what, detail) => note(what, detail) }),
    repos: createReposService({
      git: () => findGit(),
      authorization: (signal) => azure.gitAuthorization(signal),
      proxy: () => secrets?.get('HTTPS_PROXY'),
      worktrees: join(dataDir(), 'correcoes'),
      // Nos testes do app, nada abre de verdade.
      openEditor: async (paths) => (process.env['HARNESS_TEST'] === '1' ? 'folder' : openInEditor(paths, (path) => shell.openPath(path))),
    }),
    // O Microsoft 365: um login só (o aplicativo do Entra ID de M365_CLIENT_ID) para o calendário e o Teams.
    calendar: createM365Service({ login: microsoft365 }),
    teams: createTeamsService({ login: microsoft365 }),
    // A IA local: os arquivos numa pasta só deles, os modelos num processo à parte.
    localAi: pretendLocalAi
      ? createFakeServices({ delayMs: 50, projects: () => [], localAi: { search: true, gardener: true } }).localAi
      : createLocalAiService({
          dir: localAiDir,
          variable: (purpose) => variable(LOCAL_AI_VARIABLE[purpose]),
          pickFiles: pickModelFiles,
          fork: () => forkLocalAi(),
          // Feito a partir das notas, ao lado delas; nunca nas cópias de segurança, e refeito quando falta.
          vectorsFile: () => join(dataDir(), 'cerebro', '.indice', 'vetores.json'),
          catalog: testCatalog(),
        }),
    usage: meter,
    // A atualização automática: só o app instalado no Windows se atualiza; nos testes, nunca.
    updater: createUpdater({ supported: app.isPackaged && process.platform === 'win32' && !isTest, secret: (name) => secrets?.get(name) }),
    // A voz: o modelo de voz é um dos arquivos da IA local; ela roda num processo à parte.
    voice: createVoiceService({
      async model() {
        const here = await modelHere('voice', { dir: localAiDir(), variable: variable(LOCAL_AI_VARIABLE.voice), catalog: testCatalog() });
        if (!here || here.from === 'bad-variable') return null;
        return { path: here.path, bytes: here.from === 'chosen' ? here.pin.bytes : here.bytes };
      },
      fork: () =>
        forkVoice({
          addon: voiceAddonPath(appFiles()),
          ...(pretendVoiceEngine ? { fakeText: process.env['HARNESS_FAKE_VOICE_TEXT'] ?? 'Parei na validação do valor.' } : {}),
        }),
      testClip: () => voiceResource('teste.wav', appFiles()),
      threads: voiceThreads(cpus().length),
    }),
    // A entrada na AWS (a conexão "AWS", de id bedrock): a região e o perfil vêm de Administração; as chaves, dos segredos cifrados. Não é IA.
    aws: pretendAi
      ? createFakeServices({ delayMs: Number(process.env['HARNESS_FAKE_AI_MS']) || 300, projects: () => [] }).aws
      : createAwsAccount({
          settings: () => ({ region: awsRegion(), ...awsEntry(), ...(fakeAws ? fakeAws.keys : {}) }),
          // O login do console pelo navegador, como o aws login, sem precisar do AWS CLI.
          browserLogin: createAwsConsoleLogin({ openUrl: (url) => void openInBrowser(url).catch(() => undefined) }),
          fetch: fetchHere as typeof fetch,
          note: (what, detail) => note(what, detail),
          ...(fakeAws ? { endpoint: () => fakeAws.url } : {}),
        }),
    // HARNESS_FAKE_AI_MS: quanto tempo leva cada passo de mentira, para um teste que precisa de tempo entre eles.
    ai: pretendAi ? createFakeServices({ delayMs: Number(process.env['HARNESS_FAKE_AI_MS']) || 300, projects: () => [] }).ai : copilot,
  };
}
