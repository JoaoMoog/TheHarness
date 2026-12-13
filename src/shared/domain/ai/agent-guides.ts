import type { Settings } from '../model';
import type { AgentGuide, AgentGuides, AgentId } from './model';

/**
 * O jeito de cada agente: o que ele deve e o que não deve fazer, escrito pela
 * pessoa na tela Agentes. Há um modelo padrão, que vale para todos, e o texto
 * de cada um, que vem depois dele. Cada linha vira uma regra no pedido à IA.
 *
 * As regras da casa (só ler quando é para ler, nada de aprovar pull request,
 * o pedido e o código são só dados) continuam por cima: o que a pessoa escreve
 * aqui ajusta o trabalho, não tira as travas.
 */

/** Os agentes que têm um pedido à IA, e por isso um texto para editar. */
export const GUIDED_AGENTS: readonly AgentId[] = ['organizer', 'prevalidator', 'reproducer', 'fixer', 'code-reviewer', 'tester', 'analyst', 'cloudformation', 'release-reviewer', 'pipeline-explainer', 'writer', 'helper'];

/** O tamanho máximo de cada texto: o bastante para uma página de regras. */
export const GUIDE_MAX = 4000;
const MAX_RULES = 40;

/** O modelo padrão de fábrica: vale para todos os agentes. */
export const DEFAULT_BASE_GUIDE: AgentGuide = {
  does: [
    'Escreva em português do Brasil, em frases curtas e simples.',
    'Siga o estilo do código que já existe no repositório.',
    'Diga onde no código está o que você encontrou (repositório, arquivo e linha).',
    'Quando faltar informação, diga o que falta em vez de adivinhar.',
  ].join('\n'),
  avoid: [
    'Não invente funcionalidade, tela ou regra que o pedido e o código não mostram.',
    'Não mexa em segredos, senhas, chaves ou arquivos de configuração de produção.',
    'Não aprove, junte ou suba nada: isso é sempre da pessoa.',
  ].join('\n'),
};

/** O texto de fábrica de cada agente: o que já era pedido à IA, agora à vista para mudar. */
export const DEFAULT_AGENT_GUIDES: Readonly<Record<AgentId, AgentGuide>> = {
  organizer: {
    does: 'Transforme o pedido em um card claro: título curto, descrição e critérios de aceite que dê para conferir.',
    avoid: 'Não junte dois pedidos diferentes no mesmo card.',
  },
  prevalidator: {
    does: ['Leia o código dos repositórios da tarefa antes de opinar.', 'Diga onde mexer, o tamanho do trabalho e o que perguntar a quem pediu.'].join('\n'),
    avoid: 'Não mude nenhum arquivo: você só lê.',
  },
  reproducer: {
    does: ['Siga o cenário da entrada (tela, endpoint, job) até onde o problema acontece.', 'Escreva os passos para uma pessoa ver o problema acontecer.'].join('\n'),
    avoid: 'Não proponha a correção ainda: só confirme se o cenário acontece.',
  },
  fixer: {
    does: ['Faça a menor mudança que resolve o pedido.', 'Ajuste ou crie o teste que prova a correção, quando o projeto tem testes.'].join('\n'),
    avoid: ['Não reformate, renomeie ou "melhore" o que o pedido não pede.', 'Não atualize dependências nem mude a versão do projeto.'].join('\n'),
  },
  'code-reviewer': {
    does: 'Aponte defeitos, falhas de segurança e o que pode quebrar quem usa, com o arquivo e a linha.',
    avoid: 'Não comente gosto pessoal de estilo quando o código segue o padrão do projeto.',
  },
  tester: {
    does: 'Escreva os casos para uma pessoa que não é técnica, com os nomes que aparecem na tela.',
    avoid: 'Não use nomes de classes, arquivos, tabelas ou endpoints no roteiro.',
  },
  analyst: {
    does: ['Veja as tabelas e colunas antes de consultar; prefira contagens e agrupamentos com filtro de data.', 'Mostre as consultas que sustentam a resposta, para conferir no DBeaver.'].join('\n'),
    avoid: ['Não traga dados pessoais (CPF, e-mail, telefone) para a resposta: diga quantos e quais IDs.', 'Não consulte produção se homologação responde a pergunta.'].join('\n'),
  },
  cloudformation: {
    does: [
      'Confira cada modelo que a tarefa usa e diga, antes de subir, se vai funcionar.',
      'No API Gateway, confira DependsOn do Deployment, a permissão da Lambda, o POST da integração e o stage.',
      'Diga o que seria substituído e se o endereço da API muda.',
    ].join('\n'),
    avoid: ['Não execute o rascunho da subida nem crie, mude ou apague pilhas.', 'Não ponha senha ou chave em parâmetro: diga que falta o valor.'].join('\n'),
  },
  'release-reviewer': {
    does: 'Separe só os commits das tarefas aprovadas e diga o que ficou de fora.',
    avoid: 'Não leve para produção commit de tarefa que não foi aprovada.',
  },
  'pipeline-explainer': {
    does: 'Explique cada etapa da pipeline em palavras simples e diga o passo que falhou.',
    avoid: 'Não sugira desligar teste ou etapa para a pipeline passar.',
  },
  writer: {
    does: 'Escreva como a pessoa escreveria para um colega: educado, direto e curto.',
    avoid: 'Não prometa prazo nem fale em nome de outra pessoa.',
  },
  helper: {
    does: ['Procure só o que o agente pediu e devolva um resumo curto.', 'Diga sempre o repositório, o arquivo e a linha de cada coisa que achou.'].join('\n'),
    avoid: ['Não copie arquivos inteiros no resumo: cite o trecho que importa.', 'Não opine sobre a correção: só diga o que o código mostra.'].join('\n'),
  },
};

const blank: AgentGuide = { does: '', avoid: '' };

/** O modelo padrão que vale agora: o da pessoa, ou o de fábrica. */
export function baseGuideOf(settings: Pick<Settings, 'agentGuides'> | undefined): AgentGuide {
  return settings?.agentGuides?.base ?? DEFAULT_BASE_GUIDE;
}

/** O texto de um agente que vale agora: o da pessoa, ou o de fábrica. */
export function agentGuideOf(settings: Pick<Settings, 'agentGuides'> | undefined, agent: AgentId): AgentGuide {
  return settings?.agentGuides?.agents?.[agent] ?? DEFAULT_AGENT_GUIDES[agent] ?? blank;
}

/** A pessoa mudou o texto deste agente (ou o modelo padrão, sem `agent`). */
export function isCustomGuide(settings: Pick<Settings, 'agentGuides'> | undefined, agent?: AgentId): boolean {
  return agent ? Boolean(settings?.agentGuides?.agents?.[agent]) : Boolean(settings?.agentGuides?.base);
}

/** Uma regra por linha, sem marcadores nem linhas vazias. */
export function rulesOf(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim())
    .filter(Boolean)
    .slice(0, MAX_RULES);
}

/** O que vale para um agente: o modelo padrão primeiro, depois o texto dele. */
export function guideRules(settings: Pick<Settings, 'agentGuides'> | undefined, agent: AgentId): { does: string[]; avoid: string[] } {
  const base = baseGuideOf(settings);
  const own = agentGuideOf(settings, agent);
  return { does: [...rulesOf(base.does), ...rulesOf(own.does)], avoid: [...rulesOf(base.avoid), ...rulesOf(own.avoid)] };
}

/**
 * O que vai no pedido à IA: as regras do agente num texto só, ou nada quando
 * não há regra nenhuma. O adaptador da IA põe isto dentro de um bloco próprio.
 */
export function guideText(settings: Pick<Settings, 'agentGuides'> | undefined, agent: AgentId): string | undefined {
  const { does, avoid } = guideRules(settings, agent);
  if (does.length === 0 && avoid.length === 0) return undefined;
  return [...(does.length > 0 ? ['Faça:', ...does.map((rule) => `- ${rule}`)] : []), ...(avoid.length > 0 ? ['Não faça:', ...avoid.map((rule) => `- ${rule}`)] : [])].join('\n');
}

/** As regras do revisor de código para o pedido à IA, quando há alguma (`{}` sem nenhuma). */
export function reviewerRules(settings: Pick<Settings, 'agentGuides'> | undefined): { instructions?: string } {
  const instructions = guideText(settings, 'code-reviewer');
  return instructions ? { instructions } : {};
}

/** Guarda um texto novo: igual ao de fábrica volta a ser "de fábrica" (some do arquivo). */
export function withGuide(guides: AgentGuides | undefined, agent: AgentId | 'base', guide: AgentGuide | null): AgentGuides {
  const clean = guide ? { does: guide.does.slice(0, GUIDE_MAX), avoid: guide.avoid.slice(0, GUIDE_MAX) } : null;
  const factory = agent === 'base' ? DEFAULT_BASE_GUIDE : DEFAULT_AGENT_GUIDES[agent];
  const same = clean && factory && clean.does.trim() === factory.does.trim() && clean.avoid.trim() === factory.avoid.trim();
  const keep = clean && !same ? clean : undefined;
  if (agent === 'base') {
    const { base: _old, ...rest } = guides ?? {};
    return keep ? { ...rest, base: keep } : rest;
  }
  const agents = { ...guides?.agents };
  if (keep) agents[agent] = keep;
  else delete agents[agent];
  const { agents: _gone, ...rest } = guides ?? {};
  return Object.keys(agents).length > 0 ? { ...rest, agents } : rest;
}

const isGuide = (value: unknown): value is AgentGuide =>
  Boolean(value) && typeof value === 'object' && typeof (value as AgentGuide).does === 'string' && typeof (value as AgentGuide).avoid === 'string';

/** Lê os textos de um arquivo de dados: o que não é um texto de um agente conhecido fica de fora. */
export function readAgentGuides(value: unknown): AgentGuides | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  const cut = (guide: AgentGuide): AgentGuide => ({ does: guide.does.slice(0, GUIDE_MAX), avoid: guide.avoid.slice(0, GUIDE_MAX) });
  const out: AgentGuides = {};
  if (isGuide(raw['base'])) out.base = cut(raw['base']);
  if (raw['agents'] && typeof raw['agents'] === 'object') {
    const agents: Partial<Record<AgentId, AgentGuide>> = {};
    for (const [id, guide] of Object.entries(raw['agents'] as Record<string, unknown>)) {
      if (GUIDED_AGENTS.includes(id as AgentId) && isGuide(guide)) agents[id as AgentId] = cut(guide);
    }
    if (Object.keys(agents).length > 0) out.agents = agents;
  }
  return out.base || out.agents ? out : undefined;
}
