/** O modelo deste contexto: as conexões e as variáveis. O resto do modelo está em `domain/model.ts`. */

/* ---------------------------------------------------------------- conexões */

export type ConnectionId = 'copilot' | 'bedrock' | 'azure' | 'calendar' | 'folders' | 'teams' | 'datadog';
/** As conexões que a pessoa conecta com um botão. */
export type ConnectableId = 'azure' | 'copilot' | 'bedrock' | 'calendar' | 'teams' | 'datadog';
/** Por que um clone não deu certo, em palavras que a tela sabe dizer. */
export type CloneProblem = 'git-missing' | 'auth' | 'offline' | 'exists' | 'unexpected';
/**
 * Quem faz o trabalho de IA do app: o GitHub Copilot do usuário, só ele
 * (decisão de 13/12/2026). A conexão `bedrock` continua existindo com esse id
 * por compatibilidade, mas é a entrada na AWS (a saúde de
 * produção, os custos, o CloudFormation), não uma IA.
 */
export type AiProviderId = 'copilot';
/** Quem cobrou um gasto de IA já registrado: o Copilot, ou o Bedrock nos gastos antigos (até a 0.33). */
export type SpendProviderId = AiProviderId | 'bedrock';
/**
 * `connecting` enquanto o "Conectar" está em andamento; `unavailable` é uma
 * conexão que esta versão do app ainda não oferece.
 */
export type ConnectionStatus = 'connected' | 'connecting' | 'attention' | 'disconnected' | 'manual' | 'unavailable';

/** Como o app entrou. */
export type ConnectionMethod = 'microsoft' | 'az' | 'pat' | 'gh' | 'device' | 'token' | 'github' | 'entra' | 'm365' | 'm365-code' | 'aws-profile' | 'aws-keys' | 'aws-api-key' | 'aws-console' | 'datadog-token' | 'datadog-keys' | 'datadog-oauth';

/** Em que ponto está o "Conectar", quando a pessoa tem algo para ver ou fazer. */
export type ConnectionStep =
  | { kind: 'starting' }
  /** O motor por trás da IA está sendo baixado; isso só acontece uma vez. */
  | { kind: 'downloading'; percent: number }
  /** O login da Microsoft está aberto, no navegador ou numa janela do Windows. */
  | { kind: 'waiting-login' }
  /** Um login (o do GitHub, ou o da Microsoft para o calendário) está aberto no navegador; `url` o abre de novo. */
  | { kind: 'waiting-browser'; url: string }
  /** Um código para digitar no site do GitHub (ou da Microsoft). */
  | { kind: 'device-code'; code: string; url: string }
  /**
   * Em quais projetos do Azure a pessoa trabalha; os que já estão em uso vêm marcados.
   * `repositories`: os repositórios de cada um, para escolher quais o app usa.
   * `boards`: o projeto tem quadros, então pode ser o que guarda os cards.
   * `cardsProject`: o projeto que hoje guarda os cards de todos, se há um.
   */
  | {
      kind: 'choose-projects';
      /** `shared`: veio marcado de uma configuração recebida, com os repositórios dela em `sharedRepositories`. */
      projects: Array<{ name: string; chosen: boolean; boards?: boolean; repositories?: string[]; shared?: boolean; sharedRepositories?: string[] }>;
      cardsProject?: string;
      /** Todos os projetos da organização, para escolher o que guarda os cards: ele pode não ter time da pessoa nem código. */
      cardsChoices?: string[];
    };

/** Por que uma conexão precisa de atenção. Cada motivo é dito em palavras simples, com o que fazer. */
export type ConnectionProblemKind =
  | 'org-missing'
  | 'github-host-missing'
  | 'az-missing'
  | 'az-login-failed'
  | 'blocked-by-company'
  | 'token-invalid'
  | 'no-access'
  | 'offline'
  | 'engine-download-failed'
  | 'engine-blocked'
  | 'github-login-failed'
  | 'copilot-policy'
  | 'copilot-no-seat'
  /** Microsoft 365: o ID do app que a TI da empresa registrou ainda não está lá. */
  | 'm365-app-id-missing'
  /** A TI da empresa ainda não aprovou o app (AADSTS65001, 90094). */
  | 'm365-consent'
  /** A Microsoft não conhece o app no diretório da empresa (AADSTS700016). */
  | 'm365-app-unknown'
  /** As regras de acesso da empresa recusaram o login (AADSTS53003): outro computador ou outra rede, por exemplo. */
  | 'm365-blocked'
  /** O app foi registrado como app web, não como app de computador (AADSTS7000218). */
  | 'm365-public-client'
  /** O app não tem permissão para ler o calendário: nem Calendars.ReadBasic nem Calendars.Read. */
  | 'm365-no-calendar'
  /** Microsoft 365: o aplicativo entrou, mas não pode ler nem o calendário nem as conversas do Teams. */
  | 'm365-no-permission'
  /** Teams: o aplicativo não tem permissão para ler as conversas (Chat.Read). */
  | 'teams-no-chat'
  /** Outlook: o aplicativo não tem permissão para ler os e-mails (Mail.Read). */
  | 'mail-no-read'
  /** Teams: o aplicativo não tem permissão para escrever no grupo (ChatMessage.Send) ou guardar a planilha (Files.ReadWrite). */
  | 'teams-no-send'
  /** O login expirou ou foi revogado: é preciso entrar de novo. */
  | 'm365-login-again'
  /** O login não terminou (fechado, recusado, demorou demais). */
  | 'm365-login-failed'
  /** AWS: nenhuma credencial achada, ou a que foi achada não entra (perfil, chaves ou login no navegador). */
  | 'aws-credentials'
  /** AWS: o login pelo navegador entrou, mas a conta não tem a permissão de entrar por ferramentas (SignInLocalDevelopmentAccess). */
  | 'aws-login-permission'
  /** Datadog: nenhum token guardado, ou o Datadog recusou o que foi guardado (401/403). */
  | 'datadog-credentials'
  /** Datadog: entrou, mas o MCP não está liberado (a organização não ligou o acesso, ou falta a permissão mcp_read). */
  | 'datadog-no-mcp'
  /** Datadog: o site escolhido não é o da conta (o Datadog não achou nada lá). */
  | 'datadog-site'
  /** Datadog: o endereço digitado não é de um Datadog que o app usa (outro site, ou o do governo americano, que não tem MCP). */
  | 'datadog-url'
  /** Datadog: o login no navegador não terminou (recusado, fechado, demorou demais). */
  | 'datadog-login-failed'
  /** Datadog: o Datadog recusou o endereço de volta para o app (a organização limita os endereços de volta). */
  | 'datadog-redirect'
  | 'unexpected';

export interface Connection {
  id: ConnectionId;
  status: ConnectionStatus;
  account?: string;
  detail: string;
  method?: ConnectionMethod;
  /** Presente enquanto o "Conectar" está em andamento. */
  step?: ConnectionStep;
  /** Presente quando a conexão precisa de atenção. `detail` é o que o outro lado disse, para o diagnóstico. */
  problem?: { kind: ConnectionProblemKind; detail?: string };
  /** Quando a conexão funcionou pela última vez. */
  checkedAt?: string;
  /** Azure: quando os cards da pessoa foram lidos pela última vez. Ausente até a primeira vez, que os traz sem alarde. */
  cardsReadAt?: string;
  /** Teams: até quando as mensagens já foram lidas. A próxima leitura pega só o que chegou depois. */
  messagesReadAt?: string;
  /**
   * Microsoft 365 (no registro do calendário, que é o do login): até quando os e-mails já foram lidos (18/12).
   * A próxima leitura pega só o que chegou depois.
   */
  mailReadAt?: string;
  /** Microsoft 365: o aplicativo não pode ler os e-mails (falta Mail.Read). Volta a tentar quando a pessoa conecta de novo. */
  mailBlocked?: boolean;
  /** Quando a pessoa entrou pela última vez com o botão Conectar: o login da AWS pelo navegador vale no máximo 12 horas a partir daí. */
  signedInAt?: string;
}

/* --------------------------------------------------------------- variáveis */

/**
 * Um valor que o app usa para se conectar, mostrado em Ajustes › Administração.
 * O que cada um quer dizer está em `domain/connections/variables`.
 */
export interface Variable {
  name: string;
  /** Ausente nos segredos: depois de guardados, eles nunca voltam para a tela. */
  value?: string;
  set: boolean;
  /** Quem deu o valor: a pessoa, o botão "Conectar" ou ninguém (o padrão). */
  source: 'you' | 'connect' | 'default';
}
