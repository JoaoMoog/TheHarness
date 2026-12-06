// Um processo da IA local de mentira (src/main/workers/local-ai/worker.ts), para os
// testes do cliente: aberto com child_process.fork, ele fala o mesmo protocolo
// pelo canal de IPC. O que ele faz depende do que é pedido:
//   - FAKE_LOCAL_AI_SILENT=1: nunca responde ao hello;
//   - um caminho de modelo com "broken": responde "bad-file";
//   - o prompt "slow": nunca responde;
//   - o prompt "crash": para na hora;
//   - duas perguntas ao mesmo tempo: responde à segunda com "overlap";
//   - uma pergunta sobre duas notas (a do jardineiro): "same", contando quantas foram feitas.

let busy = 0;
let pairsAsked = 0;

const reply = (message) => process.send?.(message);

process.on('message', (request) => {
  const { id, kind } = request;
  if (kind === 'hello') {
    if (process.env.FAKE_LOCAL_AI_SILENT === '1') return;
    reply({ id, ok: true, result: { engine: 'fake', threads: 1, loadedFrom: [], pid: process.pid } });
    return;
  }
  if (kind === 'load') {
    if (request.modelPath.includes('broken')) {
      reply({ id, ok: false, problem: 'bad-file', detail: 'not a model' });
      return;
    }
    reply({ id, ok: true, result: { purpose: request.purpose, seconds: 0, contextSize: request.contextSize } });
    return;
  }
  if (kind === 'unload') {
    reply({ id, ok: true, result: null });
    return;
  }
  if (kind === 'embed') {
    reply({ id, ok: true, result: { vectors: request.texts.map((text) => [text.length, 1]) } });
    return;
  }
  if (kind === 'ask') {
    if (request.prompt === 'slow') return;
    if (request.prompt === 'crash') process.exit(3);
    busy += 1;
    const overlap = busy > 1;
    setTimeout(() => {
      busy -= 1;
      if (overlap) reply({ id, ok: false, problem: 'crashed', detail: 'overlap' });
      else if (request.prompt.includes('<nota id="A">')) {
        pairsAsked += 1;
        reply({ id, ok: true, result: { answer: { relation: 'same', why: `Pergunta ${pairsAsked}.`, text: '' }, tokens: 1, seconds: 0 } });
      } else reply({ id, ok: true, result: { answer: { echo: request.prompt }, tokens: 1, seconds: 0 } });
    }, 40);
  }
});
