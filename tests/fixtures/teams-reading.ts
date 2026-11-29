import type { ReadReply, UiNode } from '@shared/capture/protocol';

/**
 * Uma leitura no formato do que o Microsoft Teams expõe, montada a partir do que
 * as ferramentas públicas que leem o Teams usam: cada mensagem é um grupo com o
 * id `message-body-<n>`, e o autor, o texto e a hora dela levam o mesmo número.
 * É uma leitura de mentira até que leituras de um Teams de verdade sejam
 * adicionadas ao lado dela.
 */

const node = (type: string, id: string, name: string, rect: UiNode['rect'], children?: UiNode[]): UiNode => ({
  type,
  id,
  cls: id ? 'fui-ChatMessage' : '',
  name,
  rect,
  ...(children ? { children } : {}),
});

function message(n: number, top: number, author: string, time: string, text: string): UiNode {
  return node('Group', '', '', [420, top, 1100, 78], [
    node('Text', `author-${n}`, author, [470, top + 4, 110, 18]),
    node('Text', `timestamp-${n}`, time, [588, top + 4, 40, 18]),
    node('Group', `message-body-${n}`, `${author} ${text} ${time}`, [470, top + 26, 900, 44], [
      node('Group', `content-${n}`, '', [482, top + 32, 860, 32], [node('Text', '', text, [482, top + 32, 700, 20])]),
    ]),
  ]);
}

const FIRST = message(1763993400002, 300, 'Marina Duarte', '14:10', 'No extrato em PDF, o total precisa vir em negrito.');
const SECOND = message(1763993460003, 390, 'Marina Duarte', '14:11', 'E consegue colocar a data de emissão no rodapé?');
const LIST = node('List', 'chat-pane-list', 'Mensagens da conversa', [400, 120, 1140, 800], [FIRST, SECOND]);

const withoutChildren = ({ children: _children, ...rest }: UiNode): UiNode => rest;

/** Um clique no texto da primeira mensagem. */
export function teamsReading(overrides: Partial<ReadReply> = {}): ReadReply {
  const body = FIRST.children![2]!;
  const content = body.children![0]!;
  const text = content.children![0]!;
  return {
    ok: true,
    v: 1,
    point: { x: 600, y: 340 },
    monitor: { x: 0, y: 0, w: 1920, h: 1080, scale: 1 },
    window: { cls: 'TeamsWebView', title: 'Marina Duarte | Microsoft Teams', process: 'ms-teams', rect: [0, 0, 1920, 1040] },
    path: [text, content, body, FIRST, LIST].map(withoutChildren),
    anchorIndex: 1,
    subtree: FIRST,
    attempts: 1,
    ms: 180,
    ...overrides,
  };
}

/** A mesma conversa quando o leitor subiu demais e devolveu a lista inteira. */
export function teamsListReading(point: { x: number; y: number }): ReadReply {
  return teamsReading({ point, path: [withoutChildren(LIST)], anchorIndex: -1, subtree: LIST });
}
