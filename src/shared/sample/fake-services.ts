import type { AzureProject, LocalAiState, QuestionKind } from '../domain';
import type {
  AzureRepository,
  CardComment,
  CardNow,
  CardState,
  LocalAiService,
  ConversationInput,
  OrganizeInput,
  PrevalidationAnswer,
  PrevalidationInput,
  Services,
  VoiceService,
} from '../engine/services';
import { ConnectError } from '../engine/services';
import { stemsOf } from '../rules/brain';
import { SMALL_WORDS, plainWords } from '../rules/naming';
import { suggestTitle } from '../rules/request';
import { sampleMeetings } from './meetings';

/**
 * Stand-ins for Azure DevOps, the computer's repositories and the AI. They
 * behave like the real ones (they take a moment, they show a code to type,
 * they say what they are reading) but reach nothing outside: the prototype
 * uses them to show how "Conectar" and the pre-validation feel, and the tests
 * use them to check the flows without an account anywhere.
 */

export interface FakeServicesOptions {
  /** How long each pretend step takes. Tests set it to zero. */
  delayMs?: number;
  /** The projects "Azure" shows. */
  projects: () => AzureProject[];
  /** What goes wrong, to rehearse it. */
  fail?: { azure?: ConnectError['kind']; ai?: ConnectError['kind']; calendar?: ConnectError['kind'] };
  /** The folder the "computer" keeps its clones in. */
  folder?: string;
  /** Repositories that are not cloned on the "computer". */
  notCloned?: string[];
  /** The local AI's models already on the "computer" (the search's and the voice's, unless said otherwise). */
  localAi?: { search?: boolean; gardener?: boolean; voice?: boolean };
}

export const FAKE_ORG = 'https://dev.azure.com/empresa';
const FAKE_TENANT = 'a1b2c3d4-0000-4000-8000-00000000c0de';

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

/** Where a repository would point at in the pretend organization. */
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

/** A pretend reading of the code: plausible, and built only from what the request says. */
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
    // A sentence that already ends ("?", "!") gets no full stop after it.
    understanding: `Entendi que ${lowerFirst(input.task.summary.trim().replace(/\.$/, ''))}${/[?!…]$/.test(input.task.summary.trim()) ? '' : '.'}`,
    size: input.task.acceptance.length > 2 || input.repositories.length > 2 ? 'large' : input.repositories.length > 1 ? 'medium' : 'small',
    sizeWhy:
      input.repositories.length > 1
        ? `Mexe em ${input.repositories.length} repositórios e não muda o banco de dados.`
        : 'Mexe em um repositório só e não muda o banco de dados.',
    confidence: input.notes.length > 0 ? 'high' : 'medium',
    findings,
    usedNoteIds: input.notes.map((note) => note.id),
    // Something found reading the code, worth remembering for the next requests of this system.
    remember:
      input.remember && first
        ? [{ kind: 'where', text: `O código de “${input.task.title}” fica no ${first.name}, na pasta src/${topic}.`, repository: first.name, path: `src/${topic}` }]
        : [],
    credits: Math.min(input.maxCredits, 18 + input.repositories.length * 7 + input.notes.length * 2),
    model: input.model === 'auto' ? 'auto' : input.model,
  };
}

/** How a sentence that states a work fact sounds, to the pretend organizer. */
const FACT = /\b(cai as|roda as|roda toda|fica no|fica na|cuida d|e responsavel|e a dona|e o dono|vem do|vem da|e gerado|e gerada|e feito|e feita)\b/;

/** Words that, alone, only thank or agree: not work to do. */
const THANKS: ReadonlySet<string> = new Set(['ok', 'okay', 'obrigado', 'obrigada', 'valeu', 'beleza', 'blz', 'show', 'perfeito', 'combinado', 'certo', 'top', 'otimo', 'muito', 'bom', 'dia', 'tarde', 'noite']);

/** Words that carry meaning in a title or a request: four letters or more, and not "para" or "como". */
const meaningful = (text: string): string[] => plainWords(text).filter((word) => word.length > 3 && !SMALL_WORDS.has(word));

/**
 * A pretend organizer: plain rules that answer the way the AI is asked to.
 * Thanks are not a request; a message from the person who asked for a task
 * under way, with two of its words, is a follow-up of it; anything else is new.
 */
export function pretendOrganize(input: OrganizeInput): Record<string, unknown> {
  const text = input.request.text.trim();
  const blank = { taskId: null, why: null, title: null, summary: null, acceptance: [], systemId: null, priority: null, dueOn: null, requestedBy: null, remember: [] };
  const words = plainWords(text);
  if (words.length > 0 && words.length <= 6 && words.every((word) => THANKS.has(word))) {
    return { ...blank, kind: 'not-a-request', why: 'É só um agradecimento.' };
  }
  // Work facts the message gives: a sentence that says how something works, or who takes care of what.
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
  return {
    ...blank,
    remember,
    kind: 'new',
    title: suggestTitle(text),
    summary: text,
    acceptance: ['O pedido funciona como descrito.', 'O que já existia continua funcionando.'],
    systemId: input.request.systemId ?? input.systems[0]?.id ?? null,
    requestedBy: input.request.from ?? null,
  };
}

export function createFakeServices(options: FakeServicesOptions): Services {
  const delay = options.delayMs ?? 900;
  let engineHere = false;
  const folder = options.folder ?? 'D:\\projetos';
  const notCloned = new Set(options.notCloned ?? []);
  /** Cards the pretend Azure created, to number the next one. */
  let created = 0;
  /** The pretend board: an Agile process, like most clients'. */
  const STATES: CardState[] = [
    { name: 'New', category: 'proposed' },
    { name: 'Active', category: 'in-progress' },
    { name: 'Resolved', category: 'resolved' },
    { name: 'Closed', category: 'completed' },
    { name: 'Removed', category: 'removed' },
  ];
  /** What changed on each pretend card; a card never touched is new and empty. */
  const cards = new Map<number, CardNow>();
  const comments = new Map<number, CardComment[]>();
  const now = (id: number): CardNow => cards.get(id) ?? { rev: 1, state: 'New', category: 'proposed' };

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

  return {
    azure: {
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
      // The sample's cards are already its tasks: Azure "has" one more, assigned since the last reading.
      async myCards() {
        await abortable(delay);
        return [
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
          },
        ];
      },
      async card(_org, id) {
        await abortable(delay);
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
      async cardTarget(_org, project, team) {
        await abortable(delay);
        return { type: 'User Story', areaPath: `${project}\\${team}` };
      },
      async createCard(_org, project, _type, _fields, options = {}) {
        await abortable(delay);
        created += options.validateOnly ? 0 : 1;
        const id = options.validateOnly ? 0 : 5200 + created;
        return { id, rev: 1, url: `https://dev.azure.com/empresa/${encodeURIComponent(project)}/_workitems/edit/${id}`, state: 'New', category: 'proposed' as const };
      },
      async findCreated() {
        await abortable(delay);
        return [];
      },
      async statesOf() {
        return STATES;
      },
      async cardNow(_org, id) {
        await abortable(delay / 3);
        return now(id);
      },
      // The pretend card takes any change: there is nobody else to have changed it.
      async changeCard(_org, id, changes) {
        await abortable(delay / 3);
        let card = { ...now(id), rev: now(id).rev + 1 };
        for (const change of changes) {
          if (change.path === '/fields/System.State') {
            const state = STATES.find((known) => known.name === change.value);
            card = { ...card, state: String(change.value), category: state?.category ?? 'in-progress' };
          }
        }
        cards.set(id, card);
        return card;
      },
      async comments(_org, _project, id) {
        return [...(comments.get(id) ?? [])].reverse();
      },
      async saveComment(_org, _project, id, text, commentId) {
        await abortable(delay / 3);
        const list = comments.get(id) ?? [];
        const commentNumber = commentId ?? 900 + list.length + 1;
        comments.set(id, [...list.filter((comment) => comment.id !== commentNumber), { id: commentNumber, text }]);
        return commentNumber;
      },
      async signOut() {},
    },

    repos: {
      async pathExists(_root, path) {
        return !/sumiu|apagado/i.test(path);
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
    },

    ai: {
      async signIn({ step, signal, deviceCode }) {
        // The engine comes once; after that it is already here.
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
          // The real app opens GitHub's sign-in in the browser; the prototype only pretends to.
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
      async organize(input, signal) {
        await abortable(delay, signal);
        if (options.fail?.ai) throw new ConnectError(options.fail.ai, 'pretend failure');
        return { answer: JSON.stringify(pretendOrganize(input)), credits: 0.6, model: input.model };
      },
      async interpretAnswer(input, signal) {
        await abortable(delay * 0.8, signal);
        if (options.fail?.ai) throw new ConnectError(options.fail.ai, 'pretend failure');
        return { answer: JSON.stringify(pretendInterpret(input)), credits: 0.4, model: input.model };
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
        return pretendAnswer(input);
      },
      async signOut() {},
    },
    localAi: pretendLocalAi(delay, options.localAi),
    voice: pretendVoice(delay),
    calendar: {
      async signIn({ step, signal, deviceCode }) {
        if (deviceCode) step({ kind: 'device-code', code: 'GQ7H2KXM', url: 'https://microsoft.com/devicelogin' });
        // The real app opens Microsoft's sign-in in the browser; the prototype only pretends to.
        else step({ kind: 'waiting-browser', url: 'https://login.microsoftonline.com' });
        await abortable(delay * 2.5, signal);
        if (options.fail?.calendar) throw new ConnectError(options.fail.calendar, 'pretend failure');
        return { account: 'voce@empresa.com.br', method: deviceCode ? 'm365-code' : 'm365' };
      },
      async meetings({ from, to, signal }) {
        await abortable(delay * 0.5, signal);
        if (options.fail?.calendar) throw new ConnectError(options.fail.calendar, 'pretend failure');
        return sampleMeetings().filter((each) => each.end > from && each.start < to);
      },
      async signOut() {},
    },
  };
}

/** What the pretend voice "hears": always the same answer, a moment later. */
export const PRETEND_HEARD = 'Parei na validação do valor, falta subir para homologação.';

/**
 * What the prototype "hears" in a Conversa, for each kind of question: there
 * is no microphone, so the answer is a likely one.
 */
export const PRETEND_ANSWERS: Readonly<Record<QuestionKind, string>> = {
  'new-card': 'Sim, pode começar por ele agora.',
  start: 'Sim, vou começar por ela.',
  due: 'Está quase: falta subir para homologação, deve sair hoje à tarde.',
  questions: 'Já mandei hoje cedo.',
  pending: 'Sim, já resolvi.',
  stopped: PRETEND_HEARD,
  news: 'A Marina pediu para mudar o filtro do relatório até sexta.',
  'follow-up': 'É a tarefa do limite do PIX.',
};

/**
 * The AI reading an answer of the Conversa, pretending: what a likely answer
 * to each kind of question changes, from the closed list. Who asked comes
 * from "<Nome> pediu …".
 */
export function pretendInterpret(input: ConversationInput): { heard: string; updates: Array<Record<string, unknown>>; ask: string | null } {
  const item = (fields: Record<string, unknown>): Record<string, unknown> => ({
    taskId: null,
    pendingId: null,
    text: null,
    from: null,
    systemId: null,
    dueOn: null,
    priority: null,
    noteKind: null,
    ...fields,
  });
  const answer = input.answer.trim();
  const task = input.question.taskId ?? input.openTasks.find((each) => each.current)?.id ?? null;
  const asked = /^(?:a |o )?([A-ZÁÉÍÓÚÂÊÔÃÕÇ][\p{L}]+(?: [A-ZÁÉÍÓÚÂÊÔÃÕÇ][\p{L}]+)?) pediu (?:para )?(.+)$/u.exec(answer.replace(/\.$/, ''));
  if (asked) {
    const [, from = '', what = ''] = asked;
    const request = `${what.charAt(0).toUpperCase()}${what.slice(1)}.`;
    return { heard: `Você contou um pedido novo de ${from}: ${what}.`, updates: [item({ kind: 'request', text: request, from })], ask: null };
  }
  switch (input.question.kind) {
    case 'stopped':
    case 'due':
    case 'follow-up':
      return task
        ? { heard: `Você parou assim: ${answer.replace(/\.$/, '')}.`, updates: [item({ kind: 'stopped', taskId: task, text: answer })], ask: null }
        : { heard: 'Não ficou claro de qual tarefa você fala.', updates: [], ask: 'De qual tarefa você está falando?' };
    case 'pending': {
      const first = input.pending.find((each) => each.taskId === task);
      return first
        ? { heard: `Você resolveu "${first.text}".`, updates: [item({ kind: 'pending-done', pendingId: first.id })], ask: null }
        : { heard: 'Nada mudou nas pendências.', updates: [], ask: null };
    }
    default:
      return { heard: input.done.length > 0 ? 'Nada além do que já mudou.' : 'Nada a mudar.', updates: [], ask: null };
  }
}

/**
 * The voice, pretending: there is no microphone or speech model in the
 * prototype, so whatever was "said", it hears the same answer. "Testar"
 * answers with the numbers measured on a 4-core computer.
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
 * The local AI, pretending: the search's and the voice's models are already
 * on the computer, and the gardener's comes in with "Escolher arquivos".
 * "Testar" answers with the numbers measured on a 4-core computer.
 */
const PRETEND_SEARCH = { name: 'Qwen3-Embedding 0.6B', bytes: 639_150_592, from: 'chosen' as const };
const PRETEND_GARDENER = { name: 'Qwen3.5 4B', bytes: 2_740_937_888, from: 'chosen' as const };
const PRETEND_VOICE = { name: 'Whisper small', bytes: 264_464_607, from: 'chosen' as const };

/** What the pretend local AI has when the prototype opens: the search's and the voice's models, not the gardener's. */
export const PRETEND_LOCAL_AI: LocalAiState = { search: { model: PRETEND_SEARCH }, gardener: {}, voice: { model: PRETEND_VOICE } };

function pretendLocalAi(delay: number, ready: FakeServicesOptions['localAi'] = {}): LocalAiService {
  const SEARCH = PRETEND_SEARCH;
  const GARDENER = PRETEND_GARDENER;
  const VOICE = PRETEND_VOICE;
  const here = { search: ready.search ?? true, gardener: ready.gardener ?? false, voice: ready.voice ?? true };
  return {
    async status() {
      return {
        search: here.search ? { model: SEARCH } : {},
        gardener: here.gardener ? { model: GARDENER } : {},
        voice: here.voice ? { model: VOICE } : {},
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
    // The prototype has no model to compare by meaning: its notes are found by their words.
    async meaning() {
      return new Map();
    },
    async index(notes) {
      return { added: here.search ? notes.length : 0, removed: 0 };
    },
    // The gardener's model, pretending: notes that share most of their words say the same;
    // with "agora" in one of them, the newer says otherwise.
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
