import { Sha256 } from '@aws-crypto/sha256-js';
import { fromIni, fromNodeProviderChain } from '@aws-sdk/credential-providers';
import { SignatureV4 } from '@smithy/signature-v4';

/**
 * A voz do Amazon Polly, que lê em voz alta (o bom dia, o "Ouvir" das respostas) como uma pessoa: as
 * vozes generativas (e, onde elas não existem, as neurais) em português do
 * Brasil. Usa a entrada na AWS do app (as chaves de acesso guardadas pelo
 * app, o perfil do AWS CLI ou o que a AWS já usa neste computador), e passa
 * pela mesma sessão de rede do resto do app, que segue o proxy e os
 * certificados do Windows. É o único uso da AWS que lembra IA: a voz. O
 * resto da IA do app é o GitHub Copilot do usuário.
 *
 * O texto vai para a AWS para virar som; o som volta e não é
 * guardado. Sem a AWS, ou se ela falhar, quem lê é a voz Faber, neste
 * computador.
 */

export interface PollySettings {
  region: string;
  /** Camila, Carolina, Vitória, Leo ou Thiago (Carolina e Leo só existem no motor generativo). */
  voice: string;
  profile?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  sessionToken?: string;
}

export interface PollyCredentials {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
}

export interface PollyOptions {
  settings(): PollySettings;
  /** Se a AWS está conectada no app, sem chave própria do Polly. */
  connected(): boolean;
  fetch: typeof fetch;
  /** Quem dá as credenciais; os testes passam umas de mentira. */
  credentials?: (settings: PollySettings) => Promise<PollyCredentials>;
  note?: (what: string, detail?: Record<string, unknown>) => void;
  /** Cada leitura de verdade, para "Pôr à prova": deu certo ou o que a AWS disse (sem chave nem texto). */
  used?: (outcome: { ok: true } | { ok: false; problem: string }) => void;
  /** Nos testes, uma AWS de mentira neste computador. */
  endpoint?: () => string;
}

export interface Said {
  samples: Float32Array;
  sampleRate: number;
}

export interface PollyVoice {
  /** Se dá para tentar: há uma entrada na AWS que assina pedidos. Não pergunta nada à rede. */
  available(): boolean;
  say(text: string): Promise<Said | null>;
  /** Quantas vozes em português a região tem (DescribeVoices): não cobra nada. Dá erro com o que a AWS disse. */
  voices(): Promise<{ voices: number; region: string }>;
}

export const DEFAULT_POLLY_VOICE = 'Camila';
const SAMPLE_RATE = 16_000;
const TIMEOUT_MS = 15_000;
/** O Polly recusa textos maiores (3.000 caracteres cobrados); uma pergunta nunca chega perto. */
const MOST_CHARACTERS = 2_900;
type Engine = 'generative' | 'neural';

/** Se há como assinar: chaves guardadas, um perfil, ou a AWS conectada (o que a AWS já usa neste computador). */
export function canSign(settings: PollySettings, connected: boolean): boolean {
  if (settings.accessKeyId && settings.secretAccessKey) return true;
  if (settings.profile) return true;
  return connected;
}

/** As credenciais, na mesma ordem do resto da AWS do app: as chaves guardadas, o perfil, o que a AWS já usa neste computador. */
async function credentialsOf(settings: PollySettings): Promise<PollyCredentials> {
  if (settings.accessKeyId && settings.secretAccessKey) {
    return { accessKeyId: settings.accessKeyId, secretAccessKey: settings.secretAccessKey, ...(settings.sessionToken ? { sessionToken: settings.sessionToken } : {}) };
  }
  const provider = settings.profile ? fromIni({ profile: settings.profile }) : fromNodeProviderChain();
  return provider();
}

/** PCM de 16 bits com sinal, little-endian, como o Polly manda, em números de -1 a 1. */
export function pcmToSamples(bytes: Uint8Array): Float32Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength - (bytes.byteLength % 2));
  const samples = new Float32Array(view.byteLength / 2);
  for (let index = 0; index < samples.length; index++) samples[index] = view.getInt16(index * 2, true) / 32768;
  return samples;
}

/** O endereço do Polly na região, ou o da AWS de mentira dos testes. */
function pollyUrl(region: string, endpoint?: string): URL {
  return new URL(endpoint ?? `https://polly.${region}.amazonaws.com/`);
}

/** Um pedido assinado ao DescribeVoices (só as vozes em português), pela API REST do Polly. */
export async function signedVoicesRequest(settings: PollySettings, credentials: PollyCredentials, endpoint?: string): Promise<{ url: string; init: RequestInit }> {
  const at = pollyUrl(settings.region, endpoint);
  const signer = new SignatureV4({ credentials, region: settings.region, service: 'polly', sha256: Sha256 });
  const signed = await signer.sign({
    method: 'GET',
    protocol: at.protocol,
    hostname: at.hostname,
    ...(at.port ? { port: Number(at.port) } : {}),
    path: '/v1/voices',
    query: { LanguageCode: 'pt-BR' },
    headers: { host: at.host },
  } as never);
  const headers = { ...(signed as unknown as { headers: Record<string, string> }).headers };
  delete headers['host'];
  return { url: `${at.protocol}//${at.host}/v1/voices?LanguageCode=pt-BR`, init: { method: 'GET', headers } };
}

/** Um pedido assinado ao SynthesizeSpeech, pela API REST do Polly. */
export async function signedRequest(
  settings: PollySettings,
  credentials: PollyCredentials,
  text: string,
  engine: Engine,
  endpoint?: string,
): Promise<{ url: string; init: RequestInit }> {
  const at = pollyUrl(settings.region, endpoint);
  const hostname = at.hostname;
  const body = JSON.stringify({ Engine: engine, OutputFormat: 'pcm', SampleRate: String(SAMPLE_RATE), Text: text, TextType: 'text', VoiceId: voiceFor(settings.voice, engine), LanguageCode: 'pt-BR' });
  const signer = new SignatureV4({ credentials, region: settings.region, service: 'polly', sha256: Sha256 });
  const signed = await signer.sign({
    method: 'POST',
    protocol: at.protocol,
    hostname,
    ...(at.port ? { port: Number(at.port) } : {}),
    path: '/v1/speech',
    headers: { host: at.host, 'content-type': 'application/json' },
    body,
  } as never);
  const headers = { ...(signed as unknown as { headers: Record<string, string> }).headers };
  // O fetch põe o "host" sozinho e recusa quem tenta pôr.
  delete headers['host'];
  return { url: `${at.protocol}//${at.host}/v1/speech`, init: { method: 'POST', headers, body } };
}

/** Uma resposta que diz que esta voz não existe com este motor (ou nesta região): vale tentar o neural. */
const engineRefused = (status: number, message: string): boolean => status === 400 && /engine|not support|voice/i.test(message);

/** As vozes que só existem no motor generativo (out/2026): no neural, quem lê no lugar é a Camila. */
export const GENERATIVE_ONLY_VOICES: ReadonlySet<string> = new Set(['Leo', 'Carolina']);

/** A voz para o motor: uma só generativa vira a Camila quando o motor é o neural. */
export const voiceFor = (voice: string, engine: Engine): string => (engine === 'neural' && GENERATIVE_ONLY_VOICES.has(voice) ? DEFAULT_POLLY_VOICE : voice || DEFAULT_POLLY_VOICE);

export function createPollyVoice(options: PollyOptions): PollyVoice {
  const note = options.note ?? (() => undefined);
  const credentials = options.credentials ?? credentialsOf;
  /** O motor que funcionou da última vez, para não perguntar de novo a cada pergunta. */
  let engine: Engine = 'generative';

  async function once(text: string, settings: PollySettings, using: Engine): Promise<{ status: number; bytes?: Uint8Array; message?: string }> {
    const { url, init } = await signedRequest(settings, await credentials(settings), text, using, options.endpoint?.());
    const response = await options.fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) return { status: response.status, message: (await response.text().catch(() => '')).slice(0, 300) };
    return { status: response.status, bytes: new Uint8Array(await response.arrayBuffer()) };
  }

  return {
    available: () => canSign(options.settings(), options.connected()),
    async say(text) {
      const settings = options.settings();
      const said = text.trim().slice(0, MOST_CHARACTERS);
      if (!said || !canSign(settings, options.connected())) return null;
      const started = Date.now();
      try {
        let answer = await once(said, settings, engine);
        if (engine === 'generative' && engineRefused(answer.status, answer.message ?? '')) {
          engine = 'neural';
          answer = await once(said, settings, engine);
        }
        if (!answer.bytes) {
          note('polly', { status: answer.status, engine, voice: settings.voice, region: settings.region });
          options.used?.({ ok: false, problem: `${answer.status} ${answer.message ?? ''}`.trim().slice(0, 240) });
          return null;
        }
        options.used?.({ ok: true });
        const samples = pcmToSamples(answer.bytes);
        note('polly', { status: answer.status, engine, voice: settings.voice, region: settings.region, ms: Date.now() - started, seconds: Math.round((samples.length / SAMPLE_RATE) * 10) / 10 });
        return samples.length > 0 ? { samples, sampleRate: SAMPLE_RATE } : null;
      } catch (error) {
        // Nunca a chave nem o texto: só o tipo do problema.
        note('polly', { error: String((error as Error)?.name ?? 'error'), region: settings.region });
        options.used?.({ ok: false, problem: String((error as Error)?.name ?? 'error') });
        return null;
      }
    },
    async voices() {
      const settings = options.settings();
      if (!canSign(settings, options.connected())) throw new Error('The AWS is not connected.');
      const { url, init } = await signedVoicesRequest(settings, await credentials(settings), options.endpoint?.());
      const response = await options.fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
      const text = await response.text().catch(() => '');
      note('polly voices', { status: response.status, region: settings.region });
      if (!response.ok) {
        let said = text.slice(0, 300);
        try {
          said = String((JSON.parse(text) as { message?: string }).message ?? said);
        } catch {
          // Fica o texto como veio.
        }
        throw Object.assign(new Error(`${response.status} ${said}`.trim()), { status: response.status });
      }
      const found = (JSON.parse(text) as { Voices?: unknown[] }).Voices ?? [];
      return { voices: found.length, region: settings.region };
    },
  };
}
