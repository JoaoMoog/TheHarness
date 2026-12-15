import type { Variable } from '../model';

/**
 * Os valores que o app usa para se conectar, mostrados em Ajustes › Administração
 * como as variáveis de um arquivo `.env`. Os botões "Conectar" preenchem o que
 * acham; a pessoa pode mudar qualquer um deles à mão.
 *
 * Segredos (tokens, um proxy que pode levar uma senha) vão num sentido só: são
 * guardados cifrados pelo app de computador e nunca voltam para a tela, para uma
 * configuração copiada ou para um diagnóstico.
 */

export type VariableKind = 'url' | 'org' | 'guid' | 'folder' | 'file' | 'text' | 'number' | 'secret' | 'choice' | 'region';
export type VariableGroup = 'azure' | 'repos' | 'quality' | 'ai' | 'copilot' | 'aws' | 'datadog' | 'microsoft' | 'local-ai' | 'network' | 'app';

export interface VariableDef {
  name: string;
  group: VariableGroup;
  kind: VariableKind;
  secret: boolean;
  /** Usado enquanto ninguém deu um valor. */
  fallback?: string;
  /** Como é um valor, mostrado no campo vazio. */
  example?: string;
  /** Para números: o menor aceito. */
  min?: number;
  /** Para números: o maior aceito (10.000 quando não diz). */
  max?: number;
  /** Para uma escolha: os valores aceitos. */
  options?: readonly string[];
}

export const VARIABLES: readonly VariableDef[] = [
  { name: 'AZURE_DEVOPS_ORG', group: 'azure', kind: 'org', secret: false, example: 'https://dev.azure.com/empresa' },
  { name: 'AZURE_TENANT_ID', group: 'azure', kind: 'guid', secret: false, example: '00000000-0000-0000-0000-000000000000' },
  // Como entrar no Azure DevOps: o login da Microsoft da própria pessoa (padrão), o Azure CLI ou um token pessoal.
  { name: 'AZURE_DEVOPS_ENTRADA', group: 'azure', kind: 'choice', secret: false, fallback: 'microsoft', options: ['microsoft', 'az', 'pat'] },
  // O aplicativo que pede o login da Microsoft: o do Visual Studio, a não ser que a TI diga outro.
  { name: 'AZURE_DEVOPS_CLIENT_ID', group: 'azure', kind: 'guid', secret: false, example: '872cd9fa-d31f-45e0-9eab-6e460a02d1f1' },
  { name: 'AZURE_DEVOPS_PAT', group: 'azure', kind: 'secret', secret: true },
  { name: 'PASTA_REPOSITORIOS', group: 'repos', kind: 'folder', secret: false, example: 'C:\\src' },
  // Como rodar os testes de um repositório, quando o app não descobre sozinho (a revisão e o agente de dependências usam).
  { name: 'TESTES_COMANDO', group: 'repos', kind: 'text', secret: false, example: 'npm test' },
  { name: 'SEGREDOS_NO_CODIGO', group: 'repos', kind: 'choice', secret: false, fallback: 'bloquear', options: ['bloquear', 'avisar', 'desligado'] },
  // A revisão da IA do pull request de uma subida: "bloquear" segura um problema sério, "avisar" só comenta.
  { name: 'REVISAO_IA', group: 'ai', kind: 'choice', secret: false, fallback: 'bloquear', options: ['bloquear', 'avisar', 'desligada'] },
  // Quando a pipeline de uma tarefa quebra por código ou teste: "propor" (padrão) pede aprovação, "fazer" corrige e abre o PR sozinho.
  { name: 'BUILD_CORRECAO_IA', group: 'ai', kind: 'choice', secret: false, fallback: 'propor', options: ['propor', 'fazer', 'desligada'] },
  // As novidades da Sala: "ligado" deixa a IA resumir e pôr em ordem; desligado, a lista vem na ordem do app.
  { name: 'RESUMO_IA', group: 'ai', kind: 'choice', secret: false, fallback: 'ligado', options: ['ligado', 'desligado'] },
  // Quanto a IA (o Copilot) pode gastar por mês, em dólares: passar perto ou acima vira aviso. 0: sem orçamento.
  { name: 'IA_ORCAMENTO_MES', group: 'ai', kind: 'number', secret: false, fallback: '0', min: 0, max: 1_000_000 },
  // O modelo dos agentes que só leem e classificam (as mensagens do Teams): "basico" usa o mais barato do Copilot.
  { name: 'MODELO_BASICO', group: 'ai', kind: 'text', secret: false, fallback: 'basico' },
  { name: 'COPILOT_GITHUB_TOKEN', group: 'copilot', kind: 'secret', secret: true },
  { name: 'COPILOT_MOTOR', group: 'copilot', kind: 'file', secret: false, example: 'C:\\copilot\\copilot-runtime.exe' },
  { name: 'COPILOT_MODELO', group: 'copilot', kind: 'text', secret: false, fallback: 'auto' },
  // O motor da IA recusa um teto abaixo de 30 créditos.
  { name: 'COPILOT_LIMITE_CREDITOS', group: 'copilot', kind: 'number', secret: false, fallback: '50', min: 30 },
  // O que o Automático pode gastar num dia: cerca do que uma licença Copilot Business dá por dia útil (1.900 por mês).
  { name: 'COPILOT_LIMITE_DIA', group: 'copilot', kind: 'number', secret: false, fallback: '100', min: 30 },
  { name: 'GITHUB_ENTRADA', group: 'copilot', kind: 'choice', secret: false, fallback: 'github', options: ['github', 'ghe', 'entra'] },
  { name: 'GITHUB_HOST', group: 'copilot', kind: 'url', secret: false, example: 'https://empresa.ghe.com' },
  // A entrada na AWS (não é IA: a saúde de produção, os custos, o CloudFormation). Sem chaves nem perfil, vale o que a AWS já tem neste computador.
  // "navegador": o login do console pelo navegador, feito pelo app (como o aws login); "perfil": chaves de acesso ou perfil, como antes.
  { name: 'AWS_ENTRADA', group: 'aws', kind: 'choice', secret: false, fallback: 'perfil', options: ['navegador', 'perfil'] },
  { name: 'AWS_REGION', group: 'aws', kind: 'region', secret: false, fallback: 'us-east-1', example: 'sa-east-1' },
  { name: 'AWS_PROFILE', group: 'aws', kind: 'text', secret: false, example: 'empresa-dev' },
  { name: 'AWS_ACCESS_KEY_ID', group: 'aws', kind: 'secret', secret: true },
  { name: 'AWS_SECRET_ACCESS_KEY', group: 'aws', kind: 'secret', secret: true },
  { name: 'AWS_SESSION_TOKEN', group: 'aws', kind: 'secret', secret: true },
  // A saúde de produção depois da Subida: por quanto tempo olhar (0 desliga), quais alarmes, quais logs e o que é erro.
  { name: 'SAUDE_JANELA_MINUTOS', group: 'aws', kind: 'number', secret: false, fallback: '30', min: 0 },
  { name: 'SAUDE_ALARMES', group: 'aws', kind: 'text', secret: false, example: 'prod-' },
  { name: 'SAUDE_LOGS', group: 'aws', kind: 'text', secret: false, example: '/aws/lambda/api-prod, /ecs/portal-prod' },
  { name: 'SAUDE_FILTRO_ERRO', group: 'aws', kind: 'text', secret: false, fallback: '?ERROR ?Error ?Exception' },
  { name: 'SAUDE_LIMITE_ERROS', group: 'aws', kind: 'number', secret: false, fallback: '20', min: 1 },
  { name: 'SAUDE_REGIAO', group: 'aws', kind: 'region', secret: false, example: 'sa-east-1' },
  // Um alarme de produção que dispara: "propor" mostra na Sala e espera o clique; "fazer" cria o card de bug e chama o agente sozinho.
  { name: 'PRODUCAO_ERRO_CARD', group: 'aws', kind: 'choice', secret: false, fallback: 'propor', options: ['desligado', 'propor', 'fazer'] },
  // A sala de guerra do incidente: de quantos em quantos minutos o Maestro lembra de mandar o status para o time.
  { name: 'INCIDENTE_STATUS_MIN', group: 'aws', kind: 'number', secret: false, fallback: '30', min: 10 },
  // Script de banco numa Subida: "exigir" (padrão) segura o pull request até cada um ter o script que desfaz; "avisar" só mostra o que falta.
  { name: 'BANCO_VOLTA', group: 'aws', kind: 'choice', secret: false, fallback: 'exigir', options: ['exigir', 'avisar'] },
  // O custo da AWS por sistema: a tag de custo que diz o sistema de cada recurso, e quanto a mais (%) depois de uma Subida vira aviso.
  { name: 'AWS_CUSTO_TAG', group: 'aws', kind: 'text', secret: false, example: 'sistema' },
  { name: 'AWS_CUSTO_ALERTA', group: 'aws', kind: 'number', secret: false, fallback: '30', min: 10 },
  // O Datadog: o endereço que a pessoa usa no navegador (o login vai por ele), o site da conta, o token (ou as chaves antigas), o ambiente e os serviços olhados, e o filtro dos monitores.
  { name: 'DATADOG_URL', group: 'datadog', kind: 'url', secret: false, example: 'https://suaempresa.datadoghq.com' },
  { name: 'DATADOG_SITE', group: 'datadog', kind: 'choice', secret: false, fallback: 'datadoghq.com', options: ['datadoghq.com', 'us3.datadoghq.com', 'us5.datadoghq.com', 'datadoghq.eu', 'ap1.datadoghq.com', 'ap2.datadoghq.com', 'uk1.datadoghq.com'] },
  { name: 'DATADOG_TOKEN', group: 'datadog', kind: 'secret', secret: true },
  { name: 'DATADOG_API_KEY', group: 'datadog', kind: 'secret', secret: true },
  { name: 'DATADOG_APP_KEY', group: 'datadog', kind: 'secret', secret: true },
  { name: 'DATADOG_AMBIENTE', group: 'datadog', kind: 'text', secret: false, example: 'prod' },
  { name: 'DATADOG_SERVICOS', group: 'datadog', kind: 'text', secret: false, example: 'portal-api, boletos-worker' },
  { name: 'DATADOG_MONITORES', group: 'datadog', kind: 'text', secret: false, example: 'team:pagamentos' },
  // O app que a TI da empresa registrou para o Maestro ler o calendário. O diretório é o de AZURE_TENANT_ID.
  { name: 'M365_CLIENT_ID', group: 'microsoft', kind: 'guid', secret: false, example: '00000000-0000-0000-0000-000000000000' },
  // Um pedido que chega pelo Teams: "fazer" cria o card no board sozinho, com o tipo que a IA escolheu; "propor" deixa em "Para aprovar".
  { name: 'TEAMS_CARD', group: 'microsoft', kind: 'choice', secret: false, fallback: 'propor', options: ['propor', 'fazer'] },
  // O grupo do Teams onde cada funcionalidade em homologação é postada para quem testa (o id da conversa e o nome), e se o post sai sozinho.
  { name: 'TEAMS_HOMOLOGACAO_GRUPO', group: 'microsoft', kind: 'text', secret: false, example: '19:abc123@thread.v2' },
  { name: 'TEAMS_HOMOLOGACAO_NOME', group: 'microsoft', kind: 'text', secret: false, example: 'Homologação - Pagamentos' },
  { name: 'TEAMS_HOMOLOGACAO', group: 'microsoft', kind: 'choice', secret: false, fallback: 'propor', options: ['propor', 'fazer'] },
  // O grupo do time no Teams: a daily, a retrospectiva, as notas e o cartão de entrega vão para lá, sempre depois do "Aprovar".
  { name: 'TEAMS_TIME_GRUPO', group: 'microsoft', kind: 'text', secret: false, example: '19:time123@thread.v2' },
  { name: 'TEAMS_TIME_NOME', group: 'microsoft', kind: 'text', secret: false, example: 'Time Pagamentos' },
  // Os arquivos de modelo da IA local, onde a equipe de TI os deixou (usados como estão, sem cópia).
  { name: 'IA_LOCAL_MODELO', group: 'local-ai', kind: 'file', secret: false, example: 'C:\\modelos\\Qwen3.5-4B-Q4_K_M.gguf' },
  { name: 'IA_LOCAL_BUSCA', group: 'local-ai', kind: 'file', secret: false, example: 'C:\\modelos\\Qwen3-Embedding-0.6B-Q8_0.gguf' },
  { name: 'IA_LOCAL_VOZ', group: 'local-ai', kind: 'file', secret: false, example: 'C:\\modelos\\ggml-small-q8_0.bin' },
  { name: 'HTTPS_PROXY', group: 'network', kind: 'secret', secret: true },
  { name: 'ATUALIZACOES', group: 'app', kind: 'text', secret: false, fallback: 'github:JoaoMoog/TheHarness', example: 'https://bucket.s3.sa-east-1.amazonaws.com/maestro' },
  { name: 'ATUALIZACOES_TOKEN', group: 'app', kind: 'secret', secret: true },
  // Os agentes do VS Code (Agent Host Protocol): o endereço do host deste computador, que leva o token dele.
  { name: 'VSCODE_AGENT_HOST', group: 'app', kind: 'secret', secret: true, example: 'ws://127.0.0.1:…' },
  // Qualidade antes da homologação (`domain/quality`).
  // Os critérios de aceite viram cenários e testes: "ao-comecar" quando a tarefa começa, "propor" só pelo botão.
  { name: 'CRITERIOS_VIRAM_TESTES', group: 'quality', kind: 'choice', secret: false, fallback: 'ao-comecar', options: ['ao-comecar', 'propor', 'desligado'] },
  // A lista de "pronto" antes da homologação: "bloquear" segura a subida, "avisar" só mostra.
  { name: 'PRONTO_ANTES_HML', group: 'quality', kind: 'choice', secret: false, fallback: 'bloquear', options: ['bloquear', 'avisar', 'desligado'] },
  // A partir de quantas linhas um PR é grande: o Maestro avisa e a IA sugere como dividir.
  { name: 'PR_LIMITE_LINHAS', group: 'quality', kind: 'number', secret: false, fallback: '400', min: 50 },
  // Na revisão antes do PR, os testes ligados aos arquivos mudados rodam antes da suíte inteira.
  { name: 'TESTES_DO_QUE_MUDOU', group: 'quality', kind: 'choice', secret: false, fallback: 'ligado', options: ['ligado', 'desligado'] },
  // O comando dos testes do que mudou, quando o app não descobre sozinho: {arquivos} vira os arquivos mudados.
  { name: 'TESTES_RAPIDOS_COMANDO', group: 'quality', kind: 'text', secret: false, example: 'npx vitest related --run {arquivos}' },
  // Quanta revisão o PR pede, pelo risco: baixo fica com a IA e um ok rápido; alto pede duas pessoas.
  { name: 'REVISAO_PELO_RISCO', group: 'quality', kind: 'choice', secret: false, fallback: 'ligada', options: ['ligada', 'desligada'] },
  { name: 'REVISAO_RISCO_BAIXO_ATE', group: 'quality', kind: 'number', secret: false, fallback: '30', min: 1 },
  { name: 'REVISAO_RISCO_ALTO_DESDE', group: 'quality', kind: 'number', secret: false, fallback: '60', min: 1 },
];

/**
 * O que a aba Avançado mostra (0.68.0): só o que nenhum login, cartão de
 * Conexões ou pergunta de Geral preenche, o que a TI costuma passar. As outras
 * variáveis continuam valendo quando já têm um valor (guardado, levado de outro
 * computador ou colado numa configuração), só não aparecem mais na tela.
 */
export const ADVANCED_VARIABLES: readonly string[] = [
  'HTTPS_PROXY',
  'ATUALIZACOES',
  'ATUALIZACOES_TOKEN',
  'COPILOT_MOTOR',
  'SAUDE_ALARMES',
  'SAUDE_LOGS',
  'AWS_CUSTO_TAG',
  'DATADOG_SERVICOS',
  'DATADOG_MONITORES',
  'IA_LOCAL_MODELO',
  'IA_LOCAL_BUSCA',
  'IA_LOCAL_VOZ',
];

/** Os grupos do Avançado, na ordem da tela: a rede e o app primeiro, que é o que a TI mais passa. */
export const ADVANCED_GROUPS: readonly VariableGroup[] = ['network', 'app', 'copilot', 'aws', 'datadog', 'local-ai'];

export const VARIABLE_GROUPS: readonly VariableGroup[] = ['azure', 'repos', 'quality', 'ai', 'copilot', 'aws', 'datadog', 'microsoft', 'local-ai', 'network', 'app'];

const BY_NAME = new Map(VARIABLES.map((variable) => [variable.name, variable]));

export function variableDef(name: string): VariableDef | undefined {
  return BY_NAME.get(name);
}

/** O que foi dado para uma variável que não é segredo, e por quem. */
export interface KeptValue {
  value: string;
  source: 'you' | 'connect';
}

/**
 * A lista que a tela mostra: todas as variáveis, com o valor (ou só que o
 * segredo está definido), e de onde o valor veio.
 */
export function variablesOf(kept: Readonly<Record<string, KeptValue>>, secretsSet: ReadonlySet<string>): Variable[] {
  return VARIABLES.map((def): Variable => {
    if (def.secret) return { name: def.name, set: secretsSet.has(def.name), source: secretsSet.has(def.name) ? 'you' : 'default' };
    const given = kept[def.name];
    if (given) return { name: def.name, value: given.value, set: true, source: given.source };
    return def.fallback === undefined
      ? { name: def.name, set: false, source: 'default' }
      : { name: def.name, value: def.fallback, set: true, source: 'default' };
  });
}

/** O valor em uso para uma variável que não é segredo: o que foi dado, ou o valor padrão dela. */
export function variableValue(variables: readonly Variable[], name: string): string | undefined {
  const found = variables.find((variable) => variable.name === name);
  return found?.value ?? variableDef(name)?.fallback;
}

export type VariableProblem = 'unknown' | 'secret' | 'empty' | 'not-an-address' | 'not-an-id' | 'not-a-number' | 'not-an-option' | 'not-a-region';

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Uma região da AWS: "us-east-1", "sa-east-1", "eu-central-2". */
const AWS_REGION = /^[a-z]{2}(?:-gov)?-[a-z]+-\d$/;
/** O nome próprio de uma organização: letras, dígitos e hífens, como o Azure DevOps permite. */
const ORG_NAME = /^[a-z0-9][a-z0-9-]{0,49}$/i;

/** Endereços com que o app pode falar. http simples só neste computador, para testes. */
function address(value: string): URL | null {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:') return url;
    if (url.protocol === 'http:' && (url.hostname === '127.0.0.1' || url.hostname === 'localhost')) return url;
  } catch {
    // Nem é um endereço.
  }
  return null;
}

/**
 * O endereço da organização, do jeito que tiver sido escrito: o endereço do
 * navegador, o antigo `empresa.visualstudio.com`, ou só o nome.
 */
export function organizationUrl(value: string): string | null {
  const given = value.trim().replace(/\/+$/, '');
  if (ORG_NAME.test(given)) return `https://dev.azure.com/${given.toLowerCase()}`;
  const url = address(given.includes('://') ? given : `https://${given}`);
  if (!url) return null;
  const host = url.hostname.toLowerCase();
  const [first] = url.pathname.split('/').filter(Boolean);
  if (host === 'dev.azure.com') return first && ORG_NAME.test(first) ? `https://dev.azure.com/${first.toLowerCase()}` : null;
  const old = /^([a-z0-9][a-z0-9-]*)\.visualstudio\.com$/.exec(host);
  if (old) return `https://dev.azure.com/${old[1]}`;
  // O resto (um servidor de mentira nos testes, um proxy na frente do Azure DevOps Server) fica como foi escrito.
  return first ? `${url.origin}/${first}` : null;
}

/**
 * Confere um valor que a pessoa digitou e o põe no formato de costume. Segredos
 * não são conferidos aqui: vão direto para o app de computador.
 */
export function checkVariable(name: string, raw: string): { value: string } | { problem: VariableProblem } {
  const def = variableDef(name);
  if (!def) return { problem: 'unknown' };
  if (def.secret) return { problem: 'secret' };
  const value = raw.trim().replace(/^["']|["']$/g, '');
  if (!value) return { problem: 'empty' };
  switch (def.kind) {
    case 'org': {
      const url = organizationUrl(value);
      return url ? { value: url } : { problem: 'not-an-address' };
    }
    case 'url': {
      const url = address(value.includes('://') ? value : `https://${value}`);
      return url ? { value: url.origin } : { problem: 'not-an-address' };
    }
    case 'guid':
      return GUID.test(value) ? { value: value.toLowerCase() } : { problem: 'not-an-id' };
    case 'number': {
      const number = Number(value);
      return Number.isInteger(number) && number >= (def.min ?? 1) && number <= (def.max ?? 10_000) ? { value: String(number) } : { problem: 'not-a-number' };
    }
    case 'choice': {
      const chosen = value.toLowerCase();
      return def.options?.includes(chosen) ? { value: chosen } : { problem: 'not-an-option' };
    }
    case 'region': {
      const region = value.toLowerCase();
      return AWS_REGION.test(region) ? { value: region } : { problem: 'not-a-region' };
    }
    default:
      return { value };
  }
}

const HEADER = '# Maestro: configuração de conexão (sem tokens)';

/**
 * A configuração para passar a um colega: só as variáveis que não são segredo
 * e a que alguém deu um valor. Montada a partir da lista do que pode sair,
 * nunca de "tudo menos os segredos".
 */
export function exportVariables(variables: readonly Variable[]): string {
  const lines = VARIABLES.filter((def) => !def.secret).flatMap((def) => {
    const found = variables.find((variable) => variable.name === def.name);
    return found && found.source !== 'default' && found.value !== undefined ? [`${def.name}=${found.value}`] : [];
  });
  return `${[HEADER, ...lines].join('\n')}\n`;
}

export interface ImportedVariables {
  /** Conferidos e no formato de costume, prontos para guardar. */
  values: Record<string, string>;
  /** Nomes que ficaram de fora: desconhecidos, segredos, ou com um valor que não serve. */
  skipped: string[];
}

/** Lê uma configuração que alguém copiou (ou um arquivo `.env`). Os segredos que houver nela ficam de fora. */
export function importVariables(text: string): ImportedVariables {
  const values: Record<string, string> = {};
  const skipped: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(trimmed);
    if (!match) continue;
    const [, name = '', raw = ''] = match;
    const checked = checkVariable(name, raw);
    if ('value' in checked) values[name] = checked.value;
    else skipped.push(name);
  }
  return { values, skipped };
}
