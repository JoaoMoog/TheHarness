import type { RepositoryDef, Variable } from '../model';
import type { BrainNote } from './model';
import { testCommandOf } from '../quality/test-command';
import { redactSecrets } from '../../kernel/redact';
import { t } from '../../presentation/textos';

/**
 * AGENTS.md escrito pelo Cérebro (ideia 6 de dezembro): o arquivo na raiz do
 * repositório que diz a qualquer agente (Copilot, Claude, Codex) como o projeto
 * funciona. O Cérebro já sabe: as notas do repositório, o comando de teste, as
 * branches e as regras do time. Aqui ficam as regras que montam o texto sem IA,
 * o que vai para a IA e a conferência do que ela devolve. Nada aqui escreve
 * fora: o arquivo só vira PR pelo "Para aprovar".
 */

export const AGENTS_MD_PATH = 'AGENTS.md';
/** O AGENTS.md é curto: o que passar disto não é lido pelos agentes mesmo. */
export const AGENTS_MD_MAX = 12_000;
/** As notas do repositório que entram: as mais usadas primeiro. */
const MAX_NOTES = 24;

/** O que se sabe de um repositório para escrever o AGENTS.md. */
export interface AgentsMdFacts {
  repository: string;
  system?: string;
  test?: string;
  base: string;
  branches: { dev?: string; hml?: string; prod?: string };
  /** O que o Cérebro sabe, por tipo de nota. */
  notes: Array<{ kind: BrainNote['kind']; text: string }>;
  /** O AGENTS.md que já existe no repositório, quando existe. */
  current?: string;
}

/** As notas boas do repositório: ativas, de confiança média ou alta, as mais usadas primeiro. */
export function repositoryNotes(notes: readonly BrainNote[], repositoryId: string, systemId: string | undefined): BrainNote[] {
  return notes
    .filter((note) => note.status === 'active' && note.trust !== 'low' && (note.repositoryIds.includes(repositoryId) || (note.repositoryIds.length === 0 && systemId !== undefined && note.systemId === systemId)))
    .sort((a, b) => b.uses - a.uses || b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, MAX_NOTES);
}

export function agentsMdFacts(
  snapshot: { variables: readonly Variable[] },
  repository: RepositoryDef,
  notes: readonly BrainNote[],
  system?: { id: string; name: string },
  current?: string | null,
): AgentsMdFacts {
  const test = testCommandOf(snapshot, repository);
  return {
    repository: repository.name,
    ...(system ? { system: system.name } : {}),
    ...(test ? { test } : {}),
    base: repository.baseBranch,
    branches: {
      ...(repository.environmentBranches.dev ? { dev: repository.environmentBranches.dev } : {}),
      ...(repository.environmentBranches.hml ? { hml: repository.environmentBranches.hml } : {}),
      ...(repository.environmentBranches.prod ? { prod: repository.environmentBranches.prod } : {}),
    },
    notes: repositoryNotes(notes, repository.id, system?.id).map((note) => ({ kind: note.kind, text: redactSecrets(note.text).slice(0, 400) })),
    ...(current ? { current: current.slice(0, AGENTS_MD_MAX) } : {}),
  };
}

const SECTION: Partial<Record<BrainNote['kind'], string>> = {
  where: 'Onde fica cada coisa',
  'how-it-works': 'Como funciona',
  'how-to': 'Como fazer',
  careful: 'Cuidado (não mexer sem combinar)',
};

/** O AGENTS.md pelas regras, sem IA: o que o Maestro sabe, em seções curtas. */
export function agentsMdByRules(facts: AgentsMdFacts): string {
  const lines: string[] = [`# ${facts.repository}`, ''];
  if (facts.system) lines.push(`Parte do sistema ${facts.system}.`, '');
  lines.push('## Como rodar e testar', '');
  lines.push(facts.test ? `- Testar: \`${facts.test}\`` : '- Testar: (ainda não definido no Maestro; combine com o time)');
  lines.push('');
  lines.push('## Branches', '');
  lines.push(`- Branch de tarefa: \`feature/<card>\` saindo de \`${facts.base}\`.`);
  const route = [facts.branches.dev && `dev: \`${facts.branches.dev}\``, facts.branches.hml && `homologação: \`${facts.branches.hml}\``, facts.branches.prod && `produção: \`${facts.branches.prod}\``].filter(Boolean);
  if (route.length > 0) lines.push(`- Ambientes: ${route.join(' · ')}.`);
  lines.push('');
  for (const kind of ['where', 'how-it-works', 'how-to', 'careful'] as const) {
    const items = facts.notes.filter((note) => note.kind === kind);
    if (items.length === 0) continue;
    lines.push(`## ${SECTION[kind]}`, '', ...items.map((note) => `- ${oneLine(note.text)}`), '');
  }
  lines.push('## Regras para agentes', '');
  lines.push('- Banco de dados: só leitura. Nunca escreva, apague ou altere dados.');
  lines.push('- Nada de senha, chave ou token no código, nos logs ou neste arquivo.');
  lines.push('- Mudança pequena e com teste. O pull request diz o card.');
  lines.push(t.trail.agentsMdRule);
  lines.push('');
  return lines.join('\n');
}

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** Confere o texto que a IA (ou a pessoa) escreveu: Markdown, sem segredo, no tamanho. `null` quando não serve. */
export function cleanAgentsMd(text: unknown): string | null {
  if (typeof text !== 'string') return null;
  const clean = redactSecrets(text.replace(/\r\n/g, '\n')).trim();
  if (clean.length < 20) return null;
  return `${withCommitRule(clean).slice(0, AGENTS_MD_MAX - 1).trimEnd()}\n`;
}

/**
 * Todo AGENTS.md pede o número do card na mensagem de commit (caminho do card):
 * é o que faz o Azure ligar o commit ao card. Se o texto não fala disso, a
 * linha entra no fim.
 */
export function withCommitRule(text: string): string {
  if (/commit[^\n]*#\s?\d|#1234|n[uú]mero do card/i.test(text)) return text;
  return `${text.trimEnd()}\n\n## Commits\n\n${t.trail.agentsMdRule}\n`;
}

/** A branch do PR do AGENTS.md: sempre a mesma, para um PR aberto ser atualizado em vez de dois. */
export const agentsMdBranch = (): string => 'maestro/agents-md';
