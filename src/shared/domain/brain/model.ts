/** O modelo deste contexto: o segundo cérebro. O resto do modelo está em `domain/model.ts`. */

/* --------------------------------------------------------- segundo cérebro */

/** O que uma nota diz. */
export type NoteKind =
  /** Onde mexer para um tipo de pedido: um repositório, um arquivo, uma pasta. */
  | 'where'
  /** Uma regra do sistema ou do negócio. */
  | 'how-it-works'
  /** Como testar, liberar ou pedir alguma coisa. */
  | 'how-to'
  /** Uma armadilha conhecida. */
  | 'careful'
  /** Quem cuida do quê. Só sobre trabalho. */
  | 'who'
  /** Como a pessoa, ou o cliente, gosta que as coisas sejam feitas. */
  | 'preference';

/**
 * De onde uma nota veio. O quanto dá para confiar nela depende disso, nunca de
 * quão seguras as palavras dela parecem.
 */
export type NoteSourceKind =
  /** Escrita à mão no app ("Ensinar algo novo"). */
  | 'taught'
  /** "Não é isso" num achado de uma pré-validação. */
  | 'correction'
  /** A resposta a uma das perguntas da IA. */
  | 'answer'
  /** A pessoa mudou o que a IA rascunhou: o sistema de uma tarefa, quem pediu. */
  | 'edit'
  /** A pessoa escreveu ou mudou o arquivo da nota, fora do app. */
  | 'file'
  /** A IA achou isso lendo o código. */
  | 'code'
  /** Outra pessoa disse isso numa mensagem. */
  | 'message'
  /** A pessoa disse isso numa Conversa (falando ou digitando): o microfone pode ter pegado outra pessoa. */
  | 'conversation'
  /** O app leu sozinho um repositório dos projetos escolhidos (README, pastas, comandos, pipeline), ou a IA leu o código dele. */
  | 'study';

export interface NoteSource {
  kind: NoteSourceKind;
  /** Quem disse, para uma nota que veio numa mensagem. */
  by?: string;
  /** A tarefa de onde ela veio. */
  taskId?: string;
  findingId?: string;
  /** O que a IA tinha dito, para uma nota que a corrige. */
  said?: string;
  /** Para uma nota da leitura de um repositório: foi a IA que leu o código (e não só os arquivos do topo). */
  ai?: true;
}

/** O quanto dá para confiar numa nota: nunca mais do que a origem dela permite, até a pessoa confirmá-la. */
export type NoteTrust = 'high' | 'medium' | 'low';

/**
 * Só uma nota `active` vai junto com os pedidos. `review` espera pela pessoa (duas
 * notas discordam, ou um arquivo que ela cita sumiu); `archived` não foi usada por
 * muito tempo; `replaced` cedeu o lugar a uma nota mais nova. Nenhuma se perde.
 */
export type NoteStatus = 'active' | 'review' | 'archived' | 'replaced';

/** Por que uma nota espera pela pessoa. */
/**
 * Por que uma nota espera pela pessoa: ela discorda de outra (e, quando a IA
 * local olhou as duas, o motivo dela, nas próprias palavras), ou um arquivo que
 * ela cita sumiu.
 */
export type NoteReview =
  | { why: 'conflict'; with: string; ai?: string }
  | { why: 'missing-path'; path: string }
  /** Um agente anotou isso enquanto trabalhava (`agent`, o nome dele): só vale depois que alguém aprova. */
  | { why: 'suggested'; agent?: string };

/**
 * Algo que o segundo cérebro sabe: ensinado pela pessoa, corrigido por ela,
 * achado pela IA no código, ou dito por alguém numa mensagem. Guardado neste
 * computador; só as notas que combinam com um pedido vão com ele para a IA.
 */
export interface BrainNote {
  id: string;
  text: string;
  kind: NoteKind;
  systemId?: string;
  /** Os repositórios de que a nota trata (ids de `RepositoryDef`). */
  repositoryIds: string[];
  /** Os arquivos ou pastas de que a nota trata, relativos ao repositório. */
  paths: string[];
  source: NoteSource;
  trust: NoteTrust;
  status: NoteStatus;
  review?: NoteReview;
  /** A nota que tomou o lugar desta. */
  replacedBy?: string;
  createdAt: string;
  updatedAt: string;
  /** O que o arquivo da nota diz e o app não usa: escrito de volta como estava. */
  extra?: Record<string, string>;
  /* O que vem a seguir muda o tempo todo: fica guardado com os dados do app, não no arquivo da nota. */
  /** Com quantos pedidos ela foi junto. */
  uses: number;
  lastUsedAt?: string;
  /** A última vez em que se viu que ela ainda vale: os arquivos estão lá, ou ela foi com um pedido que ninguém corrigiu. */
  checkedAt?: string;
  /** Usos seguidos que ninguém corrigiu, para uma nota que ainda não tem confiança: três deles a fazem subir. */
  goodUses?: number;
  /**
   * As notas mantidas separadas desta (por id): a pessoa desfez o que o jardineiro
   * fez com as duas, ou disse que as duas valem. O jardineiro nunca mais as junta
   * numa só, nem as põe uma contra a outra.
   */
  apart?: string[];
}

/** O que de uma nota vai no arquivo dela: tudo, menos o que o app guarda sobre ela à parte. */
export type BrainNoteFile = Omit<BrainNote, 'uses' | 'lastUsedAt' | 'checkedAt' | 'goodUses' | 'apart'>;

/** O que aconteceu com uma nota. */
export type BrainAction =
  | 'added'
  | 'merged'
  | 'reinforced'
  | 'replaced'
  | 'archived'
  | 'restored'
  | 'review'
  | 'resolved'
  | 'edited'
  | 'removed'
  | 'discarded'
  | 'undone';

/** Quem mudou o segundo cérebro: a pessoa, ou um dos agentes dele. */
export type BrainActor = 'person' | 'collector' | 'judge' | 'librarian' | 'gardener';

/**
 * Uma linha do diário do segundo cérebro: o que mudou, quem mudou e por quê.
 * As mudanças feitas juntas têm o mesmo `group` e são desfeitas juntas.
 */
export interface BrainEvent {
  id: string;
  at: string;
  action: BrainAction;
  by: BrainActor;
  /** O porquê, em palavras simples. */
  why: string;
  group?: string;
  noteId?: string;
  /** A nota antes e depois da mudança, para desfazê-la. Fica de fora depois de 30 dias, e quando a nota é removida. */
  before?: BrainNoteFile;
  after?: BrainNoteFile;
  /** O que não foi guardado, para uma ideia que o juiz descartou. */
  text?: string;
  /** Para um desfazer: a mudança que ele desfez (o grupo ou o id dela). */
  undoes?: string;
  /** Decidido pela IA local (o modelo do jardineiro), não pelas regras. */
  ai?: true;
  /** O motivo da IA local, nas palavras dela. */
  reason?: string;
}

/* ------------------------------------------- a leitura dos projetos */

/** Em que pé está a leitura de um repositório. */
export type StudyState =
  /** Lido, e as notas estão no Cérebro. */
  | 'done'
  /** Sendo lido agora. */
  | 'reading'
  /** Ainda não está neste computador: é lido quando for clonado. */
  | 'not-cloned'
  /** A pasta do clone não abriu. */
  | 'failed';

/** O que o app guarda sobre a leitura de cada repositório. */
export interface RepoStudy {
  repositoryId: string;
  state: StudyState;
  /** O commit lido da última vez. */
  head?: string;
  /** Quando foi lido da última vez. */
  at?: string;
  /** Quando a IA leu o código da última vez (ela só lê de novo depois de uma semana, e só se o código mudou). */
  aiAt?: string;
  /** O commit que a IA leu. */
  aiHead?: string;
}
