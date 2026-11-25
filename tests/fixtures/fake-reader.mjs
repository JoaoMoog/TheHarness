// A stand-in for the Windows screen reader. It speaks the same line-by-line
// protocol but looks at no screen: it "sees" a chat message made up here.
// FAKE_READER picks how it behaves, to rehearse what can go wrong:
//   ok (default)  answers properly, always with the same message
//   many          answers properly, one message and then another, in turns
//   slow          never answers a read
//   garbage       answers with something that is not JSON
//   crash         dies at the first command
//   blind         starts, but says it cannot see other windows
//   mute          never says hello
// FAKE_READER_MONITOR is the size of the screen it pretends to look at, and
// FAKE_READER_SCALE multiplies every position, as on a screen with zoom.
import { createInterface } from 'node:readline';

const mode = process.env.FAKE_READER ?? 'ok';
const [width, height] = (process.env.FAKE_READER_MONITOR ?? '1280x800').split('x').map(Number);
const say = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);

const scale = Number(process.env.FAKE_READER_SCALE ?? 1);
const at = (...rect) => rect.map((value) => value * scale);

/** What the reader says about a chat message whose author line starts `top` pixels down the screen. */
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
