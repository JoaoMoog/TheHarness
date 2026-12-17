/**
 * Perguntas rápidas de sim ou não (os "modelos de decisão" do Copilot, prévia
 * de 12/12/2026): em vez de uma conversa inteira, até 32 perguntas fechadas de
 * uma vez, cada resposta com a certeza. Aqui ficam o formato das perguntas,
 * a leitura das respostas e as perguntas que o Maestro faz. Nada aqui fala com
 * a IA.
 *
 * A certeza mostrada é a chance da resposta escolhida: num sim ou não, a maior
 * das duas; numa escolha, a da opção mais provável. Abaixo de
 * `LOW_CERTAINTY` o Maestro mostra em amarelo e pergunta antes à pessoa.
 */

/** Abaixo disso a resposta fica amarela e o Maestro não age sozinho com ela. */
export const LOW_CERTAINTY = 0.75;
/** Um valor de opção que o Copilot aceita: letras, números e `._:/@-`, até 64. */
const OPTION_VALUE = /^[A-Za-z0-9._:/@-]{1,64}$/;
/** O texto de uma pergunta é o contexto inteiro: um pedido longo já está entendido antes disto. */
const MAX_CONTEXT = 6000;
/** O Copilot aceita até 32 opções numa escolha (e o Maestro nunca precisa de tantas). */
const MAX_OPTIONS = 24;

export type DecisionQuestion =
  | { kind: 'boolean'; name: string; instructions: string; whenTrue?: string; whenFalse?: string }
  | { kind: 'choice'; name: string; instructions: string; options: Array<{ value: string; description?: string }> };

/** O que se manda: o texto de que as perguntas falam e as perguntas. `purpose` só vai para a telemetria do Copilot. */
export interface DecisionInput {
  context: string;
  questions: DecisionQuestion[];
  purpose: string;
}

export type DecisionAnswer =
  | { kind: 'boolean'; name: string; probability: number }
  | { kind: 'choice'; name: string; value: string; tied: boolean; probabilities: Array<{ value: string; probability: number }> }
  | { kind: 'refused'; name: string };

export interface DecisionResult {
  /** O modelo de decisão que respondeu. */
  model: string;
  answers: DecisionAnswer[];
  /** Quanto custou, em créditos do Copilot (0 quando o Copilot não diz). */
  credits: number;
}

/** Uma resposta lida: o que ela diz e com que certeza (0 a 1). */
export interface Certain<T> {
  value: T;
  certainty: number;
}

const clamp = (value: number): number => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);

/** A resposta de um sim ou não: `null` quando ela não veio ou foi recusada. */
export function yesNo(answers: readonly DecisionAnswer[], name: string): Certain<boolean> | null {
  const answer = answers.find((each) => each.name === name);
  if (answer?.kind !== 'boolean') return null;
  const yes = clamp(answer.probability);
  return yes >= 0.5 ? { value: true, certainty: yes } : { value: false, certainty: 1 - yes };
}

/** A opção escolhida e a chance dela. Um empate não escolhe: a certeza fica a da opção, que já é baixa. */
export function choice(answers: readonly DecisionAnswer[], name: string): Certain<string> | null {
  const answer = answers.find((each) => each.name === name);
  if (answer?.kind !== 'choice') return null;
  const picked = answer.probabilities.find((each) => each.value === answer.value);
  return { value: answer.value, certainty: clamp(picked?.probability ?? 0) };
}

/** A certeza em porcentagem inteira, como a tela mostra. */
export const percent = (certainty: number): number => Math.round(clamp(certainty) * 100);

export const isLow = (certainty: number): boolean => certainty < LOW_CERTAINTY;

/**
 * As opções de uma escolha, a partir de nomes que podem ter espaço e acento
 * ("User Story", "Épico"): o valor vira `o1`, `o2`… e o nome vai na descrição,
 * que o modelo lê. Devolve as opções e como voltar do valor ao nome.
 */
export function optionsOf(names: readonly string[]): { options: Array<{ value: string; description: string }>; nameOf: (value: string) => string | undefined } {
  const unique = [...new Set(names.map((name) => name.trim()).filter(Boolean))].slice(0, MAX_OPTIONS);
  const options = unique.map((name, index) => ({ value: OPTION_VALUE.test(name) ? name : `o${index + 1}`, description: name }));
  const byValue = new Map(options.map((option) => [option.value, option.description]));
  return { options, nameOf: (value) => byValue.get(value) };
}

/** O texto do contexto, cortado no limite (o Copilot recusa, sem cortar, um pedido grande demais). */
export const contextText = (text: string): string => text.slice(0, MAX_CONTEXT);

/* ------------------------------------------------- a triagem de um pedido */

/**
 * O que as perguntas rápidas disseram de um pedido que chegou (pelo Teams):
 * vira card? de que tipo? é urgente? de que sistema? Fica no pedido para a
 * tela mostrar a certeza ao lado de cada resposta.
 */
export interface RequestTriage {
  model: string;
  isRequest: Certain<boolean>;
  cardType?: Certain<string>;
  urgent?: Certain<boolean>;
  /** O sistema, pelo id. */
  system?: Certain<string>;
}

export const TRIAGE_PURPOSE = 'maestro.teams.triage';

/** As perguntas da triagem: só as que têm opções (sem tipos de card, sem a pergunta do tipo). */
export function triageQuestions(text: string, from: string | undefined, cardTypes: readonly string[], systems: ReadonlyArray<{ id: string; name: string }>): { input: DecisionInput; read(result: DecisionResult): RequestTriage | null } {
  const types = optionsOf(cardTypes);
  const systemOptions = systems.slice(0, MAX_OPTIONS).map((system, index) => ({ value: `s${index + 1}`, description: system.name, id: system.id }));
  const questions: DecisionQuestion[] = [
    {
      kind: 'boolean',
      name: 'isRequest',
      instructions: 'Esta mensagem pede um trabalho de desenvolvimento (corrigir, criar, mudar, olhar algo num sistema)?',
      whenTrue: 'Pede para fazer, corrigir, verificar ou mudar algo.',
      whenFalse: 'É saudação ("oi, tudo bem?"), conversa, chamado para conversar sem dizer o quê ("pode falar?"), agradecimento, um ok, uma informação ou uma pergunta solta, sem pedir trabalho.',
    },
    {
      kind: 'boolean',
      name: 'urgent',
      instructions: 'O pedido é urgente: precisa ser feito hoje, há algo parado ou quebrado em produção, ou quem pediu diz que é urgente?',
    },
  ];
  if (types.options.length >= 2) questions.push({ kind: 'choice', name: 'cardType', instructions: 'Que tipo de card do Azure DevOps este pedido vira?', options: types.options });
  if (systemOptions.length >= 2) questions.push({ kind: 'choice', name: 'system', instructions: 'De que sistema este pedido fala?', options: systemOptions.map(({ value, description }) => ({ value, description })) });
  const context = contextText([from ? `De: ${from}` : '', text].filter(Boolean).join('\n'));
  return {
    input: { context, questions, purpose: TRIAGE_PURPOSE },
    read(result) {
      const isRequest = yesNo(result.answers, 'isRequest');
      if (!isRequest) return null;
      const type = choice(result.answers, 'cardType');
      const typeName = type ? types.nameOf(type.value) : undefined;
      const system = choice(result.answers, 'system');
      const systemId = system ? systemOptions.find((option) => option.value === system.value)?.id : undefined;
      const urgent = yesNo(result.answers, 'urgent');
      return {
        model: result.model,
        isRequest,
        ...(type && typeName ? { cardType: { value: typeName, certainty: type.certainty } } : {}),
        ...(urgent ? { urgent } : {}),
        ...(system && systemId ? { system: { value: systemId, certainty: system.certainty } } : {}),
      };
    },
  };
}

/** Com certeza: não é pedido. Aí nem a conversa (mais cara) do organizador é feita. */
export const surelyNotARequest = (triage: RequestTriage | null | undefined): boolean => !!triage && !triage.isRequest.value && !isLow(triage.isRequest.certainty);

/**
 * Alguma resposta que muda o que fazer ficou abaixo da certeza (é pedido? que
 * tipo? urgente?): o Maestro pergunta antes de agir sozinho com o pedido. O
 * sistema incerto só fica amarelo na tela: o organizador lê o pedido inteiro e
 * escolhe o sistema depois, como antes.
 */
export function triageNeedsLook(triage: RequestTriage | null | undefined): boolean {
  if (!triage) return false;
  return [triage.isRequest, triage.cardType, triage.urgent].some((each) => each !== undefined && isLow(each.certainty));
}

/* ---------------------------------------------- quem pega um card */

export const AGENT_PURPOSE = 'maestro.agent.route';

/**
 * "Quem pega este card": uma pergunta de sim ou não por agente, todas de uma
 * vez. A barra de cada agente é a chance de ele ser o certo.
 */
export function agentQuestions(card: { title: string; text?: string; type?: string }, agents: ReadonlyArray<{ id: string; name: string; does: string }>): { input: DecisionInput; read(result: DecisionResult): Array<{ agentId: string; certainty: number }> } {
  const listed = agents.slice(0, 32).map((agent, index) => ({ ...agent, name: `a${index + 1}` }));
  const questions: DecisionQuestion[] = listed.map((agent) => ({
    kind: 'boolean',
    name: agent.name,
    instructions: `Este card é trabalho para o agente "${agents.find((each) => each.id === agent.id)?.name ?? agent.id}"? O que ele faz: ${agent.does.slice(0, 400)}`,
  }));
  const context = contextText([card.type ? `Tipo: ${card.type}` : '', `Título: ${card.title}`, card.text ?? ''].filter(Boolean).join('\n'));
  return {
    input: { context, questions, purpose: AGENT_PURPOSE },
    read(result) {
      return listed
        .map((agent) => {
          const answer = result.answers.find((each) => each.name === agent.name);
          return { agentId: agent.id, certainty: answer?.kind === 'boolean' ? clamp(answer.probability) : 0 };
        })
        .sort((a, b) => b.certainty - a.certainty);
    },
  };
}
