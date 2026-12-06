import { describe, expect, it } from 'vitest';
import { canSign, createPollyVoice, pcmToSamples, signedRequest } from '../../src/main/workers/reading/polly';
import type { PollySettings } from '../../src/main/workers/reading/polly';

const KEYS: PollySettings = { region: 'us-east-1', voice: 'Camila', accessKeyId: 'AKIAEXEMPLO', secretAccessKey: 'segredo-de-mentira' };
const credentials = async () => ({ accessKeyId: 'AKIAEXEMPLO', secretAccessKey: 'segredo-de-mentira' });

/** Um Polly de mentira: guarda o que foi pedido e responde o que o teste mandar. */
function fakePolly(answer: (body: Record<string, string>) => { status: number; body: Uint8Array | string }) {
  const asked: Array<{ url: string; headers: Record<string, string>; body: Record<string, string> }> = [];
  const fetch = (async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as Record<string, string>;
    asked.push({ url, headers: init.headers as Record<string, string>, body });
    const reply = answer(body);
    return new Response(reply.body as ConstructorParameters<typeof Response>[0], { status: reply.status });
  }) as unknown as typeof globalThis.fetch;
  return { asked, fetch };
}

const pcm = (...values: number[]): Uint8Array => {
  const bytes = new Uint8Array(values.length * 2);
  const view = new DataView(bytes.buffer);
  values.forEach((value, index) => view.setInt16(index * 2, value, true));
  return bytes;
};

describe('a voz do Amazon Polly', () => {
  it('só se oferece quando há como assinar: chaves, perfil, ou a AWS conectada sem ser só pela chave do Bedrock', () => {
    expect(canSign(KEYS, false)).toBe(true);
    expect(canSign({ region: 'us-east-1', voice: 'Camila', profile: 'empresa-dev' }, false)).toBe(true);
    expect(canSign({ region: 'us-east-1', voice: 'Camila' }, true)).toBe(true);
    expect(canSign({ region: 'us-east-1', voice: 'Camila' }, false)).toBe(false);
    expect(canSign({ region: 'us-east-1', voice: 'Camila', bedrockKeyOnly: true }, true)).toBe(false);
  });

  it('assina o pedido com o IAM, para a região certa, sem pôr o host à mão', async () => {
    const { url, init } = await signedRequest({ ...KEYS, region: 'sa-east-1' }, await credentials(), 'Bom dia!', 'generative');
    expect(url).toBe('https://polly.sa-east-1.amazonaws.com/v1/speech');
    const headers = init.headers as Record<string, string>;
    expect(headers['authorization']).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIAEXEMPLO\/\d{8}\/sa-east-1\/polly\/aws4_request/);
    expect(headers['host']).toBeUndefined();
    expect(JSON.parse(String(init.body))).toMatchObject({ Engine: 'generative', OutputFormat: 'pcm', SampleRate: '16000', VoiceId: 'Camila', Text: 'Bom dia!' });
  });

  it('transforma o PCM de 16 bits em números de -1 a 1', () => {
    expect(Array.from(pcmToSamples(pcm(0, 16384, -32768)))).toEqual([0, 0.5, -1]);
  });

  it('usa a voz generativa e, se ela não existir ali, a neural, lembrando a que funcionou', async () => {
    const polly = fakePolly((body) =>
      body['Engine'] === 'generative' ? { status: 400, body: '{"message":"This voice does not support the selected engine: generative"}' } : { status: 200, body: pcm(100, 200, 300) },
    );
    const voice = createPollyVoice({ settings: () => KEYS, connected: () => false, fetch: polly.fetch, credentials });
    const first = await voice.say('O que tem de novo?');
    expect(first?.sampleRate).toBe(16000);
    expect(first?.samples.length).toBe(3);
    await voice.say('Onde você parou?');
    expect(polly.asked.map((each) => each.body['Engine'])).toEqual(['generative', 'neural', 'neural']);
  });

  it('sem entrada na AWS, ou com a AWS fora do ar, devolve nada, e a tela lê com a Faber', async () => {
    const polly = fakePolly(() => ({ status: 200, body: pcm(1) }));
    const none = createPollyVoice({ settings: () => ({ region: 'us-east-1', voice: 'Camila' }), connected: () => false, fetch: polly.fetch, credentials });
    expect(voiceAvailable(none)).toBe(false);
    expect(await none.say('Oi')).toBeNull();
    expect(polly.asked).toHaveLength(0);

    const offline = createPollyVoice({
      settings: () => KEYS,
      connected: () => true,
      fetch: (async () => {
        throw new TypeError('fetch failed');
      }) as unknown as typeof fetch,
      credentials,
    });
    expect(await offline.say('Oi')).toBeNull();

    const refused = fakePolly(() => ({ status: 403, body: '{"message":"not authorized to perform: polly:SynthesizeSpeech"}' }));
    const noAccess = createPollyVoice({ settings: () => KEYS, connected: () => true, fetch: refused.fetch, credentials });
    expect(await noAccess.say('Oi')).toBeNull();
  });

  it('o que vai para o diagnóstico nunca tem o texto nem as chaves', async () => {
    const notes: string[] = [];
    const polly = fakePolly(() => ({ status: 200, body: pcm(1, 2) }));
    const voice = createPollyVoice({ settings: () => KEYS, connected: () => false, fetch: polly.fetch, credentials, note: (what, detail) => notes.push(`${what} ${JSON.stringify(detail)}`) });
    await voice.say('Tarefa secreta do cliente');
    expect(notes.join('\n')).not.toMatch(/secreta|AKIA|segredo/);
    expect(notes.join('\n')).toContain('generative');
  });
});

const voiceAvailable = (voice: { available(): boolean }): boolean => voice.available();
