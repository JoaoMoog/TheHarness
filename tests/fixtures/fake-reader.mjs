// Um leitor de tela do Windows de mentira. Ele fala o mesmo protocolo, linha a
// linha, mas não olha tela nenhuma: ele "vê" uma mensagem de chat inventada aqui.
// FAKE_READER escolhe como ele se comporta, para ensaiar o que pode dar errado:
//   ok (padrão)   responde direito, sempre com a mesma mensagem
//   many          responde direito, uma mensagem e depois outra, alternando
//   slow          nunca responde a uma leitura
//   garbage       responde com algo que não é JSON
//   crash         morre no primeiro comando
//   blind         abre, mas diz que não consegue ver outras janelas
//   mute          nunca diz hello
// FAKE_READER_MONITOR é o tamanho da tela que ele finge olhar, e
// FAKE_READER_SCALE multiplica cada posição, como numa tela com zoom.
import { createInterface } from 'node:readline';

const mode = process.env.FAKE_READER ?? 'ok';
const [width, height] = (process.env.FAKE_READER_MONITOR ?? '1280x800').split('x').map(Number);
const say = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);

const scale = Number(process.env.FAKE_READER_SCALE ?? 1);
const at = (...rect) => rect.map((value) => value * scale);

/** O que o leitor diz sobre uma mensagem de chat cuja linha do autor começa a `top` pixels do alto da tela. */
function messageAt(n, who, when, said, top) {
  const text = { type: 'Text', id: '', cls: '', name: said, rect: at(112, top + 32, 360, 20) };
  const content = { type: 'Group', id: `content-${n}`, cls: 'fui-ChatMessage__content', name: '', rect: at(112, top + 32, 380, 24) };
  const body = { type: 'Group', id: `message-body-${n}`, cls: 'fui-ChatMessage__body', name: '', rect: at(100, top + 24, 400, 36) };
  const author = { type: 'Text', id: `author-${n}`, cls: '', name: who, rect: at(100, top, 110, 18) };
  const time = { type: 'Text', id: `timestamp-${n}`, cls: '', name: when, rect: at(218, top, 40, 18) };
  const wrapper = { type: 'Group', id: '', cls: '', name: '', rect: at(60, top - 4, 460, 68) };
  return {
    ok: true,
    v: 1,
    point: { x: 300 * scale, y: (top + 40) * scale },
    monitor: { x: 0, y: 0, w: width, h: height, scale },
    window: { cls: 'TeamsWebView', title: `${who} | Microsoft Teams`, process: 'ms-teams', rect: [0, 0, width, height] },
    path: [text, content, body, wrapper],
    anchorIndex: 1,
    subtree: { ...wrapper, children: [author, time, { ...body, children: [{ ...content, children: [text] }] }] },
    attempts: 1,
    ms: 12,
  };
}

const first = messageAt(1763993400002, 'Marina Duarte', '14:10', 'No extrato em PDF, o total precisa vir em negrito.', 100);
const second = messageAt(1763992920001, 'Carlos Lima', '14:02', 'Na aprovação em lote, mostra também quantos pedidos falharam.', 220);
let reads = 0;
const nextReading = () => (mode === 'many' && reads++ % 2 === 1 ? second : first);

if (mode === 'blind') say({ hello: 1, protocol: 1, reader: 'fake', os: 'test', uia: false, error: 'blocked on this computer' });
else if (mode !== 'mute') say({ hello: 1, protocol: 1, reader: 'fake', os: 'test', uia: true });

createInterface({ input: process.stdin })
  .on('line', (line) => {
    const command = JSON.parse(line);
    if (mode === 'crash') process.exit(3);
    if (mode === 'garbage') return void process.stdout.write('this is not json\n');
    if (command.cmd === 'wake') return say({ id: command.id, ok: true, windows: 1, ms: 1 });
    if (command.cmd === 'read') return mode === 'slow' ? undefined : say({ id: command.id, ...nextReading() });
    return say({ id: command.id, ok: false, error: 'exception', detail: `unknown command ${command.cmd}` });
  })
  .on('close', () => process.exit(0));
