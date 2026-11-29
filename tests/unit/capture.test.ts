import { describe, expect, it } from 'vitest';
import { combinePieces, inReadingOrder } from '@shared/capture/combine';
import { DEFAULT_BOX, cropAroundPoint, cropForElement, markAroundPoint, markForElement } from '@shared/capture/crop';
import { parseReading } from '@shared/capture/parse';
import type { ReadReply, UiNode } from '@shared/capture/protocol';
import { redactReading, redactText } from '@shared/capture/redact';
import { whereFiled } from '@shared/rules/request';
import { buildSampleSnapshot } from '@shared/sample/snapshot';
import { teamsListReading, teamsReading } from '../fixtures/teams-reading';

describe('entendendo o que foi clicado', () => {
  it('lê uma mensagem de chat: quem escreveu, o que diz e onde está', () => {
    expect(parseReading(teamsReading())).toEqual({
      text: 'No extrato em PDF, o total precisa vir em negrito.',
      from: 'Marina Duarte',
      // A linha do autor e o texto juntos, para que o print mostre quem disse.
      rect: [470, 304, 900, 66],
      how: 'message',
      // O número que o chat deu à mensagem: pegá-la de novo é reconhecido.
      messageId: '1763993400002',
    });
  });

  it('pega a mensagem que está sob o mouse quando vieram várias', () => {
    expect(parseReading(teamsListReading({ x: 600, y: 430 })).text).toBe('E consegue colocar a data de emissão no rodapé?');
    expect(parseReading(teamsListReading({ x: 600, y: 340 })).text).toBe('No extrato em PDF, o total precisa vir em negrito.');
  });

  it('reconhece a mensagem quando o clique caiu no nome de quem a escreveu', () => {
    const reading = teamsReading();
    const author = reading.subtree!.children![0]!;
    const clicked = parseReading({ ...reading, point: { x: 500, y: 310 }, path: [author, ...reading.path.slice(3)], anchorIndex: 0 });
    expect(clicked).toMatchObject({ from: 'Marina Duarte', text: 'No extrato em PDF, o total precisa vir em negrito.' });
  });

  it('usa o nome inteiro da mensagem quando falta a parte do texto', () => {
    const reading = teamsReading();
    const strip = (node: UiNode): UiNode => ({
      ...node,
      children: node.children?.filter((child) => !child.id.startsWith('content-')).map(strip),
    });
    const parsed = parseReading({ ...reading, subtree: strip(reading.subtree!), path: reading.path.slice(2) });
    expect(parsed.how).toBe('message');
    expect(parsed.text).toContain('o total precisa vir em negrito');
  });

  it('encontra quem escreveu e o texto quando a mensagem é um elemento só, com texto solto dentro', () => {
    // Algumas páginas dão id só à mensagem: o nome falado dela junta quem, o quê e quando.
    const said = 'No extrato em PDF, o total precisa vir em negrito.';
    const text: UiNode = { type: 'Text', id: '', cls: '', name: said, rect: [482, 332, 700, 20] };
    const body: UiNode = {
      type: 'Group',
      id: 'message-body-1001',
      cls: '',
      name: `Marina Duarte ${said} 14:10.`,
      rect: [470, 326, 900, 44],
      children: [text],
    };
    const { children: _inside, ...bodyAlone } = body;
    const reading: ReadReply = { ...teamsReading(), path: [text, bodyAlone], anchorIndex: 1, subtree: body };
    expect(parseReading(reading)).toEqual({ text: said, from: 'Marina Duarte', rect: [470, 326, 900, 44], how: 'message', messageId: '1001' });

    // Um nome falado que não começa com alguém deixa o autor em aberto, em vez de chutar.
    const nameless: UiNode = { ...body, name: said };
    expect(parseReading({ ...reading, subtree: nameless, path: [text, { ...bodyAlone, name: said }] })).toEqual({
      text: said,
      rect: [470, 326, 900, 44],
      how: 'message',
      messageId: '1001',
    });
  });

  it('pega o nome de qualquer outra coisa clicada, desde que não seja metade da tela', () => {
    const paragraph: UiNode = { type: 'Text', id: '', cls: '', name: '  Trocar o texto do botão.\r\n', rect: [100, 200, 400, 20] };
    const page: UiNode = { type: 'Document', id: '', cls: '', name: 'Uma página inteira', rect: [0, 0, 1920, 1000] };
    const base: ReadReply = { ...teamsReading(), anchorIndex: -1, subtree: null };

    expect(parseReading({ ...base, path: [paragraph, page] })).toEqual({
      text: 'Trocar o texto do botão.',
      rect: [100, 200, 400, 20],
      how: 'named',
    });
    // Numa tela grande, o título de uma janela pequena continua não sendo algo que alguém escreveu.
    const title: UiNode = { type: 'Pane', id: '', cls: 'RootView', name: 'Conversa | Programa', rect: [48, 71, 884, 521] };
    const small = { cls: 'Chrome_WidgetWin_1', title: 'Conversa | Programa', process: 'programa', rect: [40, 40, 900, 560] as [number, number, number, number] };
    const big = { x: 0, y: 0, w: 3840, h: 2160, scale: 1 };
    expect(parseReading({ ...base, monitor: big, window: small, path: [{ ...paragraph, name: '' }, title] })).toEqual({ text: '', how: 'nothing' });
    expect(parseReading({ ...base, monitor: big, window: small, path: [paragraph, title] }).how).toBe('named');

    // Nada pequeno tem nome: o nome da própria página não é o que a pessoa quis dizer.
    const unnamed: UiNode = { ...paragraph, name: '' };
    expect(parseReading({ ...base, path: [unnamed, page] })).toEqual({ text: '', how: 'nothing' });
    expect(parseReading({ ...base, path: [] })).toEqual({ text: '', how: 'nothing' });
  });
});

describe('onde recortar o print', () => {
  const fullHd = { width: 1920, height: 1080 };

  it('recorta o elemento medido com uma pequena folga em volta', () => {
    expect(cropForElement([470, 304, 900, 66], { x: 0, y: 0, w: 1920, h: 1080 }, fullHd)).toEqual({ x: 460, y: 294, width: 920, height: 86 });
  });

  it('cai no mesmo lugar num segundo monitor e com zoom', () => {
    // Um monitor à direita do primeiro: a origem dele é descontada.
    expect(cropForElement([2390, 304, 900, 66], { x: 1920, y: 0, w: 1920, h: 1080 }, fullHd)).toEqual({ x: 460, y: 294, width: 920, height: 86 });
    // A imagem saiu com metade da resolução do monitor.
    expect(cropForElement([470, 304, 900, 66], { x: 0, y: 0, w: 1920, h: 1080 }, { width: 960, height: 540 })).toEqual({ x: 230, y: 147, width: 460, height: 43 });
  });

  it('nunca recorta fora da imagem, e recusa o que não está nela', () => {
    expect(cropForElement([-50, 1040, 400, 200], { x: 0, y: 0, w: 1920, h: 1080 }, fullHd)).toEqual({ x: 0, y: 1030, width: 360, height: 50 });
    expect(cropForElement([3000, 304, 900, 66], { x: 0, y: 0, w: 1920, h: 1080 }, fullHd)).toBeNull();
    expect(cropForElement([0, 0, 10, 10], { x: 0, y: 0, w: 0, h: 0 }, fullHd)).toBeNull();
  });

  it('recorta uma caixa em volta do clique quando nada pôde ser medido', () => {
    expect(cropAroundPoint({ x: 960, y: 540 }, fullHd, fullHd)).toEqual({ x: 580, y: 410, ...DEFAULT_BOX });
    // Perto de um canto, a caixa desliza para ficar inteira.
    expect(cropAroundPoint({ x: 5, y: 5 }, fullHd, fullHd)).toEqual({ x: 0, y: 0, ...DEFAULT_BOX });
    expect(cropAroundPoint({ x: 1915, y: 1075 }, fullHd, fullHd)).toEqual({ x: 1160, y: 820, ...DEFAULT_BOX });
    // Com zoom de 150%, a imagem tem mais pixels do que a tela tem unidades.
    expect(cropAroundPoint({ x: 640, y: 360 }, { width: 1280, height: 720 }, fullHd)).toEqual({ x: 390, y: 345, width: 1140, height: 390 });
  });
});

describe('marcando na camada as mensagens pegas', () => {
  const fullHd = { width: 1920, height: 1080 };

  it('marca a mensagem onde ela está, nas unidades em que a camada é medida', () => {
    expect(markForElement([470, 304, 900, 66], { x: 0, y: 0, w: 1920, h: 1080 }, fullHd)).toEqual({ x: 466, y: 300, width: 908, height: 74 });
  });

  it('cai na mesma mensagem num segundo monitor e com zoom de 150%', () => {
    // O leitor mede nos pixels do próprio monitor; a camada, nas unidades que as janelas usam.
    expect(markForElement([2390, 304, 900, 66], { x: 1920, y: 0, w: 1920, h: 1080 }, fullHd)).toEqual({ x: 466, y: 300, width: 908, height: 74 });
    expect(markForElement([705, 456, 900, 99], { x: 0, y: 0, w: 1920, h: 1080 }, { width: 1280, height: 720 })).toEqual({
      x: 466,
      y: 300,
      width: 608,
      height: 74,
    });
  });

  it('marca a caixa de onde o print é recortado quando nada pôde ser lido', () => {
    expect(markAroundPoint({ x: 960, y: 540 }, fullHd)).toEqual({ x: 580, y: 410, ...DEFAULT_BOX });
    expect(markAroundPoint({ x: 5, y: 5 }, { width: 1280, height: 720 })).toEqual({ x: 0, y: 0, ...DEFAULT_BOX });
  });
});

describe('várias mensagens, um pedido', () => {
  const at = (top: number, left = 100, display = 0) => ({ display, top, left });

  it('põe as mensagens na ordem de leitura, seja qual for a ordem em que foram clicadas', () => {
    const picked = [
      { text: 'E a data no rodapé?', from: 'Marina Duarte', messageId: '3', at: at(400) },
      { text: 'O total precisa vir em negrito.', from: 'Marina Duarte', messageId: '2', at: at(300) },
      // Numa tela à esquerda das outras: é lida primeiro.
      { text: 'Bom dia!', from: 'Marina Duarte', messageId: '1', at: at(900, 100, -1920) },
    ];
    expect(inReadingOrder(picked).map((piece) => piece.messageId)).toEqual(['1', '2', '3']);
  });

  it('escreve as mensagens como um chat copiado: quem pediu primeiro, sem nome; os outros, com o nome', () => {
    expect(
      combinePieces([
        { text: 'No extrato em PDF, o total precisa vir em negrito.', from: 'Marina Duarte', messageId: '2', at: at(300) },
        { text: 'Isso entra na sprint?', from: 'Carlos Lima', messageId: '4', at: at(500) },
        { text: 'E consegue colocar a data de emissão no rodapé?', from: 'marina duarte', messageId: '3', at: at(400) },
      ]),
    ).toEqual({
      text: 'No extrato em PDF, o total precisa vir em negrito.\nE consegue colocar a data de emissão no rodapé?\nCarlos Lima: Isso entra na sprint?',
      from: 'Marina Duarte',
      messageIds: ['2', '3', '4'],
    });
  });

  it('conta uma vez só uma mensagem pega duas vezes, e deixa fora do texto um print sem palavras', () => {
    expect(
      combinePieces([
        { text: 'O total precisa vir em negrito.', from: 'Marina Duarte', messageId: '2', at: at(300) },
        { text: 'O total precisa vir em negrito.', from: 'Marina Duarte', messageId: '2', at: at(300) },
        { text: '', at: at(600) },
      ]),
    ).toEqual({ text: 'O total precisa vir em negrito.', from: 'Marina Duarte', messageIds: ['2'] });
    expect(combinePieces([{ text: '', at: at(1) }])).toEqual({ text: '', messageIds: [] });
  });

  it('sabe para onde foi uma mensagem pega antes: a Caixa de entrada, uma pendência ou uma tarefa', () => {
    const sample = buildSampleSnapshot(new Date(2026, 10, 25, 9, 30));
    const snapshot = {
      inbox: [{ ...sample.inbox[0]!, messageIds: ['10'] }],
      pending: [{ ...sample.pending[0]!, messageIds: ['20'] }],
      tasks: [
        {
          ...sample.tasks[0]!,
          origin: { request: { id: 'in-9', text: 'x', source: 'teams' as const, receivedAt: '', messageIds: ['30'] }, draftBy: 'ai' as const, automatic: true, createdAt: '' },
        },
      ],
    };
    expect(whereFiled(snapshot, '10')).toEqual({ kind: 'request', id: sample.inbox[0]!.id });
    expect(whereFiled(snapshot, '20')).toEqual({ kind: 'pending', id: sample.pending[0]!.id, taskId: sample.pending[0]!.taskId });
    expect(whereFiled(snapshot, '30')).toEqual({ kind: 'task', taskId: sample.tasks[0]!.id });
    expect(whereFiled(snapshot, '40')).toBeUndefined();
  });
});

describe('uma leitura que pode ser enviada com segurança', () => {
  it('mantém a forma das palavras e nada do que elas dizem', () => {
    expect(redactText('Marina Duarte: o total é R$ 1.250,00 — às 14:10!')).toBe('Xxxxxx Xxxxxx: x xxxxx x X$ 9.999,99 — xx 99:99!');
  });

  it('esconde nomes e títulos, mas mantém ids, classes e posições', () => {
    const original = teamsReading();
    const redacted = redactReading(original);
    const json = JSON.stringify(redacted);

    expect(json).not.toContain('Marina');
    expect(json).not.toContain('negrito');
    expect(json).toContain('message-body-1763993400002');
    expect(json).toContain('fui-ChatMessage');
    expect(redacted.window).toMatchObject({ cls: 'TeamsWebView', process: 'ms-teams', title: 'Xxxxxx Xxxxxx | Xxxxxxxxx Xxxxx' });
    expect(redacted.subtree?.children?.[0]).toMatchObject({ id: 'author-1763993400002', name: 'Xxxxxx Xxxxxx', rect: [470, 304, 110, 18] });
    // O que foi lido continua sendo entendido igual, para que um problema possa ser reproduzido com ele.
    expect(parseReading(redacted)).toMatchObject({ how: 'message', from: 'Xxxxxx Xxxxxx', rect: parseReading(original).rect });
    // O original fica intacto.
    expect(original.window?.title).toBe('Marina Duarte | Microsoft Teams');
  });
});
