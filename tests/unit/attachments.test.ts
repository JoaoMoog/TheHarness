import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { Services } from '@shared/application/ports';
import { spokenCardsActions } from '@shared/application/tasks/spoken-cards';
import { acceptedFile, cleanFileName, fileKindOf, readFiles, sizeLabel, typeOfFile } from '@shared/domain/tasks/attachments';
import { imagesInUse } from '@shared/domain/tasks/images';
import { batchMessages } from '@shared/domain/tasks/teams';
import { readStoredDraft, storableDraft } from '@shared/domain/tasks/spoken-cards';
import { addInboxItem, convertInboxItem, originOf } from '@shared/domain/tasks/transitions';
import { migrate, toPersisted, toSnapshot } from '@shared/application/persisted';
import { createFakeServices, memoryImageStore } from '@shared/adapters/sample/fake-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { filesOfMessage, messageOf, sharedFileUrl } from '../../src/main/adapters/microsoft365/teams';

const NOW = new Date(2026, 11, 17, 19, 40);
const b64 = (text: string): string => btoa(text);

describe('o que o Maestro guarda como anexo', () => {
  it('aceita documentos, planilhas, logs e zip; recusa o que se executa', () => {
    for (const name of ['contrato.pdf', 'precos.XLSX', 'erro.log', 'dump.json', 'pacote.zip', 'tela.png']) expect(acceptedFile(name)).toBe(true);
    for (const name of ['setup.exe', 'script.ps1', 'atalho.lnk', 'semextensao', 'pagina.html']) expect(acceptedFile(name)).toBe(false);
  });

  it('o nome fica sem pasta e sem caracteres que o Windows recusa', () => {
    expect(cleanFileName('C:\\Users\\joao\\Desktop\\relatório: final?.pdf')).toBe('relatório final.pdf');
    expect(cleanFileName('../../etc/passwd.txt')).toBe('passwd.txt');
    expect(cleanFileName('')).toBe('anexo');
    expect(cleanFileName(`${'a'.repeat(300)}.xlsx`).endsWith('.xlsx')).toBe(true);
  });

  it('tipo, ícone e tamanho para a tela', () => {
    expect(typeOfFile('a.pdf')).toBe('application/pdf');
    expect(typeOfFile('a.csv', 'text/csv')).toBe('text/csv');
    expect(fileKindOf('a.xlsx')).toBe('sheet');
    expect(fileKindOf('a.log')).toBe('text');
    expect(fileKindOf('a.zip')).toBe('archive');
    expect(sizeLabel(1_234_567)).toBe('1,2 MB');
    expect(sizeLabel(340_000)).toBe('340 KB');
  });

  it('lido de volta do disco, só o que tem forma de anexo (com arquivo ou com link https)', () => {
    const read = readFiles([
      { src: 'harness-img://anexos/a.pdf', name: 'a.pdf', type: 'application/pdf', size: 10 },
      { name: 'b.xlsx', url: 'https://empresa.sharepoint.com/b.xlsx' },
      { name: 'c.pdf', url: 'http://inseguro/c.pdf' },
      { src: 'x' },
      'lixo',
    ]);
    expect(read?.map((file) => file.name)).toEqual(['a.pdf', 'b.xlsx']);
    expect(readFiles([])).toBeUndefined();
  });
});

describe('o anexo acompanha o pedido até a tarefa', () => {
  const file = { src: 'harness-img://anexos/1.pdf', name: 'contrato.pdf', type: 'application/pdf', size: 1000 };
  const context = { now: NOW.toISOString(), newId: (prefix: string) => `${prefix}-1` };

  it('guardado no pedido, vai para a tarefa e continua em uso (não é apagado)', () => {
    const base = buildSampleSnapshot(NOW);
    const { snapshot, result } = addInboxItem(base, { text: 'Assinar o contrato novo', source: 'other', files: [file] }, context);
    expect(result.files).toEqual([file]);
    expect(imagesInUse(snapshot).has(file.src)).toBe(true);
    expect(originOf(result, { draftBy: 'person', automatic: false }, NOW.toISOString()).request.files).toEqual([file]);
    const converted = convertInboxItem(snapshot, result.id, { title: 'Contrato', summary: '', acceptance: [] }, context);
    const task = converted.result;
    expect(task?.origin?.request.files).toEqual([file]);
    expect(imagesInUse(converted.snapshot).has(file.src)).toBe(true);
  });

  it('sobrevive a fechar e abrir o app', () => {
    const base = buildSampleSnapshot(NOW);
    const { snapshot } = addInboxItem(base, { text: 'Ver a planilha', source: 'other', files: [file, { name: 'b.xlsx', type: '', size: 0, url: 'https://empresa.sharepoint.com/b.xlsx' }] }, context);
    const again = toSnapshot(migrate(JSON.parse(JSON.stringify(toPersisted(snapshot)))));
    expect(again.inbox[0]?.files?.map((each) => each.name)).toEqual(['contrato.pdf', 'b.xlsx']);
  });

  it('o rascunho guardado em "Para aprovar" leva os anexos', () => {
    const stored = readStoredDraft(JSON.parse(JSON.stringify(storableDraft({ said: 'x', cards: [{ id: 'c1', title: 'X', summary: '', acceptance: [], type: '' }], by: 'ai', goes: 'azure', types: [], parents: [], files: [file] }))));
    expect(stored?.files).toEqual([file]);
  });
});

describe('arquivos do Teams', () => {
  const chat = { id: 'chat-1', topic: 'Time de Boletos', chatType: 'group' };
  const at = '2026-12-17T19:00:00Z';

  it('o anexo "reference" do SharePoint vira arquivo; endereço de fora não', () => {
    const files = filesOfMessage([
      { contentType: 'reference', name: 'erro.log', contentUrl: 'https://empresa-my.sharepoint.com/personal/marina/Documents/Microsoft Teams Chat Files/erro.log' },
      { contentType: 'reference', name: 'virus.pdf', contentUrl: 'https://outro-site.com/virus.pdf' },
      { contentType: 'messageReference', id: '123' },
    ]);
    expect(files).toEqual([{ name: 'erro.log', url: 'https://empresa-my.sharepoint.com/personal/marina/Documents/Microsoft Teams Chat Files/erro.log' }]);
  });

  it('uma mensagem só com arquivo conta, e se junta ao texto da mesma pessoa', () => {
    const fileOnly = messageOf(
      { id: 'm2', createdDateTime: '2026-12-17T19:01:00Z', messageType: 'message', from: { user: { id: 'u1', displayName: 'Marina' } }, body: { contentType: 'html', content: '<attachment id="a1"></attachment>' }, attachments: [{ id: 'a1', contentType: 'reference', name: 'precos.xlsx', contentUrl: 'https://empresa.sharepoint.com/sites/x/precos.xlsx' }] },
      chat,
      'eu',
      '2026-12-17T18:00:00Z',
    );
    expect(fileOnly?.files).toEqual([{ name: 'precos.xlsx', url: 'https://empresa.sharepoint.com/sites/x/precos.xlsx' }]);
    const batches = batchMessages([
      { id: 'm1', chatId: 'chat-1', chatName: 'Time de Boletos', from: 'Marina', text: 'Pode atualizar os preços com essa planilha?', at },
      fileOnly!,
    ]);
    expect(batches).toHaveLength(1);
    expect(batches[0]?.files?.map((file) => file.name)).toEqual(['precos.xlsx']);
  });

  it('o link vira o endereço do Graph que baixa o arquivo compartilhado', () => {
    const url = sharedFileUrl('https://empresa.sharepoint.com/a b.pdf');
    expect(url.startsWith('https://graph.microsoft.com/v1.0/shares/u!')).toBe(true);
    expect(url.endsWith('/driveItem/content')).toBe(true);
    expect(url.split('u!')[1]!.split('/')[0]).not.toMatch(/[=+]/);
  });
});

describe('o "Criar" leva os anexos ao card', () => {
  function setup() {
    const base = createFakeServices({ delayMs: 0, projects: () => buildSampleSnapshot(NOW).azureProjects });
    const attached: Array<{ id: number; name: string; size: number }> = [];
    const comments: Array<{ id: number; text: string }> = [];
    const services: Services = {
      ...base,
      images: memoryImageStore(),
      azure: {
        ...base.azure!,
        async attachFile(org, project, id, file) {
          attached.push({ id, name: file.name, size: file.data.length });
          return base.azure!.attachFile!(org, project, id, file);
        },
        async saveComment(org, project, id, text, commentId) {
          comments.push({ id, text });
          return base.azure!.saveComment(org, project, id, text, commentId);
        },
      },
    };
    let snapshot: Snapshot = buildSampleSnapshot(NOW);
    let sequence = 0;
    const actions = spokenCardsActions({
      read: () => snapshot,
      write: (next) => {
        snapshot = next;
      },
      context: () => ({ now: NOW.toISOString(), newId: (prefix: string) => `${prefix}-${++sequence}` }),
      services,
      addRequest: async () => ({ id: 'in-x' }),
      refreshCards: async () => undefined,
      linkCard: async () => undefined,
    });
    return { actions, attached, comments };
  }

  it('o print fica print; o PDF vira anexo; o que não é aceito volta null', async () => {
    const { actions } = setup();
    const png = await actions.saveAttachment({ name: 'tela.png', type: 'image/png', data: b64('\x89PNG....') });
    expect(png?.image?.src).toMatch(/^data:image\/png/);
    const pdf = await actions.saveAttachment({ name: 'C:\\temp\\contrato.pdf', type: 'application/pdf', data: b64('%PDF-1.7') });
    expect(pdf?.file).toMatchObject({ name: 'contrato.pdf', type: 'application/pdf', size: 8 });
    expect(await actions.saveAttachment({ name: 'setup.exe', type: 'application/octet-stream', data: b64('MZ') })).toBeNull();
  });

  it('o arquivo vai anexado ao primeiro card com o nome original; o que só tem link vira comentário', async () => {
    const { actions, attached, comments } = setup();
    const pdf = await actions.saveAttachment({ name: 'contrato.pdf', type: 'application/pdf', data: b64('%PDF-1.7 conteudo') });
    const link = { name: 'precos.xlsx', type: '', size: 0, url: 'https://empresa.sharepoint.com/precos.xlsx' };
    const draft = await actions.understandSpokenCards({ text: 'registra uma atividade para mim de revisão do contrato', files: [pdf!.file!, link] });
    expect(draft.files?.map((file) => file.name)).toEqual(['contrato.pdf', 'precos.xlsx']);
    const result = await actions.createSpokenCards(draft);
    expect(result.problem).toBeUndefined();
    const first = result.created.find((each) => each.cardId !== undefined && !each.child)!;
    expect(attached).toEqual([{ id: first.cardId!, name: 'contrato.pdf', size: 17 }]);
    const linkComment = comments.find((each) => each.text.includes('precos.xlsx'));
    expect(linkComment?.id).toBe(first.cardId);
    expect(linkComment?.text).toContain('href="https://empresa.sharepoint.com/precos.xlsx"');
  });
});
