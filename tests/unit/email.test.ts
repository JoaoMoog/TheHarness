import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import { teamsActions } from '@shared/application/tasks/teams';
import { migrate, toPersisted, toSnapshot } from '@shared/application/persisted';
import { ConnectError } from '@shared/application/ports';
import type { Services } from '@shared/application/ports';
import { cleanSubject, isAutomatedMail, isMailForMe, mailBatchOf, withoutQuoted } from '@shared/domain/tasks/email';
import type { MailMessage } from '@shared/domain/tasks/email';
import { forApproval } from '@shared/domain/control/room';
import * as connected from '@shared/domain/connections/connected-state';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { sampleMailMessages } from '@shared/adapters/sample/teams';
import { filesOfMail, isAutomatedHeaders, mailOf, mentionsMe } from '../../src/main/adapters/microsoft365/mail';

const NOW = new Date(2026, 11, 18, 10, 0);
const at = (minutesAgo: number): string => new Date(NOW.getTime() - minutesAgo * 60_000).toISOString();
const ME = { address: 'joao@empresa.com.br', name: 'João Silva' };

const mail = (patch: Partial<MailMessage> = {}): MailMessage => ({
  id: 'm1',
  conversationId: 'c1',
  subject: 'Erro na 2ª via',
  from: 'Carlos Lima',
  fromAddress: 'carlos@empresa.com.br',
  text: 'A 2ª via está saindo com o vencimento errado. Consegue ver?',
  at: at(5),
  toMe: true,
  recipients: 1,
  mentioned: false,
  ...patch,
});

describe('quais e-mails são para a pessoa', () => {
  it('entra o que marca com @ ou é para ela em "Para" numa lista curta', () => {
    expect(isMailForMe(mail(), ME)).toBe(true);
    expect(isMailForMe(mail({ toMe: false, recipients: 3 }), ME)).toBe(false);
    expect(isMailForMe(mail({ toMe: false, recipients: 30, mentioned: true }), ME)).toBe(true);
    // Para muita gente, é comunicado, não pedido: só se marcar a pessoa.
    expect(isMailForMe(mail({ recipients: 25 }), ME)).toBe(false);
  });

  it('fica de fora o que a própria pessoa mandou, robô, newsletter e resposta automática', () => {
    expect(isMailForMe(mail({ fromAddress: 'Joao@Empresa.com.br' }), ME)).toBe(false);
    expect(isMailForMe(mail({ fromAddress: 'no-reply@banco.com' }), ME)).toBe(false);
    expect(isMailForMe(mail({ fromAddress: 'naoresponda@banco.com' }), ME)).toBe(false);
    expect(isMailForMe(mail({ automated: true, mentioned: true }), ME)).toBe(false);
    expect(isAutomatedMail({ fromAddress: 'ana@empresa.com.br', subject: 'Resposta automática: Erro na 2ª via' })).toBe(true);
    expect(isAutomatedMail({ fromAddress: 'ana@empresa.com.br', subject: 'Aceito: Daily' })).toBe(true);
    expect(isAutomatedMail({ fromAddress: 'ana@empresa.com.br', subject: 'Erro na 2ª via' })).toBe(false);
  });

  it('o e-mail vira um pedido com o assunto, o texto e o link do Outlook', () => {
    const batch = mailBatchOf(mail({ subject: 'RE: FW: Erro na 2ª via', url: 'https://outlook.office.com/mail/x' }));
    expect(batch).toMatchObject({ source: 'email', chatId: 'c1', chatName: 'Erro na 2ª via', chatUrl: 'https://outlook.office.com/mail/x', from: 'Carlos Lima', messageIds: ['mail:m1'] });
    expect(batch.text).toBe('Erro na 2ª via\nA 2ª via está saindo com o vencimento errado. Consegue ver?');
    // Assunto que não diz nada não entra no texto.
    expect(mailBatchOf(mail({ subject: 'Dúvida' })).text).toBe('A 2ª via está saindo com o vencimento errado. Consegue ver?');
    expect(mailBatchOf(mail({ subject: 'Obrigado!', text: 'Valeu pela ajuda ontem!' })).text).toBe('Valeu pela ajuda ontem!');
    expect(cleanSubject('Res: ENC: Lote')).toBe('Lote');
  });

  it('tira a mensagem anterior citada e o aviso de confidencialidade', () => {
    const text = 'Pode corrigir hoje?\n\nDe: Ana Souza\nEnviado: segunda-feira\nPara: João\nAssunto: lote\n\nO lote falhou.';
    expect(withoutQuoted(text)).toBe('Pode corrigir hoje?');
    expect(withoutQuoted('Pode ver?\n-----Original Message-----\nantigo')).toBe('Pode ver?');
    expect(withoutQuoted('Pode ver?\nEm seg., 15 de dez. de 2026, Ana escreveu:\n> antigo')).toBe('Pode ver?');
    expect(withoutQuoted('Pode ver?\nEsta mensagem é confidencial e destinada...')).toBe('Pode ver?');
  });
});

describe('o Outlook pelo Graph', () => {
  it('lê a menção do Outlook (link mailto com id OWAAM) ou o @Nome no texto', () => {
    expect(mentionsMe('<p><a href="mailto:joao@empresa.com.br" id="OWAAM1234">@João Silva</a>, pode ver?</p>', ME)).toBe(true);
    expect(mentionsMe('<p><a href="mailto:joao@empresa.com.br">joao@empresa.com.br</a></p>', ME)).toBe(false);
    expect(mentionsMe('<p>@João, pode ver?</p>', ME)).toBe(true);
    expect(mentionsMe('<p>@Joãozinho, pode ver?</p>', ME)).toBe(false);
    // A menção sai do texto do pedido; a de outra pessoa fica.
    const html = '<p><a href="mailto:joao@empresa.com.br" id="OWAAM1">@João Silva</a>, pode ver o lote com <a href="mailto:ana@empresa.com.br" id="OWAAM2">@Ana</a>?</p>';
    const read = mailOf({ id: 'x', receivedDateTime: at(3), from: { emailAddress: { address: 'carla@empresa.com.br' } }, body: { contentType: 'html', content: html } }, ME, at(60));
    expect(read).toMatchObject({ mentioned: true, text: 'pode ver o lote com @Ana?' });
  });

  it('monta o e-mail: só o texto novo, quem está em Para, cabeçalho de lista e o link', () => {
    const message = mailOf(
      {
        id: 'AAMk1',
        conversationId: 'conv',
        subject: 'Lote',
        receivedDateTime: at(3),
        from: { emailAddress: { name: 'Ana Souza', address: 'ana@empresa.com.br' } },
        toRecipients: [{ emailAddress: { address: 'JOAO@empresa.com.br' } }],
        ccRecipients: [{ emailAddress: { address: 'carlos@empresa.com.br' } }],
        uniqueBody: { contentType: 'html', content: '<p>O lote <b>falhou</b>.</p><p>Pode ver?</p>' },
        webLink: 'https://outlook.office365.com/owa/?ItemID=AAMk1',
        internetMessageHeaders: [{ name: 'Precedence', value: 'bulk' }],
      },
      ME,
      at(60),
    );
    expect(message).toMatchObject({ id: 'AAMk1', from: 'Ana Souza', text: 'O lote falhou.\nPode ver?', toMe: true, recipients: 2, mentioned: false, automated: true, url: 'https://outlook.office365.com/owa/?ItemID=AAMk1' });
    // Rascunho, o que a pessoa mandou e o que é de antes da última leitura ficam de fora.
    expect(mailOf({ id: 'x', receivedDateTime: at(3), isDraft: true, from: { emailAddress: { address: 'a@b.c' } } }, ME, at(60))).toBeNull();
    expect(mailOf({ id: 'x', receivedDateTime: at(3), from: { emailAddress: { address: 'joao@empresa.com.br' } } }, ME, at(60))).toBeNull();
    expect(mailOf({ id: 'x', receivedDateTime: at(90), from: { emailAddress: { address: 'a@b.c' } } }, ME, at(60))).toBeNull();
    // Link de fora do Outlook não vai para a tela.
    expect(mailOf({ id: 'x', receivedDateTime: at(3), from: { emailAddress: { address: 'a@b.c' } }, webLink: 'https://evil.example/x' }, ME, at(60))?.url).toBeUndefined();
    expect(isAutomatedHeaders([{ name: 'Auto-Submitted', value: 'no' }])).toBe(false);
    expect(isAutomatedHeaders([{ name: 'List-Unsubscribe', value: '<mailto:x>' }])).toBe(true);
  });

  it('anexos: só arquivo de verdade, não a imagem da assinatura', () => {
    const files = filesOfMail('m 1', [
      { '@odata.type': '#microsoft.graph.fileAttachment', id: 'a1', name: 'titulos.xlsx', isInline: false },
      { '@odata.type': '#microsoft.graph.fileAttachment', id: 'a2', name: 'logo.png', isInline: true },
      { '@odata.type': '#microsoft.graph.itemAttachment', id: 'a3', name: 'Convite' },
    ]);
    expect(files).toEqual([{ name: 'titulos.xlsx', url: 'https://graph.microsoft.com/v1.0/me/messages/m%201/attachments/a1/$value' }]);
  });
});

/** O app de exemplo, com o Microsoft 365 conectado e o Outlook de mentira. */
function host(options: { messages?: MailMessage[]; services?: Partial<Services>; teams?: boolean } = {}) {
  const messages = options.messages ?? sampleMailMessages(NOW);
  const fakes = createFakeServices({ delayMs: 0, projects: () => [], mailMessages: () => messages });
  const services: Services = { ...fakes, ...options.services };
  const start = buildSampleSnapshot(NOW);
  let snapshot: Snapshot = connected.patchConnection({ ...start, inbox: [] }, 'calendar', { status: 'connected', detail: '', account: 'voce@empresa.com.br' });
  snapshot = connected.patchConnection(snapshot, 'teams', { status: options.teams ? 'connected' : 'disconnected', detail: '' });
  const received: string[] = [];
  let id = 0;
  const actions = teamsActions({
    read: () => snapshot,
    write: (next) => (snapshot = next),
    context: () => ({ now: NOW.toISOString(), newId: (prefix) => `${prefix}-${++id}` }),
    services,
    received: (inboxId) => received.push(inboxId),
    createCard: async () => undefined,
  });
  return { actions, get: () => snapshot, received };
}

describe('o agente do e-mail', () => {
  it('só o e-mail que marca a pessoa e pede algo vira pedido, com o link do Outlook', async () => {
    const app = host();
    await app.actions.refreshTeams();
    const inbox = app.get().inbox;
    expect(inbox).toHaveLength(1);
    expect(inbox[0]).toMatchObject({ source: 'email', from: 'Fernanda Castro', messageIds: ['mail:ml-1'], chat: { name: 'Boletos com juros em dobro', url: 'https://outlook.office.com/mail/inbox/id/ml-1' } });
    // O e-mail não leva o id da conversa: a conversa com o Maestro só responde no Teams.
    expect(inbox[0]!.chat).not.toHaveProperty('id');
    expect(inbox[0]!.suggestion?.dueOn).toBeDefined();
    // Agradecimento, robô e comunicado para todos não ficam guardados.
    expect(JSON.stringify(inbox)).not.toMatch(/Valeu|fatura|refeitório/);
    const login = app.get().connections.find((connection) => connection.id === 'calendar')!;
    expect(login.mailReadAt).toBe(at(2));

    // A próxima leitura não traz de novo o que já entrou; o pedido aparece em "Para aprovar".
    await app.actions.refreshTeams();
    expect(app.get().inbox).toHaveLength(1);
    expect(forApproval(app.get(), NOW, null).some((item) => item.kind === 'request')).toBe(true);

    // Depois de reabrir o app, a leitura continua de onde parou.
    const reopened = toSnapshot(migrate(JSON.parse(JSON.stringify(toPersisted(app.get())))), [], new Set(['calendar', 'teams']));
    expect(reopened.inbox[0]).toMatchObject({ source: 'email', chat: { url: 'https://outlook.office.com/mail/inbox/id/ml-1' } });
    expect(reopened.connections.find((connection) => connection.id === 'calendar')).toMatchObject({ mailReadAt: at(2) });
  });

  it('sem Mail.Read, o cartão diz o que falta e o app para de perguntar', async () => {
    let asked = 0;
    const app = host({
      services: {
        mail: {
          async messagesSince() {
            asked++;
            throw new ConnectError('mail-no-read', 'forbidden');
          },
        },
      },
    });
    await expect(app.actions.refreshTeams()).rejects.toThrow();
    expect(app.get().connections.find((connection) => connection.id === 'calendar')).toMatchObject({ status: 'connected', mailBlocked: true });
    await app.actions.refreshTeams();
    expect(asked).toBe(1);
  });

  it('desconectado o Microsoft 365, não lê nada', async () => {
    const fakes = createFakeServices({ delayMs: 0, projects: () => [], mailMessages: () => sampleMailMessages(NOW) });
    let snapshot: Snapshot = connected.patchConnection({ ...buildSampleSnapshot(NOW), inbox: [] }, 'calendar', { status: 'disconnected', detail: '' });
    snapshot = connected.patchConnection(snapshot, 'teams', { status: 'disconnected', detail: '' });
    const actions = teamsActions({
      read: () => snapshot,
      write: (next) => (snapshot = next),
      context: () => ({ now: NOW.toISOString(), newId: (prefix) => `${prefix}-1` }),
      services: fakes,
      received: () => undefined,
      createCard: async () => undefined,
    });
    await actions.refreshTeams();
    expect(snapshot.inbox).toHaveLength(0);
  });
});
