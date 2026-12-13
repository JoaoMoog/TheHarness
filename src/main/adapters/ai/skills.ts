import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parse } from 'yaml';
import { redactSecrets } from '@shared/kernel/redact';

/**
 * As skills dos agentes: uma pasta com um arquivo SKILL.md (um nome, uma linha
 * dizendo quando usar, e as instruções), o padrão aberto que o Copilot, o VS
 * Code e outras ferramentas leem. O agente vê só a lista (nome e quando usar)
 * e abre a skill de que precisa, em vez de receber tudo no pedido.
 *
 * De onde vêm, nesta ordem (a primeira com um nome ganha):
 *   - dos repositórios da tarefa: .github/skills, .agents/skills e .claude/skills,
 *     as mesmas que o time já usa no VS Code;
 *   - do Cérebro: cerebro/skills/<skill>/SKILL.md vale para todos os sistemas, e
 *     cerebro/skills/<nome do sistema>/<skill>/SKILL.md só para aquele sistema.
 *
 * O app nunca entrega a pasta original ao motor: ele lê cada SKILL.md, fica só
 * com o nome, a descrição e o texto (nada de `allowed-tools` ou de arquivos ao
 * lado, que poderiam liberar ferramentas ou rodar algo), tira segredos e
 * escreve uma cópia numa pasta só desta sessão, apagada no fim.
 */

/** Uma skill pronta para o agente. */
export interface Skill {
  name: string;
  description: string;
  body: string;
  /** De onde veio, para o diagnóstico: o repositório, ou "cerebro". */
  from: string;
}

/** As pastas de skills dentro de um repositório, como o Copilot, o VS Code e outras ferramentas as procuram. */
export const REPOSITORY_SKILL_DIRS = ['.github/skills', '.agents/skills', '.claude/skills'] as const;
/** Quantas skills uma sessão recebe, no máximo: a lista vai em todo pedido. */
export const MAX_SKILLS = 40;
const MAX_NAME = 64;
const MAX_DESCRIPTION = 1024;
/** O tamanho máximo do texto de uma skill: ela é lida inteira quando o agente a abre. */
export const MAX_SKILL_BODY = 30_000;
/** Um SKILL.md maior que isso nem é lido. */
const MAX_FILE_BYTES = 200_000;

/** O nome de uma skill como o padrão pede: letras minúsculas, números e hífens. */
export function skillName(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_NAME)
    .replace(/-+$/g, '');
}

/** O cabeçalho (entre as duas linhas `---`) e o texto depois dele. */
function splitFrontmatter(text: string): { head: Record<string, unknown>; body: string } {
  const clean = text.replace(/^﻿/, '').replace(/\r\n/g, '\n');
  const match = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(clean);
  if (!match) return { head: {}, body: clean };
  try {
    const head = parse(match[1]!) as unknown;
    return { head: head && typeof head === 'object' && !Array.isArray(head) ? (head as Record<string, unknown>) : {}, body: match[2]! };
  } catch {
    return { head: {}, body: match[2]! };
  }
}

/** A primeira frase de verdade do texto, para uma skill sem descrição. */
function firstSentence(body: string): string {
  const line = body
    .split('\n')
    .map((each) => each.trim())
    .find((each) => each.length > 0 && !each.startsWith('#') && !each.startsWith('```'));
  return line ?? '';
}

/**
 * Lê um SKILL.md: o nome (do cabeçalho, senão da pasta), a descrição (do
 * cabeçalho, senão a primeira frase) e o texto. `null` quando não sobra nada
 * que valha oferecer ao agente.
 */
export function readSkill(text: string, folder: string, from: string): Skill | null {
  const { head, body } = splitFrontmatter(text);
  const name = skillName(typeof head['name'] === 'string' && head['name'].trim() ? head['name'] : folder);
  const said = typeof head['description'] === 'string' ? head['description'] : firstSentence(body);
  const description = redactSecrets(said.replace(/\s+/g, ' ').trim()).slice(0, MAX_DESCRIPTION);
  const kept = redactSecrets(body.trim());
  if (!name || !description || !kept) return null;
  return { name, description, body: kept.length > MAX_SKILL_BODY ? `${kept.slice(0, MAX_SKILL_BODY)}\n\n[... cortado: a skill era maior.]` : kept, from };
}

/** O SKILL.md que o app escreve: só o nome, a descrição e o texto. */
export function skillFile(skill: Skill): string {
  return ['---', `name: ${skill.name}`, `description: ${JSON.stringify(skill.description)}`, '---', '', skill.body, ''].join('\n');
}

/** As skills de uma pasta que guarda uma pasta por skill. */
async function skillsIn(dir: string, from: string): Promise<Skill[]> {
  const names = await readdir(dir).catch(() => [] as string[]);
  const found: Skill[] = [];
  for (const folder of names.sort()) {
    const file = join(dir, folder, 'SKILL.md');
    const info = await stat(file).catch(() => null);
    if (!info?.isFile() || info.size > MAX_FILE_BYTES) continue;
    const text = await readFile(file, 'utf8').catch(() => null);
    const skill = text === null ? null : readSkill(text, folder, from);
    if (skill) found.push(skill);
  }
  return found;
}

/** Uma pasta de sistema dentro de cerebro/skills: o nome dela é o nome do sistema, do jeito que vier escrito. */
const sameSystem = (folder: string, system: string): boolean => skillName(folder) === skillName(system);

export interface SkillSources {
  repositories: ReadonlyArray<{ name: string; path: string }>;
  /** A pasta cerebro/skills; ausente, só as dos repositórios. */
  brainDir?: string;
  /** O sistema da tarefa, para as skills só dele. */
  systemName?: string;
}

/** Todas as skills que valem para uma tarefa, sem nomes repetidos (a primeira ganha), até o máximo. */
export async function collectSkills(sources: SkillSources): Promise<Skill[]> {
  const all: Skill[] = [];
  for (const repository of sources.repositories) {
    for (const dir of REPOSITORY_SKILL_DIRS) all.push(...(await skillsIn(join(repository.path, dir), repository.name)));
  }
  if (sources.brainDir) {
    if (sources.systemName) {
      const folders = await readdir(sources.brainDir).catch(() => [] as string[]);
      const own = folders.find((folder) => sameSystem(folder, sources.systemName!));
      if (own) all.push(...(await skillsIn(join(sources.brainDir, own), 'cerebro')));
    }
    all.push(...(await skillsIn(sources.brainDir, 'cerebro')));
  }
  const seen = new Set<string>();
  const unique = all.filter((skill) => (seen.has(skill.name) ? false : (seen.add(skill.name), true)));
  return unique.slice(0, MAX_SKILLS);
}

/** As skills copiadas para uma pasta só desta sessão, que o motor lê; `dispose` a apaga. */
export async function stageSkills(skills: readonly Skill[], parent: string): Promise<{ directory: string; names: string[]; dispose(): Promise<void> }> {
  await mkdir(parent, { recursive: true });
  const directory = await mkdtemp(join(parent, 'sessao-'));
  for (const skill of skills) {
    await mkdir(join(directory, skill.name), { recursive: true });
    await writeFile(join(directory, skill.name, 'SKILL.md'), skillFile(skill), 'utf8');
  }
  return { directory, names: skills.map((skill) => skill.name), dispose: () => rm(directory, { recursive: true, force: true }) };
}
