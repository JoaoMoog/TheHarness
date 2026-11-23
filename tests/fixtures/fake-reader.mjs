// A stand-in for the Windows screen reader. It speaks the same line-by-line
// protocol but looks at no screen: it always "sees" the same chat message.
// FAKE_READER picks how it behaves, to rehearse what can go wrong:
//   ok (default)  answers properly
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

const N = 1763993400002;
const text = { type: 'Text', id: '', cls: '', name: 'No extrato em PDF, o total precisa vir em negrito.', rect: at(112, 132, 360, 20) };
const content = { type: 'Group', id: `content-${N}`, cls: 'fui-ChatMessage__content', name: '', rect: at(112, 132, 380, 24) };
const body = { type: 'Group', id: `message-body-${N}`, cls: 'fui-ChatMessage__body', name: '', rect: at(100, 124, 400, 36) };
const author = { type: 'Text', id: `author-${N}`, cls: '', name: 'Marina Duarte', rect: at(100, 100, 110, 18) };
const time = { type: 'Text', id: `timestamp-${N}`, cls: '', name: '14:10', rect: at(218, 100, 40, 18) };
const wrapper = { type: 'Group', id: '', cls: '', name: '', rect: at(60, 96, 460, 68) };

const reading = {
  ok: true,
  v: 1,
  point: { x: 300 * scale, y: 140 * scale },
  monitor: { x: 0, y: 0, w: width, h: height, scale },
  window: { cls: 'TeamsWebView', title: 'Marina Duarte | Microsoft Teams', process: 'ms-teams', rect: [0, 0, width, height] },
  path: [text, content, body, wrapper],
  anchorIndex: 1,
  subtree: { ...wrapper, children: [author, time, { ...body, children: [{ ...content, children: [text] }] }] },
  attempts: 1,
  ms: 12,
};

if (mode === 'blind') say({ hello: 1, protocol: 1, reader: 'fake', os: 'test', uia: false, error: 'blocked on this computer' });
else if (mode !== 'mute') say({ hello: 1, protocol: 1, reader: 'fake', os: 'test', uia: true });

createInterface({ input: process.stdin })
  .on('line', (line) => {
    const command = JSON.parse(line);
    if (mode === 'crash') process.exit(3);
    if (mode === 'garbage') return void process.stdout.write('this is not json\n');
    if (command.cmd === 'wake') return say({ id: command.id, ok: true, windows: 1, ms: 1 });
    if (command.cmd === 'read') return mode === 'slow' ? undefined : say({ id: command.id, ...reading });
    return say({ id: command.id, ok: false, error: 'exception', detail: `unknown command ${command.cmd}` });
  })
  .on('close', () => process.exit(0));
