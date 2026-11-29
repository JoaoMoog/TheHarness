/**
 * O que o app e o leitor dele dizem um ao outro. O leitor é um programa pequeno
 * e separado (só no Windows) que olha o que estiver sob o mouse pela mesma porta
 * que os leitores de tela usam, e conta o que achou. Ele não interpreta nada:
 * toda decisão é tomada deste lado, onde é testada.
 *
 * Cada mensagem é uma linha de JSON. As coordenadas são pixels físicos.
 */

/** Um elemento da interface de outro programa, do jeito que o leitor o viu. */
export interface UiNode {
  /** O tipo de elemento: "Group", "Text", "Hyperlink"… */
  type: string;
  /** Em conteúdo web, o atributo `id` do elemento. */
  id: string;
  /** Em conteúdo web, o atributo `class` do elemento. */
  cls: string;
  /** O nome que um leitor de tela falaria. */
  name: string;
  /** x, y, largura, altura. */
  rect: [number, number, number, number] | null;
  children?: UiNode[];
}

export interface ScreenPoint {
  x: number;
  y: number;
}

export interface MonitorInfo {
  x: number;
  y: number;
  w: number;
  h: number;
  /** 1 em 100%, 1.25 em 125%… */
  scale: number;
}

export interface WindowInfo {
  cls: string;
  title: string;
  process: string;
  rect: [number, number, number, number] | null;
}

/** A primeira linha que o leitor escreve quando começa. */
export interface ReaderHello {
  hello: 1;
  protocol: number;
  reader: string;
  os: string;
  /** False quando a porta da acessibilidade está fechada para ele neste computador. */
  uia: boolean;
  error?: string;
}

/** Deixa a janela sob o mouse pronta para ser lida. É enviado várias vezes enquanto a pessoa mira. */
export interface WakeRequest {
  cmd: 'wake';
  at: 'cursor' | ScreenPoint;
  /** As janelas do próprio app (a camada dele já cobre tudo nessa hora), para o leitor olhar através delas. */
  skipPids: number[];
}

export interface ReadRequest {
  cmd: 'read';
  /** "cursor" deixa o leitor perguntar ao Windows onde está o mouse, nas unidades dele. */
  at: 'cursor' | ScreenPoint;
  /** Janelas que são do próprio app: o leitor precisa olhar através delas. */
  skipPids: number[];
  /** Quais ids de elemento marcam uma mensagem do chat. */
  anchor: string;
  climbMax: number;
  maxNodes: number;
  maxDepth: number;
  nameMax: number;
  /** Um programa pode ainda estar montando o que expõe; continue tentando por este tempo. */
  budgetMs: number;
  everyMs: number;
}

export interface ReadReply {
  ok: true;
  v: 1;
  point: ScreenPoint;
  monitor: MonitorInfo | null;
  window: WindowInfo | null;
  /** Do elemento sob o mouse até a janela dele. */
  path: UiNode[];
  /** Onde está, em `path`, o primeiro id de mensagem do chat, ou -1. */
  anchorIndex: number;
  /** A mensagem e o que há em volta dela, quando uma foi achada; senão, o que estava sob o mouse. */
  subtree: UiNode | null;
  /** True quando `subtree` foi cortado antes pelos limites pedidos. */
  truncated?: boolean;
  /**
   * Sem nenhuma mensagem achada sobre uma página do navegador: de quão fundo na página veio a resposta
   * (-1 a moldura em volta dela, 0 a própria janela da página, 1 a página inteira, 2 algo dentro dela).
   * -2 quando isso não foi olhado.
   */
  webDepth?: number;
  /** True quando o leitor teve que pedir à janela que se descrevesse durante esta leitura. */
  woke?: boolean;
  attempts: number;
  ms: number;
}

export type ReadFailure = 'no-element' | 'own-window' | 'timeout' | 'exception' | 'unavailable';

export interface ErrorReply {
  ok: false;
  error: ReadFailure;
  detail?: string;
}

export type Reading = ReadReply | ErrorReply;

/**
 * Ids que o Microsoft Teams dá às partes de uma mensagem. Eles não são uma
 * promessa da Microsoft, então ficam aqui, num lugar só, junto dos testes que
 * usam amostras reais.
 */
export const TEAMS_IDS = {
  body: 'message-body-',
  author: 'author-',
  content: 'content-',
  timestamp: 'timestamp-',
} as const;

export const READ_DEFAULTS: Omit<ReadRequest, 'cmd' | 'at' | 'skipPids'> = {
  anchor: '^(message-body|content|author|timestamp)-',
  climbMax: 4,
  maxNodes: 400,
  maxDepth: 10,
  nameMax: 4000,
  // Só é gasto num programa feito sobre um navegador que ainda não descreveu o seu conteúdo
  // (a primeira mensagem pega depois que ele abriu); todo o resto responde na hora.
  budgetMs: 3000,
  everyMs: 150,
};
