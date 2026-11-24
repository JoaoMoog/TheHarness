import type { AzureProject } from '../domain';
import type { AzureRepository, PrevalidationAnswer, PrevalidationInput, Services } from '../engine/services';
import { ConnectError } from '../engine/services';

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
  fail?: { azure?: ConnectError['kind']; ai?: ConnectError['kind'] };
  /** The folder the "computer" keeps its clones in. */
  folder?: string;
  /** Repositories that are not cloned on the "computer". */
  notCloned?: string[];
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
    understanding: `Entendi que ${lowerFirst(input.task.summary.replace(/\.$/, ''))}.`,
    size: input.task.acceptance.length > 2 || input.repositories.length > 2 ? 'large' : input.repositories.length > 1 ? 'medium' : 'small',
    sizeWhy:
      input.repositories.length > 1
        ? `Mexe em ${input.repositories.length} repositórios e não muda o banco de dados.`
        : 'Mexe em um repositório só e não muda o banco de dados.',
    confidence: input.notes.length > 0 ? 'high' : 'medium',
    findings,
    usedNoteIds: input.notes.map((note) => note.id),
    credits: Math.min(input.maxCredits, 18 + input.repositories.length * 7 + input.notes.length * 2),
    model: input.model === 'auto' ? 'auto' : input.model,
  };
}

export function createFakeServices(options: FakeServicesOptions): Services {
  const delay = options.delayMs ?? 900;
  let engineHere = false;
  const folder = options.folder ?? 'D:\\projetos';
  const notCloned = new Set(options.notCloned ?? []);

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
      async signOut() {},
    },

    repos: {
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
  };
}
