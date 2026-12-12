import type { AiProviderId } from '../domain/connections/model';
import type { WorkWeight } from '../domain/ai/model';

/**
 * As palavras do modelo de IA de cada agente (`t.models`). Mesmas regras da
 * casa: frases curtas, botões dizem o que acontece.
 */

/** Os níveis de raciocínio que os provedores costumam usar; um que o app não conhece aparece como veio. */
const EFFORTS: Readonly<Record<string, string>> = {
  none: 'sem raciocínio',
  minimal: 'mínimo',
  low: 'baixo',
  medium: 'médio',
  high: 'alto',
  xhigh: 'muito alto',
  max: 'máximo',
};

export const modelTexts = {
  panelTitle: 'Modelos de IA',
  panelIntro:
    'Cada agente usa um modelo do tamanho do trabalho dele: o mais forte para corrigir e revisar código, um equilibrado para ler, e o mais barato para trabalho leve, como ler mensagens do Teams. A lista vem da sua conta no provedor.',
  provider: { copilot: 'GitHub Copilot', bedrock: 'AWS Bedrock' } satisfies Record<AiProviderId, string>,
  listFrom: (provider: string, models: number, ago: string) => `${models === 1 ? '1 modelo' : `${models} modelos`} na sua conta do ${provider}, lista de ${ago}.`,
  noList: (provider: string) => `O app ainda não tem a lista de modelos do ${provider}. Enquanto isso, todos os agentes usam o modelo de Ajustes › Avançado.`,
  noAi: 'Conecte o GitHub Copilot ou o AWS Bedrock em Conexões para cada agente ter o modelo dele.',
  refresh: 'Atualizar lista',
  refreshing: 'Buscando…',
  refreshed: 'Lista de modelos atualizada.',
  refreshFailed: 'Não deu para buscar a lista de modelos agora. Tente de novo em Conexões › Testar IA.',
  weight: { light: 'Trabalho leve', medium: 'Trabalho médio', heavy: 'Trabalho pesado' } satisfies Record<WorkWeight, string>,
  effort: (effort: string) => EFFORTS[effort.toLowerCase()] ?? effort,
  /** "Claude Opus 5.5 · raciocínio alto". */
  label: (name: string, effort?: string) => (effort ? `${name} · raciocínio ${EFFORTS[effort.toLowerCase()] ?? effort}` : name),
  suggested: 'Sugerido',
  mine: 'Escolhido por você',
  gone: (name: string) => `${name} não está mais na sua conta: voltou ao sugerido.`,
  adminModel: (model: string) => (model === 'auto' ? 'O de Ajustes › Avançado (o Copilot escolhe)' : `O de Ajustes › Avançado (${model})`),
  // O diálogo de editar o agente.
  section: 'Modelo de IA',
  sectionIntro: (weight: string) => `${weight}. O sugerido sai da lista da sua conta (categoria, preço e raciocínio). Pode trocar.`,
  model: 'Modelo',
  useSuggested: (label: string) => `Sugerido: ${label}`,
  reasoning: 'Raciocínio',
  reasoningDefault: 'O padrão do modelo',
  reasoningNone: 'Este modelo não tem nível de raciocínio.',
  reasoningRouter: 'Aqui o provedor decide quanto raciocinar.',
  router: 'O provedor escolhe o modelo de cada pedido.',
  disabled: 'não liberado',
  price: { low: 'barato', medium: 'preço médio', high: 'caro', very_high: 'muito caro' } as Record<string, string>,
  multiplier: (value: number) => `${value.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}× o preço base`,
  dollars: (input: number, output: number) =>
    `US$ ${input.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} / ${output.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} por milhão de tokens`,
  saved: 'Modelo do agente salvo.',
  noListHere: 'Sem a lista de modelos ainda: o agente usa o modelo de Ajustes › Avançado.',
};
