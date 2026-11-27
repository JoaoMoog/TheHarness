// A stand-in for the voice's process (src/main/voice/worker.ts), for the
// client's tests: started with child_process.fork (serialization 'advanced',
// so typed arrays arrive as they are), it speaks the same protocol. What it
// does depends on what it is asked:
//   - FAKE_VOICE_SILENT=1: never answers hello;
//   - a model path with "broken" in it: answers "bad-file";
//   - sound of 7 samples: never answers; of 13 samples: stops at once;
//   - sound that is not a Float32Array: answers "bad-audio";
//   - two transcriptions at the same time: answers the second with "overlap".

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
