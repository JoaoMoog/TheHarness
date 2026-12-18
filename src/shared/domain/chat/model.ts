import type { DraftSource, SpokenDraft } from '../tasks/spoken-cards';
import type { ScreenId } from '../../contracts/routes';
import type { RoomCommand } from '../control/command';
import type { ArtifactLink } from '../tasks/trail';

/**
 * A conversa com o Maestro (0.47.0): um chat num modal lateral, em todas as
 * telas, que sabe em que tela a pessoa está e responde só com o que o app já
 * sabe (as tarefas, as Subidas, as pipelines, os erros em produção, os custos,
 * o histórico, o Cérebro e a ajuda), dizendo de onde tirou. Ele nunca age
 * sozinho: o que muda algo lá fora vira um pedido "Para aprovar"
 * (`ChatRequest`), o que é do próprio app abre o modal certo já preenchido, e
 * os ajustes mostram o antes e o depois com "Desfazer".
 *
 * As conversas ficam guardadas neste computador (pelas telas); aqui ficam só os
 * tipos e as regras puras.
 */

/** Sobre o que a pergunta é, quando a pessoa pediu "Perguntar ao Maestro sobre isto". */
export interface ChatSubject {
  kind: 'task' | 'pipeline' | 'run' | 'incident' | 'release' | 'help' | 'explain' | 'feed' | 'text';
  /** O id do que foi escolhido (a tarefa, a pipeline, o incidente...). */
  id?: string;
  /** Como aparece no alto do chat: "pipeline portal-api #812". */
  label: string;
  /** O que a tela já mostra dele (o texto do "?", a explicação do Explica pra mim), para a IA não precisar adivinhar. */
  detail?: string;
}

/** Onde a pessoa está quando pergunta. */
export interface ChatContext {
  screen: ScreenId;
  /** Na tela de uma tarefa: o número do card (ou o id). */
  taskRef?: string;
  subject?: ChatSubject;
}

/** Uma mensagem anterior da mesma conversa, para a IA entender "e ela?" ou "e na quinta?". */
export interface ChatTurn {
  role: 'me' | 'maestro';
  text: string;
}

/** O que o app sabe que pode responder a pergunta, numa frase, com de onde veio. */
export interface ChatFact {
  id: string;
  kind: ChatFactKind;
  text: string;
  /** O nome curto da fonte, como o chat mostra em "Tirei de: …". */
  source: string;
  /** Para o cartão e o link. */
  ref?: ChatCardRef;
  /** Quando aconteceu, quando é do passado. */
  at?: string;
}

export type ChatFactKind = 'screen' | 'subject' | 'task' | 'release' | 'pipeline' | 'incident' | 'history' | 'note' | 'help' | 'costs' | 'connection' | 'approval';

/** Algo do app que a resposta mostra como cartão, com o botão para abrir. */
export type ChatCardRef =
  | { kind: 'task'; taskId: string }
  | { kind: 'release'; releaseId: string }
  | { kind: 'pipeline'; pipelineId: string; runId?: string }
  | { kind: 'incident'; incidentId: string }
  | { kind: 'costs' }
  | { kind: 'connections' };

/** O que a resposta faz, além do texto. */
export type ChatAction =
  /** Uma ordem do próprio app: abre o modal certo já preenchido (Subida, homologação, foco, anotar pedido...). */
  | { kind: 'command'; command: RoomCommand; byAi?: boolean }
  /** Algo que escreve fora do app virou um pedido "Para aprovar" (no chat e no sino). */
  | { kind: 'request'; requestId: string }
  /** Uma mensagem para alguém sem conversa conhecida no Teams: o texto pronto para copiar. */
  | { kind: 'copy'; to: string; text: string }
  /** Um ajuste do app, com o antes e o depois, para a pessoa mudar com um clique. */
  | { kind: 'setting'; change: ChatSettingChange }
  /** "Me mostra onde": o lugar na tela, passo a passo. */
  | { kind: 'guide'; placeId: GuidePlaceId }
  /** O banco de dados só é consultado: pedido de alterar dado é recusado. */
  | { kind: 'refused'; why: 'db-write' };

/** A resposta do Maestro. */
export interface ChatReply {
  text: string;
  /** `ai`: o Copilot escreveu, com os fatos do app; `rules`: o app respondeu sozinho, sem IA. */
  by: 'ai' | 'rules';
  /** Por que respondeu sem IA, quando foi o caso. */
  noAi?: 'no-ai' | 'budget' | 'failed';
  /** De onde a resposta saiu, os mais importantes primeiro. */
  sources: Array<{ id: string; label: string; ref?: ChatCardRef }>;
  /** O que mostrar como cartão, no máximo três. */
  cards: ChatCardRef[];
  action?: ChatAction;
  /** O que a conversa ensinou ao Cérebro (o juiz aceitou): cada nota, para a pessoa ver e esquecer com um clique. */
  learned?: Array<{ noteId: string; text: string }>;
  credits?: number;
  model?: string;
}

/* ------------------------------------------------------- pedidos para aprovar */

/** O que o chat pode pedir para fazer lá fora. Nada disso acontece sem o "Aprovar". */
export type ChatRequestDraft =
  /** Uma mensagem no Teams, numa conversa que o app já conhece (de onde veio um pedido dessa pessoa). */
  | { kind: 'teams-message'; to: string; chatId: string; text: string }
  /** Um comentário no card da tarefa, no Azure DevOps. */
  | { kind: 'card-comment'; taskId: string; text: string }
  /** O card de bug de um erro em produção. */
  | { kind: 'incident-card'; incidentId: string }
  /** Mudar o card da tarefa para concluído no Azure DevOps (uma receita, 0.50.0). */
  | { kind: 'card-done'; taskId: string }
  /**
   * Um post no grupo do time no Teams (0.50.0): o resumo da daily, a
   * retrospectiva, as notas da Subida ou o cartão de entrega. `image` é o PNG
   * do cartão, em base64, só enquanto espera: decidido, ele sai do arquivo.
   */
  | { kind: 'teams-post'; to: string; chatId: string; text: string; image?: string }
  /** O AGENTS.md que o Cérebro escreveu e a pessoa conferiu: aprovado, vira um PR no repositório (ideia 6 de dezembro). */
  | { kind: 'agents-md'; repositoryId: string; repository: string; text: string }
  /** "Reorganizar o board" (0.71.0): mudar o estado de um card da pessoa, para um dos que o processo deixa. */
  | { kind: 'card-state'; cardId: number; title: string; from: string; to: string }
  /** "Reorganizar o board": pôr um card da pessoa dentro de outro na árvore. */
  | { kind: 'card-parent'; cardId: number; title: string; parentId: number; parentTitle: string }
  /** "Reorganizar o board": a descrição e os critérios novos de um card da pessoa. */
  | { kind: 'card-detail'; cardId: number; title: string; summary: string; acceptance: string[] }
  /** "Reorganizar o board": um card que faltava. */
  | { kind: 'card-new'; title: string; type: string; summary: string; acceptance: string[]; parentId?: number; parentTitle?: string; systemId?: string }
  /**
   * "Tempo real" (0.82.0): as horas do dia de uma tarefa, somadas no Completed Work do card; com a estimativa,
   * o Remaining Work baixa para o que sobra. `facts` é o resumo do dia (sessões, commits, pipeline).
   */
  | { kind: 'card-hours'; taskId: string; cardId: number; title: string; day: string; hours: number; estimate?: number; facts: string }
  /** O caminho do card (17/12): ligar no próprio card do Azure as branches, os commits, as execuções e os PRs (parte "Desenvolvimento"). */
  | { kind: 'card-links'; taskId: string; cardId: number; title: string; links: ArtifactLink[] }
  /**
   * Cards que chegam prontos (ideias 1 e 2, 17/12): o rascunho que o Maestro
   * preparou sozinho de um pedido do Teams, de uma sessão grande do VS Code ou
   * de uma reunião. Aprovado, os cards vão para o Azure como no "Criar";
   * "Abrir" leva o rascunho para o modal, para mexer antes.
   */
  | { kind: 'card-draft'; title: string; source: DraftSource; sourceId: string; draft: SpokenDraft }
  /** O card que se mantém em dia (ideia 12): "O que foi feito" e "Como está" novos na descrição do card. */
  | { kind: 'card-story'; taskId: string; cardId: number; title: string; done: string; next: string; progress: number }
  /**
   * A esteira (18/12): o código que o agente terminou só neste computador.
   * Aprovado, a branch é enviada, o PR abre como rascunho e a pipeline da dev
   * roda (`pipelines` é o que a pista mostra; vale o que estiver nela na hora).
   */
  | { kind: 'lane-send'; taskId: string; title: string; branch: string; pipelines: string }
  /** Branches mortas (18/12): apagar do servidor as que a pessoa marcou, só se ninguém mexeu nelas depois. */
  | { kind: 'branch-delete'; repositoryId: string; repository: string; branches: Array<{ name: string; sha: string; why: 'merged' | 'old' }> };

/** De onde veio o pedido: a conversa, uma receita, o modo daily, a retrospectiva, as notas ou o cartão de entrega. */
export type RequestOrigin = 'chat' | 'recipe' | 'daily' | 'retro' | 'notes' | 'delivery' | 'brain' | 'reorganize' | 'vscode-session' | 'real-time' | 'agent-solve' | 'card-trail' | 'card-drafts' | 'card-story' | 'card-pilot' | 'esteira' | 'dead-branches';

/** Os pedidos que nasceram juntos (uma receita rodada): a caixa "Para aprovar" mostra como um lote. */
export interface RequestBatch {
  id: string;
  /** O nome da receita: "Fechar Subida". */
  name: string;
  /** A Subida para a qual a receita rodou, quando é o caso. */
  releaseId?: string;
}

export type ChatRequest = ChatRequestDraft & {
  id: string;
  /** Quando o chat pediu. */
  at: string;
  /** O que a pessoa escreveu no chat. */
  asked: string;
  status: 'waiting' | 'done' | 'refused' | 'failed';
  /** Quando foi aprovado, recusado ou falhou. */
  decidedAt?: string;
  /** O que o serviço disse quando falhou. */
  problem?: string;
  /** De onde veio; ausente: da conversa. */
  origin?: RequestOrigin;
  batch?: RequestBatch;
  /** A Subida de que o pedido trata (as notas, o cartão de entrega), para a receita saber o que a pessoa já fez. */
  releaseId?: string;
  /** A mensagem avisa quem pediu esta tarefa: aprovada, a tarefa fica como "avisado". */
  tellsTaskId?: string;
};

/** O maior cartão de entrega guardado esperando aprovação (base64). */
export const REQUEST_IMAGE_MAX = 1_500_000;

/** Quantos pedidos do chat ficam guardados: os mais novos. */
export const CHAT_REQUESTS_KEPT = 50;

/* ------------------------------------------------------------ ajustes */

/** Um ajuste que o chat pode mudar. Cada um tem o antes e o depois em palavras. */
export type ChatSettingChange =
  /** Silenciar grupos da caixa de avisos (ou voltar a ouvir). */
  | { kind: 'mute'; groups: string[]; muted: boolean; onlyProduction?: boolean }
  /** Esconder (ou mostrar) uma função do app (Ajustes › Funções). */
  | { kind: 'function'; functionId: string; hidden: boolean }
  /** O som do aviso do canto. */
  | { kind: 'sound'; on: boolean }
  /** O fim (ou o começo) do dia de trabalho. */
  | { kind: 'workday'; start?: string; end?: string }
  /** Quantas tarefas ao mesmo tempo. */
  | { kind: 'max-tasks'; value: number }
  /** O tema da tela. */
  | { kind: 'theme'; theme: 'light' | 'dark' };

/* ------------------------------------------------------------ me mostra onde */

/** Os lugares que o chat sabe mostrar na tela. */
export type GuidePlaceId =
  | 'schedule-release'
  | 'capture'
  | 'alerts'
  | 'approve'
  | 'connections'
  | 'settings'
  | 'functions'
  | 'costs'
  | 'hotfix'
  | 'week-plan'
  | 'glossary'
  | 'my-tasks'
  | 'search'
  | 'tour'
  | 'releases'
  | 'pipelines'
  | 'brain';
