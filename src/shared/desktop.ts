import type { HarnessApi, Snapshot } from './api';
import type { PrevalidationWait } from './domain';

/**
 * O que a casca do app de computador oferece à interface, e nada mais: a interface
 * nunca recebe objetos do Node ou do Electron. Não existe num navegador comum.
 */

/* -------------------------------------------------------- os dados da pessoa */

/** O que as telas podem pedir ao app para fazer com os dados da pessoa: o contrato, menos a leitura. */
/** Os segredos não passam por aqui: eles têm um canal só de ida, só deles. */
/** Nem o que só o protótipo finge fazer. */
export type DataMethod = Exclude<keyof HarnessApi, 'getSnapshot' | 'subscribe' | 'setSecret' | 'saveDiagnostics' | 'openBrainFolder' | 'pretendLocalAiRound'>;

/** Escrita por extenso, para o app poder recusar tudo o que não estiver na lista. */
const LISTED_METHODS = [
  'addInboxItem',
  'editInboxItem',
  'discardInboxItem',
  'convertInboxItem',
  'makeTask',
  'undoTask',
  'editTask',
  'attachRequestToTask',
  'detachPending',
  'addPending',
  'setPendingDone',
  'removePending',
  'moveTask',
  'startTask',
  'saveStoppedNote',
  'focusTask',
  'previewConclude',
  'concludeTask',
  'undoCardMove',
  'requestReview',
  'promote',
  'sendTestScript',
  'recordClientValidation',
  'recordConsent',
  'createRelease',
  'cancelRelease',
  'runPipeline',
  'savePipelineStages',
  'saveSystem',
  'saveRepository',
  'saveSettings',
  'pickFromScreen',
  'connect',
  'disconnect',
  'testConnection',
  'findRepositories',
  'cloneRepositories',
  'removeSystem',
  'setVariable',
  'exportVariables',
  'importVariables',
  'prevalidateTask',
  'cancelPrevalidation',
  'validateWithAi',
  'startFix',
  'stopAgentWork',
  'judgeFinding',
  'saveNote',
  'removeNote',
  'undoBrainEvent',
  'resolveReview',
  'restoreNote',
  'chooseLocalAiFiles',
  'cancelLocalAi',
  'removeLocalAi',
  'testLocalAi',
  'transcribe',
  'startConversation',
  'answerConversation',
  'skipQuestion',
  'undoConversationChange',
  'acceptConversationChange',
  'endConversation',
  'cancelTranscription',
  'refreshCards',
  'refreshMeetings',
  'seenCard',
  'previewCard',
  'createCard',
  'linkCard',
] as const satisfies readonly DataMethod[];

export const DATA_METHODS: readonly DataMethod[] = LISTED_METHODS;

/** Não compila, e diz o nome do método, quando um método do contrato falta na lista acima. */
type ListsEvery<Missing extends never> = Missing;
export type EveryDataMethodListed = ListsEvery<Exclude<DataMethod, (typeof LISTED_METHODS)[number]>>;

/** O retrato do app num certo momento. Uma `revision` maior é um retrato mais recente. */
export interface Pictured {
  revision: number;
  snapshot: Snapshot;
}

/** A resposta a um pedido, com o retrato como ficou logo depois. */
export interface DataReply extends Pictured {
  result: unknown;
}

export interface DataBridge {
  load(): Promise<Pictured>;
  call(method: DataMethod, args: unknown[]): Promise<DataReply>;
  /**
   * Guarda um segredo, ou o esquece com `null`. Só de ida: a resposta é o
   * retrato (que diz que o segredo está guardado), nunca o valor.
   */
  setSecret?(name: string, value: string | null): Promise<Pictured>;
  /** Grava o diagnóstico das conexões e mostra a pasta. */
  saveDiagnostics?(): Promise<void>;
  /** Abre a pasta do segundo cérebro. */
  openBrainFolder?(): Promise<void>;
  /** Avisa quando o retrato mudou por outro motivo que não um pedido desta própria janela. */
  onChanged(listener: (picture: Pictured) => void): () => void;
}

/* ------------------------------------------------------- pegar algo da tela */

/** O que saiu de pegar algo da tela, mostrado de volta à pessoa. */
export interface CaptureTestResult {
  at: string;
  /** Como foi entendido: uma mensagem do chat, outra coisa com nome, ou nada. */
  how: 'message' | 'named' | 'nothing';
  text: string;
  from?: string;
  /** O recorte da tela, quando deu para tirar um print. */
  image?: { src: string; width: number; height: number };
  /** A janela de onde foi pego. */
  window?: { title: string; process: string };
  /** Se o leitor de texto respondeu e, se não, por quê. */
  reader: 'ok' | 'unavailable' | 'timeout' | 'failed';
  ms: number;
  /** Onde os arquivos desta captura foram gravados. */
  folder: string;
}

export interface CaptureStatus {
  /** Se este computador consegue ler o texto de outras janelas: sim, não há leitor, ou ele não iniciou. */
  reader: 'ready' | 'unavailable' | 'blocked';
  shortcut: { keys: string; registered: boolean };
}

export interface CaptureBridge {
  status(): Promise<CaptureStatus>;
  /** Começa a pegar. A resposta chega por `onResult`. */
  start(): Promise<void>;
  /** `null` quer dizer que a pessoa desistiu (Esc). Devolve a função que para de escutar. */
  onResult(listener: (result: CaptureTestResult | null) => void): () => void;
  openFolder(): Promise<void>;
}

/** Algo pedido ao app de fora da janela dele: um atalho que vale no sistema todo, ou a bandeja. */
/** "capture": abre "Anotar pedido". "talk": abre a Conversa. `open-task`: mostra uma tarefa, pedida pelo aviso do canto. */
export type AppCommand = 'capture' | 'talk' | { kind: 'open-task'; taskId: string };

/**
 * O que o Windows diz sobre o microfone para os aplicativos da área de trabalho
 * (Configurações › Privacidade › Microfone): `denied` quando ele está desligado
 * para eles. Em outros sistemas, e em versões mais antigas do Windows, `unknown`.
 */
export type MicAccess = 'granted' | 'denied' | 'restricted' | 'not-determined' | 'unknown';

export interface DesktopBridge {
  readonly isDesktop: true;
  readonly platform: string;
  readonly capture: CaptureBridge;
  readonly data: DataBridge;
  /** Se o Windows deixa o app usar o microfone: perguntado quando ele não abriu, para dizer por quê. */
  micAccess(): Promise<MicAccess>;
  /** Devolve a função que para de escutar. */
  onCommand(listener: (command: AppCommand) => void): () => void;
  /** O que um comando abriu foi fechado de novo, para o app poder voltar para onde estava. */
  commandDone(command: AppCommand): void;
}

/* ---------------------------------------------------------- o aviso do canto */

/**
 * Onde está agora o pedido que o aviso mostra. Ele acompanha o pedido:
 * `working` enquanto o Automático o lê, depois `task`, `follow-up` ou
 * `not-a-request`; `saved` enquanto ele espera a pessoa na Caixa de entrada;
 * `already` quando tudo o que foi pego já tinha sido registrado antes.
 */
export type NoticeStage = 'saved' | 'working' | 'not-a-request' | 'follow-up' | 'task' | 'card' | 'already' | 'focus';

/**
 * Um aviso sobre a tarefa em que a pessoa está: aquela para a qual ela trocou,
 * a que ela está fazendo quando uma reunião acaba, ou a que deve começar. Nada
 * é cronometrado, então nada pede um clique para continuar; e nada pergunta onde
 * a pessoa parou: quem pergunta é a Conversa, quando a pessoa a abre.
 */
export interface FocusNoticeState {
  kind: 'switched' | 'back' | 'suggest';
  /** A tarefa atual (switched, back), ou a sugerida. */
  task: { id: string; title: string };
  /** back: onde a pessoa parou da última vez, para começar dali. */
  note?: string;
  /** switched: o card se moveu sozinho; "Desfazer" o leva de volta enquanto ele ainda estiver lá. */
  moved?: { cardId: number; from: string; to: string };
  /** suggest: o porquê e o que fazer primeiro, já em palavras. */
  why?: string;
  firstStep?: string;
  /** back e suggest: uma reunião acabou de terminar. */
  afterMeeting?: boolean;
  /** Depois de uma reunião: o tempo livre agora, em palavras ("Livre até 15:00 (50 min)"). */
  free?: string;
  /** Depois de uma reunião: o que chegou durante ela e ficou esperando, em palavras. */
  held?: string;
}

/** O que a pessoa respondeu num aviso sobre a tarefa em que está. */
export type FocusAnswer =
  | { kind: 'undo-move' }
  | { kind: 'start' }
  | { kind: 'another' };

/** O que a janelinha do canto (e o aviso dentro do app) mostra sobre um pedido que acabou de ser pego. */
export interface NoticeState {
  /** O pedido de que o aviso trata. Ele mantém este id como pendência, e como origem de uma tarefa. */
  id: string;
  stage: NoticeStage;
  text: string;
  from?: string;
  image?: { src: string; width: number; height: number };
  /** De quantas mensagens o pedido foi feito, quando mais de uma foi pega. */
  count?: number;
  /** `saved`: as tarefas onde ele pode entrar, as mais prováveis primeiro. */
  tasks: Array<{ id: string; title: string }>;
  /** `saved`: não deu para ler nenhum texto, então o aviso pede uma linha. */
  needsText: boolean;
  /** `not-a-request`, ou `saved` depois que o Automático não conseguiu lê-lo: o porquê, numa frase. */
  why?: string;
  /** `follow-up`, `task` e `card`: a tarefa de que ele faz parte agora. */
  task?: { id: string; title: string; system?: string };
  /** `task`: os sistemas para escolher, quando ninguém sabe qual é. */
  systems?: Array<{ id: string; name: string }>;
  /** `task`: em que pé está a leitura do código dela. `ended`: parou antes do fim. */
  prevalidation?: { status: 'queued' | 'running' | 'done' | 'ended'; questions: number; askTo?: string };
  /** `task`: o que impede o código dela de ser lido. */
  waiting?: PrevalidationWait;
  /** `follow-up` e `task`: "Desfazer" ainda pode levá-lo de volta para a Caixa de entrada. */
  canUndo: boolean;
  /** `already`: onde estão as mensagens pegas de novo, numa frase. Nada novo foi guardado. */
  already?: string;
  /** `focus`: o que o aviso diz sobre a tarefa em que a pessoa está. */
  focus?: FocusNoticeState;
  /** Um som suave quando ele aparece: a pessoa ligou isso. */
  sound?: boolean;
}

/** O que o aviso do canto pode dizer ao app. Cada coisa se refere à mensagem que ele está mostrando. */
export interface NoticeBridge {
  /** `null` quer dizer que não há mais nada para mostrar. Devolve a função que para de escutar. */
  onShow(listener: (state: NoticeState | null) => void): () => void;
  /** A página já carregou e está escutando. */
  ready(): void;
  attach(taskId: string): void;
  /** Volta atrás: tira o pedido da tarefa onde ele foi colocado, ou desfaz a tarefa que o app fez com ele. */
  undo(): void;
  /** Transforma o pedido numa tarefa, igual a "Virar tarefa". */
  makeTask(): void;
  /** Diz a qual sistema pertence a tarefa feita a partir dele. */
  chooseSystem(systemId: string): void;
  /** Abre o app na tarefa. */
  openTask(): void;
  /** Deixa a mensagem na Caixa de entrada e fecha o aviso. */
  keep(): void;
  /** Uma resposta sobre a tarefa em que a pessoa está. */
  focus(answer: FocusAnswer): void;
  discard(): void;
  setText(text: string): void;
  /** A altura do aviso agora, para a janela se ajustar a ele. */
  resize(height: number): void;
}

/** Uma mensagem marcada na camada, nas coordenadas da própria camada. `reading` enquanto o texto dela é lido. */
export interface OverlayMark {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  reading: boolean;
}

/** O que a camada mostra: esperando um clique, ou marcando várias mensagens. */
export interface OverlayState {
  many: boolean;
  /** As marcas no monitor desta camada. */
  marks: OverlayMark[];
  /** As mensagens marcadas em todos os monitores. */
  count: number;
}

/** O que a camada de clique pode dizer ao app, e ouvir dele. */
export interface OverlayBridge {
  /** Um clique, nas coordenadas da própria camada. */
  pick(point: { x: number; y: number }): void;
  /** Fim da marcação: as mensagens marcadas viram um pedido só. */
  done(): void;
  cancel(): void;
  /** Devolve a função que para de escutar. */
  onState(listener: (state: OverlayState) => void): () => void;
}

export const CHANNELS = {
  dataLoad: 'data:load',
  dataCall: 'data:call',
  dataChanged: 'data:changed',
  secretSet: 'secret:set',
  diagnosticsSave: 'diagnostics:save',
  brainFolderOpen: 'brain:open-folder',
  appCommand: 'app:command',
  appCommandDone: 'app:command-done',
  captureStatus: 'capture:status',
  captureStart: 'capture:start',
  captureResult: 'capture:result',
  captureOpenFolder: 'capture:open-folder',
  overlayPick: 'overlay:pick',
  overlayDone: 'overlay:done',
  overlayCancel: 'overlay:cancel',
  overlayState: 'overlay:state',
  noticeShow: 'notice:show',
  noticeReady: 'notice:ready',
  noticeAttach: 'notice:attach',
  noticeUndo: 'notice:undo',
  noticeKeep: 'notice:keep',
  noticeDiscard: 'notice:discard',
  noticeText: 'notice:text',
  noticeSize: 'notice:size',
  noticeMakeTask: 'notice:make-task',
  noticeChooseSystem: 'notice:choose-system',
  noticeOpenTask: 'notice:open-task',
  noticeFocus: 'notice:focus',
  micAccess: 'mic:access',
} as const;

/** Passado a uma janela para a ponte dela saber qual é: o app, a camada ou o aviso. */
export const ROLE_ARGUMENT = '--harness-role=';

/**
 * Como começa, no terminal do app, um erro que ninguém tratou. O app o anota e
 * segue em frente (src/main/errors.ts); os testes procuram esta linha.
 */
export const UNEXPECTED_ERROR_MARK = 'harness: unexpected error';
