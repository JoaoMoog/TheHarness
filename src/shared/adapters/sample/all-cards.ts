import type { CardCategory } from '../../domain/tasks/model';
import type { AllCard, CardPerson } from '../../domain/tasks/all-cards';

/**
 * O board de mentira para "Todo o board": cards de vários anos, de todo o
 * time e alguns sem ninguém, nos estados do processo Agile do exemplo.
 */

const AT = 'https://dev.azure.com/empresa/Gest%C3%A3o%20de%20Demandas/_workitems/edit';

export const SAMPLE_CARD_PEOPLE: CardPerson[] = [
  { name: 'Você', key: 'voce@empresa.com.br' },
  { name: 'Ana Ribeiro', key: 'ana.ribeiro@empresa.com.br' },
  { name: 'Rafael Nunes', key: 'rafael.nunes@empresa.com.br' },
  { name: 'Bruno Teixeira', key: 'bruno.teixeira@empresa.com.br' },
  { name: 'Carla Mendes', key: 'carla.mendes@empresa.com.br' },
  { name: 'Marina Duarte', key: 'marina.duarte@empresa.com.br' },
];

const CATEGORY: Record<string, CardCategory> = { New: 'proposed', Active: 'in-progress', Blocked: 'in-progress', Resolved: 'resolved', Closed: 'completed', Removed: 'removed' };

const PIX_INITIATIVE = { id: 3001, type: 'Initiative', title: 'Pagamentos instantâneos 2027' };
const PORTAL_INITIATIVE = { id: 3002, type: 'Initiative', title: 'Portal do cliente' };
const PIX_EPIC = { id: 3100, type: 'Epic', title: 'PIX empresarial' };
const BILLING_EPIC = { id: 3150, type: 'Epic', title: 'Cobrança registrada' };
const SELF_SERVICE_EPIC = { id: 3300, type: 'Epic', title: 'Autoatendimento' };

/** O caminho até a raiz de cada grupo do exemplo: as mesmas Iniciativas e Épicos do board do exemplo. */
const PARENTS = {
  pix: [PIX_INITIATIVE, PIX_EPIC, { id: 4501, type: 'Feature', title: 'PIX no portal' }],
  boletos: [PIX_INITIATIVE, BILLING_EPIC, { id: 4502, type: 'Feature', title: 'Boletos com juros diários' }],
  aprovacao: [PORTAL_INITIATIVE, SELF_SERVICE_EPIC, { id: 4310, type: 'Feature', title: 'Aprovação de pedidos' }],
  pagamentos: [PIX_INITIATIVE, PIX_EPIC],
  rtb: [PORTAL_INITIATIVE],
} as const;

type Seed = [id: number, type: string, title: string, state: keyof typeof CATEGORY, who: number | null, yearsAgo: number, days: number, parent?: keyof typeof PARENTS];

const SEEDS: Seed[] = [
  [4544, 'User Story', 'Limite do PIX por faixa de horário', 'Active', 5, 0, 12, 'pix'],
  [4533, 'User Story', 'Juros proporcionais no boleto atrasado', 'Active', 1, 0, 9, 'boletos'],
  [4529, 'User Story', 'Comprovante do PIX com QR code', 'Active', 2, 0, 8, 'pix'],
  [4537, 'User Story', 'Conciliação do PIX com o extrato', 'Blocked', 3, 0, 15, 'pix'],
  [4540, 'Bug', 'Aprovação duplicada do mesmo pedido', 'Active', 4, 0, 4, 'aprovacao'],
  [4521, 'User Story', 'Limite do PIX por horário', 'Active', 0, 0, 20, 'pix'],
  [4551, 'User Story', 'Estorno do PIX pelo portal', 'New', null, 0, 2, 'pix'],
  [4552, 'Bug', 'Boleto vencido no sábado cobra juros a mais', 'New', null, 0, 1, 'boletos'],
  [4553, 'User Story', 'Aviso por e-mail do pedido aprovado', 'New', null, 0, 3, 'aprovacao'],
  [4554, 'Task', 'Revisar índices da tabela de pedidos', 'New', null, 0, 5],
  [4555, 'User Story', 'Relatório de PIX recebidos por dia', 'New', 2, 0, 6, 'pix'],
  [4556, 'Bug', 'Tela de aprovação lenta com muitos pedidos', 'Resolved', 4, 0, 30, 'aprovacao'],
  [4557, 'User Story', 'Segunda via do boleto pelo app', 'Closed', 1, 0, 60, 'boletos'],
  [4558, 'User Story', 'Chave PIX aleatória no cadastro', 'Closed', 0, 0, 90, 'pix'],
  [4559, 'Feature', 'Cobrança por link de pagamento', 'New', null, 0, 10, 'pagamentos'],
  [4560, 'Epic', 'Portal do cliente 2027', 'New', null, 0, 14, 'rtb'],
  [4561, 'Bug', 'Data de vencimento errada no fuso de Manaus', 'Active', null, 0, 2, 'boletos'],
  [4120, 'User Story', 'Aprovação em lote de pedidos', 'Closed', 4, 1, 200, 'aprovacao'],
  [4121, 'Bug', 'Pedido aprovado duas vezes no fim do mês', 'Closed', 3, 1, 180, 'aprovacao'],
  [4122, 'User Story', 'Boleto com código de barras novo', 'Closed', 1, 1, 150, 'boletos'],
  [4123, 'User Story', 'Exportar pedidos para Excel', 'Removed', null, 1, 160],
  [4124, 'User Story', 'Painel de pedidos por região', 'New', null, 1, 120, 'aprovacao'],
  [4125, 'Bug', 'Filtro de data ignora o último dia', 'Active', 5, 1, 100],
  [3810, 'User Story', 'Cadastro de favorecidos', 'Closed', 2, 2, 400],
  [3811, 'Bug', 'Favorecido duplicado ao importar', 'Closed', 0, 2, 380],
  [3812, 'User Story', 'Integração com o banco parceiro', 'Removed', 3, 2, 390],
  [3410, 'User Story', 'Primeira versão do portal', 'Closed', 1, 3, 700],
  [3411, 'Task', 'Migrar o banco para o Aurora', 'Closed', null, 3, 690],
];

export function sampleAllCards(now: Date): AllCard[] {
  const year = now.getFullYear();
  return SEEDS.map(([id, type, title, state, who, yearsAgo, days, parent]) => {
    // Criado no ano pedido; mexido há `days` dias (sem passar do fim daquele ano).
    const created = new Date(year - yearsAgo, Math.max(0, now.getMonth() - (yearsAgo === 0 ? Math.min(now.getMonth(), Math.ceil(days / 30)) : 3)), 10);
    const changed = new Date(Math.max(created.getTime(), now.getTime() - days * 86_400_000));
    const person = who === null ? undefined : SAMPLE_CARD_PEOPLE[who]!;
    return {
      id,
      project: 'Gestão de Demandas',
      type,
      title,
      state,
      category: CATEGORY[state]!,
      url: `${AT}/${id}`,
      createdAt: created.toISOString(),
      changedAt: changed.toISOString(),
      ...(person ? { assignedTo: person.name, assignedToKey: person.key } : {}),
      area: 'Gestão de Demandas\\Pagamentos',
      ...(parent ? { parent: PARENTS[parent].at(-1)!, path: PARENTS[parent].map((each) => ({ ...each })) } : {}),
    };
  }).sort((a, b) => b.changedAt.localeCompare(a.changedAt));
}
