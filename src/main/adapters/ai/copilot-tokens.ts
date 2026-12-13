/**
 * Gastar menos com o Copilot (ideias 1 a 8 do levantamento de 13/12/2026),
 * do jeito que o SDK do Copilot permite:
 *
 * - a conta de cada sessão (créditos, tokens, quanto veio do cache), com o
 *   preço por token que o próprio Copilot publica de cada modelo quando a
 *   resposta não traz os créditos ("sem informação" não é "de graça");
 * - o aviso ao agente quando falta pouco para o teto, para ele fechar com o
 *   que já tem em vez de ser cortado no meio;
 * - o resumo da conversa mais cedo nos trabalhos longos (as leituras antigas
 *   viram resumo antes de pesar em cada pedido);
 * - o processamento flex (mais barato, sem pressa) para o que roda sozinho,
 *   só nos modelos que dizem aceitar.
 */

/** O que o SDK publica do preço por token de um modelo (`ModelBillingTokenPrices`). */
export interface SdkTokenPrices {
  inputPrice?: number;
  outputPrice?: number;
  cacheReadPrice?: number;
  cacheWritePrice?: number;
  batchSize?: number;
}

/** Em que unidade os preços vêm (`models.listTokenPriceUnits`): créditos, ou nano-AIU (um bilionésimo de crédito). */
export type TokenPriceUnit = 'ai_credits' | 'nano_aiu';

/** O preço de um modelo, já na unidade certa, e se ele aceita o processamento flex. */
export interface ModelBilling {
  prices?: SdkTokenPrices;
  unit: TokenPriceUnit;
  flex: boolean;
}

/** Os tokens de uma sessão. O cache já está dentro da entrada (como o Copilot conta). */
export interface TokenUse {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export const NO_TOKENS: TokenUse = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

/** O que o evento `assistant.usage` traz e o app usa. */
export interface UsageData {
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  /** "unavailable": o Copilot não disse quanto custou; zero ali não quer dizer de graça. */
  aiCreditsStatus?: 'complete' | 'partial' | 'unavailable';
  copilotUsage?: { totalNanoAiu?: number };
}

const count = (value: number | undefined): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0);

/** Créditos de um lote de preço, na unidade em que o Copilot publicou. */
const toCredits = (price: number | undefined, unit: TokenPriceUnit): number => (unit === 'nano_aiu' ? count(price) / 1e9 : count(price));

/**
 * US$ por milhão de tokens (entrada, saída) pelo preço que o Copilot publica:
 * cada lote de `batchSize` tokens custa `inputPrice` créditos, e um crédito é
 * US$ 0,01. Sem preço publicado, nada.
 */
export function dollarsPerMillion(billing: ModelBilling | undefined): { input: number; output: number } | undefined {
  const prices = billing?.prices;
  const batch = count(prices?.batchSize);
  if (!prices || batch === 0 || typeof prices.inputPrice !== 'number' || typeof prices.outputPrice !== 'number') return undefined;
  const perMillion = (price: number | undefined): number => Math.round(((toCredits(price, billing.unit) / batch) * 1e6) / 100 * 1e4) / 1e4;
  return { input: perMillion(prices.inputPrice), output: perMillion(prices.outputPrice) };
}

/**
 * Quanto uma chamada custaria pelo preço publicado: só quando o Copilot não
 * informou os créditos. A leitura do cache tem preço próprio; a escrita, se
 * não tiver, paga como entrada.
 */
export function estimateCredits(use: TokenUse, billing: ModelBilling | undefined): number {
  const prices = billing?.prices;
  const batch = count(prices?.batchSize);
  if (!prices || batch === 0 || typeof prices.inputPrice !== 'number') return 0;
  const unit = billing.unit;
  const plain = Math.max(0, use.input - use.cacheRead - use.cacheWrite);
  const read = toCredits(prices.cacheReadPrice ?? prices.inputPrice, unit);
  const write = toCredits(prices.cacheWritePrice ?? prices.inputPrice, unit);
  return (plain * toCredits(prices.inputPrice, unit) + use.cacheRead * read + use.cacheWrite * write + use.output * toCredits(prices.outputPrice, unit)) / batch;
}

/** A conta de uma sessão, evento a evento. */
export interface Meter {
  credits: number;
  tokens: TokenUse;
  /** O modelo que o Copilot disse ter usado por último. */
  model: string;
  /** Créditos que vieram do preço publicado, porque a resposta não trouxe os dela. */
  estimated: number;
  /** Respostas sem créditos e sem preço publicado: o custo delas não é conhecido. */
  unknown: number;
  add(data: UsageData): void;
}

export function createMeter(model: string, billingOf: (model: string) => ModelBilling | undefined = () => undefined): Meter {
  const meter: Meter = {
    credits: 0,
    tokens: { ...NO_TOKENS },
    model,
    estimated: 0,
    unknown: 0,
    add(data) {
      const use: TokenUse = {
        input: count(data.inputTokens),
        output: count(data.outputTokens),
        cacheRead: count(data.cacheReadTokens),
        cacheWrite: count(data.cacheWriteTokens),
      };
      meter.tokens = {
        input: meter.tokens.input + use.input,
        output: meter.tokens.output + use.output,
        cacheRead: meter.tokens.cacheRead + use.cacheRead,
        cacheWrite: meter.tokens.cacheWrite + use.cacheWrite,
      };
      if (data.model) meter.model = data.model;
      const reported = count(data.copilotUsage?.totalNanoAiu) / 1e9;
      if (data.aiCreditsStatus === 'unavailable' && reported === 0) {
        const guess = estimateCredits(use, billingOf(data.model ?? meter.model));
        if (guess > 0) {
          meter.credits += guess;
          meter.estimated += guess;
        } else if (use.input + use.output > 0) meter.unknown += 1;
        return;
      }
      meter.credits += reported;
    },
  };
  return meter;
}

/** Quanto da entrada veio do cache (0 a 1); sem entrada, nada. */
export function cacheShare(tokens: TokenUse): number | undefined {
  return tokens.input > 0 ? Math.min(1, tokens.cacheRead / tokens.input) : undefined;
}

/** O que fica no diagnóstico de cada sessão: nunca o texto, só os números. */
export function meterNote(meter: Meter): Record<string, string | number> {
  const share = cacheShare(meter.tokens);
  return {
    model: meter.model || 'auto',
    credits: meter.credits,
    inputTokens: meter.tokens.input,
    outputTokens: meter.tokens.output,
    ...(share === undefined ? {} : { cachePercent: Math.round(share * 100) }),
    ...(meter.estimated > 0 ? { estimatedCredits: meter.estimated } : {}),
    ...(meter.unknown > 0 ? { unpricedAnswers: meter.unknown } : {}),
  };
}

/* ---------------------------------------------- o aviso antes do teto (ideia 4) */

/** A partir de quanto do teto o agente é avisado. */
export const WRAP_UP_AT = 0.8;

/** O aviso que o app manda no meio do trabalho (como mensagem do sistema, não da pessoa). */
export const WRAP_UP_PROMPT =
  'Aviso do Maestro: este trabalho já usou quase todo o limite de créditos que a pessoa definiu. ' +
  'Não abra arquivos novos. Feche agora com o que já descobriu, na resposta pedida, e diga o que ficou sem conferir.';

/** Se é hora de avisar: uma vez só, quando o gasto passa de 80% do teto. */
export function shouldWrapUp(credits: number, limit: number, warned: boolean): boolean {
  return !warned && limit > 0 && credits >= limit * WRAP_UP_AT;
}

/* --------------------------------------- o resumo mais cedo nos trabalhos longos (ideias 1 e 2) */

/**
 * O Copilot resume a conversa sozinho quando ela enche; nos trabalhos de
 * código o app pede que comece mais cedo (60% em vez de 80%), para as leituras
 * antigas virarem resumo antes de pesarem em cada passo. O SDK não tem como
 * apagar só os resultados velhos das ferramentas (a "limpeza de leituras" da
 * Anthropic); isto é o que mais se aproxima.
 */
export const CODE_COMPACTION = { enabled: true, backgroundCompactionThreshold: 0.6, bufferExhaustionThreshold: 0.9 } as const;

/* ------------------------------------------------- o flex (ideia 8, no lugar do lote) */

/** O que roda sozinho e pode esperar: o resumo da manhã, as notas da versão, o Cérebro lendo um repositório, o juiz da prova. */
export const UNHURRIED: readonly string[] = ['write the briefing', 'write release notes', 'studied a repository', 'judge a proof answer'];

/** A opção de sessão para o flex: só quando o trabalho pode esperar e o modelo diz aceitar. */
export function flexOption(what: string, billing: ModelBilling | undefined): Record<string, unknown> {
  return UNHURRIED.includes(what) && billing?.flex ? { serviceTier: { tier: 'flex' } } : {};
}

/* ------------------------------------------------- a leitura em lote (ideia 3) */

/**
 * O `run_program` do Copilot: o agente escreve um pequeno programa que chama
 * as ferramentas de leitura várias vezes e só o resultado final volta para a
 * conversa. Cada leitura de dentro passa pelo mesmo guarda. Só nas sessões que
 * leem (nunca na que corrige), e só em planos pagos; num plano sem ela, o
 * Copilot simplesmente não oferece a ferramenta.
 */
export const RUN_PROGRAM_TOOL = 'run_program';
