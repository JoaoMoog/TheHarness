import { sampleBoardCards } from './snapshot';
import { FILE_BYTES_MAX, acceptedFile, cleanFileName, typeOfFile } from '../../domain/tasks/attachments';
import { agentsMdByRules } from '../../domain/brain/agents-md';
import { sampleBuildSummaries } from './pipelines';
import type { DecisionAnswer, DecisionInput } from '../../domain/ai/decisions';
import { titleFromSpeech } from '../../domain/tasks/spoken-cards';
import { boardPatternOf, cardLevel, isRtbWork, parentsThatFit, rtbEpicFor } from '../../domain/tasks/board-pattern';
import type { BoardContainer, BoardPattern } from '../../domain/tasks/board-pattern';
import type { AzureCard, CardAbout } from '../../domain/tasks/cards';
import type { ForecastItem } from '../../domain/tasks/forecast';
import type { TeamsMessage } from '../../domain/tasks/teams';
import type { MailMessage } from '../../domain/tasks/email';
import { SAMPLE_GROUP_CHATS } from './teams';
import type { AiModelInfo, AzureProject, LocalAiState } from '../../domain/model';
import type {
  AzureRepository,
  CardComment,
  CardNow,
  CardState,
  LocalAiService,
  OrganizeInput,
  PrevalidationAnswer,
  PrevalidationInput,
  PullRequestConversation,
  ReviewAnswer,
  Services,
  VoiceService,
} from '../../application/ports';
import { CardChangedError, CardRefusedError, CloneError, ConnectError, FixError, VoteRefusedError } from '../../application/ports';
import { stemsOf } from '../../domain/brain/brain';
import { SMALL_WORDS, plainWords, taskBranchName } from '../../domain/tasks/naming';
import { suggestTitle } from '../../domain/tasks/request';
import { movesFrom, sortChildren } from '../../domain/tasks/cards';
import { sampleMeetings } from './meetings';
import { sampleBuilds, sampleFoundBranches, sampleNotices, samplePullRequests, sampleTeamCards } from './team';
import { SAMPLE_CARD_PEOPLE, sampleAllCards } from './all-cards';
import { fitsAllCardsQuery } from '../../domain/tasks/all-cards';
import type { CardPerson } from '../../domain/tasks/all-cards';
import type { HomologNotice } from '../../domain/delivery/homolog-notice';
import type { RepoFacts } from '../../domain/brain/study';
import { volumeDatadogMonitors } from './volume';
import { SAMPLE_DATADOG_ERRORS, SAMPLE_DATADOG_ERRORS_BEFORE, pretendDependencies, pretendUpdate, sampleDatadogMonitors, sampleFinishedCards } from './production';
import type { AgentPoolState, ConnectionWatchReading } from '../../domain/connections/watch';
import type { AppUpdateState } from '../../domain/app/update';
import type { AwsAccountService, ExtraProbes, ImageStore, UpdaterService } from '../../application/ports';
import { pretendAnalysis, pretendDatabaseService } from './databases';
import { pretendCloudCheck } from './cloudformation';
import { t } from '../../presentation/textos';
import type { VsCodeAgentsReading } from '../../domain/vscode/agents';
import type { CodeSession, SessionCommit } from '../../domain/vscode/sessions';
import { shortPrompt } from '../../domain/vscode/sessions';

/**
 * O Azure DevOps, os repositórios do computador e a IA, de mentira. Eles se
 * comportam como os de verdade (levam um instante, mostram um código para
 * digitar, dizem o que estão lendo), mas não alcançam nada lá fora: o protótipo
 * os usa para mostrar como são o "Conectar" e a pré-validação, e os testes os
 * usam para conferir os fluxos sem conta em lugar nenhum.
 */

export interface FakeServicesOptions {
  /** A cota do Copilot de mentira, para os avisos de conexão. */
  copilotQuota?: ConnectionWatchReading['copilotQuota'];
  /** Os pools de agentes da pipeline de mentira. */
  agentPools?: AgentPoolState[];
  /** Com isto, há uma atualização de mentira: a versão nova (ou '' para "esta é a mais nova"). */
  newerVersion?: string;
  /** Quanto tempo leva cada passo de mentira. Os testes põem isso em zero. */
  delayMs?: number;
  /** Os projetos que o "Azure" mostra. */
  projects: () => AzureProject[];
  /** A conta do Copilot sem as perguntas rápidas (a prévia ainda não chegou). */
  noDecisions?: boolean;
  /** O host de agentes do VS Code de mentira: duas sessões, uma esperando a pessoa. */
  vscodeAgents?: boolean;
  /** As sessões do Copilot no VS Code de mentira (o relógio do exemplo): uma por card, uma pela branch, duas grandes sem card. */
  codeSessions?: () => Date;
  /** "?cenario=volume": muitos monitores no Datadog, como num time grande. */
  volume?: boolean;
  /** O que dá errado, para ensaiar. */
  fail?: { azure?: ConnectError['kind']; ai?: ConnectError['kind']; bedrock?: ConnectError['kind']; calendar?: ConnectError['kind']; teams?: ConnectError['kind']; mail?: ConnectError['kind']; datadog?: ConnectError['kind']; clone?: CloneError['kind']; fix?: FixError['kind'] };
  /** As mensagens que o Teams de mentira tem nas conversas da pessoa. */
  teamsMessages?: () => TeamsMessage[];
  /** Os e-mails que o Outlook de mentira tem na caixa de entrada da pessoa (18/12). */
  mailMessages?: () => MailMessage[];
  /** O que a própria pessoa escreveu (a resposta ao resumo do "Para aprovar", ideia 10 do piloto). */
  myTeamsMessages?: () => TeamsMessage[];
  /** O que o app postou no Teams de mentira (o grupo de homologação), para conferir. */
  postedToTeams?: Array<{ chatId: string; html: string; messageId: string; image?: boolean }>;
  /** A IA de mentira não muda nada ao corrigir: "Pode iniciar" termina sem mudanças. */
  fixChangesNothing?: boolean;
  /** O que os pull requests de mentira dizem quando conferidos (o padrão: juntados). */
  pullRequestStatus?: 'active' | 'completed' | 'abandoned';
  /** A branch de release recebeu outro commit depois de montada: o pull request leva este, e não o guardado. */
  releaseMovedTo?: string;
  /** O que a revisão da IA de mentira diz de um pull request (o padrão: pode subir). */
  reviewVerdict?: 'approve' | 'attention' | 'blocking';
  /** A execução de pipeline de mentira falha. */
  pipelineFails?: boolean;
  /** O agendador no Azure DevOps de mentira recusa ser criado, com esta mensagem. */
  schedulerRefused?: string;
  /** A branch de release de mentira tem um conflito no primeiro commit desta tarefa. */
  releaseConflictOn?: string;
  /** A tarefa cuja branch traz a homologação junto (um commit "Merge branch 'homologation'"): a conferência do que vai segura a Subida. */
  releaseEnvMergeOn?: string;
  /** A pasta onde o "computador" guarda os clones. */
  folder?: string;
  /** Os repositórios que não estão clonados no "computador". */
  notCloned?: string[];
  /** Os modelos da IA local que já estão no "computador" (o da busca e o da voz, salvo se for dito outra coisa). */
  localAi?: { search?: boolean; gardener?: boolean; voice?: boolean };
  /** As conversas que os pull requests de mentira mostram, por número do pull request. */
  threads?: Record<number, PullRequestConversation[]>;
  /** Os comentários que os cards de mentira já têm, por número do card (os mais antigos primeiro). */
  cardComments?: Record<number, CardComment[]>;
  /** O Azure recusa as horas destes cards (o tipo deles não tem Completed Work), nas palavras dele. */
  refuseHours?: number[];
  /** O que está sem commit na branch aberta, por caminho do repositório. */
  uncommitted?: Record<string, string[]>;
  /** O que "vai sair" de cada branch (`outgoingDiff`), por nome de branch: um diff com um segredo, para ver o envio ser barrado. */
  outgoing?: Record<string, string>;
  /** Os arquivos que já existem no clone, por caminho do repositório (`writeFiles` não passa por cima deles). */
  existingFiles?: Record<string, string[]>;
  /** A IA de mentira não resolve o conflito: as marcas ficam. */
  conflictsStay?: boolean;
  /** `applyCommit` de mentira responde isto (o padrão: entrou). */
  applyResult?: 'applied' | 'moved' | 'dirty';
  /** O ensaio de mentira bate de frente na última branch. */
  rehearseConflict?: boolean;
  /** Como entrar na AWS agora (a AWS_ENTRADA): "navegador" mostra o login da AWS de mentira. */
  awsWay?: () => string | undefined;
}

export const FAKE_ORG = 'https://dev.azure.com/empresa';
const FAKE_TENANT = 'a1b2c3d4-0000-4000-8000-00000000c0de';
/** O commit da branch de release que a Subida de mentira guarda, e o que o pull request cria em produção. */
export const FAKE_RELEASE_COMMIT = 'c0ffee0123456789abcdef0123456789abcdef01';
export const FAKE_MERGE_COMMIT = 'a11ce0123456789abcdef0123456789abcdef0ff';

function abortable(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
      },
      { once: true },
    );
  });
}

/** Para onde um repositório apontaria na organização de mentira. */
export const fakeRemote = (project: string, repo: string): string =>
  `${FAKE_ORG}/${encodeURIComponent(project)}/_git/${encodeURIComponent(repo)}`;

const slug = (text: string): string =>
  text
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);

const lowerFirst = (text: string): string => (text ? text[0]!.toLowerCase() + text.slice(1) : text);

/** Uma leitura de mentira do código: plausível, e feita só com o que o pedido diz. */
export function pretendAnswer(input: PrevalidationInput): PrevalidationAnswer {
  const [first, second] = input.repositories;
  const topic = slug(input.task.title) || 'mudanca';
  const findings: PrevalidationAnswer['findings'] = [];
  if (first) findings.push({ section: 'where', repository: first.name, path: `src/${topic}`, text: `É aqui que está o código de “${input.task.title}”.` });
  if (second) findings.push({ section: 'where', repository: second.name, path: `src/${topic}`, text: 'A tela precisa mostrar o que mudou.' });
  for (const item of input.task.acceptance.slice(0, 3)) findings.push({ section: 'changes', text: `Garantir que ${lowerFirst(item.replace(/\.$/, ''))}.` });
  if (input.task.acceptance.length === 0) findings.push({ section: 'changes', text: `Ajustar o comportamento descrito: ${lowerFirst(input.task.summary)}` });
  findings.push({ section: 'questions', text: 'Isso vale para todos os usuários, ou só para alguns perfis?' });
  findings.push({ section: 'questions', text: 'Tem data combinada com o cliente para testar em homologação?' });
  findings.push({ section: 'risks', text: 'Confira se há testes automáticos nesta parte antes de mudar.' });
  return {
    // Uma frase que já termina ("?", "!") não ganha ponto final depois.
    understanding: `Entendi que ${lowerFirst(input.task.summary.trim().replace(/\.$/, ''))}${/[?!…]$/.test(input.task.summary.trim()) ? '' : '.'}`,
    size: input.task.acceptance.length > 2 || input.repositories.length > 2 ? 'large' : input.repositories.length > 1 ? 'medium' : 'small',
    sizeWhy:
      input.repositories.length > 1
        ? `Mexe em ${input.repositories.length} repositórios e não muda o banco de dados.`
        : 'Mexe em um repositório só e não muda o banco de dados.',
    confidence: input.notes.length > 0 ? 'high' : 'medium',
    findings,
    usedNoteIds: input.notes.map((note) => note.id),
    // Algo achado lendo o código, que vale lembrar nos próximos pedidos deste sistema.
    remember:
      input.remember && first
        ? [{ kind: 'where', text: `O código de “${input.task.title}” fica no ${first.name}, na pasta src/${topic}.`, repository: first.name, path: `src/${topic}` }]
        : [],
    // Um card com poucos critérios de aceite é vago: ela sugere mais critérios e os passos de teste.
    ...(input.task.acceptance.length < 3
      ? {
          acceptance: [`“${input.task.title}” funciona como o pedido descreve, na tela onde o problema aparece.`, 'O que já funcionava continua igual para os outros casos.', 'Uma mensagem clara aparece quando algo não pode ser feito.'],
          testSteps: ['Entre no sistema com um usuário comum.', `Siga o caminho descrito no pedido até “${input.task.title}”.`, 'Confira que o resultado é o esperado e que nenhuma mensagem de erro aparece.'],
        }
      : {}),
    credits: Math.min(input.maxCredits, 18 + input.repositories.length * 7 + input.notes.length * 2),
    model: input.model === 'auto' ? 'auto' : input.model,
  };
}

/** Como soa uma frase que afirma um fato de trabalho, para o organizador de mentira. */
const FACT = /\b(cai as|roda as|roda toda|fica no|fica na|cuida d|e responsavel|e a dona|e o dono|vem do|vem da|e gerado|e gerada|e feito|e feita)\b/;

/** Palavras que, sozinhas, só agradecem ou concordam: não são trabalho a fazer. */
const THANKS: ReadonlySet<string> = new Set(['ok', 'okay', 'obrigado', 'obrigada', 'valeu', 'beleza', 'blz', 'show', 'perfeito', 'combinado', 'certo', 'top', 'otimo', 'muito', 'bom', 'dia', 'tarde', 'noite', 'pessoal', 'galera', 'gente']);

/** Palavras que têm sentido num título ou num pedido: quatro letras ou mais, e que não sejam "para" ou "como". */
const meaningful = (text: string): string[] => plainWords(text).filter((word) => word.length > 3 && !SMALL_WORDS.has(word));

/**
 * As perguntas rápidas de mentira: respostas fixas pelas palavras do texto,
 * para o protótipo e os testes mostrarem a certeza (alta, e uma amarela).
 */
export function pretendDecide(input: DecisionInput): DecisionAnswer[] {
  const text = input.context.toLowerCase();
  const chatter = /^(\s*de: [^\n]*\n)?\s*(ok|valeu|obrigad[oa]|bom dia|👍|blz|beleza)[.! ]*$/i.test(input.context.trim());
  const bugLike = /erro|errad|quebr|falh|não funciona|nao funciona|bug/.test(text);
  return input.questions.map((question): DecisionAnswer => {
    if (question.kind === 'boolean') {
      if (question.name === 'isRequest') return { kind: 'boolean', name: question.name, probability: chatter ? 0.04 : 0.97 };
      if (question.name === 'urgent') return { kind: 'boolean', name: question.name, probability: /urgente|hoje|parad|produção/.test(text) ? 0.68 : 0.12 };
      // Quem pega o card: o fluxo de bug para bug, o de feature para o resto.
      const about = question.instructions.toLowerCase();
      const fits = bugLike ? about.includes('de bug') : about.includes('de feature');
      return { kind: 'boolean', name: question.name, probability: fits ? 0.84 : about.includes('ajuste') ? 0.41 : 0.06 };
    }
    const found = question.options.find((option) => {
      const name = (option.description ?? option.value).toLowerCase();
      return question.name === 'cardType' ? (bugLike ? name === 'bug' : /story|hist|feature|pbi|product/.test(name)) : text.includes(name);
    });
    const picked = found ?? question.options[0]!;
    const top = found ? (question.name === 'cardType' ? 0.91 : 0.88) : 0.55;
    const rest = question.options.length > 1 ? (1 - top) / (question.options.length - 1) : 0;
    return { kind: 'choice', name: question.name, value: picked.value, tied: false, probabilities: question.options.map((option) => ({ value: option.value, probability: option.value === picked.value ? top : rest })) };
  });
}

/**
 * Um organizador de mentira: regras simples que respondem do jeito que se pede
 * à IA. Agradecimento não é pedido; uma mensagem de quem pediu uma tarefa em
 * andamento, com duas palavras dela, é uma pendência dessa tarefa; o resto é novo.
 */
export function pretendOrganize(input: OrganizeInput): Record<string, unknown> {
  const text = input.request.text.trim();
  const blank = { taskId: null, why: null, title: null, summary: null, acceptance: [], systemId: null, priority: null, dueOn: null, requestedBy: null, cardType: null, effort: null, remember: [] };
  const words = plainWords(text);
  if (words.length > 0 && words.length <= 6 && words.every((word) => THANKS.has(word))) {
    return { ...blank, kind: 'not-a-request', why: 'É só um agradecimento.' };
  }
  // Os fatos de trabalho que a mensagem traz: uma frase que diz como algo funciona, ou quem cuida do quê.
  const remember = input.remember
    ? text
        .split(/(?<=[.!?])\s+|\n+/)
        .map((sentence) => sentence.trim())
        .filter((sentence) => FACT.test(plainWords(sentence).join(' ')))
        .slice(0, 3)
        .map((sentence) => ({ kind: /\b(cuida|responsavel|dona|dono)\b/.test(plainWords(sentence).join(' ')) ? 'who' : 'how-it-works', text: sentence }))
    : [];
  const said = new Set(meaningful(text));
  const from = input.request.from?.trim().toLowerCase();
  const followed = input.openTasks.find(
    (task) => from && task.requestedBy?.trim().toLowerCase() === from && meaningful(task.title).filter((word) => said.has(word)).length >= 2,
  );
  if (followed) return { ...blank, kind: 'follow-up', taskId: followed.id, remember };
  // O tipo do card e o tamanho, do jeito mais simples: defeito é Bug e rápido; coisa nova é história (ou feature) e demorada.
  const plain = ` ${words.join(' ')} `;
  const broken = /\b(erro|errado|errada|bug|quebrou|quebrado|falha|falhando|parou)\b/.test(plain);
  const big = /\b(novo|nova|relatorio|integracao|modulo|tela)\b/.test(plain);
  const pick = (...names: string[]): string | null => names.map((name) => (input.cardTypes ?? []).find((type) => type.toLowerCase() === name.toLowerCase())).find(Boolean) ?? null;
  const cardType = broken ? pick('Bug') : big ? pick('Feature', 'User Story') : pick('Quick Win', 'User Story');
  return {
    ...blank,
    remember,
    kind: 'new',
    cardType,
    effort: broken || !big ? 'quick' : 'long',
    title: suggestTitle(text),
    summary: text,
    acceptance: ['O pedido funciona como descrito.', 'O que já existia continua funcionando.'],
    systemId: input.request.systemId ?? input.systems[0]?.id ?? null,
    requestedBy: input.request.from ?? null,
  };
}

/** A lista de modelos de uma conta Copilot Business de mentira: o que o Copilot SDK devolveria, já nas palavras do app. */
export const SAMPLE_COPILOT_MODELS: AiModelInfo[] = [
  { id: 'auto', name: 'Automático', router: true, strength: 'balanced' },
  { id: 'claude-haiku-5.5', name: 'Claude Haiku 5.5', strength: 'light', price: 'low', multiplier: 0.33, efforts: ['low', 'medium', 'high'], defaultEffort: 'medium' },
  { id: 'gpt-5.4-mini', name: 'GPT-5.4 mini', strength: 'light', price: 'low', multiplier: 0.25, efforts: ['minimal', 'low', 'medium', 'high'], defaultEffort: 'low' },
  { id: 'claude-sonnet-4.6', name: 'Claude Sonnet 4.6', strength: 'balanced', price: 'medium', multiplier: 1, efforts: ['low', 'medium', 'high'], defaultEffort: 'medium' },
  { id: 'gpt-5.4', name: 'GPT-5.4', strength: 'balanced', price: 'medium', multiplier: 1, efforts: ['low', 'medium', 'high', 'xhigh'], defaultEffort: 'medium' },
  { id: 'claude-opus-5.5', name: 'Claude Opus 5.5', strength: 'strong', price: 'high', multiplier: 3, efforts: ['low', 'medium', 'high', 'max'], defaultEffort: 'high' },
  { id: 'fusion', tier: 'standard', name: 'Copilot Fusion Standard', router: true, strength: 'balanced' },
  { id: 'fusion', tier: 'high', name: 'Copilot Fusion High', router: true, strength: 'strong' },
  { id: 'fusion', tier: 'max', name: 'Copilot Fusion Max', router: true, strength: 'strong' },
];

/** A página do Portal de pagamentos na wiki de mentira. */
const SAMPLE_WIKI_PAGE = [
  '# Portal de pagamentos',
  '',
  'O portal onde os clientes emitem boletos, pagam com Pix e acompanham o que já pagaram.',
  '',
  '## Regras',
  '',
  '- O boleto vence em 3 dias úteis.',
  '- A segunda via usa a taxa de juros do dia.',
  '',
  '## O que mudou',
  '',
  '- 02/12/2026: #4498 Pix com QR Code dinâmico',
].join('\n');

export function createFakeServices(options: FakeServicesOptions): Services {
  const delay = options.delayMs ?? 900;
  const wikiPages = new Map<string, { content: string; version: number }>();
  let engineHere = false;
  const folder = options.folder ?? 'D:\\projetos';
  const notCloned = new Set(options.notCloned ?? []);
  const pullRequests = new Map<string, number>();
  let threads = 0;
  /** As pastas das correções de mentira e o que a IA de mentira "mudou" em cada uma. */
  const worktrees = new Map<string, string[]>();
  /** Branches que "Atualizar com a dev" já juntou. */
  const updated = new Set<string>();
  /** As execuções de pipeline de mentira: o que foi pulado e quantas vezes foram conferidas. */
  const pipelineRuns = new Map<number, { skipped: string[]; checks: number }>();
  // O que o caminho do card ligou em cada card de mentira (parte "Desenvolvimento").
  const linked = new Map<number, Set<string>>();
  const schedulerRuns = new Set<number>();
  let schedulerQueued = 0;
  const FAKE_STAGES = [
    { name: 'Build' },
    { name: 'Testes', displayName: 'Testes automatizados' },
    { name: 'DeployDev', displayName: 'Deploy DEV' },
    { name: 'DeployHml', displayName: 'Deploy Homologação' },
    { name: 'DeployPrd', displayName: 'Deploy Produção' },
  ];
  /** Os cards que o Azure de mentira criou, para numerar o próximo. */
  let created = 0;
  /** Os cards criados nesta sessão, para a leitura seguinte trazê-los como tarefas. */
  const madeCards = new Map<number, AzureCard>();
  /** O board de mentira: um processo Agile, como o da maioria dos clientes. */
  const STATES: CardState[] = [
    { name: 'New', category: 'proposed' },
    { name: 'Active', category: 'in-progress' },
    // Um estado de espera, como muitos boards têm: "Resolver com o agente" propõe ele quando há pendência.
    { name: 'Blocked', category: 'in-progress' },
    { name: 'Resolved', category: 'resolved' },
    { name: 'Closed', category: 'completed' },
    { name: 'Removed', category: 'removed' },
  ];
  /** Quem ficou com cada card do board de mentira ("Pôr responsável"). */
  const assignedOnBoard = new Map<number, CardPerson>();
  /** Os cards cujo estado a pessoa mudou: só esses trocam o estado do board de mentira. */
  const movedOnBoard = new Set<number>();
  /** O que mudou em cada card de mentira; um card em que ninguém mexeu é novo e vazio. */
  const cards = new Map<number, CardNow>();
  /** O Completed Work de cada card "no Azure", em horas. */
  const worked = new Map<number, number>();
  const comments = new Map<number, CardComment[]>(Object.entries(options.cardComments ?? {}).map(([id, list]) => [Number(id), [...list]]));
  /** Os avisos de homologação "no Azure": o do exemplo, mais os marcados. */
  const notices: HomologNotice[] = sampleNotices(new Date());
  const commits: Array<{ path: string; branch: string; message: string }> = [];
  /** Os anexos que o app pôs em cada card (o roteiro de teste). */
  const attachments = new Map<number, Array<{ name: string; size: number; comment: string }>>();
  /**
   * A árvore do exemplo no Azure, com os filhos de cada card, de quem quer que
   * seja: o Épico "Cobrança registrada" tem a Feature "Boletos" ainda aberta;
   * "Boletos" tem três abertos (dois da pessoa, um da Marina) e um fechado; a
   * "Aprovação em lote" tem tarefas de colegas.
   */
  const TREE: Record<number, { type: string; title: string; state: string; assignedTo?: string; children?: number[] }> = {
    3001: { type: 'Initiative', title: 'Pagamentos instantâneos 2027', state: 'Active', assignedTo: 'Renata Alves', children: [3100, 3150] },
    3100: { type: 'Epic', title: 'PIX empresarial', state: 'Active', assignedTo: 'Renata Alves', children: [3210] },
    3150: { type: 'Epic', title: 'Cobrança registrada', state: 'Active', assignedTo: 'Você', children: [3260, 3270] },
    3210: { type: 'Feature', title: 'Limites e segurança do PIX', state: 'Active', assignedTo: 'Marina Duarte', children: [4521, 4533] },
    3270: { type: 'Feature', title: 'Cobrança por PIX com vencimento', state: 'Closed', assignedTo: 'Carlos Lima' },
    3310: { type: 'Feature', title: 'Extratos e relatórios', state: 'Active', assignedTo: 'Carlos Lima', children: [4467, 5133, 4389] },
    4521: { type: 'User Story', title: 'Limite do PIX por horário', state: 'Active', assignedTo: 'Você' },
    4533: { type: 'User Story', title: 'Aviso de pagamento recusado', state: 'New', assignedTo: 'Você' },
    4467: { type: 'User Story', title: 'Extrato em PDF', state: 'Active', assignedTo: 'Você' },
    5133: { type: 'User Story', title: 'Filtro por centro de custo', state: 'New', assignedTo: 'Você' },
    4389: { type: 'User Story', title: 'Filtro por período na lista de pedidos', state: 'Closed', assignedTo: 'Você' },
    3260: { type: 'Feature', title: 'Boletos', state: 'Active', assignedTo: 'Você', children: [4498, 4540, 4552, 4410] },
    4498: { type: 'User Story', title: 'Segunda via do boleto com valor errado', state: 'Active', assignedTo: 'Você' },
    4540: { type: 'Bug', title: 'Baixa em dobro no arquivo de retorno', state: 'Active', assignedTo: 'Você' },
    4552: { type: 'User Story', title: 'Boleto com desconto até o vencimento', state: 'New', assignedTo: 'Marina Duarte' },
    4410: { type: 'User Story', title: 'Código de barras no PDF do boleto', state: 'Closed', assignedTo: 'Carlos Lima' },
    5120: { type: 'User Story', title: 'Aprovação em lote', state: 'Active', assignedTo: 'Você', children: [5121, 5122, 5123] },
    5121: { type: 'Task', title: 'Botão "Aprovar selecionados"', state: 'Active', assignedTo: 'Carlos Lima' },
    5122: { type: 'Task', title: 'Testar com mais de 50 pedidos', state: 'New', assignedTo: 'Marina Duarte' },
    5123: { type: 'Task', title: 'Seleção com caixas na lista', state: 'Closed', assignedTo: 'Carlos Lima' },
  };
  // O que os cards de cima dizem de si, para a janela do card mostrar a descrição sem ir ao Azure.
  const ABOUT: Record<number, CardAbout> = {
    3001: {
      description:
        'Receber e pagar na hora, a qualquer dia e horário, para clientes pessoa física e empresas.\nEm 2027 o banco troca o TED e o boleto de balcão pelo PIX em todos os canais.',
      acceptance: ['PIX empresarial com limites por horário', 'Cobrança registrada por PIX e por boleto', 'Menos de 1% de pagamentos recusados por erro nosso'],
      iteration: 'Gestão de Demandas\\2027\\T1',
      area: 'Gestão de Demandas\\Pagamentos',
      tags: ['estratégico', 'pagamentos'],
      targetDate: '2027-06-30T00:00:00Z',
    },
    3100: { description: 'PIX para empresas: limites próprios, aprovação por mais de uma pessoa e aviso quando um pagamento é recusado.', area: 'Gestão de Demandas\\Pagamentos', tags: ['pix'] },
    3150: { description: 'Cobrança com registro no banco, por boleto e por PIX com vencimento, com baixa automática pelo arquivo de retorno.', area: 'Gestão de Demandas\\Cobrança', tags: ['cobrança'] },
    3210: { description: 'Limites do PIX por horário e por valor, com aviso ao cliente quando um pagamento é barrado.', acceptance: ['Limite noturno de R$ 1.000 por padrão', 'Aviso na hora quando o pagamento é recusado'] },
    3260: { description: 'Boletos: segunda via, desconto até o vencimento, código de barras no PDF e baixa sem duplicar.' },
    3310: { description: 'Extratos em PDF e relatórios com filtro por período e por centro de custo.' },
  };
  const categoryIn = (state: string): CardState['category'] => STATES.find((known) => known.name === state)?.category ?? 'in-progress';
  const now = (id: number): CardNow => {
    const known = TREE[id];
    return cards.get(id) ?? (known ? { rev: 1, state: known.state, category: categoryIn(known.state) } : { rev: 1, state: 'New', category: 'proposed' });
  };
  const parentIn = (id: number): number | undefined => {
    const found = Object.entries(TREE).find(([, card]) => card.children?.includes(id));
    return found ? Number(found[0]) : undefined;
  };
  const cardUrl = (id: number): string => `https://dev.azure.com/empresa/Gest%C3%A3o%20de%20Demandas/_workitems/edit/${id}`;

  const repositories = (): AzureRepository[] =>
    options.projects().flatMap((project) =>
      project.repositories.map((name) => ({
        id: `${slug(project.name)}-${name}`,
        name,
        project: project.name,
        remoteUrl: fakeRemote(project.name, name),
        defaultBranch: name.startsWith('approver') ? 'master' : 'main',
      })),
    );

  const made: Services = {
    azure: {
      async agentPools() {
        await abortable(delay * 0.2);
        return options.agentPools ?? [];
      },
      async signIn({ org, step, signal }) {
        step({ kind: 'waiting-login' });
        await abortable(delay * 1.6, signal);
        if (options.fail?.azure) throw new ConnectError(options.fail.azure, 'pretend failure');
        return { account: 'voce@empresa.com.br', method: 'az', org, tenantId: FAKE_TENANT };
      },
      async discover() {
        await abortable(delay * 0.6);
        return { projects: options.projects(), repositories: repositories() };
      },
      async check() {
        await abortable(delay * 0.6);
        if (options.fail?.azure) throw new ConnectError(options.fail.azure, 'pretend failure');
      },
      // Os cards do exemplo já são as tarefas dele: o Azure "tem" mais um, atribuído desde a última leitura.
      // Os cards abertos do time no exemplo: os da pessoa, os dos colegas e alguns sem ninguém.
      async teamCards() {
        await abortable(delay / 2);
        const at = new Date().toISOString();
        const url = (id: number): string => `https://dev.azure.com/empresa/Gest%C3%A3o%20de%20Demandas/_workitems/edit/${id}`;
        const card = (id: number, area: string, type: string, title: string, description: string, extra: { assignedTo?: string; priority?: number; state?: string } = {}) => ({
          id,
          rev: 1,
          project: 'Gestão de Demandas',
          area: `Gestão de Demandas\\${area}`,
          type,
          title,
          description: `<div>${description}</div>`,
          acceptance: '',
          state: extra.state ?? 'New',
          category: (extra.state === 'Active' ? 'in-progress' : 'proposed') as 'in-progress' | 'proposed',
          ...(extra.priority !== undefined ? { priority: extra.priority } : { priority: 2 }),
          url: url(id),
          changedAt: at,
          ...(extra.assignedTo ? { assignedTo: extra.assignedTo } : {}),
        });
        return [
          card(4552, 'Pagamentos', 'User Story', 'Boleto com desconto até o vencimento', 'O boleto mostra o valor com desconto até o dia do vencimento.', { assignedTo: 'Marina Duarte' }),
          card(5141, 'Pagamentos', 'Bug', 'Juros do boleto pago no sábado', 'Boleto pago no sábado cobra juros de um dia a mais.', { priority: 1 }),
          card(5142, 'Pagamentos', 'User Story', 'Compartilhar o comprovante do PIX', 'Botão para mandar o comprovante com QR code pelo WhatsApp.'),
          card(5143, 'Approver', 'User Story', 'Aprovação de pedidos pelo celular', 'Quem aprova quer aprovar pedidos pelo celular, com a mesma regra da tela.'),
          card(5144, 'Approver', 'Bug', 'Texto do e-mail de pedido aprovado', 'O e-mail de pedido aprovado diz "reprovado" no assunto.', { priority: 3 }),
          card(5145, 'Pagamentos', 'User Story', 'Conciliação do PIX devolvido', 'O PIX devolvido precisa sair da conciliação do dia.'),
          card(5146, 'Pagamentos', 'Bug', 'Mensagem de erro do resumo do pedido', 'A mensagem de erro do resumo do pedido aparece em inglês.', { priority: 3 }),
          card(5133, 'Approver', 'User Story', 'Filtro por centro de custo', 'Na lista de pedidos, permitir filtrar pelo centro de custo.', { assignedTo: 'Você' }),
        ];
      },
      async boardCards() {
        await abortable(delay);
        return sampleBoardCards();
      },
      async myCards() {
        await abortable(delay);
        return [
          // Os criados agora pelo app (o card de um pedido, de uma tarefa só daqui): o board os mostra também.
          ...madeCards.values(),
          {
            id: 5140,
            rev: 1,
            project: 'Gestão de Demandas',
            area: 'Gestão de Demandas\\Pagamentos',
            type: 'User Story',
            title: 'Exportar o extrato em CSV',
            description: '<div>O financeiro quer abrir o extrato no Excel.</div><div>Hoje só sai em PDF.</div>',
            acceptance: '<ul><li>O extrato tem um botão "Baixar CSV".</li><li>As colunas são as mesmas do PDF.</li></ul>',
            state: 'New',
            category: 'proposed',
            priority: 2,
            url: 'https://dev.azure.com/empresa/Gest%C3%A3o%20de%20Demandas/_workitems/edit/5140',
            changedAt: new Date().toISOString(),
            parentId: 3310,
            path: [
              { id: 3002, type: 'Initiative', title: 'Portal do cliente', url: 'https://dev.azure.com/empresa/Gest%C3%A3o%20de%20Demandas/_workitems/edit/3002' },
              { id: 3300, type: 'Epic', title: 'Autoatendimento', url: 'https://dev.azure.com/empresa/Gest%C3%A3o%20de%20Demandas/_workitems/edit/3300' },
              { id: 3310, type: 'Feature', title: 'Extratos e relatórios', url: 'https://dev.azure.com/empresa/Gest%C3%A3o%20de%20Demandas/_workitems/edit/3310' },
            ],
          },
        ];
      },
      async card(_org, id) {
        await abortable(delay);
        // Do 7000 em diante, cards de outro time: o que uma tarefa pode estar esperando.
        if (id >= 7000) return otherTeamCard(id);
        const madeNow = madeCards.get(id);
        if (madeNow) return madeNow;
        return {
          id,
          rev: 1,
          project: 'Gestão de Demandas',
          area: 'Gestão de Demandas',
          type: 'User Story',
          title: `Card ${id}`,
          description: '',
          acceptance: '',
          state: 'New',
          category: 'proposed' as const,
          url: `https://dev.azure.com/empresa/Gest%C3%A3o%20de%20Demandas/_workitems/edit/${id}`,
          changedAt: new Date().toISOString(),
        };
      },
      async similarCards(_org, project, words, signal) {
        await abortable(delay * 0.3, signal);
        // Os cards de mentira que já existem: um aberto e um fechado, para o "Já existe?" mostrar os dois jeitos.
        const known = [
          { id: 5140, title: 'Extrato mensal em PDF para o cliente', type: 'User Story', state: 'Active', closed: false, assignedTo: 'Rafael Lima' },
          { id: 4987, title: 'Aprovação de boletos acima do limite', type: 'User Story', state: 'Closed', closed: true, assignedTo: 'Você' },
          { id: 5011, title: 'Juros do boleto vencido errado', type: 'Bug', state: 'Resolved', closed: true },
        ];
        const plain = (text: string): string => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
        return known
          .filter((card) => words.some((word) => plain(card.title).includes(plain(word).replace(/s$/, ''))))
          .map((card) => ({ ...card, url: `https://dev.azure.com/empresa/${encodeURIComponent(project)}/_workitems/edit/${card.id}` }));
      },
      async cardDescription(_org, id) {
        await abortable(delay * 0.2);
        return { rev: now(id).rev, html: '<p>Resumo.</p><h3>O que foi pedido</h3><p>Pedido.</p><h3>O que foi feito</h3><p></p><h3>Como está</h3><p>Andamento: 0%</p>', field: 'System.Description' };
      },
      async cardTypes() {
        await abortable(delay * 0.2);
        const planning = ['Microsoft.VSTS.Scheduling.StoryPoints', 'Microsoft.VSTS.Scheduling.OriginalEstimate', 'Microsoft.VSTS.Scheduling.RemainingWork', 'Microsoft.VSTS.Scheduling.StartDate', 'Microsoft.VSTS.Scheduling.TargetDate', 'Microsoft.VSTS.Common.ValueArea', 'Custom.Sistema'];
        const fields = ['System.Title', 'System.Description', 'Microsoft.VSTS.Common.Priority', 'Microsoft.VSTS.Common.AcceptanceCriteria', ...planning];
        return [
          { name: 'Initiative', fields },
          { name: 'Epic', fields },
          { name: 'Feature', fields },
          { name: 'User Story', fields },
          { name: 'Quick Win', fields },
          { name: 'Bug', fields: ['System.Title', 'Microsoft.VSTS.TCM.ReproSteps', 'Microsoft.VSTS.Common.Priority', ...planning] },
          { name: 'Task', fields },
        ];
      },
      async cardTarget(_org, project, team) {
        await abortable(delay);
        return { type: 'User Story', areaPath: `${project}\\${team}` };
      },
      async boardPattern(_org, project, team) {
        await abortable(delay * 0.5);
        return pretendBoardPattern(project, team, new Date());
      },
      async searchParents(_org, _project, text) {
        await abortable(delay * 0.5);
        // Cards de cima que moram fora da área do time (o portfólio): só a busca os acha.
        const plainText = (value: string): string => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
        const words = plainText(text).replace(/#/g, ' ').split(/\s+/).filter(Boolean);
        const hits = OUTSIDE_CONTAINERS.filter((each) => words.every((word) => plainText(`${each.id} ${each.title}`).includes(word)));
        // Como o Azure de verdade: os pais de cada achado vêm junto, para a trilha.
        const out = new Map(hits.map((each) => [each.id, each]));
        for (const hit of hits) {
          for (let up = hit.parentId; up !== undefined; ) {
            const above = OUTSIDE_CONTAINERS.find((each) => each.id === up);
            if (!above) break;
            out.set(above.id, above);
            up = above.parentId;
          }
        }
        return [...out.values()];
      },
      async createCard(_org, project, type, fields, options = {}) {
        await abortable(delay);
        created += options.validateOnly ? 0 : 1;
        const id = options.validateOnly ? 0 : 5200 + created;
        if (!options.validateOnly) {
          const field = (name: string): string => String(fields.find((each) => each.path === `/fields/${name}`)?.value ?? '');
          madeCards.set(id, {
            id,
            rev: 1,
            project,
            area: field('System.AreaPath') || project,
            type,
            title: field('System.Title'),
            description: field('System.Description'),
            acceptance: field('Microsoft.VSTS.Common.AcceptanceCriteria'),
            state: 'New',
            category: 'proposed',
            url: `https://dev.azure.com/empresa/${encodeURIComponent(project)}/_workitems/edit/${id}`,
            changedAt: new Date().toISOString(),
          });
        }
        return { id, rev: 1, url: `https://dev.azure.com/empresa/${encodeURIComponent(project)}/_workitems/edit/${id}`, state: 'New', category: 'proposed' as const };
      },
      async findCreated() {
        await abortable(delay);
        return [];
      },
      async deleteCard(_org, _project, id) {
        await abortable(delay);
        madeCards.delete(id);
      },
      async finishedCards() {
        await abortable(delay * 0.3);
        return sampleFinishedCards(new Date());
      },
      async statesOf() {
        return STATES;
      },
      async cardNow(_org, id) {
        await abortable(delay / 3);
        return now(id);
      },
      async completedWork(_org, id) {
        await abortable(delay / 3);
        const completed = worked.get(id);
        return { rev: now(id).rev, type: TREE[id]?.type ?? 'User Story', ...(completed !== undefined ? { completed } : {}) };
      },
      async cardStatus(_org, id) {
        await abortable(delay / 3);
        const known = TREE[id];
        const card = now(id);
        const parent = parentIn(id);
        const children = (known?.children ?? []).map((child) => {
          const each = TREE[child]!;
          const state = now(child);
          return { id: child, type: each.type, title: each.title, state: state.state, category: state.category, url: cardUrl(child), ...(each.assignedTo ? { assignedTo: each.assignedTo } : {}) };
        });
        return {
          id,
          rev: card.rev,
          project: 'Gestão de Demandas',
          type: known?.type ?? 'User Story',
          title: known?.title ?? `Card ${id}`,
          url: cardUrl(id),
          state: card.state,
          category: card.category,
          ...(parent !== undefined ? { parentId: parent } : {}),
          moves: movesFrom(STATES, undefined, card.state),
          children: sortChildren(children),
          about: { ...(known?.assignedTo ? { assignedTo: known.assignedTo } : {}), ...ABOUT[id] },
        };
      },
      // A previsão de mentira: as pontas da árvore, mais algumas histórias do time, e um ritmo de uns 6 cards por semana.
      async cardForecast(_org, id) {
        await abortable(delay / 2);
        const known = TREE[id];
        const leaves: ForecastItem[] = [];
        const walk = (cardId: number): void => {
          const card = TREE[cardId];
          if (!card) return;
          if (!card.children?.length) {
            const state = now(cardId);
            leaves.push({ id: cardId, type: card.type, title: card.title, state: state.state, category: state.category, ...(card.assignedTo ? { assignedTo: card.assignedTo } : {}) });
            return;
          }
          for (const child of card.children) walk(child);
        };
        walk(id);
        const team = ['Marina Duarte', 'Carlos Lima', 'Você', 'Renata Alves'];
        const more = Array.from({ length: 9 }, (_, index): ForecastItem => ({
          id: 6000 + id + index,
          type: 'User Story',
          title: ['Relatório de boletos pagos', 'Reenvio do boleto por e-mail', 'Juros por atraso no PDF', 'Boleto em lote', 'Cancelamento de boleto', 'Histórico do boleto', 'Boleto com multa', 'Validação do CNPJ do pagador', 'Webhook de pagamento'][index]!,
          state: index < 3 ? 'Closed' : index < 5 ? 'Active' : 'New',
          category: index < 3 ? 'completed' : index < 5 ? 'in-progress' : 'proposed',
          assignedTo: team[index % team.length]!,
        }));
        const today = new Date();
        const closed: string[] = [];
        for (let back = 1; back <= 56; back += 1) {
          const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() - back, 16, 0, 0);
          if (day.getDay() === 0 || day.getDay() === 6) continue;
          // Um ritmo que varia: 0, 1, 2 ou 3 cards no dia, numa ordem fixa.
          const count = [1, 2, 0, 1, 3, 1, 0, 2, 1, 1][back % 10]!;
          for (let n = 0; n < count; n += 1) closed.push(new Date(day.getTime() + n * 60_000).toISOString());
        }
        return { card: { id, type: known?.type ?? 'Feature', title: known?.title ?? `Card ${id}`, url: cardUrl(id) }, items: [...leaves, ...more], closed, days: 56 };
      },
      async linkArtifacts(_org, id, links) {
        await abortable(delay / 3);
        const had = linked.get(id) ?? new Set<string>();
        const before = had.size;
        for (const link of links) had.add(JSON.stringify(link));
        linked.set(id, had);
        return { added: had.size - before };
      },
      // O card de mentira aceita qualquer mudança: não há mais ninguém que possa tê-lo mudado.
      async changeCard(_org, id, changes) {
        await abortable(delay / 3);
        let card = { ...now(id), rev: now(id).rev + 1 };
        for (const change of changes) {
          if (change.path === '/fields/Microsoft.VSTS.Scheduling.CompletedWork') {
            if (options.refuseHours?.includes(id)) throw new CardRefusedError(`TF51535: Cannot find field Microsoft.VSTS.Scheduling.CompletedWork.`);
            worked.set(id, Number(change.value));
          }
          if (change.path === '/fields/System.AssignedTo') {
            const key = String(change.value).toLowerCase();
            assignedOnBoard.set(id, SAMPLE_CARD_PEOPLE.find((person) => person.key === key) ?? { name: key, key });
          }
          if (change.path === '/fields/System.State') {
            movedOnBoard.add(id);
            const state = STATES.find((known) => known.name === change.value);
            card = { ...card, state: String(change.value), category: state?.category ?? 'in-progress' };
          }
        }
        cards.set(id, card);
        return card;
      },
      // O card de mentira muda de pai na árvore do exemplo.
      async setCardParent(_org, id, parentId) {
        await abortable(delay / 3);
        for (const card of Object.values(TREE)) if (card.children?.includes(id)) card.children = card.children.filter((child) => child !== id);
        const parent = TREE[parentId];
        if (parent) parent.children = [...(parent.children ?? []), id];
        const card = { ...now(id), rev: now(id).rev + 1 };
        cards.set(id, card);
        return card;
      },
      async comments(_org, _project, id) {
        return [...(comments.get(id) ?? [])].reverse();
      },
      async branches(_org, _project, repository) {
        await abortable(delay / 4);
        return [repository.startsWith('approver') ? 'master' : 'main', 'develop', 'homologation', 'feature/x'];
      },
      async deleteBranches() {
        await abortable(delay / 4);
      },
      async pullRequestStatus() {
        await abortable(delay / 4);
        return options.pullRequestStatus ?? 'completed';
      },
      async pullRequestInfo() {
        await abortable(delay / 4);
        const status = options.pullRequestStatus ?? 'completed';
        return { status, sourceCommit: options.releaseMovedTo ?? FAKE_RELEASE_COMMIT, ...(status === 'completed' ? { mergeCommit: FAKE_MERGE_COMMIT } : {}) };
      },
      async clearAutoComplete() {
        await abortable(delay / 4);
      },
      async pipelines(_org, project) {
        await abortable(delay / 3);
        return repositories()
          .filter((repository) => repository.project === project)
          .map((repository, index) => ({ id: 700 + index, name: `${repository.name}-ci`, project, repositoryId: repository.id, repository: repository.name }));
      },
      async pipelineStages() {
        await abortable(delay / 4);
        return FAKE_STAGES;
      },
      async runPipeline(org, project, _pipelineId, input) {
        await abortable(delay / 3);
        const id = 5000 + pipelineRuns.size + 1;
        pipelineRuns.set(id, { skipped: [...input.stagesToSkip], checks: 0 });
        return { id, url: `https://dev.azure.com/${org}/${encodeURIComponent(project)}/_build/results?buildId=${id}` };
      },
      async runPipelineWith(org, project, _pipelineId, input) {
        await abortable(delay / 3);
        const id = 5000 + pipelineRuns.size + 1;
        pipelineRuns.set(id, { skipped: [], checks: 0 });
        return { id, url: `https://dev.azure.com/${org}/${encodeURIComponent(project)}/_build/results?buildId=${id}&name=${encodeURIComponent(input.parameters['name'] ?? '')}` };
      },
      async pipelineRun(org, project, runId) {
        await abortable(delay / 4);
        // Uma execução que outro começou (o agendador) também é conhecida a partir da primeira conferida.
        const run = pipelineRuns.get(runId) ?? { skipped: [], checks: 0 };
        pipelineRuns.set(runId, run);
        run.checks++;
        // Na primeira conferida ainda está rodando; na segunda, terminou.
        const finished = run.checks > 1;
        const failed = finished && options.pipelineFails;
        const stages = Object.fromEntries(
          FAKE_STAGES.map((stage) => [stage.name, run.skipped.includes(stage.name) ? 'skipped' : finished ? (failed && stage.name !== 'Build' ? 'failed' : 'done') : 'running'] as const),
        );
        return {
          status: finished ? (failed ? 'failed' : 'succeeded') : 'running',
          stages,
          url: `https://dev.azure.com/${org}/${encodeURIComponent(project)}/_build/results?buildId=${runId}`,
        };
      },
      async latestPipelineRuns(_org, project, pipelineIds) {
        await abortable(delay / 4);
        return sampleBuildSummaries(new Date(), project, pipelineIds);
      },
      async reviewRequests(org, projects) {
        await abortable(delay / 4);
        const at = (minutes: number): string => new Date(Date.now() - minutes * 60_000).toISOString();
        const all = [
          {
            pullRequestId: 9821,
            repository: 'portal-web',
            project: 'Pagamentos MM',
            title: 'Tela de comprovante com QR code',
            description: 'Mostra o QR code do PIX no comprovante e permite compartilhar.',
            author: 'Rafael Nunes',
            createdAt: at(19 * 60),
            url: `https://dev.azure.com/${org}/Pagamentos%20MM/_git/portal-web/pullrequest/9821`,
            source: 'feature/comprovante-qrcode',
            target: 'develop',
            vote: 'none' as const,
            commit: 'a1b2c3d',
          },
          {
            pullRequestId: 4410,
            repository: 'approver-api',
            project: 'Approver',
            title: 'Aprovação por alçada de valor',
            author: 'Eduarda Costa',
            createdAt: at(50),
            url: `https://dev.azure.com/${org}/Approver/_git/approver-api/pullrequest/4410`,
            source: 'feature/alcada-valor',
            target: 'develop',
            vote: 'none' as const,
            commit: 'f9e8d7c',
          },
        ];
        return all.filter((request) => projects.includes(request.project));
      },
      async voteOnPullRequest(_org, { pullRequestId }) {
        await abortable(delay / 4);
        // Um pull request que o autor já juntou: o Azure não aceita mais voto.
        if (pullRequestId === 4999) throw new VoteRefusedError('TF401181: The pull request cannot be edited due to its state.');
      },
      async runFailureLog() {
        await abortable(delay / 4);
        return {
          stage: 'Testes',
          step: 'dotnet test',
          lines: [
            'Starting test execution, please wait...',
            '  Failed ValidaLimiteNoturno [42 ms]',
            '  Error Message:',
            '   Assert.Equal() Failure: Expected: 1000, Actual: 500',
            '  Stack Trace:',
            '     at Pedidos.Tests.ValidacaoTests.ValidaLimiteNoturno() in /src/Pedidos.Tests/ValidacaoTests.cs:line 42',
            'Failed!  - Failed:     1, Passed:    87, Skipped:     0, Total:    88',
            '##[error]Error: The process \'/usr/bin/dotnet\' failed with exit code 1',
          ],
        };
      },
      async createPullRequest(org, project, repository, input) {
        await abortable(delay / 2);
        const key = `${repository}:${input.source}:${input.target}`;
        const id = pullRequests.get(key) ?? 4100 + pullRequests.size + 1;
        pullRequests.set(key, id);
        return { id, url: `https://dev.azure.com/${org}/${encodeURIComponent(project)}/_git/${repository}/pullrequest/${id}` };
      },
      async usualReviewers() {
        await abortable(delay / 4);
        return [
          { id: 'u-ana', name: 'Ana Souza' },
          { id: 'u-rafael', name: 'Rafael Nunes' },
          { id: 'u-bia', name: 'Beatriz Lima' },
        ];
      },
      async setAutoComplete() {
        await abortable(delay / 4);
      },
      async abandonPullRequest() {
        await abortable(delay / 4);
      },
      async ensureScheduler() {
        await abortable(delay / 3);
        if (options.schedulerRefused) throw new Error(options.schedulerRefused);
        return { pipelineId: 990 };
      },
      async queueScheduler(org, project) {
        await abortable(delay / 4);
        schedulerQueued += 1;
        const id = 7000 + schedulerQueued;
        schedulerRuns.add(id);
        return { id, url: `https://dev.azure.com/${org}/${encodeURIComponent(project)}/_build/results?buildId=${id}` };
      },
      async schedulerRun(org, project, runId) {
        await abortable(delay / 4);
        // O agendador de mentira espera para sempre: a hora dele nunca chega nos dados de exemplo.
        return { state: 'waiting', tags: [], url: `https://dev.azure.com/${org}/${encodeURIComponent(project)}/_build/results?buildId=${runId}` };
      },
      async cancelRun(_org, _project, runId) {
        await abortable(delay / 4);
        schedulerRuns.delete(runId);
      },
      async pullRequestThread(_org, _project, _repository, pullRequestId, input) {
        await abortable(delay / 4);
        const id = input.threadId ?? 7000 + ++threads;
        // A resposta entra na conversa, como no Azure: a última palavra passa a ser da pessoa.
        const known = options.threads?.[pullRequestId]?.find((thread) => thread.id === id);
        if (known) {
          known.comments.push({ id: known.comments.length + 1, by: 'Você', text: input.text, at: new Date().toISOString(), mine: true, system: false });
          known.status = input.status;
        }
        return id;
      },
      async pullRequestThreads(_org, _project, _repository, pullRequestId) {
        await abortable(delay / 4);
        return (options.threads?.[pullRequestId] ?? []).map((thread) => ({ ...thread, comments: [...thread.comments] }));
      },
      async deleteComment(_org, _project, id, commentId) {
        await abortable(delay / 3);
        comments.set(id, (comments.get(id) ?? []).filter((comment) => comment.id !== commentId));
      },
      async attachFile(_org, _project, id, file) {
        await abortable(delay / 3);
        attachments.set(id, [...(attachments.get(id) ?? []), { name: file.name, size: file.data.length, comment: file.comment }]);
        return { url: `https://dev.azure.com/empresa/_apis/wit/attachments/${id}-${attachments.get(id)!.length}?fileName=${encodeURIComponent(file.name)}` };
      },
      // A segurança avançada de mentira: ligada no Approver (web e api), desligada no resto.
      async securityAlerts(org, project, repository) {
        await abortable(delay / 4);
        const page = `${org.replace(/\/+$/, '')}/${encodeURIComponent(project)}/_git/${repository}/alerts`;
        if (repository === 'approver-web') {
          return {
            total: 4,
            alerts: [
              { id: 101, repository, type: 'code', severity: 'high', title: 'HTML montado com texto do usuário (cross-site scripting)', file: 'src/aprovacao/AprovacaoLote.tsx', line: 61, tool: 'CodeQL', url: `${page}/101` },
              { id: 87, repository, type: 'dependency', severity: 'medium', title: 'axios 1.6.0 vulnerável a SSRF', file: 'package.json', dependency: 'axios 1.6.0', tool: 'dependency scanning', url: `${page}/87` },
              { id: 64, repository, type: 'dependency', severity: 'low', title: 'eslint-plugin-import com expressão regular lenta', file: 'package.json', dependency: 'eslint-plugin-import 2.27.5', devOnly: true, tool: 'dependency scanning', url: `${page}/64` },
            ],
          };
        }
        if (repository === 'approver-api') {
          return { total: 1, alerts: [{ id: 12, repository, type: 'code', severity: 'medium', title: 'Consulta SQL montada com texto do usuário', file: 'src/Approver.Api/Pedidos/BuscaRepository.cs', line: 48, tool: 'CodeQL', url: `${page}/12` }] };
        }
        return null;
      },
      async saveComment(_org, _project, id, text, commentId) {
        await abortable(delay / 3);
        const list = comments.get(id) ?? [];
        const commentNumber = commentId ?? 900 + list.length + 1;
        comments.set(id, [...list.filter((comment) => comment.id !== commentNumber), { id: commentNumber, text }]);
        return commentNumber;
      },
      // A wiki de mentira: a página do Portal de pagamentos já existe; as outras nascem na primeira gravação.
      async wikis(_org, project) {
        await abortable(delay / 4);
        return [{ id: `${project}.wiki`, name: `${project}.wiki`, type: 'projectWiki' as const }];
      },
      async wikiPage(_org, project, _wikiId, path) {
        await abortable(delay / 3);
        const kept = wikiPages.get(`${project}:${path}`);
        const url = `https://dev.azure.com/empresa/${encodeURIComponent(project)}/_wiki/wikis/${encodeURIComponent(project)}.wiki?pagePath=${encodeURIComponent(path)}`;
        if (kept) return { content: kept.content, version: `"v${kept.version}"`, url };
        if (/pagamento/i.test(path)) return { content: SAMPLE_WIKI_PAGE, version: '"v1"', url };
        return null;
      },
      async saveWikiPage(_org, project, _wikiId, path, content, version) {
        await abortable(delay / 3);
        const key = `${project}:${path}`;
        const kept = wikiPages.get(key) ?? (/pagamento/i.test(path) ? { content: SAMPLE_WIKI_PAGE, version: 1 } : undefined);
        if (kept && version !== `"v${kept.version}"`) throw new CardChangedError();
        const next = (kept?.version ?? 0) + 1;
        wikiPages.set(key, { content, version: next });
        return { version: `"v${next}"`, url: `https://dev.azure.com/empresa/${encodeURIComponent(project)}/_wiki/wikis/${encodeURIComponent(project)}.wiki?pagePath=${encodeURIComponent(path)}` };
      },
      // O time de mentira: quatro colegas e a própria pessoa (veja ./team).
      async teamBranches(_org, _project, repository, { signal }) {
        await abortable(delay / 4, signal);
        return sampleFoundBranches(new Date(), repository);
      },
      async allCards(_org, _scopes, query, signal) {
        await abortable(delay / 2, signal);
        const all = sampleAllCards(new Date()).map((card) => {
          const person = assignedOnBoard.get(card.id);
          const moved = cards.get(card.id);
          const state = moved && movedOnBoard.has(card.id) ? { state: moved.state, category: moved.category } : {};
          return { ...card, ...state, ...(person ? { assignedTo: person.name, assignedToKey: person.key } : {}) };
        });
        return { at: new Date().toISOString(), cards: all.filter((card) => fitsAllCardsQuery(card, query)), truncated: false };
      },
      async allCardsFacets(_org, _boards, signal) {
        await abortable(delay / 4, signal);
        return { states: STATES, types: ['Bug', 'Epic', 'Feature', 'Initiative', 'Task', 'User Story'], people: SAMPLE_CARD_PEOPLE };
      },
      async teamWorkCards() {
        return sampleTeamCards(new Date());
      },
      async teamPullRequests(_org, project) {
        return samplePullRequests(new Date(), project);
      },
      async teamBuilds(_org, project) {
        return sampleBuilds(new Date(), project);
      },
      async homologNotices(_org, project) {
        await abortable(delay / 4);
        return notices.filter((notice) => notice.project === project);
      },
      async createHomologNotice(_org, project, input) {
        await abortable(delay / 2);
        created += 1;
        const id = 5200 + created;
        const notice = { id: String(id), cardId: id, project, ...input, by: 'Você', createdAt: new Date().toISOString(), url: `https://dev.azure.com/empresa/${encodeURIComponent(project)}/_workitems/edit/${id}`, type: 'Issue' };
        notices.push(notice);
        return notice;
      },
      async endHomologNotice(_org, _project, cardId, comment) {
        await abortable(delay / 3);
        const notice = notices.find((each) => each.cardId === cardId);
        if (notice) notice.ended = true;
        comments.set(cardId, [...(comments.get(cardId) ?? []), { id: 990, text: comment }]);
      },
      async signOut() {},
    },

    // A esteira abre a dev: a de mentira responde com a tela do portal (um endereço com "fora" não responde).
    web: {
      async look({ url, signal }) {
        await abortable(delay * 0.3, signal);
        if (/fora|offline/i.test(url)) return { status: 0, ms: 15_000, text: '' };
        return { status: 200, ms: 240, title: 'Portal - dev', text: 'Portal de pagamentos (dev). Boletos. Segunda via. Valor mínimo com desconto aplicado. Pedidos de hoje.' };
      },
    },
    repos: {
      // Os commits da pessoa enquanto uma sessão de mentira durou (só as do exemplo têm).
      async sessionCommits({ path, since, until }) {
        await abortable(delay * 0.1);
        return pretendSessionCommits(path, since, until);
      },
      async pathExists(_root, path) {
        return !/sumiu|apagado/i.test(path);
      },
      async studyFacts({ path, signal }) {
        await abortable(delay * 0.3, signal);
        return sampleFacts(path.split(/[\\/]/).pop() ?? path);
      },
      async find() {
        await abortable(delay * 0.5);
        return {
          searched: [folder],
          found: repositories()
            .filter((repository) => !notCloned.has(repository.name))
            .map((repository) => ({
              path: `${folder}\\${slug(repository.project)}\\${repository.name}`,
              remoteUrl: repository.remoteUrl,
              branch: repository.defaultBranch,
              fetchedAt: new Date(Date.now() - 26 * 3600_000).toISOString(),
            })),
        };
      },
      async clone({ remoteUrl, name, project, folder: into, signal }) {
        await abortable(delay * 1.5, signal);
        if (options.fail?.clone) throw new CloneError(options.fail.clone, 'pretend failure');
        // Clonado, ele passa a ser achado como os outros.
        notCloned.delete(name);
        return { path: `${into ?? folder}\\${slug(project)}\\${name}`, remoteUrl, branch: 'main', fetchedAt: new Date().toISOString() };
      },
      async prepareFix({ path, branch, signal }) {
        await abortable(delay * 0.6, signal);
        if (options.fail?.fix === 'git-missing' || options.fail?.fix === 'no-base') throw new FixError(options.fail.fix, 'pretend failure');
        const worktree = `${path}-${branch.replace(/[^\w.-]+/g, '-')}`;
        if (!worktrees.has(worktree)) worktrees.set(worktree, []);
        return { worktree };
      },
      async publishFix({ worktree, signal }) {
        await abortable(delay * 0.6, signal);
        if (options.fail?.fix === 'push-failed') throw new FixError('push-failed', 'pretend failure');
        return { changedFiles: worktrees.get(worktree) ?? [] };
      },
      async reviewCheckout({ path, source, signal }) {
        await abortable(delay * 0.5, signal);
        if (options.fail?.fix === 'git-missing' || options.fail?.fix === 'no-base') throw new FixError(options.fail.fix, 'pretend failure');
        return {
          worktree: `${path}-review-${source.replace(/[^\w.-]+/g, '-')}`,
          files: ['src/Pedidos/Validacao.cs', 'tests/Pedidos/ValidacaoTests.cs'],
          diff: '--- a/src/Pedidos/Validacao.cs\n+++ b/src/Pedidos/Validacao.cs\n@@ -40,3 +40,3 @@\n-    if (valor < minimo)\n+    if (valor - desconto < minimo)\n',
          truncated: false,
        };
      },
      async changeDiff({ commit, signal }) {
        await abortable(delay * 0.3, signal);
        if (options.fail?.fix === 'git-missing' || options.fail?.fix === 'no-base') throw new FixError(options.fail.fix, 'pretend failure');
        return {
          ...(commit ? { message: 'Considera o desconto na conferência do valor mínimo', author: 'Ana Souza' } : {}),
          files: ['src/Pedidos/Validacao.cs', 'tests/Pedidos/ValidacaoTests.cs'],
          diff: '--- a/src/Pedidos/Validacao.cs\n+++ b/src/Pedidos/Validacao.cs\n@@ -40,3 +40,3 @@\n-    if (valor < minimo)\n+    if (valor - desconto < minimo)\n',
          truncated: false,
        };
      },
      // No exemplo, o portal-api mexe em juros (com bugs recentes) e numa migração; os outros são pequenos.
      async riskFacts({ path, repository, signal }) {
        await abortable(delay * 0.4, signal);
        if (options.fail?.fix === 'git-missing' || options.fail?.fix === 'no-base') throw new FixError(options.fail.fix, 'pretend failure');
        if (/portal-api$/.test(path)) {
          return {
            files: [
              { repository, path: 'src/Boletos/Juros.cs', added: 148, removed: 61 },
              { repository, path: 'src/Boletos/SegundaVia.cs', added: 37, removed: 12 },
              { repository, path: 'db/migrations/2026_12_juros_diarios.sql', added: 24, removed: 0 },
              { repository, path: 'tests/Boletos/JurosTests.cs', added: 96, removed: 4 },
            ],
            bugFixes: { [`${repository}:src/Boletos/Juros.cs`]: 3, [`${repository}:src/Boletos/SegundaVia.cs`]: 1 },
          };
        }
        return {
          files: [
            { repository, path: 'src/Pedidos/Validacao.cs', added: 18, removed: 6 },
            { repository, path: 'tests/Pedidos/ValidacaoTests.cs', added: 31, removed: 0 },
          ],
          bugFixes: {},
        };
      },
      // Os arquivos quentes de mentira: no portal-api, os juros e a segunda via mudam e quebram mais.
      async fileHeat({ path, branch, signal }) {
        await abortable(delay * 0.4, signal);
        if (options.fail?.fix === 'git-missing' || options.fail?.fix === 'no-base') throw new FixError(options.fail.fix, 'pretend failure');
        const person = (name: string, commits: number) => ({ name, commits });
        if (/portal-api$/.test(path)) {
          return {
            branch,
            files: [
              { path: 'src/Boletos/Juros.cs', changes: 14, fixes: 4, people: [person('Marina Duarte', 9), person('Carlos Lima', 3), person('Você', 2)], lastAt: new Date(Date.now() - 3 * 86_400_000).toISOString() },
              { path: 'src/Boletos/SegundaVia.cs', changes: 9, fixes: 2, people: [person('Carlos Lima', 6), person('Marina Duarte', 3)], lastAt: new Date(Date.now() - 6 * 86_400_000).toISOString() },
              { path: 'src/Pix/Limites.cs', changes: 8, fixes: 3, people: [person('Renata Alves', 5), person('Você', 3)] },
              { path: 'src/Pedidos/Validacao.cs', changes: 7, fixes: 1, people: [person('Você', 4), person('Carlos Lima', 3)] },
              { path: 'src/Boletos/Retorno.cs', changes: 6, fixes: 2, people: [person('Carlos Lima', 6)] },
              { path: 'src/Auth/Sessao.cs', changes: 4, fixes: 1, people: [person('Renata Alves', 4)] },
              { path: 'src/Extratos/Pdf.cs', changes: 4, fixes: 0, people: [person('Marina Duarte', 2), person('Você', 2)] },
              { path: 'src/Shared/Datas.cs', changes: 3, fixes: 0, people: [person('Carlos Lima', 3)] },
              { path: 'appsettings.json', changes: 3, fixes: 1, people: [person('Renata Alves', 2), person('Você', 1)] },
              { path: 'src/Shared/Log.cs', changes: 2, fixes: 0, people: [person('Você', 2)] },
            ],
          };
        }
        // Os outros repositórios do exemplo: um front e um serviço, cada um com os seus arquivos.
        if (/web$/.test(path)) {
          return {
            branch,
            files: [
              { path: 'src/app/pix/limites/limites.component.ts', changes: 6, fixes: 2, people: [person('Você', 3), person('Marina Duarte', 3)] },
              { path: 'src/app/pedidos/filtros/filtros.component.ts', changes: 4, fixes: 0, people: [person('Marina Duarte', 4)] },
              { path: 'src/app/comprovante/comprovante.component.ts', changes: 3, fixes: 1, people: [person('Carlos Lima', 3)] },
            ],
          };
        }
        return {
          branch,
          files: [
            { path: 'src/Retorno/LeitorCnab.cs', changes: 5, fixes: 2, people: [person('Carlos Lima', 4), person('Renata Alves', 1)] },
            { path: 'src/Conciliacao/Batimento.cs', changes: 3, fixes: 1, people: [person('Renata Alves', 3)] },
            { path: 'src/Shared/Moeda.cs', changes: 2, fixes: 0, people: [person('Carlos Lima', 2)] },
          ],
        };
      },
      // Os commits de mentira da branch de uma tarefa: alguns da pessoa, o último de hoje.
      async taskCommits({ branch, base, max, signal }) {
        await abortable(delay * 0.2, signal);
        if (options.fail?.fix === 'git-missing') throw new FixError('git-missing', 'pretend failure');
        if (/sem-branch/.test(branch)) return null;
        const at = (hours: number): string => new Date(Date.now() - hours * 3_600_000).toISOString();
        const word = branch.split('/').at(-1)?.replace(/^\d+-/, '').replace(/-/g, ' ') ?? branch;
        const commits = [
          { sha: 'a41f9c2e7b1d4f0a9c3e5b7d1f2a4c6e8b0d2f41', author: 'Você', at: at(2), subject: `Ajusta ${word}: trata o caso sem valor` },
          { sha: '7c2d8e1f3a5b7c9d0e2f4a6b8c0d1e3f5a7b9c2d', author: 'Você', at: at(26), subject: `Testes de ${word}` },
          { sha: '3e5f7a9b1c2d4e6f8a0b2c4d6e8f0a1b3c5d7e9f', author: 'Você', at: at(50), subject: `Começa ${word}` },
        ];
        return { commits: commits.slice(0, max), more: false, ...(base ? { base } : {}) };
      },
      // No exemplo, o portal-api leva juros, uma migração, uma configuração e dois pacotes do .NET; os outros, um pacote do npm.
      async releaseContents({ path, repository, signal }) {
        await abortable(delay * 0.4, signal);
        if (options.fail?.fix === 'git-missing' || options.fail?.fix === 'no-base') throw new FixError(options.fail.fix, 'pretend failure');
        if (/portal-api$/.test(path)) {
          const csproj = (npgsql: string, extra: string) =>
            `<Project Sdk="Microsoft.NET.Sdk.Web">\n  <ItemGroup>\n    <PackageReference Include="Npgsql" Version="${npgsql}" />\n    <PackageReference Include="Serilog.AspNetCore" Version="8.0.2" />\n${extra}  </ItemGroup>\n</Project>\n`;
          return {
            files: [
              { repository, path: 'src/Boletos/Juros.cs', added: 148, removed: 61 },
              { repository, path: 'src/Boletos/SegundaVia.cs', added: 37, removed: 12 },
              { repository, path: 'db/migrations/2026_12_juros_diarios.sql', added: 24, removed: 0 },
              { repository, path: 'src/Api/appsettings.Production.json', added: 3, removed: 1 },
              { repository, path: 'src/Api/Api.csproj', added: 2, removed: 1 },
              { repository, path: 'tests/Boletos/JurosTests.cs', added: 96, removed: 4 },
            ],
            manifests: [{ path: 'src/Api/Api.csproj', before: csproj('8.0.4', ''), after: csproj('8.0.6', '    <PackageReference Include="Polly" Version="8.5.0" />\n') }],
            scripts: [
              {
                path: 'db/migrations/2026_12_juros_diarios.sql',
                text: 'ALTER TABLE boletos ADD COLUMN juros_diarios numeric(12,2);\nUPDATE boletos SET juros_diarios = 0 WHERE juros_diarios IS NULL;\nCREATE INDEX ix_boletos_juros_diarios ON boletos (juros_diarios);\n',
              },
            ],
          };
        }
        const pkg = (axios: string, dev: string) => JSON.stringify({ name: 'app', dependencies: { axios, react: '19.2.0' }, devDependencies: { vitest: dev } }, null, 2);
        return {
          files: [
            { repository, path: 'src/Pedidos/Validacao.cs', added: 18, removed: 6 },
            { repository, path: 'web/package.json', added: 2, removed: 2 },
            { repository, path: 'tests/Pedidos/ValidacaoTests.cs', added: 31, removed: 0 },
          ],
          manifests: [{ path: 'web/package.json', before: pkg('1.7.7', '3.2.0'), after: pkg('1.7.9', '3.2.4') }],
        };
      },
      async startBranch({ signal }) {
        await abortable(delay * 0.4, signal);
        if (options.fail?.fix === 'git-missing') throw new FixError('git-missing', 'pretend failure');
        return { result: 'checked-out' };
      },
      async openEditor() {
        return 'vscode';
      },
      // No exemplo, a branch do portal-api bate de frente com a develop; as outras só ficaram para trás.
      async branchFreshness({ path, branch, signal }) {
        await abortable(delay * 0.3, signal);
        if (updated.has(`${path}#${branch}`)) return { behind: 0, conflicts: [] };
        return /portal-api$/.test(path) ? { behind: 3, conflicts: ['src/Boletos/Juros.cs', 'src/Boletos/SegundaVia.cs'] } : { behind: 8, conflicts: [] };
      },
      async updateBranch({ path, branch, signal }) {
        await abortable(delay * 0.6, signal);
        if (/portal-api$/.test(path)) return { result: 'conflict', conflicts: ['src/Boletos/Juros.cs', 'src/Boletos/SegundaVia.cs'] };
        if (updated.has(`${path}#${branch}`)) return { result: 'up-to-date', conflicts: [] };
        updated.add(`${path}#${branch}`);
        return { result: 'merged', conflicts: [] };
      },
      async outgoingDiff({ path, worktree, branch, signal }) {
        await abortable(delay * 0.2, signal);
        if (branch && options.outgoing?.[branch]) return options.outgoing[branch]!;
        // A pasta à parte de um agente: o que o agente de mentira mudou nela.
        if (worktree) return (worktrees.get(path) ?? []).map((file) => `diff --git a/${file} b/${file}\n+// mudou\n`).join('');
        return '';
      },
      async pushBranch({ path, signal }) {
        await abortable(delay * 0.5, signal);
        return { uncommitted: options.uncommitted?.[path]?.length ?? 0 };
      },
      async startMerge({ path, branch, signal }) {
        await abortable(delay * 0.4, signal);
        return { worktree: `${path}-conflito-${branch.replace(/[^\w.-]+/g, '-')}`, conflicts: ['src/Boletos/Juros.cs', 'src/Boletos/SegundaVia.cs'] };
      },
      async finishMerge({ signal }) {
        await abortable(delay * 0.3, signal);
        return options.conflictsStay ? { unresolved: ['src/Boletos/Juros.cs'] } : { commit: 'b0a7d1e5c0ffee0123456789abcdef0123456789', unresolved: [] };
      },
      async applyCommit({ signal }) {
        await abortable(delay * 0.3, signal);
        return options.applyResult ?? 'applied';
      },
      async prepareOnBranch({ path, branch, signal }) {
        await abortable(delay * 0.4, signal);
        const worktree = `${path}-revisao-${branch.replace(/[^\w.-]+/g, '-')}-ajuste`;
        worktrees.set(worktree, []);
        return { worktree };
      },
      async workingChanges({ path, base, signal }) {
        await abortable(delay * 0.2, signal);
        const files = base ? ['src/Boletos/Juros.cs', ...(options.uncommitted?.[path] ?? [])] : (options.uncommitted?.[path] ?? []);
        return { files, diff: files.length > 0 ? `--- a/${files[0]}\n+++ b/${files[0]}\n@@ -10,2 +10,2 @@\n-    public decimal CalcularJuros(Boleto boleto)\n+    public decimal CalcularJurosDoDia(Boleto boleto)\n-    var juros = 0.01;\n+    var juros = taxaDoDia();\n` : '' };
      },
      async commitAll({ path, branch, message, signal }) {
        await abortable(delay * 0.2, signal);
        const committed = options.uncommitted?.[path]?.length ?? 0;
        if (committed > 0) {
          commits.push({ path, branch, message });
          delete options.uncommitted![path];
        }
        return { committed };
      },
      // Os testes do que mudou, de mentira: respondem antes, com poucos testes.
      async runQuickTests({ path, changed, signal }) {
        await abortable(delay * 0.3, signal);
        const dotnet = /api$/.test(path);
        const command = dotnet ? 'dotnet test --filter "FullyQualifiedName~Juros"' : `npx vitest related --run ${changed.join(' ')}`;
        return { status: 'passed', command, targets: Math.max(1, changed.length), seconds: 38, output: [dotnet ? 'Passed!  - Failed: 0, Passed: 6, Skipped: 0, Total: 6' : 'Tests  9 passed (9)'] };
      },
      // Os arquivos dos testes dos critérios, de mentira: criados quando a branch está aberta; um que já existe fica.
      async writeFiles({ path, files, signal }) {
        await abortable(delay * 0.2, signal);
        const existing = options.existingFiles?.[path] ?? [];
        return { written: files.map((file) => file.path).filter((file) => !existing.includes(file)), kept: files.map((file) => file.path).filter((file) => existing.includes(file)), open: true };
      },
      // No exemplo, o portal-web chama a API dos juros e o boletos-worker lê a tabela nova.
      async grepCode({ path, words, signal }) {
        await abortable(delay * 0.2, signal);
        // No exemplo, quem fala de juros, boleto e extrato está no portal.
        const asks = (word: string): boolean => words.some((each) => each.toLowerCase().startsWith(word));
        if (/portal-api$/.test(path) && (asks('juro') || asks('boleto'))) return [{ path: 'src/Boletos/Juros.cs', words: ['juros'], lines: ['42: public decimal CalculaJuros(Boleto boleto)'] }];
        if (/portal-web$/.test(path) && (asks('extrato') || asks('boleto') || asks('aprova'))) return [{ path: 'src/pages/extrato/Extrato.tsx', words: ['extrato'], lines: ['18: export function Extrato() {'] }];
        return [];
      },
      async searchCode({ path, terms, signal }) {
        await abortable(delay * 0.2, signal);
        const hits: Array<{ term: string; path: string }> = [];
        for (const term of terms) {
          if (/portal-web$/.test(path) && /juros/i.test(term)) hits.push({ term, path: 'src/pages/segunda-via/SegundaVia.tsx' }, { term, path: 'src/api/boletos.ts' });
          if (/worker$/.test(path) && /juros/i.test(term)) hits.push({ term, path: 'src/jobs/recalcula-boletos.ts' });
          if (/portal-api$/.test(path) && /juros/i.test(term)) hits.push({ term, path: 'src/Boletos/Juros.cs' }, { term, path: 'src/Boletos/Extrato.cs' });
        }
        return hits;
      },
      async suggestTestCommands({ path }) {
        return /api$/.test(path) ? ['dotnet test Portal.Api.sln', 'cd tests && dotnet test'] : ['npm test', 'npm run test:unit'];
      },
      // O ensaio de mentira: junta limpo e os testes passam (com `rehearseConflict`, a última branch bate de frente).
      async rehearseMerge({ path, branches, signal }) {
        await abortable(delay * 0.8, signal);
        const last = branches.at(-1);
        if (options.rehearseConflict && last) return { conflicts: [{ branch: last, files: ['src/Boletos/Juros.cs'] }] };
        const command = /api$/.test(path) ? 'dotnet test' : 'npm test';
        return { conflicts: [], tests: { status: 'passed', command, seconds: 74, output: [command === 'dotnet test' ? 'Passed!  - Failed: 0, Passed: 48, Skipped: 0, Total: 48' : 'Tests  112 passed (112)'] } };
      },
      // Onde está, de mentira: as branches dos cards que o exemplo põe em homologação já estão lá; nenhuma em produção.
      async branchReach({ branch, targets, signal }) {
        await abortable(delay / 4, signal);
        const inHml = /4467|5098|4533|4540|4521/.test(branch);
        return Object.fromEntries(targets.map((target, index) => [target, index === 0 ? inHml : false]));
      },
      // As branches do servidor, de mentira: duas já em produção, uma esquecida, as de trabalho.
      async remoteBranches({ path, production, signal }) {
        await abortable(delay / 4, signal);
        const now = Date.now();
        const ago = (days: number): string => new Date(now - days * 86_400_000).toISOString();
        const api = /api$/.test(path);
        return [
          { name: production, sha: 'a1'.padEnd(40, '0'), lastCommitAt: ago(1), author: 'Ana Ribeiro', merged: true },
          { name: 'develop', sha: 'b2'.padEnd(40, '0'), lastCommitAt: ago(1), author: 'Ana Ribeiro', merged: false },
          { name: api ? 'feature/4210-juros-mora' : 'feature/4302-tela-extrato', sha: 'c3'.padEnd(40, '0'), lastCommitAt: ago(34), author: 'Rafael Nunes', merged: true },
          { name: api ? 'hotfix/4388-boleto-duplicado' : 'feature/4120-filtro-data', sha: 'd4'.padEnd(40, '0'), lastCommitAt: ago(12), author: 'Carla Mendes', merged: true },
          { name: api ? 'feature/3901-cnab-240' : 'spike/graficos', sha: 'e5'.padEnd(40, '0'), lastCommitAt: ago(97), author: 'Paula Reis', merged: false },
          { name: 'feature/9999-em-andamento', sha: 'f6'.padEnd(40, '0'), lastCommitAt: ago(2), author: 'Ana Ribeiro', merged: false },
        ];
      },
      // Os defeitos de mentira: sete de oito pegos.
      async plantDefects({ path, signal }) {
        await abortable(delay, signal);
        const dotnet = /api$/.test(path);
        const file = dotnet ? 'src/Boletos/Juros.cs' : 'src/pages/extrato/Extrato.tsx';
        const defects = [
          { line: 42, before: '    if (dias > 30) return taxa * 2;', after: '    if (dias >= 30) return taxa * 2;', label: '> → >=' },
          { line: 47, before: '    return valor + multa;', after: '    return valor - multa;', label: '+ → -' },
          { line: 51, before: '    if (boleto.Pago && boleto.Vencido) return 0;', after: '    if (boleto.Pago || boleto.Vencido) return 0;', label: '&& → ||' },
          { line: 58, before: '    var isento = false;', after: '    var isento = true;', label: 'false → true' },
          { line: 63, before: '    if (valor <= 0) throw new ArgumentException();', after: '    if (valor < 0) throw new ArgumentException();', label: '<= → <' },
          { line: 70, before: '    if (cliente.Tipo == Tipo.Pj) taxa += 0.5m;', after: '    if (cliente.Tipo != Tipo.Pj) taxa += 0.5m;', label: '== → !=' },
          { line: 76, before: '    return dias > 0 && dias < 365;', after: '    return dias > 0 || dias < 365;', label: '&& → ||' },
          { line: 81, before: '    if (parcelas > 1) juros += extra;', after: '    if (parcelas >= 1) juros += extra;', label: '> → >=' },
        ];
        return { baseline: 'passed', command: dotnet ? 'dotnet test' : 'npm test', defects: defects.map((each, index) => ({ ...each, file, caught: index !== 4 })) };
      },
      async runTests({ path, signal }) {
        await abortable(delay * 0.8, signal);
        const command = /api$/.test(path) ? 'dotnet test' : 'npm test';
        return { status: 'passed', command, output: [command === 'dotnet test' ? 'Passed!  - Failed: 0, Passed: 48, Skipped: 0, Total: 48' : 'Tests  112 passed (112)'] };
      },
      async commitFile({ signal }) {
        await abortable(delay, signal);
        return { changed: true };
      },
      async readFile() {
        return null;
      },
      async prepareRevert({ signal }) {
        await abortable(delay, signal);
      },
      async updateDependencies(input) {
        return pretendUpdate(input, delay);
      },
      async releaseChanges({ signal }) {
        await abortable(delay * 0.5, signal);
        return [
          { sha: '1001abcdef0123456789', subject: 'Ajusta o cálculo de juros da segunda via', files: [{ path: 'src/Boletos/Juros.cs', added: 42, removed: 9 }, { path: 'tests/Boletos/JurosTests.cs', added: 30, removed: 0 }] },
          { sha: '1002abcdef0123456789', subject: 'Texto novo no e-mail do boleto', files: [{ path: 'src/Emails/BoletoEmail.cshtml', added: 6, removed: 4 }] },
        ];
      },
      async buildRelease({ tasks, hml, signal }) {
        await abortable(delay, signal);
        if (options.fail?.fix === 'git-missing') throw new FixError('git-missing', 'pretend failure');
        // Dois commits por tarefa, e um de outra tarefa que espera em homologação.
        const picked: Array<{ taskId: string; commits: Array<{ sha: string; subject: string }>; head?: string }> = [];
        for (const [index, task] of tasks.entries()) {
          const commits = [1, 2].map((n) => ({ sha: `${(index + 1) * 1000 + n}abcdef0123456789`.slice(0, 40), subject: `${task.branch}: parte ${n}` }));
          if (options.releaseConflictOn === task.taskId) {
            picked.push({ taskId: task.taskId, commits: [] });
            return { picked, leftOut: [], conflict: { taskId: task.taskId, commit: commits[0]!, files: ['src/Pagamentos/Boleto.cs'] }, pushed: false };
          }
          if (options.releaseEnvMergeOn === task.taskId) commits.push({ sha: `${(index + 1) * 1000 + 3}abcdef0123456789`.slice(0, 40), subject: `Merge branch 'homologation' into ${task.branch}` });
          picked.push({ taskId: task.taskId, commits, head: task.head ?? commits[commits.length - 1]!.sha });
        }
        const leftOut = hml ? [{ sha: '9999abcdef0123456789', subject: 'Ajuste no relatório de outra tarefa' }] : [];
        return { picked, leftOut, pushed: true, commit: FAKE_RELEASE_COMMIT };
      },
    },

    ai: {
      async quota() {
        await abortable(delay * 0.2);
        return options.copilotQuota ?? null;
      },
      async signIn({ step, signal, deviceCode }) {
        // O motor vem uma vez; depois disso, ele já está aqui.
        if (!engineHere) {
          for (const percent of [0, 35, 70, 100]) {
            step({ kind: 'downloading', percent });
            await abortable(delay * 0.35, signal);
          }
          engineHere = true;
        }
        if (deviceCode) {
          step({ kind: 'device-code', code: 'B7F4-29QK', url: 'https://github.com/login/device' });
        } else {
          // O app de verdade abre o login do GitHub no navegador; o protótipo só finge.
          step({ kind: 'waiting-browser', url: 'https://github.com/login' });
        }
        await abortable(delay * 3, signal);
        if (options.fail?.ai) throw new ConnectError(options.fail.ai, 'pretend failure');
        return { account: 'voce-empresa', method: deviceCode ? 'device' : 'github', plan: 'Business' };
      },
      async test() {
        await abortable(delay);
        if (options.fail?.ai) throw new ConnectError(options.fail.ai, 'pretend failure');
        return { model: 'auto', credits: 0.2 };
      },
      async listModels() {
        await abortable(delay);
        if (options.fail?.ai) throw new ConnectError(options.fail.ai, 'pretend failure');
        return SAMPLE_COPILOT_MODELS;
      },
      async decide(input, signal) {
        await abortable(delay * 0.3, signal);
        if (options.fail?.ai) throw new ConnectError(options.fail.ai, 'pretend failure');
        if (options.noDecisions) return null;
        return { model: 'copilot-decision-mini', answers: pretendDecide(input), credits: 0 };
      },
      async organize(input, signal) {
        await abortable(delay, signal);
        if (options.fail?.ai) throw new ConnectError(options.fail.ai, 'pretend failure');
        return { answer: JSON.stringify(pretendOrganize(input)), credits: 0.6, model: input.model };
      },
      async describePullRequest(input, signal) {
        await abortable(delay * 0.5, signal);
        if (options.fail?.ai) throw new ConnectError(options.fail.ai, 'pretend failure');
        return {
          answer: JSON.stringify({
            title: input.task.title,
            description: [
              '## O que muda',
              ...input.files.slice(0, 4).map((file) => `- Ajuste em \`${file}\`.`),
              '',
              '## Como testar',
              ...(input.task.acceptance.length > 0 ? input.task.acceptance.map((line) => `1. ${line}`) : ['1. Siga o cenário do card.']),
            ].join('\n'),
          }),
          credits: 0.4,
          model: input.model,
        };
      },
      async explainFailure(input, signal) {
        await abortable(delay * 0.5, signal);
        if (options.fail?.ai) throw new ConnectError(options.fail.ai, 'pretend failure');
        const failed = input.log.find((line) => /Failed\s+\w/.test(line))?.trim().replace(/^Failed\s+/, '').replace(/\s*\[.*$/, '');
        return {
          answer: JSON.stringify({
            summary: failed ? `O teste ${failed} falhou: esperava 1000 e veio 500` : 'Um passo da pipeline falhou',
            cause: failed ? 'test' : 'unknown',
            suggestion: failed ? `Confira o limite noturno em Validacao.cs; o teste ${failed} espera 1000.` : 'Abra o log no Azure DevOps.',
          }),
          credits: 0.3,
          model: input.model,
        };
      },
      async explainChange(input, signal) {
        await abortable(delay * 0.5, signal);
        if (options.fail?.ai) throw new ConnectError(options.fail.ai, 'pretend failure');
        const failure = input.kind === 'failure';
        return {
          answer: JSON.stringify(
            failure
              ? {
                  summary: `A pipeline ${input.title} parou no passo ${input.step ?? 'de testes'}: um teste esperava um valor e o código devolveu outro.`,
                  changes: ['O código foi compilado normalmente.', 'Um teste automático falhou ao conferir o limite noturno.', 'As etapas seguintes não rodaram.'],
                  impact: 'A subida desta branch fica parada até o teste passar. Nada chegou a nenhum ambiente.',
                  level: 'medium',
                  watch: ['Rodar o teste neste computador antes de enviar de novo.'],
                }
              : {
                  summary: 'O pedido agora desconta o cupom antes de conferir o valor mínimo, então pedidos com desconto deixam de ser recusados por engano.',
                  changes: ['A conferência do valor mínimo do pedido passou a considerar o desconto.', 'Um teste novo cobre o pedido com desconto.'],
                  impact: 'Quem faz pedidos com cupom: pedidos que antes eram recusados passam a ser aceitos.',
                  level: 'medium',
                  watch: ['Um desconto maior que o valor do pedido.'],
                },
          ),
          credits: 0.3,
          model: input.model,
        };
      },
      async writeBriefing(input, signal) {
        await abortable(delay * 0.5, signal);
        if (options.fail?.ai) throw new ConnectError(options.fail.ai, 'pretend failure');
        // Cada item chega como "de quem: o que aconteceu"; o de mentira fala só do que aconteceu.
        const what = (text: string): string => {
          const said = text.slice(text.indexOf(': ') + 2);
          return said.charAt(0).toLowerCase() + said.slice(1);
        };
        const [first, second] = input.items;
        return {
          answer: JSON.stringify({
            headline: first
              ? `Desde ${input.since}: ${what(first.text)}${second ? `, e ${what(second.text)}` : ''}. Comece pelo primeiro item: ${input.focus ? 'é a tarefa em que você está.' : 'é o que segura mais gente.'}`
              : 'Nada de novo que peça algo de você.',
            steps: input.items.slice(0, 3).map((item, index) => ({ id: item.id, text: `${['Primeiro', 'Depois', 'Por fim'][index]}: ${what(item.text)}` })),
          }),
          credits: 0.2,
          model: input.model,
        };
      },
      async explainCardChange(input, signal) {
        await abortable(delay * 0.5, signal);
        if (options.fail?.ai) throw new ConnectError(options.fail.ai, 'pretend failure');
        const added = input.after.acceptance.filter((line) => !input.before.acceptance.includes(line));
        return {
          answer: JSON.stringify({
            summary: added[0] ? `Entrou um critério novo: ${added[0].charAt(0).toLowerCase()}${added[0].slice(1)}` : 'O texto do pedido foi reescrito, com o mesmo sentido de antes.',
            action: added[0] ? 'Inclua esse caso na sua mudança e num teste antes de subir.' : null,
          }),
          credits: 0.1,
          model: input.model,
        };
      },
      async assist(input, signal) {
        await abortable(delay * 0.4, signal);
        if (options.fail?.ai) throw new ConnectError(options.fail.ai, 'pretend failure');
        if (input.kind === 'card-messages') {
          return {
            answer: JSON.stringify({
              messages: input.messages.map((message) => {
                const text = message.text.toLowerCase();
                if (text.includes('?')) return { id: message.id, kind: 'question', summary: `${message.by} pergunta quando fica pronto.`, acceptance: [], pending: null, reply: 'Oi! Está em andamento; aviso aqui assim que subir para homologação.' };
                if (/pode|precisa|também|tambem|adicion/.test(text)) return { id: message.id, kind: 'request', summary: `${message.by} pede algo a mais.`, acceptance: [], pending: 'Mostrar o valor dos juros também na segunda via', reply: null };
                return { id: message.id, kind: 'answer', summary: `${message.by} confirmou a regra dos juros.`, acceptance: ['Os juros usam a taxa do dia do pagamento'], pending: null, reply: null };
              }),
            }),
            credits: 0.4,
            model: input.model,
          };
        }
        if (input.kind === 'agents-md') {
          return { answer: JSON.stringify({ text: agentsMdByRules(input.facts) }), credits: 0.4, model: input.model };
        }
        if (input.kind === 'reorganize') {
          // O PO de mentira: um panorama curto, a descrição dos cards com pouca e o primeiro pai possível dos soltos.
          const live = input.cards.filter((card) => card.live).length;
          const idle = input.cards.filter((card) => card.idleDays >= 14 && !card.live).length;
          return {
            answer: JSON.stringify({
              summary: `Olhei seus ${input.total ?? input.cards.length} cards. ${live > 0 ? `${live === 1 ? 'Um já está' : `${live} já estão`} em produção e ainda aberto${live === 1 ? '' : 's'}: dá para fechar agora. ` : ''}${idle > 0 ? `${idle === 1 ? 'Um está parado' : `${idle} estão parados`} há semanas. ` : ''}Vamos passar um por um.`,
              details: input.cards
                .filter((card) => card.thin)
                .map((card) => ({
                  cardId: card.id,
                  summary: `${card.summary.trim() ? `${card.summary.trim()} ` : ''}Entregar ${card.title.toLowerCase()} de ponta a ponta, para quem usa o sistema não precisar de contorno manual.`,
                  acceptance: [`${card.title} funciona do jeito descrito`, 'Quem usa vê uma mensagem clara quando algo não dá certo', 'Um teste automatizado cobre o caso principal'],
                })),
              parents: input.cards.flatMap((card) => (card.parents?.[0] ? [{ cardId: card.id, parentId: card.parents[0].id }] : [])),
            }),
            credits: 0.6,
            model: input.model,
          };
        }
        if (input.kind === 'reorganize-answer') {
          const said = input.said.toLowerCase();
          // "Não sou responsável" / "é de outro sistema": não mexe no card e guarda para não perguntar mais.
          if (/n[aã]o sou (o |a )?respons[aá]vel|n[aã]o [eé] (meu|minha|comigo)|de outr[oa] (sistema|time|equipe|pessoa)/.test(said)) {
            return {
              answer: JSON.stringify({ reply: 'Entendi: esse não é seu. Não pergunto mais dele.', state: null, comment: null, summary: null, acceptance: [], notMine: true, memory: input.said.trim().slice(0, 200) }),
              credits: 0.2,
              model: input.model,
            };
          }
          const state = /cancel|desist|n[aã]o vai/.test(said) ? 'removed' : /n[aã]o comecei|voltar|nem comecei/.test(said) ? 'back' : /termin|conclu|pront|feito|entreg/.test(said) ? 'done' : /fazendo|andamento/.test(said) ? 'start' : null;
          const comment = input.said.split(/\s+/).length >= 5 ? input.said.trim() : null;
          return {
            answer: JSON.stringify({ reply: state === 'done' ? 'Combinado: proponho concluir.' : state === 'back' ? 'Certo, volta para a fila.' : state === 'removed' ? 'Entendi, proponho cancelar.' : 'Anotado no card.', state, comment, summary: null, acceptance: [], notMine: false, memory: /esperando|aguardando|depende/.test(said) ? input.said.trim().slice(0, 200) : null }),
            credits: 0.2,
            model: input.model,
          };
        }
        if (input.kind === 'card-code') {
          // A IA de mentira diz que os dois primeiros arquivos mudam, e o risco pelo nome.
          const files = input.files.slice(0, 3).map((file, index) => ({ repository: file.repository, path: file.path, why: index === 0 ? 'onde a regra mora' : 'chama a regra' }));
          return { answer: JSON.stringify({ files, risk: input.files.some((file) => /sql|migration|Juros/i.test(file.path)) ? 'Mexe no cálculo usado em outros relatórios.' : null }), credits: 0.3, model: input.model };
        }
        if (input.kind === 'meeting-cards') {
          // A reunião de mentira combinou duas coisas.
          return {
            answer: JSON.stringify({
              items: [
                { title: 'Exportar extrato em PDF', summary: 'A Marina pediu para o cliente baixar o extrato do mês em PDF, com o logo.', requester: 'Marina Duarte', due: null, quote: 'Dá para o cliente baixar o extrato em PDF?' },
                { title: 'Aviso de boleto vencendo', summary: 'Mandar um aviso por e-mail três dias antes do boleto vencer.', requester: 'Marina Duarte', due: null, quote: 'Seria bom avisar antes de vencer.' },
              ],
            }),
            credits: 0.4,
            model: input.model,
          };
        }
        if (input.kind === 'spoken-cards') {
          // A IA de mentira tira o começo da fala ("registra uma atividade...") e, com "e outra"/"e outro", faz mais de um card.
          const known = input.known;
          const parts = known ? [known.title] : input.said.split(/\s+e\s+(?:outr[oa]|mais um[a]?)\s+(?:(?:card|atividade|tarefa)\s+)?(?:de|para|pra)?\s*/i).filter(Boolean);
          const story = input.types.find((type) => /user story|product backlog item|requirement/i.test(type)) ?? null;
          const bug = input.types.find((type) => /^bug$/i.test(type)) ?? null;
          const sprint = input.board?.iterations.find((each) => each.when === 'current');
          const facts = known?.facts ?? [];
          const commits = Number(/Commits feitos durante a sessão: (\d+)/.exec(facts.join('\n'))?.[1] ?? 0);
          const tested = facts.includes('Testes mexidos: sim');
          // A régua do andamento: commits sem teste ~60%, com teste ~80%.
          const progress = commits > 0 ? (tested ? 80 : 60) : known ? 30 : 0;
          const addDays = (days: number): string => new Date(Date.parse(`${input.today}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
          // Onde fica: o card de cima do nível certo que divide palavras com o título; sem nenhum, uma Feature nova num Épico.
          const words = (text: string): string[] => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length >= 4);
          const fitFor = (type: string | null, title: string) => {
            const best = parentsThatFit(type ?? 'User Story', title, input.parents)[0];
            // Plural e singular contam como a mesma palavra ("extrato" e "Extratos").
            const same = (a: string, b: string): boolean => a === b || a.replace(/s$/, '') === b.replace(/s$/, '');
            return best && words(best.title).some((word) => words(title).some((other) => same(word, other))) ? best : undefined;
          };
          const cards: Array<Record<string, unknown>> = [];
          for (const part of parts.slice(0, 6)) {
            // A IA de mentira limpa o título: sem barra, ponto e caminho de arquivo.
            const title = titleFromSpeech(part.replace(/[\\/]+/g, ' ').replace(/\s*[.:;]+\s*$/, ''));
            const broken = /erro|bug|quebr|n[aã]o funciona/i.test(part);
            // O nível pelo tamanho (17/12): projeto grande demais é Iniciativa; projeto grande, Épico.
            const initiative = /grande demais|iniciativa/i.test(part) ? (input.types.find((each) => /initiative|iniciativa/i.test(each)) ?? null) : null;
            const epicType = !initiative && /projeto grande|[ée]pico/i.test(part) ? (input.types.find((each) => /^epic$/i.test(each)) ?? null) : null;
            const type = initiative ?? epicType ?? (broken ? bug : story);
            const tag = input.board?.tags.find((each) => part.toLowerCase().includes(each.toLowerCase())) ?? input.board?.tags[0];
            const fit = fitFor(type, title) ?? (!known ? input.parents.find((parent) => /feature/i.test(parent.type) && /aprova/i.test(part)) : undefined);
            // RTB (correção, coisa temporária) sem Feature do assunto: Feature nova "RTB: ..." dentro do Épico de RTB.
            const rtbEpic = !fit && !initiative && !epicType && isRtbWork(part) ? rtbEpicFor(title, input.parents) : undefined;
            const epic = rtbEpic ?? (known && !fit && !initiative && !epicType ? input.parents.find((parent) => cardLevel(parent.type) === 3) : undefined);
            const feature = input.types.find((each) => /^feature$/i.test(each)) ?? null;
            const featureAt = cards.length;
            if (epic && feature) {
              cards.push({
                title: rtbEpic ? `RTB: ${title.charAt(0).toLowerCase()}${title.slice(1)}` : `${title.split(' ').slice(0, 3).join(' ')}: melhorias`,
                summary: rtbEpic ? `Junta a correção de ${title.toLowerCase()}: desenvolvimento, validação e homologação.` : `Agrupa o trabalho de ${title.toLowerCase()}.`,
                acceptance: [],
                type: feature,
                parent: null,
                parentCard: epic.id,
                asked: '',
                done: '',
                next: '',
                progress: 0,
                tags: tag ? [tag] : [],
                iteration: null,
                start: null,
                target: null,
                effort: null,
                hours: null,
                proposed: true,
              });
            }
            // Como alguém faria sem IA, com folga, em número par.
            const hours = known ? 8 + commits * 2 + (tested ? 0 : 4) : broken ? 8 : 12;
            cards.push({
              title,
              summary: broken ? `Corrigir ${title.toLowerCase()}, que hoje atrapalha quem usa.` : `Entregar ${title.toLowerCase()} para quem usa o sistema.`,
              acceptance: broken ? ['O problema não acontece mais', 'Um teste cobre o caso', 'Quem pediu confirma que resolveu'] : [`${title} funcionando de ponta a ponta`, 'Testes do que mudou passando', 'Quem pediu confere em homologação'],
              type,
              parent: epic && feature ? featureAt + 1 : null,
              parentCard: fit?.id ?? null,
              asked: known ? `Pedido feito no VS Code: ${title.toLowerCase()}.` : `Pedido por voz: ${title.toLowerCase()}.`,
              done: commits > 0 ? `A mudança está no código, em ${commits} commits na branch${tested ? ', com testes' : ''}.` : '',
              next: commits > 0 ? (tested ? 'Falta abrir o PR e a revisão.' : 'Faltam os testes e o PR.') : 'Começar pelo entendimento do que muda.',
              progress,
              tags: tag ? [tag] : [],
              iteration: sprint?.path ?? null,
              start: input.today,
              target: sprint?.finish ?? addDays(5),
              effort: input.board?.effort ? (broken ? 2 : input.board.effort.typical) : null,
              hours,
              proposed: false,
              // O que faltou no pedido: uma pergunta com respostas prontas, e as tarefas de dentro quando o projeto tem Task.
              priority: broken ? 1 : 2,
              requester: input.requester ?? null,
              due: input.due ?? null,
              tasks: input.taskType
                ? [
                    { title: `Fazer ${title.toLowerCase()}`, hours: broken ? 6 : 8, kind: 'dev', note: null },
                    { title: 'Testes do que mudou', hours: 4, kind: 'test', note: null },
                  ]
                : [],
              questions: known ? [] : [{ text: broken ? 'Acontece com todos os clientes ou só com alguns?' : 'Precisa estar pronto para quando?', options: broken ? ['Todos', 'Só alguns', 'Não sei'] : ['Esta semana', 'Próxima sprint', 'Sem pressa'] }],
            });
            // A correção de RTB segue o padrão do time: depois do desenvolvimento, a validação e a homologação, na mesma Feature.
            if (rtbEpic && feature && !known && cards.length < 6) {
              cards.push({
                title: `Validar e homologar: ${title.charAt(0).toLowerCase()}${title.slice(1)}`,
                summary: 'Conferir a correção em homologação com quem pediu.',
                acceptance: ['Quem pediu confere em homologação', 'O caso que quebrava passa'],
                type: story ?? type,
                parent: featureAt + 1,
                parentCard: null,
                asked: '',
                done: '',
                next: '',
                progress: 0,
                tags: tag ? [tag] : [],
                iteration: sprint?.path ?? null,
                start: null,
                target: null,
                effort: null,
                hours: 4,
                proposed: false,
                priority: 1,
                requester: input.requester ?? null,
                due: input.due ?? null,
                tasks: [],
                questions: [],
              });
            }
          }
          return {
            answer: JSON.stringify({ cards }),
            credits: 0.2,
            model: input.model,
          };
        }
        if (input.kind === 'slice-card') {
          // A IA de mentira faz uma parte por critério, com a primeira antes das outras.
          const sentences = input.task.summary.split(/(?<=[.!?])\s+/).filter((line) => line.trim().length > 8);
          const criteria =
            input.task.acceptance.length >= 2
              ? input.task.acceptance
              : sentences.length >= 2
                ? sentences
                : [`${input.task.title}: o básico funcionando.`, `${input.task.title}: regras e validações.`, `${input.task.title}: avisos e relatórios.`];
          return {
            answer: JSON.stringify({
              why: 'Cada parte entrega um pedaço que quem usa já percebe; só a primeira segura as outras.',
              slices: criteria.slice(0, 6).map((line, index) => ({
                title: line.replace(/\.$/, ''),
                summary: `Entrega: ${line.replace(/\.$/, '').toLowerCase()}.`,
                acceptance: [line],
                after: index === 0 ? [] : [1],
                size: index === 0 ? 'M' : 'P',
              })),
            }),
            credits: 0.4,
            model: input.model,
          };
        }
        if (input.kind === 'week-plan') {
          return {
            answer: JSON.stringify({
              summary: 'Os bugs de boleto ficam com quem já está mexendo nos juros; o resto pode andar junto.',
              cards: input.cards.map((card) => ({ card: card.id, person: card.person ?? null, why: card.person ? `${card.person} já está mexendo nessa parte.` : 'Ninguém mexeu nessa parte; fica para quem tiver vaga.' })),
            }),
            credits: 0.3,
            model: input.model,
          };
        }
        if (input.kind === 'first-day') {
          const first = input.candidates[0];
          return {
            answer: JSON.stringify({
              welcome: `Bem-vinda ao time do ${input.system}! Hoje é dia de rodar o sistema, conhecer quem sabe de cada parte e fazer uma entrega pequena.`,
              steps: [
                `Clone ${input.facts.repositories[0] ?? 'o repositório'} e rode o sistema na sua máquina.`,
                'Leia as regras e as armadilhas abaixo antes de mexer.',
                ...(input.facts.people[0] ? [`Converse 15 minutos com ${input.facts.people[0].name}, que mais mexeu em ${input.facts.people[0].areas[0] ?? 'o código'}.`] : []),
                first ? `Pegue o card #${first.id} (${first.title}) e abra o pull request ainda hoje.` : 'Peça ao time um card pequeno para começar.',
              ],
              firstTask: first?.id ?? null,
              firstTaskWhy: first ? 'É uma mudança pequena, de um lugar só, e ninguém está nela.' : '',
            }),
            credits: 0.3,
            model: input.model,
          };
        }
        if (input.kind === 'estimate') {
          // A IA de mentira fica com as candidatas do mesmo tipo da tarefa, quando há; senão, com as três primeiras.
          const same = input.candidates.filter((each) => input.task.type && each.type === input.task.type);
          const chosen = (same.length >= 2 ? same : input.candidates).slice(0, 3);
          return {
            answer: JSON.stringify({
              similar: chosen.map((each) => each.id),
              note: 'As parecidas mexeram no mesmo cálculo do boleto; esta pode demorar mais se o card pedir mudança no banco.',
            }),
            credits: 0.3,
            model: input.model,
          };
        }
        if (input.kind === 'demo-script') {
          // A IA de mentira põe o que é novo primeiro e o que está em homologação no fim.
          const ordered = [...input.items].sort((a, b) => Number(a.where === 'hml') - Number(b.where === 'hml') || Number(/bug/i.test(a.type ?? '')) - Number(/bug/i.test(b.type ?? '')));
          const people = [...new Set(input.items.flatMap((item) => (item.who ? [item.who] : [])))];
          return {
            answer: JSON.stringify({
              opening: `Nesta sprint entregamos ${input.items.length === 1 ? '1 item' : `${input.items.length} itens`}${people.length > 0 ? `, pedidos por ${people.join(', ')}` : ''}. Vou mostrar na ordem em que quem usa vai sentir a diferença.`,
              steps: ordered.map((item) => ({
                id: item.id,
                show: item.acceptance[0] ? `Abra a tela e mostre: ${item.acceptance[0].replace(/\.$/, '').toLowerCase()}.` : `Mostre ${item.title.toLowerCase()} funcionando.`,
                why: item.who ? `${item.who} pediu isso para não precisar contornar o problema na mão.` : 'Tira um passo manual do dia a dia.',
              })),
              closing: 'Fico à disposição para dúvidas; na próxima sprint seguimos com o que ficou em homologação.',
            }),
            credits: 0.4,
            model: input.model,
          };
        }
        if (input.kind === 'wiki-page') {
          const line = `- ${input.task.cardId !== undefined ? `#${input.task.cardId} ` : ''}${input.task.title}`;
          const base = input.page.trim() || `# ${input.system}\n\nO ${input.system} reúne as telas e as regras do time.`;
          const rule = input.task.acceptance[0] ? `\n\n## Regras\n\n- ${input.task.acceptance[0]}` : '';
          const withRule = base.includes('## Regras') && input.task.acceptance[0] ? base.replace('## Regras\n', `## Regras\n\n- ${input.task.acceptance[0]}`) : `${base}${rule}`;
          const page = withRule.includes('## O que mudou') ? withRule.replace('## O que mudou\n', `## O que mudou\n\n${line}`) : `${withRule}\n\n## O que mudou\n\n${line}`;
          return {
            answer: JSON.stringify({ page, changes: [`Acrescenta a regra nova: ${input.task.acceptance[0] ?? input.task.title}.`, `Registra a entrega em "O que mudou".`] }),
            credits: 0.5,
            model: input.model,
          };
        }
        if (input.kind === 'pin-query') {
          // A IA de mentira entende "o que está ruim" como os erros em produção e "o que mudou" como as Subidas.
          const said = input.question.toLowerCase();
          const source = /ruim|quebr|caiu/.test(said) ? 'incidents' : /mudou|subiu|foi pro ar/.test(said) ? 'releases' : null;
          return {
            answer: JSON.stringify({ source, system: input.systems.find((name) => said.includes(name.toLowerCase())) ?? null, olderThanDays: null, withinDays: source === 'releases' ? 7 : null, stages: [], failedOnly: false, text: null }),
            credits: 0.1,
            model: input.model,
          };
        }
        if (input.kind === 'retro') {
          return {
            answer: JSON.stringify({
              questions: [
                `Olhando "${input.facts[0] ?? ''}": o que fez a diferença nesta sprint?`,
                'A revisão está segurando o trabalho: dá para combinar um horário fixo para revisar?',
                'Qual teste teria pego os bugs que voltaram?',
              ],
            }),
            credits: 0.2,
            model: input.model,
          };
        }
        if (input.kind === 'postmortem') {
          return {
            answer: JSON.stringify({
              summary: `O alarme ${input.alarm} disparou logo depois da última Subida e os boletos pararam de abrir por cerca de 40 minutos. A reversão da Subida resolveu.`,
              impact: 'Clientes não conseguiram abrir a segunda via do boleto durante o incidente.',
              cause: 'Provavelmente o commit que mudou o cálculo dos juros: ele não tratava boletos sem data de vencimento.',
              lessons: ['O alarme avisou em poucos minutos.', 'A homologação não tinha boleto sem vencimento para testar.'],
              actions: [
                { title: 'Criar teste para boleto sem data de vencimento', why: 'o caso passou pela homologação' },
                { title: 'Incluir boletos sem vencimento na massa de homologação', why: 'testar como em produção' },
                { title: 'Documentar o passo a passo da reversão na wiki', why: 'ganhar tempo no próximo' },
              ],
            }),
            credits: 0.5,
            model: input.model,
          };
        }
        if (input.kind === 'split-pr') {
          // A IA de mentira separa banco, regra e testes.
          const all = input.files.map((file) => file.path);
          const db = all.filter((file) => /\.sql$|migrat/i.test(file));
          const tests = all.filter((file) => /test/i.test(file));
          const code = all.filter((file) => !db.includes(file) && !tests.includes(file));
          return {
            answer: JSON.stringify({
              parts: [
                ...(db.length > 0 ? [{ title: 'A tabela nova dos juros diários', files: db, why: 'Sobe primeiro: as outras partes dependem dela e ela não muda nada sozinha.' }] : []),
                { title: 'O cálculo dos juros com a taxa do dia', files: [...code, ...tests.filter((file) => /juros/i.test(file))], why: 'A regra e o teste dela juntos: dá para revisar em uma sentada.' },
                ...(tests.some((file) => !/juros/i.test(file)) ? [{ title: 'Os demais testes', files: tests.filter((file) => !/juros/i.test(file)), why: 'Por último, quando a regra já estiver em dev.' }] : []),
              ],
            }),
            credits: 0.3,
            model: input.model,
          };
        }
        if (input.kind === 'command') {
          // A IA de mentira: acha um card da lista no texto e entende "homolog", "produção" e "foco".
          const said = input.text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
          const card = input.cards.find((each) => said.includes(String(each.card)) || said.includes(each.title.toLowerCase().slice(0, 12)));
          const hour = /(\d{1,2})\s*(?:h|horas)\b/.exec(said);
          const answer = { kind: 'none', cards: [] as number[], environment: null as string | null, pipeline: null, day: null, time: null as string | null, minutes: null as number | null, text: null };
          if (/\bconcentr|\bfoco\b/.test(said)) Object.assign(answer, { kind: 'focus', minutes: 45 });
          else if (card && /homolog/.test(said)) Object.assign(answer, { kind: 'promote', cards: [card.card], environment: 'hml' });
          else if (card && /producao|prod\b|subir|sobe/.test(said)) Object.assign(answer, { kind: 'release', cards: [card.card], environment: 'prod', time: hour ? `${hour[1]!.padStart(2, '0')}:00` : null });
          else if (card) Object.assign(answer, { kind: 'open', cards: [card.card] });
          return { answer: JSON.stringify(answer), credits: 0.05, model: input.model };
        }
        if (input.kind === 'spec') {
          // A IA de mentira escreve a folha pelo card: o título vira o que muda, os critérios viram o pronto.
          const files = [...input.findings, ...input.where].flatMap((each) => (each.path ? [`${each.repository ? `${each.repository}:` : ''}${each.path}`] : []));
          return {
            answer: JSON.stringify({
              changes: [`${input.task.title}.`, ...(input.asked ? [`Ajuste pedido: ${input.asked}`] : [])],
              keeps: ['O contrato da API e as telas de quem usa.', 'As tabelas do banco (nenhuma coluna nova).'],
              done: input.task.acceptance.length > 0 ? input.task.acceptance.slice(0, 5) : [`${input.task.title} funciona como o card pede.`, 'Os testes que já existem continuam passando.'],
              files: files.length > 0 ? files.slice(0, 6) : ['portal-api:src/Boletos/Juros.cs', 'portal-api:tests/Boletos/JurosTests.cs'],
              steps: ['Ler como o código faz hoje.', 'Mudar a regra no lugar certo.', 'Criar o teste que prova a regra nova.', 'Conferir os testes vizinhos.'],
            }),
            credits: 0.2,
            model: input.model,
          };
        }
        if (input.kind === 'dev-check') {
          const up = input.pages.some((page) => page.status > 0 && page.status < 400);
          const criteria = input.task.acceptance.length > 0 ? input.task.acceptance : [input.task.title];
          return {
            answer: JSON.stringify({
              verdict: up ? 'pass' : 'fail',
              summary: up ? 'A dev abriu e a tela mostra o que o card pede.' : 'A dev não abriu.',
              checks: criteria.slice(0, 4).map((line) => ({ text: up ? `Visto na dev: ${line.slice(0, 80)}` : `Não deu para ver: ${line.slice(0, 80)}`, ok: up })),
            }),
            credits: 0.2,
            model: input.model,
          };
        }
        if (input.kind === 'premortem') {
          const service = input.services[0] ?? null;
          const db = input.files.some((file) => /\.sql$|migrat/i.test(file.path));
          const hot = [...input.files].sort((a, b) => b.fixes - a.fixes)[0];
          return {
            answer: JSON.stringify({
              risks: [
                { title: hot && hot.fixes > 0 ? `Bug volta em ${hot.path.split('/').pop()}` : 'Timeout em cadeia', likelihood: 'high', how: service ? `Erros de ${service} no Datadog acima de 20 por hora.` : 'Erros nos logs acima de 20 por hora.', plan: 'Voltar a Subida pelo "Reverter" e abrir a sala de guerra.', signal: { kind: 'errors', service, above: 20, minutes: null } },
                db
                  ? { title: 'Script de banco lento', likelihood: 'medium', how: 'A Subida passa de 15 minutos sem ficar no ar.', plan: 'Rodar o script de volta e subir de novo fora do horário.', signal: { kind: 'slow', service: null, above: null, minutes: 15 } }
                  : { title: 'Pipeline de produção falha', likelihood: 'medium', how: 'A pipeline de produção fica vermelha.', plan: 'Ler o log com "Explica pra mim" e corrigir antes de tentar de novo.', signal: { kind: 'pipeline', service: null, above: null, minutes: null } },
                { title: 'Variável faltando em produção', likelihood: 'low', how: service ? `Monitor de ${service} em alerta logo depois de subir.` : 'A pipeline de produção falha no passo de configuração.', plan: 'Conferir as variáveis do ambiente e subir de novo.', signal: service ? { kind: 'monitor', service, above: null, minutes: null } : { kind: 'pipeline', service: null, above: null, minutes: null } },
              ],
            }),
            credits: 0.2,
            model: input.model,
          };
        }
        if (input.kind === 'runbook') {
          // A IA de mentira: mantém a ordem das regras e diz o porquê de cada passo.
          return {
            answer: JSON.stringify({
              steps: input.steps.map((step) => ({
                id: step.id,
                minutes: step.minutes,
                withPrevious: false,
                why: step.kind === 'db' ? 'A coluna nova precisa existir antes do código.' : step.kind === 'deploy' ? `${step.repository ?? 'Este'} serve quem vem depois.` : step.kind === 'check' ? 'Só fecha vendo produção bem.' : step.kind === 'manual' ? 'A infraestrutura fica pronta antes do código.' : 'Quem usa fica sabendo antes.',
              })),
            }),
            credits: 0.1,
            model: input.model,
          };
        }
        if (input.kind === 'chat') {
          // A IA de mentira: responde com o primeiro fato que não é a tela, e mostra os que têm cartão.
          const useful = input.facts.filter((fact) => fact.id !== 'screen');
          const first = useful[0] ?? input.facts[0];
          return {
            answer: JSON.stringify({
              answer: first ? `Pelo que o app sabe: ${first.text.replace(/\s+/g, ' ').slice(0, 280)}` : 'Não achei isso no app. Tente com o número do card.',
              sources: useful.slice(0, 3).map((fact) => fact.id),
              show: useful.filter((fact) => /^(task|release|pipeline|incident|card):/.test(fact.id)).slice(0, 2).map((fact) => fact.id),
            }),
            credits: 0.1,
            model: input.model,
          };
        }
        if (input.kind === 'history') {
          const facts = input.facts.slice(0, 3);
          return {
            answer: JSON.stringify({
              answer: facts.length === 0 ? 'Não achei isso no histórico. Tente o número do card ou um dia.' : `Pelo histórico: ${facts[0]!.text.replace(/\.$/, '')} (${facts[0]!.at.slice(8, 10)}/${facts[0]!.at.slice(5, 7)}).`,
              sources: facts.map((fact) => fact.id),
            }),
            credits: 0.2,
            model: input.model,
          };
        }
        if (input.kind === 'db-revert') {
          const created = [...input.script.matchAll(/create\s+(table|index|view)\s+(?:if\s+not\s+exists\s+)?([\w.\[\]"]+)/gi)].map((match) => `DROP ${match[1]!.toUpperCase()} IF EXISTS ${match[2]};`);
          const added = [...input.script.matchAll(/alter\s+table\s+([\w.\[\]"]+)\s+add\s+(?:column\s+)?([\w\[\]"]+)/gi)].map((match) => `ALTER TABLE ${match[1]} DROP COLUMN ${match[2]};`);
          const lines = [...added, ...created].reverse();
          return {
            answer: JSON.stringify({ script: lines.length > 0 ? lines.join('\n') : '-- Nada a desfazer automaticamente: confira o script original.', note: /update|delete/i.test(input.script) ? 'Dados alterados por UPDATE ou DELETE não voltam com este script: faça um backup antes.' : null }),
            credits: 0.2,
            model: input.model,
          };
        }
        if (input.kind === 'card-pilot') {
          // O exemplo: como a IA leria, pelas palavras da mensagem.
          const said = input.message.text.toLowerCase();
          if (input.purpose === 'reply') {
            const bad = /(n[ãa]o (funciona|est[áa]|aparece)|erro|problema|ainda)/.test(said);
            const good = /(ok|certo|funcionou|perfeito|show|👍|valeu)/.test(said);
            return { answer: JSON.stringify({ fits: true, verdict: bad ? 'not-ok' : good ? 'ok' : 'unclear', why: bad ? `${input.message.from} disse que ainda não está certo.` : `${input.message.from} confirmou que ficou certo.`, acceptance: [], plan: [] }), credits: 0.1, model: input.model };
          }
          if (input.purpose === 'homolog-fix') {
            const file = input.files?.[0];
            return {
              answer: JSON.stringify({
                fits: true,
                verdict: 'not-ok',
                why: `Quem testou disse: "${input.message.text.slice(0, 140)}". O caso não ficou como o critério pede.`,
                acceptance: [],
                plan: ['Reproduzir o caso que quem testou contou', file ? `Ajustar a regra em ${file.split('/').pop()}` : 'Ajustar a regra do caso que falhou', 'Escrever o teste do caso e rodar os outros', 'Pedir a homologação de novo'],
              }),
              credits: 0.2,
              model: input.model,
            };
          }
          const extra = said.match(/(?:tamb[ée]m|e ainda|precisa(?: de)?|faltou)\s+([^.!?\n]{6,80})/);
          return { answer: JSON.stringify({ fits: true, verdict: 'unclear', why: 'Quem pediu acrescentou algo ao pedido.', acceptance: extra ? [extra[1]!.trim().replace(/^./, (c) => c.toUpperCase())] : [], plan: [] }), credits: 0.1, model: input.model };
        }
        if (input.kind === 'today-plan') {
          // O exemplo: primeiro o que tem sessão no VS Code, depois o urgente, como a IA faria.
          const ordered = [...input.candidates].sort((a, b) => b.sessions.length - a.sessions.length || Number(b.urgent) - Number(a.urgent));
          const picks = ordered.slice(0, 3).map((candidate) => ({
            id: candidate.id,
            why: candidate.sessions[0]
              ? `Continuar de onde a sessão "${candidate.sessions[0].title}" parou e entregar hoje.`
              : candidate.urgent
                ? 'Urgente: resolver hoje antes do resto.'
                : 'Já está andando: dar o próximo passo e deixar pronta para revisão.',
          }));
          return { answer: JSON.stringify({ headline: `Hoje: ${ordered[0]?.title.replace(/^#\d+\s*/, '') ?? 'o que está em andamento'} primeiro.`, picks, minimal: picks[0]?.id ?? null }), credits: 0.1, model: input.model };
        }
        if (input.kind === 'next-step') {
          const step = input.done
            ? 'Rodar os testes do limite por horário e conferir o caso das 22h'
            : input.files.length > 0
              ? `Abrir ${input.files[0]!.split('/').pop()} e terminar o que falta do primeiro critério`
              : `Ler o card e escrever o primeiro teste de "${input.task.acceptance[0] ?? input.task.title}"`;
          return { answer: JSON.stringify({ step, note: input.files.length > 0 ? `Mexi em ${input.files.length === 1 ? '1 arquivo' : `${input.files.length} arquivos`}; falta testar.` : null }), credits: 0.1, model: input.model };
        }
        if (input.kind === 'stopped-note') {
          return { answer: JSON.stringify({ note: `Mexi em ${input.files.length === 1 ? '1 arquivo' : `${input.files.length} arquivos`}: o cálculo dos juros já usa a taxa do dia. Falta o teste da segunda via.` }), credits: 0.2, model: input.model };
        }
        if (input.kind === 'handoff') {
          const stopped = input.facts.find((fact) => fact.startsWith('Onde parei'));
          return {
            answer: JSON.stringify({
              lines: [
                `O que é: ${input.task.title.toLowerCase()}.`,
                stopped ? stopped.replace(/^Onde parei:\s*/, 'Onde está: ') : 'Ainda não comecei a mexer no código.',
                ...input.facts.filter((fact) => fact !== stopped).slice(0, 4),
                `Qualquer dúvida, ${input.to.split(/[ @.]/)[0] || 'me'} pode me chamar no Teams.`,
              ],
            }),
            credits: 0.3,
            model: input.model,
          };
        }
        return { answer: JSON.stringify({ subject: 'Usa a taxa do dia no cálculo dos juros', body: null }), credits: 0.1, model: input.model };
      },

      async writeReleaseNotes(input, signal) {
        await abortable(delay * 0.5, signal);
        if (options.fail?.ai) throw new ConnectError(options.fail.ai, 'pretend failure');
        return {
          answer: JSON.stringify({
            headline: input.tasks.length === 1 ? 'Uma correção que quem usa vai notar.' : `${input.tasks.length} melhorias para quem usa o sistema.`,
            items: input.tasks.map((task) => ({ card: task.cardId, text: `${task.title}: agora funciona como o combinado.` })),
            attention: [],
            technical: {
              summary: `${input.tasks.length === 1 ? '1 tarefa' : `${input.tasks.length} tarefas`} em ${[...new Set(input.tasks.flatMap((task) => task.repositories ?? []))].join(', ') || 'produção'}.`,
              items: input.tasks.map((task) => ({ card: task.cardId, text: `${task.kind ? `${task.kind}: ` : ''}${task.title}, em ${task.commits.length} commit(s).` })),
              deploy: ['Acompanhe os alarmes de produção na primeira hora.'],
            },
          }),
          credits: 0.2,
          model: input.model,
        };
      },
      async prevalidate(input, progress, signal) {
        for (const repository of input.repositories) {
          for (const place of ['', '/src', '/tests']) {
            progress(`Lendo ${repository.name}${place}…`);
            await abortable(delay * 0.5, signal);
          }
        }
        progress('Escrevendo o que encontrou…');
        await abortable(delay * 0.6, signal);
        const answer = pretendAnswer(input);
        // Um modelo mais forte (o do "Comparar") lê um pouco mais e custa mais.
        return /opus|astra|gpt-6\.3/i.test(input.model) ? { ...answer, credits: answer.credits * 4, findings: [...answer.findings, { section: 'risks' as const, text: 'Falta um teste para o desconto no fim do mês: criar antes de mudar.' }] } : answer;
      },
      async judge(input, model, signal) {
        await abortable(delay * 0.3, signal);
        const score = Math.min(9.6, 6 + input.answer.split('\n').length * 0.3);
        return { score: Math.round(score * 10) / 10, why: score >= 8 ? 'Cumpre o principal e propõe o teste.' : 'Diz onde mexer, mas não fala do teste.', credits: 0.1, model };
      },
      async reproduce(input, progress, signal) {
        if (options.fail?.ai) throw new ConnectError(options.fail.ai, 'pretend failure');
        const first = input.repositories[0]?.name;
        for (const place of ['/src', '/src/Pedidos']) {
          progress(`Lendo ${first ?? 'o código'}${place}…`);
          await abortable(delay * 0.5, signal);
        }
        return {
          verdict: 'reproduced',
          explanation: `Segui "${input.task.title}" pelo código: o valor é conferido antes de considerar o desconto, então o caso do pedido cai no erro.`,
          steps: ['Entre no portal com um usuário de teste.', 'Abra um pedido com desconto.', 'Confirme o pagamento e veja a mensagem de erro.'],
          where: first ? [{ repository: first, path: 'src/Pedidos/Validacao.cs', line: 42, text: 'A conferência do valor ignora o desconto.' }] : [],
          credits: 1.8,
          model: input.model,
        };
      },
      async studyRepository(input, progress, signal) {
        if (options.fail?.ai) throw new ConnectError(options.fail.ai, 'pretend failure');
        progress(`Lendo ${input.repository.name}…`);
        await abortable(delay, signal);
        const name = input.repository.name;
        return {
          ideas: [
            { kind: 'where', text: `No ${name}, as regras de negócio ficam na pasta src/Dominio, separadas das telas e da API.`, repository: name, path: 'src/Dominio' },
            { kind: 'careful', text: `No ${name}, os valores em dinheiro são guardados em centavos (inteiros): nunca use número com vírgula para eles.`, repository: name },
          ],
          credits: 0.5,
          model: 'auto',
        };
      },
      async writeAcceptanceTests(input, progress, signal) {
        if (options.fail?.ai) throw new ConnectError(options.fail.ai, 'pretend failure');
        const first = input.repositories[0]?.name ?? 'portal-api';
        for (const place of ['/tests', '/src']) {
          progress(`Lendo ${first}${place}…`);
          await abortable(delay * 0.5, signal);
        }
        const criteria = input.task.acceptance.length > 0 ? input.task.acceptance : [input.task.title];
        const scenarios = criteria.map((criterion) => ({
          criterion,
          given: 'um cliente com o PIX liberado no portal',
          when: 'ele faz um PIX pelo portal',
          then: criterion.replace(/\.$/, ''),
        }));
        const content = [
          'using Xunit;',
          '',
          'namespace Boletos.Tests;',
          '',
          '// Testes dos critérios de aceite: ainda falham até o código ficar pronto.',
          'public class CriteriosDeAceiteTests',
          '{',
          ...scenarios.flatMap((scenario, index) => [
            '    [Fact]',
            `    public void Criterio${index + 1}()`,
            '    {',
            `        // Dado que ${scenario.given}; quando ${scenario.when}; então ${scenario.then}.`,
            '        var boleto = BoletoDeExemplo.VencidoHa(dias: 3, valor: 100.00m);',
            '        var segundaVia = new SegundaVia(boleto).GerarHoje();',
            '        Assert.Equal(100.30m, segundaVia.Valor);',
            '    }',
            '',
          ]),
          '}',
        ].join('\n');
        return {
          framework: 'xunit',
          scenarios,
          files: [{ repository: first, path: 'tests/Boletos/CriteriosDeAceiteTests.cs', content: `${content}\n` }],
          credits: 1.2,
          model: input.model,
        };
      },
      async writeTestPlan(input, progress, signal) {
        if (options.fail?.ai) throw new ConnectError(options.fail.ai, 'pretend failure');
        const first = input.repositories[0]?.name;
        for (const place of ['/src', '/src/Telas', '/src/Pedidos']) {
          progress(`Lendo ${first ?? 'o código'}${place}…`);
          await abortable(delay * 0.5, signal);
        }
        return {
          intro: `Agora um pedido com cupom de desconto pode ser pago normalmente. Este roteiro confere "${input.task.title}" e o que fica perto dele.`,
          before: ['Um usuário de teste com acesso ao Portal do cliente.', 'Um cupom de desconto válido (por exemplo, BEMVINDO10).'],
          cases: [
            {
              title: 'Pagar um pedido com cupom de desconto',
              kind: 'main',
              data: 'Cupom BEMVINDO10, pedido de R$ 120,00',
              steps: ['Entre no Portal do cliente com o usuário de teste.', 'Clique em Novo pedido e escolha um produto de R$ 120,00.', 'No campo Cupom, digite BEMVINDO10 e clique em Aplicar.', 'Clique em Pagar.'],
              expected: 'Aparece a mensagem "Pagamento confirmado" e o pedido fica com o valor de R$ 108,00.',
            },
            {
              title: 'Desconto que deixa o pedido abaixo do valor mínimo',
              kind: 'variation',
              data: 'Cupom BEMVINDO10, pedido de R$ 50,00',
              steps: ['Abra um pedido de R$ 50,00.', 'Aplique o cupom BEMVINDO10.', 'Clique em Pagar.'],
              expected: 'Aparece o aviso "O valor mínimo do pedido é R$ 50,00" e o pagamento não é feito.',
            },
            {
              title: 'Pagar um pedido sem cupom',
              kind: 'regression',
              steps: ['Abra um pedido de R$ 120,00 sem usar cupom.', 'Clique em Pagar.'],
              expected: 'Aparece "Pagamento confirmado" e o valor continua R$ 120,00.',
            },
          ],
          credits: 1.6,
          model: input.model,
        };
      },
      async analyzeData(input, progress, signal) {
        if (options.fail?.ai) throw new ConnectError(options.fail.ai, 'pretend failure');
        const first = input.databases[0]?.name ?? 'o banco';
        for (const step of [t.databases.agent.progress(first), 'Lendo as colunas de boletos…', t.databases.agent.progress(first)]) {
          progress(step);
          await abortable(delay * 0.5, signal);
        }
        return { ...pretendAnalysis(first), credits: 2.4, model: input.model === 'auto' ? 'claude-sonnet-5-5' : input.model };
      },
      async checkCloudFormation(input, progress, signal) {
        if (options.fail?.ai) throw new ConnectError(options.fail.ai, 'pretend failure');
        for (const step of [t.cloudCheck.starting, t.cloudCheck.progress['cfn_conferir_modelo']!, t.cloudCheck.progress['aws_conexao']!, t.cloudCheck.progress['cfn_rascunho_subida']!]) {
          progress(step);
          await abortable(delay * 0.5, signal);
        }
        return { ...pretendCloudCheck(new Date().toISOString(), input.region, input.stack), credits: 3.2, model: input.model === 'auto' ? 'claude-sonnet-5-5' : input.model };
      },
      async fix(input, progress, signal) {
        if (options.fail?.ai) throw new ConnectError(options.fail.ai, 'pretend failure');
        for (const repository of input.repositories) {
          progress(`Lendo ${repository.name}/src…`);
          await abortable(delay * 0.5, signal);
          progress(`Mudando ${repository.name}/src/Pedidos…`);
          await abortable(delay * 0.5, signal);
        }
        // Só o primeiro repositório "muda": os outros ficam sem pull request.
        const first = input.repositories[0];
        if (first && !options.fixChangesNothing) worktrees.set(first.path, ['src/Pedidos/Validacao.cs', 'tests/Pedidos/ValidacaoTests.cs']);
        if (input.conflicts) {
          return { summary: `Juntei as duas mudanças em ${input.conflicts.files.join(' e ')}: o cálculo novo da dev e a regra da tarefa.`, check: ['Rode os testes de boletos.'], credits: 3.1, model: input.model };
        }
        if (input.reviewComments?.length) {
          return {
            summary: 'Ajustei o que os revisores pediram.',
            check: ['Confira o teste novo.'],
            replies: input.reviewComments.map((comment, index) => ({
              key: comment.key,
              reply: index === 0 ? 'Feito: troquei pelo valor do arquivo de configuração e cobri com um teste.' : 'Mantive assim: a regra vem do card (pagamento à vista). Posso mudar se preferir.',
              changed: index === 0,
            })),
            credits: 4.2,
            model: input.model,
          };
        }
        return {
          summary: options.fixChangesNothing
            ? 'Não mudei nada: o pedido não diz qual deve ser o valor mínimo depois do desconto.'
            : 'A conferência do valor passou a considerar o desconto antes de comparar com o mínimo. Um teste cobre o pedido com desconto.',
          check: options.fixChangesNothing ? [] : ['Um pedido com desconto passa.', 'Um pedido abaixo do mínimo continua bloqueado.'],
          credits: 6.5,
          model: input.model,
        };
      },
      async reviewChanges(input, progress, signal) {
        if (options.fail?.ai) throw new ConnectError(options.fail.ai, 'pretend failure');
        for (const repository of input.repositories) {
          progress(`Lendo ${repository.name}/${repository.files[0] ?? 'src'}…`);
          await abortable(delay * 0.5, signal);
        }
        const first = input.repositories[0]?.name;
        const verdict = options.reviewVerdict ?? 'approve';
        const findings: ReviewAnswer['findings'] =
          verdict === 'blocking'
            ? [{ severity: 'blocker', repository: first, path: 'src/Pedidos/Validacao.cs', line: 41, text: 'Um desconto maior que o valor deixa o total negativo e passa pela conferência.' }]
            : verdict === 'attention'
              ? [{ severity: 'warning', repository: first, path: 'src/Pedidos/Validacao.cs', line: 41, text: 'Falta um teste para o desconto igual ao valor.' }]
              : [];
        return {
          verdict,
          summary: `A mudança faz o que "${input.task.title}" pede: a conferência do valor considera o desconto.`,
          findings,
          credits: 2.1,
          model: input.model,
        };
      },
      async signOut() {},
    },
    localAi: pretendLocalAi(delay, options.localAi),
    dependencies: pretendDependencies(delay),
    voice: pretendVoice(delay),
    calendar: {
      async signIn({ step, signal, deviceCode }) {
        if (deviceCode) step({ kind: 'device-code', code: 'GQ7H2KXM', url: 'https://microsoft.com/devicelogin' });
        // O app de verdade abre o login da Microsoft no navegador; o protótipo só finge.
        else step({ kind: 'waiting-browser', url: 'https://login.microsoftonline.com' });
        await abortable(delay * 2.5, signal);
        if (options.fail?.calendar) throw new ConnectError(options.fail.calendar, 'pretend failure');
        // Um login só para o calendário e o Teams: o Teams fica de fora quando o teste diz que ele falha.
        return { account: 'voce@empresa.com.br', method: deviceCode ? 'm365-code' : 'm365', reaches: { calendar: true, chats: !options.fail?.teams } };
      },
      async meetings({ from, to, signal }) {
        await abortable(delay * 0.5, signal);
        if (options.fail?.calendar) throw new ConnectError(options.fail.calendar, 'pretend failure');
        return sampleMeetings().filter((each) => each.end > from && each.start < to);
      },
      async transcriptOf({ signal }) {
        await abortable(delay * 0.3, signal);
        return { text: 'Marina Duarte: Dá para o cliente baixar o extrato em PDF?\nVocê: Dá sim, coloco no card.\nMarina Duarte: Seria bom avisar antes de vencer o boleto.' };
      },
      async blockTime({ start, signal }) {
        await abortable(delay * 0.5, signal);
        if (options.fail?.calendar) throw new ConnectError(options.fail.calendar, 'pretend failure');
        return { id: `foco-${start}` };
      },
      async endBlock() {},
      async signOut() {},
    },
    // O Outlook de mentira (18/12): só lido, como o de verdade.
    mail: {
      async myAddress() {
        return 'voce@empresa.com.br';
      },
      async messagesSince({ since, signal }) {
        await abortable(delay * 0.3, signal);
        if (options.fail?.mail) throw new ConnectError(options.fail.mail, 'pretend failure');
        return (options.mailMessages?.() ?? []).filter((message) => message.at > since);
      },
      async fileOf() {
        return { bytes: new TextEncoder().encode('anexo de mentira') };
      },
    },
    teams: {
      async signIn({ step, signal, deviceCode }) {
        if (deviceCode) step({ kind: 'device-code', code: 'TM4K9QPA', url: 'https://microsoft.com/devicelogin' });
        else step({ kind: 'waiting-browser', url: 'https://login.microsoftonline.com' });
        await abortable(delay * 2.5, signal);
        if (options.fail?.teams) throw new ConnectError(options.fail.teams, 'pretend failure');
        return { account: 'voce@empresa.com.br', method: deviceCode ? 'm365-code' : 'm365' };
      },
      async messagesSince({ since, signal }) {
        await abortable(delay * 0.3, signal);
        if (options.fail?.teams) throw new ConnectError(options.fail.teams, 'pretend failure');
        // As mensagens de mentira chegam uma vez, logo depois de conectar: a próxima leitura já não as traz.
        return (options.teamsMessages?.() ?? []).filter((message) => message.at > since);
      },
      async myMessagesSince({ chatId, since }) {
        return (options.myTeamsMessages?.() ?? []).filter((message) => message.chatId === chatId && message.at > since);
      },
      async groupChats() {
        await abortable(delay * 0.3);
        if (options.fail?.teams) throw new ConnectError(options.fail.teams, 'pretend failure');
        return SAMPLE_GROUP_CHATS;
      },
      async shareFile({ name }) {
        await abortable(delay * 0.5);
        if (options.fail?.teams) throw new ConnectError(options.fail.teams, 'pretend failure');
        return { itemId: `od-${name}`, name, url: `https://empresa-my.sharepoint.com/:x:/g/personal/voce/${encodeURIComponent(name)}` };
      },
      async postToChat({ chatId, html, image }) {
        await abortable(delay * 0.5);
        if (options.fail?.teams) throw new ConnectError(options.fail.teams, 'pretend failure');
        const messageId = `msg-${Date.now()}-${options.postedToTeams?.length ?? 0}`;
        options.postedToTeams?.push({ chatId, html, messageId, ...(image ? { image: true } : {}) });
        return { messageId };
      },
      async reactionsOf() {
        return [];
      },
      async readSheet() {
        return null;
      },
      async signOut() {},
    },
    ...(options.vscodeAgents ? { vscodeAgents: pretendVsCodeAgents() } : {}),
    ...(options.codeSessions ? { codeSessions: pretendCodeSessions(options.codeSessions) } : {}),
    // O Datadog de mentira: o token é só conferido; os monitores e os erros são os do exemplo.
    datadog: {
      async signIn({ signal, step, login }) {
        // O app de verdade abre o login do Datadog no navegador; o protótipo só finge.
        if (login === 'browser') step?.({ kind: 'waiting-browser', url: 'https://app.datadoghq.com/oauth2/v1/authorize' });
        await abortable(delay * (login === 'browser' ? 2.5 : 1.5), signal);
        if (options.fail?.datadog) throw new ConnectError(options.fail.datadog, 'pretend failure');
        return { account: login === 'browser' ? 'suaempresa.datadoghq.com' : 'datadoghq.com · Empresa', method: login === 'browser' ? 'datadog-oauth' : 'datadog-token', tools: 38 };
      },
      async monitors() {
        await abortable(delay * 0.3);
        if (options.fail?.datadog) throw new ConnectError(options.fail.datadog, 'pretend failure');
        return options.volume ? volumeDatadogMonitors(sampleDatadogMonitors(new Date()), new Date()) : sampleDatadogMonitors(new Date());
      },
      async errorCounts({ from }) {
        await abortable(delay * 0.2);
        // A primeira hora (a mais recente) e a anterior: a de antes começa duas horas atrás.
        const older = Date.now() - new Date(from).getTime() > 90 * 60_000;
        return { ...(older ? SAMPLE_DATADOG_ERRORS_BEFORE : SAMPLE_DATADOG_ERRORS) };
      },
      async errorLogs({ query }) {
        await abortable(delay * 0.2);
        const service = /service:(\S+)/.exec(query)?.[1] ?? '';
        const count = SAMPLE_DATADOG_ERRORS[service] ?? 0;
        return { count, samples: count > 0 ? [`ERROR ${service}: falha de exemplo nos logs do Datadog`] : [], more: false };
      },
      async signOut() {},
    },
    databases: pretendDatabaseService(delay),
  };
  return {
    ...made,
    aws: pretendAws(delay, options.fail?.bedrock, options.awsWay),
    probes: pretendProbes(delay, options.fail?.bedrock),
    ...(options.newerVersion !== undefined ? { updater: pretendUpdater(options.newerVersion, delay) } : {}),
  };
}

/** As leituras extras de "Pôr à prova", de mentira: o CloudFormation, as skills e o servidor MCP. */
function pretendProbes(delay: number, awsFails?: ConnectError['kind']): ExtraProbes {
  const aws = async (): Promise<void> => {
    await abortable(delay * 0.3);
    if (awsFails) throw new ConnectError(awsFails, 'pretend failure');
  };
  return {
    async cloudformation() {
      await aws();
      return { account: '1234••••9012', region: 'sa-east-1' };
    },
    async skills() {
      await abortable(delay * 0.1);
      return { count: 2, repositories: 1 };
    },
    async mcp() {
      await abortable(delay * 0.1);
      return { on: true, tools: 4, address: '127.0.0.1:47615' };
    },
  };
}

/**
 * A atualização de mentira: procura, acha `newer` (ou nada, com ''), baixa em
 * poucos passos e fica pronta. "Reiniciar e atualizar" não reinicia nada.
 */
function pretendUpdater(newer: string, delay: number): UpdaterService {
  const listeners = new Set<(state: AppUpdateState) => void>();
  let now: AppUpdateState = { status: 'idle' };
  const tell = (state: AppUpdateState): void => {
    now = state;
    for (const listener of listeners) listener(state);
  };
  let ready = false;
  return {
    state: () => now,
    async check({ auto }) {
      const checkedAt = new Date().toISOString();
      if (ready) return tell({ status: 'ready', version: newer, checkedAt });
      tell({ status: 'checking' });
      await abortable(delay * 0.5);
      if (!newer) return tell({ status: 'current', checkedAt });
      if (!auto) return tell({ status: 'ready', version: newer, checkedAt });
      for (const percent of [10, 45, 80]) {
        tell({ status: 'downloading', version: newer, percent, checkedAt });
        await abortable(delay * 0.3);
      }
      ready = true;
      tell({ status: 'ready', version: newer, checkedAt });
    },
    install() {
      // O protótipo não instala nada.
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/**
 * A entrada na AWS de mentira (a conexão "AWS"): o login no navegador ou o
 * perfil, e a conta de exemplo. Não é IA.
 */
function pretendAws(delay: number, fail?: ConnectError['kind'], awsWay?: () => string | undefined): AwsAccountService {
  const failing = (): void => {
    if (fail) throw new ConnectError(fail, 'pretend failure');
  };
  return {
    async signIn({ step, signal }) {
      step({ kind: 'starting' });
      if (awsWay?.() === 'navegador') {
        // O login da AWS no navegador, de mentira: um instante esperando a pessoa e o perfil "maestro" pronto.
        step({ kind: 'waiting-browser', url: 'https://us-east-1.signin.aws.amazon.com/v1/authorize' });
        await abortable(delay * 2, signal);
        failing();
        step({ kind: 'starting' });
        await abortable(delay, signal);
        return { account: '123456789012 (maestro)', method: 'aws-console', detail: 'us-east-1', awsProfile: 'maestro' };
      }
      await abortable(delay * 1.5, signal);
      failing();
      return { account: '123456789012 (empresa-dev)', method: 'aws-profile', detail: 'us-east-1' };
    },
    async test() {
      await abortable(delay);
      failing();
      return { account: '123456789012 (empresa-dev)', method: 'aws-profile', detail: 'us-east-1' };
    },
    async signOut() {},
  };
}

/** O que a voz de mentira "ouve": sempre a mesma resposta, um instante depois. */
export const PRETEND_HEARD = 'Parei na validação do valor, falta subir para homologação.';

/**
 * A voz, de mentira: não há microfone nem modelo de voz no protótipo, então,
 * seja o que for que se "disse", ela ouve a mesma resposta. O "Testar" responde
 * com os números medidos num computador de 4 núcleos.
 */
function pretendVoice(delay: number): VoiceService {
  return {
    async warm() {},
    async transcribe(_samples, signal) {
      await abortable(delay * 0.7, signal);
      return { text: PRETEND_HEARD, seconds: 2.9 };
    },
    async test(signal) {
      await abortable(delay * 1.5, signal);
      return { at: new Date().toISOString(), ok: true, loadSeconds: 0.8, answerSeconds: 2.9 };
    },
    release() {},
  };
}

/**
 * A IA local, de mentira: os modelos da busca e da voz já estão no computador,
 * e o do jardineiro chega com "Escolher arquivos". O "Testar" responde com os
 * números medidos num computador de 4 núcleos.
 */
const PRETEND_SEARCH = { name: 'Qwen3-Embedding 0.6B', bytes: 639_150_592, from: 'chosen' as const };
const PRETEND_GARDENER = { name: 'Qwen3.5 4B', bytes: 2_740_937_888, from: 'chosen' as const };
const PRETEND_VOICE = { name: 'Whisper small', bytes: 264_464_607, from: 'chosen' as const };

/** O que a IA local de mentira tem quando o protótipo abre: os modelos da busca e da voz, não o do jardineiro. */
export const PRETEND_LOCAL_AI: LocalAiState = {
  search: { model: PRETEND_SEARCH },
  gardener: { available: { name: PRETEND_GARDENER.name, bytes: PRETEND_GARDENER.bytes } },
  voice: { model: PRETEND_VOICE },
};

function pretendLocalAi(delay: number, ready: FakeServicesOptions['localAi'] = {}): LocalAiService {
  const SEARCH = PRETEND_SEARCH;
  const GARDENER = PRETEND_GARDENER;
  const VOICE = PRETEND_VOICE;
  const here = { search: ready.search ?? true, gardener: ready.gardener ?? false, voice: ready.voice ?? true };
  return {
    async status() {
      return {
        search: here.search ? { model: SEARCH } : { available: { name: SEARCH.name, bytes: SEARCH.bytes } },
        gardener: here.gardener ? { model: GARDENER } : { available: { name: GARDENER.name, bytes: GARDENER.bytes } },
        voice: here.voice ? { model: VOICE } : { available: { name: VOICE.name, bytes: VOICE.bytes } },
      };
    },
    async choose(progress, signal) {
      for (const percent of [0, 15, 35, 60, 85]) {
        progress(percent);
        await abortable(delay * 0.6, signal);
      }
      here.gardener = true;
      return { at: new Date().toISOString(), kept: [GARDENER.name], unknown: [], incomplete: [] };
    },
    async remove(purpose) {
      here[purpose] = false;
    },
    // Baixar de mentira: o andamento sobe em poucos passos e o modelo fica lá.
    async download(purpose, progress, signal) {
      for (const percent of [0, 20, 45, 70, 95]) {
        progress(percent);
        await abortable(delay * 0.6, signal);
      }
      here[purpose] = true;
    },
    // O protótipo não tem modelo para comparar pelo sentido: as notas dele são achadas pelas palavras.
    async meaning() {
      return new Map();
    },
    async index(notes) {
      return { added: here.search ? notes.length : 0, removed: 0 };
    },
    // O modelo do jardineiro, de mentira: notas com a maioria das palavras em comum dizem o mesmo;
    // com "agora" numa delas, a mais nova diz outra coisa.
    async judgePair(a, b) {
      if (!here.gardener) return null;
      const words = (text: string): Set<string> => new Set(stemsOf(text).filter((stem) => stem.length > 2));
      const left = words(a.text);
      const right = words(b.text);
      const shared = [...left].filter((word) => right.has(word)).length / Math.max(1, Math.min(left.size, right.size));
      if (shared >= 0.3 && /\bagora\b/i.test(`${a.text} ${b.text}`)) {
        return { relation: 'contradicts', why: 'Uma diz onde era; a outra diz onde ficou agora.', text: '' };
      }
      if (shared >= 0.6) return { relation: 'same', why: 'As duas dizem o mesmo, com outras palavras.', text: '' };
      return { relation: 'compatible', why: 'Falam do mesmo assunto, mas de coisas diferentes.', text: '' };
    },
    release() {},
    async test(signal) {
      await abortable(delay * 2, signal);
      const at = new Date().toISOString();
      return {
        ...(here.search ? { search: { at, ok: true, loadSeconds: 1.2, perSecond: 9 } } : {}),
        ...(here.gardener ? { gardener: { at, ok: true, loadSeconds: 2.4, perSecond: 2.6 } } : {}),
      };
    },
  };
}

/** O commit "lido" de cada repositório de mentira: o exemplo começa com todos já lidos nele. */
export const SAMPLE_HEAD = 'a1b2c3d';

/** O que o Cérebro de mentira acha no topo de cada repositório do exemplo. */
export function sampleFacts(name: string): RepoFacts {
  const web = name.endsWith('-web');
  return {
    head: SAMPLE_HEAD,
    readme: web
      ? `Telas do ${name.replace(/-web$/, '')} para o cliente e para a operação, em React.`
      : `API do ${name.replace(/-api$/, '')}: recebe os pedidos das telas e conversa com o banco e com os parceiros.`,
    stacks: web ? ['node'] : ['dotnet'],
    folders: web ? ['src', 'public', 'tests'] : ['src', 'tests', 'Reports', 'Migrations'],
    commands: web ? { test: 'npm test', build: 'npm run build', start: 'npm run dev' } : { test: 'dotnet test', build: 'dotnet build' },
    pipelines: ['azure-pipelines.yml'],
    ...(web ? {} : { docker: 'Dockerfile' }),
  };
}

/** Um card de outro time, do jeito que o Azure de mentira o devolve: o 7120 é a API de boletos que o time de Pagamentos está fazendo. */
export function otherTeamCard(id: number): AzureCard {
  const known = id === 7120;
  return {
    id,
    rev: 3,
    project: 'Pagamentos',
    area: 'Pagamentos\\Squad Boletos',
    type: 'User Story',
    title: known ? 'Expor a API de boletos registrados em homologação' : `Card ${id} do time de Pagamentos`,
    description: '',
    acceptance: '',
    state: 'Active',
    category: 'in-progress',
    url: `https://dev.azure.com/empresa/Pagamentos/_workitems/edit/${id}`,
    changedAt: new Date().toISOString(),
    assignedTo: 'Paula Ribeiro',
  };
}

/** O host de agentes do VS Code de mentira: o Copilot no card 4521 esperando para rodar os testes, e o Claude parado na branch do 4498. */
function pretendVsCodeAgents(): NonNullable<Services['vscodeAgents']> {
  const at = (minutes: number): string => new Date(Date.now() - minutes * 60_000).toISOString();
  let reading: VsCodeAgentsReading = {
    status: 'connected',
    at: at(0),
    sessions: [
      {
        uri: 'ahp-session:/copilot-4521',
        title: '#4521 limite do PIX por horário',
        agent: 'GitHub Copilot',
        state: 'waiting',
        activity: 'Escrevendo os testes do limite da noite',
        folder: 'D:\\projetos\\portal-api',
        modifiedAt: at(2),
        pending: [{ id: 'confirm-1', chat: 'ahp-chat:/copilot-4521', turnId: 'turn-3', toolCallId: 'tool-7', title: 'Rodar no terminal: npm test -- limite-noite', tool: 'Terminal', at: at(1) }],
      },
      {
        uri: 'ahp-session:/claude-4498',
        title: 'Juros da segunda via',
        agent: 'Claude',
        state: 'working',
        activity: 'Lendo boleto/segunda-via.ts',
        folder: 'D:\\projetos\\portal-api\\fix-4498-juros-segunda-via',
        modifiedAt: at(5),
        pending: [],
      },
    ],
  };
  let listener: (next: VsCodeAgentsReading | null) => void = () => undefined;
  return {
    watch(onChange) {
      listener = onChange;
      onChange(reading);
    },
    async refresh() {
      listener(reading);
    },
    async answer({ session, toolCallId }) {
      const found = reading.sessions.find((each) => each.uri === session)?.pending.some((pending) => pending.toolCallId === toolCallId);
      if (!found) return false;
      reading = { ...reading, sessions: reading.sessions.map((each) => (each.uri === session ? { ...each, state: 'working' as const, pending: [] } : each)) };
      listener(reading);
      return true;
    },
    async stop() {},
  };
}

/** As sessões do Copilot do exemplo, pelo relógio dele: hoje, ontem e dias atrás. */
/**
 * O padrão de um board de exemplo: cards do time com as tags de sempre,
 * Story Points, datas e dois campos da empresa ("Sistema" e "Value Area"); e
 * a sprint de agora (começou na segunda) e a próxima.
 */
function pretendBoardPattern(project: string, team: string, today: Date): BoardPattern {
  const day = (offset: number): string => new Date(today.getTime() + offset * 86_400_000).toISOString().slice(0, 10);
  const monday = -((today.getUTCDay() + 6) % 7);
  const area = `${project}\\${team}`;
  const titles = [
    'Limite de crédito noturno no Pix',
    'Segunda via do boleto pelo portal',
    'Estorno parcial de cartão',
    'Corrigir timeout na consulta de saldo',
    'Relatório de conciliação diária',
    'Cadastro de chave Pix aleatória',
  ];
  const tags = ['Pagamentos; Pix', 'Pagamentos; Boletos', 'Pagamentos; Cartões', 'Pagamentos; Sustentação', 'Pagamentos', 'Pagamentos; Pix'];
  const samples = titles.map((title, index) => ({
    type: index === 3 ? 'Bug' : 'User Story',
    title,
    fields: {
      'System.Title': title,
      'System.AreaPath': area,
      'System.Tags': tags[index]!,
      'Microsoft.VSTS.Scheduling.StoryPoints': [3, 5, 3, 2, 3, 8][index]!,
      'Microsoft.VSTS.Scheduling.StartDate': `${day(monday - 7 * index)}T00:00:00Z`,
      'Microsoft.VSTS.Scheduling.TargetDate': `${day(monday - 7 * index + 4)}T00:00:00Z`,
      'Microsoft.VSTS.Common.ValueArea': 'Business',
      'Custom.Sistema': 'Pagamentos',
    },
  }));
  const containers: BoardContainer[] = [
    { id: 7100, type: 'Initiative', title: 'Pagamentos instantâneos 2027' },
    { id: 7110, type: 'Epic', title: 'Conciliação e relatórios', parentId: 7100 },
    { id: 7111, type: 'Epic', title: 'Pix e limites', parentId: 7100 },
    // RTB (correção, coisa temporária): Iniciativa › Épico de RTB › uma Feature por assunto.
    { id: 7112, type: 'Epic', title: 'RTB Pagamentos', parentId: 7100 },
    { id: 7120, type: 'Feature', title: 'Relatório mensal de pagamentos', parentId: 7110 },
    { id: 7121, type: 'Feature', title: 'Conciliação diária', parentId: 7110 },
    { id: 7122, type: 'Feature', title: 'Limites do Pix por horário', parentId: 7111 },
    { id: 7123, type: 'Feature', title: 'Chaves Pix', parentId: 7111 },
    { id: 7124, type: 'Feature', title: 'RTB: corrigir o fluxo de pagamentos', parentId: 7112 },
  ];
  return { ...pattern(), containers };
  function pattern(): BoardPattern {
    return boardPatternOf(samples, [
    { path: `${project}\\Sprint 42`, name: 'Sprint 42', start: day(monday), finish: day(monday + 11), when: 'current' },
    { path: `${project}\\Sprint 43`, name: 'Sprint 43', start: day(monday + 14), finish: day(monday + 25), when: 'future' },
    ]);
  }
}

function pretendCodeSessions(clock: () => Date): NonNullable<Services['codeSessions']> {
  return {
    async scan() {
      const now = clock().getTime();
      const at = (hoursAgo: number): string => new Date(now - hoursAgo * 3600_000).toISOString();
      // A hora de cada pedido ao Copilot, espalhados entre o começo e o fim da sessão.
      const asked = (from: number, to: number, count: number): string[] => Array.from({ length: count }, (_, index) => at(from - ((from - to) * index) / Math.max(1, count - 1)));
      const api = 'D:\\projetos\\portal\\portal-api';
      const conciliacao = 'D:\\projetos\\portal\\portal-conciliacao';
      const approver = 'D:\\projetos\\approver\\approver-api';
      const sessions: CodeSession[] = [
        {
          id: 'sessao-limite-noite',
          source: 'chat',
          app: 'VS Code',
          title: 'Limite da noite no PIX (#4521)',
          folder: api,
          startedAt: at(3.2),
          lastAt: at(1.1),
          turns: 11,
          turnsAt: asked(3.2, 1.1, 11),
          mode: 'agent',
          model: 'claude-sonnet-5.5',
          prompts: ['No #4521, o limite das 20h às 6h tem que valer por CPF, não por conta.', 'Escreve os testes do limite da noite, com o caso da virada da meia-noite.', 'Roda os testes e corrige o que falhar.'],
          files: [`${api}\\src\\Pix\\LimitePorHorario.cs`, `${api}\\src\\Pix\\LimiteService.cs`, `${api}\\tests\\Pix\\LimitePorHorarioTests.cs`],
        },
        {
          id: 'sessao-segunda-via',
          source: 'cli',
          app: 'Copilot CLI',
          title: 'Vencimento da segunda via de boleto',
          folder: api,
          startedAt: at(26),
          lastAt: at(25.2),
          turns: 6,
          turnsAt: asked(26, 25.2, 6),
          mode: 'agent',
          prompts: ['Por que a segunda via sai com o vencimento original e não com a data nova?', 'Ajusta o cálculo do vencimento e o teste que cobre isso.'],
          files: [`${api}\\src\\Boletos\\SegundaVia.cs`],
          branch: taskBranchName(4498, 'Erro ao gerar segunda via de boleto'),
        },
        {
          id: 'sessao-estornos',
          source: 'chat',
          app: 'VS Code',
          title: 'Estornos no relatório mensal de pagamentos',
          folder: conciliacao,
          startedAt: at(6.5),
          lastAt: at(4.3),
          turns: 14,
          turnsAt: asked(6.5, 4.3, 14),
          mode: 'agent',
          model: 'gpt-5.5',
          prompts: [
            'O relatório mensal de pagamentos não mostra os estornos, e o financeiro fecha na sexta. Acha onde eles somem.',
            // Como o VS Code às vezes guarda: "\\n" escrito, anexos e #file junto do pedido (o Maestro limpa na leitura).
            'Inclui os estornos no relatório de #file:src\\relatorios\\RelatorioMensal.cs:\\n- cada um numa linha\\n- desconta do total\\n\\n<attachments><attachment id="RelatorioMensal.cs">public class RelatorioMensal { }</attachment></attachments>',
            'Cria os testes do relatório com estorno parcial e total.',
          ],
          files: ['RelatorioMensal.cs', 'RelatorioMensalQuery.sql', 'EstornoRepository.cs', 'RelatorioMensalTests.cs', 'Totais.cs', 'relatorio-mensal.html', 'Estorno.cs', 'RelatorioMensalController.cs'].map((name) => `${conciliacao}\\src\\${name}`),
        },
        {
          id: 'sessao-cliente-http',
          source: 'chat',
          app: 'VS Code',
          title: 'Refatorar o cliente HTTP do aprovador',
          folder: approver,
          startedAt: at(74),
          lastAt: at(71.5),
          turns: 9,
          turnsAt: asked(74, 71.5, 9),
          mode: 'agent',
          prompts: ['Troca o HttpClient criado na mão pelo IHttpClientFactory no aprovador.', 'Põe retry com backoff nas chamadas para o serviço de assinatura.'],
          files: ['AssinaturaClient.cs', 'Program.cs', 'AprovacaoService.cs', 'RetryPolicy.cs', 'AssinaturaClientTests.cs', 'appsettings.json', 'ServiceCollectionExtensions.cs'].map((name) => `${approver}\\src\\${name}`),
        },
        {
          id: 'sessao-pergunta-linq',
          source: 'chat',
          app: 'VS Code',
          title: 'Diferença entre First e FirstOrDefault',
          startedAt: at(28),
          lastAt: at(27.9),
          turns: 2,
          turnsAt: asked(28, 27.9, 2),
          mode: 'ask',
          prompts: ['Qual a diferença entre First e FirstOrDefault no LINQ?'],
          files: [],
        },
      ];
      return { sessions: sessions.map((each) => ({ ...each, prompts: each.prompts.map(shortPrompt) })), places: [{ app: 'VS Code', found: 4 }, { app: 'Copilot CLI', found: 1 }] };
    },
  };
}

/** Os commits de mentira das sessões do exemplo: a de estornos fez três, a do limite da noite dois. */
function pretendSessionCommits(path: string, since: string, until: string): SessionCommit[] {
  const start = Date.parse(since);
  const end = Date.parse(until);
  const at = (fraction: number): string => new Date(start + (end - start) * fraction).toISOString();
  const span = (end - start) / 3600_000;
  if (/portal-conciliacao$/.test(path) && span < 5) {
    return [
      { sha: 'a41c9e07d2b54f1e8a3c6d90b7e2f415c8d3a6e1', subject: 'Relatório mensal: inclui estornos e desconta do total', at: at(0.7), branch: 'feature/estornos-relatorio' },
      { sha: '7d02b1f3c4e5a6b7c8d9e0f1a2b3c4d5e6f7a8b9', subject: 'Testes do relatório com estorno parcial e total', at: at(0.5), branch: 'feature/estornos-relatorio' },
      { sha: '3e9f8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c3d2e1f', subject: 'Query do relatório lê a tabela de estornos', at: at(0.3), branch: 'feature/estornos-relatorio' },
    ];
  }
  if (/portal-api$/.test(path) && span > 3 && span < 4) {
    return [
      { sha: 'c5b4a3928170f6e5d4c3b2a1908f7e6d5c4b3a29', subject: '#4521 limite da noite por CPF', at: at(0.6), branch: taskBranchName(4521, 'Limite do PIX por horário') },
      { sha: '91a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0', subject: '#4521 testes da virada da meia-noite', at: at(0.4), branch: taskBranchName(4521, 'Limite do PIX por horário') },
    ];
  }
  return [];
}

/** Cards de cima do exemplo que moram fora da área do time: aparecem só pela busca no Azure. */
const OUTSIDE_CONTAINERS: BoardContainer[] = [
  { id: 6900, type: 'Initiative', title: 'Plataforma de parceiros' },
  { id: 6910, type: 'Epic', title: 'Open Finance', parentId: 6900 },
  { id: 6911, type: 'Feature', title: 'Consentimento do Open Finance', parentId: 6910 },
];

/**
 * Os anexos do exemplo (17/12): guardados na memória da página, como data URL,
 * para um `<img>` mostrar o print e o "Criar" ler os bytes de volta.
 */
export function memoryImageStore(): ImageStore {
  const kept = new Map<string, { bytes: Uint8Array; type: string }>();
  const dataUrl = (bytes: Uint8Array, type: string): string => {
    let binary = '';
    for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
    return `data:${type};base64,${btoa(binary)}`;
  };
  let count = 0;
  return {
    async save({ bytes, type }) {
      if (!/^image\/(png|jpeg|gif|webp)$/.test(type) || bytes.length === 0) return null;
      const src = dataUrl(bytes, type);
      kept.set(src, { bytes, type });
      return { src, width: 0, height: 0 };
    },
    async saveFile({ bytes, type, name }) {
      const clean = cleanFileName(name);
      if (!acceptedFile(clean) || bytes.length === 0 || bytes.length > FILE_BYTES_MAX) return null;
      // Um arquivo não precisa aparecer numa imagem: um nome do exemplo basta.
      const src = `sample-file://anexos/${++count}-${encodeURIComponent(clean)}`;
      const kind = typeOfFile(clean, type);
      kept.set(src, { bytes, type: kind });
      return { src, name: clean, type: kind, size: bytes.length };
    },
    async read(src) {
      return kept.get(src) ?? null;
    },
  };
}
