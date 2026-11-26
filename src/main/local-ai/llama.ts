import { availableParallelism } from 'node:os';
import type { ChatWrapper, Llama, LlamaChatSession, LlamaContextSequence, LlamaEmbeddingContext, LlamaGrammar, LlamaModel } from 'node-llama-cpp';
import type { AnswerSchema, Answered, LocalAiHello, LocalAiProblem, LocalAiPurpose, Loaded } from './protocol';

/**
 * The model itself, through node-llama-cpp (llama.cpp): load a model file, turn
 * texts into vectors, answer one question in a fixed JSON shape. It runs inside
 * the local AI's own process (worker.ts); the tests load it directly.
 *
 * Only the processor is used (no graphics card): it behaves the same on every
 * computer, and never fights the person's screen for the graphics card.
 */

type Library = typeof import('node-llama-cpp');

/** A grammar made from a JSON schema, which also reads and checks the answer. */
type JsonGrammar = LlamaGrammar & { parse(json: string): unknown };

/** A failure with the reason the app needs to explain it. */
export class WorkError extends Error {
  constructor(
    readonly problem: LocalAiProblem,
    message: string,
  ) {
    super(message);
    this.name = 'WorkError';
  }
}

export interface LlamaWork {
  hello(): Promise<LocalAiHello>;
  load(purpose: LocalAiPurpose, modelPath: string, contextSize: number): Promise<Loaded>;
  unload(purpose: LocalAiPurpose): Promise<void>;
  embed(texts: readonly string[]): Promise<number[][]>;
  ask(request: { system: string; prompt: string; schema: AnswerSchema; maxTokens: number }): Promise<Answered>;
  dispose(): Promise<void>;
}

/** Half the cores, so the computer stays usable while it thinks. */
export function halfTheCores(): number {
  return Math.max(1, Math.floor(availableParallelism() / 2));
}

/** The engine's own files and the C++ runtime they need, as the system loaded them. */
const ENGINE_FILES = /llama-addon\.node|ggml|llama[.-]|msvcp140|vcruntime140/i;

interface Gardener {
  model: LlamaModel;
  path: string;
  sequence: LlamaContextSequence;
  session: typeof LlamaChatSession;
  chatWrapper: ChatWrapper | 'auto';
}

interface Search {
  model: LlamaModel;
  path: string;
  context: LlamaEmbeddingContext;
  limit: number;
}

export function openLlama(options: { threads?: number } = {}): LlamaWork {
  const threads = options.threads ?? halfTheCores();
  let library: Promise<Library> | null = null;
  let engine: Promise<Llama> | null = null;
  let gardener: Gardener | null = null;
  let search: Search | null = null;
  const grammars = new Map<string, JsonGrammar>();
  /** The engine's last words, kept to explain a failure. */
  let lastLog = '';

  const lib = (): Promise<Library> => (library ??= import('node-llama-cpp'));

  function llama(): Promise<Llama> {
    engine ??= lib()
      .then((loaded) =>
        loaded.getLlama({
          gpu: false,
          build: 'never',
          progressLogs: false,
          logLevel: loaded.LlamaLogLevel.error,
          logger: (_level, message) => {
            lastLog = message.slice(0, 500);
          },
          maxThreads: threads,
        }),
      )
      .catch((error: unknown) => {
        engine = null;
        throw new WorkError('missing-runtime', messageOf(error));
      });
    return engine;
  }

  async function unload(purpose: LocalAiPurpose): Promise<void> {
    if (purpose === 'gardener' && gardener) {
      const was = gardener;
      gardener = null;
      grammars.clear();
      await was.model.dispose();
    }
    if (purpose === 'search' && search) {
      const was = search;
      search = null;
      await was.model.dispose();
    }
  }

  async function loadModel(modelPath: string): Promise<LlamaModel> {
    const engine = await llama();
    try {
      return await engine.loadModel({ modelPath, gpuLayers: 0, useMmap: true });
    } catch (error) {
      throw new WorkError(memoryProblem(error) ? 'no-memory' : 'bad-file', messageOf(error, lastLog));
    }
  }

  return {
    async hello() {
      const loaded = await lib();
      await llama();
      return { engine: await loaded.getModuleVersion(), threads, loadedFrom: engineFiles() };
    },

    async load(purpose, modelPath, contextSize) {
      const started = performance.now();
      const current = purpose === 'gardener' ? gardener : search;
      if (current?.path === modelPath) return { purpose, seconds: 0, contextSize };
      await unload(purpose);
      const loaded = await lib();
      const model = await loadModel(modelPath);
      try {
        if (purpose === 'search') {
          const context = await model.createEmbeddingContext({ contextSize, threads });
          search = { model, path: modelPath, context, limit: contextSize - 8 };
        } else {
          const context = await model.createContext({ contextSize, threads, sequences: 1 });
          const chatWrapper = loaded.resolveChatWrapper(model, {
            // Answers come straight in the asked shape: no "thinking out loud" first.
            customWrapperSettings: { qwen: { thoughts: 'discourage' }, gemma4: { reasoning: false } },
          });
          gardener = { model, path: modelPath, sequence: context.getSequence(), session: loaded.LlamaChatSession, chatWrapper: chatWrapper ?? 'auto' };
        }
      } catch (error) {
        await model.dispose();
        throw new WorkError(memoryProblem(error) ? 'no-memory' : 'bad-file', messageOf(error, lastLog));
      }
      return { purpose, seconds: (performance.now() - started) / 1000, contextSize };
    },

    unload,

    async embed(texts) {
      const current = search;
      if (!current) throw new WorkError('not-loaded', 'the search model is not loaded');
      const vectors: number[][] = [];
      for (const text of texts) {
        // Longer than the model reads at once: the start is what counts.
        const tokens = current.model.tokenize(text).slice(0, current.limit);
        const embedding = await current.context.getEmbeddingFor(tokens);
        vectors.push(normalized(embedding.vector));
      }
      return vectors;
    },

    async ask({ system, prompt, schema, maxTokens }) {
      const current = gardener;
      if (!current) throw new WorkError('not-loaded', 'the gardener model is not loaded');
      const started = performance.now();
      const engine = await llama();
      const key = JSON.stringify(schema);
      let grammar = grammars.get(key);
      if (!grammar) {
        // The schema comes from this app's own code; the engine's types want it spelled out at compile time.
        grammar = (await engine.createGrammarForJsonSchema(schema as never)) as unknown as JsonGrammar;
        grammars.set(key, grammar);
      }
      // Each question starts from nothing: no earlier question can steer this one.
      const session = new current.session({
        contextSequence: current.sequence,
        chatWrapper: current.chatWrapper,
        systemPrompt: system,
        autoDisposeSequence: false,
      });
      let text: string;
      try {
        text = await session.prompt(prompt, { grammar, temperature: 0, maxTokens });
      } finally {
        session.dispose({ disposeSequence: false });
        await current.sequence.clearHistory();
      }
      return { answer: readAnswer(grammar, text), tokens: current.model.tokenize(text).length, seconds: (performance.now() - started) / 1000 };
    },

    async dispose() {
      const was = engine;
      engine = null;
      gardener = null;
      search = null;
      grammars.clear();
      if (was) await (await was.catch(() => null))?.dispose();
    },
  };
}

/**
 * The answer as JSON. The grammar already held its shape; the engine's own
 * check counts some characters twice (an emoji is two in JavaScript) and would
 * refuse a good answer over a length limit, so lengths are left to whoever
 * asked. An answer cut short by its limit of tokens is not JSON at all.
 */
function readAnswer(grammar: JsonGrammar, text: string): unknown {
  try {
    return grammar.parse(text);
  } catch {
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new WorkError('crashed', `the answer was cut short: ${text.slice(0, 120)}`);
    }
  }
}

/** A vector of length 1, so comparing two of them is a plain dot product. */
export function normalized(vector: readonly number[]): number[] {
  let sum = 0;
  for (const value of vector) sum += value * value;
  const length = Math.sqrt(sum);
  return length > 0 ? vector.map((value) => value / length) : [...vector];
}

function engineFiles(): string[] {
  try {
    const report = process.report?.getReport() as { sharedObjects?: unknown } | undefined;
    const files = Array.isArray(report?.sharedObjects) ? (report.sharedObjects as unknown[]) : [];
    return files.filter((file): file is string => typeof file === 'string' && ENGINE_FILES.test(file));
  } catch {
    return [];
  }
}

function memoryProblem(error: unknown): boolean {
  const name = (error as Error)?.name ?? '';
  return name === 'InsufficientMemoryError' || /memory|alloc/i.test(messageOf(error));
}

function messageOf(error: unknown, log = ''): string {
  const message = String((error as Error)?.message ?? error).slice(0, 500);
  return log && !message.includes(log) ? `${message} (${log})` : message;
}
