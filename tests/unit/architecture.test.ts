import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * As camadas do código e quem pode usar quem. Uma regra quebrada aqui é uma
 * dependência que aponta para o lado errado: o domínio passaria a saber de
 * onde os dados vêm, ou as telas passariam a falar com o computador sem a ponte.
 *
 *   src/shared/kernel        utilidades sem dependência nenhuma
 *   src/shared/domain        o modelo e as regras puras, por contexto
 *   src/shared/presentation  os textos e os formatos de data
 *   src/shared/contracts     o contrato entre as telas e quem fornece os dados
 *   src/shared/application   os casos de uso (o motor) e as portas para o mundo de fora
 *   src/shared/adapters      os dados de exemplo e as imitações das portas
 *   src/main                 o computador (Electron): adaptadores de verdade, processos, plataforma
 *   src/renderer             as telas (React)
 */

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = join(ROOT, 'src');
/** Um caminho relativo a src/, sempre com barras normais (no Windows, `relative` usa contrabarras). */
const fromSrc = (path: string): string => relative(SRC, path).replaceAll('\\', '/');

function filesIn(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);
    if (statSync(path).isDirectory()) return filesIn(path);
    return /\.(ts|tsx)$/.test(name) && !name.endsWith('.d.ts') ? [path] : [];
  });
}

interface Import {
  from: string;
  /** O arquivo importado, relativo a src/, ou o pacote. */
  target: string;
  typeOnly: boolean;
}

const ALIASES: Record<string, string> = { '@shared/': join(SRC, 'shared'), '@/': join(SRC, 'renderer/src') };
const IMPORT = /^\s*(import|export)\s+(type\s+)?(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]/gm;

function resolveTarget(spec: string, file: string): string {
  let base: string | undefined;
  if (spec.startsWith('.')) base = resolve(dirname(file), spec);
  for (const [alias, path] of Object.entries(ALIASES)) if (spec.startsWith(alias)) base = join(path, spec.slice(alias.length));
  if (!base) return spec;
  for (const ending of ['', '.ts', '.tsx', '/index.ts', '/index.tsx']) {
    if (existsSync(base + ending) && statSync(base + ending).isFile()) return fromSrc(base + ending);
  }
  return fromSrc(base);
}

const imports: Import[] = filesIn(SRC).flatMap((file) =>
  [...readFileSync(file, 'utf8').matchAll(IMPORT)].map((match) => ({
    from: fromSrc(file),
    target: resolveTarget(match[3]!, file),
    typeOnly: Boolean(match[2]),
  })),
);

const isIn = (path: string, folder: string): boolean => path === folder || path.startsWith(`${folder}/`);
const isPackage = (target: string): boolean => !target.startsWith('shared/') && !target.startsWith('main/') && !target.startsWith('renderer/') && !target.startsWith('preload/');

/** As importações de uma camada que caem fora do que ela pode usar. */
function breaking(layer: string, allowed: (target: string, typeOnly: boolean) => boolean): string[] {
  return imports
    .filter((entry) => isIn(entry.from, layer) && !isIn(entry.target, layer) && !allowed(entry.target, entry.typeOnly))
    .map((entry) => `${entry.from} -> ${entry.target}`);
}

describe('as camadas do código', () => {
  it('acha as importações (o teste não está vazio)', () => {
    expect(imports.length).toBeGreaterThan(1000);
    expect(imports.some((entry) => entry.from.startsWith('shared/domain/') && entry.target === 'shared/domain/model.ts')).toBe(true);
  });

  it('o núcleo não depende de nada', () => {
    expect(breaking('shared/kernel', () => false)).toEqual([]);
  });

  it('o domínio só usa o próprio domínio, o núcleo e os textos; do contrato, só tipos', () => {
    // As regras dizem as coisas em palavras simples, por isso os textos (e os formatos de data) são permitidos.
    expect(
      breaking(
        'shared/domain',
        (target, typeOnly) => isIn(target, 'shared/kernel') || isIn(target, 'shared/presentation') || (typeOnly && isIn(target, 'shared/contracts')),
      ),
    ).toEqual([]);
  });

  it('os textos e formatos só usam o domínio, o núcleo e tipos do contrato', () => {
    expect(
      breaking('shared/presentation', (target, typeOnly) => isIn(target, 'shared/domain') || isIn(target, 'shared/kernel') || (typeOnly && isIn(target, 'shared/contracts'))),
    ).toEqual([]);
  });

  it('o contrato só usa o domínio e o núcleo', () => {
    expect(breaking('shared/contracts', (target) => isIn(target, 'shared/domain') || isIn(target, 'shared/kernel'))).toEqual([]);
  });

  it('os casos de uso não conhecem adaptador nenhum', () => {
    expect(
      breaking('shared/application', (target) => ['shared/domain', 'shared/kernel', 'shared/presentation', 'shared/contracts'].some((folder) => isIn(target, folder))),
    ).toEqual([]);
  });

  it('o código comum roda no navegador: nada do Electron, do Node, do computador ou das telas', () => {
    expect(
      breaking('shared', (target) => (isPackage(target) ? !target.startsWith('node:') && target !== 'electron' : isIn(target, 'shared'))),
    ).toEqual([]);
  });

  it('as telas não falam com o computador sem a ponte', () => {
    expect(
      breaking('renderer', (target) => (isPackage(target) ? !target.startsWith('node:') && target !== 'electron' : isIn(target, 'shared'))),
    ).toEqual([]);
  });

  it('o computador não usa as telas', () => {
    expect(breaking('main', (target) => !isIn(target, 'renderer'))).toEqual([]);
    expect(breaking('preload', (target) => !isIn(target, 'renderer') && !isIn(target, 'main'))).toEqual([]);
  });
});
