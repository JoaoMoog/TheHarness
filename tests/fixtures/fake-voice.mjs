// Um processo da voz de mentira (src/main/workers/voice/worker.ts), para os testes do
// cliente: aberto com child_process.fork (serialization 'advanced', para os
// typed arrays chegarem como são), ele fala o mesmo protocolo. O que ele faz
// depende do que é pedido:
//   - FAKE_VOICE_SILENT=1: nunca responde ao hello;
//   - um caminho de modelo com "broken": responde "bad-file";
//   - som de 7 amostras: nunca responde; de 13 amostras: para na hora;
//   - som que não é um Float32Array: responde "bad-audio";
//   - duas transcrições ao mesmo tempo: responde à segunda com "overlap".

let busy = 0;
let model = null;

const reply = (message) => process.send?.(message);

process.on('message', (request) => {
  const { id, kind } = request;
  if (kind === 'hello') {
    if (process.env.FAKE_VOICE_SILENT === '1') return;
    reply({ id, ok: true, result: { engine: 'fake', loadedFrom: [] } });
    return;
  }
  if (kind === 'load') {
    if (request.modelPath.includes('broken')) {
      reply({ id, ok: false, problem: 'bad-file', detail: 'not a speech model' });
      return;
    }
    model = request.modelPath;
    reply({ id, ok: true, result: { seconds: 0 } });
    return;
  }
  if (kind === 'unload') {
    model = null;
    reply({ id, ok: true, result: null });
    return;
  }
  if (kind === 'transcribe') {
    const { samples } = request;
    if (!(samples instanceof Float32Array)) {
      reply({ id, ok: false, problem: 'bad-audio', detail: `got ${Object.prototype.toString.call(samples)}` });
      return;
    }
    if (samples.length === 7) return;
    if (samples.length === 13) process.exit(3);
    if (!model) {
      reply({ id, ok: false, problem: 'not-loaded', detail: 'no model' });
      return;
    }
    busy += 1;
    const overlap = busy > 1;
    setTimeout(() => {
      busy -= 1;
      if (overlap) reply({ id, ok: false, problem: 'crashed', detail: 'overlap' });
      else {
        const sum = samples.reduce((total, value) => total + value, 0);
        reply({ id, ok: true, result: { text: `ouvi ${samples.length} amostras, soma ${sum.toFixed(2)}`, seconds: 0.01, audioSeconds: samples.length / 16000 } });
      }
    }, 40);
  }
});
