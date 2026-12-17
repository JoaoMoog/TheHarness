/**
 * Anexos nos pedidos e nos cards (17/12): o clipe do "Anotar pedido", os
 * anexos que vêm do Teams e o que vai para o card no "Criar".
 */
export const attachmentsTexts = {
  /** O botão do clipe. */
  attach: 'Anexar arquivo',
  /** Dica curta embaixo do campo. */
  hint: 'Arraste, cole ou use o clipe',
  remove: (name: string) => `Tirar ${name}`,
  saving: 'Guardando anexo…',
  refused: (name: string) => `${name} não foi anexado: tipo que o Maestro não guarda ou maior que 20 MB.`,
  tooMany: (max: number) => `Até ${max} anexos por pedido.`,
  /** Lista dos anexos (leitores de tela). */
  list: 'Anexos',
  /** Anexo que só tem link (não deu para baixar do Teams). */
  linkOnly: 'Só o link: abre no Teams',
  open: (name: string) => `Abrir ${name}`,
  /** No card: comentário que acompanha os anexos. */
  cardComment: 'Anexo que veio junto com o pedido.',
  /** No card: os anexos que ficaram só como link. */
  cardLinks: 'Anexos do pedido (no Teams/SharePoint de quem mandou):',
  /** No modal do card: o que vai junto. */
  goesWithCard: 'Vão anexados ao card',
};
