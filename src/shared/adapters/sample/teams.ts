import type { TeamsMessage } from '../../domain/tasks/teams';
import type { MailMessage } from '../../domain/tasks/email';

/**
 * As conversas do Teams de mentira: o que chega logo depois de conectar, no
 * protótipo e nos testes. Uma mensagem que é pedido de defeito, uma conversa
 * que não é pedido e um pedido grande, novo, em duas mensagens seguidas.
 */
export function sampleTeamsMessages(now: Date): TeamsMessage[] {
  const ago = (minutes: number): string => new Date(now.getTime() - minutes * 60_000).toISOString();
  const url = (id: string): string => `https://teams.microsoft.com/l/chat/${encodeURIComponent(id)}/0`;
  return [
    {
      id: 'tm-1',
      chatId: '19:carlos',
      chatName: 'Carlos Lima',
      chatUrl: url('19:carlos'),
      from: 'Carlos Lima',
      text: 'Bom dia! A 2ª via do boleto está saindo com a data de vencimento errada desde ontem. Consegue dar uma olhada?',
      at: ago(12),
    },
    { id: 'tm-2', chatId: '19:time', chatName: 'Time de Pagamentos', group: true, chatUrl: url('19:time'), from: 'Ana Souza', text: 'valeu, pessoal!', at: ago(9) },
    {
      id: 'tm-3',
      chatId: '19:paula',
      chatName: 'Paula Reis',
      chatUrl: url('19:paula'),
      from: 'Paula Reis',
      text: 'Oi! Precisamos de um relatório novo de inadimplência por região para o comitê.',
      at: ago(6),
    },
    {
      id: 'tm-4',
      chatId: '19:paula',
      chatName: 'Paula Reis',
      chatUrl: url('19:paula'),
      from: 'Paula Reis',
      text: 'Com filtro por mês e exportação para Excel. Dá para planejar para as próximas semanas?',
      at: ago(5),
    },
  ];
}

/** As conversas em grupo do Teams de mentira, para escolher o grupo de homologação. */
export const SAMPLE_GROUP_CHATS = [
  { id: '19:homolog-pagamentos@thread.v2', name: 'Homologação - Pagamentos', members: 9, lastMessageAt: '2026-12-12T10:40:00Z' },
  { id: '19:time@thread.v2', name: 'Time de Pagamentos', members: 6, lastMessageAt: '2026-12-12T09:12:00Z' },
  { id: '19:comite@thread.v2', name: 'Comitê de crédito', members: 14, lastMessageAt: '2026-12-11T18:05:00Z' },
];

/**
 * Os e-mails do Outlook de mentira (18/12): um pedido que marca a pessoa com @,
 * um e-mail com ela em "Para" que só agradece, um aviso automático e uma cópia
 * para muita gente. Só o primeiro vira pedido.
 */
export function sampleMailMessages(now: Date): MailMessage[] {
  const ago = (minutes: number): string => new Date(now.getTime() - minutes * 60_000).toISOString();
  const url = (id: string): string => `https://outlook.office.com/mail/inbox/id/${id}`;
  return [
    {
      id: 'ml-1',
      conversationId: 'conv-ml-1',
      subject: 'RE: Boletos com juros em dobro',
      from: 'Fernanda Castro',
      fromAddress: 'fernanda.castro@empresa.com.br',
      // A menção ("@Você,") já sai na leitura: fica o pedido.
      text: 'Os boletos emitidos hoje estão saindo com juros em dobro. Pode corrigir antes do lote da noite?',
      at: ago(8),
      toMe: false,
      recipients: 4,
      mentioned: true,
      url: url('ml-1'),
    },
    { id: 'ml-2', conversationId: 'conv-ml-2', subject: 'Obrigado!', from: 'Ana Souza', fromAddress: 'ana.souza@empresa.com.br', text: 'Valeu pela ajuda ontem!', at: ago(7), toMe: true, recipients: 1, mentioned: false },
    { id: 'ml-3', conversationId: 'conv-ml-3', subject: 'Sua fatura chegou', from: 'Cobrança', fromAddress: 'no-reply@fornecedor.com', text: 'Sua fatura está disponível. Precisa verificar o valor.', at: ago(6), toMe: true, recipients: 1, mentioned: false },
    { id: 'ml-4', conversationId: 'conv-ml-4', subject: 'Comunicado: novo horário do refeitório', from: 'RH', fromAddress: 'rh@empresa.com.br', text: 'A partir de segunda, precisamos que todos almocem até as 14h.', at: ago(5), toMe: true, recipients: 40, mentioned: false },
  ];
}
